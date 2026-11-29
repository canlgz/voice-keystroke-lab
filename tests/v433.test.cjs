const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Progress = require('../共用.js');
const Correction = require('../語音校正.js');
const CalibrationFlow = require('../聲音校準流程.js');
const ChatFlow = require('../話中有話流程.js');
const {correctionDOM} = require('./correction-dom.cjs');
const {stationHarness} = require('./typing-station-dom.cjs');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const extract = (file,name) => read(file).match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
const plain = x => JSON.parse(JSON.stringify(x));
const row = extra => ({uid:'r',participantId:'p',roundNo:1,inputMode:'microphone',emotionFeedback:'fits',...extra});
const requiredVoice = () => Progress.voiceRequirements.flatMap(s => s.emotions.map(e => row({uid:s.sceneId+e,sceneId:s.sceneId,intendedEmo:e})));
const requiredTyping = () => Progress.typingTrials.map(trialId => row({uid:trialId,trialId,g:trialId.startsWith('B')?'B':'R',inputMode:'typing'}));
const requiredProsody = () => ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'].map(selfIntent => row({uid:selfIntent,selfIntent}));

test('v4.33 sampleIdentity 解析輪次，participantId 與既有儲存鍵不因輪次改變', () => {
  const data=new Map(),ctx={document:{addEventListener(){}},localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},sessionStorage:{getItem:()=> 'session'}};
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],ctx);
  const one=ctx.VoiceCore.sampleIdentity('同學-23A'), two=ctx.VoiceCore.sampleIdentity('同學-23A#R2');
  assert.equal(one.roundNo,1);assert.equal(two.roundNo,2);assert.equal(one.participantId,two.participantId);
  assert.equal(ctx.VoiceCore.sampleIdentity('同學-23A#r12 ').roundNo,12);
  assert.deepEqual([...data.keys()],['emotion-user-v1:同學-23A']);
  for(const file of ['語調情緒解析室.html','index.html','打字語氣測試.html']) assert.match(read(file),/\.\.\.VoiceCore.sampleIdentity\(/);
  assert.match(read('情緒對話機器人.html'),/r.identity \|\|= VoiceCore.sampleIdentity/);
  assert.match(read('情緒對話機器人.html'),/const record = \{\.\.\.r.identity/);
});

test('v4.33 ①不同目標語氣計數；內部名稱相容，重錄／未校正／示範／上傳／別人別輪不加分', () => {
  const good=row({selfIntent:'喜悅興奮'});
  const invalid=[{emotionFeedback:''},{isPreset:true},{isDemo:true},{inputMode:'upload'},{participantId:'other'},{roundNo:2},{participantId:undefined}].map((extra,i)=>({...good,uid:'bad'+i,selfIntent:'平靜自然',...extra}));
  const result=Progress.summarize({prosody:[good,{...good,uid:'repeat'},...invalid],participantId:'p',roundNo:1,pendingUids:['r','repeat','bad0','bad1','bad3','bad4']});
  assert.equal(result.prosody.done,1);assert.equal(result.prosody.total,5);
  assert.equal(result.prosody.pending,3); // 含尚未校正、正在補送的現場錄音。
  assert.deepEqual(result.prosody.missing,['平靜自然','冷淡嘲諷','激動生氣','放棄委屈']);
  assert.equal(result.complete,false);
});

test('v4.33 ②確切六組；只算這一輪已校正的不同現場組合，小聆與自由情境不算', () => {
  assert.deepEqual(Progress.voiceRequirements.map(s=>[s.sceneId,s.emotions]),[['S1',['冷淡嘲諷','真心開心']],['S2',['激動生氣','真心開心']],['S3',['放棄委屈','平靜自然']]]);
  const good=requiredVoice();
  const result=Progress.summarize({voice:[...good,...good.map(r=>({...r,uid:r.uid+'repeat'})),row({sceneId:'bot',intendedEmo:'真心開心'}),row({sceneId:'S4',intendedEmo:'平靜自然'})],participantId:'p'});
  assert.equal(result.voice.done,6);assert.equal(result.voice.total,6);assert.deepEqual(result.voice.missing,[]);
  const incomplete=Progress.summarize({voice:[good[0],{...good[1],emotionFeedback:''},{...good[2],roundNo:2},{...good[3],participantId:'other'},{...good[4],isPreset:true},{...good[5],inputMode:'upload'}],participantId:'p'});
  assert.equal(incomplete.voice.done,1);assert(incomplete.voice.missing.includes('社團情境的激動生氣'));
});

