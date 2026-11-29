const {trainingId}=require('./model-fixtures.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {stationHarness,metric,read}=require('./typing-station-dom.cjs');
const {VoiceCorrection,correctionDOM}=require('./correction-dom.cjs');
const model=require('../打字共同模型.js');
const plain=x=>JSON.parse(JSON.stringify(x));
const b1={...metric,uid:'b1',id:'B-1',participantId:trainingId('anonymous'),g:'B',emo:'平靜基準',immersion:2};
const b2={...b1,uid:'b2',id:'B-2'};
const trial={...metric,uid:'trial',id:'E-1',participantId:trainingId('anonymous'),who:'同學甲',g:'R',emo:'開心',typed:'同學，謝謝你'};
for(const [feedback,confirmed,label,reason] of [
 ['fits','真心開心','真心開心',''],['differs','激動生氣','激動生氣',''],['unsure','','','標了說不準'],
 ['fits','未知','','還沒標註'],['differs','','','還沒標註'],['invalid','真心開心','','還沒自己校正']
])test(`v4.17 ${feedback}/${confirmed} 採用與 build 一致，使用校正標籤`,()=>{
 const record={...trial,emotionFeedback:feedback,confirmedEmotion:confirmed,immersion:1};
 const rows=[b1,record],result=model.eligibility(record,rows),build=model.build(rows);
 assert.equal(result.reason,reason);assert.equal(result.eligible,!reason);
 assert.equal(build.usableSamples,Number(!reason));
 if(label)assert.equal(build.counts[label],1);
 assert.equal(record.emo,'開心');
});
for(const feedback of ['differs','unsure'])test(`v4.17 基準 ${feedback} 不校準、不採樣，與 GS 完全一致`,()=>{
 const record={...b1,emotionFeedback:feedback,confirmedEmotion:feedback==='differs'?'激動生氣':'',immersion:1};
 assert.equal(model.baselineFor([record],trainingId('anonymous')),null);
 assert(!model.eligibility(record,[b2,record]).eligible);
 assert.equal(model.build([record,b2]).usableSamples,0);
 const gs={};vm.createContext(gs);vm.runInContext(read('雲端收集器_AppsScript.gs'),gs);
 assert.deepEqual(plain(gs.TypingCommunityModel.build([record,b2])),plain(model.build([record,b2])));
 assert.deepEqual(plain(gs.TypingCommunityModel.eligibility(record,[record,b2])),model.eligibility(record,[record,b2]));
});
test('v4.17 舊紀錄仍按劇本與 immersion 判斷，不偷用既存 confirmedEmotion',()=>{
 for(const immersion of [1,2,3]){
  const r={...trial,immersion,confirmedEmotion:'放棄委屈'};
  const result=model.build([b1,r]);assert.equal(result.counts['真心開心'],Number(immersion>=2));
  assert.equal(result.counts['放棄委屈'],0);
 }
 assert(model.baselineFor([b1],trainingId('anonymous')));
});
test('v4.17 兩個不同且有效的校準回合才收成一行；無效與不同人的不湊數',()=>{
 const {ctx,$}=stationHarness(),j=ctx.TypingJourney;
 for(const rows of [[],[b1],[b1,{...b1,uid:'repeat'}],[b1,{...b2,participantId:'other'}],[b1,{...b2,emotionFeedback:'differs',confirmedEmotion:'激動生氣'}],[b1,{...b2,matchRatio:.5}]])
  assert.equal(j.calibrationText(rows,trainingId('anonymous')),'');
 ctx.realRows=[b1,b2];ctx.updateTypingJourney(2);
 assert.equal($('typingCalibrationLine').hidden,false);
 assert.equal($('typingCalibrationLine').textContent,'✓ 已校準｜平常每字 300 毫秒・按鍵停留 90 毫秒');
 for(const step of [1,2,3,4,2,5]){
  ctx.updateTypingJourney(step);
  assert.equal(($('typingStepBar').innerHTML.match(/aria-current="step"/g)||[]).length,1);
  assert.match($('typingStepBar').innerHTML,/（目前）/);
 }
});
for(const [keys,value,confirmed,rating] of [[['1'],'fits','真心開心',3],[['2','1'],'differs','平靜自然',1],[['3'],'unsure','',1]])
 test(`v4.17 鍵盤 ${keys.join('→')} 寫入 ${value}，校正前零保存與零上傳`,()=>{
  const h=stationHarness();h.ctx.realRows=[b1,b2];
  h.submit({...trial,target:trial.typed,after:'收到'});
  assert.equal(h.uploads.length,0);assert.equal(h.ctx.saves,undefined);
  assert.equal(h.ctx.activeTrial,null);assert.equal(h.chats.length,2);
  if(keys[0]==='2'){
   h.key('2');assert.equal(h.uploads.length,0);assert.equal(h.ctx.saves,undefined);
   assert.equal(h.correction.tones.length,4);assert(!h.correction.tones.some(b=>b.dataset.correctionEmotion==='真心開心'));
   assert(h.correction.tones[0].focused);h.key(keys[1]);
  }else h.key(keys[0]);
  const r=h.uploads[0];assert.equal(h.uploads.length,1);assert.equal(h.ctx.saves,1);
  assert.equal(r.emotionFeedback,value);assert.equal(r.confirmedEmotion,confirmed);
  assert.equal(r.immersion,rating);assert.equal(r.selfRating,rating);assert.equal(r.emo,'開心');
  assert.equal(r.who,'同學甲');assert.equal(r.typed,'同學，謝謝你');assert.equal(r.typedText,r.typed);
  assert(h.$('typingContinueBtn').focused);assert.equal(h.ctx.simIndex,0);
  assert.match(h.$('replyDock').innerHTML,/跟自己平常比/);assert.doesNotMatch(h.$('replyDock').innerHTML,/機器|共同準則<|<canvas|<svg|<progress/);
  h.key('1');assert.equal(h.uploads.length,1); // stale events cannot resubmit
  h.$('typingContinueBtn').onclick();assert.equal(h.ctx.simIndex,1);
 });
for(const n of [1,2,3,4])test(`v4.17 展開後數字 ${n} 可選四種語氣，忽略 IME 與組合快捷鍵`,()=>{
 const h=correctionDOM('真心開心'),writes=[];
 VoiceCorrection.bind(h.card,(...args)=>writes.push(args),{keyboard:true,once:true});
 const key=(key,extras={})=>h.card.onkeydown({key,preventDefault(){},...extras});
 key('1',{isComposing:true});key('1',{keyCode:229});key('1',{repeat:true});key('1',{ctrlKey:true});
 key('1',{target:{tagName:'INPUT',type:'text'}});assert.equal(writes.length,0);
 key('2');assert.equal(writes.length,0);key(String(n));
 assert.deepEqual(writes,[['differs',h.tones[n-1].dataset.correctionEmotion]]);
});
test('v4.17 三頁共用按鈕程式；打字文案、基準文案與鍵號清楚且沒有提前揭露判讀',()=>{
 for(const f of ['index.html','語調情緒解析室.html','打字語氣測試.html'])assert.match(read(f),/語音校正.js\?v=4.38/);
 const normal=VoiceCorrection.render({},trial,'真心開心',{mode:'typing'});
 const base=VoiceCorrection.render({},b1,'平靜自然',{mode:'typing'});
 assert.match(normal,/對，我是帶著『真心開心』打的/);assert.match(normal,/說不準／只是照打/);
 assert.match(base,/對，就是平常的樣子/);assert.match(base,/不對，我其實帶著別的心情/);
 for(const html of [normal,base]){assert.doesNotMatch(html,/機器|同學/);assert.equal((html.match(/data-correction-emotion=/g)||[]).length,4);assert.match(html,/<kbd>1<\/kbd>/);}
 const voice=VoiceCorrection.render({label:'平靜自然'},b1,'真心開心');
 assert.doesNotMatch(voice,/機器聽起來/);assert.match(voice,/對，我就是真心開心/);assert.doesNotMatch(voice,/<kbd>/);
});
test('v4.17 校準不對與說不準顯示重打，重打替換本輪列且保留失敗紀錄',()=>{
 for(const value of ['differs','unsure']){
  const h=stationHarness();h.submit({...b1,target:'平常回覆訊息'});
  h.key(value==='differs'?'2':'3');if(value==='differs')h.key('1');
  assert.match(h.$('replyDock').innerHTML,/這一回合不像平常，建議重打一次校準/);
  assert.match(h.$('replyDock').innerHTML,/id="typingRetryBtn"/);
  let retried=false;h.ctx.openReplyInput=()=>{retried=true;};h.$('typingRetryBtn').onclick();assert(retried);
  h.submit({...b1,target:'平常回覆訊息'});h.key('1');
  assert.equal(h.ctx.realRows.length,2);assert.equal(h.ctx.simSessionRecords.length,1);
  assert.equal(h.ctx.simSessionRecords[0].emotionFeedback,'fits');
  assert.doesNotMatch(h.$('replyDock').innerHTML,/id="typingRetryBtn"/);
 }
});
test('v4.17 保留分心勾選，校正不能覆蓋分心排除條件',()=>{
 const h=stationHarness();h.ctx.realRows=[b1,b2];h.submit({...trial,target:trial.typed});h.$('quickDist').checked=true;h.key('1');
 assert(h.uploads[0].distracted);assert.equal(model.eligibility(h.uploads[0],h.ctx.realRows).reason,'有分心');
});
test('v4.17 跟自己比的三個數字、無基準與缺值處理',()=>{
 const {ctx}=stationHarness(),j=ctx.TypingJourney,base=j.baseline([b1,b2],trainingId('anonymous'));
 assert.equal(j.comparison({...trial,msPerChar:450,pauseCount:3,delRatio:7},base),'每字慢 5 成・長停頓多 2 次・刪改多 5%');
 assert.equal(j.comparison({...trial,msPerChar:240,pauseCount:0,delRatio:0},base),'每字快 2 成・長停頓少 1 次・刪改少 2%');
 assert.equal(j.comparison(trial,null),'無法比較');assert.equal(j.comparison({...trial,pauseCount:undefined},base),'無法比較');
});
const activeModel={schema:model.schema,version:'fixture',centroids:Object.fromEntries(model.labels.map((l,i)=>[l,[Array(7).fill(i)]])),
 validation:{method:'leave-one-user-out',users:10,samples:50,macroF1:.8,recall:[.8,.8,.8,.8,.8]}};
test('v4.17 有合格共同準則與個人基準才用全班，否則手寫；不採用未達門檻模型',()=>{
 const {ctx}=stationHarness(),j=ctx.TypingJourney;
 const r={...trial,emotionFeedback:'fits',confirmedEmotion:'真心開心'};
 assert(model.accepts(activeModel));
 assert.equal(j.analyze(r,[b1,b2],activeModel).source,'共同準則');
 assert.equal(j.analyze(r,[b1],activeModel).source,'共同準則'); // 沿用單筆基準可比較其他回合的門檻
 assert.equal(j.analyze(r,[b1,b2],activeModel).machine,model.predict(activeModel,r,model.baselineFor([b1,b2],trainingId('anonymous'))).top);
 for(const [rows,m] of [[[],activeModel],[[b1,b2],null],[[b1,b2],{...activeModel,validation:{}}]])assert.equal(j.analyze(r,rows,m).source,'手寫規則');
});
test('v4.17 完成表十列、三者欄位、不一致文字、採用數與後續入口；再打保留校準',()=>{
 const h=stationHarness(),{ctx,$}=h;ctx.realRows=[b1,b2];
 ctx.simSessionRecords=Array.from({length:10},(_,i)=>({...trial,uid:'run-'+i,emotionFeedback:i%2?'differs':'unsure',confirmedEmotion:i%2?'激動生氣':''}));
 ctx.simQueue=Array.from({length:10},()=>({}));
 ctx.realRows.push(...ctx.simSessionRecords);ctx.finishSimulation();
 const table=$('typingAnalysis').innerHTML;
 assert.equal((table.match(/<tr>/g)||[]).length,11);
 for(const text of ['劇本心情','機器讀到的','我的校正','三者不一致','手寫規則']) assert(table.includes(text),text);
 assert.match($('simDone').innerHTML,/⑤ 看分析/);assert.match($('simDone').innerHTML,/這一輪 5 筆符合採用條件/);
 assert.match($('simDone').innerHTML,/再打一輪（保留校準）/);assert.match($('simDone').innerHTML,/接著到 ④ 小聆/);
 assert.doesNotMatch(table+$('simDone').innerHTML,/<canvas|<svg|<progress|type="range"/);
 ctx.typingActiveModel=activeModel;ctx.renderTypingAnalysis();assert.match($('typingAnalysis').innerHTML,/共同準則/);
 $('doneRestart').onclick();assert(ctx.restarted);assert(ctx.TypingJourney.baseline(ctx.realRows,trainingId('anonymous')));
 assert.match(read('打字流程.css'),/\.typing-analysis-scroll[^}]*overflow-x:auto/);
});
test('v4.17 小聆共用抽檔結果符合 v4.16 固定輸入快照（含訓練與種子、缺停留與工作階段基準）',()=>{
 const {ctx}=stationHarness(),engine=ctx.TypingCalibrationEngine;
 const fixtures=JSON.parse(read('tests/typing-engine-v416.json'));
 for(const f of fixtures.cases){
  const state=engine.buildTypingModel(f.trained ? fixtures.trainingRecords : [],{room:'offline'});
  assert.deepEqual(plain(engine.analyzeTypingWithClassModel(f.metrics,f.opts,state)),f.expected);
 }
 for(const f of ['打字語氣測試.html','情緒對話機器人.html'])assert.match(read(f),/打字判讀.js\?v=4.38/);
 assert.doesNotMatch(read('情緒對話機器人.html'),/const TypingCalibrationEngine =/);
});
test('v4.17 稱呼只改介面與共用選項，代稱、劇本、輸入文字保留',()=>{
 const html=read('打字語氣測試.html');
 assert.match(html,/mountHeaderCloudUI\(\{address:"self"\}\)/);
 const ui=html.slice(html.indexOf('<main id="view-sim"'),html.indexOf('<!-- ===== 視圖二')).replace('value="同學甲"','');
 assert.doesNotMatch(ui,/同學/);assert.match(html,/value="同學甲"/);
 assert.match(html,/partner: "同組同學 小宇"/);
 const body=html.slice(html.indexOf('function submitReply('),html.indexOf('function updateTypingEligibilityLines('));
 assert.doesNotMatch(body,/voiceAddress|replace\(\/同學/);
 assert.match(html,/這兩句是校準：像平常回訊息一樣打，不用演。之後每一回合都跟它比。/);
});

test('v4.17 中途結束只保留已校正紀錄，未打完不能提前看機器分析',()=>{
 const {ctx,$}=stationHarness();ctx.simQueue=[{},{}];ctx.realRows=[b1,b2];
 ctx.simSessionRecords=[{...trial,emotionFeedback:'fits',confirmedEmotion:'真心開心'}];
 ctx.finishSimulation();assert.match($('simDone').innerHTML,/打完本輪才看分析/);
 assert.equal($('typingAnalysis').innerHTML,'');
 assert.doesNotMatch($('simDone').innerHTML,/機器讀到的|三者一致/);
});

test('v4.17 GS 既有 JSON 欄完整保留校正欄位，原劇本／代稱／文字與自評欄的值正確',()=>{
 const gs={Utilities:{formatDate:d=>d.toISOString()}};vm.createContext(gs);vm.runInContext(read('雲端收集器_AppsScript.gs'),gs);
 const {ctx}=stationHarness();
 for(const [value,confirmed,rating] of [['fits','真心開心',3],['differs','激動生氣',1],['unsure','',1]]){
  const r={...trial,typedText:trial.typed};ctx.TypingJourney.feedback(r,value,confirmed);
  const row=gs.buildTypingRow_(r),json=JSON.parse(row.at(-1));
  assert.equal(row[8],trial.emo);assert.equal(row[18],rating);
  assert.equal(json.emotionFeedback,value);assert.equal(json.confirmedEmotion,confirmed);
  assert.equal(json.who,trial.who);assert.equal(json.typedText,trial.typed);
 }
});
