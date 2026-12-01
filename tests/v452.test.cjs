const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {trainingId} = require('./model-fixtures.cjs');
const model = require('../打字共同模型.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('情緒對話機器人.html');
const fn = (source, name) => source.match(new RegExp(`(?:async )?function ${name}\\([^]*?\\n\\}`))[0];
const text = '同學今天一起討論';

function harness() {
  let now = 1000;
  const listeners = {}, nodes = new Map(), turns = [], saved = new Map(), uploads = [];
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', addEventListener:(name, cb)=>listeners[name]=cb});
    return nodes.get(id);
  };
  const c = {performance:{now:()=>now}, document:{getElementById:$}, $, busy:false,
    sessionTypingSamples:[], typingModelState:{}, aiCfg:{provider:'local'},
    TypingCalibrationEngine:{analyzeTypingWithClassModel:()=>({}), speakerBaseline:()=>null},
    VoiceCore:{sampleIdentity:()=>({participantId:trainingId('v452-synthetic')})},
    localStorage:{getItem:k=>saved.get(k)||null, setItem:(k,v)=>saved.set(k,v)},
    ClassroomCloud:{uploadRecord:(kind,r)=>uploads.push({kind,r})},
    whoNow:()=>'同學', timeNow:()=>'12:00', esc:String, registerTurn:t=>turns.push(t),
    appendChatHtml:()=>({querySelector:()=>({})}),
    updateCommunityEligibility(){}, updateCommunityTypingCount(){}
  };
  vm.createContext(c);
  vm.runInContext(html.slice(html.indexOf('const PAUSE_MS ='), html.indexOf('// ===== 5.')), c);
  vm.runInContext(fn(html, 'saveBotSample'), c);
  vm.runInContext(html.slice(html.indexOf('const manualInp ='), html.indexOf('$("resetBotChatBtn").onclick')), c);
  c.renderTypedTurnEmoAndReply = ()=>{};
  const ev = (key, extras={}) => ({key, code:key, preventDefault(){}, ...extras});
  return {c, $, listeners, turns, saved, uploads, ev,
    at(t) {now=t;},
    stayInBox() {c.document.activeElement=$('manualTextInp');},
    leaveBox() {c.document.activeElement=null;},
    metric:cap=>c.extractLiveTypingMetrics(cap, text),
    capture:()=>vm.runInContext('typingCapture', c)};
}

const capOf = (downs, extra={}) => ({keys:downs.map(down=>({down,up:down+50})), snaps:[], ...extra});
const sequence = [0,100,200,300,400,500,600,700];

test('v4.52 最長停頓與 ③ 原函式一致：600ms 邊界、無停頓、超過15秒都算', ()=>{
  const h = harness(), station = read('打字語氣測試.html');
  const math = station.slice(station.indexOf('const mean = arr =>'), station.indexOf('const fmt ='));
  vm.runInContext(math + '\n' + fn(station,'calcMatchRatio') + '\n' + fn(station,'extractMetrics'), h.c);
  for (const downs of [sequence, [0,599,1199,1800,1900,2000,2100,2200], [0,100,200,300,400,500,600,18000]]) {
    const cap = capOf(downs), live = h.metric(cap);
    const reference = h.c.extractMetrics(cap.keys,[],text,text,0,[]);
    assert.equal(live.maxPauseMs,reference.maxPauseMs);
    assert.equal(live.pauseCount,reference.pauseCount);
  }
  assert.equal(h.metric(capOf(sequence)).maxPauseMs,0);
  assert.equal(h.metric(capOf([0,600,700,800,900,1000,1100,1200])).maxPauseMs,600);
});

test('v4.52 一直待在輸入框時，起點取三個時刻最晚者，第一次輸入後定案', ()=>{
  const kinds=['pageLoadedAt','clearedAt','replyShownAt'];
  for (const latest of kinds) {
    const h = harness();h.stayInBox();
    for (const kind of kinds) h.c.markTypingReady(kind, kind===latest?1500:1000);
    h.at(1750);h.c.markFirstTypingInput();
    h.c.markTypingReady('replyShownAt',2200);h.at(2300);h.c.markFirstTypingInput();
    assert.equal(h.metric({...capOf(sequence),...h.capture(),keys:capOf(sequence).keys}).preLatency,250,latest);
  }
});

