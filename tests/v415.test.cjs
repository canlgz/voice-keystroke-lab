const {VoiceCorrection,correctionDOM} = require('./correction-dom.cjs');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const Flow = require('../話中有話流程.js');
const Calibration = require('../聲音校準流程.js');
const CommunityModel = require('../共同模型.js');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html = read('index.html');
const scenes = vm.runInNewContext(html.match(/const SCENES = (\[[\s\S]*?\n\]);/)[1]);
const extract = name => html.match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
const live = () => ({uid:'same-uid',inputMode:'microphone',intendedEmo:'放棄委屈',transcript:'同學說我做得很好',who:'同學甲#R2',hasLexical:true,
  literalReply:'字面回覆',awareReply:'語氣回覆',acoustics:{meanF0:340,sylPerSec:6,semitones:7},personalBaseline:{meanF0:170,sylPerSec:4,semitones:5}});
function harness(storedWeight = '12') {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector,{value:'',textContent:'',style:{},dataset:{},setAttribute(k,v){this[k]=v;},
      focus(){this.focused=true;},querySelector:node,querySelectorAll:()=>[],getBoundingClientRect:()=>({top:0})});
    return nodes.get(selector);
  };
  const card = {innerHTML:'',querySelector:node,querySelectorAll:()=>[]};
  const writes=[], uploads=[], focus=[];
  const storage = new Map([['voice-dual-weight-v1',storedWeight]]);
  const c={VoiceCorrection,console,CommunityModel,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:node,addEventListener(){}},navigator:{onLine:false}};
  c.window=c;vm.createContext(c);vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],c);
  const rec=live();
  const {card:correction,buttons,tones,alternatives}=correctionDOM(rec.intendedEmo);
  nodes.set('[data-voice-correction]',correction);
  const b = w => ({available:true,label:'偏平靜自然',topEmo:w===100?'冷淡嘲諷':'平靜自然',lexTopEmo:'真心開心',vocTopEmo:'冷淡嘲諷',aware:w===100,hasLexical:true,mismatch:true,lexicalWeight:100-w,vocalWeight:w,
    probs:Object.fromEntries(['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'].map(e=>[e,20])),explain:'測試依據'});
  Object.assign(c,{ChatFlow:Flow,CalibrationFlow:Calibration,EMOS:['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'],EMO_COLOR:{},
    getRecordBlended:(_,w)=>b(w),chatHistory:[],vocalWeightPct:65,saveRecords:()=>writes.push({...rec}),scheduleSaveRecords(){},renderSideWeightUI(){},
    ClassroomCloud:{uploadRecord:(kind,r)=>uploads.push({kind,...r})},syncPromptCorrection(){},focusChatStage:(step)=>focus.push(step),
    updateVoiceContribution(root,r){root.querySelector('[data-community-eligibility]').textContent=c.VoiceCore.communityEligibility(r).reason;},startNextChatLine(){}});
  vm.runInContext(html.match(/const MACHINE_INITIAL_WEIGHT = [^;]+;\nconst vocalWeightPct = [^;]+;/)[0]+'\n'+extract('mountChatTurn'),c);
  return {c,card,node,rec,buttons,tones,alternatives,writes,uploads,focus,storage};
}

test('② 五步目前狀態與非顏色標記：未校準1、缺語氣2、可錄音3、待校正4、已校正5',()=>{
  const cases=[{calibrated:false},{calibrated:true},{calibrated:true,target:'放棄委屈'},{calibrated:true,record:live()},
    {calibrated:true,record:{...live(),emotionFeedback:'unsure'}}];
  cases.forEach((s,i)=>{const step=Flow.current(s);assert.equal(step,i+1);const markup=Flow.journey(step);
    assert.equal((markup.match(/aria-current="step"/g)||[]).length,1);assert.match(markup,/進行中/);assert.match(markup,/已完成|待進行/);});
  assert.equal(Flow.current({calibrated:true,record:{...live(),emotionFeedback:'differs',confirmedEmotion:''}}),4);
});

