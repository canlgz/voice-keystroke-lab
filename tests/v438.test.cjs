const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Cache = require('../聲波暫存.js');
const CalibrationFlow = require('../聲音校準流程.js');
const html = fs.readFileSync(path.join(__dirname, '..', '語調情緒解析室.html'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function extract(name) {
  const m = html.match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`));
  assert(m, name); return m[0];
}
const contour = () => ({dur:5,hopSec:0.02,maxRms:0.7,rmsArr:[0,0.4,0.7,0],f0Arr:[null,170,250,null],wavePeaks:[0.1,0.7,0.3],pauseSpans:[{start:2,end:2.4,dur:0.4}]});
const record = (uid = 'r1', extra = {}) => ({uid,timestamp:'2026-11-29T00:00:00Z',inputMode:'microphone',emotionFeedback:'unsure',sourceName:'麥克風實錄',...extra});

// Async IndexedDB boundary, including transaction completion and async aborts.
function fakeIDB(options = {}) {
  const data = new Map(), writes = [];
  let created = false;
  const db = {
    close(){}, createObjectStore(name, schema){assert.equal(name,'contours');assert.equal(schema.keyPath,'uid');},
    transaction(name, mode) {
      assert.equal(name,'contours');
      const tx = {}, snapshot = new Map(data);
      let pending = 0, finished = false;
      function request(work) {
        const r = {}; pending++;
        queueMicrotask(() => {
          if (finished) return;
          if (options.failWrite && mode === 'readwrite') {
            finished = true; tx.error = new Error('QuotaExceededError'); tx.onabort?.(); return;
          }
          r.result = work(); r.onsuccess?.(); pending--;
          queueMicrotask(() => {
            if (pending || finished) return;
            finished = true;
            if (mode === 'readwrite') { data.clear(); for (const [k,v] of snapshot) data.set(k,v); }
            tx.oncomplete?.();
          });
        });
        return r;
      }
      tx.objectStore = () => ({
        put:row=>request(()=>{writes.push(structuredClone(row));snapshot.set(row.uid,structuredClone(row));}),
        get:uid=>request(()=>structuredClone(snapshot.get(uid))),
        getAll:()=>request(()=>structuredClone([...snapshot.values()])),
        delete:uid=>request(()=>snapshot.delete(uid)), clear:()=>request(()=>snapshot.clear())
      });
      return tx;
    }
  };
  return {data,writes,open(name,version) {
    assert.equal(name,'voice-contour-v1'); assert.equal(version,1);
    if (options.throwOpen) throw new Error('SecurityError');
    const r = {result:db};
    queueMicrotask(()=>{
      if (options.failOpen) { r.error = new Error('unavailable'); r.onerror(); return; }
      if (!created) { created = true; r.onupgradeneeded(); }
      r.onsuccess();
    });
    return r;
  }};
}

// 錄音的本機儲存（v4.51）：測試用記憶體版，介面和 createAudioStore 一樣。
function memoryAudioStore(){const m=new Map();return {m,put:async(uid,blob)=>{m.set(uid,blob);return true;},get:async uid=>m.get(uid)||null,delete:async uid=>{m.delete(uid);},clear:async()=>{m.clear();}};}
function harness(rec = record(), store = Cache.createStore(fakeIDB())) {
  const nodes = new Map(), effects = {draws:0,decoded:0,prepared:0,analysis:0,uploads:0,saves:0};
  const context2d = {
    texts:[],paths:[],setTransform(){},fillRect(){effects.draws++;},beginPath(){},stroke(){},arc(){},fill(){},
    moveTo(x,y){this.paths.push(['move',x,y]);},lineTo(x,y){this.paths.push(['line',x,y]);},
    fillText(text){this.texts.push(text);},measureText:text=>({width:text.length*12})
  };
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id,{style:{},value:'',hidden:false,innerHTML:'',textContent:'',
      clientWidth:640,clientHeight:190,getContext:()=>context2d,querySelector:()=>null});
    return nodes.get(id);
  };
  class AudioContext { async decodeAudioData(){effects.decoded++;return {};} async close(){} }
  const c = {$,console,Blob,Uint8Array,atob,Date,Map,Set,VoiceContourCache:Cache,CalibrationFlow,
    window:{AudioContext,PRESET_AUDIO_B64:{'音檔/學生S1-嘲諷.m4a':btoa('preset-audio')}},
    document:{querySelectorAll:()=>[{dataset:{label:'範例：反諷嘲弄',file:'音檔/學生S1-嘲諷.m4a'}}]},
    contourMap:new Map(),blobMap:new Map(),contourStore:store,contourLoads:new Map(),contourEpoch:0,
    audioStore:memoryAudioStore(),ClassroomCloud:{isCloudEnabled:()=>false,hasAdminPin:()=>false},
    activeUid:rec.uid,records:[rec],labState:{record:rec,current:5},
    VoiceCore:{prepareAudioForAI(){effects.prepared++;return {trimmedSamples:[],sr:24000,rawMetrics:{},wavB64:'cloud-audio'};}},
    analyzePhysicalAcoustics:()=>({metrics:{},contour:contour()}),
    saveRecords(){effects.saves++;}, startAnotherRecording(){},
  };
  vm.createContext(c);
  for (const fn of ['resolvePresetPath','bundledPresetBlob','restoreRecordVisuals','unavailablePlaybackText','showUnavailablePlayback','deleteLabRecord','drawSpectrogramPanel']) vm.runInContext(extract(fn),c);
  return {c,$,effects,context2d};
}

test('v4.38 contour 以 uid 保存、重建 store 後讀回；僅存畫圖白名單，不存 blob／wav',async()=>{
  const idb = fakeIDB(), store = Cache.createStore(idb);
  const input = {...contour(),blob:new Blob(['secret']),wav16kB64:'secret',record:{blob:'secret'}};
  await store.put('uid-A',input,11); await store.put('uid-B',{...contour(),dur:7},12);
  const reopened = Cache.createStore(idb);
  assert.deepEqual(await reopened.get('uid-A'),contour());
  assert.equal((await reopened.get('uid-B')).dur,7); assert.equal(await reopened.get('missing'),null);
  assert.deepEqual(Object.keys(idb.data.get('uid-A')).sort(),['contour','savedAt','uid']);
  assert.doesNotMatch(JSON.stringify(idb.writes),/secret|"blob"|"wav16kB64"|"record"/);
});

test('v4.38 超過 200 筆刪最舊，補畫舊示範也依原紀錄日期排序',async()=>{
  const idb = fakeIDB(), store = Cache.createStore(idb);
  for (let i=1;i<=202;i++) await store.put('r'+i,contour(),i);
  assert.equal(idb.data.size,200); assert.equal(await store.get('r1'),null);assert.equal(await store.get('r2'),null);
  assert(await store.get('r3')); assert(await store.get('r202'));
  await store.put('old-preset',contour(),0);
  assert.equal(idb.data.size,200);assert.equal(await store.get('old-preset'),null);
  await store.put('r100',contour(),100);assert.equal(idb.data.size,200);
});

for (const options of [{failWrite:true},{failOpen:true},{throwOpen:true}]) test(`v4.38 儲存失敗安靜略過 ${JSON.stringify(options)}`,async()=>{
  const store=Cache.createStore(fakeIDB(options));
  assert.equal(await store.put('r1',contour()),null);
  await store.delete('r1');await store.clear();
});

test('v4.38 缺少 IndexedDB 或讀取 API 本身拋出 SecurityError，頁面仍能初始化',async()=>{
  for (const blocked of [false,true]) {
    const c={};c.window=c;
    if(blocked) Object.defineProperty(c,'indexedDB',{get(){throw new Error('SecurityError');}});
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','聲波暫存.js'),'utf8'),c);
    const store=c.VoiceContourCache.createStore();
    assert.equal(await store.put('r1',contour()),null);assert.equal(await store.get('r1'),null);
    await store.clear();
  }
});

for (const failWrite of [false,true]) test(`v4.38 真實 processAudioBlob 產生 contour 後寫入，儲存失敗不影響分析／存檔／上傳（${failWrite}）`,async()=>{
  const idb=fakeIDB({failWrite}), store=Cache.createStore(idb), {c,effects,$}=harness();
  c.contourStore=store;c.records=[];
  Object.assign(c,{busy:false,calBusy:false,micPending:false,mediaRecorder:null,labWho:()=> 'anonymous',labText:String,
    getDefaultEngineSpec:()=>({type:'local'}),uidGen:()=> 'new-uid',resetMicBtn(){},dispatchLab(){},
    executeEngine:async()=>{effects.analysis++;return {topEmo:'平靜中性'};},
    ClassroomCloud:{getClassCode:()=>'',isCloudEnabled:()=>false,hasAdminPin:()=>false,uploadRecord(type,rec){effects.uploads++;assert.equal(rec.inputMode,'microphone');}},
    renderReport(){},saveRecords(){effects.saves++;},
  });
  Object.assign(c.VoiceCore,{scoreContinuousProsody:()=>({evidence:{}}),getMicRerecordAdvice:()=>({shouldRerecord:false}),getVoiceBaseline:()=>null,
    sampleIdentity:()=>({participantId:'anonymous'}),encodeWavBase64FromFloat:()=> 'secret-wav'});
  vm.runInContext(extract('processAudioBlob'),c);
  await c.processAudioBlob(new Blob(['secret-recording']),'麥克風實錄',{inputMode:'microphone',presetText:'測試句'});
  const saved=await store.get('new-uid');
  assert.equal(effects.analysis,1);assert.equal(effects.saves,1);assert.equal(effects.uploads,1);
  assert.equal(c.records.length,1);assert.equal(c.busy,false);assert.equal($('errMsg').style.display,'none');
  assert.deepEqual(plain(c.contourMap.get('new-uid')),contour());
  assert.deepEqual(saved,failWrite?null:contour());assert.doesNotMatch(JSON.stringify(idb.writes),/secret|"blob"|"wav16kB64"/);
  // v4.51：錄音另外留在這台裝置（和畫圖用的資料分開存）。
  assert(c.audioStore.m.get('new-uid') instanceof Blob);
});

test('v4.38 清空與單筆刪除一併刪 IndexedDB／記憶體，排隊中的寫入不會復活',async()=>{
  const idb=fakeIDB(),store=Cache.createStore(idb),{c,$}=harness(record(),store);
  c.records.push(record('r2')); c.contourMap.set('r1',contour());c.blobMap.set('r1',new Blob());
  const writing=store.put('r1',contour());c.deleteLabRecord('r1');await writing;
  assert.equal(await store.get('r1'),null);assert.equal(c.records.length,1);
  assert(!c.contourMap.has('r1'));assert(!c.blobMap.has('r1'));
  await store.put('r2',contour());c.contourMap.set('r2',contour());c.blobMap.set('r2',new Blob());
  c.labLocked=()=>false;c.confirm=()=>true;
  vm.runInContext(html.match(/\$\("clearHistBtn"\)\.onclick = \(\) => \{[\s\S]*?\n\};/)[0],c);
  $('clearHistBtn').onclick();assert.equal(await store.get('r2'),null);
  assert.equal(c.records.length,0);assert.equal(c.activeUid,null);assert.equal(c.contourMap.size,0);assert.equal(c.blobMap.size,0);
});

test('v4.38 非同步依 uid 還原，activeUid 改變就不重畫，切回同筆可共用讀取',async()=>{
  let resolve,gets=0;const store={get:()=>{gets++;return new Promise(r=>{resolve=r;});}};
  const rec=record(),{c}=harness(rec,store);let drawn=0;
  const a=c.restoreRecordVisuals(rec,()=>drawn++),b=c.restoreRecordVisuals(rec,()=>drawn++);
  c.activeUid='r2';resolve(contour());await Promise.all([a,b]);assert.equal(gets,1);assert.equal(drawn,0);
  assert.deepEqual(plain(c.contourMap.get(rec.uid)),contour());
  c.activeUid=rec.uid;await c.restoreRecordVisuals(rec,()=>drawn++);assert.equal(drawn,1);assert.equal(gets,1);
});

test('v4.38 還原途中清空或刪除，不會補回已刪除資料或重畫',async()=>{
  for (const clear of [false,true]) {
    let resolve;const rec=record(),{c}=harness(rec,{get:()=>new Promise(r=>{resolve=r;}),delete:async()=>{}});
    const pending=c.restoreRecordVisuals(rec,()=>assert.fail('deleted row redrawn'));
    if (clear) {c.contourEpoch++;c.records=[];} else c.deleteLabRecord(rec.uid);
    resolve(contour());await pending;assert(!c.contourMap.has(rec.uid));
  }
});

test('v4.38 未校正、撤回校正、切到別筆：即使讀回 contour 也不畫波形',async()=>{
  const rec=record('r1',{emotionFeedback:''}),store={get:async()=>contour()}, {c,effects}=harness(rec,store);
  c.labState.current=4;
  await c.restoreRecordVisuals(rec,()=>c.drawSpectrogramPanel(rec));assert.equal(effects.draws,0);
  rec.emotionFeedback='unsure';c.labState.current=5;c.drawSpectrogramPanel(rec);assert(effects.draws>0);
  const drawn=effects.draws;c.labState.current=4;c.drawSpectrogramPanel(rec);assert.equal(effects.draws,drawn);
  c.labState.current=5;c.activeUid='r2';c.drawSpectrogramPanel(rec);assert.equal(effects.draws,drawn);
});

test('v4.38 讀不到 contour 畫出完整白話說明，窄圖會換行',async()=>{
  const rec=record(),{c,$,context2d}=harness(rec,{get:async()=>null});$('specCanvas').clientWidth=300;
  await c.restoreRecordVisuals(rec,()=>c.drawSpectrogramPanel(rec));
  assert.equal(context2d.texts.join(''),'這一筆沒有聲波圖（這台裝置沒有存它的波形，也還沒拿到它的錄音）；數字分析仍然看得到。拿到錄音後會自動補畫。');
  assert(context2d.texts.length>1);assert.equal(c.contourMap.size,0);
});

for (const extra of [{presetPath:'音檔/學生S1-嘲諷.m4a'},{sourceName:'範例：反諷嘲弄'},{sourceName:'學生S1-嘲諷.m4a'}]) test(`v4.38 新舊示範自動補圖／恢復播放，不新增紀錄、不改數值 ${JSON.stringify(extra)}`,async()=>{
  const rec=record('preset',{isPreset:true,inputMode:'preset',acoustics:{meanF0:99},runs:[{topEmo:'原答案'}],...extra});
  const before=JSON.stringify(rec),idb=fakeIDB(),store=Cache.createStore(idb),{c,effects}=harness(rec,store);let drawn=0;
  await c.restoreRecordVisuals(rec,()=>drawn++);
  assert.equal(drawn,1);assert.equal(effects.decoded,1);assert.equal(effects.prepared,1);assert.equal(effects.saves,0);
  assert.equal(JSON.stringify(rec),before);assert.equal(c.records.length,1);assert(c.blobMap.get(rec.uid) instanceof Blob);
  assert.deepEqual(await store.get(rec.uid),contour());
  c.blobMap.clear();await c.restoreRecordVisuals(rec,()=>{});assert.equal(effects.decoded,1);assert(c.blobMap.has(rec.uid));
});

test('v4.38 對不回的舊示範不猜音檔，不請求網路；失敗安全退回白話說明',async()=>{
  const rec=record('old',{isPreset:true,inputMode:'preset',sourceName:'舊示範，來源不明'}),{c,effects}=harness(rec,{get:async()=>null});
  c.fetch=()=>assert.fail('network');await c.restoreRecordVisuals(rec,()=>{});
  assert.equal(effects.decoded,0);assert.equal(c.blobMap.size,0);assert.equal(c.resolvePresetPath(rec),null);
  assert.match(c.unavailablePlaybackText(rec),/找不到對應的示範音檔/);
});

test('v4.38 示範解碼失敗或讀取失敗不丟例外，仍可畫出缺波形說明',async()=>{
  const rec=record('preset',{isPreset:true,presetPath:'音檔/學生S1-嘲諷.m4a'}),{c,context2d}=harness(rec,{get:async()=>null});
  c.window.AudioContext=class {async decodeAudioData(){throw Error('decode');}async close(){}};
  await c.restoreRecordVisuals(rec,()=>c.drawSpectrogramPanel(rec));assert.match(context2d.texts.join(''),/這台裝置沒有存它的波形/);
});

test('v4.38 重整後實錄只有波形也可安全點圖；播放顯示說明且不再抓雲端音檔',()=>{
  const rec=record(),{c,$}=harness(rec);const note={};$('repAudioBar').querySelector=()=>note;
  c.showUnavailablePlayback(rec);assert.match(note.textContent,/不在這台裝置上，所以不能播放/);
  c.activeUid='other';note.textContent='unchanged';c.showUnavailablePlayback(rec);assert.equal(note.textContent,'unchanged');
  const render=extract('renderReport');assert.doesNotMatch(render,/fetchDriveAudioUrl|alert\(/);
  assert.match(render,/disabled>這筆錄音無法在這裡播放/);assert.match(render,/onclick \|\|= \(\) => showUnavailablePlayback\(rec\)/);
  assert.match(html,/if \(records.length\) renderReport\(records\[0\]\)/);
  assert.match(extract('loadPresetSample'),/presetPath: relPath/);
});

test('v4.38 >200KB 降採樣每線最多600點，保留時間位置、極值、音高斷點，繪圖路徑一致',()=>{
  const n=12000, input={...contour(),dur:240,
    rmsArr:Array.from({length:n},(_,i)=>0.3+Math.sin(i/40)*0.1),
    f0Arr:Array.from({length:n},(_,i)=>i>5000&&i<5100?null:180+Math.sin(i/50)*70),
    wavePeaks:Array.from({length:n},(_,i)=>0.4+Math.sin(i/30)*0.2)};
  input.rmsArr[1234]=0.99;input.f0Arr[3333]=379;input.wavePeaks[7777]=0.98;
  assert(Buffer.byteLength(JSON.stringify(input))>Cache.MAX_BYTES);
  const reduced=Cache.prepare(input);
  for (const key of ['rmsArr','f0Arr','wavePeaks']) assert(reduced[key].length<=600);
  assert(Buffer.byteLength(JSON.stringify(reduced))<Cache.MAX_BYTES);
  assert(reduced.rmsArr.includes(0.99));assert(reduced.f0Arr.includes(379));assert(reduced.f0Arr.includes(null));assert(reduced.wavePeaks.includes(0.98));
  for (const [values,x,wave] of [['rmsArr','rmsX',false],['f0Arr','f0X',false],['wavePeaks','waveX',true]]) {
    reduced[values].forEach((value,i)=>{
      const originalIndex=Math.round(reduced[x][i]*(wave?n:n-1));assert.equal(input[values][originalIndex],value);
    });
  }
  const rec=record(),{c,context2d}=harness(rec);c.contourMap.set(rec.uid,reduced);c.drawSpectrogramPanel(rec);
  const plotW=640-40-10,botTop=Math.round(190*0.44)+10,botH=190-botTop-16;
  // Every displayed pitch vertex has the same x/y as the original unsampled frame.
  const pitchPaths=context2d.paths.slice(-reduced.f0Arr.filter(x=>x!=null).length);
  let p=0;
  reduced.f0Arr.forEach((f,i)=>{
    if(f==null)return;
    const vertex=pitchPaths[p++];assert.equal(vertex[1],40+reduced.f0X[i]*plotW);
    assert.equal(vertex[2],botTop+botH-((Math.max(80,Math.min(380,f))-80)/300)*botH);
  });
  assert.deepEqual(Cache.prepare(reduced),reduced);
  assert.deepEqual(Cache.prepare(contour()),contour());
});

for (const isPreset of [false,true]) test(`v4.38 實際 renderReport 非同步補圖與點圖跳播（示範=${isPreset}）`,async()=>{
  const rec=record('report',{isPreset,inputMode:isPreset?'preset':'microphone',
    presetPath:isPreset?'音檔/學生S1-嘲諷.m4a':undefined,
    acoustics:{totalDur:5},runs:[{segments:[],dimensions:{},cues:[]}]});
  const idb=fakeIDB(),store=Cache.createStore(idb);await store.put(rec.uid,contour());
  const {c,$,effects}=harness(rec,store),stage=$('reportStage'),bar=$('repAudioBar');
  // Only expose audio nodes when actual report markup has created an audio element.
  c.$=id=>['repAudio','spdSeg'].includes(id) && ![stage.innerHTML,bar.innerHTML].some(s=>s.includes(`id="${id}"`)) ? null : $(id);
  let plays=0;
  const audio=$('repAudio');audio.duration=5;audio.currentTime=0;audio.paused=true;
  audio.play=()=>{plays++;return Promise.resolve();};audio.addEventListener=()=>{};
  $('specCanvas').getBoundingClientRect=()=>({left:0,width:640});
  Object.assign(c,{labEsc:String,esc:String,EMO10_COLOR:{},aiCfg:{gemKey:'',oaiKey:''},
    stopLabPlayback(){},dispatchLab(){},getRunBlended:()=>({}),arrangeLabReport(){},
    updateLabContribution(){},renderLabFlow(){},refreshReportForWeight(){},
    URL:{createObjectURL:()=> 'blob:bundled-preset',revokeObjectURL(){}},
  });
  vm.runInContext(extract('renderReport'),c);c.renderReport(rec);
  for(let i=0;i<10 && c.contourLoads.size;i++) await new Promise(setImmediate);
  assert(c.contourMap.has(rec.uid));assert(effects.draws>0);
  $('specCanvas').onclick({clientX:335});
  if(isPreset) {
    assert.equal(plays,1);assert.equal(audio.currentTime,2.5);
    assert.match(bar.innerHTML,/<audio id="repAudio"/);assert(c.blobMap.has(rec.uid));
    // Browsers rejecting play() (e.g. autoplay restrictions) must not leak an error.
    audio.play=()=>Promise.reject(new Error('NotAllowedError'));
    $('specCanvas').onclick({clientX:335});await new Promise(setImmediate);
  } else {
    assert.equal(plays,0);assert.equal(c.blobMap.size,0);
    assert.match(stage.innerHTML,/disabled>這筆錄音無法在這裡播放/);
    assert.match(stage.innerHTML,/不在這台裝置上/);
  }
});

test('v4.38 真實 DSP 管線量測單筆 5.64 秒 PCM contour 與長序列的儲存大小',t=>{
  const c={document:{addEventListener(){}},navigator:{},console,Float32Array,
    btoa:s=>Buffer.from(s,'binary').toString('base64')};c.window=c;vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','共用.js'),'utf8').split('// ===== 課堂雲端收集器')[0],c);
  const sr=24000, samples=new Float32Array(sr*5.64);
  // Deterministic voiced signal with varying pitch, envelope, harmonics and a pause.
  let phase=0;
  for(let i=0;i<samples.length;i++) {
    const time=i/sr, hz=170+45*Math.sin(time*2);
    phase+=2*Math.PI*hz/sr;
    samples[i]=time>2&&time<2.4?0:(0.25+0.1*Math.sin(time*4))*(Math.sin(phase)+0.25*Math.sin(2*phase));
  }
  const prep=c.VoiceCore.prepareAudioForAI({sampleRate:sr,getChannelData:()=>samples},sr);
  const original=c.VoiceCore.extractProsodyFeatures(prep.trimmedSamples,prep.sr,prep.rawMetrics).contour;
  const saved=Cache.prepare(original);
  const large={...original,dur:240,rmsArr:Array.from({length:12000},(_,i)=>original.rmsArr[i%original.rmsArr.length]),
    f0Arr:Array.from({length:12000},(_,i)=>original.f0Arr[i%original.f0Arr.length])};
  const compact=Cache.prepare(large), bytes=x=>Buffer.byteLength(JSON.stringify(x));
  assert.deepEqual(plain(saved),plain(original));assert(bytes(saved)<Cache.MAX_BYTES);
  assert(bytes(large)>Cache.MAX_BYTES);assert(bytes(compact)<Cache.MAX_BYTES);
  t.diagnostic(JSON.stringify({source:'5.64s generated PCM through prepareAudioForAI + extractProsodyFeatures',
    originalBytes:bytes(original),savedBytes:bytes(saved),rmsPoints:saved.rmsArr.length,
    longOriginalBytes:bytes(large),longSavedBytes:bytes(compact),longPoints:[compact.rmsArr.length,compact.f0Arr.length,compact.wavePeaks.length]}));
});

test('v4.50 重新整理後：自己錄的從這台裝置拿回錄音；拉回來的紀錄要輸入過通行碼才去雲端拿；刪除與清空一併刪',async()=>{
  const rec=record(),{c,$}=harness(rec);
  // 1. 這台裝置有存：還原後可以播。
  await c.audioStore.put(rec.uid,new Blob(['kept']));
  let ready=0;await c.restoreRecordVisuals(rec,()=>{ready++;});
  assert(c.blobMap.get(rec.uid) instanceof Blob);
  // 2. 這台裝置沒有、雲端有：沒輸入過通行碼不抓（也不跳輸入框）；輸入過才抓，抓到後存回這台裝置。
  const pulled={...record('pulled'),driveFileId:'file-1'};c.records.push(pulled);
  let fetched=0;c.fetch=async()=>({blob:async()=>new Blob(['cloud'])});
  c.ClassroomCloud={isCloudEnabled:()=>true,hasAdminPin:()=>false,fetchDriveAudioUrl:async()=>{fetched++;return 'blob:x';}};
  await c.restoreRecordVisuals(pulled,()=>{});
  assert.equal(fetched,0);assert(!c.blobMap.has('pulled'));
  c.contourLoads.clear();c.ClassroomCloud.hasAdminPin=()=>true;
  await c.restoreRecordVisuals(pulled,()=>{});
  assert.equal(fetched,1);assert(c.blobMap.get('pulled') instanceof Blob);assert(c.audioStore.m.has('pulled'));
  assert(c.contourMap.has('pulled'),'拿到錄音後補畫聲波圖');
  c.ClassroomCloud.hasAdminPin=()=>false;
  assert.match(c.unavailablePlaybackText({driveFileId:'file-2'}),/雲端有.*遠端同步數據庫.*輸入通行碼/);
  assert.match(c.unavailablePlaybackText({}),/不在這台裝置上，所以不能播放/);
  c.ClassroomCloud.hasAdminPin=()=>true;
  // 3. 刪除單筆、清空，本機的錄音也一起刪。
  c.deleteLabRecord('pulled');assert(!c.audioStore.m.has('pulled'));
  c.labLocked=()=>false;c.confirm=()=>true;
  vm.runInContext(html.match(/\$\("clearHistBtn"\)\.onclick = \(\) => \{[\s\S]*?\n\};/)[0],c);
  $('clearHistBtn').onclick();assert.equal(c.audioStore.m.size,0);
  // 4. 畫面有告知錄音會留在這台裝置；示範音檔不存。
  assert.match(html,/自己的錄音也會留在這台裝置的瀏覽器裡/);
  assert.match(html,/if \(!rec\.isPreset\) void audioStore\.put\(uid, blob/);
});
