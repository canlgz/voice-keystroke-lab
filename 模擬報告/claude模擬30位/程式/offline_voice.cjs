// 離線試算：把做好的假人聲照網站同一條路量成聲音數字，再用網站的共同模型做「留一人驗證」，
// 也用 ② 的手寫判讀算一次。只讀本機檔案、不連網路、不送資料。
// 用法：node offline_voice.cjs [clips 資料夾]   （預設 $WORK/clips）
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.resolve(__dirname, '../../..');
const WORK = process.env.WORK || path.join(__dirname, 'work');
const CLIPS = process.argv[2] || path.join(WORK, 'clips');
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];

const CM = require(path.join(REPO, '共同模型.js'));
const store = new Map();
const c = { console, CommunityModel: CM, Float32Array, Uint8Array, ArrayBuffer, DataView, setTimeout, clearTimeout,
  btoa: x => Buffer.from(x, 'binary').toString('base64'),
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { getElementById: () => null, addEventListener() {} }, navigator: { onLine: false } };
c.window = c; vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(REPO, '共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0], c);
const V = c.VoiceCore;

function readWav(p) {
  const b = fs.readFileSync(p);
  let off = 12, sr = 48000, bits = 16, ch = 1, data = null;
  while (off < b.length) {
    const id = b.toString('ascii', off, off + 4), len = b.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(off + 10); sr = b.readUInt32LE(off + 12); bits = b.readUInt16LE(off + 22); }
    if (id === 'data') { data = b.subarray(off + 8, off + 8 + len); break; }
    off += 8 + len + (len % 2);
  }
  const n = data.length / (bits / 8) / ch, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = data.readInt16LE(i * 2 * ch) / 32768;
  return { sr, x };
}

// 和模擬程式的假麥克風同一條路：播放速度 → 音量 → 距離（遠的濾掉高頻）→ 前後留空 → 混入底噪。
function micChain(x, sr, { gainDb = 0, rate = 1, dist = 0.8, noiseDb = -70, seed = 1 }) {
  let y = x;
  if (rate !== 1) { const n = Math.floor(x.length / rate); y = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i * rate, k = Math.floor(t), f = t - k; y[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f; } }
  const g = Math.min(1.1, 0.42 * Math.pow(10, gainDb / 20)) * dist;
  const pre = Math.floor(sr * 0.9), post = Math.floor(sr * 0.7), out = new Float32Array(pre + y.length + post);
  for (let i = 0; i < y.length; i++) out[pre + i] = y[i] * g;
  if (dist < 0.6) { // 一階低通 3200Hz
    const a = 1 - Math.exp(-2 * Math.PI * 3200 / sr); let s = 0;
    for (let i = 0; i < out.length; i++) { s += a * (out[i] - s); out[i] = s; }
  }
  let r = seed >>> 0; const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296 * 2 - 1; };
  const amp = Math.pow(10, noiseDb / 20); let bb = 0;
  for (let i = 0; i < out.length; i++) { const w = rnd(); bb = 0.97 * bb + 0.03 * w; out[i] += amp * (noiseDb > -50 ? bb * 3 + w * 0.15 : w); }
  return out;
}

function measure(wav, opts) {
  const { sr, x } = readWav(wav);
  const y = micChain(x, sr, opts);
  const prep = V.prepareAudioForAI({ sampleRate: sr, getChannelData: () => y });
  return V.extractProsodyFeatures(prep.trimmedSamples, prep.sr, prep.rawMetrics).metrics;
}

function baselineOf(ac) {
  return { featureVersion: ac.featureVersion, meanF0: ac.meanF0, semitones: ac.semitones, sylPerSec: ac.sylPerSec, hfTiltDb: ac.hfTiltDb, rawMeanDb: ac.rawMeanDb };
}

