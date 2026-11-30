// ④ 小聆頁面裡的打字與錄音是測試：另外存一個頁籤，不當共同模型的資料。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const gas = fs.readFileSync(path.join(__dirname, '..', '雲端收集器_AppsScript.gs'), 'utf8');
const VOICE = '② 話中有話', TYPING = '③ 打字節奏站', BOT = '④ 小聆測試（不進共同模型）';
const plain = v => JSON.parse(JSON.stringify(v));

function book(initial = {}, propsInit = {}) {
  const props = new Map(Object.entries({SHEET_TABS_VERSION:'3', TIME_COLUMN_VERSION:'tw-1', ...propsInit}));
  let tabs = [], active = null;
  const make = (name, rows) => {
    const tab = {name, rows:rows.map(r => [...r]), frozen:0};
    const cell = (r, c) => ({getValue:() => tab.rows[r - 1]?.[c - 1] ?? '', setValue:v => { tab.rows[r - 1][c - 1] = v; }, getFormula:() => String(tab.rows[r - 1]?.[c - 1] ?? '').startsWith('=') ? tab.rows[r - 1][c - 1] : ''});
    tab.api = {
      _tab:tab, getName:() => tab.name, setName:n => { tab.name = n; }, getLastRow:() => tab.rows.length,
      getIndex:() => tabs.indexOf(tab) + 1, setFrozenRows:n => { tab.frozen = n; },
      getDataRange:() => ({getValues:() => tab.rows.map(r => [...r])}),
      appendRow:r => { tab.rows.push(plain(r)); },
      deleteRow:n => { tab.rows.splice(n - 1, 1); },
      getRange:(r, c, n = 1, m = 1) => ({...cell(r, c),
        getValues:() => Array.from({length:n}, (_, i) => Array.from({length:m}, (_, j) => tab.rows[r - 1 + i]?.[c - 1 + j] ?? '')),
        setValues:vals => vals.forEach((row, i) => { const t = tab.rows[r - 1 + i] || (tab.rows[r - 1 + i] = []); row.forEach((v, j) => { t[c - 1 + j] = v; }); })})
    };
    return tab;
  };
  for (const [name, rows] of Object.entries(initial)) tabs.push(make(name, rows));
  const ss = {
    getSheets:() => tabs.map(t => t.api), getSheetByName:n => tabs.find(t => t.name === n)?.api || null,
    insertSheet:n => { const t = make(n, []); tabs.push(t); return t.api; },
    setActiveSheet:s => { active = s._tab; },
    moveActiveSheet:pos => { tabs = tabs.filter(t => t !== active); tabs.splice(pos - 1, 0, active); }
  };
  const ctx = {
    PropertiesService:{getScriptProperties:() => ({getProperty:k => props.has(k) ? props.get(k) : null, setProperty:(k, v) => props.set(k, v), deleteProperty:k => props.delete(k)})},
    LockService:{getScriptLock:() => ({tryLock:() => true, waitLock() {}, releaseLock() {}})},
    SpreadsheetApp:{openById:() => ss},
    Utilities:{formatDate:d => new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')},
    ContentService:{MimeType:{JSON:'json'}, createTextOutput:text => ({text, setMimeType() { return this; }})}
  };
  vm.createContext(ctx); vm.runInContext(gas, ctx);
  return {ctx, props, ss, rows:name => tabs.find(t => t.name === name)?.rows, order:() => tabs.map(t => t.name),
    post:body => JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(body)}}).text)};
}
const HEAD = ['紀錄ID', '課堂代碼', '完整紀錄JSON'];
const row = r => [r.uid, r.classCode || '', JSON.stringify(r)];
const botVoice = {uid:'bot_v1', timestamp:'2026-11-30T01:00:00.000Z', who:'同學甲', sceneId:'bot', sourceLabel:'機器人直接實測', modality:'voice',
  inputMode:'microphone', transcript:'你好棒喔', topEmo:'冷淡嘲諷', confirmedEmotion:'冷淡嘲諷', emotionFeedback:'fits', participantId:'p1', classCode:'1203'};
const botTyping = {uid:'bot_t1', timestamp:'2026-11-30T01:05:00.000Z', who:'同學甲', sceneId:'bot', sourceLabel:'機器人直接實測', modality:'typing',
  inputMode:'typing', typedText:'今天好累', transcript:'今天好累', topEmo:'放棄委屈', participantId:'p1', classCode:'1203'};