for (const feedback of ['fits','differs','unsure']) test(`② 實際 mount → ${feedback}：校正前不建立分析／回覆；完成後才建立且聚焦第5步`,()=>{
  const h=harness();const apply=h.c.mountChatTurn(h.card,h.rec,{obliviousPositive:'備用字面回覆'});apply(65,false);
  assert.match(h.card.innerHTML,/data-awaiting-correction/);
  assert.doesNotMatch(h.card.innerHTML,/data-chat-analysis|data-literal-reply|data-aware-reply|情緒線索占比|判讀依據|測試依據/);
  assert.equal(h.c.chatHistory.length,0);
  h.buttons.find(b=>b.dataset.emotionFeedback===feedback).onclick();
  if(feedback==='differs') h.tones.find(b=>b.dataset.correctionEmotion==='激動生氣').onclick();
  assert.match(h.card.innerHTML,/data-chat-analysis/);assert.match(h.card.innerHTML,/chat-three/);assert.match(h.card.innerHTML,/chat-replies/);
  assert.match(h.node('[data-conclusion]').innerHTML,/自己想表達的.*機器聽到的.*自己的校正/);
  assert.equal(h.rec.confirmedEmotion,feedback==='fits'?'放棄委屈':feedback==='differs'?'激動生氣':'');
  assert.equal(h.focus.at(-1),5);assert.equal(h.writes.at(-1).uid,'same-uid');assert.equal(h.uploads.at(-1).kind,'voice');
  assert.equal(h.rec.who,'同學甲#R2');assert.equal(h.rec.transcript,'同學說我做得很好');
  assert.equal(h.c.chatHistory.length,1);
});

test('② 「不對」未選語氣不能建立分析；錄音前未選語氣不取得麥克風',async()=>{
  const h=harness();h.c.mountChatTurn(h.card,h.rec,{})(65,false);h.buttons[1].onclick();
  assert.equal(h.writes.length,0);assert.doesNotMatch(h.card.innerHTML,/data-chat-analysis/);
  let acquired=0;Object.assign(h.c,{busy:false,calBusy:false,micPending:false,mediaRecorder:null,pickedEmo:'',pendingCorrections:new Map(),whoNow:()=> '同學甲'});
  h.c.requireVoiceCalibration=()=>true;h.c.VoiceCore.getWarmMicStream=async()=>{acquired++;};
  vm.runInContext(extract('toggleMic'),h.c);await h.c.toggleMic();
  assert.equal(acquired,0);assert.match(h.node('dockErr').textContent,/還沒選.*語氣.*第 2 步/);assert.equal(h.focus.at(-1),2);
});

for(const mode of ['preset','upload']) test(`② ${mode} 直接分析、不經校正、不計採用`,()=>{
  const h=harness();Object.assign(h.rec,{inputMode:mode,isPreset:mode==='preset'});
  assert.equal(Flow.current({calibrated:false,record:h.rec}),5);
  h.c.mountChatTurn(h.card,h.rec,{})(65,false);
  assert.match(h.card.innerHTML,/不計入共同數據庫/);assert.doesNotMatch(h.card.innerHTML,/data-voice-correction/);
  assert.equal(h.c.VoiceCore.communityEligibility(h.rec).eligible,false);
});

test('② 拉桿只改第2格，字面、第3格、自己校正與逐字稿不變',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'fits',confirmedEmotion:'放棄委屈'});
  h.c.mountChatTurn(h.card,h.rec,{})(65,false);
  const before=[h.node('[data-literal-reply]').textContent,h.node('[data-aware-reply]').innerHTML,h.node('[data-confirmed-reply]').textContent];
  h.node('[data-turn-range]').oninput({target:{value:'100'}});
  assert.equal(h.node('[data-literal-reply]').textContent,before[0]);assert.notEqual(h.node('[data-aware-reply]').innerHTML,before[1]);
  assert.equal(h.node('[data-confirmed-reply]').textContent,before[2]);
  assert.match(h.node('[data-aware-reply]').innerHTML,/你是對這件事有些不滿/);
  h.node('[data-turn-range]').oninput({target:{value:'0'}});assert.match(h.node('[data-aware-reply]').innerHTML,/好喔收到/);
  assert.equal(h.rec.confirmedEmotion,'放棄委屈');assert.equal(h.rec.transcript,'同學說我做得很好');
});

test('①② 共用同一個 comparison 函式，缺值無法比較，①不載入②樣式',()=>{
  assert.equal(Flow.comparison,Calibration.comparison);
  for(const file of ['index.html','語調情緒解析室.html']) assert.match(read(file),/CalibrationFlow.comparison\(rec.acoustics, rec.personalBaseline\)/);
  assert.deepEqual(Flow.comparison({},null),['無法比較','無法比較','無法比較']);
  assert.doesNotMatch(read('語調情緒解析室.html'),/話中有話流程/);
});