test('v4.33 ③只算不同已校正 trialId，缺 g 的自由打字與示範不算；11 回合與實際劇本一致', () => {
  const ctx={};vm.createContext(ctx);const html=read('打字語氣測試.html');
  const turns=vm.runInContext(html.slice(html.indexOf('const SCRIPTS ='),html.indexOf('const FEATURES ='))+';ALL_TURNS.map(t=>t.id)',ctx);
  assert.deepEqual([...turns].sort(),[...Progress.typingTrials].sort());
  const good=requiredTyping();
  const result=Progress.summarize({typing:[good[0],{...good[0],uid:'repeat'},...good.slice(1).map(r=>({...r,emotionFeedback:''})),row({trialId:'E-1'}),row({trialId:'E-2',g:'R',isDemo:true})],participantId:'p'});
  assert.equal(result.typing.done,1);assert.equal(result.typing.total,11);
  assert.equal(result.typing.missing.length,10);
});

test('v4.33 舊紀錄缺輪次視為1；缺匿名代碼不猜、不改原資料', () => {
  const old=row({roundNo:undefined,selfIntent:'真心開心'}), before=JSON.stringify(old);
  assert.equal(Progress.summarize({prosody:[old],participantId:'p'}).prosody.done,1);
  assert.equal(Progress.summarize({prosody:[old],participantId:'p',roundNo:2}).prosody.done,0);
  assert.equal(JSON.stringify(old),before);assert.equal(old.roundNo,undefined);
  assert.equal(Progress.summarize({prosody:[{...old,participantId:undefined}],participantId:undefined}).prosody.done,0);
});

test('v4.33 三站做完且所有本站待送筆數歸零才 complete；重錄待送仍需送達', () => {
  const data={prosody:requiredProsody(),voice:requiredVoice(),typing:requiredTyping(),participantId:'p'};
  assert.equal(Progress.summarize(data).complete,true);
  const pendingUids=[data.prosody[0].uid,data.voice[0].uid,data.typing[0].uid,'unrelated'];
  const pending=Progress.summarize({...data,pendingUids});
  assert.equal(pending.complete,false);for(const station of ['prosody','voice','typing'])assert.equal(pending[station].pending,1);
  data.voice.push({...data.voice[0],uid:'duplicate'});
  assert.equal(Progress.summarize({...data,pendingUids:['duplicate']}).complete,false);
  data.typing.pop();assert.equal(Progress.summarize(data).complete,false);
});

test('v4.33 calcMatchRatio 使用最長共同子序列，照打與去空白為1、倒打低於80%、漏兩字仍達標', () => {
  const ctx={};vm.createContext(ctx);vm.runInContext(extract('打字語氣測試.html','calcMatchRatio'),ctx);
  const target='今天下午三點在教室門口集合。';
  assert.equal(ctx.calcMatchRatio(target,target),1);assert.equal(ctx.calcMatchRatio(target,'今天 下午 三點 在教室 門口 集合。'),1);
  assert(ctx.calcMatchRatio(target,[...target].reverse().join(''))<.8);
  assert(ctx.calcMatchRatio(target,'今天下午在教室門口集合。')>=.8);
  assert.equal(ctx.calcMatchRatio('',''),1);assert.equal(ctx.calcMatchRatio('','有字'),0);
});

for(const feedback of ['fits','differs','unsure'])test(`v4.33 語音校正卡 ${feedback} 之後才顯示機器答案；打字保持不揭露`, () => {
  const machine={label:'平靜自然'};
  assert.doesNotMatch(Correction.render(machine,{uid:'x'},'真心開心'),/機器聽起來/);
  const corrected={uid:'x',emotionFeedback:feedback,confirmedEmotion:'真心開心'};
  assert.match(Correction.render(machine,corrected,'真心開心'),/機器聽起來：平靜自然/);
  for(const record of [{uid:'x'},corrected])assert.doesNotMatch(Correction.render(machine,record,'真心開心',{mode:'typing'}),/機器聽起來/);
});

