const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const gas = fs.readFileSync(path.join(__dirname, '..', '雲端收集器_AppsScript.gs'), 'utf8');

function load(sheets = {}) {
  const props = new Map(), writes = [];
  const sheetOf = name => sheets[name] && {
    getLastRow:() => sheets[name].length + 1,
    getRange:(row, col, n) => ({
      getValues:() => sheets[name].slice(row - 2, row - 2 + n).map(r => [r[col - 1]]),
      setValues:vals => { writes.push(name); vals.forEach((v, i) => { sheets[name][row - 2 + i][col - 1] = v[0]; }); }
    })
  };
  const ctx = {
    PropertiesService:{getScriptProperties:() => ({getProperty:k => props.get(k) || null, setProperty:(k, v) => props.set(k, v)})},
    // Apps Script 的 formatDate：這裡只模擬 Asia/Taipei（固定 +8、沒有日光節約）。
    Utilities:{formatDate:(d, tz, fmt) => {
      assert.equal(tz, 'Asia/Taipei'); assert.equal(fmt, 'yyyy-MM-dd HH:mm:ss');
      return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
    }}
  };
  vm.createContext(ctx); vm.runInContext(gas, ctx);
  return {ctx, props, writes, ss:{getSheetByName:sheetOf}};
}

test('時間欄寫台灣時間，跨日也對', () => {
  const {ctx} = load();
  assert.equal(ctx.taipeiTime_('2026-11-29T03:20:03.099Z'), '2026-11-29 11:20:03');
  assert.equal(ctx.taipeiTime_('2026-11-29T18:05:00.000Z'), '2026-11-30 02:05:00');
  assert.equal(ctx.taipeiTime_('不是時間'), '不是時間');
  assert.match(ctx.taipeiTime_(''), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test('三種紀錄的第 2 欄都是台灣時間，完整紀錄保留原本的時間', () => {
  const {ctx} = load();
  const rec = {uid:'u1', timestamp:'2026-11-29T03:20:03.099Z', who:'同學甲', runs:[{}], acoustics:{}};
  for (const build of [ctx.buildVoiceRow_, ctx.buildTypingRow_, ctx.buildProsodyRow_]) {
    const row = build(rec, null);
    assert.equal(row[1], '2026-11-29 11:20:03');
    assert.equal(JSON.parse(row[row.length - 1]).timestamp, rec.timestamp);
  }
});

test('舊資料只轉一次，只動第 2 欄裡的國際標準時間字串', () => {
  const when = new Date('2026-11-01T00:00:00Z');
  const sheets = {
    '① 聲音校準室':[['a', '2026-11-29T03:20:03.099Z', '課堂實測'], ['b', '2026-11-28 09:00:00', '課堂實測'], ['c', when, 'x'], ['d', '', 'x']],
    '② 話中有話（含④小聆語音）':[['e', '2026-11-29T18:05:00.000Z', '2026-11-29T18:05:00.000Z']]
  };
  const {ctx, props, writes, ss} = load(sheets);
  ctx.convertTimeColumn_(ss);
  assert.deepEqual(sheets['① 聲音校準室'].map(r => r[1]), ['2026-11-29 11:20:03', '2026-11-28 09:00:00', when, '']);
  assert.deepEqual(sheets['② 話中有話（含④小聆語音）'][0], ['e', '2026-11-30 02:05:00', '2026-11-29T18:05:00.000Z']);
  assert.equal(props.get('TIME_COLUMN_VERSION'), 'tw-1');
  const n = writes.length;
  sheets['① 聲音校準室'].push(['z', '2026-12-01T00:00:00.000Z', 'x']);
  ctx.convertTimeColumn_(ss);
  assert.equal(writes.length, n);
});