test('② 缺逐字稿的補字區在三回覆上方且不在摺疊區；有逐字稿則不建立',()=>{
  const rec={...live(),emotionFeedback:'unsure',hasLexical:false,suggestedLine:'同學說「<很好>」'};
  const before=JSON.stringify(rec), markup=Flow.analysis(rec);
  assert(markup.indexOf('data-turn-lexical') < markup.indexOf('class="chat-replies"'));
  assert.match(markup,/機器沒聽清楚你說的字。你剛才說的是？/);
  assert.match(markup,/就是這句：『同學說「&lt;很好&gt;」』/);
  assert.equal((markup.match(/data-turn-lex-inp/g)||[]).length,1);
  assert.doesNotMatch(markup.slice(markup.indexOf('<details')),/data-turn-lex/);
  assert.equal(JSON.stringify(rec),before);
  assert.doesNotMatch(Flow.analysis({...rec,suggestedLine:''}),/data-turn-lex-suggest|就是這句/);
  assert.doesNotMatch(Flow.analysis({...rec,hasLexical:true}),/data-turn-lexical|data-turn-lex-inp/);
});

test('② 建議台詞取自情境 × 語氣，自由講不帶入參考例句',()=>{
  const scene={id:'S1',refLine:'情境台詞',samples:{'放棄委屈':'sample'}};
  assert.equal(Flow.suggestedLine(scene,'放棄委屈',{sample:{line:'該語氣台詞'}}),'該語氣台詞');
  assert.equal(Flow.suggestedLine(scene,'真心開心',{}),'情境台詞');
  assert.equal(Flow.suggestedLine({...scene,id:'S4'},'放棄委屈',{sample:{line:'自由講範例'}}),'');
  assert.match(extract('toggleMic'),/const recordingSuggestedLine = ChatFlow.suggestedLine[\s\S]*suggestedLine: recordingSuggestedLine/);
  assert.match(extract('handleUserAudio'),/suggestedLine: opts.suggestedLine \|\| ""/);
});

test('② 實際錄音 handler 固定保存開始錄音時的建議台詞，不傳成逐字稿或 presetLine',async()=>{
  const h=harness(), sent=[];
  let now=0;
  for(const id of ['micBtn','scriptCueBox']) h.node(id).classList={add(){}};
  Object.assign(h.c,{busy:false,calBusy:false,micPending:false,mediaRecorder:null,currentView:'chat',
    pickedEmo:'放棄委屈',pendingCorrections:new Map(),curSceneId:'S1',
    SCENES:[{id:'S1',samples:{'放棄委屈':'sample'},refLine:'備用台詞'}],PRESET_AUDIO_META:{sample:{line:'錄音當時的台詞'}},
    whoNow:()=> '同學甲',requireVoiceCalibration:()=>true,renderPromptDock(){},stopWave(){},updateMicReadyUI(){},
    startWave(){},renderChatStepBar(){},resetMicButtonUI(){},stopStreamTracks(){},
    performance:{now:()=>now},Blob,handleUserAudio:async(blob,label,opts)=>sent.push(opts),
    MediaRecorder:class {constructor(){this.mimeType='audio/webm';}start(){this.state='recording';}}
  });
  h.c.VoiceCore.getWarmMicStream=async()=>({});
  h.c.VoiceCore.createBrowserSpeechSession=()=>({start(){},finish:async()=>'',abort(){}});
  vm.runInContext(extract('toggleMic'),h.c);
  await h.c.toggleMic();
  const mr=h.c.mediaRecorder;
  assert(mr);
  mr.ondataavailable({data:new Blob(['a'.repeat(500)])});
  h.c.PRESET_AUDIO_META.sample.line='後來改掉的台詞';h.c.pickedEmo='真心開心';h.c.curSceneId='S4';
  now=1000;await mr.onstop();
  assert.equal(sent.length,1);assert.equal(sent[0].suggestedLine,'錄音當時的台詞');
  assert.equal(sent[0].intendedEmo,'放棄委屈');assert.equal(sent[0].browserSttText,'');
  assert.equal(sent[0].presetLine,undefined);assert.equal(sent[0].transcript,undefined);
});

