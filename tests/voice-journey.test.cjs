const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CommunityModel = require('../共同模型.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const base = {featureVersion:'prosody-v2',meanF0:170,sylPerSec:4};
function harness() {
  const elements = new Map();
  const element = () => ({value:'同學測試',style:{},classList:{remove(){},add(){}},textContent:'',innerHTML:'',focus(){this.focused=true;},scrollIntoView(){this.scrolled=true;},querySelector(){return null;}});
  const get = id => {if (!elements.has(id)) elements.set(id,element());return elements.get(id);};
  const scope = {document:{addEventListener(){},getElementById:get},navigator:{onLine:true},console,CommunityModel};
  scope.window=scope;vm.createContext(scope);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],scope);
  return {scope,get};
}
const pages = [
 ['語調情緒解析室.html','聲音校準室','機器認得你平常的聲音嗎？','① 聲音校準室'],
 ['index.html','話中有話實驗','機器聽得出你的真心話嗎？','② 話中有話實驗'],
 ['打字語氣測試.html','打字節奏站','打字藏得住心情嗎？','③ 打字節奏站'],
 ['情緒對話機器人.html','全班教出來的小聆','大家的資料，教會了它什麼？','④ 小聆']
];
for (const [file,title,subtitle] of pages) test(`${file}：新標題、副標、桌面與手機頁籤順序及 v4.15`,()=>{
  const html=read(file);
  assert(html.includes(`<title>${title}</title>`));assert(html.includes(`<h1>${title}</h1>`));assert(html.includes(subtitle));
  assert.match(html, /id="verPill"[^>]*>v4\.15<\/span>/);
  for (const cls of ['tabs','mobile-links']) {
    const nav=html.match(new RegExp(`<nav class="${cls}"[^>]*>([\\s\\S]*?)</nav>`))[1];
    const links=[...nav.matchAll(/<a href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g)];
    assert.deepEqual(links.map(m=>m[1]),pages.map(p=>p[0]));
    assert.deepEqual(links.map(m=>m[3].replace(/<[^>]*>/g,'').trim()),pages.map(p=>p[3]));
    assert.deepEqual(links.filter(m=>m[2].includes('aria-current')).map(m=>m[1]),[file]);
  }
  assert.doesNotMatch(html.replace(/(?:href|src)="[^"]*"/g,''), /純語調解析室|語調解析室|語音對話測試|音感情緒對話機器人|打字節奏測試|聽得出真心話嗎？|打字藏著心情嗎？/);
  for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) new vm.Script(m[1],{filename:file});
});
for(const file of ['index.html','語調情緒解析室.html']) test(`${file}：實際麥克風 handler 在無合格基準時不取得收音串流，並聚焦校準`,async()=>{
  const {scope,get}=harness();let acquired=0;
  Object.assign(scope,{labWho:()=> '同學測試',dispatchLab(){},CalibrationFlow:require('../聲音校準流程.js'),EMOS:['真心開心'],pendingCorrections:new Map(),syncPromptCorrection(){},renderPromptDock(){},busy:false,calBusy:false,micPending:false,mediaRecorder:null,whoNow:()=> '同學測試',stopWave(){},stopStreamTracks(){},IDLE_STATUS:"等待錄音",pickedEmo:'真心開心',updateMicReadyUI(){},resetMicButtonUI(){},resetMicBtn(){}});
  scope.VoiceCore.getWarmMicStream=async()=>{acquired++;throw Error('收音邊界');};
  const source=read(file).match(/async function toggleMic\(\) \{[\s\S]*?\n\}/)[0];
  vm.runInContext(source,scope);
  for (const invalid of [null,{...base,featureVersion:'old'},{...base,meanF0:50},{...base,sylPerSec:0}]) {
    scope.VoiceCore.getVoiceBaseline=()=>invalid;
    await scope.toggleMic();assert.equal(acquired,0);assert(get('calRecBtn').focused);assert(get('calBar').scrolled);
    assert.match(get(file==='index.html'?'dockErr':'calError').textContent,/先.*第 1 步.*校準/);
  }
  scope.VoiceCore.getVoiceBaseline=()=>base;
  get("selfTag").value="喜悅興奮";
  await scope.toggleMic();assert.equal(acquired,1);
});
test('示範與上傳無基準仍可通行；基準邊界與採用條件一致',()=>{
  const {scope,get}=harness();scope.VoiceCore.getVoiceBaseline=()=>null;
  for(const mode of ['preset','upload']) assert.equal(scope.requireVoiceCalibration(mode,'同學',get('error')),true);
  for(const b of [base,null,{...base,featureVersion:'old'},{...base,meanF0:50},{...base,sylPerSec:0}]){
    assert.equal(scope.VoiceCore.hasPersonalVoiceBaseline(b),scope.VoiceCore.communityEligibility({inputMode:'microphone',personalBaseline:b}).reason!=='還沒做個人校準');
  }
});
function correctionHarness(target='') {
  const h=harness(),fit={value:target,focus(){}},different={value:'',focus(){}},status={},eligibility={},progress={};
  const buttons=['fits','differs','unsure'].map(value=>({dataset:{emotionFeedback:value},setAttribute(k,v){this[k]=v;}}));
  const elements={'[data-voice-correction]':{},'[data-fit-emotion]':fit,'[data-confirmed-emotion]':different,'[data-feedback-status]':status,'[data-community-eligibility]':eligibility,'[data-voice-community-progress]':progress};
  const card={querySelector:s=>elements[s]||buttons.find(b=>s===`[data-emotion-feedback="${b.dataset.emotionFeedback}"]`),querySelectorAll:()=>buttons};
  const record={uid:'same-uid',participantId:'anonymous-test',inputMode:'microphone',personalBaseline:base,acoustics:{featureVersion:'prosody-v2',meanF0:180,sylPerSec:4,semitones:5,tailSt:-1,pauseCount:1,speechSpanSec:4,envCv:0.4,rawMeanDb:-22,voicedFraction:0.7,clippedFraction:0}};
  const writes=[];
  h.scope.bindVoiceAssessment(card,(value,confirmed)=>{record.emotionFeedback=value;record.confirmedEmotion=confirmed;writes.push({...record});});
  return {...h,fit,different,status,buttons,record,writes,card,eligibility,progress};
}
test('一鍵「對」寫 fits 與錄音前心情；「不對」寫 differs 與自選五類；「說不準」清空標註',()=>{
  const h=correctionHarness('放棄委屈');h.buttons[0].onclick();
  assert.equal(h.record.emotionFeedback,'fits');assert.equal(h.record.confirmedEmotion,'放棄委屈');
  h.different.value='真心開心';h.different.onchange();
  assert.equal(h.record.emotionFeedback,'differs');assert.equal(h.record.confirmedEmotion,'真心開心');
  h.buttons[2].onclick();assert.equal(h.record.emotionFeedback,'unsure');assert.equal(h.record.confirmedEmotion,'');
  assert(h.writes.every(r=>r.uid==='same-uid'));assert.equal(h.different.value,'');
});
test('聲音校準室未預選不帶入機器判讀，選五類前不保存「對／不對」',()=>{
  const h=correctionHarness();
  const html=h.scope.renderVoiceAssessment({label:'冷淡嘲諷',topEmo:'冷淡嘲諷'},h.record,false,{correction:true,targetEmotion:h.scope.voiceTargetEmotion('')});
  assert.doesNotMatch(html, /<option[^>]*selected/);assert.match(html,/對，我就是＿＿/);
  h.buttons[0].onclick();h.buttons[1].onclick();assert.equal(h.writes.length,0);
  h.fit.value='平靜自然';h.fit.onchange();assert.equal(h.record.emotionFeedback,'fits');assert.equal(h.record.confirmedEmotion,'平靜自然');
  h.buttons[2].onclick();assert.equal(h.record.confirmedEmotion,'');
  assert.match(read('語調情緒解析室.html'), /targetEmotion: voiceTargetEmotion\(rec.selfIntent\)/);
  assert.match(read('話中有話流程.js'), /emotions.includes\(rec.intendedEmo\)/);
  assert.doesNotMatch(read('語調情緒解析室.html'), /\$\("selfTag"\)\.value = tag/);
  h.fit.value='';h.fit.onchange();assert.equal(h.record.emotionFeedback,'');assert.equal(h.record.confirmedEmotion,'');
});
test('本人校正即時呈現採用條件與公開全班進度，離線清除數字',async()=>{
  const h=correctionHarness('平靜自然');h.buttons[0].onclick();
  const status={users:3,usableSamples:12,counts:Object.fromEntries(CommunityModel.labels.map(e=>[e,2])),passed:false};
  h.scope.ClassroomCloud={fetchCommunityModel:async()=>({ok:true,status,model:null})};
  await h.scope.updateVoiceContribution(h.card,h.record);assert.match(h.eligibility.textContent,/✓ 符合採用條件/);assert.match(h.progress.textContent,/3／10 位・12／50 筆/);
  h.buttons[2].onclick();h.scope.ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
  await h.scope.updateVoiceContribution(h.card,h.record);assert.match(h.eligibility.textContent,/✗/);assert.match(h.progress.textContent,/看不到全班進度/);assert.doesNotMatch(h.progress.textContent,/\d/);
  h.scope.ClassroomCloud.fetchCommunityModel=async()=>{throw Error('offline');};
  await h.scope.updateVoiceContribution(h.card,h.record);assert.doesNotMatch(h.progress.textContent,/\d/);
});
test('三步導引以目前基準切換校準／錄音／校正；進階預設收合且保留舊入口',()=>{
  const {scope}=harness(),bar={querySelector(){return null;}};
  for(const [stage,calibrated,current] of [[3,false,1],[2,true,2],[3,true,3]]){
    scope.renderVoiceJourney(bar,stage,calibrated);assert.match(bar.innerHTML,new RegExp(`aria-current="step"><span class="vf-n">${current}</span>`));
  }
  for(const file of ['index.html','語調情緒解析室.html']){
    const html=read(file);assert.match(html,/<details class="[^"]*(?:voice-advanced|side-fold)"[^>]*>\s*<summary>示範與進階（不計入全班資料）/);
    assert.doesNotMatch(html,/<details[^>]*voice-advanced[^>]*\bopen\b/);
    assert.match(html,/id="(?:uploadInput|fileInput)"/);assert.match(html,/id="engineBtn"/);
  }
});
