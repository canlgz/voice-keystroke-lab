const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function harness() {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {hidden:false, dataset:{}, textContent:'', innerHTML:'',
        classList:{toggle(c,on){on ? classes.add(c) : classes.delete(c);},remove(c){classes.delete(c);},contains:c=>classes.has(c)},
        setAttribute(k,v){this[k]=v;}, closest(){return get('dock');},
        querySelectorAll(){return sections;}});
    }
    return elements.get(id);
  };
  const sections = ['cueSituation','cueEmotion','scriptCueBox','cuePerformance'].map(get);
  const buttons = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'].map(emo=>({dataset:{emo},setAttribute(k,v){this[k]=v;}}));
  const scope = {console, CalibrationFlow:require('../聲音校準流程.js'), ChatFlow:require('../話中有話流程.js'), pickedEmo:'', busy:false, micPending:false, mediaRecorder:null, EMOS:['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'], focusChatStage(){}, pendingCorrections:new Map(), promptsCollapsed:false, calBusy:false,
    $:get, document:{querySelectorAll:()=>buttons}, whoNow:()=> '同學甲',
    VoiceCore:{getVoiceBaseline:()=>null,hasPersonalVoiceBaseline:b=>Boolean(b?.valid),renderCalibrationScript:()=>'<ol><li>共用台詞</li></ol>'},
    renderVoiceJourney(bar,stage,ready){bar.stage=ready ? stage : 1;}, updateActingTip(){}};
  vm.createContext(scope);
  for (const name of ['renderPromptDock','syncPromptCorrection','renderChatStepBar','renderCalUI','setPickedEmo']) {
    vm.runInContext(html.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))[0],scope);
  }
  return {scope,get,sections,buttons};
}

for (const feedback of ['fits','differs','unsure']) test(`現場錄音待校正自動收合；${feedback} 完成後顯示「錄下一句」`,()=>{
  const {scope:s,get,sections}=harness();
  s.VoiceCore.getVoiceBaseline=()=>({valid:true});
  const rec={uid:'live',inputMode:'microphone'};
  s.syncPromptCorrection(rec);
  assert.equal(get('promptToggleBtn')['aria-expanded'],'false');
  assert(sections.every(e=>e.hidden));
  assert(get('dock').classList.contains('awaiting-correction'));
  assert.match(get('promptSummary').textContent,/先在上方完成校正/);
  assert.equal(get('chatStepBar').dataset.step,'4');
  // 更新其他提示或校準 UI 時仍停在校正步驟。
  s.renderChatStepBar(2);s.renderCalUI();assert.equal(get('chatStepBar').dataset.step,'4');
  Object.assign(rec,{emotionFeedback:feedback,confirmedEmotion:feedback==='unsure'?'':'真心開心'});
  s.syncPromptCorrection(rec);
  // 校正完仍保持收合，讓同學先看結果；按鈕改為「錄下一句」，不再卡在校正提示。
  assert.equal(get('promptToggleBtn')['aria-expanded'],'false');
  assert.equal(get('promptToggleBtn').textContent,'錄下一句');
  assert(!get('dock').classList.contains('awaiting-correction'));
  assert.match(get('promptSummary').textContent,/校正完成/);
  assert.equal(s.pendingCorrections.size,0);
  assert.equal(get('chatStepBar').dataset.step,'5');
});

test('手動收合／展開及自動收合均保留已選心情；待校正仍能手動展開',()=>{
  const {scope:s,get,sections,buttons}=harness();
  s.setPickedEmo('放棄委屈');
  // 執行頁面上真正的切換鈕 handler。
  vm.runInContext(html.match(/\$\("promptToggleBtn"\)\.onclick = \(\) => \{[\s\S]*?\n\};/)[0],s);
  get('promptToggleBtn').onclick();assert(sections.every(e=>e.hidden));
  assert.equal(s.pickedEmo,'放棄委屈');
  get('promptToggleBtn').onclick();assert(sections.every(e=>!e.hidden));
  s.syncPromptCorrection({uid:'live',inputMode:'microphone'});
  get('promptToggleBtn').onclick();assert(sections.every(e=>!e.hidden));
  assert.equal(get('promptToggleBtn')['aria-expanded'],'true');
  assert.equal(s.pickedEmo,'放棄委屈');
  assert.deepEqual(buttons.filter(b=>b['aria-pressed']==='true').map(b=>b.dataset.emo),['放棄委屈']);
});