for (const method of ['suggestion','input']) test(`② ${method} 明確確認才補字，回覆與衝突立即更新，收成摘要且可修改`,()=>{
  const h=harness();
  Object.assign(h.rec,{emotionFeedback:'differs',confirmedEmotion:'激動生氣',hasLexical:false,transcript:'（尚未取得實際逐字稿）',suggestedLine:method==='suggestion'?'太棒了謝謝你':'',
    literalReply:'尚未取得文字',awareReply:'尚不確定',vocalProbs:{'真心開心':0,'平靜自然':0,'冷淡嘲諷':95,'激動生氣':3,'放棄委屈':2}});
  vm.runInContext(extract('getRecordBlended'),h.c);
  const block=h.node('[data-turn-lexical]');
  block.querySelector=selector=>{
    const attr=selector.slice(1,-1);
    return block.innerHTML.includes(attr) ? h.node(selector) : null;
  };
  h.c.mountChatTurn(h.card,h.rec,{})(65,false);
  const before=[h.node('[data-literal-reply]').textContent,h.node('[data-aware-reply]').innerHTML,h.node('[data-conflict]').textContent];
  h.node('[data-turn-lex-inp]').value='太棒了謝謝你';
  assert.equal(h.rec.hasLexical,false);assert.equal(h.rec.lexicalText,undefined);
  assert.equal(h.rec.transcript,'（尚未取得實際逐字稿）');assert.equal(h.uploads.length,0);
  if(method==='suggestion') h.node('[data-turn-lex-suggest]').onclick();
  else h.node('[data-turn-lex-form]').onsubmit({preventDefault(){}});
  assert.equal(h.rec.hasLexical,true);assert.equal(h.rec.lexicalText,'太棒了謝謝你');
  assert.equal(h.rec.transcript,'（尚未取得實際逐字稿）');assert.equal(h.rec.who,'同學甲#R2');
  assert.notEqual(h.node('[data-literal-reply]').textContent,before[0]);
  // 補字前後主判相同；小字現已統一顯示拉桿比例，不再因實際採計權重變動。
  assert.equal(h.node('[data-aware-reply]').innerHTML,before[1]);
  assert.notEqual(h.node('[data-conflict]').textContent,before[2]);
  assert.match(h.node('[data-conflict]').textContent,/話中有話：只看字面會回錯，機器這次也沒聽出來。/);
  assert.match(block.innerHTML,/你說的是：『太棒了謝謝你』/);
  assert.doesNotMatch(block.innerHTML,/data-turn-lex-inp|data-turn-lex-suggest/);
  assert.equal(h.uploads.at(-1).lexicalText,'太棒了謝謝你');
  h.node('[data-turn-lex-edit]').onclick();
  assert.match(block.innerHTML,/data-turn-lex-inp/);assert(h.node('[data-turn-lex-inp]').focused);
  const saved=JSON.stringify(h.rec), uploads=h.uploads.length;
  h.node('[data-turn-lex-inp]').value='   ';
  h.node('[data-turn-lex-form]').onsubmit({preventDefault(){}});
  assert.equal(JSON.stringify(h.rec),saved);assert.equal(h.uploads.length,uploads);
  h.node('[data-turn-lex-inp]').value='我很生氣';
  h.node('[data-turn-lex-form]').onsubmit({preventDefault(){}});
  assert.equal(h.rec.lexicalText,'我很生氣');assert.match(block.innerHTML,/你說的是：『我很生氣』/);
  assert.match(h.node('[data-conflict]').textContent,/這句話字面和心裡想的一致，沒有話中有話。/);
  assert.equal(h.rec.transcript,'（尚未取得實際逐字稿）');
});

