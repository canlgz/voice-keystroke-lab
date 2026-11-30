// Drive one simulated tester through ① → ② → ③ on the site.
// usage: node run_tester.mjs AI模擬C01 [--dev] [--only=v1,v2,typing] [--fast]
//   --dev  : serve the local repo copy and block every cloud request (nothing leaves this machine)
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..'); // 只有 --dev 用：從本機倉庫提供網頁
const ROOM = 'codex模擬30位';
const WORK = process.env.WORK || path.join(REPO, '資料/codex模擬30位-work'); // 假人聲、操作紀錄、瀏覽器設定檔都放這裡（不進倉庫）
const BASE = process.argv.includes('--dev') ? 'https://codex-sim.invalid/' : 'https://canlgz.github.io/voice-keystroke-lab/';
const pid = process.argv[2];
const DEV = process.argv.includes('--dev');
const FAST = process.argv.includes('--fast');
if (!DEV && !process.argv.includes('--live')) throw Error('請指定 --dev（本機擋網路）或由操作者明確指定 --live（會送雲端）');
if (!/^AI模擬C(0[1-9]|[12][0-9]|30)$/.test(pid)) throw Error('代稱必須為 AI模擬C01–C30');
if (!path.resolve(WORK).startsWith(path.join(REPO,'資料')+path.sep)) throw Error('WORK 必須位於資料內');
const only = (process.argv.find(a => a.startsWith('--only=')) || '--only=v1,v2,typing').slice(7).split(',');
const mf=path.join(WORK,'clips',pid,'manifest.json');
const manifest=fs.existsSync(mf)?JSON.parse(fs.readFileSync(mf,'utf8')):{persona:JSON.parse(fs.readFileSync(path.join(HERE,'personas.json'))).find(p=>p.id===pid),clips:[]};
const P = manifest.persona;
if(!DEV){
 const check=path.join(WORK,'offline-summary.json');
 if(!fs.existsSync(check)||!JSON.parse(fs.readFileSync(check)).allPassed)throw Error('離線驗收尚未全部過關，停止上線；先跑offline_combined.cjs --require-pass');
 const verified=JSON.parse(fs.readFileSync(check));
 for(const [f,h] of Object.entries(verified.inputHashes||{}))if(crypto.createHash('sha256').update(fs.readFileSync(path.join(HERE,f))).digest('hex')!==h)throw Error('人物或打法已變更，必須重跑離線驗收');
 for(const [f,h] of Object.entries(verified.sourceHashes||{}))if(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO,f))).digest('hex')!==h)throw Error('網站模型已變更，必須重跑離線驗收');
 if(only.some(s=>['v1','v2','bot'].includes(s))&&manifest.clips.some(c=>c.key!=='cal'&&!c.transcript&&c.transcriptSource!=='本機辨識不到'))throw Error('正式操作前必須完成本機ASR，禁止空逐字稿上線');
 if(!manifest.clips.length)throw Error('缺少人聲manifest');
}
const clip = key => manifest.clips.find(c => c.key === key);
const logDir = process.env.LOGDIR || path.join(WORK, (DEV ? 'logs-dev' : 'logs') + (process.env.TYPING_ROUND==='2'?'-r2':'')); fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, pid + '.json');
const out = fs.existsSync(logFile) && !DEV ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : { id: pid, persona: P, events: [], v1: [], v2: [], typing: [], timing: {} };
const save = () => fs.writeFileSync(logFile, JSON.stringify(out, null, 1));
const note = (...a) => { const line = `[${new Date().toLocaleTimeString('zh-TW', { hour12: false })}] ${pid} ` + a.join(' '); console.log(line); out.events.push(line); save(); };

function checkIdentity(id) { if(!id)throw Error('沒有匿名代碼');if(out.participantId&&out.participantId!==id)throw Error('跨站匿名代碼改變');out.participantId=id; }

