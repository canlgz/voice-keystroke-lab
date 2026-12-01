// v4.25：第一次來會卡死的三個地方——麥克風被擋、打字站送出沒反應、換麥克風後校準不算
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const shared = read('共用.js');
const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, `找不到 ${a}`); return src.slice(i, j); };
const PAGES = ['index.html', '語調情緒解析室.html', '打字語氣測試.html', '情緒對話機器人.html'];

function micErrorText() {
  const ctx = vm.createContext({});
  vm.runInContext(between(shared, 'function micErrorText(', 'function pauseWarmMic(') + ';this.f=micErrorText;', ctx);
  return ctx.f;
}

test('麥克風錯誤一律是中文說明，被擋時教同學怎麼打開', () => {
  const f = micErrorText();
  const denied = [{name:'NotAllowedError', message:'Permission denied'}, {message:'Permission denied'}, {name:'SecurityError', message:''}];
  for (const e of denied) { assert.match(f(e), /麥克風被擋住了/); assert.match(f(e), /允許/); assert.match(f(e), /重新整理/); }
  assert.match(f({name:'NotFoundError', message:'Requested device not found'}), /找不到麥克風/);
  assert.match(f({name:'NotReadableError', message:'Could not start audio source'}), /占用/);
  for (const e of [...denied, {name:'NotFoundError', message:'Requested device not found'}, {name:'TypeError', message:'x is undefined'}, null, {}]) {
    assert.doesNotMatch(f(e), /[A-Za-z]{4,}/, '不能把英文錯誤直接給同學看');
  }
});

test('程式自己寫的中文錯誤原樣保留', () => {
  const own = '這段基準錄音的語音不足或品質不佳，請用平常聲音連續念完三句，約 10 秒再試一次。';
  assert.equal(micErrorText()({message: own}), own);
});

test('同學看得到的訊息不再叫人改開 localhost:8770', () => {
  for (const f of PAGES) assert(!read(f).includes('localhost:8770'), f);
  assert.equal(shared.split('localhost:8770').length - 1, 1, '共用.js 只剩本機自動轉址那一處');
  assert(shared.includes('throw new Error("這個瀏覽器不能錄音。請改用電腦版 Chrome 打開這一頁。")'));
  for (const f of ['index.html', '語調情緒解析室.html', '情緒對話機器人.html']) {
    assert(read(f).includes('VoiceCore.micErrorText(e)'), f);
    assert(!/音準校準失敗|無法取得麥克風權限|無法開啟麥克風權限/.test(read(f)), `${f} 不留舊的錯誤訊息`);
  }
});

function micChanged(profileDevice, liveDevice) {
  const store = {'k': JSON.stringify(profileDevice === undefined ? {} : {'同學甲': {deviceId: profileDevice}})};
  const ctx = vm.createContext({localStorage: {getItem: k => store[k] ?? null}});
  vm.runInContext(`let warmStream = ${liveDevice ? `{getAudioTracks:()=>[{getSettings:()=>({deviceId:${JSON.stringify(liveDevice)}})}]}` : 'null'};
    const CAL_PROFILE_KEY='k'; function baseWhoKey(w){return w;}
    ${between(shared, 'function voiceBaselineMicChanged(', 'function saveVoiceBaseline(')}
    this.r = voiceBaselineMicChanged('同學甲');`, ctx);
  return ctx.r;
}

test('換麥克風才算換：同一支、還沒開麥克風、沒校準過、舊基準沒記裝置都不算', () => {
  assert.equal(micChanged('mic-A', 'mic-B'), true);
  assert.equal(micChanged('mic-A', 'mic-A'), false);
  assert.equal(micChanged('mic-A', null), false);
  assert.equal(micChanged(undefined, 'mic-B'), false);
  assert.equal(micChanged(null, 'mic-B'), false);
});

function requireCal(changed, address) {
  const el = {textContent: '', style: {}};
  const ctx = vm.createContext({
    VoiceCore: {hasPersonalVoiceBaseline: b => !!b, getVoiceBaseline: () => null, voiceBaselineMicChanged: () => changed},
    document: {getElementById: () => null}, window: {}
  });
  vm.runInContext(between(shared, 'function requireVoiceCalibration(', 'function renderVoiceCorrection(') + ';this.f=requireVoiceCalibration;', ctx);
  return {ok: ctx.f('microphone', '同學甲', el, address ? {address} : {}), el};
}

test('換了麥克風會擋下錄音，並明講要用現在這支重新校準', () => {
  const self = requireCal(true, 'self');
  assert.equal(self.ok, false);
  assert.match(self.el.textContent, /^你換了麥克風/);
  assert.match(self.el.textContent, /重新校準 10 秒/);
  assert.equal(self.el.style.display, 'block');
  assert.match(requireCal(true).el.textContent, /^同學，你換了麥克風/);
  assert.match(requireCal(false, 'self').el.textContent, /請先完成第 1 步/);
});

test('① 和 ② 都在麥克風打開之後、開始錄音之前檢查有沒有換麥克風', () => {
  for (const [f, who] of [['index.html', 'whoNow()'], ['語調情緒解析室.html', 'labWho()']]) {
    const src = read(f);
    const body = between(src, 'async function toggleMic()', 'new MediaRecorder(recStream)');
    const open = body.indexOf('await VoiceCore.getWarmMicStream()');
    const check = body.indexOf(`VoiceCore.voiceBaselineMicChanged(${who})`);
    assert(open > 0 && check > open, f);
    const guard = body.slice(check, body.indexOf('return;', check));
    assert(guard.includes('VoiceCore.pauseWarmMic()') && guard.includes('renderCalUI()') && guard.includes('requireVoiceCalibration('), f);
  }
});

function typingStation({value, keys}) {
  const html = read('打字語氣測試.html');
  const warn = {textContent: '', style: {display: 'none'}};
  const inp = {value, focused: 0, focus() { this.focused++; }};
  const ctx = vm.createContext({
    $: id => id === 'pasteWarn' ? warn : id === 'chatInp' ? inp : null,
    setTimeout: () => 1, clearTimeout() {}, activeTrial: {keys}, passed: false
  });
  vm.runInContext(between(html, 'function showTypingHint(', '  const { turn, sc, keys') + 'passed = true; }', ctx);
  vm.runInContext('submitReply()', ctx);
  return {warn, inp, passed: ctx.passed};
}

test('③ 打字站：送不出去時說明原因，不是按了沒反應', () => {
  const noKeys = typingStation({value: '今天下午三點在教室門口集合。', keys: []});
  assert.equal(noKeys.passed, false);
  assert.equal(noKeys.warn.style.display, 'block');
  assert.match(noKeys.warn.textContent, /沒有記到按鍵/);
  assert.match(noKeys.warn.textContent, /重打這句/);

  const empty = typingStation({value: '   ', keys: [{down: 1}]});
  assert.equal(empty.passed, false);
  assert.equal(empty.warn.style.display, 'block');
  assert.match(empty.warn.textContent, /還沒打字/);
  assert.equal(empty.inp.focused, 1);

  const ok = typingStation({value: '今天下午三點在教室門口集合。', keys: [{down: 1}]});
  assert.equal(ok.passed, true);
  assert.equal(ok.warn.style.display, 'none');
  assert(read('打字語氣測試.html').includes('id="pasteWarn" role="alert"'));
});

test('四頁版本是 v4.53', () => {
  for (const f of PAGES) {
    const html = read(f);
    assert(html.includes('title="網頁版本號">v4.53<'), f);
    for (const m of html.matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(m[1], '4.53', f);
  }
});
