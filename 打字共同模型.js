// 共用的純資料模型：瀏覽器與 Apps Script 使用同一份程式；不讀取 DOM、儲存空間或網路。
var TypingCommunityModel = (() => {
  const labels = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
  const schema = "community-typing-v1";
  const EMO_MAP = {"平靜基準":"平靜自然", "開心":"真心開心", "生氣":"激動生氣", "嘲諷":"冷淡嘲諷", "敷衍":"冷淡嘲諷", "猶豫無奈":"放棄委屈", "焦慮":"放棄委屈"};
  // log 耗時比、log 停留比的尺度約為 22%、14%；後三項沿用頁面單位：CV 百分點、次/10字、刪改百分點。
  // 這些是距離的固定尺度，不是從驗證組估出的參數，也不代表情緒的準確率。
  const scale = [0.22, 0.14, 14, 0.65, 7.5];
  const metricKeys = ["msPerChar", "meanDwell", "rhythmCV", "pausePer10", "delRatio"];
  const MIN_MATCH_RATIO = 0.8; // 劇本至少吻合 80%；自由對話沒有指定台詞，不檢查此項。
  const metrics = r => r?.metrics || r;
  const isStation = r => typeof r?.g === "string";
  const hasFeedback = r => r?.emotionFeedback != null && r.emotionFeedback !== "";
  const labelOf = r => isStation(r) && !hasFeedback(r) ? EMO_MAP[r.emo] : r?.confirmedEmotion;
  function validMetrics(m) {
    return m && metricKeys.every(k => Number.isFinite(m[k]) && m[k] >= 0) && m.msPerChar > 0 && m.meanDwell > 0;
  }
  function features(m, base) {
    m = metrics(m);
    if (!validMetrics(m) || !validMetrics(base)) return null;
    const x = [Math.log(m.msPerChar/base.msPerChar), Math.log(m.meanDwell/base.meanDwell), m.rhythmCV-base.rhythmCV, m.pausePer10-base.pausePer10, m.delRatio-base.delRatio];
    return x.every(Number.isFinite) ? x : null;
  }
  function basicReason(r) {
    const m = metrics(r);
    if (r.isDemo) return "示範資料";
    if (!r.uid || !r.participantId) return "缺匿名代碼";
    if (r.pasted || r.isPasted || m?.pasted || m?.isPasted) return "是貼上的";
    if (!(m?.keyCount >= 8 && m?.charCount > 3)) return "太短";
    if (isStation(r)) {
      if (r.g === "N") return "干擾題";
      if (r.distracted) return "有分心";
      if (!(r.matchRatio >= MIN_MATCH_RATIO && r.matchRatio <= 1)) return "和台詞差太多";
      if (hasFeedback(r)) {
        if (r.emotionFeedback === "unsure") return "標了說不準";
        if (r.g === "B" && r.emotionFeedback === "differs") return "校準不像平常";
        if (!["fits", "differs"].includes(r.emotionFeedback)) return "還沒自己校正";
      } else {
        if (r.immersion === 1) return "純照打";
        if (!(r.immersion >= 2)) return "還沒自評";
      }
    }
    if (!labels.includes(labelOf(r))) return "還沒標註";
    if (!isStation(r) && r.emotionFeedback === "unsure") return "標了說不準";
    if (!validMetrics(m)) return "節奏資料不完整";
    return "";
  }
  function uniqueRecords(records) {
    const unique = new Map();
    for (const r of records || []) if (r?.uid) unique.set(r.uid, r);
    return [...unique.values()];
  }
  function baselineRows(records) {
    const groups = new Map();
    for (const r of records) {
      if (r.g !== "B" || labelOf(r) !== "平靜自然" || basicReason(r)) continue;
      if (!groups.has(r.participantId)) groups.set(r.participantId, []);
      groups.get(r.participantId).push(r);
    }
    return groups;
  }
  function median(xs) {
    const sorted = xs.slice().sort((a,b)=>a-b), mid = Math.floor(sorted.length/2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  }
  function baselineFrom(groups, participantId, excludeUid) {
    const rows = (groups.get(participantId) || []).filter(r=>!excludeUid || r.uid !== excludeUid);
    return rows.length ? Object.fromEntries(metricKeys.map(k=>[k, median(rows.map(r=>metrics(r)[k]))])) : null;
  }
  function baselineFor(records, participantId, excludeUid = "") {
    return baselineFrom(baselineRows(uniqueRecords(records)), participantId, excludeUid);
  }
  function inspect(r, groups) {
    const reason = basicReason(r);
    if (reason) return {eligible:false, reason};
    // B 回合不能和自己比較；只有一筆 B 時可校準別筆，不能把自己當平靜樣本。
    const base = baselineFrom(groups, r.participantId, r.g === "B" ? r.uid : "");
    if (!base) return {eligible:false, reason:"還沒有平靜基準"};
    if (!features(r, base)) return {eligible:false, reason:"節奏資料不完整"};
    return {eligible:true, reason:"", base};
  }
  // records 為同一資料集合；與 build 共用 inspect。單筆合格不代表一定被最近 20 筆抽樣保留。
  function eligibility(record, records = []) {
    const result = inspect(record || {}, baselineRows(uniqueRecords(records)));
    return {eligible:result.eligible, reason:result.reason};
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
    const unique = uniqueRecords(records), groups = baselineRows(unique), rows = [];
    for (const r of unique) {
      const result = inspect(r, groups);
      if (!result.eligible) continue;
      rows.push({user:r.participantId, label:labelOf(r), x:features(r, result.base), ac:metrics(r), base:result.base, timestamp:r.timestamp});
    }
    // 先按紀錄時間排列；缺時間的舊資料沿用輸入順序。同 UID 補標註不增加樣本。
    rows.sort((a,b)=>(Date.parse(a.timestamp)||0)-(Date.parse(b.timestamp)||0));
    // 每人每一類最多保留最近 20 筆；不讓大量重複送件的單一使用者主導模型。
    const sampledGroups={};rows.forEach(r=>(sampledGroups[r.user+":"+r.label] || (sampledGroups[r.user+":"+r.label] = [])).push(r));
    const sampled=Object.values(sampledGroups).flatMap(a=>a.slice(-20));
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
  return {labels,schema,EMO_MAP,scale,MIN_MATCH_RATIO,features,predict,build,accepts,eligibility,baselineFor,footprints};
})();
if(typeof module!=="undefined")module.exports=TypingCommunityModel;
