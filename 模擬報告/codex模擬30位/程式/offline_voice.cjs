// 離線試算：把做好的假人聲照網站同一條路量成聲音數字，再用網站的共同模型做「留一人驗證」，
// 也用 ② 的手寫判讀算一次。只讀本機檔案、不連網路、不送資料。
// 用法：node offline_voice.cjs [clips 資料夾]   （預設 $WORK/clips）
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const REPO = path.resolve(__dirname, '../../..');
const WORK = process.env.WORK || path.join(REPO, '資料/codex模擬30位-work');
const CLIPS = process.argv[2] || path.join(WORK, 'clips');
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];

const CM = require(path.join(REPO, '共同模型.js'));
const store = new Map();
const c = { console, CommunityModel: CM, Float32Array, Uint8Array, ArrayBuffer, DataView, setTimeout, clearTimeout,
  btoa: x => Buffer.from(x, 'binary').toString('base64'),
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { getElementById: () => null, addEventListener() {} }, navigator: { onLine: false } };
c.window = c;
const source = fs.readFileSync(path.join(REPO, '共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0];
// 原始函式不改公式；以參數提供離線環境，避免 VM 的全域查找拖慢逐框自相關。
if (process.env.VOICE_ENGINE === 'legacy') { vm.createContext(c); vm.runInContext(source, c); }
else Function(...Object.keys(c), source)(...Object.values(c));
const V = c.VoiceCore;
const cacheDir = path.join(WORK, 'voice-feature-cache');
if (!path.resolve(WORK).startsWith(path.join(REPO, '資料') + path.sep)) throw Error('WORK 必須在資料內');
const implementationHash = crypto.createHash('sha256').update(source).update(fs.readFileSync(__filename)).digest('hex');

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
  const key = crypto.createHash('sha256').update(implementationHash).update(JSON.stringify(opts)).update(fs.readFileSync(wav)).digest('hex');
  const cacheFile = path.join(cacheDir, key + '.json');
  if (!process.env.VOICE_NO_FEATURE_CACHE && fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile));
  const { sr, x } = readWav(wav);
  const y = micChain(x, sr, opts);
  const prep = V.prepareAudioForAI({ sampleRate: sr, getChannelData: () => y });
  const metrics = V.extractProsodyFeatures(prep.trimmedSamples, prep.sr, prep.rawMetrics).metrics;
  if (!process.env.VOICE_NO_FEATURE_CACHE) {
    fs.mkdirSync(cacheDir, {recursive:true});
    const tmp = cacheFile + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(metrics)); fs.renameSync(tmp, cacheFile);
  }
  return metrics;
}

function baselineOf(ac) {
  return { featureVersion: ac.featureVersion, meanF0: ac.meanF0, semitones: ac.semitones, sylPerSec: ac.sylPerSec, hfTiltDb: ac.hfTiltDb, rawMeanDb: ac.rawMeanDb };
}

function loadAll(dir) {
  const people = [];
  if(!fs.existsSync(dir))throw Error('尚未產生有效假人聲資料夾');
  for (const id of fs.readdirSync(dir).filter(id=>/^AI模擬C(0[1-9]|[12][0-9]|30)$/.test(id)).sort()) {
    const mf = path.join(dir, id, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const P = m.persona, seed = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const opts = cl => ({ gainDb: cl.gainDb || 0, dist: P.micDistance, noiseDb: P.noiseDb, seed: seed + cl.key.length });
    const cal = m.clips.find(cl => cl.key === 'cal');
    const calAc = measure(cal.wav, opts(cal));
    const base = baselineOf(calAc);
    const valid = V.scoreContinuousProsody(calAc).evidence.valid && calAc.speechSpanSec>=5 && cal.durationSec>=8;
    const rows = m.clips.filter(cl => ['v1','v2'].includes(cl.station)).map(cl => ({ cl, ac: measure(cl.wav, opts(cl)) }));
    people.push({ id, P, base, calAc, calValid: valid, rows, selftest: m.selftest === true });
  }
  return people;
}

function main(){
 const people=loadAll(CLIPS);
 const records=people.flatMap(p=>p.rows.map(({cl,ac})=>({uid:p.id+':'+cl.key,participantId:p.id,who:p.id,classCode:'codex模擬30位',inputMode:'microphone',emotionFeedback:cl.selfFeedback,confirmedEmotion:cl.selfLabel,acoustics:ac,personalBaseline:p.base})));
 const st=CM.build(records);console.log(JSON.stringify({users:st.users,samples:st.usableSamples,macroF1:st.macroF1,recall:st.recall,passed:st.passed,calibrationValid:people.every(p=>p.calValid)}));
 console.log('這只是新模擬資料本身；合併驗收請用offline_combined.cjs。');
}
if(require.main===module)main();
module.exports={measure,readWav,baselineOf,loadAll,V,CM};
