const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ChatFlow = require('../話中有話流程.js');
const CalibrationFlow = require('../聲音校準流程.js');
const {VoiceCorrection, correctionDOM} = require('./correction-dom.cjs');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = read('index.html');
const extract = name => html.match(new RegExp(`function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
const EMOS = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
const plain = value => JSON.parse(JSON.stringify(value));
const probs = values => Object.fromEntries(EMOS.map((e,i) => [e,values[i]]));
const flatNote = '這段聲音的五種語氣差不多（線索弱），所以往語氣那邊拉，機器會越來越說不準。';
const exampleNote = '示範音檔沒有個人校準，聲音只能當弱線索。';
function harness(overrides = {}) {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {innerHTML:'',textContent:'',value:'',style:{},dataset:{},
      querySelector:node,querySelectorAll:()=>[],setAttribute(k,v){this[k]=v;},focus(){}});
    return nodes.get(selector);
  };
  const card = {innerHTML:'',querySelector:node,querySelectorAll:()=>[]};
  const rec = {uid:'mix-test',inputMode:'microphone',intendedEmo:'冷淡嘲諷',emotionFeedback:'fits',confirmedEmotion:'冷淡嘲諷',
    hasLexical:true,transcript:'太棒了',lexicalProbs:probs([80,10,5,3,2]),vocalProbs:probs([3,8,72,10,7]),
    vocalEvidence:{valid:true,calibrated:true,reliability:1},acoustics:{},...overrides};
  const dom = correctionDOM(rec.intendedEmo);
  nodes.set('[data-voice-correction]',dom.card);
  const uploads = [], saves = [];
  const ctx = {document:{addEventListener(){}},VoiceCorrection};ctx.window=ctx;vm.createContext(ctx);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],ctx);
  const colors = vm.runInNewContext('('+html.match(/const EMO_COLOR = (\{[\s\S]*?\n\});/)[1]+')');
  Object.assign(ctx,{ChatFlow,CalibrationFlow,EMOS,EMO_COLOR:colors,MACHINE_INITIAL_WEIGHT:65,chatHistory:[],
    ClassroomCloud:{uploadRecord:(...args)=>uploads.push(args)},saveRecords(){},scheduleSaveRecords:now=>saves.push(now),
    updateVoiceContribution(){},syncPromptCorrection(){},focusChatStage(){},startNextChatLine(){}});
  vm.runInContext(extract('getRecordBlended')+'\n'+extract('mountChatTurn'),ctx);
  const apply = ctx.mountChatTurn(card,rec,{});
  const blend = w => ctx.getRecordBlended(rec,w);
  const rows = () => [...node('[data-mix-table] tbody').innerHTML.matchAll(/<tr data-mix-emotion="([^"]+)" class="([^"]*)">([\s\S]*?)<\/tr>/g)].map(([,emotion,cls,body]) => ({
    emotion,cls,body,
    lexical:body.match(/data-mix-lexical>([^<]+)/)[1],
    current:Number(body.match(/data-mix-value>(\d+)%/)[1]),
    vocal:Number(body.match(/data-mix-vocal>(\d+)%/)[1])
  }));
  return {ctx,rec,card,node,apply,blend,rows,uploads,saves,dom,
    input:w=>node('[data-turn-range]').oninput({target:{value:String(w)}}),
    note:()=>node('[data-mix-formula]').textContent};
}

test('v4.36 分析表位於滑桿下的 chat-mixer，使用真正表格、欄列標題、caption，沒有 live', () => {
  const h = harness();h.apply();
  const mixer = h.card.innerHTML.match(/<section class="chat-mixer"[\s\S]*?<\/section>/)[0];
  assert.match(mixer,/<table[^>]*data-mix-table>/);
  assert(mixer.indexOf('data-turn-range') < mixer.indexOf('data-mix-table'));
  assert.match(mixer,/<caption class="sr-only">[^<]+<\/caption>/);
  for (const title of ['情緒','只看字面','現在這個比例','只聽語氣']) assert.match(mixer,new RegExp(`<th scope="col"[^>]*>${title}</th>`));
  assert.doesNotMatch(mixer,/aria-live|role="(?:status|alert)"/);
  assert.match(mixer,/佔比是線索，不是準確率。/);
  assert.match(mixer,/只改佔比與回覆。/);
  assert.equal(h.rows().length,5);
  h.rows().forEach(r=>assert.match(r.body,new RegExp(`<th scope="row">${r.emotion}</th>`)));
});

test('v4.36 input 即時改變中欄與合併判讀依據；左右端點、起始結果、自己的校正不變', () => {
  const h = harness();h.apply();
  const before=h.rows(), evidence=h.note();
  const fixed=['[data-conclusion]','[data-literal-reply]','[data-confirmed-reply]'];
  const snapshot=()=>fixed.map(s=>[h.node(s).innerHTML,h.node(s).textContent]);
  const initial=snapshot();
  h.input(10);
  assert.notDeepEqual(h.rows().map(r=>r.current),before.map(r=>r.current));
  assert.deepEqual(h.rows().map(r=>[r.lexical,r.vocal]),before.map(r=>[r.lexical,r.vocal]));
  assert.notEqual(h.note(),evidence);
  assert.match(h.note(),/字面偏向『真心開心』，聲音偏向『冷淡嘲諷』/);
  const b=h.blend(10);
  assert.match(h.note(),new RegExp(`現在＝字面 × ${100-b.vocalWeight}%＋語氣 × ${b.vocalWeight}%`));
  assert.doesNotMatch(h.card.innerHTML,/data-mini-bars/);
  assert.deepEqual(snapshot(),initial);
  assert.equal(h.rec.confirmedEmotion,'冷淡嘲諷');assert.equal(h.rec.sliderMoves,1);
  assert.equal(h.uploads.length,0);assert.equal(h.saves.at(-1),false);
  h.node('[data-turn-range]').onchange({target:{value:'10'}});
  assert.equal(h.saves.at(-1),true);assert.equal(h.uploads.length,1);
  assert.deepEqual(plain(h.uploads[0][2]),{debounceMs:500});
});

for (const evidence of [null,{valid:true,calibrated:true,reliability:0.2},{valid:false,calibrated:false,reliability:0}]) {
  test(`v4.36 0／100 中欄精確等於 blend 端點，保留有效性與可靠度規則：${JSON.stringify(evidence)}`, () => {
    const h=harness({vocalEvidence:evidence});h.apply();
    const left=h.blend(0), right=h.blend(100);
    for (const w of [0,100]) {
      h.input(w);
      assert.deepEqual(h.rows().map(r=>r.current),EMOS.map(e=>h.blend(w).probs[e]));
      assert.deepEqual(h.rows().map(r=>r.lexical),EMOS.map(e=>`${left.probs[e]}%`));
      assert.deepEqual(h.rows().map(r=>r.vocal),EMOS.map(e=>right.probs[e]));
      assert.deepEqual(plain(h.rec.probs),plain(h.blend(w).probs));
    }
    assert.deepEqual(plain(left.probs),plain(h.rec.lexicalProbs));
    if (evidence?.valid === false) {
      assert.deepEqual(plain(right.probs),probs([20,20,20,20,20]));
      assert.notDeepEqual(plain(right.probs),h.rec.vocalProbs);
    } else assert.deepEqual(plain(right.probs),h.rec.vocalProbs);
  });
}

test('v4.36 五列順序固定，最高列加粗且用文字標記，長條沿用 EMO_COLOR 並顯示數字', () => {
  const h=harness();h.apply();
  for (const w of [0,65,100,30]) {
    h.input(w);
    const rows=h.rows(), top=h.blend(w).topEmo;
    assert.deepEqual(rows.map(r=>r.emotion),EMOS);
    assert.equal(rows.filter(r=>r.cls==='mix-top').length,1);
    for (const r of rows) {
      assert.match(r.body,new RegExp(`width:${r.current}%;background:${h.ctx.EMO_COLOR[r.emotion]}`));
      if (r.emotion===top) assert.match(r.body,/<strong class="mix-heard">← 機器聽成<\/strong>/);
      else assert.doesNotMatch(r.body,/← 機器聽成/);
    }
  }
  // 同分時仍按原情緒順序，不跳列，也不標記五個「機器聽成」。
  h.rec.lexicalProbs=h.rec.vocalProbs=probs([20,20,20,20,20]);h.apply();
  assert.deepEqual(h.rows().map(r=>r.emotion),EMOS);
  assert.equal(h.rows().filter(r=>r.cls==='mix-top').length,1);
});

test('v4.36 白話公式使用 blend 的有效語氣權重；折扣說明即時出現與消失', () => {
  const h=harness({vocalEvidence:{valid:true,calibrated:true,reliability:0.55}});h.apply();
  const actual=h.blend(65).vocalWeight;
  assert.equal(actual,51);
  assert.equal(h.note(),`字面偏向『真心開心』，聲音偏向『冷淡嘲諷』。現在＝字面 × 49%＋語氣 × 51%（這段聲音線索較弱，你拉到 65%，機器實際只算 51%）。`);
  h.input(0);assert.match(h.note(),/現在＝字面 × 100%＋語氣 × 0%。$/);
  h.input(100);assert.match(h.note(),/現在＝字面 × 0%＋語氣 × 100%。/);
});

test('v4.36 平坦語氣說明包含 15 百分點邊界，超過 15 不顯示；示範／上傳未校準另有提醒', () => {
  const h=harness({inputMode:'preset',isPreset:true,personalBaseline:null,vocalEvidence:{valid:true,calibrated:false,reliability:0.2}});
  for (const values of [[20,20,20,20,20],[30,20,20,15,15],[30,20,20,16,14]]) {
    h.rec.vocalProbs=probs(values);h.apply();
    const flat=Math.max(...values)-Math.min(...values)<=15;
    assert.equal(h.note().includes(flatNote),flat);assert(h.note().includes(exampleNote));
    h.input(90);assert.equal(h.note().includes(flatNote),flat);
  }
  h.rec.vocalProbs=probs([20,20,20,20,20]);h.rec.inputMode='upload';h.rec.isPreset=false;h.apply();
  assert(h.note().endsWith(exampleNote));
  h.rec.vocalEvidence.calibrated=true;h.apply();assert(h.note().includes(flatNote));assert(!h.note().includes(exampleNote));
  h.rec.inputMode='microphone';h.rec.vocalEvidence.calibrated=false;h.apply();assert(!h.note().includes(exampleNote));
});

test('v4.36 沒字面時仍顯示表格、中欄等於語氣欄、拉桿停用，補字提示只顯示一次', () => {
  const h=harness({hasLexical:false,transcript:'（語音訊息）'});h.apply();
  assert.match(h.card.innerHTML,/data-mix-table/);
  assert.equal(h.node('[data-turn-range]').disabled,true);
  assert.deepEqual(h.rows().map(r=>r.current),h.rows().map(r=>r.vocal));
  assert(h.rows().every(r=>r.lexical==='—'));
  assert.equal(h.node('[data-weight-unavailable]').hidden,false);
  assert.match(h.note(),/^機器沒聽清楚字，只能聽語氣。現在＝字面 × 0%＋語氣 × 100%。/);
  assert.doesNotMatch(h.note(),/字面偏向/);
  assert.match(h.card.innerHTML,/<p data-mix-note[^>]*><span data-weight-unavailable/);
  // 補字後沿用原本更新入口，表格和提示一併更新。
  assert(ChatFlow.confirmLexical(h.rec,'太棒了',h.ctx.VoiceCore));h.apply();
  assert.equal(h.node('[data-turn-range]').disabled,false);
  assert.equal(h.node('[data-weight-unavailable]').hidden,true);
  assert(h.rows().every(r=>r.lexical!=='—'));assert.match(h.note(),/^字面偏向/);
});

test('v4.36 校正前及重新編輯校正時，HTML 沒有表格或機器佔比數字', () => {
  const h=harness({emotionFeedback:'',confirmedEmotion:''});h.apply();
  assert.equal(ChatFlow.canAnalyze(h.rec),false);
  assert.equal(ChatFlow.analysis(h.rec),'');
  assert.match(h.card.innerHTML,/data-voice-correction/);
  assert.doesNotMatch(h.card.innerHTML,/data-mix-table|data-mini-bars|\d+\s*%/);
  h.dom.buttons[0].onclick();assert.match(h.card.innerHTML,/data-mix-table/);
  Object.assign(h.ctx,{pendingCorrections:new Map(),renderPromptDock(){},renderChatStepBar(){}});
  h.node('[data-edit-correction]').onclick();
  assert.match(h.card.innerHTML,/data-voice-correction/);
  assert.doesNotMatch(h.card.innerHTML,/data-mix-table|data-mini-bars|\d+\s*%/);
});

test('v4.37 表格 CSS 限制容器寬度並允許內部捲動，字級至少 13px；最高列不用顏色單獨表示', () => {
  const css=read('話中有話流程.css');
  assert.match(css, /\.chat-mix-scroll \{[^}]*max-width:100%;[^}]*overflow-x:auto;/);
  assert.match(css, /\.chat-mix-table \{[^}]*width:100%;[^}]*table-layout:fixed;/);
  assert.match(css, /\.chat-mix-table \{[^}]*font-size:13px;/);
  assert.match(css, /\.mix-top th,[^}]*font-weight:800/);
});

for (const inputMode of ['preset','upload']) test(`v4.37 ${inputMode} 實際更新後不在 agreement 重複排除說明，次要回覆 title 保留全文`,()=>{
  const h=harness({inputMode});h.apply();
  assert.equal(h.card.innerHTML.split('不計入共同數據庫').length-1,1);
  assert.equal(h.card.innerHTML.split('只留在這台裝置').length-1,1);
  assert.equal(h.node('[data-agreement]').textContent,'');
  for(const hook of ['[data-literal-reply]','[data-confirmed-reply]']) assert.equal(h.node(hook).title,h.node(hook).textContent);
  h.input(0);
  assert.equal(h.node('[data-agreement]').textContent,'');
  assert.equal(h.node('[data-mix-note]').title,h.note());
});

test('v4.39 合併依據保留額外品質理由，去掉已解釋的融合、準確率與個人基準重複',()=>{
  const h=harness({inputMode:'preset',vocalEvidence:{valid:false,calibrated:false,reliability:0,
    reasons:['尚無個人平靜基準','有效片段太短','收音過弱','錄音嚴重削波','有效片段太短']}});
  h.apply();
  assert.match(h.note(),/字面偏向『真心開心』，聲音偏向『真心開心』/); // 聲音欄實際為五類同分，取表格固定順序第一項。
  assert.match(h.note(),/沒有個人校準/);
  assert.doesNotMatch(h.note(),/尚無個人平靜基準|文字傾向|實際融合為|並非正確率/);
  for (const reason of ['有效片段太短','收音過弱','錄音嚴重削波']) assert.equal(h.note().split(reason).length-1,1);
  const b=h.blend(65);
  b.explain='字面內容已涵蓋；有效片段太短，尚無個人平靜基準；額外的錄音提示。';
  const before=JSON.stringify(b);
  const note=ChatFlow.mixExplanation(h.rec,b,h.blend(0),h.blend(100),65,false);
  assert.match(note,/額外的錄音提示/);assert.equal(note.split('有效片段太短').length-1,1);
  assert.doesNotMatch(note,/尚無個人平靜基準/);assert.equal(JSON.stringify(b),before);
});

test('v4.39 基準比較只更新一行文字，有校準列三項，示範或無基準用一句話',()=>{
  const h=harness({personalBaseline:{featureVersion:'prosody-v2',meanF0:170,sylPerSec:4,semitones:5},
    acoustics:{meanF0:340,sylPerSec:6,semitones:7}});
  h.apply();
  const line=h.node('[data-baseline-comparison]');
  assert.equal(line.textContent,'跟自己平常比：'+CalibrationFlow.comparison(h.rec.acoustics,h.rec.personalBaseline).map((v,i)=>`${['音高','語速','起伏'][i]} ${v}`).join('・'));
  assert.equal(line.innerHTML,'');assert.doesNotMatch(line.textContent,/\n/);
  const initial=line.textContent;h.input(20);assert.equal(line.textContent,initial);
  for (const r of [{personalBaseline:null},{inputMode:'preset'},{inputMode:'upload'}]) {
    const other=harness(r);other.apply();
    assert.equal(other.node('[data-baseline-comparison]').textContent,'跟自己平常比：沒有個人校準，無法比較');
  }
});

test('v4.39 貼切度按鈕保留 fitRating 欄位，按下立即存檔與上傳',()=>{
  const h=harness();let saved=0;h.ctx.saveRecords=()=>saved++;h.apply();
  const button={dataset:{v:'mid'},setAttribute(k,v){this[k]=v;}};
  h.card.querySelectorAll=selector=>selector==='.fit-btn'?[button]:[];
  h.node('[data-fit]').onclick({target:{closest:()=>button}});
  assert.equal(h.rec.fitRating,'mid');assert.equal(saved,1);assert.equal(h.uploads.length,1);
  assert.equal(h.uploads[0][0],'voice');assert.equal(h.uploads[0][1],h.rec);assert.equal(button['aria-pressed'],'true');
  assert.match(ChatFlow.analysis(h.rec),/data-v="mid" aria-pressed="true"/);
});
