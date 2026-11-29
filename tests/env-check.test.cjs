const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const shared = fs.readFileSync(path.join(__dirname, '..', '共用.js'), 'utf8');
const ctx = {esc: s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
vm.createContext(ctx);
vm.runInContext(shared.slice(shared.indexOf('function envNeeds('), shared.indexOf('async function readEnv()')) +
  ';this.api={envNeeds,envIssues,envNoticeHtml};', ctx);
const {envNeeds, envIssues, envNoticeHtml} = ctx.api;
const good = {hasMic:true, hasSpeech:true, micPermission:'granted', micLabel:'USB Headset', touchOnly:false, storageOk:true, online:true};
const ids = (env, needs) => envIssues({...good, ...env}, needs).map(x => x.id).join(',');
const voice = {voice:true, typing:false}, typing = {voice:false, typing:true}, both = {voice:true, typing:true};

test('每頁需要的環境：③ 只打字、④ 兩種都要、其他只說話', () => {
  assert.deepEqual({...envNeeds('/voice-keystroke-lab/' + encodeURIComponent('打字語氣測試.html'))}, typing);
  assert.deepEqual({...envNeeds('/情緒對話機器人.html')}, both);
  assert.deepEqual({...envNeeds('/index.html')}, voice);
  assert.deepEqual({...envNeeds('/語調情緒解析室.html')}, voice);
});

test('建議的環境沒有任何提醒，也不產生畫面', () => {
  for (const needs of [voice, typing, both]) assert.equal(ids({}, needs), '');
  assert.equal(envNoticeHtml([]), '');
});

test('說話的頁：不能錄音、麥克風被擋、不能轉文字、內建麥克風', () => {
  assert.equal(ids({hasMic:false}, voice), 'no-mic');
  assert.equal(ids({micPermission:'denied'}, voice), 'mic-denied');
  assert.equal(ids({hasSpeech:false}, voice), 'no-speech');
  assert.equal(ids({micLabel:'MacBook Pro的麥克風 (Built-in)'}, voice), 'builtin-mic');
  assert.equal(ids({micLabel:'內建麥克風'}, voice), 'builtin-mic');
  assert.equal(ids({hasMic:false, hasSpeech:false, micLabel:'內建麥克風'}, typing), '');
});

test('手機平板：打字頁是警告，只說話的頁是建議', () => {
  const t = envIssues({...good, touchOnly:true}, typing)[0];
  assert.equal(t.id, 'touch-typing'); assert.equal(t.level, 'warn');
  assert.equal(envIssues({...good, touchOnly:true}, both)[0].id, 'touch-typing');
  const v = envIssues({...good, touchOnly:true}, voice)[0];
  assert.equal(v.id, 'touch-voice'); assert.equal(v.level, 'tip');
});

test('每頁都查：存不了資料、沒有網路；提醒文字稱同學並跳脫麥克風名稱', () => {
  assert.equal(ids({storageOk:false, online:false}, typing), 'no-storage,offline');
  const html = envNoticeHtml(envIssues({...good, micLabel:'<i>Built-in</i>', storageOk:false}, voice));
  assert.match(html, /同學，這台裝置有 1 件事會影響結果/);
  assert(!html.includes('<i>'));
  assert.match(envNoticeHtml(envIssues({...good, online:false}, voice)), /同學，有個小建議/);
});