// seeded RNG so a rerun of the same tester behaves the same
let seed = [...('run-' + pid + (process.env.TYPING_ROUND === '2' ? '-r2' : ''))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const uni = (a, b) => a + (b - a) * rnd();
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const think = async (a, b) => { const ms = uni(a, b) * 1000 * (FAST ? 0.08 : 1) * 0.8; await sleep(ms); return ms; };

const VOICE_INTERNAL = { 真心開心: '喜悅興奮', 平靜自然: '平靜中性', 冷淡嘲諷: '反諷嘲弄', 激動生氣: '憤怒激動', 放棄委屈: '委屈難過' };
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];
// 自己校正：照 manifest 裡這一句預先決定的結果（prep_audio.py 的 self_check：錄完聽自己一次的感覺）。
// 這個決定在網站顯示機器答案之前就定了，不會因為機器猜什麼而改。
function decideCorrection(target, opts = {}, c = null) {
  const cc = c || clip('v1_' + target);
  if (!cc || !cc.selfFeedback) return { value: 'fits', confirmed: target };
  return { value: cc.selfFeedback, confirmed: cc.selfFeedback === 'unsure' ? '' : cc.selfLabel };
}

function injected() {
  return `(() => {
  if (window.__sim) return;
  const NOISE_DB = ${P.noiseDb}, DIST = ${P.micDistance}, DEV_ID = 'sim-mic-${encodeURIComponent(pid)}';
  const sim = window.__sim = { transcript: '', srStarts: 0, srEmits: 0 };
  let ctx, dest, inGain;
  function ensure() {
    if (ctx) return;
    ctx = new AudioContext({ sampleRate: 48000 });
    dest = ctx.createMediaStreamDestination();
    inGain = ctx.createGain(); inGain.gain.value = DIST;
    let node = inGain;
    if (DIST < 0.6) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; inGain.connect(lp); node = lp; }
    node.connect(dest);
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = NOISE_DB > -50 ? b * 3 + w * 0.15 : w; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const ng = ctx.createGain(); ng.gain.value = Math.pow(10, NOISE_DB / 20); src.connect(ng); ng.connect(dest); src.start();
  }
  sim.play = async (b64, gainDb, rate) => {
    ensure(); await ctx.resume();
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const ab = await ctx.decodeAudioData(bytes.buffer);
    const s = ctx.createBufferSource(); s.buffer = ab; s.playbackRate.value = rate || 1;
    const g = ctx.createGain(); g.gain.value = Math.min(1.1, 0.42 * Math.pow(10, (gainDb || 0) / 20));
    s.connect(g); g.connect(inGain);
    return await new Promise(res => { s.onended = () => res(ab.duration / (rate || 1)); s.start(); });
  };
  const md = navigator.mediaDevices;
  md.getUserMedia = async () => {
    ensure(); await ctx.resume();
    const t = dest.stream.getAudioTracks()[0].clone();
    const orig = t.getSettings.bind(t);
    t.getSettings = () => ({ ...orig(), deviceId: DEV_ID, groupId: 'sim-group' });
    try { Object.defineProperty(t, 'label', { value: '模擬麥克風 (AI)' }); } catch (e) {}
    return new MediaStream([t]);
  };
  const dev = (id, label) => ({ deviceId: id, kind: 'audioinput', label, groupId: 'sim-group', toJSON() { return { deviceId: id, kind: 'audioinput', label, groupId: 'sim-group' }; } });
  md.enumerateDevices = async () => [dev('default', '預設 - 模擬麥克風 (AI)'), dev(DEV_ID, '模擬麥克風 (AI)')];
  class FakeSR {
    constructor() { this.lang = 'zh-TW'; this.continuous = false; this.interimResults = false; this._on = false; }
    start() { this._on = true; sim.srStarts++; setTimeout(() => this.onstart && this.onstart(), 30); }
    _emit() {
      const t = sim.transcript; if (!t) return;
      const alt = { transcript: t, confidence: 0.86 }; const r = [alt]; r.isFinal = true; r.item = i => r[i];
      const results = [r]; results.item = i => results[i];
      sim.srEmits++; this.onresult && this.onresult({ resultIndex: 0, results });
    }
    stop() { if (!this._on) return; this._on = false; setTimeout(() => { this._emit(); this.onend && this.onend(); }, 220); }
    abort() { this._on = false; setTimeout(() => this.onend && this.onend(), 10); }
    addEventListener(n, f) { this['on' + n] = f; }
    removeEventListener() {}
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = FakeSR;
})();`;
}

let B; // browser handle
const url = page => `${BASE}${page}?room=${encodeURIComponent(ROOM)}${DEV?'&cloud=off':''}`;

