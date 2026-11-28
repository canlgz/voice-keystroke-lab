const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Flow = require('../聲音校準流程.js');
const CommunityModel = require('../共同模型.js');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html = read('語調情緒解析室.html');
const shared = read('共用.js');
const base = {featureVersion:'prosody-v2',meanF0:170,semitones:5,sylPerSec:4};
const ac = JSON.parse(read('tests/voice-fixtures.json'))[0].ac;
const record = () => ({uid:'same-uid',participantId:'anonymous',inputMode:'microphone',selfIntent:'委屈難過',personalBaseline:base,acoustics:ac,runs:[{topEmo:'平靜中性'}]});
const step = (s,a) => Flow.transition(s,a);
function prepared() { return step(step(Flow.initial(true),{type:'target',value:'委屈難過'}),{type:'next'}); }
function coreHarness() {
  const elements=new Map();
  const get=id=>{
    if(!elements.has(id)) elements.set(id,{value:'',style:{},textContent:'',innerHTML:'',focused:false,scrolled:false,
      focus(){this.focused=true;},scrollIntoView(){this.scrolled=true;},querySelector(){return get('targetChoice');}});
    return elements.get(id);
  };
  const context={console,document:{addEventListener(){},getElementById:get},navigator:{onLine:false},CommunityModel};
  context.window=context;vm.createContext(context);
  vm.runInContext(shared.split('// ===== 課堂雲端收集器')[0],context);
  return {context,get};
}
function extract(name) {
  const source = html.match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`));
  assert(source, name); return source[0];
}

test('v4.14 稱呼：此頁靜態字串與共用校準、重錄、校正提示不含舊稱呼；其他三頁保留',()=>{
  assert.doesNotMatch(html,/同學/);
  for (const file of ['index.html','打字語氣測試.html','情緒對話機器人.html']) assert.match(read(file),/同學/);
  const {context:c}=coreHarness();
  assert.doesNotMatch(c.VoiceCore.renderCalibrationScript(undefined,{address:'self'}),/同學/);
  assert.match(c.VoiceCore.renderCalibrationScript(),/同學/);
  const evidence=c.VoiceCore.scoreContinuousProsody({...ac,speechSpanSec:0.1}).evidence;
  assert.doesNotMatch(c.VoiceCore.getMicRerecordAdvice(evidence,{address:'self'}).message,/同學/);
  assert.match(c.VoiceCore.getMicRerecordAdvice(evidence).message,/同學/);
  assert.doesNotMatch(c.renderVoiceAssessment({label:'偏平靜自然'},record(),false,{correction:true,targetEmotion:'放棄委屈',address:'self'}),/同學/);
  assert.match(c.renderVoiceAssessment({label:'偏平靜自然'},record(),false,{correction:true,targetEmotion:'放棄委屈'}),/同學/);
  assert.match(html,/mountHeaderCloudUI\(\{address:"self"\}\)/);
});

test('未校準只開第 1 步，有合格舊基準從第 2 步開始',()=>{
  assert.equal(Flow.initial(false).current,1);assert.equal(Flow.initial(true).current,2);
  let s=Flow.initial(false);
  s=step(s,{type:'target',value:'喜悅興奮'});s=step(s,{type:'next'});
  assert.equal(s.current,1);assert.equal(s.target,'');
  assert.equal(step(s,{type:'calibrated',valid:true}).current,2);
  assert.equal(step(s,{type:'calibrated',valid:false}).current,1);
});

test('第 2 步必選五種之一；未選或無效值不能進錄音',()=>{
  for(const value of ['', '機器猜的心情']) {
    let s=step(Flow.initial(true),{type:'target',value});s=step(s,{type:'next'});
    assert.equal(s.current,2);
    assert.equal(step(s,{type:'record',record:record()}).record,null);
  }
  for(const value of Flow.targets) assert.equal(step(step(Flow.initial(true),{type:'target',value}),{type:'next'}).current,3);
});

test('實際 toggleMic 未選目標不取得麥克風；缺少哪步就提示並聚焦哪步',async()=>{
  const {context:c,get}=coreHarness();let acquired=0;const actions=[];
  Object.assign(c,{busy:false,calBusy:false,micPending:false,mediaRecorder:null,CalibrationFlow:Flow,labWho:()=> 'legacy-key',
    dispatchLab:a=>actions.push(a),stopWave(){},resetMicBtn(){},stopStreamTracks(){},updateMicReadyUI(){}});
  c.VoiceCore.getWarmMicStream=async()=>{acquired++;throw Error('test boundary');};
  vm.runInContext(extract('toggleMic'),c);
  c.VoiceCore.getVoiceBaseline=()=>null;
  await c.toggleMic();assert.equal(acquired,0);assert.equal(actions.at(-1).step,1);
  assert.match(get('calError').textContent,/第 1 步/);assert(get('calRecBtn').focused);
  c.VoiceCore.getVoiceBaseline=()=>base;
  await c.toggleMic();assert.equal(acquired,0);assert.equal(actions.at(-1).step,2);
  assert.match(get('targetError').textContent,/第 2 步/);assert(get('targetChoice').focused);
  get('selfTag').value='喜悅興奮';await c.toggleMic();assert.equal(acquired,1);
});

test('有效錄音進入第 4 步；未校正不展開第 5 步',()=>{
  const s=step(prepared(),{type:'record',record:record()});
  assert.equal(s.current,4);assert.equal(Flow.stepState(s,5),'pending');
  assert.equal(Flow.stepState(s,3),'done');
});

for(const value of ['fits','differs','unsure']) test(`${value} 校正完成才進入第 5 步，始終只有一個進行中步驟`,()=>{
  let s=step(prepared(),{type:'record',record:record()});
  const r={...s.record,emotionFeedback:value,confirmedEmotion:value==='unsure'?'':'放棄委屈'};
  s=step(s,{type:'feedback',record:r});
  assert.equal(s.current,5);assert.equal(Flow.stepState(s,4),'done');
  assert.equal([1,2,3,4,5].filter(n=>Flow.stepState(s,n)==='active').length,1);
  s=step(s,{type:'edit',step:4});assert.equal(s.current,4);assert.equal(Flow.stepState(s,5),'pending');
});

test('「不對」未選五類不算完成；撤回標註重新鎖住波形',()=>{
  let s=step(prepared(),{type:'record',record:record()});
  for(const emotionFeedback of ['fits','differs','']) {
    s=step(s,{type:'feedback',record:{...record(),emotionFeedback,confirmedEmotion:''}});
    assert.equal(s.current,4);
  }
});

test('「再錄一句」實際 handler 回第 2 步、清空目標與錄音、保留原校準',()=>{
  const {context:c,get}=coreHarness();let state=step(prepared(),{type:'record',record:{...record(),emotionFeedback:'fits',confirmedEmotion:'放棄委屈'}});
  Object.assign(c,{labLocked:()=>false,activeUid:'same-uid',stopLabPlayback(){},labWho:()=> 'legacy-key',renderHistList(){},dispatchLab:a=>{state=step(state,a);}});
  c.VoiceCore.getVoiceBaseline=()=>base;
  c.VoiceCore.clearVoiceBaseline=()=>assert.fail('must preserve baseline');
  vm.runInContext(extract('startAnotherRecording'),c);c.startAnotherRecording();
  assert.equal(state.current,2);assert.equal(state.calibrated,true);assert.equal(state.target,'');assert.equal(state.record,null);assert.equal(c.activeUid,null);
  assert.equal(get('recordSeconds').textContent,'已錄 0.0 秒');
});

test('校正「對」使用第 2 步目標，機器結果不同也不會帶入；保存 UID 與補送格式不變',()=>{
  const {context:c}=coreHarness();const fit={value:'放棄委屈',focus(){}},different={value:'',focus(){}},status={};
  const buttons=['fits','differs','unsure'].map(emotionFeedback=>({dataset:{emotionFeedback},setAttribute(){}}));
  const elements={'[data-voice-correction]':{},'[data-fit-emotion]':fit,'[data-confirmed-emotion]':different,'[data-feedback-status]':status};
  const root={querySelector:s=>elements[s]||buttons.find(b=>s===`[data-emotion-feedback="${b.dataset.emotionFeedback}"]`),querySelectorAll:()=>buttons};
  const r=record(),writes=[];
  c.bindVoiceAssessment(root,(value,confirmed)=>{r.emotionFeedback=value;r.confirmedEmotion=confirmed;writes.push({...r});},{address:'self'});
  buttons[0].onclick();assert.equal(r.confirmedEmotion,'放棄委屈');assert.equal(r.emotionFeedback,'fits');assert.equal(r.uid,'same-uid');
  different.value='激動生氣';different.onchange();assert.equal(r.confirmedEmotion,'激動生氣');
  buttons[2].onclick();assert.equal(r.confirmedEmotion,'');assert.doesNotMatch(status.textContent,/同學/);
  assert.match(extract('renderLabAssessment'),/fit.value = voiceTargetEmotion\(rec.selfIntent\)/);
  assert.match(extract('renderLabAssessment'),/ClassroomCloud.uploadRecord\("prosody", rec\)/);
  assert(writes.every(w=>w.uid==='same-uid'));
});

for(const inputMode of ['preset','upload']) test(`${inputMode} 不需要校準／目標／校正，直接顯示分析且不符合採用條件`,()=>{
  const {context:c}=coreHarness();const r={...record(),inputMode,isPreset:inputMode==='preset',selfIntent:'',personalBaseline:null};
  const s=step(Flow.initial(false),{type:'record',record:r});
  assert.equal(s.current,5);assert.equal(s.target,'');assert.equal(Flow.stepState(s,1),'pending');
  assert.equal(c.VoiceCore.communityEligibility(r).eligible,false);
  assert.match(c.VoiceCore.communityEligibility(r).reason,/示範／上傳/);
});

test('回看已校正歷史直接呈現第 4 步摘要與第 5 步；舊未校正紀錄仍需校正',()=>{
  for(const emotionFeedback of ['fits','differs','unsure','']) {
    const r={...record(),emotionFeedback,confirmedEmotion:emotionFeedback && emotionFeedback!=='unsure'?'放棄委屈':''};
    const s=step(Flow.initial(false),{type:'record',record:r,history:true});
    assert.equal(s.current,emotionFeedback?5:4);
    assert.equal(Flow.stepState(s,4),emotionFeedback?'done':'active');
  }
});

test('相對個人基準用半音、成數、起伏差值；缺值、零除與無基準顯示無法比較',()=>{
  assert.deepEqual(Flow.comparison({meanF0:340,sylPerSec:6,semitones:7},base),['高 12.0 個半音','快 5.0 成','大 2.0 個半音']);
  assert.deepEqual(Flow.comparison({meanF0:85,sylPerSec:2,semitones:0},base),['低 12.0 個半音','慢 5.0 成','小 5.0 個半音']);
  assert.deepEqual(Flow.comparison({},base),Array(3).fill('無法比較'));
  assert.deepEqual(Flow.comparison(ac,null),Array(3).fill('無法比較'));
  assert.deepEqual(Flow.comparison(ac,{meanF0:0,sylPerSec:0,semitones:0}),Array(3).fill('無法比較'));
});

test('五張卡、來源欄位、鎖定提示與頁面專用樣式；其他頁不載入新流程',()=>{
  assert.equal((html.match(/class="voice-step"/g)||[]).length,5);
  for(let i=1;i<=5;i++) {
    assert(html.includes(`id="voiceStep${i}"`));assert(html.includes(`id="stepBody${i}" hidden inert`));
    assert(html.includes(`id="stepTitle${i}" tabindex="-1"`));
  }
  assert.match(html,/<select id="selfTag" hidden/);
  assert.match(html,/先完成校正，再看分析/);
  assert.match(extract('renderLabFlow'),/aria-current="step"/);
  assert.match(extract('renderLabFlow'),/\.inert = state !== "active"/);
  assert.match(extract('focusLabStep'),/scrollIntoView/);assert.match(extract('focusLabStep'),/\.focus/);
  assert.match(read('聲音校準流程.css'),/prefers-reduced-motion:reduce/);
  assert.doesNotMatch(read('index.html'),/聲音校準流程\.css/);
  for(const f of ['打字語氣測試.html','情緒對話機器人.html']) assert.doesNotMatch(read(f),/聲音校準流程\.(js|css)/);
});
