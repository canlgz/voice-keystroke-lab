// ③ 打字節奏站：完整 11 回合。每一回合先照 typing_mood.cjs 排好按鍵時間表（和離線試算同一張），
// 再照表在真的頁面上送出按鍵、組字、選字、刪除；快打時下一鍵可以在上一鍵放開前按下。
import {dispatchEvents} from './keyboard.mjs';
import { sleep } from './cdp.mjs';
import offline from './typing_offline.cjs';
const {makeTrial} = offline;

// 完成時replyDock內的按鈕仍存在，只是祖先simChat被隱藏；不能用按鈕是否存在判斷。
export const roundDoneExpression = `typeof typingRoundComplete==='function' && typingRoundComplete() && !!document.getElementById('simDone') && !document.getElementById('simDone').hidden`;
export const completedSnapshotExpression = `(()=>({complete:!!(${roundDoneExpression}),
  identity:VoiceCore.sampleIdentity(whoNow()), expected:buildSimQueue('full').map(q=>q.turn.id),
  records:simSessionRecords.map(r=>r&&({id:r.trialId,feedback:r.emotionFeedback,uid:r.uid,
    roundNo:r.roundNo,participantId:r.participantId,confirmed:r.confirmedEmotion||''}))}))()`;

export function verifyCompletedRound(snapshot, desiredRound, checkIdentity) {
  const {complete, identity, expected, records} = snapshot;
  if (!complete || identity.roundNo!==desiredRound || expected.length!==11 || new Set(expected).size!==11 ||
      records.length!==11 || records.some(r=>!r) || new Set(records.map(r=>r.id)).size!==11 ||
      new Set(records.map(r=>r.uid)).size!==11 || records.some(r=>!r.uid || !expected.includes(r.id) ||
        r.roundNo!==desiredRound || r.participantId!==identity.participantId ||
        !['fits','differs','unsure'].includes(r.feedback) ||
        (r.feedback!=='unsure' && !Object.values(offline.EMO5).includes(r.confirmed)))) {
    throw Error('③ 最終11回合驗收失敗（完成頁／完整劇本／UID／本人校正／身分／輪次）');
  }
  checkIdentity(identity.participantId);
  return records;
}