async function setupDevRouting() {
  await B.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  const mime = f => ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.m4a': 'audio/mp4', '.wav': 'audio/wav' })[path.extname(f)] || 'application/octet-stream';
  B.listeners.add(async m => {
    if (m.method === 'Fetch.requestPaused' && m.sessionId !== B.sessionId) console.log('OTHER SESSION PAUSED', m.params.request.url.slice(0,100));
    if (m.method !== 'Fetch.requestPaused' || m.sessionId !== B.sessionId) return;
    const { requestId, request } = m.params; if (process.env.FDBG) console.log('fetch', new Date().toISOString().slice(17,23), request.method, request.url.slice(0,120));
    try {
      const u = new URL(request.url);
      if (u.href.startsWith(BASE)) {
        const f = path.join(REPO, decodeURIComponent(u.pathname.replace('/voice-keystroke-lab/', '')));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) {
          return await B.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: mime(f) }], body: fs.readFileSync(f).toString('base64') });
        }
        return await B.call('Fetch.fulfillRequest', { requestId, responseCode: 404, body: '' });
      }
      if (u.protocol === 'data:' || u.protocol === 'blob:') return await B.call('Fetch.continueRequest', { requestId });
      await B.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    } catch (e) { try { await B.call('Fetch.failRequest', { requestId, errorReason: 'Failed' }); } catch (_) {} }
  });
}

async function open(page) {
  await B.goto(url(page));
  await B.waitFor(`document.readyState==='complete' && typeof ClassroomCloud!=='undefined' && (!!document.getElementById('who') || !!document.getElementById('manualTextInp'))`, { timeout: 40000 });
  await sleep(1200);
  const u = await B.ev('location.href');
  if (!decodeURIComponent(u).includes('room=' + ROOM)) throw Error('room missing from URL: ' + u);
}