test('v4.33 ①校正回呼只為首次盲校正新增 labelBlind；重繪已校正舊紀錄不補', () => {
  const dom=correctionDOM('真心開心');let submit;
  const ctx={CalibrationFlow,renderVoiceAssessment:()=>'',voiceTargetEmotion:x=>x,
    $:()=>({...dom.card,querySelector:s=>s==='.va-title'?{remove(){}}:s==='.va-result'?{}:dom.card.querySelector(s)}),
    bindVoiceAssessment:(_,fn)=>submit=fn,saveRecords(){},ClassroomCloud:{uploadRecord(){}},dispatchLab(){},renderHistList(){},renderLabConclusion(){},getRunBlended(){},updateLabContribution(){}};
  vm.createContext(ctx);vm.runInContext(extract('語調情緒解析室.html','renderLabAssessment'),ctx);
  const fresh=row({emotionFeedback:undefined,selfIntent:'真心開心',runs:[{}]});
  ctx.renderLabAssessment(fresh,{});assert.equal(fresh.labelBlind,undefined);
  submit('fits','真心開心');assert.equal(fresh.labelBlind,true);
  const old={...fresh,labelBlind:undefined};ctx.renderLabAssessment(old,{});submit('unsure','');assert.equal(old.labelBlind,undefined);
});

test('v4.33 ①歷史清單與②分析入口在校正前不透露標籤、百分比或回覆', () => {
  const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
  const record=row({selfIntent:'真心開心',sourceName:'現場錄音',acoustics:{},runs:[{topEmo:'機器私密結果',emotions:{機器私密結果:73}}],emotionFeedback:undefined});
  const ctx={$,records:[record],labWho:()=> '同學-23A',recordOriginCounts:()=>({}),recordOrigin:()=> 'mine',recordOriginChip:()=>'',voiceTargetEmotion:x=>x,recordTimeText:()=>'',esc:String,labEsc:String,activeUid:null,EMO10_COLOR:{},CalibrationFlow};
  vm.createContext(ctx);vm.runInContext(extract('語調情緒解析室.html','renderHistList'),ctx);
  ctx.renderHistList();assert.doesNotMatch($('histList').innerHTML,/機器私密結果|73%/);
  record.emotionFeedback='unsure';ctx.renderHistList();assert.match($('histList').innerHTML,/機器私密結果 73%/);
  const uncorrected={...record,emotionFeedback:undefined};assert.equal(ChatFlow.analysis(uncorrected),'');
  const admin={ChatFlow,$,inspectedUid:null};vm.createContext(admin);vm.runInContext(extract('index.html','inspectRecord'),admin);
  admin.inspectRecord(uncorrected);assert.match($('inspector').textContent,/完成這筆錄音的自己校正/);
});

test('v4.33 接續取這位同學本輪已校正的不同 trialId，第一個缺項為起點，全部完成 index=11', () => {
  const rows=requiredTyping();
  const initial=Progress.resumeTyping({typing:[rows[0],{...rows[1],emotionFeedback:''},{...rows[2],roundNo:2},{...rows[3],participantId:'other'}],participantId:'p'});
  assert.equal(initial.index,1);assert.equal(initial.records.filter(Boolean).length,1);
  const full=Progress.resumeTyping({typing:[...rows,{...rows[0],uid:'retry'}],participantId:'p'});
  assert.equal(full.index,11);assert.equal(full.records[0].uid,'retry');
  assert.equal(Progress.resumeTyping({typing:rows,participantId:'p',roundNo:2}).index,0);
  const order=Progress.typingTrials.slice().reverse();
  const reordered=Progress.resumeTyping({typing:rows,participantId:'p',trialIds:order});assert.deepEqual(reordered.records.map(r=>r.trialId),order);
});

test('v4.33 隨機情境順序在當輪保存，重開頁維持順序；別輪獨立', () => {
  const data=new Map(),ctx={localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}};
  vm.createContext(ctx);vm.runInContext(extract('打字語氣測試.html','typingRoundOrder'),ctx);
  const queue=Progress.typingTrials.map(id=>({turn:{id}}));
  assert.deepEqual(plain(ctx.typingRoundOrder({participantId:'p',roundNo:1},queue)),queue);
  assert.deepEqual(plain(ctx.typingRoundOrder({participantId:'p',roundNo:1},queue.slice().reverse())),queue);
  assert.deepEqual(plain(ctx.typingRoundOrder({participantId:'p',roundNo:2},queue.slice().reverse())),queue.slice().reverse());
});

// 沿用既有真實佇列的假 IndexedDB／假 HTTP 測試器，所有請求都在記憶體內回答。
function queueHarness(options) {
  const ctx={vm,read,copy:plain,assert,queueMicrotask,URLSearchParams};vm.createContext(ctx);
  vm.runInContext(extract('tests/v418.test.cjs','cloudHarness'),ctx);
  return ctx.cloudHarness(options);
}

