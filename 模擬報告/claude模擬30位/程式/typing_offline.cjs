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
const PAUSE_MS = 600, CDP_MS = 9; // 每送一個指令的大約延遲

function rng(seedStr) {
  let s = [...seedStr].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return { rnd, gauss, uni: (a, b) => a + (b - a) * rnd() };
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

// 每個中文字要按幾個鍵（和現場程式一樣）
function compKeys(P, r) {
  if (P.ime === '注音' || P.ime === '觸控鍵盤') { const n = r.rnd() < 0.55 ? 2 : (r.rnd() < 0.7 ? 3 : 1); return n + 1; }
  if (P.ime === '倉頡・速成') { const n = P.typing === '雙手盲打' ? 2 : (r.rnd() < 0.6 ? 2 : 3); return n + 1; }
  return 2 + Math.floor(r.rnd() * 4) + 1;
}

function simulateTurn(P, turn, r) {
  const m = MOOD[turn.emo];
  const keys = []; let t = 0;
  t += r.uni(...m.start) * (P.speed === '慢' ? 1.15 : P.speed === '快' ? 0.85 : 1) * 1000 + 120; // 點輸入框
  const dw = () => Math.max(35, P.dwellMs * eff(P, m.dwell) * Math.exp(r.gauss() * 0.18));
  const typeChar = (ch, del = false) => {
    const per = P.msPerChar * eff(P, m.speed) * Math.exp(r.gauss() * 0.22 * m.jitter);
    if (!/[一-鿿]/.test(ch)) { t += per * 0.6 + CDP_MS; const d = dw(); keys.push({ down: t, up: t + d + CDP_MS, del }); t += d + CDP_MS; return; }
    const n = compKeys(P, r), gap = per / n;
    for (let k = 0; k < n; k++) {
      const d = dw();
      t += Math.max(10, gap * Math.exp(r.gauss() * 0.25 * m.jitter) - d - 25) + CDP_MS;
      keys.push({ down: t, up: t + d + CDP_MS * 2, del });
      t += d + CDP_MS * 3;
    }
    if (r.rnd() < 0.07) { t += r.uni(250, 700); const d = dw(); keys.push({ down: t, up: t + d }); t += d; }
    t += CDP_MS; // 送出這個字
  };
  const chars = [...turn.target];
  const kwAt = turn.target.indexOf('太周到');
  let dels = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (m.kwPause && i === kwAt) t += r.uni(...m.kwPause) * 1000 * Math.min(1.2, eff(P, 1.5) - 0.5);
    if (/[一-鿿]/.test(ch) && r.rnd() < delProb(P, m)) {
      typeChar(ch); t += r.uni(180, 650);
      const d = Math.max(35, P.dwellMs * eff(P, m.dwell) * 0.9); keys.push({ down: t, up: t + d, del: true }); t += d + r.uni(120, 380); dels++;
    }
    typeChar(ch);
    if (i < chars.length - 1 && r.rnd() < pauseProb(P, m, ch)) t += (m.longPause ? r.uni(...m.longPause) : r.uni(0.8, 2.2)) * 1000;
  }
  // 和網站 extractMetrics 同一條公式
  const nChars = [...turn.target.replace(/\s+/g, '')].length;
  const first = keys[0].down, end = Math.max(...keys.map(k => k.up)), totalMs = end - first;
  const dwells = keys.map(k => Math.min(2000, Math.max(10, k.up - k.down)));
  const dds = [], pauses = [];
  for (let i = 1; i < keys.length; i++) { const dd = keys[i].down - keys[i - 1].down; if (dd >= 0 && dd < 15000) dds.push(dd); if (dd >= PAUSE_MS) pauses.push(dd); }
  const meanDD = mean(dds);
  return { charCount: nChars, keyCount: keys.length, preLatency: first, msPerChar: totalMs / nChars, meanDwell: mean(dwells),
    rhythmCV: meanDD > 0 ? sd(dds) / meanDD * 100 : 0, pausePer10: pauses.length / nChars * 10, maxPauseMs: pauses.length ? Math.max(...pauses) : 0,
    delCount: keys.filter(k => k.del).length, delRatio: keys.filter(k => k.del).length / keys.length * 100, matchRatio: 1, dels };
}

function simulateAll(rep = 0) {
  const records = [];
  for (const P of PERSONAS) {
    const r = rng('typing-' + P.id + '-' + rep);
    let ts = Date.parse('2026-11-30T10:00:00Z');
    for (const turn of TURNS) {
      const m = metricsOf(planTurn(P, turn, r), turn.target);
      const target = EMO5[turn.emo];
      const d = selfCheck(P, target, r.rnd, { typingBaseline: turn.g === 'B', distraction: turn.g === 'N' });
      records.push({ uid: `${P.id}-${turn.id}-${rep}`, participantId: P.id, who: P.id, classCode: 'claude模擬30位', g: turn.g, emo: turn.emo, trialId: turn.id,
        emotionFeedback: d.value, confirmedEmotion: d.confirmed, immersion: d.value === 'fits' ? 3 : 1, distracted: turn.g === 'N',
        timestamp: new Date(ts += 60000).toISOString(), ...m });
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

if (require.main === module) {
  const reps = Number(process.argv[2] || 1);
  const f1 = [];
  for (let k = 0; k < reps; k++) { const st = report(simulateAll(k)); f1.push(st.macroF1); }
  if (reps > 1) console.log('平均 macro-F1', (f1.reduce((a, b) => a + b, 0) / reps).toFixed(3), '最低', Math.min(...f1).toFixed(3));
  // 各心情的特徵平均（和自己平常比）
  const recs = simulateAll(0), base = {};
  for (const P of PERSONAS) base[P.id] = TM.baselineFor(recs, P.id);
  console.log('\n各心情平均：每字(log比) 停留(log比) 忽快忽慢(差) 停頓/10字(差) 刪改%(差) 起手(log比) 最長停頓(log比)');
  for (const emo of Object.keys(MOOD)) {
    const xs = recs.filter(r => r.emo === emo && r.g !== 'B').map(r => TM.features(r, base[r.participantId])).filter(Boolean);
    if (!xs.length) continue;
    const m = xs[0].map((_, i) => xs.reduce((a, x) => a + x[i], 0) / xs.length);
    console.log(emo.padEnd(5), m.map((v, i) => (v / TM.scale[i]).toFixed(2)).join('  '), `(以固定尺度為單位, n=${xs.length})`);
  }
  const st = TM.build(recs);
  if (st.confusion) { console.log('\n留一混淆（列＝標籤，欄＝模型）'); TM.labels.forEach((l, i) => console.log(l.slice(0, 2), st.confusion[i].map(v => v.toFixed(1)).join('\t'))); }
  console.log('干擾題被說成不是平靜：', st.distractor);
}
module.exports = { simulateAll, simulateTurn, TURNS, rng };
