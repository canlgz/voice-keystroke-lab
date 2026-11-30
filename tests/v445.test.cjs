// Run: node --test tests/v445.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('v4.45 ① 只標第 2 步的五顆語氣按鈕：校正卡也帶 data-target-emotion，不能一起抓而出錯', () => {
  const html = read('語調情緒解析室.html');
  const body = html.slice(html.indexOf('function markTargetProgress'), html.indexOf('$("targetOptions").onclick'));
  assert.match(body, /\$\("targetOptions"\)\.querySelectorAll\("button\[data-target-emotion\]"\)/);
  assert.doesNotMatch(body, /document\.querySelectorAll\("\[data-target-emotion\]"\)/);
});
test('v4.45 頁面自己的標示出錯時，進度列照樣更新；課堂標籤載入時換成實際的課堂代碼', () => {
  const js = read('共用.js');
  assert.match(js, /try \{ options\.onProgress\?\.\(progress\); \} catch \(e\) \{ console\.error\(e\); \}/);
  const mount = js.slice(js.indexOf('function mountHeaderCloudUI'), js.indexOf('const btn = document.createElement("button")'));
  assert.match(mount, /\[data-cloud-room-label\]"\)\.forEach\(el => \{ el\.textContent = getClassCode\(\); \}\)/);
  // 標籤要在「已經掛過就離開」之前更新。
  assert(mount.indexOf('data-cloud-room-label') < mount.indexOf('document.getElementById("cloudPill")'));
});
test('五頁（含 ⓪ 直接問 AI）顯示同一個版本號，資源的快取版本也一致', () => {
  const pages = ['直接問AI.html', 'index.html', '語調情緒解析室.html', '打字語氣測試.html', '情緒對話機器人.html'];
  const versions = pages.map(f => read(f).match(/id="verPill"[^>]*>v([0-9.]+)</)?.[1]);
  assert(versions[0]); assert.deepEqual(versions, pages.map(() => versions[0]));
  for (const f of pages) for (const m of read(f).matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(m[1], versions[0], f);
});
test('換成另一位同學：開新的工作階段代碼；同一人換輪次不換；校準與參考的校正句數跟著代號從頭開始', () => {
  const vm = require('node:vm');
  const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const ctx = { document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }, navigator: {}, localStorage: store(), sessionStorage: store(), console,
    location: { search: '', pathname: '/', hash: '', protocol: 'http:', origin: 'http://x' }, history: { replaceState() {} }, URLSearchParams, setTimeout, clearTimeout, addEventListener() {}, CommunityModel: require('../共同模型.js') };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('共用.js'), ctx);
  const C = ctx.ClassroomCloud, V = ctx.VoiceCore;
  C.setSharedWho('同學甲');
  const first = V.sampleIdentity('同學甲');
  C.setSharedWho('同學甲#R2');
  assert.equal(V.sampleIdentity('同學甲#R2').sessionId, first.sessionId, '同一人換輪次沿用');
  const next = C.assignNewPersonWho('同學甲#R2');
  const second = V.sampleIdentity(next);
  assert.notEqual(second.sessionId, first.sessionId); assert.notEqual(second.participantId, first.participantId);
  C.setSharedWho('同學乙');
  assert.notEqual(V.sampleIdentity('同學乙').sessionId, second.sessionId, '手動改成別人也換新');
  // 參考的校正句數只算同一個匿名代碼的句子。
  const base = { updatedAt: 't1' };
  const rec = { participantId: first.participantId, inputMode: 'microphone', personalBaseline: base, emotionFeedback: 'fits', confirmedEmotion: '平靜自然', acoustics: { meanF0: 120 } };
  assert.equal(V.personalVoiceSamples([rec], first.participantId, base).length, 1);
  assert.equal(V.personalVoiceSamples([rec], second.participantId, base).length, 0);
  const page = read('index.html');
  assert.match(page, /\$\("who"\)\.addEventListener\("change", \(\) => \{[^}]*startScene\(curSceneId\); \}\);/);
});
