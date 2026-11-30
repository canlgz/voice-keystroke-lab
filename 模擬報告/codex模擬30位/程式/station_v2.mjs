// v4.51：外層 data-ecard 永遠綁定該句 UID，校正重建 innerHTML 後仍沿用。
import {sleep} from './cdp.mjs';
const PLAN=[['S1','冷淡嘲諷'],['S1','真心開心'],['S2','激動生氣'],['S2','真心開心'],['S3','放棄委屈'],['S3','平靜自然']];
export async function run(ctx){
 const {B,clip,out,note,save,think,decideCorrection,recordTake,waitSaved,open,ensureWho,FAST,pid}=ctx;
 const t0=Date.now();note('② 開始');await open('index.html');await ensureWho();
 if(!await B.ev(`VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline(${JSON.stringify(pid)}))`))throw Error('② 沒接到①校準，不可繼續');
 let sceneNow='';
 for(const [scene,emo] of PLAN){
  if(out.v2.some(r=>r.scene===scene&&r.emo===emo&&r.verified))continue;
  const c=clip(`v2_${scene}_${emo}`);if(!c)throw Error('缺少音檔 '+scene+emo);
  await B.waitFor('!busy && !calBusy && !micPending && !pendingCorrections.size');
  if(scene!==sceneNow){await B.click(`#sceneGrid .sc-card[data-id="${scene}"]`);sceneNow=scene;}
  else{
   // 上一句的明確 UID：不能使用全頁第一個或最後一張分析卡。
   const prev=out.v2.at(-1)?.site?.uid;
   if(!prev)throw Error('缺少上一句 UID');
   await B.click(`[data-sim-uid="${prev}"] [data-next-tone]`);
  }
  await think(5,12);
  await B.waitFor(`document.querySelector('#emoPickBar')?.offsetParent && !!document.querySelector('#emoPickBar [data-emo="${emo}"]')`);
  await B.click(`#emoPickBar [data-emo="${emo}"]`);await think(3,8);
  const old=await B.ev('latestTurnUid');let uid,dur,retakes=0;
  for(;;){
   dur=await recordTake(c,retakes);
   uid=await B.waitFor(`(()=>{if(latestTurnUid&&latestTurnUid!==${JSON.stringify(old)}){const r=records.find(r=>r.uid===latestTurnUid);if(r&&r.sceneId===${JSON.stringify(scene)}&&r.intendedEmo===${JSON.stringify(emo)})return r.uid;}const e=document.getElementById('dockErr');return e&&e.style.display!=='none'&&e.textContent.trim()?{error:e.textContent}:null;})()`,{timeout:60000,label:'② 新紀錄 UID'});
   if(typeof uid==='string')break;
   note('② 要求重錄',uid.error);if(++retakes>2)throw Error(uid.error);await think(3,7);
  }
  const scope=`[data-sim-uid="${uid}"]`;
  await B.ev(`(()=>{const a=[...document.querySelectorAll('[data-ecard]')].find(e=>e.querySelector('[data-save-status]')?.dataset.saveStatus===${JSON.stringify(uid)});if(!a)throw Error('找不到這筆的校正卡');a.dataset.simUid=${JSON.stringify(uid)};})()`);
  await B.waitFor(`!!document.querySelector('${scope} [data-awaiting-correction]')`);
  const d=decideCorrection(emo,{},c);await think(3,10);
  const exact=`(()=>{const r=records.find(x=>x.uid===${JSON.stringify(uid)});return r&&r.emotionFeedback===${JSON.stringify(d.value)}&&(r.confirmedEmotion||'')===${JSON.stringify(d.confirmed||'')};})()`;
  await ctx.applyCorrection(scope,d,exact,`② ${scene} ${emo}`);
  await B.waitFor(`!!document.querySelector('${scope} [data-chat-analysis]')`);
  // 沒聽到時才補本人實際說的字；禁止用不同台詞的建議按鈕偷換逐字稿。
  const suggestion=await B.ev(`document.querySelector('${scope} [data-turn-lex-suggest]')?.textContent||''`);
  let lexical='';
  if(suggestion){
   if(suggestion.includes(c.text)){await B.click(`${scope} [data-turn-lex-suggest]`);lexical='本人確認建議台詞';}
   else{await B.click(`${scope} [data-turn-lex-inp]`);await B.call('Input.insertText',{text:c.text});await B.ev(`document.querySelector('${scope} [data-turn-lex-form]').requestSubmit()`);lexical='本人補上實際說的話';}
  }
  const view=await B.ev(`(()=>{const a=document.querySelector('${scope}');return {conclusion:a.querySelector('[data-conclusion]')?.textContent||'',verdict:a.querySelector('.chat-verdict')?.textContent||''};})()`);
  await think(4,10);
  const fit=d.value==='unsure'?'mid':/聽出來了|聽出話/.test(view.verdict)&&!/沒聽出/.test(view.verdict)?'good':'miss';
  await B.click(`${scope} [data-fit] [data-v="${fit}"]`);
  await B.waitFor(`records.find(x=>x.uid===${JSON.stringify(uid)})?.fitRating===${JSON.stringify(fit)}`,{label:'② 這筆貼切度確實保存'});
  const saved=await waitSaved(`${scope} [data-save-status="${uid}"]`,`② ${scene} ${emo}`);
  const site=await B.ev(`(()=>{const r=records.find(x=>x.uid===${JSON.stringify(uid)});return {uid:r.uid,participantId:r.participantId,roundNo:r.roundNo,transcript:r.transcript||'',lexicalText:r.lexicalText||'',machine:r.topEmo,feedback:r.emotionFeedback,confirmed:r.confirmedEmotion,intended:r.intendedEmo,fit:r.fitRating,ts:r.timestamp};})()`);
  if(site.feedback!==d.value||site.confirmed!==(d.confirmed||'')||site.fit!==fit)throw Error('② 逐筆驗收失敗 '+uid);
  ctx.checkIdentity(site.participantId);
  out.v2.push({scene,emo,retakes,text:c.text,recognized:c.transcript||'',site,correction:d,fit,lexical,view,durationSec:dur,saved,verified:true});save();note('② 完成一筆',scene,emo,uid,'校正='+site.feedback,'貼切度='+site.fit);
 }
 if(!FAST)await sleep(Math.max(0,240000-(Date.now()-t0)));
 if(out.v2.filter(r=>r.verified).length!==6)throw Error('② 不足6筆逐筆驗收');
 out.timing.v2Min=+((Date.now()-t0)/60000).toFixed(2);save();note('② 完成');
}
