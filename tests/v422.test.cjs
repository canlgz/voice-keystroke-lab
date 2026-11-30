const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const shared = read('共用.js');

function helpers() {
  const start = shared.indexOf('function recordOrigin(');
  const end = shared.indexOf('function renderVoiceJourney(');
  assert(start > 0 && end > start);
  const ctx = {esc: s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
  vm.createContext(ctx);
  vm.runInContext(shared.slice(start, end) +
    ';this.api={recordOrigin,recordOriginLabel,recordOriginChip,recordTimeText,recordOriginCounts};', ctx);
  return ctx.api;
}

test('v4.22 紀錄來源：示範 → 遠端拉回 → 匯入檔 → 我的 → 這台裝置其他人', () => {
  const h = helpers();
  assert.equal(h.recordOrigin({who:'同學甲', isPreset:true, pulledFromCloud:true}, '同學甲'), 'demo');
  assert.equal(h.recordOrigin({who:'同學甲', isDemo:true}, '同學甲'), 'demo');
  assert.equal(h.recordOrigin({who:'同學甲', pulledFromCloud:true}, '同學甲'), 'class');
  assert.equal(h.recordOrigin({who:'同學甲', importedFromFile:true}, '同學甲'), 'file');
  assert.equal(h.recordOrigin({who:'同學甲'}, '同學甲'), 'mine');
  assert.equal(h.recordOrigin({who:'同學乙'}, '同學甲'), 'other');
  assert.equal(h.recordOrigin({}, '同學甲'), 'other');
  assert.equal(h.recordOriginLabel({who:'同學乙'}, '同學甲'), '這台裝置・同學乙');
  assert.equal(h.recordOriginLabel({who:'同學甲'}, '同學甲', '我打的'), '我打的');
  assert.equal(h.recordOriginLabel({pulledFromCloud:true}, '同學甲'), '遠端拉回');
  const chip = h.recordOriginChip({who:'<b>'}, '同學甲');
  assert.match(chip, /data-origin="other"/);
  assert(!chip.includes('<b>'));
});

test('v4.22 來源小計：全是自己的不算混合，有別人或拉回才列出小計', () => {
  const h = helpers();
  const own = h.recordOriginCounts([{who:'同學甲'}, {who:'同學甲', isPreset:true}], '同學甲');
  assert.equal(own.mixed, false);
  const mixed = h.recordOriginCounts([{who:'同學甲'}, {who:'同學乙', pulledFromCloud:true}, {who:'同學乙'}], '同學甲');
  assert.equal(mixed.mixed, true);
  assert.equal(mixed.text, '我錄的 1・這台裝置其他人 1・遠端拉回 1');
});

test('v4.22 建立時間：今天、昨天、較早、缺漏', () => {
  const h = helpers();
  const now = new Date(2026, 10, 29, 15, 0);
  assert.equal(h.recordTimeText(new Date(2026, 10, 29, 9, 5).toISOString(), now), '今天 09:05');
  assert.equal(h.recordTimeText(new Date(2026, 10, 28, 23, 59).toISOString(), now), '昨天 23:59');
  assert.equal(h.recordTimeText(new Date(2026, 10, 15, 14, 30).toISOString(), now), '11/15 14:30');
  assert.equal(h.recordTimeText('', now), '時間不明');
  assert.equal(h.recordTimeText(undefined, now), '時間不明');
  assert.equal(h.recordTimeText('不是時間', now), '時間不明');
});

test('v4.22 拉取與匯入只標新加入的紀錄，上傳前拿掉本機標記', () => {
  assert.match(read('語調情緒解析室.html'), /if \(!exist\.has\(item\.uid\)\) \{ exist\.add\(item\.uid\); item\.pulledFromCloud = true; records\.unshift\(item\)/);
  assert.match(read('index.html'), /exist\.add\(item\.uid\);\s+item\.pulledFromCloud = true;\s+records\.push\(item\)/);
  assert.match(read('index.html'), /records\.push\(\{ \.\.\.r, uid, importedFromFile: true \}\)/);
  assert.match(read('打字語氣測試.html'), /exist\.add\(item\.uid\);\s+item\.pulledFromCloud = true;\s+realRows\.push\(item\)/);
  assert.match(shared, /delete cleanRecord\.pulledFromCloud;delete cleanRecord\.importedFromFile;\s+const item=\{uid:rec\.uid,branch,record:cleanRecord,/);
  assert(!shared.includes('record:JSON.parse(JSON.stringify(rec))'));
});

test('v4.22 ① 清單每筆標出來源、時間與語氣三方，校正後重畫', () => {
  const page = read('語調情緒解析室.html');
  const list = page.slice(page.indexOf('function renderHistList()'), page.indexOf('function renderCalUI()'));
  for (const text of ['recordOriginChip(r, me)', 'recordTimeText(r.timestamp)', '想演：', '機器聽到：', '我的校正：', 'data-demo-local', '這台裝置上的紀錄'])
    assert(list.includes(text), text);
  assert.match(page, /id="histTitle">我的紀錄<\/span>（<span id="histCount">/);
  assert.match(page, /dispatchLab\(\{type:"feedback", record:rec\}\);\s+renderHistList\(\);/);
  assert.match(page, /\$\("who"\)\.addEventListener\("change", renderHistList\)/);
});

test('v4.22 ②③ 明細表有時間與來源兩欄', () => {
  for (const [file, mine] of [['index.html', 'whoNow())'], ['打字語氣測試.html', 'whoNow(), "我打的")']]) {
    const page = read(file);
    assert.match(page, /<th>#<\/th><th>時間<\/th><th>受測者<\/th><th>來源<\/th>/);
    assert(page.includes(`recordOriginChip(r, ${mine}`), file);
    assert(page.includes('esc(recordTimeText(r.timestamp))'), file);
    assert(page.includes('colspan="10"'), file);
  }
});

test('v4.22 四頁版本與快取網址', () => {
  for (const file of ['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html']) {
    const page = read(file);
    assert.match(page, /id="verPill"[^>]*>v4\.46</);
    for (const [, url] of page.matchAll(/(?:src|href)="([^"]+\.(?:css|js)(?:\?[^"]*)?)"/g)) assert.match(url, /\?v=4\.46$/);
  }
});

test('v4.23 外部 AI 金鑰先藏起來：三頁固定用本機分析，已存的金鑰不使用也不覆蓋', () => {
  const start = shared.indexOf('const EXTERNAL_AI_ENABLED');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(shared.slice(start, shared.indexOf('if (!EXTERNAL_AI_ENABLED && typeof document')) + ';this.api={EXTERNAL_AI_ENABLED,localOnlyAiCfg};', ctx);
  assert.equal(ctx.api.EXTERNAL_AI_ENABLED, false);
  const cfg = ctx.api.localOnlyAiCfg({provider:'gemini', gemKey:'x'.repeat(30), oaiKey:'y'.repeat(30), gemModel:'m'});
  assert.equal(cfg.provider, 'local'); assert.equal(cfg.gemKey, ''); assert.equal(cfg.oaiKey, ''); assert.equal(cfg.gemModel, 'm');
  for (const file of ['index.html', '語調情緒解析室.html']) {
    const page = read(file);
    assert(page.includes('let aiCfg = localOnlyAiCfg(loadCfg());'), file);
    assert.match(page, /function saveCfg\(\) \{\n  if \(!EXTERNAL_AI_ENABLED\) \{ renderProviderUI\(\); return; \}/);
  }
  assert(read('情緒對話機器人.html').includes('return localOnlyAiCfg(cfg);'));
  assert(read('共用.css').includes('html.local-ai-only :is(#engineBtn, #apiPanel, [data-external-ai])'));
});
