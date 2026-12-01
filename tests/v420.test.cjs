const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = read('情緒對話機器人.html');
const shared = read('共用.js');

// Just the DOM boundaries used by the layout. Moving a child detaches it from its old parent.
class Element {
  constructor() {
    this.children = [];
    this.attributes = {};
    this.textContent = '';
    this.hidden = false;
  }
  remove() {
    if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  appendChild(child) {
    child.remove();
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  before(child) {
    child.remove();
    const parent = this.parentNode;
    parent.children.splice(parent.children.indexOf(this), 0, child);
    child.parentNode = parent;
  }
  replaceChildren() { for (const child of [...this.children]) child.remove(); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  toggleAttribute(name, set) {
    if (set) this.setAttribute(name, '');
    else delete this.attributes[name];
  }
}

function harness() {
  const elements = new Map(), storage = new Map(), uploads = [];
  const $ = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  $('mapOverlay').appendChild($('communityMapContent'));
  const ctx = {
    performance:{now:()=>1000},
    $, document: { createElement: () => new Element(), getElementById: $, addEventListener() {} },
    whoNow: () => '同學', timeNow: () => '12:00', appendChatHtml() {}, mediaRecorder: null,
    botTurns: [], busy: false, aiCfg: {provider:'local'}, sessionTypingSamples: [], typingModelState: {},
    ClassroomCloud: { uploadRecord: (kind, record) => uploads.push(record) },
    CommunityModel: require('../共同模型.js'), TypingCommunityModel: require('../打字共同模型.js'),
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, val) => storage.set(key, val) },
    TypingCalibrationEngine: { speakerBaseline: () => null, analyzeTypingWithClassModel: () => ({}) },
    renderTypedTurnEmoAndReply() {}, sizeCommunityProgress() {}, updateCommunityTypingCount() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(shared.split('// ===== 課堂雲端收集器')[0], ctx);
  function load(start, end) {
    const from = html.indexOf(start), to = html.indexOf(end, from);
    assert(from >= 0 && to > from);
    vm.runInContext(html.slice(from, to), ctx);
  }
  load('let wideChat =', 'function compactComposition(');
  load('function updateCommunityEligibility(', 'function renderTurnEmoAndReply(');
  load('function saveBotSample(', 'async function handleBotAudio(');
  load('async function handleBotAudio(', '// ===== 4B.');
  load('const PAUSE_MS =', 'function renderTypedTurnEmoAndReply(');
  load('async function handleTextOnlySend(', '// ===== 5.');
  const add = (modality, words) => {
    const replyEl = new Element(), column = replyEl.appendChild(new Element());
    const cardEl = column.appendChild(new Element()), line = new Element();
    cardEl.querySelector = selector => selector === '[data-community-eligibility]' ? line : null;
    const turn = { modality, replyEl, cardEl, rec: modality === 'typing' ? {text:words} : {transcript:words} };
    ctx.registerTurn(turn);
    return turn;
  };
  return { ctx, $, add, uploads, storage };
}

test('v4.20 三欄依序為有標題的分析、聊天室、位置圖，左欄有空狀態與句次宣告', () => {
  const main = html.split('<main class="line-stage">')[1].split('</main>')[0];
  assert.equal((main.match(/<aside\b/g) || []).length, 2);
  assert.match(main, /<aside[^>]+aria-labelledby="analysisTitle">\s*<h2 id="analysisTitle">這一句，小聆怎麼看<\/h2>[\s\S]*?<\/aside>\s*<section class="line-chat"/);
  assert.match(main, /<\/section>\s*<aside[^>]+aria-labelledby="positionTitle">\s*<h2 id="positionTitle">小聆現在的位置<\/h2>/);
  assert.match(main, /id="analysisStatus" aria-live="polite"/);
  assert(main.includes('跟小聆說一句話或打一句字，這裡會出現它對那一句的看法。'));
  assert.match(html, /matchMedia\("\(min-width: 1180px\)"\)/);
  assert.match(read('編排.css'), /@media\s*\(min-width:\s*1180px\)/);
});

test('v4.20 寬版送出新打字輪自動選中，可用原回覆按鈕切回沒有逐字稿的語音輪', async () => {
  const { ctx, $, add } = harness();
  ctx.setChatLayout(true);
  const first = add('voice', '');
  assert.match($('analysisStatus').textContent, /第 1 句・語音：（沒有辨識到文字）/);
  // Exercise the real text send path with analysis and the HTML parser stubbed.
  ctx.appendChatHtml = markup => {
    const row = new Element(), card = row.appendChild(new Element());
    row.querySelector = selector => selector === '[data-comp-card]' && markup.includes('data-comp-card') ? card : null;
    card.querySelector = () => null;
    return row;
  };
  await ctx.handleTextOnlySend('好啦');
  const second = ctx.botTurns[1];
  assert.equal($('analysisStatus').textContent, '第 2 句・打字：「好啦」');
  assert.equal(second.analysisButton.attributes['aria-pressed'], 'true');
  assert.equal(second.analysisButton.type, 'button');
  assert.equal(second.analysisButton.textContent, '正在看這一句');
  assert.equal(first.cardEl.hidden, true);
  first.analysisButton.onclick();
  assert.equal(second.analysisButton.attributes['aria-pressed'], 'false');
  assert.equal(second.analysisButton.textContent, '看這一句的分析');
  assert.equal(first.analysisButton.attributes['aria-pressed'], 'true');
  assert.equal(first.replyEl.attributes['data-selected'], '');
  assert.equal(second.replyEl.attributes['data-selected'], undefined);
  assert.equal(first.cardEl.hidden, false);
  assert.equal(second.cardEl.hidden, true);
  assert.equal($('analysisEmpty').hidden, true);
});

test('v4.20 來回切換版面能還原各句位置，選取與卡片、位置圖節點保持唯一', () => {
  const { ctx, $, add } = harness();
  const turns = [add('typing','好啦'), add('voice','還行吧')];
  turns[0].analysisButton.onclick();
  const cards = turns.map(t => t.cardEl), homes = cards.map(c => c.parentNode);
  const map = $('communityMapContent'), chart = map.appendChild(new Element());
  $('communityProgress').open = true;
  for (const wide of [true, true, false, true, false]) {
    ctx.setChatLayout(wide);
    assert.equal($('communityProgress').open, false);
    assert.equal(map.parentNode, wide ? $('wideMapSlot') : $('mapOverlay'));
    assert.deepEqual(map.children, [chart]);
    assert.deepEqual($('analysisCards').children, wide ? cards : []);
    for (const [i, turn] of turns.entries()) {
      assert.equal(turn.cardEl, cards[i]);
      assert.equal(turn.cardEl.hidden, wide && i !== 0);
      assert.deepEqual(homes[i].children, wide ? [turn.analysisButton] : [turn.analysisButton,cards[i]]);
    }
  }
});

test('v4.20 搬卡後原回饋事件仍更新同一張卡的採用狀態、保存與補送', () => {
  const {ctx, $, add, uploads, storage} = harness();
  const turn = add('voice','還行吧'), card = turn.cardEl;
  const ac = JSON.parse(read('tests/voice-fixtures.json'))[0].ac;
  Object.assign(turn.rec, {ac, inputMode:'microphone', identity:{participantId:'synthetic', personalBaseline:ac}});
  turn.analysis = {dsp:{}};
  const line = card.querySelector('[data-community-eligibility]');
  const feedback = new Element();
  feedback.dataset = {emotionFeedback:'unsure'};
  card.querySelector = selector => ({
    '[data-community-eligibility]':line, '[data-confirmed-emotion]':{value:'平靜自然'}
  })[selector];
  card.querySelectorAll = () => [feedback];
  ctx.bindVoiceAssessment(card, (value, confirmed) => {
    Object.assign(turn.rec, {emotionFeedback:value, confirmedEmotion:confirmed});
    ctx.saveBotSample(turn);
  });
  ctx.saveBotSample(turn);
  add('typing','好啦');
  ctx.setChatLayout(true);
  turn.analysisButton.onclick();
  feedback.onclick();
  assert.equal(turn.cardEl, $('analysisCards').children[0]);
  assert.equal(card.hidden, false);
  assert.match(line.textContent, /不會拿去教小聆/);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[1].uid, uploads[0].uid);
  const records = JSON.parse(storage.get('bot-measurements-v1'));
  assert.equal(records.length, 1);
  assert.equal(records[0].emotionFeedback, 'unsure');
});

test('v4.20 語音解析期間顯示新句次，解碼失敗恢復上一句，清空後回到空狀態', async () => {
  const { ctx, $, add } = harness();
  ctx.setChatLayout(true);
  const previous = add('typing','好啦');
  let rejectDecode;
  const decoding = new Promise((_, reject) => { rejectDecode = reject; });
  ctx.AudioContext = class { decodeAudioData() { return decoding; } async close() {} };
  ctx.URL = {createObjectURL: () => 'blob:offline'};
  ctx.appendChatHtml = () => new Element();
  $('dockErr').style = {};
  const pending = ctx.handleBotAudio({arrayBuffer:async () => new ArrayBuffer(0)});
  assert.match($('analysisStatus').textContent, /第 2 句・語音：正在看這一句/);
  assert(previous.cardEl.hidden);
  rejectDecode(Error('測試用解碼錯誤'));
  await pending;
  assert.equal(previous.cardEl.hidden, false);
  assert.match($('analysisStatus').textContent, /第 1 句・打字/);
  ctx.resetBotChat();
  assert.equal($('analysisCards').children.length, 0);
  assert.equal($('analysisStatus').textContent, '');
  assert.equal($('analysisEmpty').hidden, false);
});

test('v4.20 示範語音的標記隨原輪次保存，搬卡後回饋仍走既有的雲端略過規則', async () => {
  const {ctx, $, storage} = harness();
  const submissionResults = [];
  // Run the real upload entry point. Any attempt to advance to cloud access fails this test.
  const uploadSource = shared.slice(shared.indexOf('  const isDemoRecord ='), shared.indexOf('  window.addEventListener("online",flushSampleQueue)'));
  vm.runInContext(uploadSource, ctx);
  ctx.isCloudEnabled = () => { throw Error('示範音檔不應走到連線檢查'); };
  ctx.ClassroomCloud.uploadRecord = (...args) => submissionResults.push(ctx.uploadRecord(...args));
  ctx.AudioContext = class { async decodeAudioData() { return {}; } async close() {} };
  ctx.URL = {createObjectURL: () => 'blob:demo'};
  ctx.modelState = {};
  ctx.ClassCalibrationEngine = {analyzeWithClassModel: () => ({dsp:{}})};
  Object.assign(ctx.VoiceCore, {
    prepareAudioForAI: () => ({}), extractProsodyFeatures: () => ({metrics:{}}),
    getVoiceBaseline: () => null, encodeWavBase64FromFloat: () => 'offline'
  });
  ctx.renderTurnEmoAndReply = () => {};
  ctx.appendChatHtml = () => {
    const row = new Element(), card = row.appendChild(new Element());
    const line = new Element();
    row.querySelector = () => card;
    card.querySelector = () => line;
    return row;
  };
  $('dockErr').style = {};
  $('manualTextInp').value = '本機示範';
  ctx.setChatLayout(true);
  await ctx.handleBotAudio({arrayBuffer:async () => new ArrayBuffer(0)}, {isPreset:true});
  const [turn] = ctx.botTurns;
  assert.equal(turn.cardEl.parentNode, $('analysisCards'));
  assert.match(turn.cardEl.querySelector('[data-community-eligibility]').textContent, /不會拿去教小聆/);
  ctx.setChatLayout(false);
  turn.rec.emotionFeedback = 'fits';
  ctx.saveBotSample(turn);
  assert.equal(JSON.parse(storage.get('bot-measurements-v1'))[0].isPreset, true);
  assert.equal(submissionResults.length, 2);
  for (const result of await Promise.all(submissionResults)) assert(result.skipped && result.demo);
});

test('v4.21 四頁版本、資源與筆數模板一致', () => {
  for (const file of ['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html']) {
    const page = read(file);
    assert.match(page, /id="verPill"[^>]*>v4\.53<\/span>/);
    const assets = [...page.matchAll(/(?:src|href)="([^"]+\.(?:css|js)(?:\?[^"]*)?)"/g)];
    assert(assets.length > 0);
    for (const [, asset] of assets) assert.match(asset, /\?v=4\.53$/);
    if (['index.html','語調情緒解析室.html'].includes(file)) assert(page.includes('v4.53 · ${j.count} 筆'));
  }
});