const station = {uid:'s2-1', timestamp:'2026-11-30T01:10:00.000Z', who:'同學甲', sceneId:'S1', sourceLabel:'現場錄音', participantId:'p1', classCode:'1203'};

test('小聆送來的語音與打字都寫進 ④ 的頁籤，② ③ 不多一列，也不標記共同模型要重算', () => {
  const h = book({[VOICE]:[HEAD], [TYPING]:[HEAD]}, {BOT_ROWS_VERSION:'1'});
  assert.equal(h.post({action:'submit_voice', classCode:'1203', record:botVoice}).ok, true);
  assert.equal(h.post({action:'submit_typing', classCode:'1203', record:botTyping}).ok, true);
  assert.equal(h.rows(VOICE).length, 1); assert.equal(h.rows(TYPING).length, 1);
  const rows = h.rows(BOT);
  assert.deepEqual(rows[0], plain(vm.runInContext('BOT_SHEET_HEADERS', h.ctx)));
  assert.deepEqual(rows.slice(1).map(r => r.slice(0, 9)), [
    ['bot_v1', '2026-11-30 09:00:00', '1203', '同學甲', '語音', '你好棒喔', '冷淡嘲諷', '冷淡嘲諷', 'fits'],
    ['bot_t1', '2026-11-30 09:05:00', '1203', '同學甲', '打字', '今天好累', '放棄委屈', '', '']
  ]);
  assert.equal(JSON.parse(rows[1].at(-1)).uid, 'bot_v1');
  assert(!h.props.has('COMMUNITY_DIRTY'));
  // 新頁籤排在 ③ 後面
  assert.deepEqual(h.order(), [VOICE, TYPING, BOT]);
});

test('同一筆補標註只更新原本那一列，錄音連結留著', () => {
  const h = book({[VOICE]:[HEAD], [TYPING]:[HEAD]}, {BOT_ROWS_VERSION:'1'});
  h.ctx.saveWavToClassFolder_ = () => ({fileId:'F1', viewUrl:'https://drive.example/F1'});
  h.post({action:'submit_voice', classCode:'1203', record:{...botVoice, confirmedEmotion:''}, wav16kB64:'dGVzdA=='});
  h.post({action:'submit_voice', classCode:'1203', record:botVoice});
  const rows = h.rows(BOT);
  assert.equal(rows.length, 2);
  assert.equal(rows[1][7], '冷淡嘲諷'); assert.match(rows[1][9], /^=HYPERLINK\("https:\/\/drive\.example\/F1"/); assert.equal(rows[1][10], 'F1');
});

test('② ③ 站自己的資料照舊寫進原頁籤', () => {
  const h = book({[VOICE]:[HEAD], [TYPING]:[HEAD]}, {BOT_ROWS_VERSION:'1'});
  h.post({action:'submit_voice', classCode:'1203', record:station});
  assert.equal(h.rows(VOICE).length, 2); assert.equal(h.ss.getSheetByName(BOT), null);
  assert.equal(h.props.get('COMMUNITY_DIRTY'), '1');
});

test('共同模型讀資料時跳過小聆的測試，就算舊列還沒搬走', () => {
  const h = book({[VOICE]:[HEAD, row(botVoice), row(station)], [TYPING]:[HEAD, row(botTyping), row({...botTyping, uid:'old-style', sceneId:undefined, sourceLabel:'機器人直接實測'})]});
  const got = h.ctx.readCommunityRecords_(h.ss, [VOICE, TYPING], '');
  assert.deepEqual(plain(got).map(r => r.uid), ['s2-1']);
});

test('舊資料只搬一次：小聆的列移到 ④，其他列原封不動；已經在 ④ 的不重複', () => {
  const h = book({[VOICE]:[HEAD, row(station), row(botVoice), row({...station, uid:'s2-2'})], [TYPING]:[HEAD, row(botTyping)],
    [BOT]:[['紀錄ID'], ['bot_t1']]});
  assert.equal(h.ctx.moveBotRows_(h.ss), 2);
  assert.deepEqual(h.rows(VOICE).map(r => r[0]), ['紀錄ID', 's2-1', 's2-2']);
  assert.deepEqual(h.rows(TYPING).map(r => r[0]), ['紀錄ID']);
  assert.deepEqual(h.rows(BOT).map(r => r[0]), ['紀錄ID', 'bot_t1', 'bot_v1']);
  assert.equal(h.rows(BOT)[2][4], '語音'); assert.equal(h.rows(BOT)[2][2], '1203');
  assert.equal(h.props.get('BOT_ROWS_VERSION'), '1'); assert.equal(h.props.get('COMMUNITY_DIRTY'), '1');
  h.rows(VOICE).push(row({...botVoice, uid:'bot_late'}));
  assert.equal(h.ctx.moveBotRows_(h.ss), 0); assert.equal(h.rows(VOICE).length, 4);
});

test('管理者按立即重算時會先搬舊資料', () => {
  const h = book({[VOICE]:[HEAD, row(botVoice)], [TYPING]:[HEAD], '① 聲音校準室':[HEAD]});
  h.ctx.rebuildCommunity_();
  assert.deepEqual(h.rows(BOT).map(r => r[0]), ['紀錄ID', 'bot_v1']); assert.equal(h.rows(VOICE).length, 1);
});

test('上一版的頁籤名字（含④小聆）改成新名字，總覽的說明文字一起換', () => {
  const h = book({'課堂總覽':[['② 話中有話筆數（含④小聆語音）', 5, ''], ['③ 打字節奏站筆數（含④小聆打字）', 3, '']],
    '① 聲音校準室':[HEAD], '② 話中有話（含④小聆語音）':[HEAD, row(station)], '③ 打字節奏站（含④小聆打字）':[HEAD]}, {SHEET_TABS_VERSION:'2'});
  h.ctx.openClassSheet_();
  assert.deepEqual(h.order(), ['課堂總覽', '① 聲音校準室', VOICE, TYPING]);
  assert.equal(h.rows(VOICE).length, 2);
  assert.deepEqual(h.rows('課堂總覽').map(r => r[0]), ['② 話中有話筆數', '③ 打字節奏站筆數']);
  assert.equal(h.props.get('SHEET_TABS_VERSION'), '3');
});

test('④ 立即重算成功後，聊天室標頭的同步筆數也照現在的試算表更新', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '情緒對話機器人.html'), 'utf8');
  const body = html.slice(html.indexOf('ClassroomCloud.rebuildCommunity(pin)'), html.indexOf('let latestCommunityMap'));
  assert.match(body, /\$\("syncSheetModelBtn"\)\?\.onclick;\s+if \(resync\) await resync\(\);/);
});

