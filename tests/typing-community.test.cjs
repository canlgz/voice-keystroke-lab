const {trainingId}=require('./model-fixtures.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const model=require('../打字共同模型.js');
const metric={keyCount:20,charCount:10,msPerChar:300,meanDwell:90,rhythmCV:25,pausePer10:0.2,delRatio:2};
const base={...metric,uid:'base',participantId:trainingId('anonymous'),g:'B',emo:'平靜基準',matchRatio:1,immersion:2};
const bot={...metric,uid:'bot',participantId:trainingId('anonymous'),inputMode:'typing',confirmedEmotion:'真心開心',emotionFeedback:'fits'};
const station={...bot,emotionFeedback:undefined,g:'R',emo:'開心',matchRatio:1,immersion:2};
const plain=x=>JSON.parse(JSON.stringify(x));
function syntheticUsers(n=10){
 const rows=[];
 for(let user=0;user<n;user++){
  const common={participantId:trainingId(`synthetic-${user}`),keyCount:20,charCount:10};
  const m={...metric,msPerChar:180+user*30,meanDwell:60+user*4};
  rows.push({...m,...common,uid:`base-${user}`,g:'B',emo:'平靜基準',immersion:2,matchRatio:1});
  model.labels.forEach((confirmedEmotion,i)=>rows.push({...m,...common,uid:`turn-${user}-${i}`,confirmedEmotion,
   msPerChar:m.msPerChar*Math.exp((i-1)*0.6),meanDwell:m.meanDwell*Math.exp((i-1)*0.35),
   rhythmCV:m.rhythmCV+i*30,pausePer10:m.pausePer10+i*1.5,delRatio:m.delRatio+i*12}));
 }
 return rows;
}
for(const [name,change,reason,source] of [
 ['示範',{isDemo:true},'示範資料'],['缺 UID',{uid:''},'缺匿名代碼'],['缺匿名代碼',{participantId:''},'缺匿名代碼'],
 ['貼上',{pasted:true},'是貼上的'],['按鍵過少',{keyCount:7},'太短'],['字數過少',{charCount:3},'太短'],
 ['干擾',{g:'N'},'干擾題',station],['分心',{distracted:true},'有分心',station],
 ['吻合不足',{matchRatio:0.79},'和台詞差太多',station],['未有吻合值',{matchRatio:undefined},'和台詞差太多',station],
 ['純照打',{immersion:1},'純照打',station],['未自評',{immersion:0},'還沒自評',station],
 ['劇本未標註',{emo:'未知'},'還沒標註',station],['未標註',{confirmedEmotion:''},'還沒標註'],
 ['說不準',{emotionFeedback:'unsure'},'標了說不準'],['特徵缺值',{meanDwell:null},'節奏資料不完整'],
 ['合格',{},''],['合格劇本',{matchRatio:0.8,immersion:2},'',station]
]) test(`打字採用條件：${name}和 build 一致`,()=>{
 const r={...(source||bot),...change},before=JSON.stringify(r),records=[base,r];
 const result=model.eligibility(r,records);
 assert.deepEqual(result,{eligible:!reason,reason});
 // 單一 B 不能算平靜樣本，因此總筆數只可能來自被測的這筆。
 assert.equal(model.build(records).usableSamples,Number(result.eligible));
 assert.equal(JSON.stringify(r),before);
});
test('小聆巢狀 metrics 與既有扁平上傳格式結果一致',()=>{
 const r={uid:bot.uid,participantId:bot.participantId,confirmedEmotion:bot.confirmedEmotion,metrics:metric};
 assert(model.eligibility(r,[base]).eligible);
 assert.deepEqual(model.features(r,metric),model.features(bot,metric));
 r.metrics={...metric,pasted:true};assert.equal(model.eligibility(r,[base]).reason,'是貼上的');
});
test('無基準者不採用；相同代稱、不同匿名代碼不能借用基準；不信任上傳附帶的基準',()=>{
 for(const r of [bot,{...bot,who:'同學甲',participantId:'different'},{...bot,personalBaseline:metric}]) {
  const rows=r.participantId==='different'?[{...base,who:'同學甲'}]:[];
  assert.equal(model.eligibility(r,rows).reason,'還沒有平靜基準');
  assert.equal(model.build([...rows,r]).usableSamples,0);
 }
 for(const change of [{isDemo:true},{immersion:1},{matchRatio:0.1},{distracted:true},{pasted:true},{keyCount:7}])
  assert.equal(model.build([{...base,...change},bot]).usableSamples,0);
});
test('一筆 B 僅能校準別筆；兩筆以上排除自己、各欄取真正中位數',()=>{
 assert.equal(model.build([base]).usableSamples,0);
 const b2={...base,uid:'b2',msPerChar:600,meanDwell:180,rhythmCV:45,pausePer10:1.2,delRatio:12};
 const b3={...base,uid:'b3',msPerChar:900,meanDwell:270,rhythmCV:65,pausePer10:2.2,delRatio:22};
 assert.equal(model.build([base,b2]).usableSamples,2);
 assert.deepEqual(model.baselineFor([base,b2,b3],trainingId('anonymous')),{msPerChar:600,meanDwell:180,rhythmCV:45,pausePer10:1.2,delRatio:12});
 const excluding=model.baselineFor([base,b2],trainingId('anonymous'),'base');
 assert.deepEqual(model.features(base,excluding),[Math.log(0.5),Math.log(0.5),-20,-1,-10,0,0]);
 // 截取實際建模 rows 驗證 build 使用的也確實是排除自己的基準。
 const source=read('打字共同模型.js').replace('    // 先按紀錄時間排列','    if(rows.length) globalThis.observedRows = rows;\n    // 先按紀錄時間排列');
 const ctx={};vm.createContext(ctx);vm.runInContext(source,ctx);ctx.TypingCommunityModel.build([base,b2]);
 assert.deepEqual(plain(ctx.observedRows[0].x),model.features(base,excluding));
 assert.notEqual(ctx.observedRows[0].x[0],0);
});
test('特徵完全相對本人基準：固定比例縮放速度與停留不改結果',()=>{
 const r={...metric,msPerChar:600,meanDwell:180,rhythmCV:40,pausePer10:1.2,delRatio:12};
 const scaled=m=>({...m,msPerChar:m.msPerChar*2,meanDwell:m.meanDwell*3});
 assert.deepEqual(model.features(r,metric),model.features(scaled(r),scaled(metric)));
 assert.equal(model.features({...r,msPerChar:0},metric),null);
});
test('發布門檻、可分合成資料、錯誤模型拒絕與彙總隱私',()=>{
 assert(!model.build(syntheticUsers(9)).passed);
 const fewerThan50=model.build(syntheticUsers().filter(r=>r.uid!=='turn-0-0'));
 assert.equal(fewerThan50.users,10);assert.equal(fewerThan50.usableSamples,49);assert(!fewerThan50.passed);
 assert(!model.build(syntheticUsers().filter(r=>r.confirmedEmotion!==model.labels[0])).passed);
 const sparse=syntheticUsers().filter(r=>r.confirmedEmotion!==model.labels[0]||['synthetic-0','synthetic-1'].includes(r.participantId));
 // 補足筆數仍不能跳過各類至少三人的門檻。
 assert(!model.build([...sparse,...sparse.filter(r=>r.confirmedEmotion===model.labels[1]).map(r=>({...r,uid:r.uid+'x'}))]).passed);
 const result=model.build(syntheticUsers());assert(result.passed);assert.equal(result.usableSamples,50);assert(model.accepts(result.model));
 const r=syntheticUsers()[1],b=model.baselineFor(syntheticUsers(),r.participantId);
 assert.equal(model.predict(result.model,r,b).top,r.confirmedEmotion);
 assert.equal(Object.values(model.predict(result.model,r,b).probs).reduce((a,b)=>a+b),100);
 assert.doesNotMatch(JSON.stringify(result),/synthetic-|participantId|typedText|msPerChar/);
 for(const patch of [{schema:'community-voice-v1'},{centroids:{}},{validation:{...result.model.validation,macroF1:0.54}},
  {validation:{...result.model.validation,recall:[1,1,1,1,0.29]}}]) assert(!model.accepts({...result.model,...patch}));
});
test('去重、最近 20 筆及使用者等權重；輸入不被修改',()=>{
 const rows=syntheticUsers(),before=JSON.stringify(rows);
 assert.equal(model.build([...rows,...rows]).usableSamples,50);
 const baseOne={...base,participantId:'one'};
 const prolific=Array.from({length:120},(_,i)=>({...bot,participantId:'one',uid:'repeat-'+i,confirmedEmotion:model.labels[i%5],timestamp:new Date(i*1000).toISOString()}));
 const result=model.build([baseOne,...prolific]);assert.equal(result.usableSamples,100);assert.equal(result.users,1);assert(!result.passed);
 const instrumented=read('打字共同模型.js').replace('    const users=[...new Set(sampled.map(r=>r.user))];','    globalThis.sampledRows=sampled;\n    const users=[...new Set(sampled.map(r=>r.user))];');
 const ctx={};vm.createContext(ctx);vm.runInContext(instrumented,ctx);
 ctx.TypingCommunityModel.build([baseOne,...prolific.slice().reverse()]);
 assert.equal(ctx.sampledRows.length,100);
 assert(ctx.sampledRows.every(r=>Date.parse(r.timestamp)>=20000));
 assert.equal(JSON.stringify(rows),before);
});
test('留一使用者：每折整人隔離，類別中心先每人平均再全班平均',()=>{
 const src=read('打字共同模型.js').replace('  function centroids(rows) {','  function centroids(rows) { globalThis.folds.push(rows);');
 const ctx={folds:[]};vm.createContext(ctx);vm.runInContext(src,ctx);
 ctx.TypingCommunityModel.build(syntheticUsers());
 assert.equal(ctx.folds.length,11);
 const all=new Set(syntheticUsers().map(r=>r.participantId));
 for(const fold of ctx.folds.slice(0,10)){
  const train=new Set(fold.map(r=>r.user)),heldout=[...all].filter(u=>!train.has(u));
  assert.equal(train.size,9);assert.equal(heldout.length,1);
  assert(!fold.some(r=>r.user===heldout[0]));
 }
 const expose=read('打字共同模型.js').replace('return {labels,schema,EMO_MAP','return {centroids,labels,schema,EMO_MAP');
 const eq={};vm.createContext(eq);vm.runInContext(expose,eq);
 const rows=model.labels.flatMap(label=>[{user:'one',label,sub:label,x:Array(7).fill(0)},...Array.from({length:20},()=>({user:'two',label,sub:label,x:Array(7).fill(10)}))]);
 assert.deepEqual(plain(eq.TypingCommunityModel.centroids(rows)[model.labels[0]]),[Array(7).fill(5)]);
});

const gas=read('雲端收集器_AppsScript.gs');
function service(records=[],initial={}) {
 const data=new Map(Object.entries({COMMUNITY_DIRTY:'1',...initial})),reads=[];
 const ctx={PropertiesService:{getScriptProperties:()=>({getProperty:k=>data.get(k)||null,setProperty:(k,v)=>data.set(k,v),deleteProperty:k=>data.delete(k)})},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},SpreadsheetApp:{openById:()=>({getSheetByName:name=>{
   reads.push(name);return name==='③ 打字節奏站'?{getLastRow:()=>records.length+1,getDataRange:()=>({getValues:()=>[['json'],...records.map(r=>[JSON.stringify(r)])]})}:null;
  }})},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})}};
 vm.createContext(ctx);vm.runInContext(gas,ctx);return {ctx,data,reads};
}
test('打字 GENERATED 鏡像完全一致；不含 GS 不接受的邏輯指定運算子',()=>{
 assert.equal(gas.split('// BEGIN GENERATED TYPING COMMUNITY MODEL — source: 打字共同模型.js\n')[1].split('// END GENERATED TYPING COMMUNITY MODEL')[0],read('打字共同模型.js'));
 assert.doesNotMatch(gas,/\|\|=|&&=|\?\?=/);
});
test('公開服務同時讀取兩套資料；語音欄位保持原樣且新增 typing，沒有原始紀錄',()=>{
 const h=service(syntheticUsers()),r=h.ctx.communityModelResponse_();
 assert.deepEqual(plain({ok:r.ok,model:r.model,status:r.status}),{ok:true,model:null,status:{...plain(require('../共同模型.js').build([])),holdout:{current:plain(require('../共同模型.js').evaluate(null,[])),previous:null},history:[]}});
 assert(model.accepts(plain(r.typing.model)));assert.equal(r.typing.status.usableSamples,50);
 assert.deepEqual(h.reads.filter(name=>name!=='成績快照'),['② 話中有話','① 聲音校準室','③ 打字節奏站']);
 assert.doesNotMatch(JSON.stringify(r),/synthetic-|participantId|typedText/);
 assert.equal(h.data.has('COMMUNITY_DIRTY'),false);
 assert.equal(JSON.parse(h.ctx.doGet({parameter:{action:'pull',kind:'typing'}}).text).ok,false);
});
test('範圍：沒有通行碼不能看清單也不能改；管理者一改就重算、全站回應跟著換，舊範圍的模型不沿用',()=>{
 const inA=syntheticUsers().map(r=>({...r,classCode:'A班'}));
 const inB=syntheticUsers(4).map(r=>({...r,classCode:'B班',uid:'b-'+r.uid,participantId:trainingId('b-'+r.participantId)}));
 const h=service([...inA,...inB],{COMMUNITY_ACTIVE:'{"version":"old-voice"}'});
 const get=parameter=>JSON.parse(h.ctx.doGet({parameter}).text),pin=h.ctx.ADMIN_PIN;
 const all=get({action:'community_model'});
 assert.equal(all.scope,'');assert.equal(all.typing.status.users,14);assert(model.accepts(plain(all.typing.model)));
 for(const action of ['community_scopes','set_community_scope'])assert.equal(get({action,classCode:'B班',pin:'wrong'}).ok,false);
 assert.equal(get({action:'community_model'}).scope,'');
 const list=get({action:'community_scopes',pin});
 assert.deepEqual(list.options.map(o=>[o.code,o.users]),[['A班',10],['B班',4]]);assert.equal(list.scope,'');
 assert.doesNotMatch(JSON.stringify(list),/synthetic-|participantId/);
 const missing=get({action:'set_community_scope',classCode:'沒有這班',pin});
 assert.equal(missing.ok,false);assert.equal(h.data.has('COMMUNITY_SCOPE'),false);
 const b=get({action:'set_community_scope',classCode:'B班',pin});
 assert.equal(b.ok,true);assert.equal(b.scope,'B班');assert.equal(b.typing.status.users,4);
 // 新範圍人數不夠：不沿用舊範圍教出來的模型，舊模型留在 PREVIOUS 備查。
 assert.equal(b.typing.model,null);assert.equal(b.model,null);
 assert(model.accepts(JSON.parse(h.data.get('TYPING_COMMUNITY_PREVIOUS'))));assert.equal(JSON.parse(h.data.get('COMMUNITY_PREVIOUS')).version,'old-voice');
 const pub=get({action:'community_model'});assert.equal(pub.scope,'B班');assert.equal(pub.typing.status.users,4);
 const a=get({action:'set_community_scope',classCode:'A班',pin});
 assert.equal(a.typing.status.users,10);assert(model.accepts(plain(a.typing.model)));assert(Array.isArray(a.typing.status.history));
 const back=get({action:'set_community_scope',classCode:'',pin});
 assert.equal(back.scope,'');assert.equal(back.typing.status.users,14);assert.equal(h.data.has('COMMUNITY_SCOPE'),false);
});
// v2：劇本裡打法相反的兩種心情（敷衍快、嘲諷慢；焦慮快又改、猶豫慢又停）併在同一類時的合成資料。
function opposedUsers(n=12){
 const rows=[];
 const station=(user,id,emo,g,k)=>({...metric,participantId:trainingId(`op-${user}`),keyCount:20,charCount:10,uid:`op-${user}-${id}`,g,emo,immersion:2,matchRatio:1,
  timestamp:new Date(1e12+(user*20+k)*1000).toISOString(),preLatency:800,maxPauseMs:600});
 for(let user=0;user<n;user++){
  const speed=200+user*25,wob=1+0.04*Math.sin(user*3);
  const at=(row,f,cv,pause,del,pre=800)=>({...row,msPerChar:speed*f*wob,meanDwell:80*Math.sqrt(f),rhythmCV:30+cv,pausePer10:1+pause,delRatio:5+del,preLatency:pre,maxPauseMs:600*(1+pause)});
  rows.push(at(station(user,'B-1','平靜基準','B',0),1,0,0,0),at(station(user,'B-2','平靜基準','B',1),1.03,1,0.1,0.5));
  rows.push(at(station(user,'E-7','平靜基準','R',2),0.98,-1,0,0));
  rows.push(at(station(user,'E-1','開心','P',3),0.8,-8,-0.5,0));
  rows.push(at(station(user,'E-2','嘲諷','P',4),1.5,5,1.5,2,2500),at(station(user,'E-3','敷衍','P',5),0.6,-5,-0.8,-4,300));
  rows.push(at(station(user,'E-4','生氣','C',6),0.7,20,-0.6,6));
  rows.push(at(station(user,'E-5','焦慮','C',7),0.75,30,0.5,18),at(station(user,'E-8','猶豫無奈','R',8),1.6,10,2.5,3,3000));
 }
 return rows;
}
test('v2：打法相反的劇本心情各留一個典型樣子，不再被平均成「跟平常一樣」',()=>{
 const rows=opposedUsers(),result=model.build(rows);
 assert.equal(result.schema,'community-typing-v2');assert(result.passed,JSON.stringify(result.recall));
 assert.equal(result.model.centroids['冷淡嘲諷'].length,2);assert.equal(result.model.centroids['放棄委屈'].length,2);
 assert.equal(result.model.centroids['真心開心'].length,1);assert.equal(result.model.centroids['平靜自然'].length,1);
 assert(model.accepts(plain(result.model)));
 // 同一批資料改回「每類只留一個平均」：成績明顯較差，證明差別來自子類別而不是資料。
 const src=read('打字共同模型.js').replace('const subOf = (r, label) => isStation(r) && EMO_MAP[r.emo] === label ? r.emo : label;','const subOf = (r, label) => label;');
 const merged={};vm.createContext(merged);vm.runInContext(src,merged);
 const flat=merged.TypingCommunityModel.build(rows);
 assert(result.macroF1>flat.macroF1+0.1,`${result.macroF1} vs ${flat.macroF1}`);
 // 不到 3 位同學打過的劇本心情不自成一類。
 const few=model.build(rows.filter(r=>r.emo!=='敷衍'||Number(r.uid.split('-')[1])<2));
 assert.equal(few.usableSamples>0,true);
});
test('v2：同學另有平靜樣本時，校準回合只當基準；沒有時沿用校準回合，舊資料不會整類消失',()=>{
 const rows=opposedUsers(),withCalm=model.build(rows),onlyCalib=model.build(rows.filter(r=>r.uid.slice(-3)!=='E-7'));
 assert.equal(withCalm.counts['平靜自然'],12);assert.equal(onlyCalib.counts['平靜自然'],24);
 assert.equal(model.eligibility(rows[0],rows).eligible,true);
});
test('v2：新特徵選填、尺度從資料估並有上下限；三個讀數只說急緩、猶豫、修改',()=>{
 const base={msPerChar:300,meanDwell:90,rhythmCV:30,pausePer10:1,delRatio:5,preLatency:700,maxPauseMs:500};
 const x=model.features({...base,preLatency:2700,maxPauseMs:500},base);
 assert.equal(x.length,7);assert.equal(x[5],Math.log(3));assert.equal(x[6],0);
 const {preLatency,maxPauseMs,...five}=base;
 assert.deepEqual(model.features({...base,preLatency:9999},five).slice(5),[0,0]);
 assert.deepEqual(model.features(five,base).slice(5),[0,0]);
 assert.deepEqual(Object.keys(model.baselineFor(opposedUsers(),trainingId('op-0'))),['msPerChar','meanDwell','rhythmCV','pausePer10','delRatio','preLatency','maxPauseMs']);
 const built=model.build(opposedUsers()).model;
 built.scale.forEach((v,i)=>assert(v>=model.scale[i]*0.5-1e-9&&v<=model.scale[i]*2+1e-9,String(i)));
 assert.notDeepEqual(built.scale,model.scale);
 assert.equal(model.accepts({...plain(built),scale:[1,2,3]}),false);
 const {scale,...noScale}=plain(built);assert(model.accepts(noScale));assert(model.predict(noScale,{...base,msPerChar:200},base));
 assert.equal(model.accepts({...plain(built),centroids:Object.fromEntries(model.labels.map(l=>[l,[1,2,3,4,5]]))}),false);
 const calm=model.readings(base,base);
 assert.deepEqual(calm.map(r=>[r.key,r.level,r.text]),[['pace',0,'和平常差不多'],['wait',0,'和平常差不多'],['edit',0,'和平常差不多']]);
 const tense=model.readings({...base,msPerChar:200,pausePer10:3,delRatio:25},base);
 assert.deepEqual(tense.map(r=>r.level),[1,1,1]);assert.match(tense[0].text,/比平常快 33%/);assert.match(tense[2].text,/多 20 個百分點/);
 assert.equal(model.readings({...base,msPerChar:450},base)[0].text,'比平常慢 50%');
 assert.equal(model.readings({},base),null);
 assert.doesNotMatch(JSON.stringify(tense),/開心|生氣|嘲諷|委屈/);
});
test('後台監看：build 的明細只在要求時附上；混淆表每列合計等於該類同學數；後台不另寫一套模型',()=>{
 const rows=opposedUsers(),plainResult=model.build(rows),detailed=model.build(rows,true);
 assert.equal('detail' in plainResult,false);
 assert.deepEqual(plain(detailed.confusion),plain(plainResult.confusion));
 detailed.confusion.forEach(row=>assert.equal(Math.round(row.reduce((a,b)=>a+b,0)),12));
 assert.equal(detailed.confusion.length,5);
 const g=detailed.detail.groups;
 assert.deepEqual(g.filter(x=>x.label==='冷淡嘲諷').map(x=>[x.sub,x.users,x.own]).sort(),[['嘲諷',12,true],['敷衍',12,true]]);
 assert.equal(detailed.detail.calibrationAsSample,0);assert.equal(detailed.detail.scale.length,7);assert.deepEqual(detailed.detail.fixedScale,model.scale);
 assert.equal(model.featureNames.length,model.scale.length);
 assert.doesNotMatch(JSON.stringify(detailed.detail),/op-\d/);
 assert.equal(model.build(rows.filter(r=>r.uid.slice(-3)!=='E-7'),true).detail.calibrationAsSample,24);
 const few=model.build(rows.slice(0,18),true);assert.equal(few.detail.scale===null||Array.isArray(few.detail.scale),true);assert.equal('confusion' in few,false);
 const html=read('打字語氣測試.html'),panel=html.slice(html.indexOf('function buildLooModelHtml('),html.indexOf('function renderDataManager('));
 assert.match(panel,/M\.build\(rows, true\)/);assert.match(panel,/M\.footprints\(rows\)/);assert.match(panel,/M\.eligibility\(r, rows\)/);
 assert.doesNotMatch(panel,/最近群心|Math\.hypot/);
 for(const words of ['和 ④ 小聆、雲端同一套算法','資料有多少被採用','每一類底下的典型樣子','七項節奏線索的尺度','足跡','干擾題測試','分數不是答對率'])assert(panel.includes(words),words);
 assert.match(html,/id:"maxPause"/);assert.match(html,/normLabel:"起手等待倍率/);
});
test('打字啟用版獨立保存前版；驗證失敗及數量不足都保留啟用版',()=>{
 const h=service(syntheticUsers(),{TYPING_COMMUNITY_ACTIVE:'{"version":"old-typing"}',COMMUNITY_ACTIVE:'{"version":"old-voice"}'});
 const first=h.ctx.communityModelResponse_();assert(first.typing.status.passed);
 assert.equal(JSON.parse(h.data.get('TYPING_COMMUNITY_PREVIOUS')).version,'old-typing');
 assert.equal(first.model.version,'old-voice');
 const failed=syntheticUsers().map(r=>r.g==='B'?r:{...r,confirmedEmotion:model.labels[0]});
 // All five classes present but indistinguishable across participants => validation fails.
 const confused=syntheticUsers().map(r=>({...r,...metric}));
 for(const rows of [confused,failed,[]]) {
  const retained=service(rows,Object.fromEntries(h.data));retained.data.set('COMMUNITY_DIRTY','1');retained.data.delete('COMMUNITY_REVIEW_AT');
  const result=retained.ctx.communityModelResponse_();assert(!result.typing.status.passed);
  assert.deepEqual(plain(result.typing.model),plain(first.typing.model));assert.equal(result.model.version,'old-voice');
  assert.equal(retained.data.get('TYPING_COMMUNITY_PREVIOUS'),h.data.get('TYPING_COMMUNITY_PREVIOUS'));
 }
});

function uiHarness(){
 const storage=new Map(),elements=new Map(),element=()=>({innerHTML:'',textContent:'',hidden:false,getBoundingClientRect:()=>({width:320})});
 const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 const ctx={document:{addEventListener(){},getElementById:$},navigator:{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  CommunityModel:require('../共同模型.js'),TypingCommunityModel:model,$,EMOS:model.labels,botTurns:[],console};ctx.window=ctx;
 vm.createContext(ctx);vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],ctx);
 const html=read('情緒對話機器人.html');
 vm.runInContext(html.slice(html.indexOf('function compactComposition('),html.indexOf('async function handleBotAudio(')),ctx);
 vm.runInContext(html.slice(html.indexOf('window.activeCommunityModel = null;'),html.indexOf('$("refreshCommunityBtn").onclick')),ctx);
 return {ctx,$,storage};
}
test('舊端點未更新：保留語音進度，打字沒有假數字或錯誤；斷線清除打字進度',async()=>{
 const {ctx,$}=uiHarness(),voice=require('../共同模型.js').build([]);
 ctx.ClassroomCloud={fetchCommunityModel:async()=>({ok:true,status:voice,model:null})};
 await ctx.refreshCommunityModel();
 assert.match($('communityTypingState').textContent,/雲端服務尚未更新，共同數據庫的打字進度暫時看不到/);
 assert.match($('communityProgressSummary').textContent,/小聆現在的位置｜語音 0／10 位・打字 —/);
 assert.equal($('communityTypingMetrics').innerHTML,'');assert($('communityTypingMetrics').hidden);
 assert.doesNotMatch($('communityTypingState').textContent,/\d/);
 const typing=model.build(syntheticUsers());
 ctx.ClassroomCloud.fetchCommunityModel=async()=>({ok:true,status:voice,typing:{status:typing,model:typing.model}});
 await ctx.refreshCommunityModel();assert.match($('communityProgressSummary').textContent,/打字 10／10 位/);
 assert.match($('communityTypingMetrics').innerHTML.replace(/<[^>]+>/g,''),/10／10 位[\s\S]*50／50 筆/);
 assert.doesNotMatch($('communityTypingMetrics').innerHTML,/<progress/);
 assert.match($('communityTypingState').textContent,/已啟用.*工程門檻不是準確率保證/);
 ctx.ClassroomCloud.fetchCommunityModel=async()=>{throw Error('offline');};await ctx.refreshCommunityModel();
 assert.equal($('communityTypingMetrics').innerHTML,'');assert.doesNotMatch($('communityTypingState').textContent,/\d/);
 assert.equal(ctx.activeTypingCommunityModel,typing.model);
});
test('打字並排右欄：缺模型或基準顯示原因，合格則五類比例，左欄保留原規則',()=>{
 const {ctx,storage}=uiHarness(),turn={modality:'typing',rec:{identity:{participantId:trainingId('anonymous')},metrics:metric},analysis:{rhythmProbs:{平靜自然:100}}};
 assert.match(ctx.renderCommunityComparison(turn),/先到 ③ 打字節奏站打平靜基準/);
 storage.set('keystroke-emotion-lab-v2',JSON.stringify([base]));
 assert.match(ctx.renderCommunityComparison(turn),/共同數據庫的資料還不夠/);
 ctx.activeTypingCommunityModel=model.build(syntheticUsers()).model;
 const result=ctx.typingCommunityComparison(turn);assert.deepEqual(plain(result.left),{平靜自然:100});
 assert.deepEqual(plain(result.right),model.predict(ctx.activeTypingCommunityModel,metric,metric).probs);
 assert.equal((ctx.renderCommunityComparison(turn).match(/<progress /g)||[]).length,10);
 turn.rec.metrics={...metric,pasted:true};assert.equal(ctx.typingCommunityComparison(turn).right,null);
});
test('③ 完成頁只顯示進度文字；舊服務不補數字',async()=>{
 const scope={TypingCommunityModel:model,renderTypingAnalysis(){},document:{querySelectorAll:()=>[]},$:()=>el,ClassroomCloud:{fetchCommunityModel:async()=>({ok:true})}},el={textContent:''};
 const ui=uiHarness().ctx.TypingCommunityUI;scope.TypingCommunityUI=ui;
 const html=read('打字語氣測試.html');vm.createContext(scope);
 vm.runInContext(html.slice(html.indexOf('async function updateTypingClassProgress('),html.indexOf('function typingRoundComplete(')),scope);
 await scope.updateTypingClassProgress();assert.match(el.textContent,/尚未更新/);assert.doesNotMatch(el.textContent,/\d/);
 const finish=html.slice(html.indexOf('function finishSimulation('),html.indexOf('// =====',html.indexOf('function finishSimulation(')));
 assert.match(finish,/這一輪.*筆符合採用條件/);assert.doesNotMatch(finish,/<progress|<canvas|<svg/);
});
test('升級初次讀取補算兩個模態的考卷與足跡；未通過仍保留啟用版',()=>{
 const voiceStatus={passed:true,users:10,usableSamples:50,reason:'existing'};
 const h=service(syntheticUsers(),{COMMUNITY_DIRTY:'',COMMUNITY_STATUS:JSON.stringify(voiceStatus),COMMUNITY_ACTIVE:'{"version":"existing-voice"}'});
 const r=h.ctx.communityModelResponse_();assert(model.accepts(plain(r.typing.model)));
 assert.deepEqual(h.reads.filter(name=>name!=='成績快照'),['② 話中有話','① 聲音校準室','③ 打字節奏站']);assert.deepEqual(plain(r.status),{...plain(require('../共同模型.js').build([])),holdout:{current:plain(require('../共同模型.js').evaluate(null,[])),previous:null},history:[]});assert.equal(Array.isArray(r.typing.status.history),true);
 const again=h.ctx.communityModelResponse_();assert.deepEqual(plain(again.status),{...plain(require('../共同模型.js').build([])),holdout:{current:plain(require('../共同模型.js').evaluate(null,[])),previous:null},history:[]});assert.equal(r.model.version,'existing-voice');
});
test('fetchCommunityModel 原樣帶出 typing，舊回應保留缺欄位',async()=>{
 const src=read('共用.js'),start=src.indexOf('  async function fetchCommunityModel()'),end=src.indexOf('  async function fetchDriveAudioUrl',start);
 let response={ok:true,model:null,status:{},typing:{model:null,status:model.build([])}};
 const ctx={isCloudEnabled:()=>true,getGasUrl:()=>'/local-fixture',fetch:async()=>({json:async()=>response})};vm.createContext(ctx);vm.runInContext(src.slice(start,end),ctx);
 assert.equal((await ctx.fetchCommunityModel()).typing,response.typing);
 response={ok:true,status:{},model:null};assert.equal((await ctx.fetchCommunityModel()).typing,undefined);
});
test('小聆打字輪次：實際 render 選用共同模型，補標註與說不準即時更新，保存格式沿用',()=>{
 const h=uiHarness(),{ctx,storage}=h,html=read('情緒對話機器人.html'),uploads=[];
 storage.set('keystroke-emotion-lab-v2',JSON.stringify([base]));
 ctx.EMO_META=Object.fromEntries(model.labels.map(e=>[e,{color:'#333'}]));
 ctx.generateLocalChatbotReply=()=>({reply:'測試回覆'});ctx.whoNow=()=>'同學甲';
 ctx.ClassroomCloud={uploadRecord:(kind,record)=>uploads.push({kind,record})};
 ctx.performance={now:()=>1000};
 vm.runInContext(html.slice(html.indexOf('const PAUSE_MS ='),html.indexOf('function renderTypedTurnEmoAndReply(')),ctx);
 vm.runInContext(html.slice(html.indexOf('function renderTypedTurnEmoAndReply('),html.indexOf('async function handleTextOnlySend(')),ctx);
 const line={textContent:''},self={value:''},status={textContent:''};
 const buttons=['fits','differs','unsure'].map(value=>({dataset:{emotionFeedback:value},pressed:false,setAttribute(k,v){if(k==='aria-pressed')this.pressed=v==='true';}}));
 const card={innerHTML:'',querySelector(s){
  if(s==='[data-community-eligibility]')return line;
  if(s==='[data-confirmed-emotion]')return self;
  if(s==='[data-feedback-status]')return status;
  if(s.includes('aria-pressed'))return buttons.find(b=>b.pressed);
 },querySelectorAll:()=>buttons};
 const rules=Object.fromEntries(model.labels.map(e=>[e,e==='平靜自然'?100:0]));
 const turn={modality:'typing',cardEl:card,replyEl:{querySelector:()=>({})},rec:{uid:'live-bot',identity:{participantId:trainingId('anonymous')},text:'今天謝謝同學幫忙',metrics:{...metric,preLatency:1234,maxPauseMs:2400}},analysis:{rhythmProbs:rules,rel:{hasValidDwell:true,relSpd:1,relDw:1}}};
 ctx.renderTypedTurnEmoAndReply(turn);assert.deepEqual(plain(turn.analysis.rhythmProbs),rules);
 assert.match(line.textContent,/不會拿去教小聆/);assert.match(card.innerHTML,/<details class="layout-turn community-comparison">/);
 ctx.activeTypingCommunityModel=model.build(syntheticUsers()).model;
 ctx.renderTypedTurnEmoAndReply(turn);
 assert.deepEqual(plain(turn.analysis.rhythmProbs),model.predict(ctx.activeTypingCommunityModel,turn.rec.metrics,metric).probs);
 assert.deepEqual(plain(turn.analysis.handwrittenProbs),rules);
 self.value='平靜自然';self.onchange();assert.match(line.textContent,/不會拿去教小聆/);
 buttons[2].onclick();assert.match(line.textContent,/不會拿去教小聆/);
 buttons[0].onclick();assert.match(line.textContent,/不會拿去教小聆/);
 assert.equal(uploads.length,3);assert(uploads.every(x=>x.kind==='typing'&&x.record.uid==='live-bot'));
 const saved=JSON.parse(storage.get('bot-measurements-v1'));assert.equal(saved.length,1);
 assert.match(card.innerHTML,/起手 1.23 秒/);
 for(const r of [saved[0],...uploads.map(x=>x.record)]) {assert.equal(r.preLatency,1234);assert.equal(r.maxPauseMs,2400);}
 assert.equal(saved[0].msPerChar,300);assert.equal(saved[0].modelVersion,ctx.activeTypingCommunityModel.version);
 assert.equal(saved[0].confirmedEmotion,'平靜自然');
 // 個人基準失效後回到原規則；右欄明確提示，不補比例。
 storage.delete('keystroke-emotion-lab-v2');ctx.renderTypedTurnEmoAndReply(turn);
 assert.deepEqual(plain(turn.analysis.rhythmProbs),rules);assert.match(line.textContent,/不會拿去教小聆/);
});
test('③ 實際送出與校正：未選先不送出，評完顯示狀態並等待下一步；小結按最終基準計數',()=>{
 const {stationHarness}=require('./typing-station-dom.cjs');
 const h=stationHarness(),{ctx,$}=h;
 ctx.realRows.push({...base,id:'B-1'});
 h.submit({id:'B-2',g:'B',emo:'平靜基準',target:'同學我們明天見'});
 assert.equal(h.uploads.length,0);assert.equal(ctx.realRows.length,1);assert.equal(ctx.simSessionRecords.length,0);
 h.key('1');
 assert.match(h.lines[0].textContent,/✓ 這筆符合採用條件，可用來建立共同準則/);
 assert.equal(ctx.simIndex,0);assert(!ctx.continued);
 assert.equal(h.uploads.length,1);assert.equal(h.uploads[0].immersion,3);
 $('typingContinueBtn').onclick();assert.equal(ctx.simIndex,1);assert(ctx.continued);
 ctx.finishSimulation();assert.match($('simDone').innerHTML,/這一輪 1 筆符合採用條件/);
 assert.doesNotMatch($('simDone').innerHTML,/<progress|<canvas/);
});
test('首次重建被鎖或節流時，打字統計未取得就不回傳零筆假進度',()=>{
 const h=service(syntheticUsers(),{COMMUNITY_DIRTY:'',COMMUNITY_REVIEW_AT:String(Date.now())});
 const r=h.ctx.communityModelResponse_();assert.equal(r.typing.status,null);assert.deepEqual(h.reads.filter(name=>name!=='成績快照'),[]);
 const progress=uiHarness().ctx.TypingCommunityUI.progress(r.typing,null,true);
 assert.equal(progress.online,false);assert.doesNotMatch(progress.summary,/\d/);
});
test('劇本心情全部依同一份 EMO_MAP 對到五類；B 以外的平靜也須個人基準',()=>{
 for(const [emo,label] of Object.entries(model.EMO_MAP)) {
  const r={...station,emo};const review=model.build([base,r]);
  assert.equal(review.counts[label],1);assert.equal(review.usableSamples,1);
 }
 const r={...station,emo:'平靜基準'};assert.equal(model.build([r]).usableSamples,0);
});
