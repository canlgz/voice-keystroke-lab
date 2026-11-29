// 共用的純資料模型：瀏覽器與 Apps Script 使用同一份程式。
// 只使用本人確認的標籤；採留一使用者驗證，不把同一人的不同輪次拆到訓練與驗證兩邊。
var CommunityModel = (() => {
  const labels = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
  const schema = "community-voice-v1";
  const scale = [3, 0.4, 4, 3, 0.5, 0.5];
  function features(ac, base) {
    if (!ac || ac.featureVersion !== "prosody-v2" || !base || base.featureVersion !== "prosody-v2" || !(base.meanF0 > 50) || !(base.sylPerSec > 0)) return null;
    if (!(ac.meanF0 > 50) || ac.speechSpanSec < 0.8 || ac.voicedFraction < 0.12 || ac.rawMeanDb <= -55 || ac.clippedFraction >= 0.1) return null;
    const x = [12*Math.log2(ac.meanF0/base.meanF0),Math.log(Math.max(0.1,ac.sylPerSec)/base.sylPerSec),ac.semitones,ac.tailSt,(ac.pauseCount||0)/Math.max(1,ac.speechSpanSec),ac.envCv];
    return x.every(Number.isFinite) ? x : null;
  }
  function centroids(rows) {
    const result = {};
    for (const label of labels) {
      const users = {};
      rows.filter(r=>r.label===label).forEach(r=>(users[r.user] || (users[r.user] = [])).push(r.x));
      const means = Object.values(users).map(xs=>scale.map((_,i)=>xs.reduce((a,x)=>a+x[i],0)/xs.length));
      if (!means.length) return null;
      result[label] = scale.map((_,i)=>means.reduce((a,x)=>a+x[i],0)/means.length);
    }
    return result;
  }
  function predict(model, ac, base) {
    const x = features(ac,base);
    if (!x || !model || model.schema!==schema || !model.centroids) return null;
    const raw = labels.map(label=>{
      const c=model.centroids[label];
      if (!Array.isArray(c)||c.length!==scale.length||!c.every(Number.isFinite)) return 0;
      const d=x.reduce((n,v,i)=>n+((v-c[i])/scale[i])**2,0);
      return Math.exp(-0.5*Math.min(d,80))+0.005;
    });
    const sum=raw.reduce((a,b)=>a+b,0);if(!sum)return null;
    const probs=Object.fromEntries(labels.map((k,i)=>[k,Math.round(raw[i]/sum*100)]));
    const top=labels.slice().sort((a,b)=>probs[b]-probs[a])[0];
    probs[top]+=100-Object.values(probs).reduce((a,b)=>a+b,0);
    return {probs,top};
  }
  function build(records) {
    const unique=new Map();
    for(const r of records||[]) if(r?.uid) unique.set(r.uid,r);
    const rows=[];
    for(const r of unique.values()) {
      if(r.isPreset || r.inputMode !== "microphone" || r.emotionFeedback === "unsure" || !r.participantId || !labels.includes(r.confirmedEmotion))continue;
      const x=features(r.acoustics,r.personalBaseline);if(!x)continue;
      rows.push({user:r.participantId,label:r.confirmedEmotion,x,ac:r.acoustics,base:r.personalBaseline});
    }
    // 每人每一類最多保留最近 20 筆；不讓大量重複送件的單一使用者主導模型。
    const groups={};rows.forEach(r=>(groups[r.user+":"+r.label] || (groups[r.user+":"+r.label] = [])).push(r));
    const sampled=Object.values(groups).flatMap(a=>a.slice(-20));
    const users=[...new Set(sampled.map(r=>r.user))];
    const counts=Object.fromEntries(labels.map(l=>[l,sampled.filter(r=>r.label===l).length]));
    const coverage=labels.every(l=>new Set(sampled.filter(r=>r.label===l).map(r=>r.user)).size>=3);
    const status={schema,usableSamples:sampled.length,users:users.length,counts,passed:false,method:"leave-one-user-out"};
    if(users.length<10||sampled.length<50||!coverage)return {...status,reason:"待累積：至少 10 位使用者、50 筆本人標註資料，各情緒至少 3 位使用者。"};
    const cm=labels.map(()=>labels.map(()=>0));let evaluated=0;
    for(const user of users) {
      const train=sampled.filter(r=>r.user!==user),test=sampled.filter(r=>r.user===user);
      const c=centroids(train);if(!c)continue;
      // 每位使用者、每種情緒合計權重 1，避免多輪資料扭曲驗證。
      for(const r of test) {
        const p=predict({schema,centroids:c},r.ac,r.base);
        const weight=1/test.filter(t=>t.label===r.label).length;
        cm[labels.indexOf(r.label)][labels.indexOf(p.top)]+=weight;evaluated++;
      }
    }
    const recall=labels.map((_,i)=>cm[i][i]/Math.max(1,cm[i].reduce((a,b)=>a+b,0)));
    const f1=labels.map((_,i)=>{
      const tp=cm[i][i],actual=cm[i].reduce((a,b)=>a+b,0),pred=cm.reduce((n,row)=>n+row[i],0);
      return 2*tp/Math.max(1,actual+pred);
    });
    const macroF1=f1.reduce((a,b)=>a+b,0)/labels.length;
    // 工程發布門檻，不代表達到實務準確率；仍需持續以新使用者驗證。
    const passed=evaluated===sampled.length&&macroF1>=0.55&&Math.min(...recall)>=0.3;
    return {...status,passed,macroF1,recall,reason:passed?"通過分使用者驗證":"跨使用者驗證未達發布門檻，保留既有模型。",
      model:passed?{schema,version:new Date().toISOString(),centroids:centroids(sampled),validation:{method:status.method,users:users.length,samples:sampled.length,macroF1,recall}}:null};
  }
  // 足跡：照紀錄時間重播，每多幾位同學就重算一次驗證成績。只回傳彙總數字，不含任何個人資料。
  // 後來才補的本人標註會算在原本那一筆的時間上，所以這是「用現在的標註回頭看」的近似。
  function footprints(records, max) {
    const limit=max>1?max:8,unique=new Map();
    for(const r of records||[]) if(r&&r.uid) unique.set(r.uid,r);
    const sorted=[...unique.values()].map((r,i)=>({r,i,t:Date.parse(r.timestamp)||0})).sort((a,b)=>a.t-b.t||a.i-b.i).map(o=>o.r);
    const seen=new Set();let cuts=[];
    sorted.forEach((r,i)=>{
      if(!r.participantId||seen.has(r.participantId))return;
      // 新同學出現前的那一刻是一步；未滿 10 位不可能驗證，不必算。
      if(seen.size>=10)cuts.push(i);
      seen.add(r.participantId);
    });
    cuts.push(sorted.length);
    if(cuts.length>limit){const all=cuts;cuts=[];for(let k=0;k<limit;k++)cuts.push(all[Math.round(k*(all.length-1)/(limit-1))]);}
    const steps=[];
    for(const cut of [...new Set(cuts)]) {
      const s=build(sorted.slice(0,cut));
      if(!Number.isFinite(s.macroF1))continue;
      const step={users:s.users,samples:s.usableSamples,macroF1:Math.round(s.macroF1*1000)/1000,passed:s.passed};
      if(steps.length&&steps[steps.length-1].users===step.users)steps[steps.length-1]=step;else steps.push(step);
    }
    return steps;
  }
  function accepts(model) {
    return model?.schema===schema && model.validation?.method==="leave-one-user-out" && model.validation.users>=10 && model.validation.samples>=50 && Number.isFinite(model.validation.macroF1) && model.validation.macroF1>=0.55 && model.validation.macroF1<=1 &&
      Array.isArray(model.validation.recall)&&model.validation.recall.length===5&&model.validation.recall.every(x=>Number.isFinite(x)&&x>=0.3&&x<=1)&&
      labels.every(k=>Array.isArray(model.centroids?.[k])&&model.centroids[k].length===scale.length&&model.centroids[k].every(Number.isFinite));
  }
  return {labels,schema,features,predict,build,accepts,footprints};
})();
if(typeof module!=="undefined")module.exports=CommunityModel;
