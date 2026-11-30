// 離線試算 ③：照現場操作同一套打法產生每一鍵的時間，用網站同一條公式算節奏數字，
// 再用網站的打字共同模型做留一人驗證。只讀本機檔案、不連網路。
// 用法：node typing_offline.cjs [重複次數，預設 1]
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../../..');
const TM = require(path.join(REPO, '打字共同模型.js'));
const { MOOD, selfCheck, planTurn, metricsOf } = require('./typing_mood.cjs');
const PERSONAS = JSON.parse(fs.readFileSync(path.join(__dirname, 'personas.json'), 'utf8'));
const EMO5 = { 平靜基準: '平靜自然', 開心: '真心開心', 生氣: '激動生氣', 嘲諷: '冷淡嘲諷', 敷衍: '冷淡嘲諷', 猶豫無奈: '放棄委屈', 焦慮: '放棄委屈', 干擾: '平靜自然' };
const TURNS = [
  { id: 'B-1', g: 'B', emo: '平靜基準', target: '今天下午三點在教室門口集合。' },
  { id: 'B-2', g: 'B', emo: '平靜基準', target: '這週的簡報資料我已經整理好了。' },
  { id: 'E-1', g: 'P', emo: '開心', target: '你們這次的安排真是太周到了' },
  { id: 'E-2', g: 'P', emo: '嘲諷', target: '你們這次的安排真是太周到了' },
  { id: 'E-3', g: 'P', emo: '敷衍', target: '你們這次的安排真是太周到了' },
  { id: 'E-4', g: 'C', emo: '生氣', target: '你到底有沒有看我傳的訊息' },
  { id: 'E-5', g: 'C', emo: '焦慮', target: '你到底有沒有看我傳的訊息' },
  { id: 'E-6', g: 'C', emo: '開心', target: '你到底有沒有看我傳的訊息' },
  { id: 'E-7', g: 'R', emo: '平靜基準', target: '沒關係，這件事我自己處理就好' },
  { id: 'E-8', g: 'R', emo: '猶豫無奈', target: '沒關係，這件事我自己處理就好' },
  { id: 'C-1', g: 'N', emo: '干擾', target: '今天下午三點在教室門口集合。' },
];
function rng(seedStr) {
  let s = [...seedStr].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return { rnd, gauss, uni: (a, b) => a + (b - a) * rnd() };
}
function makeTrial(P, turn, rep=0, round=1, attempt=0, performSlips=true) {
  const key=`codex-typing:${P.id}:seed${rep}:r${round}:${turn.id}:a${attempt}`;
  const r=rng(key+':keys');
  const target=EMO5[turn.emo];
  // 演出規劃與本人校正分開。原先那約3%的演錯不能仍打成原目標，否則是人工貼錯標籤。
  // 只讀固定的本人傾向亂數，絕不讀機器判讀；校正值與舊版逐筆保持相同。
  const flags={typingBaseline:turn.g==='B',distraction:turn.g==='N'};
  const latent=selfCheck(P,target,rng(key+':self').rnd,flags);
  const styleOf={'真心開心':'開心','平靜自然':'平靜基準','冷淡嘲諷':'嘲諷','激動生氣':'生氣','放棄委屈':'猶豫無奈'};
  const performedMood=performSlips&&latent.value==='differs'?styleOf[latent.confirmed]:turn.emo;
  const ev=planTurn(P,{...turn,emo:performedMood,round},r);
  const m=metricsOf(ev,turn.target);
  // 本人校正有獨立固定亂數串；調打法不會偷偷改標籤、刪掉不利校正。
  const d=selfCheck(P,target,rng(key+':self').rnd,{typingBaseline:turn.g==='B',distraction:turn.g==='N'});
  return {ev,m,d,performedMood};
}
function simulateAll(rep=0) {
 const records=[];
 for(let round=1;round<=2;round++)for(const P of PERSONAS)for(const turn of TURNS){
  for(let attempt=0;attempt<2;attempt++){
   const {m,d}=makeTrial(P,turn,rep,round,attempt);
   records.push({uid:`${P.id}-${turn.id}-r${round}-s${rep}-a${attempt}`,participantId:P.id,who:P.id,classCode:'codex模擬30位',roundNo:round,g:turn.g,emo:turn.emo,trialId:turn.id,
    emotionFeedback:d.value,confirmedEmotion:d.confirmed,immersion:d.value==='fits'?3:1,distracted:turn.g==='N',timestamp:new Date(Date.parse('2026-12-01T00:00:00Z')+round*86400000+TURNS.indexOf(turn)*60000+attempt*30000).toISOString(),...m});
   if(turn.g!=='B'||d.value==='fits')break;
  }
 }
 return records;
}

function report(records) {
  const st = TM.build(records, true);
  const L = TM.labels;
  console.log(`人數 ${st.users}・可用 ${st.usableSamples} 筆・通過 ${st.passed}・留一驗證 macro-F1 ${st.macroF1?.toFixed(3)}・干擾題 ${st.distractor?.samples} 筆`);
  console.log('各類 recall', L.map((e, i) => `${e} ${Math.round((st.recall || [])[i] * 100)}%`).join('｜'));
  return st;
}

if(require.main===module){
 const runs=Number(process.argv[2]||8),scores=[];
 for(let seed=0;seed<runs;seed++)scores.push(report(simulateAll(seed)));
 console.log('八次是新模擬資料本身；合併驗收請用offline_combined.cjs。',JSON.stringify({minimum:Math.min(...scores.map(s=>s.macroF1)),mean:scores.reduce((n,s)=>n+s.macroF1,0)/runs}));
}
module.exports={simulateAll,TURNS,rng,makeTrial,EMO5};