test('示範／上傳不需校正，直接收成提詞列；多筆現場錄音須全部校正後才可錄下一句',()=>{
  const {scope:s,get}=harness();
  for(const inputMode of ['preset','upload']) s.syncPromptCorrection({uid:inputMode,inputMode});
  assert.equal(s.pendingCorrections.size,0);
  const a={uid:'a',inputMode:'microphone'},b={uid:'b',inputMode:'microphone'};
  s.syncPromptCorrection(a);s.syncPromptCorrection(b);
  a.emotionFeedback='unsure';s.syncPromptCorrection(a);
  assert.equal(get('promptToggleBtn')['aria-expanded'],'false');
  b.emotionFeedback='fits';b.confirmedEmotion='真心開心';s.syncPromptCorrection(b);
  assert.equal(get('promptToggleBtn').textContent,'錄下一句');
  assert(!get('dock').classList.contains('awaiting-correction'));
  b.emotionFeedback='';s.syncPromptCorrection(b);
  assert.equal(get('promptToggleBtn')['aria-expanded'],'false');
});

test('已校準預設收合台詞；未校準、重設或校準中自動展開',()=>{
  const {scope:s,get}=harness();
  s.VoiceCore.getVoiceBaseline=()=>({valid:true,meanF0:170,rawMeanDb:-22});
  s.renderCalUI();assert.equal(get('calScriptFold').open,false);
  assert.match(get('calTxt').textContent,/✓ 已校準.*170Hz/);
  assert.equal(get('calRecBtn').textContent,'重測');assert.equal(get('calResetBtn').hidden,false);
  s.calBusy=true;s.renderCalUI();
  assert.equal(get('calScriptFold').open,true);
  s.calBusy=false;s.VoiceCore.getVoiceBaseline=()=>null;s.renderCalUI();
  assert.equal(get('calScriptFold').open,true);assert.equal(get('calResetBtn').hidden,true);
  assert.equal(get('calRecBtn').textContent,'開始 10 秒校準');
});

test('實際三選一與 index callback 串接：未選心情不能完成不對，保存後才可錄下一句',()=>{
  const {scope:s,get}=harness();
  const fit={value:'放棄委屈',focus(){}},different={value:'',focus(){}},status={};
  const buttons=['fits','differs','unsure'].map(emotionFeedback=>({dataset:{emotionFeedback},setAttribute(k,v){this[k]=v;}}));
  const assessment={querySelectorAll:()=>buttons,querySelector(selector){
    return ({'[data-voice-correction]':{},'[data-fit-emotion]':fit,'[data-confirmed-emotion]':different,'[data-feedback-status]':status})[selector]
      || buttons.find(b=>selector===`[data-emotion-feedback="${b.dataset.emotionFeedback}"]`);
  }};
  const writes=[];
  Object.assign(s,{assessment,rec:{uid:'same-live-uid',inputMode:'microphone',intendedEmo:'放棄委屈'}, ecard:{}, applyTurnWeight(){},
    saveRecords(){writes.push({...s.rec});},ClassroomCloud:{uploadRecord(){}},updateVoiceContribution(){}});
  const shared=fs.readFileSync(path.join(__dirname,'..','共用.js'),'utf8');
  vm.runInContext(shared.match(/function voiceAddress\([^)]*\) \{[\s\S]*?\n\}/)[0],s);
  vm.runInContext(shared.match(/const VOICE_EMOTIONS = .*;/)[0],s);
  vm.runInContext(shared.match(/function bindVoiceAssessment\([^)]*\) \{[\s\S]*?\n\}/)[0],s);
  vm.runInContext(html.match(/bindVoiceAssessment\(assessment, \(value, confirmed\) => \{[\s\S]*?\n      \}, \{address:"self"\}\);/)[0],s);
  s.syncPromptCorrection(s.rec);
  buttons[1].onclick();
  assert.equal(writes.length,0);assert.equal(get('promptToggleBtn')['aria-expanded'],'false');
  for(const feedback of ['fits','differs','unsure']) {
    s.rec.emotionFeedback='';s.syncPromptCorrection(s.rec);
    different.value='真心開心';
    buttons.find(b=>b.dataset.emotionFeedback===feedback).onclick();
    assert.equal(get('promptToggleBtn').textContent,'錄下一句');
    assert.equal(writes.at(-1).uid,'same-live-uid');
    assert.equal(writes.at(-1).emotionFeedback,feedback);
    assert.equal(writes.at(-1).confirmedEmotion,feedback==='fits'?'放棄委屈':feedback==='differs'?'真心開心':'');
  }
});