test('② 校準移出左側，保留 id、身分代號與故事人物；稱呼不套用到逐字稿',()=>{
  const aside=html.match(/<aside class="side-rail"[\s\S]*?<\/aside>/)[0];
  assert.doesNotMatch(aside,/id="calBar"/);assert.match(aside,/id="sceneGrid"/);
  assert.match(html,/<div class="main-stage">[\s\S]*id="calBar"/);
  assert.match(html,/id="who" value="同學甲"/);assert.match(html,/partner: "同組同學 小宇"/);
  assert.doesNotMatch(Flow.correction(live(),{label:'偏平靜自然'}),/同學/);
  assert.doesNotMatch(Flow.analysis({...live(),emotionFeedback:'unsure'}),/同學/);
  assert.match(html,/mountHeaderCloudUI\(\{address:"self"\}\)/);
  assert.doesNotMatch(html,/voiceAddress\([^\n]*(?:transcript|whoNow)/);
  assert.match(read('話中有話流程.css'),/prefers-reduced-motion:reduce/);
});

test('② 情境1稱讚＋機器開心＋校正嘲諷：字面當真，校正道歉補救，保存新欄位',()=>{
  const h=harness(), scene=scenes[0];
  const text='喔，哇。你這次，真的幫了超大的忙耶。';
  const lexical=h.c.VoiceCore.analyzeChineseLexical(text,'emo5');
  Object.assign(h.rec,{transcript:text,intendedEmo:'冷淡嘲諷',lexicalProbs:lexical.probs,
    vocalProbs:{'真心開心':100},vocalEvidence:null});
  vm.runInContext(extract('getRecordBlended'),h.c);
  h.c.mountChatTurn(h.card,h.rec,scene)(65,false);
  h.buttons[0].onclick();
  assert.equal(h.rec.topEmo,'真心開心');
  assert.equal(h.node('[data-literal-reply]').textContent,scene.obliviousPositive.replace(/（[^）]*）\s*$/,'').trim()); // 旁白括號不放進對話泡泡
  assert.equal(h.node('[data-confirmed-reply]').textContent,scene.replies['冷淡嘲諷']);
  assert.match(h.rec.confirmedReply,/抱歉.*簡報重做/);
  assert.notEqual(h.rec.confirmedReply,h.rec.literalReply);
  assert.equal(h.node('[data-conflict]').textContent,'話中有話：只看字面會回錯，機器這次也沒聽出來。');
  assert.equal(h.uploads.at(-1).confirmedReply,h.rec.confirmedReply);
  assert.equal(h.writes.at(-1).confirmedReply,h.rec.confirmedReply);
  assert.equal(h.rec.reply,h.rec.escalate?h.rec.awareReply:h.rec.literalReply);
  assert.notEqual(h.rec.awareReply,h.rec.confirmedReply);
});

test('② 三者語氣的125種關係：結論互斥，包含機器對但字面錯',()=>{
  const labels=['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  for(const literal of labels) for(const machine of labels) for(const confirmed of labels) {
    const result=Flow.replyComparison({confirmedEmotion:confirmed},scenes[0],{
      available:true,hasLexical:true,lexTopEmo:literal,topEmo:machine});
    const expected=machine===confirmed
      ? literal===confirmed?'機器這次聽出話裡的意思了。':'話中有話：只看字面會回錯，但機器聽出來了。'
      : literal===confirmed?'這句話字面和心裡想的一致，沒有話中有話。':'話中有話：只看字面會回錯，機器這次也沒聽出來。';
    assert.equal(result.conclusion,expected,`${literal}/${machine}/${confirmed}`);
  }
});

test('② 說不準固定說明，不使用殘留校正值；示範未校正不宣稱機器聽懂',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'unsure',confirmedEmotion:'冷淡嘲諷'});
  h.c.mountChatTurn(h.card,h.rec,scenes[0])(65,false);
  assert.equal(h.node('[data-confirmed-reply]').textContent,'自己也說不準，所以沒有標準回覆。這種時候，對方最好先問清楚。');
  assert.match(h.node('[data-conflict]').textContent,/自己也說不準，暫時無法比較/);
  const example=Flow.replyComparison({},scenes[0],{available:true,hasLexical:true,lexTopEmo:'真心開心',topEmo:'真心開心'});
  assert.equal(example.confirmedReply,'這次沒有自己的校正，所以沒有標準回覆。');
  assert.match(example.conclusion,/沒有自己的校正/);
});

test('② 沒有逐字稿仍有機器與校正回覆，保留補字區，線索不足不宣稱聽懂',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'fits',confirmedEmotion:'放棄委屈',hasLexical:false,
    transcript:'（尚未取得實際逐字稿）',vocalProbs:{'冷淡嘲諷':100}});
  vm.runInContext(extract('getRecordBlended'),h.c);
  h.c.mountChatTurn(h.card,h.rec,scenes[0])(65,false);
  assert.equal(h.node('[data-literal-reply]').textContent,'還沒有文字，無法只看字面回覆');
  assert.match(h.card.innerHTML,/data-turn-lexical/);
  assert(h.node('[data-aware-reply]').innerHTML.includes(scenes[0].replies['冷淡嘲諷']));
  assert.equal(h.node('[data-confirmed-reply]').textContent,scenes[0].replies['放棄委屈']);
  assert.match(h.node('[data-conflict]').textContent,/沒有文字，無法比較/);
  const insufficient=Flow.replyComparison(h.rec,scenes[0],{available:false,hasLexical:true,lexTopEmo:'真心開心',topEmo:'放棄委屈'});
  assert.match(insufficient.conclusion,/機器的線索不足/);
});

