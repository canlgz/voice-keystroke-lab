const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const CommunityModel = require('../共同模型.js');
const TypingCommunityModel = require('../打字共同模型.js');
const labels = CommunityModel.labels;
const status = (users = 1, extra = {}) => ({ users, usableSamples: 2,
  counts: Object.fromEntries(labels.map((e, i) => [e, i === 0 || i === 2 ? 1 : 0])), ...extra });
const model = (typing = false) => ({ schema: typing ? TypingCommunityModel.schema : CommunityModel.schema,
  version: 'synthetic-v419', centroids: Object.fromEntries(labels.map((e, i) => [e, typing ? [Array(7).fill(i)] : Array(6).fill(i)])),
  validation: { method: 'leave-one-user-out', users: 12, samples: 60, macroF1: 0.68, recall: [0.6, 0.6, 0.6, 0.6, 0.6] } });
const plain = x => JSON.parse(JSON.stringify(x));
function harness() {
  const elements = new Map(), listeners = {}, storage = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', textContent: '', hidden: false, getBoundingClientRect: () => ({ width: 320 }) });
    return elements.get(id);
  };
  const ctx = { CommunityModel, TypingCommunityModel, $, EMOS: labels, botTurns: [], navigator: {},
    localStorage: { getItem: key => storage.get(key) || null },
    document: { getElementById: $, addEventListener: (name, fn) => { listeners[name] = fn; } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0], ctx);
  const html = read('情緒對話機器人.html');
  vm.runInContext(html.slice(html.indexOf('window.activeCommunityModel = null;'), html.indexOf('$("refreshCommunityBtn").onclick')), ctx);
  return { ctx, $, listeners, storage, map: ctx.VoiceCore.communityMap };
}

test('v4.19 未滿門檻與非數字成績保持 unknown／null，不把缺值轉成 0', () => {
  const { map } = harness();
  for (const macroF1 of [undefined, null, NaN, Infinity, '0.42']) {
    const s = status(1, { macroF1 });
    const result = map(s, null, { status: s }, null, true);
    for (const point of [result.voice, result.typing]) assert.deepEqual(plain(point), { x: 1, y: null, state: 'unknown' });
    assert.match(result.ariaLabel, /語音小聆：1 位同學，還沒辦法驗證。打字小聆：1 位同學，還沒辦法驗證。/);
  }
});

test('v4.19 公開成績 0.42 是 scored，零分也是有效成績', () => {
  const { map } = harness();
  for (const macroF1 of [0, 0.42, 1]) {
    const s = status(10, { macroF1 });
    const result = map(s, null, { status: s }, null, true);
    for (const p of [result.voice, result.typing]) assert.deepEqual(plain(p), { x: 10, y: macroF1, state: 'scored' });
  }
});

test('v4.19 通過驗收才用啟用模型補分數；公開成績優先，保留舊版仍 active', () => {
  const { map } = harness(), voice = model(), typing = model(true), s = status(12);
  assert(CommunityModel.accepts(voice)); assert(TypingCommunityModel.accepts(typing));
  const active = map(s, voice, { status: s }, typing, true);
  for (const p of [active.voice, active.typing]) assert.deepEqual(plain(p), { x: 12, y: 0.68, state: 'active' });
  const failed = status(12, { macroF1: 0.42, passed: false });
  const retained = map(failed, voice, { status: failed }, typing, true);
  for (const p of [retained.voice, retained.typing]) assert.deepEqual(plain(p), { x: 12, y: 0.42, state: 'active' });
  for (const bad of [{ ...voice, validation: { ...voice.validation, macroF1: 0.54 } }, { ...voice, schema: 'old' }]) {
    assert.equal(map(s, bad, null, null, true).voice.y, null);
    assert.equal(map(s, bad, null, null, true).voice.state, 'unknown');
  }
});

test('v4.19 離線或語音統計讀不到時兩軌 offline，不繪製過期點', () => {
  const { ctx, map } = harness();
  for (const [s, online] of [[status(12), false], [null, true], [{}, true], [status(-1), true], [status(1, { counts: {} }), true]]) {
    const result = map(s, model(), { status: status(15) }, model(true), online);
    for (const p of [result.voice, result.typing]) assert.deepEqual(plain(p), { x: null, y: null, state: 'offline' });
    assert.doesNotMatch(ctx.renderCommunityMapSVG(result), /data-map-point=/);
  }
});

