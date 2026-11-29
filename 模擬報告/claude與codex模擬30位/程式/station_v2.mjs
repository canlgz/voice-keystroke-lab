// ② 話中有話實驗：三個情境各兩種語氣，共 6 句。
import { sleep } from './cdp.mjs';

const PLAN = [['S1', '冷淡嘲諷'], ['S1', '真心開心'], ['S2', '激動生氣'], ['S2', '真心開心'], ['S3', '放棄委屈'], ['S3', '平靜自然']];

export async function run(ctx) {
  const { B, P, clip, out, note, save, think, uni, rnd, decideCorrection, recordTake, waitSaved, open, ensureWho, FAST } = ctx;
  const t0 = Date.now();
  note('② 開始');
  await open('index.html');
  await ensureWho();
  // calibration from ① must carry over (same fake microphone)
  await B.waitFor(`typeof VoiceCore!=='undefined'`, { timeout: 20000 });
  const calibrated = await B.ev(`VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline(${JSON.stringify(ctx.pid)}))`);
  if (!calibrated) note('⚠ ② 沒接到 ① 的校準');
  await think(4, 9); // look around the page
  let curScene = '';
  const minTotal = (FAST ? 0.4 : uni(4.3, 5.4)) * 60000;
  for (const [i, [scene, emo]] of PLAN.entries()) {
    if (out.v2.some(r => r.scene === scene && r.emo === emo && r.saved)) continue;
    const c = clip(`v2_${scene}_${emo}`);
    if (scene !== curScene) {
      await B.waitFor(`!busy && !calBusy && !micPending`, { timeout: 30000, label: 'idle before scene' });
      await B.click(`#sceneGrid .sc-card[data-id="${scene}"]`);
      curScene = scene;
      await think(5, 12); // read the situation and what the partner said
    } else {
      const next = await B.ev(`(()=>{const b=[...document.querySelectorAll('[data-next-tone]')].pop(); return !!(b && b.offsetParent);})()`);
      if (next) await B.click('[data-chat-analysis]:last-of-type [data-next-tone]').catch(async () => { await B.ev(`[...document.querySelectorAll('[data-next-tone]')].pop().click()`); });
      else await B.click('#promptToggleBtn');
      await think(2, 5);
    }
    await B.waitFor(`!!document.querySelector('#emoPickBar [data-emo="${emo}"]') && document.querySelector('#emoPickBar').offsetParent`, { timeout: 20000, label: 'emotion bar' });
    await B.click(`#emoPickBar [data-emo="${emo}"]`);
    await think(3, 7); // read the cue line, rehearse
    const nBefore = await B.ev(`document.querySelectorAll('[data-voice-correction]').length`);
    let dur, retakes = 0;
    for (;;) {
      dur = await recordTake(c, retakes);
      await B.waitFor(`(document.querySelectorAll('[data-voice-correction][data-awaiting-correction]').length>0 && document.querySelectorAll('[data-voice-correction]').length>${nBefore}) || (document.getElementById('dockErr').style.display!=='none' && /無法分析|太短/.test(document.getElementById('dockErr').textContent||''))`, { timeout: 60000, label: '② correction card' });
      const err = await B.ev(`document.querySelectorAll('[data-voice-correction]').length>${nBefore} ? '' : (document.getElementById('dockErr')||{}).textContent||''`);
      if (!err) break;
      note('⚠ ② 網站要求重錄', scene, emo, err.slice(0, 80));
      if (++retakes > 2) throw Error('v2 rejected 3 times: ' + err);
      await think(3, 7);
    }
    await think(3, 10);
    const d = decideCorrection(emo);
    const card = `[data-voice-correction][data-awaiting-correction]`;
    await B.ev(`[...document.querySelectorAll('${card}')].pop().setAttribute('data-sim-current','1')`);
    await ctx.applyCorrection('[data-sim-current="1"]', d, `(()=>{const a=[...document.querySelectorAll('[data-chat-analysis]')].pop(); return !!(a && a.offsetParent) && document.querySelectorAll('[data-chat-analysis]').length>${nBefore === 0 ? 0 : 'window.__simAnalysisBefore'};})()`.replace('window.__simAnalysisBefore', String(await B.ev(`document.querySelectorAll('[data-chat-analysis]').length`))), `② ${scene} ${emo}`);
    await B.ev(`document.querySelectorAll('[data-sim-current]').forEach(e=>e.removeAttribute('data-sim-current'))`);
    await sleep(800);
    // If the site did not catch any words, confirm what was actually said.
    let lexical = '';
    const needLex = await B.ev(`(()=>{const a=[...document.querySelectorAll('[data-chat-analysis]')].pop(); const s=a&&a.querySelector('[data-turn-lex-suggest]'); return s&&s.offsetParent ? s.textContent : '';})()`);
    if (needLex) {
      await think(2, 5);
      if (needLex.includes(c.text)) {
        await B.ev(`[...document.querySelectorAll('[data-chat-analysis]')].pop().querySelector('[data-turn-lex-suggest]').setAttribute('data-sim-lex','1')`);
        await B.click('[data-sim-lex="1"]');
        lexical = 'clicked 就是這句';
      } else {
        await B.ev(`(()=>{const a=[...document.querySelectorAll('[data-chat-analysis]')].pop(); a.querySelector('[data-turn-lex-inp]').setAttribute('data-sim-lexinp','1');})()`);
        await B.click('[data-sim-lexinp="1"]');
        await B.call('Input.insertText', { text: c.text });
        await B.ev(`[...document.querySelectorAll('[data-chat-analysis]')].pop().querySelector('[data-turn-lex-form] button[type=submit]').click()`);
        lexical = 'typed own line';
      }
      await sleep(800);
    }
    // read the three replies, then sometimes rate the reply (about six in ten)
    const view = await B.ev(`(()=>{const a=[...document.querySelectorAll('[data-chat-analysis]')].pop(); const q=s=>(a.querySelector(s)||{}).textContent||''; return {conclusion:q('[data-conclusion]').replace(/\\s+/g,' ').trim(), verdict:q('.chat-verdict').replace(/\\s+/g,' ').trim()};})()`);
    await think(4, 10);
    let fit = '';
    if (rnd() < 0.6) {
      const understood = /三者一致|聽出/.test(view.verdict + view.conclusion) && !/沒聽出/.test(view.verdict);
      fit = understood ? (rnd() < 0.8 ? 'good' : 'mid') : (rnd() < 0.55 ? 'miss' : 'mid');
      if (d.value === 'unsure') fit = 'mid';
      await B.ev(`[...document.querySelectorAll('[data-chat-analysis]')].pop().querySelector('[data-fit] [data-v="${fit}"]').setAttribute('data-sim-fit','1')`);
      await B.click('[data-sim-fit="1"]');
      await B.ev(`document.querySelectorAll('[data-sim-fit]').forEach(e=>e.removeAttribute('data-sim-fit'))`);
      await sleep(600);
    }
    const saved = await waitSaved('[data-chat-analysis] [data-save-status]', `② ${scene} ${emo}`);
    const rec = await B.ev(`(()=>{const r=records.find(x=>x.uid===latestTurnUid)||records[0]; if(!r) return null; return {uid:r.uid, transcript:r.transcript||'', lexicalText:r.lexicalText||'', machine:r.topEmo||'', voiceTop:(r.runs&&r.runs[0]&&r.runs[0].topEmo)||'', feedback:r.emotionFeedback, confirmed:r.confirmedEmotion, intended:r.intendedEmo, fit:r.fitRating||'', ts:r.timestamp};})()`);
    out.v2.push({ scene, emo, retakes, text: c.text, recognized: (c.transcript || '').replace(/\s+/g, ''), site: rec, correction: d, fit, lexical, view, durationSec: dur, saved, at: new Date().toISOString() });
    note(`② ${i + 1}/6 ${scene} ${emo}「${c.text}」→ 逐字稿「${rec?.transcript}」 機器：${rec?.machine} 校正：${d.value}${d.value === 'differs' ? '→' + d.confirmed : ''}${fit ? ' 貼切度：' + fit : ''}${lexical ? ' ' + lexical : ''} ｜${saved}`);
    const left = PLAN.length - (i + 1), elapsed = Date.now() - t0;
    const base = uni(3, 7) * 1000 * (FAST ? 0.1 : 1);
    await sleep(left ? Math.max(base, (minTotal - elapsed) / (left + 1) - 30000) : Math.max(base, minTotal - elapsed));
  }
  out.timing.v2Min = +((Date.now() - t0) / 60000).toFixed(1); save();
  note('② 完成，花', out.timing.v2Min, '分鐘');
}