test('② 四情境×三負向語氣都有40字內情境回覆，字面負向也取同一來源',()=>{
  for(const scene of scenes) for(const emotion of ['冷淡嘲諷','激動生氣','放棄委屈']) {
    const reply=scene.replies[emotion];
    assert.equal(typeof reply,'string');assert(reply.trim());assert([...reply].length<=40);
    assert.notEqual(reply,scene.obliviousPositive);
    const result=Flow.replyComparison({confirmedEmotion:emotion},scene,{available:true,hasLexical:true,lexTopEmo:emotion,topEmo:emotion});
    assert.equal(result.confirmedReply,reply);assert.equal(result.literalReply,reply);assert.equal(result.machineReply,reply);
  }
});

test('② 本機回覆取字面與聲音各自主判，不再以負向門檻決定字面回覆',()=>{
  const h=harness();Object.assign(h.c,{whoNow:()=>'',vocalWeightPct:65});
  vm.runInContext(extract('normalizeAiJson')+'\n'+extract('localFallbackAnalyze'),h.c);
  h.c.VoiceCore.scoreContinuousProsody=()=>({emo5:{'真心開心':100},vocalTone:'測試聲音'});
  const result=h.c.localFallbackAnalyze({},scenes[0],null,'你這次真的幫了超大的忙耶',false);
  assert.equal(result.literalReply,scenes[0].obliviousPositive.replace(/（[^）]*）\s*$/,'').trim());
  assert.equal(result.awareReply,Flow.replyForEmotion(scenes[0],'真心開心'));
});

test('② 實際融合0／65／100：第2格按融合主判，字面與校正固定，舊紀錄欄位仍按原分支',()=>{
  const h=harness(), scene=scenes[0];
  Object.assign(h.rec,{emotionFeedback:'differs',confirmedEmotion:'冷淡嘲諷',
    lexicalProbs:{'真心開心':100},vocalProbs:{'冷淡嘲諷':100},vocalEvidence:null});
  vm.runInContext(extract('getRecordBlended'),h.c);
  const apply=h.c.mountChatTurn(h.card,h.rec,scene);
  for(const weight of [0,65,100,0]) {
    apply(weight,false);
    const machine=weight===0?'真心開心':'冷淡嘲諷';
    assert.equal(h.rec.topEmo,machine);
    assert(h.node('[data-aware-reply]').innerHTML.includes(Flow.replyForEmotion(scene,machine)));
    assert.equal(h.node('[data-literal-reply]').textContent,scene.obliviousPositive.replace(/（[^）]*）\s*$/,'').trim()); // 旁白括號不放進對話泡泡
    assert.equal(h.node('[data-confirmed-reply]').textContent,scene.replies['冷淡嘲諷']);
    assert.equal(h.rec.awareReply,scene.replies['冷淡嘲諷']);
    assert.equal(h.rec.reply,h.rec.escalate?h.rec.awareReply:h.rec.literalReply);
    assert.equal(h.node('[data-conflict]').textContent,weight===0
      ? '話中有話：只看字面會回錯，機器這次也沒聽出來。'
      : '話中有話：只看字面會回錯，但機器聽出來了。');
  }
});

test('v4.16 拉桿保留三格語氣摘要、線索圖、依據與採用條件，只更新中間回覆和結論',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'fits',confirmedEmotion:'放棄委屈'});
  h.c.mountChatTurn(h.card,h.rec,{})(65,false);
  const fixed=['[data-literal-reply]','[data-confirmed-reply]','[data-conclusion]','[data-agreement]',
    '[data-mini-bars]','[data-evidence]','[data-community-eligibility]'];
  const before=fixed.map(s=>[h.node(s).innerHTML,h.node(s).textContent]);
  const eligibility=h.c.VoiceCore.communityEligibility(h.rec);
  h.node('[data-turn-range]').oninput({target:{value:'100'}});
  assert.deepEqual(fixed.map(s=>[h.node(s).innerHTML,h.node(s).textContent]),before);
  assert.deepEqual(h.c.VoiceCore.communityEligibility(h.rec),eligibility);
  assert.equal(h.node('[data-turn-range]')['aria-valuetext'],'語氣 100%，字面 0%');
});

