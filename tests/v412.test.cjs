const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const pages = ['語調情緒解析室.html','index.html','打字語氣測試.html','情緒對話機器人.html'];
const lines = ['報告是星期五早上八點上台。','簡報總共十二頁，我負責最後兩頁。','社團成發改到下週三晚上七點。'];
function harness(saved={}) {
  const data = new Map(Object.entries(saved)), session = new Map();
  const storage = m => ({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)});
  const scope={document:{addEventListener(){}},console,navigator:{},localStorage:storage(data),sessionStorage:storage(session)};
  scope.window=scope;vm.createContext(scope);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],scope);
  return {scope,v:scope.VoiceCore,data,session};
}
test('四頁共用三句中性台詞，單一 h1、步驟徽章、副標及統一快取版本',()=>{
  const {v}=harness();
  assert.deepEqual(Array.from(v.CAL_SCRIPT_LINES),lines);
  assert.equal(v.CAL_SCRIPT_LINE,lines.join(''));
  assert.equal(v.CAL_DURATION_SEC,10);
  const prompt=v.renderCalibrationScript();
  assert.equal((prompt.match(/<li>/g)||[]).length,3);
  assert(prompt.includes('像平常跟同學講事情一樣念，不用演。這是之後每一筆錄音的比較基準。'));
  for(const [i,file] of pages.entries()) {
    const html=read(file);
    assert.equal((html.match(/<h1(?:\s|>)/g)||[]).length,1,file);
    assert.match(html,new RegExp(`<span class="page-step-badge" aria-hidden="true">${['①','②','③','④'][i]}</span>`));
    assert.match(html,/<span class="page-subtitle">[^<]+？<\/span>/);
    assert(html.includes('共用.js?v=4.48'));
    for(const m of html.matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(m[1],'4.48');
    for(const line of lines) assert(!html.includes(line),'台詞不可在各頁複製一份');
    assert(!html.includes(['心情','錄音站'].join('')));
    assert.doesNotMatch(html,/6\s*秒|六秒/);
  }
  // 校準只在 ① 做：② 沒有自己的校準錄音與台詞，只有帶去 ① 的連結。
  const chat=read('index.html');
  assert.doesNotMatch(chat,/runQuickCalibration|data-calibration-script|calResetBtn/);
  assert.match(chat,/<a class="cal-btn" id="calRecBtn" href="語調情緒解析室\.html"/);
  for(const file of pages.slice(0,1)) {
    const html=read(file);assert.match(html,/data-calibration-script/);
    assert.match(html,/VoiceCore\.renderCalibrationScript\(/);
    assert.match(html,/left = VoiceCore\.CAL_DURATION_SEC/);
  }
  assert.doesNotMatch(read('共用.js'),/6\s*秒|六秒/);
});
test('新校準提高長度與品質門檻，基準欄位不變並可保存十秒參考音檔',()=>{
  const {v,data,session}=harness();
  const ac={...JSON.parse(read('tests/voice-fixtures.json'))[0].ac,totalDur:10,speechSpanSec:8};
  for(const patch of [{totalDur:6},{speechSpanSec:4.99},{rawMeanDb:-70},{clippedFraction:0.2}]) {
    assert.throws(()=>v.saveVoiceBaseline('同學甲',{...ac,...patch},''),/三句.*10 秒/);
    assert(!data.has('voice-cal-profile-v1'));
  }
  const wav='A'.repeat(426668);
  v.saveVoiceBaseline('同學甲',ac,wav);
  const profile=JSON.parse(data.get('voice-cal-profile-v1'))['同學甲'];
  assert.deepEqual(Object.keys(profile).sort(),['who','featureVersion','deviceId','hfTiltDb','meanF0','medianF0','semitones','pauseRatioPct','rawMeanDb','sylPerSec','updatedAt'].sort());
  assert.equal(JSON.parse(session.get('voice-cal-wav-v1'))['同學甲'],wav);
  assert(v.hasPersonalVoiceBaseline(v.getVoiceBaseline('同學甲')));
});
test('既存六秒基準沿用原格式，無需重錄，仍可通過麥克風入口',()=>{
  const old={who:'同學甲',featureVersion:'prosody-v2',deviceId:null,hfTiltDb:-18,meanF0:170,semitones:5,rawMeanDb:-22,sylPerSec:4,updatedAt:'2026-11-27T00:00:00Z'};
  const raw=JSON.stringify({'同學甲':old});
  const {v,data,scope}=harness({'voice-cal-profile-v1':raw});
  const baseline=v.getVoiceBaseline('同學甲#R2');
  assert(v.hasPersonalVoiceBaseline(baseline));
  assert.equal(scope.requireVoiceCalibration('microphone','同學甲',{}),true);
  assert.equal(data.get('voice-cal-profile-v1'),raw);
  assert.equal(baseline.updatedAt,old.updatedAt);
  assert(!('duration' in baseline));
});
test('話中有話實驗：四段提詞依序顯示，情境只留名稱與對方台詞',()=>{
  const html=read('index.html');
  const dock=html.slice(html.indexOf('<div class="voice-dock acting-dock">'),html.indexOf('<!-- ===== 視圖二'));
  assert.deepEqual([...dock.matchAll(/<h2 class="cue-label"[^>]*>([^<]+)<\/h2>/g)].map(m=>m[1]),['② 選情境與語氣','這次要用的語氣','台詞','演法提示']);
  assert.doesNotMatch(dock,/class="step-num"|想演的心情/);
  assert.match(html,/\$\("cueContext"\)\.textContent = sc\.name/);
  assert.match(html,/\$\("cueOpening"\)\.textContent = `「\$\{sc\.opening\}」`/);
});
for(const file of pages.slice(0,1)) test(`${file}：執行實際校準 handler，倒數十次、顯示三句且保存成功`,async()=>{
  const {scope,v}=harness();
  const elements=new Map();
  const get=id=>{
    if(!elements.has(id)) elements.set(id,{value:'同學甲',textContent:'',innerHTML:'',hidden:false,disabled:false,
      classList:{add(){},remove(){}},querySelector(){return null;},closest(){return get('dock');}});
    return elements.get(id);
  };
  scope.document.getElementById=get;
  const counts={start:0,stop:0,closed:0},ticks=[];
  class MediaRecorder {
    start(){counts.start++;}
    stop(){counts.stop++;this.onstop();}
  }
  class AudioContext {
    async decodeAudioData(){return {};}
    async close(){counts.closed++;}
  }
  const ac={...JSON.parse(read('tests/voice-fixtures.json'))[0].ac,totalDur:10,speechSpanSec:8};
  Object.assign(scope,{busy:false,calBusy:false,micPending:false,mediaRecorder:null,Blob,MediaRecorder,AudioContext,
    labLocked:()=>false,labWho:()=> '同學甲',labText:String,dispatchLab(){},focusLabStep(){},labState:{current:2},whoNow:()=> '同學甲',updateMicReadyUI(){},updateActingTip(){},renderPromptDock(){},renderChatStepBar(){},syncPromptCorrection:{},CalibrationFlow:{example:()=>false},pendingCorrections:new Map(),
    measureAudioAcoustics:()=>ac,analyzePhysicalAcoustics:()=>({metrics:ac}),
    setTimeout(cb,ms){assert.equal(ms,1000);ticks.push(get('calTxt').textContent);cb();}});
  v.getWarmMicStream=async()=>({});
  v.prepareAudioForAI=()=>({trimmedSamples:new Float32Array(),sr:24000,rawMetrics:{}});
  v.encodeWavBase64FromFloat=()=> 'reference';
  const html=read(file);
  for(const name of ['renderCalUI','runQuickCalibration']) {
    const source=html.match(new RegExp(`(?:async )?function ${name}\\(\\) \\{[\\s\\S]*?\\n\\}`))[0];
    vm.runInContext(source,scope);
  }
  const running=scope.runQuickCalibration();
  const prompt=file==='index.html'?get('cueQuote'):get('calScriptHint');
  assert.equal((prompt.innerHTML.match(/<li>/g)||[]).length,3);
  if(file==='index.html') {
    assert.equal(get('calScriptFold').open,true);
    assert.equal(scope.promptsCollapsed,false);
  }
  await running;
  assert.deepEqual(ticks.map(s=>Number(s.match(/剩 (\d+) 秒/)[1])),[10,9,8,7,6,5,4,3,2,1]);
  assert.deepEqual(counts,{start:1,stop:1,closed:1});
  assert(v.hasPersonalVoiceBaseline(v.getVoiceBaseline('同學甲')));
  assert.equal(get('calRecBtn').textContent,file==='index.html'?'重測':'重新校準 10 秒');
  assert.equal(get('calRecBtn').disabled,false);
  assert.equal(scope.calBusy,false);
  assert.match(get('calScriptHint').innerHTML,/已沿用/);
  if(file==='index.html') assert.equal(get('calScriptFold').open,false);
});
