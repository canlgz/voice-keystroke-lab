// ③ 打字節奏站：完整 11 回合。每一回合先照 typing_mood.cjs 排好按鍵時間表（和離線試算同一張），
// 再照表在真的頁面上送出按鍵、組字、選字、刪除；快打時下一鍵可以在上一鍵放開前按下。
import { sleep } from './cdp.mjs';
import tm from './typing_mood.cjs';
const { planTurn, selfCheck } = tm;

export async function run(ctx) {
  const { B, P, pid, out, note, save, think, uni, rnd, gauss, open, ensureWho, FAST } = ctx;
  const t0 = Date.now();
  note('③ 開始');
  await open('打字語氣測試.html');
  await ensureWho();
  await B.ev(`(()=>{for (const [id,v] of [['imeType',${JSON.stringify(P.ime)}],['styleType',${JSON.stringify(P.typing)}]]) { const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }})()`);
  const setVals = await B.ev(`[document.getElementById('imeType').value, document.getElementById('styleType').value, document.getElementById('scriptPickSel').value]`);
  if (setVals[0] !== P.ime || setVals[1] !== P.typing || setVals[2] !== 'full') throw Error('③ settings not applied ' + setVals);
  await think(5, 10); // 讀說明
  // 第一次來按「開始」；已經做完一輪的人，網站會顯示「再打一輪（保留校準）」
  const which = await B.waitFor(`(()=>{const v=id=>{const e=document.getElementById(id);return !!(e&&e.offsetParent)}; return v('startSimBtn')?'startSimBtn':v('doneRestart')?'doneRestart':v('sideNextRound')?'sideNextRound':'';})()`, { timeout: 20000, label: 'start button' });
  if (which !== 'startSimBtn') note('③ 這位已經做過一輪，按「' + which + '」再打一輪');
  await B.click('#' + which);
  const minTotal = (FAST ? 0.5 : uni(4.6, 5.8)) * 60000;
  const send = (type, o) => B.call('Input.dispatchKeyEvent', { type, ...o }, 8000);

  async function dispatch(ev, openedAt) {
    for (const e of ev) {
      const wait = openedAt + e.t - Date.now();
      if (wait > 2) await sleep(wait);
      if (e.k === 'down') await send('rawKeyDown', { key: 'Process', code: e.code, windowsVirtualKeyCode: 229 });
      else if (e.k === 'up') await send('keyUp', { key: 'Process', code: e.code, windowsVirtualKeyCode: 229 });
      else if (e.k === 'comp') await B.call('Input.imeSetComposition', { text: e.text, selectionStart: e.text.length, selectionEnd: e.text.length });
      else if (e.k === 'commit') await B.call('Input.insertText', { text: e.text });
      else if (e.k === 'pdown') await send('keyDown', { key: e.text, code: e.code, text: e.text, unmodifiedText: e.text, windowsVirtualKeyCode: 188 });
      else if (e.k === 'pup') await send('keyUp', { key: e.text || '', code: e.code, windowsVirtualKeyCode: 188 });
      else if (e.k === 'bsdown') await send('rawKeyDown', { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, commands: ['deleteBackward'] });
      else if (e.k === 'bsup') await send('keyUp', { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    }
  }

  for (let turnNo = 0; turnNo < 30; turnNo++) {
    const state = await B.waitFor(`(()=>{ if (document.getElementById('chatInp') && activeTrial) return {id:activeTrial.turn.id, emo:activeTrial.turn.emo, g:activeTrial.turn.g, target:activeTrial.turn.target, idx:simIndex, n:simQueue.length}; if (typeof typingRoundComplete==='function' && typingRoundComplete() && !document.getElementById('typingContinueBtn')) return {done:true}; return null; })()`, { timeout: 60000, every: 100, label: '③ next turn input' });
    if (state.done) break;
    const openedAt = Date.now();
    const ev = planTurn(P, { emo: state.emo, target: state.target }, { rnd, gauss, uni });
    const deletes = ev.filter(e => e.k === 'bsdown').length;
    // 看題目、想一下，在第一個鍵前一點點點進輸入框
    const firstAt = ev[0].t;
    await sleep(Math.max(0, openedAt + firstAt - 260 - Date.now()));
    await B.click('#chatInp');
    await dispatch(ev, openedAt);
    await sleep(uni(250, 700));
    const typed = await B.ev(`document.getElementById('chatInp').value`);
    if (typed !== state.target) note('⚠ 打出來的字和台詞不同', JSON.stringify(typed), '≠', state.target);
    await send('keyDown', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('keyUp', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await B.waitFor(`!!document.querySelector('#quickRate [data-voice-correction]') || (document.getElementById('pasteWarn')&&document.getElementById('pasteWarn').style.display==='block')`, { timeout: 15000, label: '③ correction card' });
    const warn = await B.ev(`document.getElementById('pasteWarn') && document.getElementById('pasteWarn').style.display==='block' ? document.getElementById('pasteWarn').textContent : ''`);
    if (warn) throw Error('③ blocked: ' + warn);
    await think(2, 5);
    const target = await B.ev(`document.querySelector('#quickRate [data-voice-correction]').dataset.targetEmotion`);
    const d = selfCheck(P, target, rnd, { typingBaseline: state.g === 'B', distraction: state.g === 'N' });
    // 干擾題的「有分心」網站會先勾好；其他回合只有改了很多次、自己也覺得亂的時候才勾
    if (state.g !== 'N' && deletes >= 5 && rnd() < 0.1) await B.click('#quickDist');
    await ctx.applyCorrection('#quickRate', d, `!!document.getElementById('typingContinueBtn')`, `③ ${state.id}`);
    await sleep(700);
    const rec = await B.ev(`(()=>{const r=realRows[realRows.length-1]; return {uid:r.uid, trialId:r.trialId, emo:r.emo, msPerChar:Math.round(r.msPerChar), meanDwell:Math.round(r.meanDwell||0), firstKeyMs:Math.round(r.preLatency||0), pauses:r.pauseCount, dels:r.delCount, keys:r.keys.length, comps:r.commits, feedback:r.emotionFeedback, confirmed:r.confirmedEmotion, immersion:r.immersion, distracted:r.distracted, ts:r.timestamp};})()`);
    const cmp = await B.ev(`(document.querySelector('[data-typing-comparison]')||{}).textContent||''`);
    const retry = await B.ev(`!!document.getElementById('typingRetryBtn')`);
    if (retry && !out.typing.some(r => r.trialId === state.id && r.retried)) {
      note('③ 校準回合不像平常，重打一次', state.id);
      out.typing.push({ ...rec, trialId: state.id, retried: true, correction: d, comparison: cmp });
      await think(2, 4);
      await B.click('#typingRetryBtn');
      continue;
    }
    let saved = '';
    for (let w = 0; w < 40; w++) { saved = await B.ev(`(()=>{const e=document.querySelector('#replyDock [data-save-status]'); return e?e.textContent.trim():'';})()`); if (/已存檔，並送到|已送到/.test(saved) || (ctx.DEV && /這台裝置/.test(saved))) break; await sleep(1500); }
    out.typing.push({ ...rec, target: state.target, typed, deletesPlanned: deletes, correction: d, comparison: cmp, saved, at: new Date().toISOString() });
    note(`③ ${state.idx + 1}/${state.n} ${state.id} ${state.emo} 起手${rec.firstKeyMs}ms 每字${rec.msPerChar}ms 停留${rec.meanDwell}ms 按鍵${rec.keys} 刪${deletes} 校正：${d.value}${d.value === 'differs' ? '→' + d.confirmed : ''} ｜${saved}`);
    save();
    const left = state.n - (state.idx + 1), elapsed = Date.now() - t0;
    const base = uni(3, 8) * 1000 * (FAST ? 0.1 : 1);
    await sleep(left ? Math.max(base, (minTotal - elapsed) / (left + 1) - 18000) : Math.max(base, minTotal - elapsed));
    await B.click('#typingContinueBtn');
    if (left === 0) break;
  }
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