test('v4.16 無逐字稿停用拉桿；確認補字後啟用，自己的校正不變',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'differs',confirmedEmotion:'冷淡嘲諷',
    hasLexical:false,lexicalText:'',transcript:'（尚未取得實際逐字稿）',vocalProbs:{'冷淡嘲諷':100}});
  vm.runInContext(extract('getRecordBlended'),h.c);
  h.c.mountChatTurn(h.card,h.rec,scenes[0])(65,false);
  assert.equal(h.node('[data-turn-range]').disabled,true);assert.equal(h.node('[data-weight-unavailable]').hidden,false);
  h.node('[data-turn-lex-inp]').value='太棒了謝謝你';
  h.node('[data-turn-lex-form]').onsubmit({preventDefault(){}});
  assert.equal(h.node('[data-turn-range]').disabled,false);assert.equal(h.node('[data-weight-unavailable]').hidden,true);
  assert.equal(h.rec.emotionFeedback,'differs');assert.equal(h.rec.confirmedEmotion,'冷淡嘲諷');
});

test('v4.16 完成後可修改校正，開啟修改及不對時不覆寫舊值；重新選定才儲存',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'fits',confirmedEmotion:'放棄委屈'});
  Object.assign(h.c,{pendingCorrections:new Map(),renderPromptDock(){},renderChatStepBar(){}});
  h.c.mountChatTurn(h.card,h.rec,scenes[0])(65,false);
  h.node('[data-edit-correction]').onclick();
  assert.match(h.card.innerHTML,/data-voice-correction/);assert.equal(h.c.pendingCorrections.size,1);
  h.buttons[1].onclick();assert.equal(h.writes.length,0);assert.equal(h.rec.confirmedEmotion,'放棄委屈');
  h.tones[0].onclick();assert.equal(h.rec.emotionFeedback,'differs');assert.equal(h.rec.confirmedEmotion,'真心開心');
  assert.match(h.card.innerHTML,/data-chat-analysis/);assert.equal(h.uploads.at(-1).confirmedEmotion,'真心開心');
});

test('v4.16 每輪實際錄音處理從65開始，不讀寫舊拉桿值或沿用上一輪位置',async()=>{
  for (const saved of ['0','23','100']) {
    const h=harness(saved),c=h.c;
    assert.equal(c.VoiceCore.getDualWeight(),Number(saved));
    c.VoiceCore.getDualWeight=()=>{throw Error('不應讀共用權重');};
    c.VoiceCore.saveDualWeight=()=>{throw Error('不應寫共用權重');};
    let uid=0;
    Object.assign(c,{busy:false,$:h.node,SCENES:scenes,curSceneId:'S1',pickedEmo:'冷淡嘲諷',
      records:[],audioUrlMap:new Map(),turnControllers:new Map(),aiCfg:{provider:'local'},
      URL:{createObjectURL:()=> 'blob:test'},uidGen:()=>String(++uid),whoNow:()=> '自己',
      AudioContext:class {async decodeAudioData(){return {};} async close(){}},
      appendChatHtml:()=>({querySelector:s=>s==='[data-ecard]'?h.card:h.node(s),remove(){}}),
      stopPreviewAudio(){},renderChatStepBar(){},measureAudioAcoustics:()=>({}),
      localFallbackAnalyze:()=>({transcript:'太棒了',hasLexical:true,lexicalProbs:{'真心開心':100},vocalProbs:{'冷淡嘲諷':100}})});
    Object.assign(c.VoiceCore,{prepareAudioForAI:()=>({trimmedSamples:[],sr:24000}),
      getVoiceBaseline:()=>null,sampleIdentity:()=>({}),encodeWavBase64FromFloat:()=>'',
      getMicRerecordAdvice:()=>({shouldRerecord:false}),scoreContinuousProsody:()=>({evidence:{}})});
    c.ClassroomCloud.getClassCode=()=>'';
    vm.runInContext(extract('getRecordBlended')+'\n'+extract('handleUserAudio'),c);
    const blob={arrayBuffer:async()=>new ArrayBuffer(0)};
    for(let round=0;round<2;round++) {
      await c.handleUserAudio(blob,'麥克風語音',{inputMode:'microphone',presetLine:'太棒了'});
      assert.equal(c.records.length,round+1,h.node('dockErr').textContent);
      const rec=c.records.at(-1);
      assert.equal(rec.initialVocalWeight,65);assert.equal(rec.vocalWeight,65);
      assert.equal(rec.topEmo,'冷淡嘲諷');
      h.buttons[0].onclick();
      h.node('[data-turn-range]').oninput({target:{value:'0'}});
      h.node('[data-turn-range]').onchange({target:{value:'0'}});
      assert.equal(rec.vocalWeight,0);assert.equal(rec.initialVocalWeight,65);
      assert.equal(h.uploads.at(-1).initialVocalWeight,65);assert.equal(h.uploads.at(-1).vocalWeight,0);
      assert.equal(vm.runInContext('vocalWeightPct',c),65);
      assert.equal(h.storage.get('voice-dual-weight-v1'),saved);
    }
  }
});