// Type the tester's code name into #who like a person would.
async function ensureWho() {
  const hasWho=await B.ev(`!!document.getElementById('who')`);
  if(!hasWho){const cur=await B.ev('ClassroomCloud.getSharedWho()');if(cur.replace(/#R\d+$/i,'')!==pid)throw Error('④ 必須沿用①②③的瀏覽器設定檔');checkIdentity(await B.ev('VoiceCore.sampleIdentity(ClassroomCloud.getSharedWho()).participantId'));return;}
  const cur = await B.ev(`document.getElementById('who').value`);
  if (cur === pid || ((process.env.TYPING_ROUND==='2'||only.includes('bot')) && cur.replace(/#R\d+$/i,'')===pid)) {checkIdentity(await B.ev(`VoiceCore.sampleIdentity(${JSON.stringify(cur)}).participantId`));return;}
  await B.click('#who');
  await B.ev(`document.getElementById('who').select()`);
  await B.call('Input.insertText', { text: pid });
  await sleep(300);
  await B.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await B.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await B.ev(`document.getElementById('who').dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(500);
  const now = await B.ev(`document.getElementById('who').value`);
  if (now !== pid) throw Error('who not set: ' + now);
  checkIdentity(await B.ev(`VoiceCore.sampleIdentity(${JSON.stringify(pid)}).participantId`));
}

async function speak(c, retake = 0) {
  await B.ev(`window.__sim.transcript = ${JSON.stringify((c.transcript || '').replace(/\s+/g, ''))}`);
  const b64 = fs.readFileSync(c.wav).toString('base64');
  // a retake = the tester leans in and speaks up a little (slightly higher and louder)
  const rate = [1, 1.12, 1.22][retake] || 1.22, gain = (c.gainDb || 0) + [0, 4, 7][retake];
  return await B.ev(`window.__sim.play(${JSON.stringify(b64)}, ${gain}, ${rate})`, { timeout: 60000 });
}

// Press record, leave ~1 s of room tone, say the line, pause, press 說完了.
async function recordTake(c, retake = 0) {
  await B.waitFor(`!document.getElementById('micBtn').disabled`, { timeout: 30000 });
  await B.click('#micBtn');
  await B.waitFor(`/說完了|講完了/.test(document.getElementById('micBtn').textContent)`, { timeout: 20000, label: 'recording started' });
  await sleep(uni(800, 1000));
  const dur = await speak(c, retake);
  await sleep(uni(500, 900));
  await B.click('#micBtn');
  return dur;
}

async function waitSaved(scopeSel, label) {
  // ① ② show "已送到…" once the cloud accepted the record.
  const t0 = Date.now();
  for (;;) {
    const s = await B.ev(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(scopeSel)})].filter(e=>!e.hidden); const el=els[els.length-1]; return el ? el.textContent.trim() : '';})()`);
    if (/已送到|已存檔，並送到/.test(s)) return s;
    if (DEV && /這台裝置|沒有連/.test(s)) return s;
    if (DEV && Date.now()-t0>3000) { const state=await B.ev('ClassroomCloud.isCloudEnabled()'); if(!state) return '本機已保存；--dev 阻擋雲端'; }
    if (Date.now() - t0 > (DEV?15000:360000)) throw Error('存檔狀態逾時 '+label+' '+s);
    await sleep(1500);
  }
}


// Click a correction, then confirm the page took it; re-click if a click was swallowed.
async function applyCorrection(scope, d, doneExpr, label) {
  for (let t = 1; t <= 4; t++) {
    if (await B.ev(doneExpr).catch(() => false)) return t - 1;
    const altOpen = await B.ev(`(()=>{const a=document.querySelector('${scope} [data-correction-alternatives]'); return !!(a && !a.hidden && a.offsetParent);})()`).catch(() => false);
    if (!(d.value === 'differs' && altOpen)) await B.click(`${scope} [data-emotion-feedback="${d.value}"]`);
    if (d.value === 'differs') {
      await B.waitFor(`(()=>{const a=document.querySelector('${scope} [data-correction-alternatives]'); return !!(a && !a.hidden && a.offsetParent);})()`, { timeout: 5000 }).catch(() => {});
      await think(1, 2.5);
      await B.click(`${scope} [data-correction-emotion="${d.confirmed}"]`).catch(() => {});
    }
    try { await B.waitFor(doneExpr, { timeout: 6000 }); if (t > 1) note('（校正第', t, '次點才生效）', label); return t - 1; } catch (e) {}
  }
  throw Error('correction not applied: ' + label);
}

// ---------- ① 聲音校準室 ----------
async function stationV1() {
  const t0 = Date.now();
  note('① 開始');
  await open('語調情緒解析室.html');
  await ensureWho();
  const already = await B.ev(`VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline(${JSON.stringify(pid)}))`).catch(() => false);
  if (already) note('① 接續：這台瀏覽器已有校準，不重做');
  else await think(10, 20); // read the instructions
  const cal = clip('cal');if(!cal)throw Error('沒有有效人聲 manifest，say 沒跑成；不可完成①');
  for (let attempt = 1; !already; attempt++) {
    await B.click('#calRecBtn');
    await B.waitFor(`/剩/.test(document.getElementById('calTxt').textContent)`, { timeout: 20000, label: 'calibration countdown' });
    await sleep(uni(300, 700));
    await B.ev(`window.__sim.transcript=''`);
    const b64 = fs.readFileSync(cal.wav).toString('base64');
    B.ev(`window.__sim.play(${JSON.stringify(b64)}, ${(attempt - 1) * 5})`).catch(() => {}); // later attempts: speak up
    await B.waitFor(`!document.getElementById('calRecBtn').disabled`, { timeout: 30000, label: 'calibration end' });
    await sleep(1500);
    const err = await B.ev(`document.getElementById('calError').textContent.trim()`);
    const txt = await B.ev(`document.getElementById('calTxt').textContent.trim()`);
    if (!err && await B.ev(`VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline(${JSON.stringify(pid)}))`)) { note('① 校準完成：', txt); out.calibration = { text: txt, attempt }; break; }
    note('⚠ 校準失敗', attempt, err);
    if (attempt >= 3) throw Error('calibration failed 3 times: ' + err);
    await think(3, 6);
  }
  const pending = await B.ev(`(()=>{ const r = typeof labState!=='undefined' && labState.record; if (!r || CalibrationFlow.corrected(r) || CalibrationFlow.example(r)) return null; return {uid:r.uid, intent:r.selfIntent}; })()`).catch(() => null);
  if (pending) {
    const emo = Object.keys(VOICE_INTERNAL).find(k => VOICE_INTERNAL[k] === pending.intent);
    note('① 接續：補上', emo, '那句的自己校正（不重錄）');
    const d = decideCorrection(emo, {}, clip('v1_' + emo));
    await think(4, 10);
    await applyCorrection('#voiceAssessment', d, `labState.record?.emotionFeedback===${JSON.stringify(d.value)} && (labState.record?.confirmedEmotion||'')===${JSON.stringify(d.confirmed||'')} && !document.getElementById('stepBody5').hidden`, '① ' + emo);
    const currentUid=await B.ev('labState.record.uid');
    const saved = await waitSaved(`[data-save-status="${currentUid}"]`, '① ' + emo);
    const site=await B.ev(`(()=>{const r=labState.record;const run=r.runs?.at(-1)||{};return {uid:r.uid,participantId:r.participantId,feedback:r.emotionFeedback,confirmed:r.confirmedEmotion,transcript:run.transcript||'',machine:run.topEmo||''};})()`);
    if(site.uid!==pending.uid||site.feedback!==d.value||(site.confirmed||'')!==(d.confirmed||''))throw Error('① 接續的這筆校正未確實保存');
    checkIdentity(site.participantId);
    out.v1.push({ verified:true, emo, resumed: true, text: clip('v1_' + emo).text, recognized: (clip('v1_' + emo).transcript || '').replace(/\s+/g, ''), site, correction: d, saved, at: new Date().toISOString() });
    save();
    await think(3, 6);
    await B.click('#recordAgainBtn');
  } else if (!already) {}
  if (!pending && already && await B.ev(`!document.getElementById('stepBody5').hidden`).catch(() => false)) await B.click('#recordAgainBtn').catch(() => {});
  // Most people go top to bottom; some jump around.
  const order = rnd() < 0.6 ? EMOS.slice() : EMOS.slice().sort(() => rnd() - 0.5);
  for (const [i, emo] of order.entries()) {
    if (out.v1.some(r => r.emo === emo && r.saved)) continue;
    const c = clip('v1_' + emo);
    await B.waitFor(`document.querySelector('[data-target-emotion="${VOICE_INTERNAL[emo]}"]') && !document.getElementById('stepBody2').hidden`, { timeout: 20000, label: 'step 2' });
    await think(1.5, 4);
    await B.click(`[data-target-emotion="${VOICE_INTERNAL[emo]}"]`);
    await think(0.8, 2.5);
    await B.click('#targetNextBtn');
    await think(3, 8); // look at the line, rehearse
    const oldUid=await B.ev('labState.record?.uid||null');
    let dur, retakes = 0;
    for (;;) {
      dur = await recordTake(c, retakes);
      await B.waitFor(`(labState.record?.uid && labState.record.uid!==${JSON.stringify(oldUid)} && !document.getElementById('stepBody4').hidden && [...document.querySelectorAll('#voiceAssessment [data-emotion-feedback]')].some(b=>b.offsetParent)) || (document.getElementById('errMsg').style.display!=='none' && document.getElementById('errMsg').textContent.trim())`, { timeout: 45000, label: 'step 4' });
      const errMsg = await B.ev(`(labState.record?.uid && labState.record.uid!==${JSON.stringify(oldUid)} && !document.getElementById('stepBody4').hidden && [...document.querySelectorAll('#voiceAssessment [data-emotion-feedback]')].some(b=>b.offsetParent)) ? '' : document.getElementById('errMsg').textContent.trim()`);
      if (!errMsg) break;
      note('⚠ ① 網站要求重錄', emo, errMsg.slice(0, 80));
      if (++retakes > 2) throw Error('v1 rejected 3 times: ' + errMsg);
      await think(3, 7);
    }
    await think(4, 10);
    const d = decideCorrection(emo, {}, c);
    await applyCorrection('#voiceAssessment', d, `labState.record?.emotionFeedback===${JSON.stringify(d.value)} && (labState.record?.confirmedEmotion||'')===${JSON.stringify(d.confirmed||'')} && !document.getElementById('stepBody5').hidden`, '① ' + emo);
    const currentUid=await B.ev('labState.record.uid');
    const saved = await waitSaved(`[data-save-status="${currentUid}"]`, '① ' + emo);
    const rec = await B.ev(`(()=>{ try { const r = (typeof labState!=='undefined' && labState.record) || null; if(!r) return null; const run=(r.runs||[])[0]||{}; return {uid:r.uid, participantId:r.participantId, transcript:run.transcript||'', machine:run.topEmo||'', engine:run.engine||run.engineLabel||'', feedback:r.emotionFeedback, confirmed:r.confirmedEmotion, intent:r.selfIntent, ts:r.timestamp}; } catch(e){ return {err:String(e)} } })()`);
    if(rec.feedback!==d.value||(rec.confirmed||'')!==(d.confirmed||''))throw Error('① 這筆校正驗收失敗');
    checkIdentity(rec.participantId);
    out.v1.push({ verified:true, emo, retakes, text: c.text, recognized: (c.transcript || '').replace(/\s+/g, ''), site: rec, correction: d, durationSec: dur, saved, at: new Date().toISOString() });
    note(`① ${i + 1}/5 ${emo}「${c.text}」→ 逐字稿「${rec?.transcript}」 機器：${(rec?.machine || '').replace('機器聽起來：', '')} 校正：${d.value}${d.confirmed && d.value !== 'fits' ? '→' + d.confirmed : ''} ｜${saved}`);
    // keep ① at a human pace (≥3 min overall)
    const left = 5 - (i + 1), minTotal = (FAST ? 0.3 : uni(3.0, 3.3)) * 60000, elapsed = Date.now() - t0;
    const pad = left ? Math.max(uni(3, 8) * 1000 * (FAST ? 0.1 : 1), (minTotal - elapsed) / (left + 1) - 25000) : Math.max(uni(3, 8) * 1000 * (FAST ? 0.1 : 1), minTotal - elapsed);
    await sleep(pad);
    if (left) await B.click('#recordAgainBtn');
  }
  if(out.v1.filter(r=>r.verified).length!==5||new Set(out.v1.filter(r=>r.verified).map(r=>r.emo)).size!==5)throw Error('① 五種語氣未全部逐筆通過');
  out.timing.v1Min = +((Date.now() - t0) / 60000).toFixed(1); save();
  note('① 完成，花', out.timing.v1Min, '分鐘');
}

async function main() {
  out.done=false;save();
  B = await launch({ profileTag: 'codex-' + pid.slice(-3), headless: !process.argv.includes('--show'), profileDir:path.join(WORK,DEV?'profiles-dev':'profiles',pid), extraArgs:DEV?['--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>']:[] });
  if (!process.env.NOINJECT) await B.call('Page.addScriptToEvaluateOnNewDocument', { source: injected() });
  B.listeners.add(m => {
    if (m.method === 'Page.javascriptDialogOpening' && m.sessionId === B.sessionId) {
      note('⚠ 頁面跳出對話框：', m.params.type, m.params.message.slice(0, 200));
      B.call('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
    }
  });
  if (DEV) await setupDevRouting();
  try {
    if (only.includes('v1')) await stationV1();
    if (only.includes('v2')) await (await import('./station_v2.mjs')).run({ B, P, pid, clip, out, note, save, think, uni, rnd, pick, decideCorrection, recordTake, waitSaved, open, ensureWho, applyCorrection, FAST, DEV, checkIdentity });
    if (only.includes('typing')) await (await import('./station_typing.mjs')).run({ B, P, pid, out, note, save, think, uni, rnd, gauss, pick, decideCorrection, open, ensureWho, applyCorrection, FAST, DEV, clip, checkIdentity, waitSaved, recordTake });
    if(only.includes('bot')) await (await import('./station_bot.mjs')).run({B,P,pid,out,note,save,think,uni,rnd,gauss,clip,recordTake,open,ensureWho,DEV,FAST,checkIdentity,WORK});
    out.done = true; save();
    note('✓ 三站完成', JSON.stringify(out.timing));
  } catch (e) {
    note('✗ 中斷：', e.message);
    try { const png = await B.call('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(logDir, pid + '-error.png'), Buffer.from(png.data, 'base64')); } catch (_) {}
    if (B.errors.length) note('頁面錯誤：', B.errors.slice(-3).join(' | '));
    process.exitCode = 1;
  } finally {
    await B.close();
  }
}
main().catch(e=>{console.error('沒跑成：'+e.stack);process.exitCode=1;});