test('v4.33 IndexedDB 恢復後才回傳 pending uid，成功送達才移除', async () => {
  const saved=[{uid:'restore',branch:'voice',record:{uid:'restore'},endpoint:'https://collector.invalid',revision:1,options:{}}];
  const h=queueHarness({saved});
  assert.deepEqual(plain(await h.cloud.getPendingUids()),['restore']);
  await h.online();assert.deepEqual(plain(await h.cloud.getPendingUids()),[]);
});

test('v4.33 換課程後重送最外層仍用紀錄原課程；舊紀錄沒課程才用目前課程', async () => {
  const h=queueHarness();h.reply=async()=>{throw Error('offline');};
  await h.cloud.uploadRecord('voice',{uid:'original',classCode:'原課程'});
  h.cloud.setClassCode('新課程');
  h.reply=async()=>({ok:true,text:async()=>'{"ok":true}'});await h.online();
  assert.equal(h.posts.at(-1).classCode,'原課程');assert.equal(h.posts.at(-1).record.classCode,'原課程');
  await h.cloud.uploadRecord('typing',{uid:'legacy'});
  assert.equal(h.posts.at(-1).classCode,'新課程');assert.equal(h.posts.at(-1).record.classCode,'新課程');
});

test('v4.33 ②校正回呼首次才標 labelBlind，已校正舊紀錄重新編輯不補標', () => {
  const nodes=new Map(), node=s=>{
    if(!nodes.has(s))nodes.set(s,{value:'',textContent:'',style:{},dataset:{},setAttribute(){},focus(){},querySelector:node,querySelectorAll:()=>[]});return nodes.get(s);
  };
  const dom=correctionDOM('真心開心');nodes.set('[data-voice-correction]',dom.card);
  const ctx={document:{addEventListener(){}},VoiceCorrection:Correction};ctx.window=ctx;vm.createContext(ctx);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],ctx);
  const b={available:true,topEmo:'平靜自然',probs:{},vocTopEmo:'平靜自然',hasLexical:false};
  Object.assign(ctx,{MACHINE_INITIAL_WEIGHT:65,getRecordBlended:()=>b,ChatFlow,CalibrationFlow,saveRecords(){},scheduleSaveRecords(){},ClassroomCloud:{uploadRecord(){}},syncPromptCorrection(){},focusChatStage(){}});
  // 完成後的完整分析由既有 v4.15 動態測試涵蓋；此處固定留在校正卡，以隔離標記寫入。
  ctx.ChatFlow={...ChatFlow,canAnalyze:()=>false};
  vm.runInContext(extract('index.html','mountChatTurn'),ctx);
  const rec=row({intendedEmo:'真心開心',emotionFeedback:undefined});
  const apply=ctx.mountChatTurn({innerHTML:'',querySelector:node},rec,{});apply();
  assert.equal(rec.labelBlind,undefined);dom.buttons[0].onclick();assert.equal(rec.labelBlind,true);
  const old=row({intendedEmo:'真心開心',confirmedEmotion:'真心開心'});
  ctx.mountChatTurn({innerHTML:'',querySelector:node},old,{})();dom.buttons[2].onclick();assert.equal(old.labelBlind,undefined);
});

test('v4.33 ③接續後仍能重打校準並取代當輪列，完整回合後只開分析', () => {
  const h=stationHarness(),ctx=h.ctx;
  ctx.simQueue=Array.from({length:11},()=>({}));
  const record={...requiredTyping()[0],participantId:'anonymous',emotionFeedback:'unsure',meanDwell:90,msPerChar:300};
  ctx.realRows=[record];ctx.simSessionRecords=[record];
  ctx.openReplyInput=()=>ctx.retryOpened=true;
  ctx.showTypingSavedTurn(record,{id:'B-1',g:'B'},{name:'校準'});
  assert.match(h.$('replyDock').innerHTML,/重打這一回合校準/);
  h.$('typingRetryBtn').onclick();assert.equal(ctx.retryOpened,true);
  assert.equal(ctx.typingRoundComplete(),false);
});