test('v4.52 點進輸入框、離開過輸入框、起點當下不在輸入框：都不採用起手等待並留下標記', ()=>{
  const cases={
    '回覆出現時人不在輸入框':h=>{h.leaveBox();h.c.markTypingReady('replyShownAt',1000);h.stayInBox();},
    '回覆後才點進輸入框':h=>{h.stayInBox();h.c.markTypingReady('replyShownAt',1000);h.listeners.focus();},
    '回覆後離開過輸入框':h=>{h.stayInBox();h.c.markTypingReady('replyShownAt',1000);h.listeners.blur();}
  };
  for (const [name,setup] of Object.entries(cases)) {
    const h=harness();setup(h);h.at(1250);h.c.markFirstTypingInput();
    const m=h.metric({...capOf(sequence),...h.capture(),keys:capOf(sequence).keys});
    assert.equal('preLatency' in m,false,name);assert.match(m.preLatencyOmitted,/點過別處.*未採用/,name);
    assert.equal(m.maxPauseMs,0,name);
  }
});

test('v4.52 單按 Shift、方向鍵不算開始打字', ()=>{
  const h=harness();h.stayInBox();h.c.markTypingReady('replyShownAt',1000);
  h.at(1100);h.listeners.keydown(h.ev('Shift'));h.at(1150);h.listeners.keydown(h.ev('ArrowLeft'));
  assert.equal(h.capture().firstInputAt,null);
  h.at(1400);h.listeners.keydown(h.ev('a'));
  assert.equal(h.capture().firstInputAt,1400);assert.equal(h.capture().readyAt,1000);
});

test('v4.52 起手0與20秒都提供，超過20秒省略並留下未採用標記', ()=>{
  const h = harness();
  for (const wait of [0,20000]) {
    const m=h.metric(capOf(sequence,{firstInputAt:1000+wait,readyAt:1000}));
    assert.equal(m.preLatency,wait);assert.equal('preLatencyOmitted' in m,false);
  }
  const m=h.metric(capOf(sequence,{firstInputAt:21000.01,readyAt:1000}));
  assert.equal('preLatency' in m,false);assert.match(m.preLatencyOmitted,/起手等待.*20 秒.*未採用/);
  assert.equal(m.maxPauseMs,0);
});

test('v4.52 貼上、極少按鍵與短句都不提供兩項新特徵；舊側錄缺起點不補0', ()=>{
  const h=harness();
  const good=capOf(sequence,{firstInputAt:1250,readyAt:1000});
  for (const cap of [{...good,pasted:true},{...good,keys:[]},{...good,keys:good.keys.slice(0,1)},{...good,keys:good.keys.slice(0,7)}]) {
    const m=h.metric(cap);assert.equal('preLatency' in m,false);assert.equal('maxPauseMs' in m,false);
  }
  const short=h.c.extractLiveTypingMetrics(good,'同學好');
  assert.equal('preLatency' in short,false);assert.equal('maxPauseMs' in short,false);
  assert.equal('preLatency' in h.metric(capOf(sequence)),false);
});

test('v4.52 真正的keydown在Enter／229提早return前記時，組字開始可獨立記時', ()=>{
  for (const firstEvent of ['keydown','compositionstart']) {
    const h=harness();h.stayInBox();h.c.markTypingReady('replyShownAt',1000);h.at(1250);
    if(firstEvent==='keydown') h.listeners.keydown(h.ev('Enter',{keyCode:229,isComposing:true}));
    else h.listeners.compositionstart();
    assert.equal(h.capture().firstInputAt,1250);
    h.at(1300);h.listeners.compositionstart();
    for(let i=0;i<8;i++) {
      h.at(1400+i*100);h.listeners.keydown(h.ev('Process',{keyCode:229,code:'Key'+i,isComposing:true}));
      h.at(1450+i*100);h.listeners.keyup(h.ev('Process',{code:'Key'+i}));
    }
    h.at(4000);h.listeners.compositionend();
    assert.equal(h.metric(h.capture()).preLatency,250);
  }
});

