// 完全離線；不呼叫 fetch、HTTP、瀏覽器或上傳函式。
const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
const ROOT=path.resolve(__dirname,'../../..'), DATA=path.join(ROOT,'資料');
const WORK=path.resolve(process.env.WORK||path.join(DATA,'codex模擬30位-work'));
if(!WORK.startsWith(DATA+path.sep))throw Error('WORK 必須在資料內，避免真人資料外流');
fs.mkdirSync(WORK,{recursive:true});
const VM=require(path.join(ROOT,'共同模型.js')),TM=require(path.join(ROOT,'打字共同模型.js'));
const {voicePass,gate:voiceGate}=require('./voice_evaluate.cjs');
const existing=path.join(WORK,'existing.json');
cp.execFileSync('python3',[path.join(__dirname,'extract_existing.py'),process.env.EXPORT_XLSX||path.join(DATA,'試算表匯出-1130晚-開始前.xlsx'),existing]);
const sheets=JSON.parse(fs.readFileSync(existing));
// 完全照 readCommunityRecords_：忽略④、舊④列、保留名稱、全部課程。
const allowed=r=>r.classCode!=='__real__'&&!(r.sceneId==='bot'||r.sourceLabel==='機器人直接實測'||String(r.uid||'').startsWith('bot_'));
const rows=prefix=>Object.entries(sheets).filter(([k])=>k.startsWith(prefix)).flatMap(([,rs])=>rs).filter(allowed);
const voice=[...rows('②'),...rows('①')],typing=rows('③');
const brief=s=>({users:s.users,samples:s.usableSamples,macroF1:s.macroF1??null,recall:s.recall??null,passed:s.passed,holdout:s.holdout,counts:s.counts});
const baseline={voice:brief(VM.build(voice)),typing:brief(TM.build(typing))};
const expected={voice:{users:33,samples:326,macroF1:.746,recall:[.842,.773,.677,.673,.724]},typing:{users:31,samples:399,macroF1:.676,recall:[.535,.849,.560,.783,.675]}};
for(const k of ['voice','typing']){
 const a=baseline[k],e=expected[k];
 if(a.users!==e.users||a.samples!==e.samples||a.macroF1.toFixed(2)!==e.macroF1.toFixed(2)||a.recall.some((x,i)=>Math.abs(x-e.recall[i])>.00051))throw Error(k+' 基準對帳失敗，禁止繼續試算');
}
const summary={scope:'全部課程',reconciled:true,labels:VM.labels,baseline,sourceHashes:Object.fromEntries(['共同模型.js','打字共同模型.js','共用.js','雲端收集器_AppsScript.gs'].map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT,f))).digest('hex')])),inputHashes:Object.fromEntries(['personas.json','lines.json','acting.json','typing_mood.cjs','typing_offline.cjs','station_metrics.cjs','prep_audio.py','offline_voice.cjs','voice_gate.json','voice_evaluate.cjs'].map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,f))).digest('hex')])),versions:[],voice:null,typing:[]};
const actingVoice=process.env.ACTING_VOICE||path.join(__dirname,'acting_voice.json');
if(fs.existsSync(actingVoice)) {
 // 搜尋自測用隔離檔；正式版的雜湊沿用 run_tester 的檔名核對方式。
 if(path.resolve(actingVoice)===path.join(__dirname,'acting_voice.json')) summary.inputHashes['acting_voice.json']=crypto.createHash('sha256').update(fs.readFileSync(actingVoice)).digest('hex');
 else summary.voiceActingHash=crypto.createHash('sha256').update(fs.readFileSync(actingVoice)).digest('hex');
}
summary.voiceGate=voiceGate;
const pass=(s,k)=>k==='voice'?voicePass(s):s.passed&&s.macroF1>=.72&&s.recall.every((x,i)=>x>=expected[k].recall[i]);
if(!process.argv.includes('--baseline-only')){
 if(!process.argv.includes('--typing-only')){
  const {loadAll}=require('./offline_voice.cjs');
  const people=loadAll(path.join(WORK,'clips'));
  summary.selftest=people.some(p=>p.selftest);
  if(people.length!==30||people.some(p=>!p.calValid||p.rows.length!==11))throw Error('缺少30位完整有效人聲；不可用假數字冒充量測。先用 --typing-only 做打字驗證');
  const newVoice=people.flatMap(p=>p.rows.map(({cl,ac})=>({uid:p.id+':'+cl.key,participantId:p.id,who:p.id,classCode:'codex模擬30位',inputMode:'microphone',emotionFeedback:cl.selfFeedback,confirmedEmotion:cl.selfLabel,acoustics:ac,personalBaseline:p.base})));
  fs.writeFileSync(path.join(WORK,'sim-voice-records.json'),JSON.stringify(newVoice));
  summary.voice={...brief(VM.build([...voice,...newVoice])),simOnly:brief(VM.build(newVoice))};summary.voice.goalPassed=pass(summary.voice,'voice');
  summary.voice.hopeReached=summary.voice.macroF1>=voiceGate.macroF1Hope;
 }
 const {simulateAll}=require('./typing_offline.cjs');
 for(let seed=0;seed<8;seed++){
  const sim=simulateAll(seed),s=brief(TM.build([...typing,...sim]));
  fs.writeFileSync(path.join(WORK,`sim-typing-seed${seed}.json`),JSON.stringify(sim));
  summary.typing.push({seed,...s,goalPassed:pass(s,'typing')});
 }
 const worst=summary.typing.reduce((a,b)=>a.macroF1<b.macroF1?a:b);
 summary.typingSummary={minimum:worst.macroF1,minimumSeed:worst.seed,mean:summary.typing.reduce((n,s)=>n+s.macroF1,0)/8,recallFloor:VM.labels.map((_,i)=>Math.min(...summary.typing.map(s=>s.recall[i]))),allPassed:summary.typing.every(s=>s.goalPassed)};
}
summary.allPassed=Boolean(!summary.selftest&&summary.voice?.goalPassed&&summary.typingSummary?.allPassed);
fs.writeFileSync(path.join(WORK,'offline-summary.json'),JSON.stringify(summary,null,2));
const file=process.argv.find(a=>a.startsWith('--snapshot='))?.slice(11);if(file){if(!/^[a-zA-Z0-9_-]+$/.test(file))throw Error('快照只可用簡單名稱');fs.writeFileSync(path.join(WORK,'offline-'+file+'.json'),JSON.stringify(summary,null,2));}
console.log(JSON.stringify(summary,null,2));
if(process.argv.includes('--require-pass')&&!summary.allPassed)process.exitCode=2;
