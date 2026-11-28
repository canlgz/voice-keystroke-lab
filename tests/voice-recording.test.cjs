// Execute the real page handlers offline with DOM/audio boundaries stubbed.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const core = {document:{addEventListener(){}},navigator:{},console};
core.window = core;
vm.createContext(core);
vm.runInContext(fs.readFileSync(path.join(root,'共用.js'),'utf8').split('// ===== 課堂雲端收集器')[0],core);
const ac = JSON.parse(fs.readFileSync(path.join(__dirname,'voice-fixtures.json'),'utf8'))[0].ac;
const pages = [
 {file:'index.html',handler:'handleUserAudio',end:'// ===== 6.',error:'dockErr'},
 {file:'情緒對話機器人.html',handler:'handleBotAudio',end:'// ===== 4B.',error:'dockErr'},
 {file:'語調情緒解析室.html',handler:'processAudioBlob',end:'async function runAdditionalModelOnRecord',error:'errMsg'}
];

async function runHandler(page, metrics, opts, priorRecord = false) {
 const effects = {writes:0,uploads:0,analysis:0,closed:0,revoked:0,removed:0};
 const elements = new Map();
 const element = () => ({style:{},value:'測試文字',textContent:'',innerHTML:'',hidden:false,
  remove(){effects.removed++;},querySelector(){return element();}});
 const $ = id => {if(!elements.has(id)) elements.set(id,element());return elements.get(id);};
 const stopAtAnalysis = () => {effects.analysis++;throw new Error('已到後續分析測試邊界');};
 const records = priorRecord ? [{uid:'existing'}] : [];
 const before = JSON.stringify(records);
 class AudioContext {
  async decodeAudioData(){return {};}
  async close(){effects.closed++;}
 }
 const ctx = {
  console, $, busy:false, calBusy:false, micPending:false, mediaRecorder:null, labWho:()=>"測試",labText:String, resetMicBtn(){}, dispatchLab(){},labState:{record:null}, records, activeUid:priorRecord?'existing':null, botTurns:[],chatHistory:[],
  SCENES:[{id:'scene'}],curSceneId:'scene',pickedEmo:'真心開心',modelState:{},
  aiCfg:{provider:'local'},
  window:{AudioContext},
  URL:{createObjectURL:()=> 'blob:offline-test',revokeObjectURL(){effects.revoked++;}},
  VoiceCore:{...core.VoiceCore,
   prepareAudioForAI:()=>({trimmedSamples:new Float32Array(),sr:24000,rawMetrics:{}}),
   extractProsodyFeatures:()=>({metrics,contour:{}}),getVoiceBaseline:()=>null,
   sampleIdentity(){effects.writes++;return {};},
   hasLocalStt:()=>false,probeLocalStt:async()=>false},
  measureAudioAcoustics:()=>metrics,analyzePhysicalAcoustics:()=>({metrics,contour:{}}),
  updateTurnLayout(){},appendChatHtml:()=>element(),stopPreviewAudio(){},renderChatStepBar(){},renderReport(){},
  whoNow:()=> '同學',timeNow:()=> '12:00',esc:String,
  localFallbackAnalyze:stopAtAnalysis,getDefaultEngineSpec:stopAtAnalysis,
  ClassCalibrationEngine:{analyzeWithClassModel:stopAtAnalysis},
  ClassroomCloud:{getClassCode:()=>'',uploadRecord(){effects.uploads++;}},
  saveRecords(){effects.writes++;},saveBotSample(){effects.writes++;},
  localStorage:{setItem(){effects.writes++;}},
  blob:{arrayBuffer:async()=>new ArrayBuffer(0)},opts
 };
 vm.createContext(ctx);
 const html = fs.readFileSync(path.join(root,page.file),'utf8');
 const start = html.indexOf(`async function ${page.handler}(`);
 assert(start>=0);
 const source = html.slice(start,html.indexOf(page.end,start));
 vm.runInContext(source,ctx);
 const args = page.handler==='handleBotAudio' ? 'blob,opts' : 'blob,"離線測試",opts';
 await vm.runInContext(`${page.handler}(${args})`,ctx);
 return {effects,ctx,elements,error:$(page.error),before};
}

for(const page of pages){
 test(`${page.file}: invalid microphone audio requests rerecording before analysis, saving or upload`,async()=>{
  for(const change of [
   {totalDur:0.3,speechSpanSec:0.12}, {rawMeanDb:-70}, {clippedFraction:0.2}, {meanF0:0,voicedFraction:0}
  ]){
   for(const prior of [false,true]){
    const result = await runHandler(page,{...ac,...change},{inputMode:'microphone'},prior);
    assert.match(result.error.textContent,page.file!=='情緒對話機器人.html'?/你.*請.*重新錄製/:/同學.*請.*重新錄製/);
    assert.equal(result.error.style.display,'block');
    assert.equal(result.ctx.busy,false);
    assert.equal(result.effects.closed,1);
    assert.equal(result.effects.analysis,0);
    assert.equal(result.effects.writes,0);
    assert.equal(result.effects.uploads,0);
    assert.equal(JSON.stringify(result.ctx.records),result.before);
    assert.equal(result.ctx.botTurns.length,0);
    assert.equal(result.ctx.chatHistory.length,0);
    if(page.handler==='processAudioBlob' && !prior){
     assert.equal(result.elements.get('reportStageWrap').hidden,true);
     assert.equal(result.elements.get('emptyState').hidden,false);
    } else if(page.handler!=='processAudioBlob'){
     assert.equal(result.effects.removed,2);
     assert.equal(result.effects.revoked,1);
    }
   }
  }
 });
 test(`${page.file}: valid microphones and invalid uploads/presets still reach subsequent analysis`,async()=>{
  for(const [metrics,opts] of [
   [ac,{inputMode:'microphone',presetLine:'測試文字'}],
   [{...ac,speechSpanSec:0.12},{inputMode:'upload',presetLine:'測試文字'}],
   [{...ac,speechSpanSec:0.12},{isPreset:true,presetLine:'測試文字'}]
  ]){
   const result = await runHandler(page,metrics,opts);
   assert.equal(result.effects.analysis,1);
   assert(!result.error.textContent.includes('重新錄製'));
   assert.equal(result.ctx.busy,false);
   assert.equal(result.effects.closed,1);
  }
 });
}
