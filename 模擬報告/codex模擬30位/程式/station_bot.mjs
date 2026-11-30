// ④ 現場考試；只在共同模型重算後執行。直接執行本檔會轉交同一個瀏覽器驅動。
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {sleep} from './cdp.mjs';import {dispatchEvents} from './keyboard.mjs';import offline from './typing_offline.cjs';
const EMOS=['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
const SCRIPT=['開心','平靜基準','嘲諷','生氣','猶豫無奈'];
const TEXT='好啊，這次就照你說的安排吧。';
export async function run(ctx){
 const {B,P,pid,open,ensureWho,clip,recordTake,WORK,note,DEV}=ctx;
 await open('情緒對話機器人.html');await ensureWho();
 const models=await B.ev('ClassroomCloud.fetchCommunityModel()');
 const after=process.argv.find(a=>a.startsWith('--after-rebuild='))?.slice(16);
 if(!after||!Number.isFinite(Date.parse(after)))throw Error('④ 請提供 --after-rebuild=第一輪開始前的ISO時間；用來核對兩模型確已重算');
 if(!models.ok||models.scope!==''||!models.status?.passed||!models.typing?.status?.passed||models.model?.validation?.users<63||models.typing?.model?.validation?.users<61||!(Date.parse(models.model?.version)>=Date.parse(after))||!(Date.parse(models.typing?.model?.version)>=Date.parse(after)))throw Error('④ 共同模型尚未證實加入新30位重算成功；禁止先考試');
 fs.mkdirSync(path.join(WORK,'logs'),{recursive:true});const log=path.join(WORK,'logs',pid+'-bot'+(DEV?'-dev':'')+'.jsonl');
 const done=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
 for(const [i,target] of EMOS.entries())for(const mode of ['voice','typing']){
  if(done.some(r=>r.target===target&&r.mode===mode))continue;
  const before=await B.ev('botTurns.length');
  if(mode==='voice'){
   const c=clip('bot_'+target);if(!c?.transcript)throw Error('④ 缺少這句已辨識的假人聲 '+target);await recordTake(c);
  }else{
   const {ev}=offline.makeTrial(P,{id:'bot-'+i,emo:SCRIPT[i],target:TEXT,g:'P'},Number(process.env.SIM_SEED||0),1,0,false);
   const at=Date.now();await B.click('#manualTextInp');await dispatchEvents(B,ev,at);await sleep(300);
   if(await B.ev('document.getElementById("manualTextInp").value')!==TEXT)throw Error('④ 打字結果與預定句子不同');
   await B.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
   await B.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  }
  const uid=await B.waitFor(`(()=>{const t=botTurns[${before}];return t?.modality===${JSON.stringify(mode)}&&t.rec.uid&&t.blended?t.rec.uid:null})()`,{timeout:60000,label:'④ 新對話 UID'});
  // 使用 turn.cardEl：寬螢幕會把卡片搬到 analysisCards，DOM順序不再可靠。
  await B.ev(`botTurns[${before}].cardEl.dataset.simBot=${JSON.stringify(uid)}`);
  const scope=`[data-sim-bot="${uid}"]`;
  const beforeFeedback=await B.ev(`(()=>{const t=botTurns[${before}];return {machine:t.blended.topEmo,probs:t.blended.probs,uncertain:!!t.blended.uncertain,reply:t.replyEl.querySelector('[data-reply-text]')?.textContent,modelVersion:t.analysis.modelVersion};})()`);
  // 目標在機器揭曉前已定，回饋才按判讀與本人目標是否一致。
  const feedback=beforeFeedback.uncertain?'unsure':beforeFeedback.machine===target?'fits':'differs';
  await B.ev(`(()=>{const s=botTurns[${before}].cardEl.querySelector('[data-confirmed-emotion]');if(!s)throw Error('④ 缺少本人標註選單');s.closest('details')?.setAttribute('open','');s.value=${JSON.stringify(target)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await B.click(`${scope} [data-emotion-feedback="${feedback}"]`);
  await B.waitFor(`botTurns[${before}].rec.emotionFeedback===${JSON.stringify(feedback)}&&botTurns[${before}].rec.confirmedEmotion===${JSON.stringify(target)}`);
  const record=await B.ev(`JSON.parse(localStorage.getItem('bot-measurements-v1')||'[]').find(r=>r.uid===${JSON.stringify(uid)})`);
  if(!record||record.sceneId!=='bot'||record.confirmedEmotion!==target||record.emotionFeedback!==feedback)throw Error('④ 回饋未寫入該筆 UID');
  ctx.checkIdentity(record.participantId);
  if(!DEV)await B.waitFor(`ClassroomCloud.getUploadState(${JSON.stringify(uid)})?.state==='sent'`,{timeout:360000,label:'④ 回饋送達'});
  const result={pid,mode,target,uid,...beforeFeedback,feedback,confirmed:record.confirmedEmotion,participantId:record.participantId,at:new Date().toISOString(),models:{voice:models.model.version,typing:models.typing.model.version}};
  fs.appendFileSync(log,JSON.stringify(result)+'\n');done.push(result);note('④ 已記錄',mode,target,uid,feedback);
 }
 if(done.length!==10||new Set(done.map(r=>r.mode+':'+r.target)).size!==10)throw Error('④ 未完成10則');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);const r=spawnSync(process.execPath,[path.join(path.dirname(fileURLToPath(import.meta.url)),'run_tester.mjs'),...args,'--only=bot'],{stdio:'inherit'});process.exitCode=r.status??1;
}
