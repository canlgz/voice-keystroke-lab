const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
global.TypingCommunityModel = require('../打字共同模型.js');
global.TypingCalibrationEngine = {};
const J = require('../打字流程.js');
const model = global.TypingCommunityModel;
const html = fs.readFileSync(path.join(__dirname, '..', '打字語氣測試.html'), 'utf8');

test('v4.53 四象限換成五類：中間是平靜，四個角各一種，勾「字面和心情不一樣」算嘲諷', () => {
  assert.equal(J.affectToEmotion(0.1, -0.1), '平靜自然');
  assert.equal(J.affectToEmotion(0.8, 0.7), '真心開心');
  assert.equal(J.affectToEmotion(-0.8, 0.7), '激動生氣');
  assert.equal(J.affectToEmotion(-0.8, -0.7), '放棄委屈');
  assert.equal(J.affectToEmotion(0.8, -0.7), '平靜自然');
  assert.equal(J.affectToEmotion(0.8, 0.7, true), '冷淡嘲諷');
  assert.equal(J.affectToEmotion(undefined, 0.2), '');
});

test('v4.53 位置說成白話：有點／很，正中間另外說', () => {
  assert.equal(J.describeAffect(0.4, 0.9), '有點舒服、很激動');
  assert.equal(J.describeAffect(-0.9, -0.3), '很不舒服、有點平靜');
  assert.equal(J.describeAffect(0.05, 0.1), '在正中間，沒有特別的感覺');
});

test('v4.53 更細的節奏：前後半快慢、一口氣幾鍵、想很久的停頓、刪掉重打幾段', () => {
  const downs = [0, 100, 200, 300, 400, 3000, 3300, 3600, 3900, 4200];
  const keys = downs.map((down, i) => ({down, up:down + 50, del:i === 6 || i === 7}));
  const f = J.fineRhythm(keys, 600);
  assert.equal(f.firstHalfGap, 100);
  assert.equal(f.secondHalfGap, 300);
  assert.equal(f.halfRatio, 3);
  assert.equal(f.burstCount, 2);
  assert.equal(f.meanBurstKeys, 5);
  assert.equal(f.thinkPauseCount, 1);
  assert.equal(f.delRuns, 1);
  assert.equal(f.maxDelRun, 2);
  assert.match(J.fineText(f), /後半變慢・一口氣約 5 鍵・想很久（2 秒以上）1 次・刪掉重打 1 段/);
  assert.equal(J.fineRhythm([{down:0}, {down:100}]), null);
});

test('v4.53 自由打字的平常節奏：只用同一人、同一輪的暖身題，取中位數', () => {
  const row = (extra) => ({free:true, promptRole:'base', participantId:'p1', roundNo:1, msPerChar:500, meanDwell:100, rhythmCV:50, pausePer10:1, delRatio:2, ...extra});
  const rows = [row({}), row({msPerChar:700}), row({promptRole:'feel', msPerChar:9999}), row({participantId:'p2', msPerChar:9999}), row({roundNo:2, msPerChar:9999})];
  const base = J.freeBaseline(rows, 'p1', 1);
  assert.equal(base.msPerChar, 600);
  assert.equal(base.count, 2);
  assert.equal(J.freeBaseline(rows, 'p3', 1), null);
});

test('v4.53 自由打字的紀錄不會進現在的五類共同準則', () => {
  const rec = {uid:'f1', participantId:'p1', g:'F', emo:'自由', free:true, matchRatio:null, keyCount:40, charCount:14,
    msPerChar:500, meanDwell:100, rhythmCV:50, pausePer10:1, delRatio:2, emotionFeedback:'self', confirmedEmotion:'真心開心'};
  assert.equal(model.eligibility(rec, [rec]).eligible, false);
});

test('v4.53 ③ 頁面：自由打字六題（暖身在頭尾）、先點位置才顯示字面、提醒不要寫名字', () => {
  const ids = [...html.matchAll(/id:"(F[BQ]-\d)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['FB-1','FQ-1','FQ-2','FQ-3','FQ-4','FB-2']);
  assert.match(html, /不要寫出別人的名字/);
  const affect = html.slice(html.indexOf('function showFreeAffect('), html.indexOf('function freeBaseOf('));
  // 點位置的那張卡（畫面文字）裡不能出現系統讀到的字面結果。
  assert.doesNotMatch(affect.slice(0, affect.indexOf('const pad =')), /lexical/);
  assert.match(html, /id="startFreeBtn"/);
});

test('v4.53 自由打字的字面交給雲端 AI 讀整句；讀不到就退回只認情緒字眼，並在畫面說明', () => {
  const shared = fs.readFileSync(path.join(__dirname, '..', '共用.js'), 'utf8');
  assert.match(shared, /async function readTextEmotion\(/);
  assert.match(shared, /action:"direct_ai", kind:"typing"/);
  assert.match(html, /record\.textReading = ClassroomCloud\.readTextEmotion\(typed\)/);
  assert.match(html, /lexicalSource:"ai"/);
  assert.match(html, /只認情緒字眼/);
  assert.match(html, /也會交給雲端 AI 讀/);
});
