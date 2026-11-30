// Run: node --test tests/typing-rhythm-rules.test.cjs
// ③ 沒有全班共同模型時的手寫規則：節奏和自己平常比，最像哪一種打法。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.join(__dirname, '..');
const c = {console, localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, document:{getElementById:()=>null,addEventListener(){}}, navigator:{onLine:false}};
c.window = c; vm.createContext(c);
c.CommunityModel = require(path.join(root, '共同模型.js'));
vm.runInContext(fs.readFileSync(path.join(root,'共用.js'),'utf8').split('// ===== 課堂雲端收集器')[0], c);
for (const f of ['打字共同模型.js','打字判讀.js','打字流程.js']) vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'), c);
const E = vm.runInContext('TypingCalibrationEngine', c), J = vm.runInContext('TypingJourney', c);
const top = p => Object.keys(p).sort((a,b)=>p[b]-p[a])[0];

test('和平常一樣 → 平靜；各方向最像對應的打法；百分比加總 100', () => {
  const cases = [
    [[0,0,0,0,0,0,0], '平靜自然'],
    [[-0.2,-0.2,0,-0.5,-0.5,-0.25,-0.4], '激動生氣'],
    [[-0.14,-0.06,0,-0.7,-0.3,-0.06,-0.27], '真心開心'],
    [[-0.35,-0.1,0,-1.3,-2.3,-0.25,-0.6], '冷淡嘲諷'],
    [[0.3,0.09,0,2,1.7,0.35,0.3], '冷淡嘲諷'],
    [[0.4,0,0,2.5,6,0.2,0.2], '放棄委屈'],
    // 最長停頓（第 7 項）也算：卡很久的猶豫是放棄委屈，不是慢慢酸的嘲諷。
    [[0.6,0.08,0,6,1,0.55,0.7], '放棄委屈']
  ];
  for (const [x, want] of cases) {
    const p = E.rhythmFromBaseline(x);
    assert.equal(top(p), want, JSON.stringify(x));
    assert.equal(Object.values(p).reduce((a,b)=>a+b,0), 100);
  }
});
test('離每一種打法都很遠時不會五種同分，也不會變成開心', () => {
  const p = E.rhythmFromBaseline([1.2,0.1,0,12,2,1,0]);
  assert.notEqual(top(p), '真心開心');
  assert(Math.max(...Object.values(p)) > 40);
});
test('資料不完整回傳 null；③ 有個人基準時用新規則，沒有基準時退回舊規則', () => {
  assert.equal(E.rhythmFromBaseline(null), null);
  assert.equal(E.rhythmFromBaseline([0,NaN,0,0,0,0,0]), null);
  const m = (ms, extra={}) => ({msPerChar:ms, meanDwell:90, rhythmCV:25, pausePer10:0, delRatio:0, keyCount:30, charCount:12, pauseCount:0, matchRatio:1, immersion:3, ...extra});
  const base = i => ({uid:'b'+i, participantId:'p', who:'同學甲', g:'B', emo:'平靜基準', trialId:'B-'+i, ...m(300)});
  const slow = {uid:'t1', participantId:'p', who:'同學甲', g:'R', emo:'猶豫無奈', trialId:'E-7', typed:'沒關係', ...m(500,{pausePer10:2.6,pauseCount:3,delRatio:1})};
  assert.equal(J.analyze(slow, [base(1), base(2), slow], null).machine, '放棄委屈');
  assert.equal(J.analyze(slow, [base(1), base(2), slow], null).source, '手寫規則');
  assert(typeof J.analyze(slow, [slow], null).machine === 'string');
});
