// ④ 現場考試；只在共同模型重算後執行。直接執行本檔會轉交同一個瀏覽器驅動。
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {sleep} from './cdp.mjs';import {dispatchEvents} from './keyboard.mjs';import offline from './typing_offline.cjs';
const EMOS=['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
const SCRIPT=['開心','平靜基準','嘲諷','生氣','猶豫無奈'];
const TEXT='好啊，這次就照你說的安排吧。';
// ④ 的起手等待只在「一直待在輸入框裡、看到小聆回覆後直接接著打」時才被採用（v4.52）。
// 已在輸入框裡：把時間表往回對齊到「可以開始打」的那一刻，讓計畫的起手等待就是 ④ 量到的起手等待。
// 還沒在輸入框裡：點進去再打；這一則 ④ 不會採用起手等待（和真人點一下才打一樣）。
export async function typeBotTrial(B,events){
 const st=await B.ev(`(()=>{const inp=document.getElementById('manualTextInp');return {focused:document.activeElement===inp,clean:typeof typingStartClean!=='undefined'&&typingStartClean===true,wait:typeof typingReadyTimes!=='undefined'?performance.now()-latestTypingReadyAt(typingReadyTimes):0}})()`);
 if(!st.focused||!st.clean){
  if(!st.focused)await B.click('#manualTextInp');
  await dispatchEvents(B,events,Date.now());return {clean:false};
 }
 const back=Math.min(st.wait,Math.max(0,events[0].t-120));
 await dispatchEvents(B,events,Date.now()-back);return {clean:true,waitedBeforeStart:Math.round(st.wait)};
}
export async function run(ctx){
 const {B,P,pid,open,ensureWho,clip,recordTake,WORK,note,DEV}=ctx;
 await open('情緒對話機器人.html');await ensureWho();
 const models=await B.ev('ClassroomCloud.fetchCommunityModel()').catch(()=>null);
 const after=process.argv.find(a=>a.startsWith('--after-rebuild='))?.slice(16);
 if(!DEV){
  if(!after||!Number.isFinite(Date.parse(after)))throw Error('④ 請提供 --after-rebuild=第一輪開始前的ISO時間；用來核對兩模型確已重算');
  const scopeWanted=process.env.BOT_SCOPE||'',minV=scopeWanted?30:63,minT=scopeWanted?30:61; // 老師把範圍切到單一課堂時，用 BOT_SCOPE 指明照那個範圍考
  if(!models?.ok||(scopeWanted!=='any'&&models.scope!==scopeWanted)||!models.status?.passed||!models.typing?.status?.passed||models.model?.validation?.users<minV||models.typing?.model?.validation?.users<minT||!(Date.parse(models.model?.version)>=Date.parse(after))||!(Date.parse(models.typing?.model?.version)>=Date.parse(after)))throw Error('④ 共同模型尚未證實加入新30位重算成功；禁止先考試');
 }
 const tag=process.env.BOT_TAG?'-'+process.env.BOT_TAG:'';
 fs.mkdirSync(path.join(WORK,'logs'),{recursive:true});const log=path.join(WORK,'logs',pid+'-bot'+tag+(DEV?'-dev':'')+'.jsonl');
 const done=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
 const isDone=(mode,target)=>done.some(r=>r.target===target&&r.mode===mode);
 const waitTurn=(before,mode)=>B.waitFor(`(()=>{const t=botTurns[${before}];return t?.modality===${JSON.stringify(mode)}&&t.rec.uid&&t.blended?t.rec.uid:null})()`,{timeout:60000,label:'④ 新對話 UID'});
 const snapshot=before=>B.ev(`(()=>{const t=botTurns[${before}];return {machine:t.blended.topEmo,probs:t.blended.probs,uncertain:!!t.blended.uncertain,reply:t.replyEl.querySelector('[data-reply-text]')?.textContent,modelVersion:t.analysis.modelVersion};})()`);
 // 回饋與存檔：目標在機器揭曉前已定，回饋只看判讀與本人目標是否一致。
 async function finish({before,uid,mode,target,shot,planned,typed}){
  await B.ev(`selectTurn(botTurns[${before}]);botTurns[${before}].cardEl.dataset.simBot=${JSON.stringify(uid)}`); // 寬螢幕一次只顯示一張分析卡：先選回這一則（等於點那則訊息），再用 turn.cardEl 找
  const scope=`[data-sim-bot="${uid}"]`;
  const feedback=shot.uncertain?'unsure':shot.machine===target?'fits':'differs';
  await B.ev(`(()=>{const s=botTurns[${before}].cardEl.querySelector('[data-confirmed-emotion]');if(!s)throw Error('④ 缺少本人標註選單');s.closest('details')?.setAttribute('open','');s.value=${JSON.stringify(target)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await B.click(`${scope} [data-emotion-feedback="${feedback}"]`);
  await B.waitFor(`botTurns[${before}].rec.emotionFeedback===${JSON.stringify(feedback)}&&botTurns[${before}].rec.confirmedEmotion===${JSON.stringify(target)}`);
  const record=await B.ev(`JSON.parse(localStorage.getItem('bot-measurements-v1')||'[]').find(r=>r.uid===${JSON.stringify(uid)})`);
  if(!record||record.sceneId!=='bot'||record.confirmedEmotion!==target||record.emotionFeedback!==feedback)throw Error('④ 回饋未寫入該筆 UID');
  const preLatencyDeltaMs=mode==='typing'&&Number.isFinite(record.preLatency)?record.preLatency-planned:null;
  if(mode==='typing'&&typed?.clean&&(preLatencyDeltaMs===null||Math.abs(preLatencyDeltaMs)>200))throw Error('④ 起手等待與時間表差距超過200ms '+JSON.stringify({planned,actual:record.preLatency,preLatencyDeltaMs,omitted:record.preLatencyOmitted}));
  ctx.checkIdentity(record.participantId);
  if(!DEV)await B.waitFor(`ClassroomCloud.getUploadState(${JSON.stringify(uid)})?.state==='sent'`,{timeout:360000,label:'④ 回饋送達'});
  const result={pid,mode,target,uid,...shot,feedback,confirmed:record.confirmedEmotion,participantId:record.participantId,preLatency:record.preLatency??null,maxPauseMs:record.maxPauseMs??null,preLatencyOmitted:record.preLatencyOmitted??null,plannedPreLatency:planned??null,preLatencyDeltaMs,startClean:typed?.clean??null,at:new Date().toISOString(),models:{voice:models?.model?.version||null,typing:models?.typing?.model?.version||null,scope:models?.scope??null}};
  fs.appendFileSync(log,JSON.stringify(result)+'\n');done.push(result);note('④ 已記錄',mode,target,uid,feedback,mode==='typing'?`起手 ${record.preLatency??'未採用'}／計畫 ${Math.round(planned)}`:'');
 }
 // 打字：五則連著打、中間不離開輸入框（像真的在聊天），全部打完才回頭逐則回饋。
 // 第一則（平靜）是點進輸入框才打，④ 不採用它的起手等待；後面四則才量得到。
 const typeOrder=['平靜自然','真心開心','冷淡嘲諷','激動生氣','放棄委屈'].filter(t=>!isDone('typing',t));
 const typedTurns=[];
 for(const target of typeOrder){
  const i=EMOS.indexOf(target),before=await B.ev('botTurns.length');
  const {ev,m}=offline.makeTrial(P,{id:'bot-'+i,emo:SCRIPT[i],target:TEXT,g:'P'},Number(process.env.SIM_SEED||0),1,0,false);
  const typed=await typeBotTrial(B,ev);await sleep(300);
  if(await B.ev('document.getElementById("manualTextInp").value')!==TEXT)throw Error('④ 打字結果與預定句子不同');
  await B.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
  await B.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  const uid=await waitTurn(before,'typing');
  // 等小聆這一則的回覆真的顯示出來，下一則的起手等待才有起點
  await B.waitFor(`typeof typingReadyTimes==='undefined'||typingReadyTimes.replyShownAt>=typingReadyTimes.clearedAt`,{timeout:60000,label:'④ 回覆顯示'}).catch(()=>{});
  typedTurns.push({before,uid,mode:'typing',target,shot:await snapshot(before),planned:m.preLatency,typed});
 }
 for(const t of typedTurns)await finish(t);
 const typingOnly=process.env.BOT_ONLY==='typing'; // 重考時只考打字，不重錄語音
 for(const target of typingOnly?[]:EMOS){
  if(isDone('voice',target))continue;
  const before=await B.ev('botTurns.length');
  const c=clip('bot_'+target);if(!c?.transcript)throw Error('④ 缺少這句已辨識的假人聲 '+target);await recordTake(c);
  const uid=await waitTurn(before,'voice');
  await finish({before,uid,mode:'voice',target,shot:await snapshot(before)});
 }
 const need=typingOnly?5:10;
 if(done.length!==need||new Set(done.map(r=>r.mode+':'+r.target)).size!==need)throw Error('④ 未完成'+need+'則');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);const r=spawnSync(process.execPath,[path.join(path.dirname(fileURLToPath(import.meta.url)),'run_tester.mjs'),...args,'--only=bot'],{stdio:'inherit'});process.exitCode=r.status??1;
}
