const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const gas = fs.readFileSync(path.join(__dirname, '..', '雲端收集器_AppsScript.gs'), 'utf8');
const NEW = ['課堂總覽', '① 聲音校準室', '② 話中有話（含④小聆語音）', '③ 打字節奏站（含④小聆打字）'];

function book(names, opts = {}) {
  const props = new Map(), log = [];
  let tabs = names.map(name => ({name, rows:[name + ' 的資料']}));
  let active = null;
  const wrap = tab => ({getName:() => tab.name, setName:n => { log.push(`rename ${tab.name}→${n}`); tab.name = n; }, _tab:tab});
  const ss = {
    getSheets:() => tabs.map(wrap),
    setActiveSheet:s => { active = s._tab; },
    moveActiveSheet:pos => {
      if (opts.moveFails) throw new Error('不能搬');
      tabs = tabs.filter(t => t !== active); tabs.splice(pos - 1, 0, active);
    }
  };
  const ctx = {
    PropertiesService:{getScriptProperties:() => ({getProperty:k => props.get(k) || null, setProperty:(k, v) => props.set(k, v), deleteProperty:k => props.delete(k)})},
    LockService:{getScriptLock:() => ({tryLock:() => true, releaseLock() {}})},
    SpreadsheetApp:{openById:() => ss},
    ContentService:{MimeType:{JSON:'json'}, createTextOutput:text => ({text, setMimeType() { return this; }})}
  };
  vm.createContext(ctx); vm.runInContext(gas, ctx);
  return {ctx, props, log, order:() => tabs.map(t => t.name), rows:() => Object.fromEntries(tabs.map(t => [t.name, t.rows[0]]))};
}

test('頁籤名字對應網站四頁', () => {
  const h = book([]);
  const names = vm.runInContext('SHEET_NAMES', h.ctx);
  assert.deepEqual([names.overview, names.prosody, names.voice, names.typing], NEW);
});

test('舊頁籤只改名、照 總覽→①→②→③ 排，資料不動，其他頁籤留在後面', () => {
  const h = book(['語音對話實測', '老師自己的筆記', '打字節奏實測', '課堂總覽', '語調剖析紀錄']);
  h.ctx.openClassSheet_();
  assert.deepEqual(h.order(), [...NEW, '老師自己的筆記']);
  assert.deepEqual(h.rows(), {
    '課堂總覽':'課堂總覽 的資料', '① 聲音校準室':'語調剖析紀錄 的資料',
    '② 話中有話（含④小聆語音）':'語音對話實測 的資料', '③ 打字節奏站（含④小聆打字）':'打字節奏實測 的資料',
    '老師自己的筆記':'老師自己的筆記 的資料'
  });
  assert.equal(h.props.get('SHEET_TABS_ORDER'), 'ok');
});

test('做過一次就不再動；新舊名字同時存在時不覆蓋', () => {
  const h = book(['課堂總覽', '語音對話實測', '打字節奏實測', '語調剖析紀錄']);
  h.ctx.openClassSheet_();
  const renames = h.log.length;
  h.ctx.openClassSheet_();
  assert.equal(h.log.length, renames);
  assert.equal(renames, 3);

  const both = book(['課堂總覽', '語調剖析紀錄', '① 聲音校準室']);
  both.ctx.openClassSheet_();
  assert.equal(both.log.length, 0);
  assert(both.order().includes('語調剖析紀錄'));
});

test('搬位置失敗時名字仍然改好，並記下原因，不讓收資料中斷', () => {
  const h = book(['語音對話實測', '課堂總覽'], {moveFails:true});
  assert.doesNotThrow(() => h.ctx.openClassSheet_());
  assert(h.order().includes('② 話中有話（含④小聆語音）'));
  assert.equal(h.props.get('SHEET_TABS_VERSION'), '2');
  assert.match(h.props.get('SHEET_TABS_ORDER'), /不能搬/);
});

test('寫入與讀取都經過會整理頁籤的入口', () => {
  assert.equal(gas.split('SpreadsheetApp.openById(SPREADSHEET_ID)').length - 1, 1);
  assert.equal(gas.split('var ss = openClassSheet_();').length - 1, 3);
});