test('v4.16 拉動、放開與重繪都保持起始摘要；重設更新回覆、儲存並將焦點還給拉桿',()=>{
  const h=harness();Object.assign(h.rec,{intendedEmo:'冷淡嘲諷',emotionFeedback:'fits',confirmedEmotion:'冷淡嘲諷',
    lexicalProbs:{'真心開心':100},vocalProbs:{'冷淡嘲諷':100},vocalEvidence:null});
  vm.runInContext(extract('getRecordBlended'),h.c);
  const apply=h.c.mountChatTurn(h.card,h.rec,scenes[0]);apply();
  const fixed=['[data-conclusion]','[data-agreement]','[data-literal-reply]','[data-confirmed-reply]'];
  const snapshot=()=>fixed.map(s=>[h.node(s).innerHTML,h.node(s).textContent]);
  const before=snapshot(),reply=h.node('[data-aware-reply]').innerHTML,conclusion=h.node('[data-conflict]').textContent;
  assert.match(before[0][0],/機器聽到的（一開始：字面 35%／語氣 65%）/);
  assert.equal(h.node('[data-agreement]').textContent,'三者一致。');
  assert.equal(h.node('[data-reset-weight]').hidden,true);
  assert.equal(h.node('[data-weight-label]').textContent,'現在：字面 35%／語氣 65%（機器一開始的比例）');
  for(const event of ['oninput','onchange']) {
    h.node('[data-turn-range]')[event]({target:{value:'0'}});
    assert.deepEqual(snapshot(),before);
    assert.notEqual(h.node('[data-aware-reply]').innerHTML,reply);
    assert.notEqual(h.node('[data-conflict]').textContent,conclusion);
    assert.equal(h.node('[data-reset-weight]').hidden,false);
    assert.equal(h.node('[data-weight-label]').textContent,'現在：字面 100%／語氣 0%');
  }
  apply(0,false,true);assert.deepEqual(snapshot(),before);
  h.node('[data-reset-weight]').onclick();
  assert.equal(h.node('[data-turn-range]').value,65);assert(h.node('[data-turn-range]').focused);
  assert.equal(h.node('[data-reset-weight]').hidden,true);
  assert.equal(h.node('[data-aware-reply]').innerHTML,reply);
  assert.equal(h.node('[data-conflict]').textContent,conclusion);
  assert.equal(h.uploads.at(-1).vocalWeight,65);assert.deepEqual(snapshot(),before);
});

test('v4.16 泡泡使用拉桿比例，只有聲音權重打折才另行顯示實際採計比例',()=>{
  const h=harness();Object.assign(h.rec,{emotionFeedback:'fits',confirmedEmotion:'放棄委屈',
    lexicalProbs:{'真心開心':100},vocalProbs:{'冷淡嘲諷':100}});
  vm.runInContext(extract('getRecordBlended'),h.c);
  const apply=h.c.mountChatTurn(h.card,h.rec,scenes[0]);
  for(const reliability of [0,0.55,1]) for(const weight of [0,35,65,100]) {
    h.rec.vocalEvidence={valid:true,calibrated:true,reliability};apply(weight);
    const bubble=h.node('[data-aware-reply]').innerHTML;
    assert.match(bubble,new RegExp(`<small>字面 ${100-weight}%／語氣 ${weight}%｜聽成：`));
    const actual=h.c.getRecordBlended(h.rec,weight).vocalWeight;
    if(actual<weight) assert.match(bubble,new RegExp(`</small><small>這段聲音的線索較弱，語氣實際只算 ${actual}%</small>`));
    else assert.doesNotMatch(bubble,/實際只算/);
  }
  h.rec.hasLexical=false;apply(65);
  assert.equal(h.node('[data-turn-range]').disabled,true);
  assert.match(h.card.innerHTML,/data-initial-weight><strong>機器一開始用的比例：字面 35%／語氣 65%/);
  assert.doesNotMatch(h.node('[data-aware-reply]').innerHTML,/實際只算/);
  assert.match(Flow.analysis(h.rec),/<input[^>]*data-turn-range[^>]*disabled/);
  assert.match(Flow.analysis(h.rec),/data-initial-marker>一開始/);
  assert.match(Flow.analysis(h.rec),/<button type="button"[^>]*data-reset-weight/);
});