test('v4.19 只有打字缺資料時語音照常，右側沿用三種缺資料原因', () => {
  const { ctx, $, map } = harness();
  for (const [typing, reason] of [[undefined, /雲端服務尚未更新/], [{}, /共同數據庫的打字進度暫時無法讀取/]]) {
    const result = map(status(), null, typing, null, true);
    assert.equal(result.voice.state, 'unknown'); assert.equal(result.typing.state, 'offline');
    const svg = ctx.renderCommunityMapSVG(result);
    assert.match(svg, /data-map-point="voice"/); assert.doesNotMatch(svg, /data-map-point="typing"/);
    assert.match(result.ariaLabel, reason);
    ctx.renderCommunityProgress(status(), true, typing);
    assert.equal($('communityProgressSummary').textContent, '小聆現在的位置｜語音 1／10 位・打字 —');
    assert.match($('communityTypingState').textContent, reason);
  }
  ctx.renderCommunityProgress(null, false);
  assert.equal($('communityProgressSummary').textContent, '小聆現在的位置｜目前沒有連線');
  assert.equal($('communityTypingState').textContent, '目前沒有連線，看不到共同數據庫的打字進度');
});

test('v4.19 橫軸至少 12，涵蓋兩軌 15 位或更多同學；純函式不改輸入', () => {
  const { map } = harness();
  const voice = status(15), typing = { status: status(18) }, active = model();
  const before = JSON.stringify({ voice, typing, active });
  Object.freeze(voice); Object.freeze(typing.status); Object.freeze(typing); Object.freeze(active);
  assert.equal(map(voice, active, typing, null, true).xMax, 18);
  assert.equal(map(status(), null, null, null, true).xMax, 12);
  assert.equal(map(voice, null, null, null, true).xMax, 15);
  assert.equal(JSON.stringify({ voice, typing, active }), before);
});

test('v4.19 SVG 包含座標、兩條門檻、啟用區、兩種形狀與完整 aria-label', () => {
  const { ctx, map } = harness();
  const result = map(status(1), null, { status: status(2) }, null, true);
  const svg = ctx.renderCommunityMapSVG(result, 320);
  assert.match(svg, /role="img" aria-label="語音小聆：1 位同學，還沒辦法驗證。打字小聆：2 位同學，還沒辦法驗證。"/);
  for (const text of ['10 位', '0.55', '可以啟用', '有合格資料的同學（位）', '驗證成績（拿沒看過的同學來測）', '語音小聆', '打字小聆']) assert(svg.includes(text));
  assert.equal((svg.match(/<line class="community-map-threshold"/g) || []).length, 2);
  assert.match(svg, /data-map-point="voice"[^>]*><circle/);
  assert.match(svg, /data-map-point="typing"[^>]*><path/);
  assert.match(read('編排.css'), /community-map-chart svg[^}]*font-size:13px/);
});