test('v4.33 狀態列讀三站本機鍵、送達事件即時更新、保留收合與沿用換人入口', async () => {
  const listeners=new Map(),nodes={summary:{},'[data-round-stations]':{},'[data-round-change]':{}};
  const host={open:false,innerHTML:'',querySelector:s=>nodes[s]};
  let who='同學-23A',enabled=true,pending=['p1'],changed=0;
  const data=new Map([['voice-prosody-lab-v1',JSON.stringify([row({uid:'p1',selfIntent:'真心開心'})])]]);
  const ctx={document:{getElementById:()=>host},localStorage:{getItem:k=>data.get(k)},RoundProgress:Progress,esc:x=>String(x).replace(/</g,'&lt;'),
    VoiceCore:{sampleIdentity:()=>({participantId:who==='同學-23A'?'p':'new',roundNo:1})},
    ClassroomCloud:{getPendingUids:async()=>pending,isCloudEnabled:()=>enabled},addEventListener:(type,fn)=>listeners.set(type,fn)};
  ctx.window=ctx;vm.createContext(ctx);const source=read('共用.js');vm.runInContext(source.slice(source.indexOf('// 狀態列只讀')),ctx);
  ctx.RoundProgressUI.mount({station:'voice',who:()=>who,changePerson:()=>{changed++;who='同學-99B';}});
  await ctx.RoundProgressUI.refresh();assert.equal(host.open,false);
  assert.match(nodes.summary.textContent,/同學-23A・第 1 輪｜① 1\/5 ② 0\/6 ③ 0\/11｜1 筆還沒送到雲端/);
  assert.match(nodes['[data-round-stations]'].innerHTML,/<strong>② 話中有話<\/strong>/);
  assert.equal((nodes['[data-round-stations]'].innerHTML.match(/<a href=/g)||[]).length,2);
  host.open=true;pending=[];await listeners.get('classroom-upload-state')();
  assert.equal(host.open,true);assert.match(nodes.summary.textContent,/都已送到雲端/);
  enabled=false;await ctx.RoundProgressUI.refresh();assert.match(nodes.summary.textContent,/只存在這台裝置/);
  nodes['[data-round-change]'].onclick();await ctx.RoundProgressUI.refresh();assert.equal(changed,1);
  assert.match(nodes.summary.textContent,/同學-99B・第 1 輪｜① 0\/5/);
  for(const file of ['語調情緒解析室.html','index.html','打字語氣測試.html'])assert.match(read(file),/<details id="roundProgress"[^>]*><\/details>/);
  assert.doesNotMatch(read('情緒對話機器人.html'),/id="roundProgress"/);
});

test('v4.33 startSimulation 接續第一個缺項；全部已完成交給完成頁；失敗校準保留重打選擇', () => {
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{hidden:false,innerHTML:'',prepend(n){this.notice=n;}});return elements.get(id);};
  $('scriptPickSel').value='full';
  const queue=Progress.typingTrials.map(id=>({turn:{id,g:id.startsWith('B')?'B':'R'},sc:{}}));
  const rows=requiredTyping().map(r=>({...r,confirmedEmotion:'平靜自然'}));
  const ctx={$,whoNow:()=>'同學-23A',document:{createElement:()=>({setAttribute(){}})},RoundProgress:Progress,
    VoiceCore:{sampleIdentity:()=>({participantId:'p',roundNo:1})},realRows:rows.slice(0,2),clearSimTimers(){},
    buildSimQueue:()=>queue,typingRoundOrder:(_,q)=>q,renderSideSimState(){},runCurrentTurn(){if(ctx.simIndex===11)ctx.finished=true;},
    TypingCommunityModel:{baselineFor:([r])=>r.emotionFeedback==='fits'?{}:null},showTypingSavedTurn:r=>ctx.retry=r};
  vm.createContext(ctx);vm.runInContext(extract('打字語氣測試.html','startSimulation'),ctx);
  ctx.startSimulation();assert.equal(ctx.simIndex,2);assert.match($('chatFeed').notice.textContent,/已接續到第 3 回合（前面 2 回合已存檔）/);
  ctx.realRows=rows;ctx.startSimulation();assert.equal(ctx.finished,true);assert.equal(ctx.simIndex,11);
  ctx.realRows=[{...rows[0],emotionFeedback:'unsure'}];ctx.startSimulation();assert.equal(ctx.simIndex,0);assert.equal(ctx.retry.uid,'B-1');
});

test('v4.33 ③換人與換輪會清掉未完成輸入，重新顯示開始頁', () => {
  const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
  const ctx={$,clearSimTimers(){ctx.cleared=true;},simQueue:[{}],simSessionRecords:[{}],simIndex:4,activeTrial:{}};
  vm.createContext(ctx);vm.runInContext(extract('打字語氣測試.html','resetTypingRun'),ctx);ctx.resetTypingRun();
  assert.equal(ctx.cleared,true);assert.equal(ctx.activeTrial,null);assert.equal(ctx.simIndex,0);
  assert.equal(ctx.simQueue.length,0);assert.equal(ctx.simSessionRecords.length,0);
  assert.equal($('simSetup').hidden,false);assert.equal($('simChat').hidden,true);assert.equal($('simDone').hidden,true);
});