test('v4.52 回覆更新會更新起點，相同回覆重畫不重設', ()=>{
  const h=harness(),el={textContent:''},reply={querySelector:()=>el};h.stayInBox();
  h.at(2000);h.c.setBotReplyText(reply,'同學好');
  h.at(2500);h.c.setBotReplyText(reply,'同學好');
  h.at(3000);h.c.markFirstTypingInput();
  assert.equal(h.capture().readyAt,2000);
  h.c.resetTypingCapture();h.at(3100);h.c.setBotReplyText(reply,'同學，收到');
  h.at(3500);h.c.markFirstTypingInput();
  assert.equal(h.capture().readyAt,3100);
  assert.match(html,/window.addEventListener\("load", \(\) => markTypingReady\("pageLoadedAt"\)/);
});

test('v4.52 實際送出保留兩項metrics到turn、本機與雲端完整紀錄，清空後重起算', async()=>{
  const h=harness();h.stayInBox();h.c.markTypingReady('pageLoadedAt',1000);
  vm.runInContext('typingCapture = '+JSON.stringify(capOf([0,100,200,300,1300,1400,1500,1600],{firstInputAt:1500,readyAt:1000})),h.c);
  h.at(4000);await h.c.handleTextOnlySend(text);
  const rec=h.turns[0].rec,local=JSON.parse(h.saved.get('bot-measurements-v1'))[0];
  for(const m of [rec.metrics,local,h.uploads[0].r]) {assert.equal(m.preLatency,500);assert.equal(m.maxPauseMs,1000);}
  assert.equal(h.uploads[0].r.sceneId,'bot');assert.equal(h.uploads[0].kind,'typing');
  h.at(4500);h.c.markFirstTypingInput();assert.equal(h.capture().readyAt,4000);
  // 超時標記同樣經過真實存檔函式，不只留在側錄物件。
  rec.metrics=h.metric(capOf(sequence,{firstInputAt:25001,readyAt:4000}));h.c.saveBotSample(h.turns[0]);
  for(const m of [JSON.parse(h.saved.get('bot-measurements-v1'))[0],h.uploads.at(-1).r]) {
    assert.equal('preLatency' in m,false);assert.match(m.preLatencyOmitted,/未採用/);
  }
});

test('v4.52 同一組節奏有無preLatency，共同模型predict結果不同（既有合成fixture）', ()=>{
  const source=read('tests/typing-community.test.cjs');
  const c={trainingId,metric:{keyCount:20,charCount:10,msPerChar:300,meanDwell:90,rhythmCV:25,pausePer10:.2,delRatio:2}};
  vm.createContext(c);vm.runInContext(fn(source,'opposedUsers'),c);
  const rows=c.opposedUsers(),built=model.build(rows);assert.equal(built.passed,true);
  const base=model.baselineFor(rows,trainingId('op-0'));
  const rhythm={...base,keyCount:20,charCount:10,preLatency:base.preLatency*.4};
  const {preLatency,...without}=rhythm;
  assert.notDeepEqual(model.predict(built.model,rhythm,base).probs,model.predict(built.model,without,base).probs);
});

test('v4.52 模擬程式：待在輸入框時把時間表對齊到起點；不在輸入框時點進去打、④ 不採用', async()=>{
  const station=read('模擬報告/codex模擬30位/程式/station_bot.mjs');
  for (const clean of [true,false]) {
    const h=harness();let now=5000,origin,clicked=0;
    if(clean){h.stayInBox();h.c.markTypingReady('replyShownAt',4600);}
    else{h.leaveBox();h.c.markTypingReady('replyShownAt',4600);}
    const c={Date:{now:()=>now},Math,dispatchEvents:async(B,events,at)=>{
      origin=at;h.at(at+events[0].t);h.listeners.keydown(h.ev('Process',{keyCode:229}));
    }};
    vm.createContext(c);vm.runInContext(fn(station,'typeBotTrial').replace('export ',''),c);
    const B={ev:async()=>({focused:clean,clean,wait:now-4600}),click:async()=>{clicked++;h.stayInBox();h.listeners.focus();}};
    const out=await c.typeBotTrial(B,[{t:1250}]);
    const m=h.metric({...h.capture(),keys:capOf(sequence).keys});
    if(clean){assert.equal(origin,4600);assert.equal(m.preLatency,1250);assert.equal(out.clean,true);assert.equal(clicked,0);}
    else{assert.equal(clicked,1);assert.equal(out.clean,false);assert.equal('preLatency' in m,false);assert.match(m.preLatencyOmitted,/未採用/);}
  }
  assert.match(station,/Math.abs\(preLatencyDeltaMs\)>200/);
  for(const field of ['preLatency','maxPauseMs']) assert(station.includes(`${field}:record.${field}??null`));
});

test('v4.52 五個頁面的版本與資源版本一致', ()=>{
  for(const file of ['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html','直接問AI.html']) {
    const source=read(file);assert.match(source,/title="網頁版本號">v4\.54</,file);
    for(const m of source.matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(m[1],'4.54',file);
  }
});
