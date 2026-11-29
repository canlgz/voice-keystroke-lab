// 共用的純資料模型：瀏覽器與 Apps Script 使用同一份程式；不讀取 DOM、儲存空間或網路。
var TypingCommunityModel = (() => {
  const labels = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
  const schema = "community-typing-v2";
  const EMO_MAP = {"平靜基準":"平靜自然", "開心":"真心開心", "生氣":"激動生氣", "嘲諷":"冷淡嘲諷", "敷衍":"冷淡嘲諷", "猶豫無奈":"放棄委屈", "焦慮":"放棄委屈"};
  // log 耗時比、log 停留比的尺度約為 22%、14%；後三項沿用頁面單位：CV 百分點、次/10字、刪改百分點。
  // 這些是距離的固定尺度，不是從驗證組估出的參數，也不代表情緒的準確率。
  // 後兩項是 v2 新增：log 起手等待比、log 最長停頓比（各加 300 毫秒緩衝，避免極小值放大）。
  // 固定尺度是資料不足時的預設值，也是「從資料估尺度」的上下限依據。
  const scale = [0.22, 0.14, 14, 0.65, 7.5, 0.5, 0.5];
  const metricKeys = ["msPerChar", "meanDwell", "rhythmCV", "pausePer10", "delRatio"];
  // 選填：③ 打字節奏站有記，④ 自由打字沒有；任一邊缺就當作「和平常一樣」。
  const extraKeys = ["preLatency", "maxPauseMs"];
  const hasExtra = (m, k) => Number.isFinite(m[k]) && m[k] >= 0;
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
    const x = [Math.log(m.msPerChar/base.msPerChar), Math.log(m.meanDwell/base.meanDwell), m.rhythmCV-base.rhythmCV, m.pausePer10-base.pausePer10, m.delRatio-base.delRatio,
      ...extraKeys.map(k=>hasExtra(m,k) && hasExtra(base,k) ? Math.log((m[k]+300)/(base[k]+300)) : 0)];
    return x.every(Number.isFinite) ? x : null;
  }
  function basicReason(r, allowDistractor = false) {
    const m = metrics(r);
    if (r.isDemo) return "示範資料";
    if (!r.uid || !r.participantId) return "缺匿名代碼";
    if (r.pasted || r.isPasted || m?.pasted || m?.isPasted) return "是貼上的";
    if (!(m?.keyCount >= 8 && m?.charCount > 3)) return "太短";
    if (isStation(r)) {
      if (!allowDistractor && r.g === "N") return "干擾題";
      if (!allowDistractor && r.distracted) return "有分心";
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
    if (!labels.includes(allowDistractor && !hasFeedback(r) ? "平靜自然" : labelOf(r))) return "還沒標註";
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
    if (!rows.length) return null;
    const base = Object.fromEntries(metricKeys.map(k=>[k, median(rows.map(r=>metrics(r)[k]))]));
    for (const k of extraKeys) if (rows.every(r=>hasExtra(metrics(r),k))) base[k] = median(rows.map(r=>metrics(r)[k]));
    return base;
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
  // 劇本心情比五類細（嘲諷／敷衍、焦慮／猶豫無奈各併成一類）；打法相反的不平均在一起，各留自己的典型樣子。
  const subOf = (r, label) => isStation(r) && EMO_MAP[r.emo] === label ? r.emo : label;
  const dist = (x, c, sc) => x.reduce((n,v,i)=>n+((v-c[i])/sc[i])**2,0);
  const validScale = sc => Array.isArray(sc) && sc.length===scale.length && sc.every(v=>Number.isFinite(v) && v>0);
  function centerOf(rows) {
    const users = {};
    rows.forEach(r=>(users[r.user] || (users[r.user] = [])).push(r.x));
    const means = Object.values(users).map(xs=>scale.map((_,i)=>xs.reduce((a,x)=>a+x[i],0)/xs.length));
    return scale.map((_,i)=>means.reduce((a,x)=>a+x[i],0)/means.length);
  }
  // 每一類回傳一到數個中心：至少 3 位同學打過的劇本心情自成一個，其餘的合在一起。
  function centroids(rows) {
    const result = {};
    for (const label of labels) {
      const mine = rows.filter(r=>r.label===label);
      if (!mine.length) return null;
      const groups = {};
      mine.forEach(r=>(groups[r.sub] || (groups[r.sub] = [])).push(r));
      const own = [], rest = [];
      for (const g of Object.values(groups)) (new Set(g.map(r=>r.user)).size >= 3 ? own : rest).push(g);
      const list = own.map(centerOf);
      if (rest.length) list.push(centerOf(rest.flat()));
      result[label] = list;
    }
    return result;
  }
  // 尺度從資料估：每筆到自己那一類最近中心的落差，取均方根；限制在固定尺度的 0.5～2 倍內，資料少就用固定值。
  function scaleFrom(rows, cents) {
    if (!cents || rows.length < 20) return scale.slice();
    const sum = scale.map(()=>0);
    for (const r of rows) {
      const c = cents[r.label].slice().sort((a,b)=>dist(r.x,a,scale)-dist(r.x,b,scale))[0];
      r.x.forEach((v,i)=>{ sum[i] += (v-c[i])**2; });
    }
    return scale.map((f,i)=>Math.min(2*f, Math.max(0.5*f, Math.sqrt(sum[i]/rows.length))));
  }
  function predict(model, ac, base) {
    const x = features(ac,base);
    if (!x || !model || model.schema!==schema || !model.centroids) return null;
    const sc = validScale(model.scale) ? model.scale : scale;
    const raw = labels.map(label=>{
      const list=(Array.isArray(model.centroids[label]) ? model.centroids[label] : []).filter(c=>Array.isArray(c)&&c.length===scale.length&&c.every(Number.isFinite));
      if (!list.length) return 0;
      // 一類有好幾個典型樣子時，看最接近的那一個。
      const d=Math.min(...list.map(c=>dist(x,c,sc)));
      return Math.exp(-0.5*Math.min(d,80))+0.005;
    });
    const sum=raw.reduce((a,b)=>a+b,0);if(!sum)return null;
    const probs=Object.fromEntries(labels.map((k,i)=>[k,Math.round(raw[i]/sum*100)]));
    const top=labels.slice().sort((a,b)=>probs[b]-probs[a])[0];
    probs[top]+=100-Object.values(probs).reduce((a,b)=>a+b,0);
    return {probs,top};
  }
  // 節奏本身答得出來的三件事：比平常急還是緩、猶豫多不多、修改多不多。不判斷是哪一種心情。
  function readings(m, base) {
    const x = features(m, base);
    if (!x) return null;
    const pct = v => Math.round(Math.abs(Math.exp(v)-1)*100);
    const level = z => z >= 0.5 ? 1 : z <= -0.5 ? -1 : 0;
    const pace = level(-x[0]/scale[0]), wait = level(Math.max(x[3]/scale[3], x[5]/scale[5], x[6]/scale[6])), edit = level(x[4]/scale[4]);
    return [
      {key:"pace", name:"急緩", level:pace, text:pace>0 ? `比平常快 ${pct(x[0])}%` : pace<0 ? `比平常慢 ${pct(x[0])}%` : "和平常差不多"},
      {key:"wait", name:"猶豫", level:wait, text:wait>0 ? "停頓比平常多或久" : wait<0 ? "停頓比平常少" : "和平常差不多"},
      {key:"edit", name:"修改", level:edit, text:edit>0 ? `刪改比平常多 ${Math.round(x[4])} 個百分點` : edit<0 ? "刪改比平常少" : "和平常差不多"}
    ];
  }
  // 管理後台監看用：每一類底下有哪些劇本心情、各幾位幾筆、有沒有自成一個典型樣子，以及從資料估出的尺度。只有彙總數字。
  function describeRows(sampled) {
    const groups = [];
    for (const label of labels) {
      const by = {};
      sampled.filter(r=>r.label===label).forEach(r=>(by[r.sub] || (by[r.sub] = [])).push(r));
      for (const sub of Object.keys(by)) {
        const users = new Set(by[sub].map(r=>r.user)).size;
        groups.push({label, sub, users, samples:by[sub].length, own:users>=3});
      }
    }
    const c = centroids(sampled);
    return {groups, scale:c ? scaleFrom(sampled,c) : null, fixedScale:scale.slice(), calibrationAsSample:sampled.filter(r=>r.calib).length};
  }
  function sampleRows(records) {
    const unique = uniqueRecords(records), groups = baselineRows(unique), rows = [];
    for (const r of unique) {
      const result = inspect(r, groups);
      if (!result.eligible) continue;
      const label = labelOf(r);
      rows.push({user:r.participantId, label, sub:subOf(r,label), calib:r.g==="B", x:features(r, result.base), ac:metrics(r), base:result.base, timestamp:r.timestamp});
    }
    // 先按紀錄時間排列；缺時間的舊資料沿用輸入順序。同 UID 補標註不增加樣本。
    rows.sort((a,b)=>(Date.parse(a.timestamp)||0)-(Date.parse(b.timestamp)||0));
    // 校準回合互相比較雜訊大：同學另有平靜樣本（劇本的平靜回合或自由打字）時，校準回合只當基準、不當樣本。
    const calmOther = new Set(rows.filter(r=>r.label==="平靜自然" && !r.calib).map(r=>r.user));
    const kept = rows.filter(r=>!(r.calib && calmOther.has(r.user)));
    // 每人每一類最多保留最近 20 筆；不讓大量重複送件的單一使用者主導模型。
    const sampledGroups={};kept.forEach(r=>(sampledGroups[r.user+":"+r.label] || (sampledGroups[r.user+":"+r.label] = [])).push(r));
    const sampled=Object.values(sampledGroups).flatMap(a=>a.slice(-20));
    return sampled;
  }
  function isSimulated(record) {
    // 課程代碼或代稱是「AI模擬」開頭都算模擬（有些模擬批次的課程代碼沒照命名規則）。
    return String(record?.classCode || "").trim().startsWith("AI模擬") || String(record?.who || "").trim().startsWith("AI模擬");
  }
  // FNV-1a：逐一混入 UTF-16 字元，以 32 位無號整數運算；固定取餘數 0 的同學。
  function isHoldout(participantId) {
    if (!participantId) return false;
    let hash = 2166136261;
    for (const ch of String(participantId).split("")) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
    return hash % 5 === 0;
  }
  const holdoutOf = record => !isSimulated(record) && isHoldout(record?.participantId);
  function scoreRows(model, rows) {
    const counts = Object.fromEntries(labels.map(l=>[l,rows.filter(r=>r.label===l).length]));
    const result = {users:new Set(rows.map(r=>r.user)).size, samples:rows.length, macroF1:null, recall:null, counts};
    if (!accepts(model) || !rows.length) return result;
    const cm = labels.map(()=>labels.map(()=>0)), weights = new Map();
    rows.forEach(r=>{const key=JSON.stringify([r.user,r.label]);weights.set(key,(weights.get(key)||0)+1);});
    for (const r of rows) {
      const p = predict(model,r.ac,r.base);
      if (!p) return result;
      cm[labels.indexOf(r.label)][labels.indexOf(p.top)] += 1/weights.get(JSON.stringify([r.user,r.label]));
    }
    const recall=labels.map((_,i)=>cm[i][i]/Math.max(1,cm[i].reduce((a,b)=>a+b,0)));
    const f1=labels.map((_,i)=>2*cm[i][i]/Math.max(1,cm[i].reduce((a,b)=>a+b,0)+cm.reduce((n,row)=>n+row[i],0)));
    return {...result, macroF1:f1.reduce((a,b)=>a+b,0)/labels.length, recall};
  }
  function evaluate(model, records) {
    return scoreRows(model, sampleRows((records||[]).filter(holdoutOf)));
  }
  function distractor(model, records) {
    const unique=uniqueRecords((records||[]).filter(r=>!holdoutOf(r))), groups=baselineRows(unique);
    const rows=unique.filter(r=>r.g==="N" && !basicReason(r,true)).map(r=>({r,base:baselineFrom(groups,r.participantId,"")})).filter(o=>o.base && features(o.r,o.base));
    let misread=0;
    if (accepts(model)) for(const o of rows) if(predict(model,o.r,o.base).top!=="平靜自然")misread++;
    return {samples:rows.length,misread,rate:accepts(model)&&rows.length?misread/rows.length:null};
  }
  function build(records, detail) {
    const sampled=sampleRows((records||[]).filter(r=>!holdoutOf(r)));
    const users=[...new Set(sampled.map(r=>r.user))];
    const counts=Object.fromEntries(labels.map(l=>[l,sampled.filter(r=>r.label===l).length]));
    const coverage=labels.every(l=>new Set(sampled.filter(r=>r.label===l).map(r=>r.user)).size>=3);
    const status={holdout:evaluate(null,records),distractor:distractor(null,records),schema,usableSamples:sampled.length,users:users.length,counts,passed:false,method:"leave-one-user-out"};
    if(detail)status.detail=describeRows(sampled);
    if(users.length<10||sampled.length<50||!coverage)return {...status,reason:"待累積：至少 10 位使用者、50 筆本人標註資料，各情緒至少 3 位使用者。"};
    const cm=labels.map(()=>labels.map(()=>0));let evaluated=0;
    for(const user of users) {
      const train=sampled.filter(r=>r.user!==user),test=sampled.filter(r=>r.user===user);
      const c=centroids(train);if(!c)continue;
      // 每位使用者、每種情緒合計權重 1，避免多輪資料扭曲驗證。
      for(const r of test) {
        const p=predict({schema,centroids:c,scale:scaleFrom(train,c)},r.ac,r.base);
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
    const finalCentroids=passed?centroids(sampled):null;
    // 混淆表：列是本人標的語氣、欄是模型猜的；每位同學每種語氣合計算 1。
    const confusion=cm.map(row=>row.map(v=>Math.round(v*100)/100));
    const model=passed?{schema,version:new Date().toISOString(),centroids:finalCentroids,scale:scaleFrom(sampled,finalCentroids),validation:{method:status.method,users:users.length,samples:sampled.length,macroF1,recall}}:null;
    return {...status,holdout:evaluate(model,records),distractor:distractor(model,records),passed,macroF1,recall,confusion,reason:passed?"通過分使用者驗證":"跨使用者驗證未達發布門檻，保留既有模型。",
      model};
  }
  // 足跡：照紀錄時間重播，每多幾位同學就重算一次驗證成績。只回傳彙總數字，不含任何個人資料。
  // 後來才補的本人標註會算在原本那一筆的時間上，所以這是「用現在的標註回頭看」的近似。
  function footprints(records, max) {
    const limit=max>1?max:8,unique=new Map();
    for(const r of records||[]) if(r&&r.uid) unique.set(r.uid,r);
    const sorted=[...unique.values()].map((r,i)=>({r,i,t:Date.parse(r.timestamp)||0})).sort((a,b)=>a.t-b.t||a.i-b.i).map(o=>o.r);
    const seen=new Set();let cuts=[];
    sorted.forEach((r,i)=>{
      if(holdoutOf(r)||!r.participantId||seen.has(r.participantId))return;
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
      (model.scale===undefined||validScale(model.scale))&&
      labels.every(k=>Array.isArray(model.centroids?.[k])&&model.centroids[k].length>0&&model.centroids[k].every(c=>Array.isArray(c)&&c.length===scale.length&&c.every(Number.isFinite)));
  }
  return {labels,schema,EMO_MAP,scale,MIN_MATCH_RATIO,features,predict,build,accepts,eligibility,baselineFor,footprints,readings,isSimulated,isHoldout,holdoutOf,evaluate,
    featureNames:["每字耗時","按鍵停留","節奏變異","長停頓","刪改比例","起手等待","最長停頓"]};
})();
if(typeof module!=="undefined")module.exports=TypingCommunityModel;