function loadAll(dir) {
  const people = [];
  for (const id of fs.readdirSync(dir).sort()) {
    const mf = path.join(dir, id, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const P = m.persona, seed = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const opts = cl => ({ gainDb: cl.gainDb || 0, dist: P.micDistance, noiseDb: P.noiseDb, seed: seed + cl.key.length });
    const cal = m.clips.find(cl => cl.key === 'cal');
    const calAc = measure(cal.wav, opts(cal));
    const base = baselineOf(calAc);
    const valid = V.scoreContinuousProsody(calAc).evidence.valid;
    const rows = m.clips.filter(cl => cl.key !== 'cal').map(cl => ({ cl, ac: measure(cl.wav, opts(cl)) }));
    people.push({ id, P, base, calAc, calValid: valid, rows });
  }
  return people;
}

function pct(n, d) { return d ? Math.round(n / d * 100) + '%' : '—'; }

function main() {
  const people = loadAll(CLIPS);
  const records = [];
  for (const p of people) for (const { cl, ac } of p.rows) {
    const label = cl.selfLabel || cl.emo; // 模擬者自己校正後的標籤（沒有就用要演的）
    if (cl.selfFeedback === 'unsure') continue;
    records.push({ uid: p.id + cl.key, participantId: p.id, who: p.id, classCode: 'claude模擬30位', inputMode: 'microphone', emotionFeedback: cl.selfFeedback || 'fits', confirmedEmotion: label, acoustics: ac, personalBaseline: p.base, _target: cl.emo, _station: cl.station, _text: cl.text });
  }
  const st = CM.build(records);
  console.log(`人數 ${st.users}・可用 ${st.usableSamples} 筆・通過 ${st.passed}・留一驗證 macro-F1 ${st.macroF1?.toFixed(3)}`);
  console.log('各類 recall', EMOS.map((e, i) => `${e} ${pct(Math.round((st.recall || [])[i] * 100), 100)}`).join('｜'));
  // 自己算一次留一混淆表（每人每類權重 1）
  const ids = [...new Set(records.map(r => r.participantId))], cm = EMOS.map(() => EMOS.map(() => 0));
  const perFeat = {};
  for (const id of ids) {
    const train = records.filter(r => r.participantId !== id), test = records.filter(r => r.participantId === id);
    const tmp = CM.build(train.concat([])); // 只為了拿中心
    const rows = train.map(r => ({ label: r.confirmedEmotion, user: r.participantId, x: CM.features(r.acoustics, r.personalBaseline) })).filter(r => r.x);
    const cents = {};
    for (const e of EMOS) { const us = {}; rows.filter(r => r.label === e).forEach(r => (us[r.user] || (us[r.user] = [])).push(r.x)); const ms = Object.values(us).map(xs => xs[0].map((_, i) => xs.reduce((a, x) => a + x[i], 0) / xs.length)); cents[e] = ms[0].map((_, i) => ms.reduce((a, x) => a + x[i], 0) / ms.length); }
    for (const r of test) { const p = CM.predict({ schema: CM.schema, centroids: cents }, r.acoustics, r.personalBaseline); if (p) cm[EMOS.indexOf(r.confirmedEmotion)][EMOS.indexOf(p.top)]++; }
  }
  console.log('\n留一混淆（列＝標籤，欄＝模型）\n' + ['', ...EMOS.map(e => e.slice(0, 2))].join('\t'));
  EMOS.forEach((e, i) => console.log([e.slice(0, 2), ...cm[i]].join('\t')));
  // 各類特徵平均（模型的 6 個數字）
  console.log('\n各類特徵平均：音高差(半音) 語速比(log) 起伏(半音) 句尾(半音) 停頓/秒 音量起伏  ｜ 比平常大聲(dB)');
  for (const e of EMOS) {
    const xs = records.filter(r => r.confirmedEmotion === e).map(r => ({ x: CM.features(r.acoustics, r.personalBaseline), db: r.acoustics.rawMeanDb - r.personalBaseline.rawMeanDb })).filter(o => o.x);
    const m = xs[0].x.map((_, i) => xs.reduce((a, o) => a + o.x[i], 0) / xs.length);
    const sd = xs[0].x.map((_, i) => Math.sqrt(xs.reduce((a, o) => a + (o.x[i] - m[i]) ** 2, 0) / xs.length));
    const db = xs.reduce((a, o) => a + o.db, 0) / xs.length;
    console.log(e, m.map((v, i) => `${v.toFixed(2)}±${sd[i].toFixed(2)}`).join('  '), '｜', db.toFixed(1), `(n=${xs.length})`);
  }
  // ② 手寫判讀（網站現在的）：聲音＋字面，語氣 65%
  const top = p => EMOS.slice().sort((a, b) => p[b] - p[a])[0];
  let okAll = 0, okVoice = 0, n = 0; const byT = {};
  for (const r of records) {
    const s = V.scoreContinuousProsody(r.acoustics, { baseline: r.personalBaseline });
    const lex = V.analyzeChineseLexical(r._text, 'emo5');
    const b = V.blendDualTrack({ keys: EMOS, lexicalProbs: lex.probs, vocalProbs: s.emo5, vocalWeightPct: 65, mode: 'emo5', vocalEvidence: s.evidence, hasLexical: lex.hasLexical, matchedKeyword: lex.matchedKeyword });
    const t = r._target; n++; const a = b.available ? b.topEmo : ''; const v = s.evidence.valid ? top(s.emo5) : '';
    if (a === t) okAll++; if (v === t) okVoice++;
    (byT[t] || (byT[t] = [0, 0, 0]))[0]++; if (a === t) byT[t][1]++; if (v === t) byT[t][2]++;
  }
  console.log(`\n手寫判讀（字面＋聲音）${pct(okAll, n)}，只聽聲音 ${pct(okVoice, n)}`);
  for (const e of EMOS) if (byT[e]) console.log(' ', e, '最後', pct(byT[e][1], byT[e][0]), '聲音', pct(byT[e][2], byT[e][0]));
  const bad = people.filter(p => !p.calValid);
  if (bad.length) console.log('\n⚠ 校準過不了：', bad.map(p => `${p.id}(${p.calAc.meanF0}Hz)`).join(' '));
  const rej = [];
  for (const p of people) for (const { cl, ac } of p.rows) if (!(ac.meanF0 > 50 && ac.voicedFraction >= 0.12 && ac.speechSpanSec >= 0.8 && ac.rawMeanDb > -55)) rej.push(`${p.id}/${cl.key}`);
  if (rej.length) console.log('⚠ 可能被要求重錄：', rej.join(' '));
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(people.map(p => ({ id: p.id, base: p.base, rows: p.rows.map(({ cl, ac }) => ({ key: cl.key, emo: cl.emo, ac })) })), null, 1));
}
if (require.main === module) main();
module.exports = { measure, readWav, baselineOf, V, CM };
