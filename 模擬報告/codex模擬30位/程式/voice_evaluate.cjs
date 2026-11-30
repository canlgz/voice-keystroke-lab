// 本批語音搜尋的量測／計分介面。選版分數一律呼叫原版 CM.build。
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const {CM, loadAll} = require('./offline_voice.cjs');
const ROOT = path.resolve(__dirname, '../../..');
const WORK = path.resolve(process.env.WORK || path.join(ROOT, '資料/codex模擬30位-work'));
if (!WORK.startsWith(path.join(ROOT, '資料') + path.sep)) throw Error('WORK 必須在資料內');
const gate = require('./voice_gate.json'), floors = gate.recallMinimum;
const voicePass = s => Boolean(s.passed && s.macroF1 >= gate.macroF1Minimum &&
  s.recall.length === floors.length && s.recall.every((v,i) => v >= floors[i]));
function existing() {
  const sheets = JSON.parse(fs.readFileSync(path.join(WORK, 'existing.json')));
  return ['②','①'].flatMap(prefix=>Object.entries(sheets).filter(([k]) => k.startsWith(prefix)).flatMap(([,rs]) => rs))
    .filter(r => r.classCode !== '__real__' && r.sceneId !== 'bot' && r.sourceLabel !== '機器人直接實測' && !String(r.uid || '').startsWith('bot_'));
}
function recordsOf(people) {
  return people.flatMap(p => p.rows.map(({cl,ac}) => ({uid:p.id+':'+cl.key, participantId:p.id, who:p.id,
    classCode:'codex模擬30位', inputMode:'microphone', emotionFeedback:cl.selfFeedback,
    confirmedEmotion:cl.selfLabel, acoustics:ac, personalBaseline:p.base})));
}
const brief = s => ({users:s.users, samples:s.usableSamples, macroF1:s.macroF1, recall:s.recall, passed:s.passed, holdout:s.holdout});
function evaluate(dir) {
  const people = loadAll(dir), old = existing(), base = CM.build(old);
  assert.equal(base.users, 33); assert.equal(base.usableSamples, 326);
  assert(Math.abs(base.macroF1 - .746452) < .000001);
  assert(base.recall.every((v,i) => Math.abs(v-floors[i]) <= .00051));
  assert.equal(people.length, 30);
  assert(people.every(p => p.calValid && p.rows.length === 11), '需要完整且有效的30位語音');
  const fresh = recordsOf(people), combined = brief(CM.build([...old, ...fresh]));
  return {combined, simOnly:brief(CM.build(fresh)), calibrationValid:true,
    goalPassed:voicePass(combined), hopeReached:combined.macroF1 >= gate.macroF1Hope};
}
// 只為混淆表重播模型內部取樣。下面會和原版 build 的 F1、recall 逐項對帳。
function sampled(records) {
  const unique = new Map(); for (const r of records) if (r?.uid) unique.set(r.uid,r);
  const groups = new Map();
  for (const r of unique.values()) {
    if (CM.holdoutOf(r) || r.isPreset || r.inputMode !== 'microphone' || r.emotionFeedback === 'unsure' || !r.participantId || !CM.labels.includes(r.confirmedEmotion)) continue;
    const x = CM.features(r.acoustics, r.personalBaseline); if (!x) continue;
    const key = r.participantId+':'+r.confirmedEmotion;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({r, x, user:r.participantId, label:r.confirmedEmotion});
  }
  return [...groups.values()].flatMap(a=>a.slice(-20));
}
function centers(rows) {
  return Object.fromEntries(CM.labels.map(label => {
    const users = new Map();
    for (const r of rows.filter(r=>r.label===label)) {if(!users.has(r.user))users.set(r.user,[]);users.get(r.user).push(r.x);}
    const means = [...users.values()].map(xs=>mean(xs));
    return [label, mean(means)];
  }));
}
const mean = xs => Array.from({length:6},(_,i)=>xs.reduce((s,x)=>s+x[i],0)/xs.length);
function replay(records) {
  const rows = sampled(records), weighted = CM.labels.map(()=>CM.labels.map(()=>0)), counts = weighted.map(r=>r.slice());
  const detail = [];
  for (const user of new Set(rows.map(r=>r.user))) {
    const test=rows.filter(r=>r.user===user), centroids=centers(rows.filter(r=>r.user!==user));
    for(const r of test) {
      const predicted=CM.predict({schema:CM.schema,centroids},r.r.acoustics,r.r.personalBaseline).top;
      const a=CM.labels.indexOf(r.label),b=CM.labels.indexOf(predicted),w=1/test.filter(t=>t.label===r.label).length;
      weighted[a][b]+=w; counts[a][b]++; detail.push({...r,predicted,weight:w});
    }
  }
  const recall=weighted.map((r,i)=>r[i]/Math.max(1,r.reduce((a,b)=>a+b,0)));
  const f1=weighted.map((r,i)=>2*r[i]/Math.max(1,r.reduce((a,b)=>a+b,0)+weighted.reduce((s,r)=>s+r[i],0)));
  const official=CM.build(records);
  assert(Math.abs(official.macroF1-f1.reduce((a,b)=>a+b)/5)<1e-12);
  assert(official.recall.every((v,i)=>Math.abs(v-recall[i])<1e-12));
  return {weighted, counts, detail};
}
function stats(rows) {
  const c=centers(rows);
  return Object.fromEntries(CM.labels.map(label=>{
    const xs=rows.filter(r=>r.label===label).map(r=>r.x), m=mean(xs);
    return [label,{n:xs.length, center:c[label], mean:m, sd:m.map((v,i)=>Math.sqrt(xs.reduce((s,x)=>s+(x[i]-v)**2,0)/xs.length))}];
  }));
}
function diagnose(dir) {
  const people=loadAll(dir), old=existing(), fresh=recordsOf(people), combined=[...old,...fresh], rep=replay(combined);
  const oldStats=stats(sampled(old)), newStats=stats(sampled(fresh));
  const groups={};
  for(const p of people) {
    const rs=rep.detail.filter(r=>r.user===p.id), key=p.P.expressiveness;
    (groups[key] ||= []).push(...rs);
  }
  const grouped=Object.fromEntries(Object.entries(groups).map(([k,rs])=>[k,CM.labels.map(label=>{
    const a=rs.filter(r=>r.label===label);return {n:a.length,recall:a.filter(r=>r.predicted===r.label).length/Math.max(1,a.length)};
  })]));
  const result={labels:CM.labels,features:['相對音高（半音）','相對語速（自然對數）','音高跨度（半音）','句尾升降（半音）','停頓數／秒','音量起伏CV'],
    ...evaluate(dir),confusion:{weighted:rep.weighted,counts:rep.counts},oldStats,newStats,
    centerDelta:Object.fromEntries(CM.labels.map(l=>[l,newStats[l].center.map((v,i)=>v-oldStats[l].center[i])])),
    expressionGroups:grouped,
    cohortRecall:Object.fromEntries(['existing','new30'].map(k=>[k,CM.labels.map(l=>{
      const rs=rep.detail.filter(r=>r.label===l&&(r.user.startsWith('AI模擬C')===(k==='new30')));
      return rs.filter(r=>r.predicted===l).reduce((s,r)=>s+r.weight,0)/rs.reduce((s,r)=>s+r.weight,0);
    })])),
    newErrorFeatures:Object.fromEntries(CM.labels.map(l=>[l,Object.fromEntries(CM.labels.map(q=>{
      const xs=rep.detail.filter(r=>r.user.startsWith('AI模擬C')&&r.label===l&&r.predicted===q).map(r=>r.x);
      return [q,{n:xs.length,mean:xs.length?mean(xs):null}];
    }))])),
    newErrors:CM.labels.map(l=>Object.fromEntries(CM.labels.map(q=>[q,rep.detail.filter(r=>r.user.startsWith('AI模擬C')&&r.label===l&&r.predicted===q).length]))),
    pitchGroups:['男聲','女聲'].map(g=>({group:g,classes:CM.labels.map(l=>{
      const ids=people.filter(p=>p.P.voiceGender===g).map(p=>p.id),rs=rep.detail.filter(r=>ids.includes(r.user)&&r.label===l);
      return {label:l,n:rs.length,recall:rs.filter(r=>r.predicted===l).length/rs.length,meanF0:rs.reduce((s,r)=>s+r.r.acoustics.meanF0,0)/rs.length};
    })})),
    perPersona:people.map(p=>{const rs=rep.detail.filter(r=>r.user===p.id);return {id:p.id,expression:p.P.expressiveness,baseF0:p.P.baseF0,n:rs.length,errors:rs.filter(r=>r.predicted!==r.label).map(r=>({actual:r.label,predicted:r.predicted}))};})};
  fs.writeFileSync(path.join(WORK,'voice-diagnosis.json'),JSON.stringify(result,null,2));
  return result;
}
if(require.main===module) {
  const dir=process.argv[3]||path.join(WORK,'clips');
  console.log(JSON.stringify(process.argv[2]==='--diagnose'?diagnose(dir):evaluate(dir)));
}
module.exports={evaluate,recordsOf,existing,floors,diagnose,voicePass,gate};
