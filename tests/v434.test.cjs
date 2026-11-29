const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const V=require('../共同模型.js'),T=require('../打字共同模型.js'),P=require('../共用.js');
const {trainingId}=require('./model-fixtures.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const plain=x=>JSON.parse(JSON.stringify(x));
const gas=read('雲端收集器_AppsScript.gs');
const ids=Array.from({length:1000},(_,i)=>'v434-person-'+i);
const holdIds=ids.filter(V.isHoldout),trainIds=ids.filter(id=>!V.isHoldout(id));
const metric={keyCount:20,charCount:10,msPerChar:300,meanDwell:90,rhythmCV:25,pausePer10:.2,delRatio:2};
function fixture(M,people=trainIds.slice(0,10),classCode='1203-真人A') {
 return people.flatMap((participantId,u)=>{
  const common={participantId,classCode,who:'同學甲',emotionFeedback:'fits',timestamp:new Date(1e12+u*1000).toISOString()};
  if(M===V) return V.labels.map((confirmedEmotion,i)=>({...common,uid:participantId+'-v'+i,inputMode:'microphone',confirmedEmotion,
   personalBaseline:{featureVersion:'prosody-v2',meanF0:170,sylPerSec:4},
   acoustics:{featureVersion:'prosody-v2',meanF0:170*2**((i-2)*3/12),sylPerSec:2+i,semitones:2+i*4,tailSt:-4+i*2,pauseCount:i,speechSpanSec:5,envCv:.2+i*.2,rawMeanDb:-20,voicedFraction:.7,clippedFraction:0}}));
  const b={...common,...metric,uid:participantId+'-base',g:'B',emo:'平靜基準',matchRatio:1,confirmedEmotion:'平靜自然'};
  return [b,...T.labels.map((confirmedEmotion,i)=>({...common,...metric,uid:participantId+'-t'+i,confirmedEmotion,
   msPerChar:300*Math.exp((i-1)*.6),meanDwell:90*Math.exp((i-1)*.35),rhythmCV:25+i*30,pausePer10:.2+i*1.5,delRatio:2+i*12}))];
 });
}
function uiCore() {
 const c={document:{addEventListener(){}},navigator:{},CommunityModel:V,TypingCommunityModel:T};c.window=c;
 vm.createContext(c);vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],c);return c;
}
function service(branches={},initial={},failSnapshot=false) {
 const props=new Map(Object.entries({COMMUNITY_DIRTY:'1',SHEET_TABS_VERSION:'2',TIME_COLUMN_VERSION:'tw-1',...initial}));
 let now=Date.parse('2026-11-29T00:00:00Z'),released=0,activeSheet;
 class Clock extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const sheets=new Map(),moves=[];
 const sheet=(name,rows)=>({rows,getName:()=>name,getLastRow:()=>rows.length,getDataRange:()=>({getValues:()=>rows}),appendRow:r=>rows.push(plain(r))});
 const names={prosody:'① 聲音校準室',voice:'② 話中有話（含④小聆語音）',typing:'③ 打字節奏站（含④小聆打字）'};
 for(const [branch,name] of Object.entries(names)) sheets.set(name,sheet(name,[['課堂代碼','完整紀錄'],...(branches[branch]||[]).map(r=>[r.classCode||'',JSON.stringify(r)])]));
 const ss={getSheetByName:n=>sheets.get(n),getSheets:()=>[...sheets.values()],insertSheet:n=>{
   if(failSnapshot)throw Error('snapshot unavailable');const s=sheet(n,[]);sheets.set(n,s);return s;
  },setActiveSheet:s=>{activeSheet=s;},moveActiveSheet:n=>moves.push([activeSheet.getName(),n])};
 const ctx={Date:Clock,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.has(k)?props.get(k):null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  SpreadsheetApp:{openById:()=>ss},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>released++})},
  Utilities:{formatDate:(d,tz,format)=>{assert.equal(tz,'Asia/Taipei');assert.equal(format,'yyyy-MM-dd HH:mm:ss');return new Date(d.getTime()+8*3600000).toISOString().slice(0,19).replace('T',' ');}},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})}};
 vm.createContext(ctx);vm.runInContext(gas,ctx);
 return {ctx,props,sheets,ss,moves,get:p=>JSON.parse(ctx.doGet({parameter:p}).text),advance:ms=>{now+=ms;},review:()=>{props.set('COMMUNITY_DIRTY','1');props.delete('COMMUNITY_REVIEW_AT');return ctx.communityModelResponse_();},released:()=>released,
  replace:(branch,records)=>{const rows=sheets.get(names[branch]).rows;rows.splice(1,rows.length,...records.map(r=>[r.classCode||'',JSON.stringify(r)]));}};
}
test('isSimulated 也認代稱前綴：課程代碼不是 AI模擬 開頭、代稱是的也算模擬',()=>{
 const c={};vm.createContext(c);vm.runInContext(gas,c);
 for(const M of [V,T,c.CommunityModel,c.TypingCommunityModel]){
  assert(M.isSimulated({classCode:'claude與codex模擬30位測試者',who:'AI模擬07'}));
  assert(M.isSimulated({classCode:'codex模擬10位測試者',who:' AI模擬03#R2'}));
  assert.equal(M.isSimulated({classCode:'1203-真人A',who:'同學甲'}),false);
  assert.equal(M.isSimulated({classCode:'1203-真人A',who:'真人AI模擬'}),false);
  assert.equal(M.holdoutOf({participantId:'u-x',classCode:'codex模擬10位測試者',who:'AI模擬01'}),false);
 }
});
test('v4.34 isSimulated 認課程前綴；isHoldout FNV-1a 決定性、約20%、瀏覽器與 GS 相同',()=>{
 assert(V.isSimulated({classCode:'AI模擬30位測試者'}));assert(V.isSimulated({classCode:' AI模擬-測試 '}));
 for(const r of [{},{classCode:'真人AI模擬'},{classCode:'1203-真人A'},null])assert.equal(V.isSimulated(r),false);
 assert.equal(V.isHoldout(''),false);assert.equal(V.isHoldout(null),false);
 assert(holdIds.length>=150&&holdIds.length<=250,holdIds.length);
 const c={};vm.createContext(c);vm.runInContext(gas,c);
 for(const id of [...ids,'同學😀-乙']) {
  let h=2166136261;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619)>>>0;
  assert.equal(V.isHoldout(id),h%5===0);assert.equal(V.isHoldout(id),V.isHoldout(id));
  assert.equal(T.isHoldout(id),V.isHoldout(id));assert.equal(c.CommunityModel.isHoldout(id),V.isHoldout(id));assert.equal(c.TypingCommunityModel.isHoldout(id),V.isHoldout(id));
 }
 assert.equal(V.holdoutOf({participantId:holdIds[0],classCode:'AI模擬30位測試者'}),false);
});
for(const M of [V,T]) {
 test(`v4.34 ${M.schema} 考卷完全隔離；改考卷不影響中心、尺度、訓練人數、留一驗證與足跡`,()=>{
  const train=fixture(M),exam=fixture(M,holdIds.slice(0,3));
  const built=M.build([...train,...exam]),training=M.build(train);
  assert.equal(built.passed,true);assert.equal(built.users,10);assert.equal(built.usableSamples,50);
  assert.deepEqual(built.model.centroids,training.model.centroids);assert.deepEqual(built.model.scale,training.model.scale);
  assert.equal(built.macroF1,training.macroF1);assert.deepEqual(built.recall,training.recall);
  assert.equal(built.holdout.users,3);assert.equal(built.holdout.samples,15);assert.equal(built.holdout.macroF1,1);
  assert.deepEqual(built.holdout,M.evaluate(built.model,[...train,...exam]));assert.deepEqual(built.holdout.recall,[1,1,1,1,1]);
  const altered=exam.map(r=>M===V?{...r,acoustics:{...r.acoustics,semitones:99}}:{...r,msPerChar:r.msPerChar*8,rhythmCV:99});
  const changed=M.build([...train,...altered]);
  assert.deepEqual(changed.model.centroids,built.model.centroids);assert.deepEqual(changed.model.scale,built.model.scale);assert.equal(changed.macroF1,built.macroF1);
  assert.deepEqual(M.footprints([...train,...exam]),M.footprints(train));
  assert.doesNotMatch(JSON.stringify(built),/participantId|v434-person|同學甲|acoustics|personalBaseline/);
 });
 test(`v4.34 ${M.schema} 空考卷／未通過回 null；合格條件與每人每類20筆上限、模擬永不當考卷`,()=>{
  const train=fixture(M),exam=fixture(M,holdIds.slice(0,2)),model=M.build(train).model;
  assert.deepEqual(Object.keys(M.evaluate(null,[])),['users','samples','macroF1','recall','counts']);
  assert.deepEqual(M.evaluate(null,[]),{users:0,samples:0,macroF1:null,recall:null,counts:Object.fromEntries(M.labels.map(l=>[l,0]))});
  assert.equal(M.evaluate(model,[]).macroF1,null);assert.equal(M.build(exam).holdout.macroF1,null);
  assert.equal(M.evaluate(null,exam).samples,10);assert.equal(M.evaluate(null,exam).macroF1,null);
  assert.equal(M.evaluate(model,exam.map(r=>({...r,emotionFeedback:'unsure'}))).samples,0);
  const many=Array.from({length:30},(_,i)=>exam.map(r=>({...r,uid:r.uid+'-copy'+i}))).flat();
  assert.equal(M.evaluate(model,many).samples,200);
  const simulated=exam.map(r=>({...r,classCode:'AI模擬30位測試者'}));
  const built=M.build([...train,...simulated]);assert.equal(built.users,12);assert.equal(built.holdout.samples,0);
  assert.equal(M.evaluate(model,simulated).users,0);
 });
 test(`v4.34 ${M.schema} 考卷計分為每位同學每種語氣等權`,()=>{
  const model=M.build(fixture(M)).model,exam=fixture(M,holdIds.slice(0,2));
  const wrong=exam.map(r=>r.participantId===holdIds[0]&&r.confirmedEmotion===M.labels[0]?{...r,confirmedEmotion:M.labels[2]}:r);
  const target=wrong.find(r=>r.participantId===holdIds[0]&&r.confirmedEmotion===M.labels[2]);
  const repeated=Array.from({length:15},(_,i)=>({...target,uid:'repeat-'+i}));
  // 此同學在嘲諷類裡對錯各半；重複整類資料，應維持相同權重與分數。
  const oneClass=wrong.filter(r=>r.participantId===holdIds[0]&&r.confirmedEmotion===M.labels[2]);
  const repeatedClass=oneClass.flatMap(r=>Array.from({length:8},(_,i)=>({...r,uid:r.uid+'-'+i})));
  assert.deepEqual(M.evaluate(model,[...wrong,...repeatedClass]).recall,M.evaluate(model,wrong).recall);
  assert.equal(M.evaluate(model,[...wrong,...repeatedClass]).macroF1,M.evaluate(model,wrong).macroF1);
  assert.notEqual(M.evaluate(model,[...wrong,...repeated]).macroF1,M.evaluate(model,wrong).macroF1);
 });
}
test('v4.34 打字考卷基準只用本人的合格平靜 B；不能向別位同學借，也不能自己比較',()=>{
 const model=T.build(fixture(T)).model,exam=fixture(T,[holdIds[0]]);
 assert.equal(T.evaluate(model,exam.filter(r=>r.g!=='B')).samples,0);
 const otherBaseline=fixture(T,[holdIds[1]]).filter(r=>r.g==='B');
 assert.equal(T.evaluate(model,[...exam.filter(r=>r.g!=='B'),...otherBaseline]).samples,0);
 assert.equal(T.evaluate(model,exam.filter(r=>r.g==='B')).samples,0);
 const badBase=exam.map(r=>r.g==='B'?{...r,emotionFeedback:'differs',confirmedEmotion:'激動生氣'}:r);
 assert.equal(T.evaluate(model,badBase).samples,0);
});
test('v4.34 distractor 共用採用條件、排除考卷與無基準、保留 N／分心之外的品質限制',()=>{
 const train=fixture(T),exam=fixture(T,[holdIds[0]]),id=trainIds[0];
 const noise=(uid,patch={})=>({...metric,uid,participantId:id,g:'N',emo:'干擾',matchRatio:1,immersion:2,...patch});
 const good=[noise('calm',{distracted:true,rhythmCV:55,pausePer10:1.7,delRatio:14}),noise('angry',{msPerChar:300*Math.exp(1.2),meanDwell:90*Math.exp(.7),rhythmCV:115,pausePer10:4.7,delRatio:38,emotionFeedback:'fits',confirmedEmotion:'平靜自然'})];
 const bad=[{pasted:true},{keyCount:7},{matchRatio:.5},{immersion:1},{emotionFeedback:'unsure'},{msPerChar:0},{participantId:trainIds[1]+'-no-base'},{participantId:holdIds[0]},{isDemo:true}].map((p,i)=>noise('bad'+i,p));
 const res=T.build([...train,...exam,...good,...bad]);assert(res.passed);
 assert.deepEqual(res.distractor,{samples:2,misread:1,rate:.5});
 assert.deepEqual(T.build([train[0],...good]).distractor,{samples:2,misread:0,rate:null});
 const html=read('打字語氣測試.html'),panel=html.slice(html.indexOf('function buildLooModelHtml('),html.indexOf('function renderDataManager('));
 assert.match(panel,/res\.distractor/);assert.doesNotMatch(panel,/M\.predict|M\.baselineFor/);
});
test('v4.34 __real__ 全部真人含無課程資料；彙總去重人數、預設全部、保留值不當課程、通行碼保護',()=>{
 const sim=fixture(T,[holdIds[0]],'AI模擬30位測試者'),real=fixture(T,[trainIds[0]],'真人A'),blank=fixture(T,[trainIds[1]],'');
 const reserved=fixture(T,[trainIds[2]],'__real__');
 const h=service({typing:[...sim,...real,...blank,...reserved]});
 assert.equal(h.get({action:'community_model'}).scope,'');
 assert.equal(h.get({action:'set_community_scope',classCode:'__real__'}).ok,false);assert(!h.props.has('COMMUNITY_SCOPE'));
 const list=h.get({action:'community_scopes',pin:'8888'});assert.deepEqual(list.real,{users:2,records:12});
 assert.equal(list.options.some(o=>o.code==='__real__'),false);
 const r=h.get({action:'set_community_scope',classCode:'__real__',pin:'8888'});
 assert.equal(r.scope,'__real__');assert.equal(r.typing.status.users,2);assert.equal(r.typing.status.usableSamples,10);assert.equal(r.typing.status.holdout.current.samples,0);
 const records=h.ctx.readCommunityRecords_(h.ss,[h.ctx.SHEET_NAMES.typing],'__real__');assert.equal(records.length,12);assert(records.every(r=>!V.isSimulated(r)));
 assert.doesNotMatch(JSON.stringify(r),/participantId|v434-person|同學甲/);
 const denied=JSON.parse(h.ctx.doPost({postData:{contents:JSON.stringify({action:'submit_typing',classCode:'__real__',record:{uid:'reserved'}})}}).text);assert.equal(denied.ok,false);
});
test('v4.34 ADMIN_PIN 指令碼屬性優先，預設僅未設定使用；公開模型不用通行碼',()=>{
 const h=service({}, {ADMIN_PIN:'teacher-code'});
 assert.equal(h.get({action:'community_scopes',pin:'8888'}).ok,false);
 assert.equal(h.get({action:'community_scopes',pin:'teacher-code'}).ok,true);
 assert.equal(h.get({action:'community_model'}).ok,true);
 h.props.set('ADMIN_PIN','');assert.equal(h.get({action:'community_scopes'}).ok,false);
 h.props.delete('ADMIN_PIN');assert.equal(h.get({action:'community_scopes',pin:'8888'}).ok,true);
 h.props.set('ADMIN_PIN','new-code');assert.equal(h.get({action:'community_scopes',pin:'teacher-code'}).ok,false);assert.equal(h.get({action:'community_scopes',pin:'new-code'}).ok,true);
 assert.doesNotMatch(read('雲端設定.js'),/ADMIN_PIN_HINT|8888/);assert.doesNotMatch(read('共用.js'),/預設 8888|ADMIN_PIN_HINT/);
 assert.match(read('共用.js'),/if \(!forcePrompt && isLocal && !isCloudEnabled\(\)\) return "8888"/);
});
for(const [M,branch,prefix] of [[V,'voice','COMMUNITY'],[T,'typing','TYPING_COMMUNITY']])test(`v4.34 ${branch} 新舊 ACTIVE 都考同一份考卷；失敗保留啟用版`,()=>{
 const train=fixture(M),exam=fixture(M,holdIds.slice(0,2)),h=service({[branch]:[...train,...exam]});
 const first=h.ctx.communityModelResponse_(),section=r=>branch==='voice'?r:r.typing;
 const active=plain(section(first).model),rotated=plain(active),old=plain(active.centroids);
 M.labels.forEach((l,i)=>rotated.centroids[l]=old[M.labels[(i+1)%5]]);
 h.props.set(prefix+'_ACTIVE',JSON.stringify(rotated));h.advance(31000);
 const now=section(h.review());
 assert.deepEqual(plain(now.status.holdout.current),M.evaluate(now.model,[...train,...exam]));
 assert.deepEqual(plain(now.status.holdout.previous),M.evaluate(rotated,[...train,...exam]));
 assert.equal(now.status.holdout.current.macroF1,1);assert.equal(now.status.holdout.previous.macroF1,0);
 assert.equal(now.status.holdout.previous.samples,now.status.holdout.current.samples);
 h.replace(branch,exam);h.advance(31000);const failed=section(h.review());assert.equal(failed.status.passed,false);assert.deepEqual(plain(failed.model),plain(now.model));
 assert.doesNotMatch(JSON.stringify(failed),/participantId|v434-person|who|typedText/);
});
test('v4.34 成績快照最右邊、台灣時間與19欄；人數／schema／範圍／超過24h才追加、模態獨立',()=>{
 const h=service({voice:fixture(V),typing:fixture(T)});h.ctx.communityModelResponse_();
 const rows=h.sheets.get('成績快照').rows;assert.equal(rows.length,3);assert.equal(rows[0].length,19);assert.equal(rows[1].length,19);
 assert.equal(rows[1][0],'2026-11-29 08:00:00');assert.deepEqual(rows.slice(1).map(r=>r[1]),['語音','打字']);
 assert.deepEqual(h.moves,[['成績快照',4]]);
 h.advance(31000);h.review();assert.equal(rows.length,3);
 h.replace('typing',fixture(T,trainIds.slice(0,11)));h.advance(31000);h.review();assert.equal(rows.length,4);assert.equal(rows.at(-1)[1],'打字');assert.equal(rows.at(-1)[6],11);
 const props=h.ctx.PropertiesService.getScriptProperties(),review=JSON.parse(h.props.get('TYPING_COMMUNITY_STATUS'));
 h.ctx.snapshotReview_(h.ss,props,'TYPING_COMMUNITY','打字','',review,null);assert.equal(rows.length,4);
 h.ctx.snapshotReview_(h.ss,props,'TYPING_COMMUNITY','打字','新範圍',review,null);assert.equal(rows.length,5);
 h.ctx.snapshotReview_(h.ss,props,'TYPING_COMMUNITY','打字','新範圍',{...review,schema:'next-schema'},null);assert.equal(rows.length,6);
 h.advance(86400000);h.ctx.snapshotReview_(h.ss,props,'TYPING_COMMUNITY','打字','新範圍',{...review,schema:'next-schema'},null);assert.equal(rows.length,6);
 h.advance(1);h.ctx.snapshotReview_(h.ss,props,'TYPING_COMMUNITY','打字','新範圍',{...review,schema:'next-schema'},null);assert.equal(rows.length,7);
 assert.doesNotMatch(JSON.stringify(rows),/participantId|v434-person|同學甲/);
});
test('v4.34 快照失敗仍回成功模型、清 dirty 與解鎖；收資料路徑仍成功',()=>{
 const h=service({typing:fixture(T)}, {}, true),r=h.get({action:'community_model'});
 assert.equal(r.ok,true);assert.equal(r.typing.status.passed,true);assert(T.accepts(r.typing.model));assert(!h.props.has('COMMUNITY_DIRTY'));assert.equal(h.released(),1);
 assert(!h.props.has('TYPING_COMMUNITY_SNAPSHOT_LAST'));
 // 真正執行 doPost，僅用記憶體替代試算表 upsert，之後繼續重算。
 let collected;h.ctx.upsertRowByUid_=(_sheet,_uid,row)=>{collected=row;};
 const post=JSON.parse(h.ctx.doPost({postData:{contents:JSON.stringify({action:'submit_typing',classCode:'真人A',record:fixture(T)[1]})}}).text);
 assert.equal(post.ok,true);assert(collected);h.advance(31000);assert.equal(h.get({action:'community_model'}).ok,true);
});
test('v4.34 卡片新舊統計與空考卷皆可讀，真人範圍不顯示保留代碼',()=>{
 const c=uiCore(),status=V.build(fixture(V)),model=status.model;
 delete status.model;const old={...status};delete old.holdout;
 assert.equal(c.VoiceCore.communityCard(old,model,V.accepts).holdoutText,'');
 assert.equal(c.VoiceCore.communityCard(status,model,V.accepts).holdoutText,'還沒有考卷同學的資料');
 const h={current:V.evaluate(model,fixture(V,holdIds.slice(0,2))),previous:{macroF1:.25}};
 const card=c.VoiceCore.communityCard({...status,holdout:h},model,V.accepts);
 assert.match(card.holdoutText,/考卷同學 2 位・10 筆：這一版 1.00（上一版 0.25）/);assert.match(card.holdoutText,/人數還少，只能參考/);
 assert.doesNotMatch(c.VoiceCore.holdoutText({users:10,samples:50,macroF1:null}),/人數還少/);
 const html=read('情緒對話機器人.html');assert.match(html,/共同模型範圍：只用真人資料/);assert.match(html,/只用真人資料（排除 AI模擬）/);assert.match(html,/card\.holdoutText/);
 const admin=read('打字語氣測試.html');assert.match(admin,/d.scope === "__real__" \? "只用真人資料"/);
 const extracted=admin.match(/function anaCloudLineHtml\(\) \{[\s\S]*?\n\}/)[0];
 const context={anaCloudCache:{ok:true,scope:'__real__',typing:{status:T.build([]),model:null}},TypingCommunityModel:T,esc:x=>x};vm.createContext(context);vm.runInContext(extracted,context);
 assert.match(context.anaCloudLineHtml(),/範圍「只用真人資料」/);assert.doesNotMatch(context.anaCloudLineHtml(),/__real__/);
});
test('v4.34 誰做完一輪沿用 RoundProgress：按課程／人／輪分組、缺round=1、只有代稱末碼',()=>{
 const id=holdIds[0],base={classCode:'真人A',participantId:id,roundNo:1,who:'同學甲',emotionFeedback:'fits',inputMode:'microphone',timestamp:'2026-11-29T02:03:04Z'};
 const prosody=V.labels.map(selfIntent=>({...base,selfIntent}));
 const voice=P.voiceRequirements.flatMap(s=>s.emotions.map(intendedEmo=>({...base,sceneId:s.sceneId,intendedEmo})));
 const typing=P.typingTrials.map(trialId=>({...base,trialId,g:trialId.startsWith('B')?'B':'R'}));
 const other=[{...base,roundNo:2,selfIntent:V.labels[0]},{...base,classCode:'真人B',roundNo:undefined,selfIntent:V.labels[0]},
  {...base,participantId:trainIds[0],selfIntent:V.labels[0]},{...base,classCode:'AI模擬30位測試者',selfIntent:V.labels[0]},
  {...base,participantId:undefined,selfIntent:V.labels[0]}];
 const rows=P.classRounds({prosody:[...prosody,...other],voice,typing},V.holdoutOf);
 assert.equal(rows.length,5);
 const complete=rows.find(r=>r.complete);assert(complete);assert.equal(complete.prosody,5);assert.equal(complete.voice,6);assert.equal(complete.typing,11);assert.equal(complete.holdout,true);assert.equal(complete.suffix,id.slice(-4));
 assert.equal(rows.find(r=>r.classCode==='AI模擬30位測試者').holdout,false);assert.equal(rows.find(r=>r.classCode==='真人B').roundNo,1);
 assert.equal(rows.find(r=>r.roundNo===2).complete,false);assert.equal(rows.find(r=>r.roundNo===2).prosody,1);
 assert.doesNotMatch(JSON.stringify(rows),/participantId|v434-person/);
});
test('v4.34 後台三站拉取需 PIN、篩選與 CSV 只用記憶體，窄版表格限定容器捲動',async()=>{
 const html=read('打字語氣測試.html'),start=html.indexOf('let roundRosterRows = []'),end=html.indexOf('$("cloudPullBtn").onclick',start),code=html.slice(start,end);
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',options:[],replaceChildren(...o){this.options=o;}});return elements.get(id);};
 const calls=[],downloads=[],record={uid:'x',participantId:holdIds[0],classCode:'真人A',who:'同學甲',timestamp:'2026-11-29T02:03:04Z',inputMode:'microphone',selfIntent:'真心開心',emotionFeedback:'fits'};
 const ctx={$,RoundProgress:P,CommunityModel:V,esc:x=>String(x),Option:function(text,value){this.text=text;this.value=value;},
  ClassroomCloud:{ensureAdminPin:()=> 'teacher',pullClassRecords:async(...args)=>{calls.push(args);return [record];}},
  localStorage:{setItem(){throw Error('must not persist');}},downloadFile:(...args)=>downloads.push(args)};
 vm.createContext(ctx);vm.runInContext(code,ctx);await $('roundRosterLoad').onclick();
 assert.deepEqual(calls.map(c=>c[0]),['prosody','voice','typing']);assert(calls.every(c=>c[1]===''&&c[2]==='teacher'));
 assert.match($('roundRosterRows').innerHTML,/同學甲/);assert.doesNotMatch($('roundRosterRows').innerHTML,/v434-person/);
 assert.match($('roundRosterRows').innerHTML,/10:03:04/);
 $('roundRosterCsv').onclick();assert.equal(downloads.length,1);assert.match(downloads[0][1],/同學甲/);assert.doesNotMatch(downloads[0][1],/participantId|v434-person/);
 $('roundRosterClass').value='沒有的課程';$('roundRosterClass').onchange();assert.equal($('roundRosterRows').innerHTML,'');assert.equal($('roundRosterCsv').disabled,true);
 ctx.ClassroomCloud.ensureAdminPin=()=>null;await $('roundRosterLoad').onclick();assert.equal(calls.length,3);assert.match($('roundRosterMsg').textContent,/取消/);
 assert.doesNotMatch(code,/saveReal\(|localStorage\.|realRows\./);assert.match(html,/\.round-roster-scroll \{[^}]*max-width:100%;[^}]*overflow-x:auto/);assert.match(html,/\.round-roster-controls \{[^}]*flex-wrap:wrap/);
});
test('v4.34 兩個 GENERATED 區塊逐字一致，四頁版本與資源一致，所有 inline JS 可解析',()=>{
 for(const [file,marker] of [['共同模型.js','COMMUNITY MODEL'],['打字共同模型.js','TYPING COMMUNITY MODEL']])assert.equal(gas.split(`// BEGIN GENERATED ${marker} — source: ${file}\n`)[1].split(`// END GENERATED ${marker}`)[0],read(file));
 for(const file of ['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html']) {
  const html=read(file);assert.match(html,/id="verPill"[^>]*>v4\.39</);
  for(const [,url] of html.matchAll(/(?:src|href)="([^"]+\.(?:css|js)(?:\?[^"]*)?)"/g))assert.match(url,/\?v=4\.39$/);
  for(const [,script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(script,{filename:file});
 }
});

test('v4.34 換範圍時不啟用或比較別範圍的舊模型，快照寫入失敗後仍可重試',()=>{
 const real=fixture(T,trainIds.slice(0,2),'真人A'),sim=fixture(T,trainIds.slice(2,12),'AI模擬30位測試者');
 const h=service({typing:[...real,...sim]});const all=h.get({action:'community_model'});assert(T.accepts(all.typing.model));
 h.props.set('TYPING_COMMUNITY_PREVIOUS_SCOPE','__real__');
 const selected=h.get({action:'set_community_scope',classCode:'__real__',pin:'8888'});
 assert.equal(selected.typing.model,null);assert.equal(selected.typing.status.holdout.previous,null);
 assert(h.props.has('TYPING_COMMUNITY_PREVIOUS'));assert(!h.props.has('TYPING_COMMUNITY_PREVIOUS_SCOPE'));
 const retry=service({typing:fixture(T)});const original=retry.ss.insertSheet;let failed=true;
 retry.ss.insertSheet=name=>{if(failed)throw Error('temporary failure');return original(name);};
 assert.equal(retry.get({action:'community_model'}).ok,true);assert.equal(retry.sheets.has('成績快照'),false);
 failed=false;retry.advance(31000);assert.equal(retry.review().ok,true);assert.equal(retry.sheets.get('成績快照').rows.length,3);
});