test('v4.19 未驗證空心點在 0 軸下獨立帶狀區，兩個同位置標籤錯開', () => {
  const { ctx, map } = harness();
  const svg = ctx.renderCommunityMapSVG(map(status(), null, { status: status() }, null, true));
  assert.match(svg, /還沒辦法驗證（未滿 10 位）/);
  assert.equal((svg.match(/class="community-map-hollow"/g) || []).length, 2);
  const zero = Number(svg.match(/class="community-map-axis" d="M [\d.]+ [\d.]+ V ([\d.]+)/)[1]);
  const dot = Number(svg.match(/class="community-map-hollow" cx="[\d.]+" cy="([\d.]+)"/)[1]);
  assert(dot > zero);
  const ys = [...svg.matchAll(/data-map-label="\w+" x="[\d.]+" y="([\d.]+)"/g)].map(m => +m[1]);
  assert(Math.abs(ys[0] - ys[1]) >= 19);
});

test('v4.19 已啟用點外圈與標籤，重疊／接近上邊界的標籤不相蓋', () => {
  const { ctx, map } = harness();
  for (const score of [0, 0.55, 0.68, 1]) {
    const s = status(10, { macroF1: score });
    const result = map(s, model(), { status: s }, model(true), true);
    const svg = ctx.renderCommunityMapSVG(result, 300);
    assert.equal((svg.match(/class="community-map-ring"/g) || []).length, 2);
    assert.match(svg, /語音小聆・已啟用/); assert.match(svg, /打字小聆・已啟用/);
    assert.match(result.ariaLabel, /驗證成績.*已啟用/);
    const ys = [...svg.matchAll(/data-map-label="\w+" x="[\d.]+" y="([\d.]+)"/g)].map(m => +m[1]);
    assert(Math.abs(ys[0] - ys[1]) >= 19);
  }
});

test('v4.19 離線 SVG 仍有軸線與門檻、說明連線狀態，不產生點', () => {
  const { ctx, map } = harness();
  const svg = ctx.renderCommunityMapSVG(map(null, null, null, null, false));
  for (const text of ['10 位', '0.55', '可以啟用', '目前沒有連線', '看不到共同數據庫進度']) assert(svg.includes(text));
  assert.doesNotMatch(svg, /data-map-point=/);
});

test('v4.19 實際 render 保留兩軌計數、既有狀態與本機輪數，移除四條進度條及長註解', () => {
  const { ctx, $, storage } = harness(), s = status();
  storage.set('bot-measurements-v1', JSON.stringify([{ inputMode: 'typing' }]));
  ctx.renderCommunityProgress(s, true, { status: s });
  assert.equal($('communityProgressSummary').textContent, '小聆現在的位置｜語音 1／10 位・打字 1／10 位');
  for (const id of ['communityProgressMetrics', 'communityTypingMetrics']) {
    const text = $(id).innerHTML.replace(/<[^>]+>/g,'');
    assert.match(text, /1／10 位[\s\S]*2／50 筆/);
    for (const count of ['開心1 筆', '平靜0 筆', '嘲諷1 筆', '生氣0 筆', '委屈0 筆']) assert(text.includes(count), count);
    assert.doesNotMatch($(id).innerHTML, /<progress/);
  }
  assert.equal($('communityProgressState').textContent, ctx.VoiceCore.communityProgress(s).text);
  assert.equal($('communityTypingState').textContent, ctx.TypingCommunityUI.progress({ status: s }).text);
  assert.equal($('communityModelStatus').textContent, $('communityProgressState').textContent);
  assert.match($('communityTypingCount').textContent, /已存 1 輪/);
  const panel = read('情緒對話機器人.html').split('<details class="community-progress"')[1].split('</details>')[0];
  assert.doesNotMatch(panel, /<progress|community-note|每種心情至少要 3 位同學/);
  assert(panel.includes('長條上的直線是門檻。人數、資料、考試三關都過，而且每種語氣都至少認得出 3 成，才會啟用。這是工程門檻，不是準確率保證。'));
});

test('v4.19 關閉按鈕與 Esc 收合、焦點回 summary；高度取聊天 70% 且不蓋輸入列', () => {
  const { ctx, $, listeners } = harness();
  let focused = 0, cap, resize;
  const summary = { focus: () => focused++ }, chat = { clientHeight: 800 };
  Object.assign($('communityProgress'), { open: true, contains: el => el === summary || el === $('closeCommunityProgress'),
    querySelector: () => summary, closest: () => chat, style: { setProperty: (key, value) => { cap = value; } },
    addEventListener: (name, fn) => { listeners[name] = fn; } });
  $('chatFeed').getBoundingClientRect = () => ({ height: 600 });
  ctx.requestAnimationFrame = fn => fn();
  const observed = [];
  ctx.ResizeObserver = class { constructor(fn) { resize = fn; } observe(el) { observed.push(el); } };
  ctx.initCommunityMapPanel(); assert.equal(cap, '560px');
  assert.deepEqual(observed, [chat, $('chatFeed'), $('communityMapChart')]);
  $('chatFeed').getBoundingClientRect = () => ({ height: 200 }); resize(); assert.equal(cap, '200px');
  let prevented = false;
  ctx.document.activeElement = $('closeCommunityProgress');
  listeners.keydown({ key: 'Escape', preventDefault: () => { prevented = true; } });
  assert.equal($('communityProgress').open, false); assert(prevented); assert.equal(focused, 1);
  $('communityProgress').open = true;
  ctx.document.activeElement = $('manualTextInp');
  $('closeCommunityProgress').onclick();
  assert.equal($('communityProgress').open, false); assert.equal(focused, 1);
  prevented = false; $('communityProgress').open = true;
  listeners.keydown({ key: 'Tab', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false); assert.equal($('communityProgress').open, true);
  const html = read('情緒對話機器人.html');
  assert.match(html, /<details class="community-progress" id="communityProgress">\s*<summary>/);
});

test('v4.19 四頁 ver-pill、筆數模板、每個靜態資源版本一致', () => {
  for (const file of ['index.html', '語調情緒解析室.html', '打字語氣測試.html', '情緒對話機器人.html']) {
    const html = read(file);
    assert.match(html, /id="verPill"[^>]*>v4\.34<\/span>/);
    assert.doesNotMatch(html, /\?v=4\.18|>v4\.18<|`v4\.18 ·/);
    for (const resource of html.matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(resource[1], '4.34');
    if (file === 'index.html' || file === '語調情緒解析室.html') assert.match(html, /`v4\.34 · \$\{j.count\} 筆`/);
  }
});