test('④ 標頭只講雲端的全班共同模型；「更多」把雲端和這台裝置分成兩區', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '情緒對話機器人.html'), 'utf8');
  assert.doesNotMatch(html, /已同步使用者語音|已同步遠端數據庫/);
  const menu = html.slice(html.indexOf('<div class="line-hdr-acts">'), html.indexOf('id="resetBotChatBtn"'));
  const cloud = menu.indexOf('menuCloudTitle'), device = menu.indexOf('menuDeviceTitle');
  assert(cloud > 0 && device > cloud);
  for (const id of ['communityModelStatus', 'refreshCommunityBtn', 'refreshCommunityNote']) assert(menu.indexOf(`id="${id}"`) > cloud && menu.indexOf(`id="${id}"`) < device, id);
  for (const id of ['deviceDataNote', 'communityTypingCount', 'syncSheetModelBtn', 'syncSheetNote']) assert(menu.indexOf(`id="${id}"`) > device, id);
  assert.match(html, /window\.headerCommunityLine = !progress\.online \? "全班共同模型：目前沒有連線" : `全班共同模型：\$\{peopleLine\}`/);
  assert.match(html, /試算表現在有：語音 \$\{voiceSheet\.length\} 筆・打字 \$\{typingSheet\.length\} 筆。/);
});

test('管理者通行碼用密碼框輸入，所有呼叫處都等對話框回來', () => {
  const shared = fs.readFileSync(path.join(__dirname, '..', '共用.js'), 'utf8');
  const fn = shared.slice(shared.indexOf('function askPinDialog('), shared.indexOf('async function pullClassRecords('));
  assert.match(fn, /<input type="password" name="pin"/);
  assert.match(fn, /顯示通行碼/);
  assert.match(fn, /async function ensureAdminPin\(/);
  assert.match(fn, /await askPinDialog\(\)/);
  assert.doesNotMatch(fn, /prompt\("請輸入老師設定的管理者通行碼", pin/);
  for (const file of ['共用.js', '情緒對話機器人.html', '打字語氣測試.html', 'index.html']) {
    const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const calls = src.match(/[^\n]*ensureAdminPin\(false\)[^\n]*/g) || [];
    for (const line of calls) assert.match(line, /await (ClassroomCloud\.)?ensureAdminPin\(false\)/, `${file}: ${line.trim()}`);
  }
});