export async function run(ctx) {
  const { B, P, pid, out, note, save, think, uni, rnd, gauss, open, ensureWho, FAST } = ctx;
  const t0 = Date.now();
  note('③ 開始');
  await open('打字語氣測試.html');
  await ensureWho();
  const desiredRound=Number(process.env.TYPING_ROUND||1);
  let currentRound=await B.ev('VoiceCore.sampleIdentity(whoNow()).roundNo');
  if(currentRound===1&&desiredRound===2){
    const prior=await B.ev('(()=>{const id=VoiceCore.sampleIdentity(whoNow()).participantId;return [...new Set(realRows.filter(r=>r.participantId===id&&r.roundNo===1&&r.emotionFeedback).map(r=>r.trialId))].length;})()');
    if(prior!==11)throw Error('③ 第一輪還沒有完整11回合，不可直接跳第二輪');
    await B.click('#sideNextRound');currentRound=await B.ev('VoiceCore.sampleIdentity(whoNow()).roundNo');
  }
  if(currentRound!==desiredRound)throw Error('③ 實際輪次與TYPING_ROUND不同');
  const alreadyComplete=await B.ev(`!!(${roundDoneExpression})`);
  if (alreadyComplete) {
    // 開頁會由網站還原已完成紀錄。走同一個最終驗收與雲端頁首檢查，不多打一輪。
    note('③ 本輪先前已完成，核對原有11回合後接續收尾');
  } else {
    await B.ev(`(()=>{for (const [id,v] of [['imeType',${JSON.stringify(P.ime)}],['styleType',${JSON.stringify(P.typing)}]]) { const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }})()`);
    const setVals = await B.ev(`[document.getElementById('imeType').value, document.getElementById('styleType').value, document.getElementById('scriptPickSel').value]`);
    if (setVals[0] !== P.ime || setVals[1] !== P.typing || setVals[2] !== 'full') throw Error('③ settings not applied ' + setVals);
    await think(5, 10); // 讀說明
    // 網站 startSimulation 會接續本輪已校正的回合；不能誤按doneRestart多加一輪。
    const resumed=await B.ev(`!document.getElementById('simChat').hidden && !!activeTrial`);
    if (!resumed) {
      await B.waitFor(`document.getElementById('startSimBtn')?.offsetParent`,{label:'③ 本輪開始按鈕'});
      await B.click('#startSimBtn');
    }
  }
  const minTotal = (FAST ? 0.5 : uni(6.0, 6.4)) * 60000;
  const send = (type, o) => B.call('Input.dispatchKeyEvent', { type, ...o }, 8000);

  const dispatch=(ev,openedAt)=>dispatchEvents(B,ev,openedAt);

  const attempts=new Map();
  for (let turnNo = 0; !alreadyComplete && turnNo < 30; turnNo++) {
    const state = await B.waitFor(`(()=>{ if (${roundDoneExpression}) return {done:true}; if (!document.getElementById('simChat').hidden && document.getElementById('chatInp') && activeTrial) return {id:activeTrial.turn.id, emo:activeTrial.turn.emo, g:activeTrial.turn.g, target:activeTrial.turn.target, idx:simIndex, n:simQueue.length, elapsed:performance.now()-activeTrial.t0}; return null; })()`, { timeout: 60000, every: 100, label: '③ next turn input' });
    if (state.done) break;
    const openedAt = Date.now()-(state.elapsed||0);
    const attempt=attempts.get(state.id)||0;attempts.set(state.id,attempt+1);
    const {ev,m:expected,d,performedMood}=makeTrial(P,state,Number(process.env.SIM_SEED||0),desiredRound,attempt);
    const uidBefore=await B.ev('realRows.at(-1)?.uid||null');
    const deletes = ev.filter(e => e.k === 'bsdown').length;
    // 看題目、想一下，在第一個鍵前一點點點進輸入框
    const firstAt = ev[0].t;
    await sleep(Math.max(0, openedAt + firstAt - 260 - Date.now()));
    await B.click('#chatInp');
    await dispatch(ev, openedAt);
    await sleep(uni(250, 700));
    const typed = await B.ev(`document.getElementById('chatInp').value`);
    if(typed!==state.target)throw Error('③ 實際輸入與台詞不同，不能繼續 '+state.id);
    await send('keyDown', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('keyUp', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await B.waitFor(`!!document.querySelector('#quickRate [data-voice-correction]') || (document.getElementById('pasteWarn')&&document.getElementById('pasteWarn').style.display==='block')`, { timeout: 15000, label: '③ correction card' });
    const warn = await B.ev(`document.getElementById('pasteWarn') && document.getElementById('pasteWarn').style.display==='block' ? document.getElementById('pasteWarn').textContent : ''`);
    if (warn) throw Error('③ blocked: ' + warn);
    const pendingUid=await B.ev(`document.querySelector('#quickRate [data-save-status]')?.dataset.saveStatus`);
    if(!pendingUid||pendingUid===uidBefore)throw Error('③ 沒有這一筆的新UID');
    await think(2, 5);
    const target = await B.ev(`document.querySelector('#quickRate [data-voice-correction]').dataset.targetEmotion`);
    if(target!==offline.EMO5[state.emo])throw Error('③ 目標不符');
    // 干擾題的「有分心」網站會先勾好；其他回合只有改了很多次、自己也覺得亂的時候才勾
    // 分心只用劇本干擾題，與離線採用條件完全一致。
    await ctx.applyCorrection('#quickRate', d, `realRows.some(r=>r.uid===${JSON.stringify(pendingUid)} && r.trialId===${JSON.stringify(state.id)} && r.roundNo===${desiredRound} && r.emotionFeedback===${JSON.stringify(d.value)} && (r.confirmedEmotion||'')===${JSON.stringify(d.confirmed||'')}) && !!document.getElementById('typingContinueBtn')`, `③ ${state.id}`);
    await sleep(700);
    const rec = await B.ev(`(()=>{const r=realRows[realRows.length-1]; return {uid:r.uid, participantId:r.participantId, roundNo:r.roundNo, trialId:r.trialId, emo:r.emo, msPerChar:Math.round(r.msPerChar), meanDwell:Math.round(r.meanDwell||0), firstKeyMs:Math.round(r.preLatency||0), pauses:r.pauseCount, dels:r.delCount, keys:r.keys.length, comps:r.commits, feedback:r.emotionFeedback, confirmed:r.confirmedEmotion, immersion:r.immersion, distracted:r.distracted, ts:r.timestamp};})()`);
    const actual=await B.ev('(()=>{const r=realRows.at(-1);return {msPerChar:r.msPerChar,meanDwell:r.meanDwell,preLatency:r.preLatency,keyCount:r.keyCount};})()');
    const timingDelta=Object.fromEntries(['msPerChar','meanDwell','preLatency'].map(k=>[k,(actual[k]-expected[k])/Math.max(1,expected[k])]));
    if(actual.keyCount!==expected.keyCount||Math.abs(timingDelta.msPerChar)>.2||Math.abs(timingDelta.meanDwell)>.25||Math.abs(timingDelta.preLatency)>.3)throw Error('③ 現場節奏與離線時間表不符 '+JSON.stringify({actual,expected,timingDelta}));
    ctx.checkIdentity(rec.participantId);
    if(rec.roundNo!==desiredRound||rec.uid!==pendingUid||rec.feedback!==d.value||(rec.confirmed||'')!==(d.confirmed||''))throw Error('③ 逐筆校正／輪次驗收失敗');
    const cmp = await B.ev(`(document.querySelector('[data-typing-comparison]')||{}).textContent||''`);
    const retry = await B.ev(`!!document.getElementById('typingRetryBtn')`);
    if (retry && !out.typing.some(r => r.trialId === state.id && r.retried)) {
      note('③ 校準回合不像平常，重打一次', state.id);
      out.typing.push({ ...rec, trialId: state.id, retried: true, correction: d, comparison: cmp });
      await think(2, 4);
      await B.click('#typingRetryBtn');
      continue;
    }
    const saved=await ctx.waitSaved(`[data-save-status="${rec.uid}"]`, '③ '+state.id);
    out.typing.push({ ...rec, target: state.target, typed, deletesPlanned: deletes, expected, actual, timingDelta, performedMood, verified:true, correction: d, comparison: cmp, saved, at: new Date().toISOString() });
    note(`③ ${state.idx + 1}/${state.n} ${state.id} ${state.emo} 起手${rec.firstKeyMs}ms 每字${rec.msPerChar}ms 停留${rec.meanDwell}ms 按鍵${rec.keys} 刪${deletes} 校正：${d.value}${d.value === 'differs' ? '→' + d.confirmed : ''} ｜${saved}`);
    save();
    const left = state.n - (state.idx + 1), elapsed = Date.now() - t0;
    const base = uni(3, 8) * 1000 * (FAST ? 0.1 : 1);
    await sleep(left ? Math.max(base, (minTotal - elapsed) / (left + 1) - 18000) : Math.max(base, minTotal - elapsed));
    await B.click('#typingContinueBtn');
    if (left === 0) break;
  }
  await B.waitFor(roundDoneExpression,{label:'③ 十一回合完成頁'});
  const completed=verifyCompletedRound(await B.ev(completedSnapshotExpression),desiredRound,ctx.checkIdentity);
  out.typingCompleted=completed;
  out.typingResumedComplete=alreadyComplete;
  for (let w = 0; w < 60 && !ctx.DEV; w++) {
    const head = await B.ev(`(document.querySelector('#roundProgress summary')||{}).textContent||''`);
    if (/都已送到雲端/.test(head)) { out.roundHeader = head.trim(); break; }
    await sleep(2000);
  }
  if (!ctx.DEV && !out.roundHeader) note('⚠ 頁首沒有顯示「都已送到雲端」');
  await sleep(1500);
  const summary = await B.ev(`(()=>{const el=document.getElementById('typingAnalysis'); return el? el.querySelector('p')?.textContent||'' : '';})()`);
  out.typingSummary = summary;
  out.timing.typingMin = +((Date.now() - t0) / 60000).toFixed(1); save();
  note('③ 完成，花', out.timing.typingMin, '分鐘', summary);
}
