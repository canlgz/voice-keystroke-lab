// ③ 打字節奏站：完整 11 回合，每個字用輸入法組字的真實按鍵送出。
import { sleep } from './cdp.mjs';

// mood → rhythm multipliers (scaled by each tester's expressiveness)
const MOOD = {
  平靜基準: { speed: 1.0, dwell: 1.0, pause: 0.05, del: 1.0, start: [1.2, 3.0] },
  開心:     { speed: 0.85, dwell: 0.9, pause: 0.03, del: 0.9, start: [1.0, 2.6] },
  嘲諷:     { speed: 1.2, dwell: 1.05, pause: 0.16, del: 1.0, start: [2.0, 4.2] },
  敷衍:     { speed: 0.8, dwell: 0.88, pause: 0.02, del: 0.2, start: [0.8, 2.0] },
  生氣:     { speed: 0.8, dwell: 0.8, pause: 0.04, del: 1.2, start: [0.8, 1.9] },
  焦慮:     { speed: 1.1, dwell: 1.0, pause: 0.12, del: 2.2, start: [2.0, 4.6], jitter: 1.8 },
  猶豫無奈: { speed: 1.35, dwell: 1.1, pause: 0.22, del: 1.1, start: [2.5, 5.0] },
  干擾:     { speed: 1.55, dwell: 1.05, pause: 0.3, del: 1.4, start: [2.0, 4.5], jitter: 1.6 },
};
const BOPO = 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ'.split(''), BOPO_V = 'ㄧㄨㄩㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ'.split('');
const CJ = '日月金木水火土竹戈十大中一弓人心手口尸廿山女田卜'.split('');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const BOPO_CODES = ['Digit1', 'KeyQ', 'KeyA', 'KeyZ', 'Digit2', 'KeyW', 'KeyS', 'KeyX', 'KeyE', 'KeyD', 'KeyC', 'KeyR', 'KeyF', 'KeyV', 'Digit5', 'KeyT', 'KeyG', 'KeyB', 'KeyY', 'KeyH', 'KeyN', 'KeyU', 'KeyJ', 'KeyM', 'Digit8', 'KeyI', 'KeyK', 'Comma', 'Digit9', 'KeyO', 'KeyL', 'Period', 'Digit0', 'KeyP', 'Semicolon', 'Slash', 'Minus'];
const TONES = ['Space', 'Digit6', 'Digit3', 'Digit4', 'Digit7'];
const WRONG = '的是在有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實日軍者意無力它與長把機十民第公此已工使情明性知全三又關點正業外將兩高間由問很最重並物手應戰向頭文體政美相見被利什二等產或新己制身果加西斯月話合回特代內信表化老給世位次度門任常先海通教兒原東聲提立及比員解水名真論處走義各入幾口認條平系氣題活爾更別打女變四神總何電數安少報才結反受目太量再感建務做接必場件計管期市直德資命山金指克許統區保至隊形社便空決治展馬科司五基眼書非則聽白卻界達光放強即像難且權思王象完設式色路記南品住告類求據程北邊死張該交規萬取拉格望覺術領共確傳師觀清今切院讓識候帶導爭運笑飛風步改收根干造言聯持組每濟車親極林服快辦議往元英士證近失轉夫令準布始怎呢存未遠叫台單影具羅字愛擊流備兵連調深商算質團集百需價花黨華城石級整府離況亞請技際約示復病息究線似官火斷精滿支視消越器容照須九增研寫稱企八功嗎包片史委乎查輕易早曾除農找裝廣顯吧阿李標談吃圖念六引歷首醫局突專費號盡另周較注語僅考落青隨選列武紅響雖推勢參希古眾構房半節土投某案黑維革劃敵致陳律足態護七興派孩驗責營星夠章音跟志底站嚴巴例防族供效續施留講型料終答緊黃絕奇察母京段依批群項故按河米圍江織害斗雙境客紀採舉殺攻父蘇密低朝友訴止細願千值仍男錢破網熱助倒育屬坐帝限船臉職速刻樂否剛威毛狀率甚獨球般普怕彈校苦創假久錯承印晚蘭試股拿腦預誰益陽若哪微尼繼送急血驚伤素藥適波夜省初喜衛源食險待述陸習置居勞財環排福納歡雷警獲模充負雲停木游龍樹疑層冷洲衝射略範竟句室異激漢村哈策演簡卡罪判擔州靜退既衣您宗積餘痛檢差富靈協角佔配征修皮擇慢瑪鐵玉';

export async function run(ctx) {
  const { B, P, pid, out, note, save, think, uni, rnd, gauss, pick, decideCorrection, open, ensureWho, FAST } = ctx;
  const t0 = Date.now();
  note('③ 開始');
  await open('打字語氣測試.html');
  if (!process.env.SKIPWHO) await ensureWho();
  if (!process.env.SKIPWHO) await B.ev(`(()=>{for (const [id,v] of [['imeType',${JSON.stringify(P.ime)}],['styleType',${JSON.stringify(P.typing)}]]) { const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }})()`);
  const setVals = await B.ev(`[document.getElementById('imeType').value, document.getElementById('styleType').value, document.getElementById('scriptPickSel').value]`);
  if (!process.env.SKIPWHO && setVals[0] !== P.ime || setVals[1] !== P.typing || setVals[2] !== 'full') throw Error('③ settings not applied ' + setVals);
  await think(6, 14); // read the guide
  await B.waitFor(`document.getElementById('startSimBtn') && document.getElementById('startSimBtn').offsetParent`, { timeout: 20000, label: 'start button' });
  if (process.env.KDBG) { await B.call('Debugger.enable'); await B.call('Inspector.enable').catch(()=>{}); B.listeners.add(m => { if (/crash|detached|Inspector\.|targetDestroyed/i.test(m.method||'')) console.log('EVENT', m.method, JSON.stringify(m.params||{}).slice(0,200)); }); }
  await B.click('#startSimBtn');
  const scale = Math.max(0.2, Math.min(1.5, P.expressScale));
  const eff = (f) => 1 + (f - 1) * scale;
  const minTotal = (FAST ? 0.5 : uni(6.6, 8.6)) * 60000;
  const key = async (type, o) => {
    if (process.env.KDBG) console.log('key', type, o.code, o.key);
    try { return await B.call('Input.dispatchKeyEvent', { type, ...o }, 8000); }
    catch (e) {
      try {
        const paused = new Promise(res => { const l = m => { if (m.method === 'Debugger.paused') { B.listeners.delete(l); res(m.params); } }; B.listeners.add(l); });
        await B.call('Debugger.pause', {}, 5000);
        const p = await Promise.race([paused, sleep(5000).then(() => null)]);
        if (p) console.log('PAUSED AT', JSON.stringify(p.callFrames.slice(0, 6).map(f => [f.functionName, f.url.split('/').pop(), f.location.lineNumber + 1])));
      } catch (x) { console.log('debugger failed', x.message); }
      const probe = await B.ev(`({active: document.activeElement && (document.activeElement.id||document.activeElement.tagName), val: (document.getElementById('chatInp')||{}).value, dock: (document.getElementById('replyDock')||{}).innerText?.slice(0,200)})`, { timeout: 5000 }).catch(x => 'eval failed: ' + x.message);
      if (process.env.KDBG) console.log('STDERR', B.stderr().slice(-1500));
      throw Error('key timeout ' + type + ' ' + o.code + ' probe=' + JSON.stringify(probe));
    }
  };

  async function tapKey(code, dwell, keyName = 'Process') {
    await key('rawKeyDown', { key: keyName, code, windowsVirtualKeyCode: 229 });
    return dwell;
  }
  async function typeChar(ch, m, isLast) {
    const per = P.msPerChar * eff(m.speed) * Math.exp(gauss() * 0.22 * (m.jitter || 1));
    const dw = () => Math.max(35, P.dwellMs * eff(m.dwell) * Math.exp(gauss() * 0.18));
    if (!/[一-鿿]/.test(ch)) { // punctuation / latin: one key with text
      const code = { '，': 'Comma', '。': 'Period', '！': 'Digit1', '？': 'Slash', '、': 'Backslash' }[ch] || 'KeyA';
      await sleep(per * 0.6);
      await key('keyDown', { key: ch, code, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: 188 });
      await sleep(dw());
      await key('keyUp', { key: ch, code, windowsVirtualKeyCode: 188 });
      return;
    }
    // composition keys for this IME
    let comp = [], codes = [];
    if (P.ime === '注音' || P.ime === '觸控鍵盤') {
      const n = rnd() < 0.55 ? 2 : (rnd() < 0.7 ? 3 : 1);
      comp = [pick(BOPO), pick(BOPO_V), pick(BOPO_V)].slice(0, n); codes = comp.map(() => pick(BOPO_CODES)); codes.push(pick(TONES)); comp.push('');
    } else if (P.ime === '倉頡・速成') {
      const n = P.typing === '雙手盲打' ? 2 : (rnd() < 0.6 ? 2 : 3);
      comp = Array.from({ length: n }, () => pick(CJ)); codes = comp.map(() => 'Key' + pick(LETTERS).toUpperCase()); codes.push('Space'); comp.push('');
    } else { // 拼音・英文
      const n = 2 + Math.floor(rnd() * 4);
      comp = Array.from({ length: n }, () => pick(LETTERS)); codes = comp.map(c => 'Key' + c.toUpperCase()); codes.push('Space'); comp.push('');
    }
    const gap = per / codes.length;
    let shown = '';
    for (let k = 0; k < codes.length; k++) {
      const d = dw();
      await sleep(Math.max(10, gap * Math.exp(gauss() * 0.25) - d - 25));
      await key('rawKeyDown', { key: 'Process', code: codes[k], windowsVirtualKeyCode: 229 });
      if (comp[k] && !process.env.NOCOMP) { shown += comp[k]; await B.call('Input.imeSetComposition', { text: shown, selectionStart: shown.length, selectionEnd: shown.length }); }
      await sleep(d);
      await key('keyUp', { key: 'Process', code: codes[k], windowsVirtualKeyCode: 229 });
    }
    // occasional candidate selection (number key) before commit
    if (rnd() < 0.07) { await sleep(uni(250, 700)); await key('rawKeyDown', { key: 'Process', code: pick(['Digit1', 'Digit2', 'Digit3']), windowsVirtualKeyCode: 229 }); await sleep(dw()); await key('keyUp', { key: 'Process', code: 'Digit2', windowsVirtualKeyCode: 229 }); }
    return ch;
  }
  async function commit(ch) { await B.call('Input.insertText', { text: ch }); }
  async function backspace(m) {
    await key('rawKeyDown', { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, commands: ['deleteBackward'] });
    await sleep(Math.max(35, P.dwellMs * eff(m.dwell) * 0.9));
    await key('keyUp', { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  }

  for (let turnNo = 0; turnNo < 30; turnNo++) {
    const state = await B.waitFor(`(()=>{ if (document.getElementById('chatInp') && activeTrial) return {id:activeTrial.turn.id, emo:activeTrial.turn.emo, g:activeTrial.turn.g, target:activeTrial.turn.target, idx:simIndex, n:simQueue.length}; if (typeof typingRoundComplete==='function' && typingRoundComplete() && !document.getElementById('typingContinueBtn')) return {done:true}; return null; })()`, { timeout: 60000, every: 120, label: '③ next turn input' });
    if (state.done) break;
    const m = MOOD[state.emo] || MOOD['平靜基準'];
    const openedAt = Date.now();
    const startWait = uni(...m.start) * (P.speed === '慢' ? 1.15 : P.speed === '快' ? 0.85 : 1) * (FAST ? 0.3 : 1) * 1000;
    await sleep(Math.max(process.env.MINSTART ? +process.env.MINSTART : 0, startWait - (Date.now() - openedAt)));
    await B.click('#chatInp');
    // type it
    const chars = [...state.target];
    let deletes = 0;
    const delP = Math.min(0.35, P.backspaceRate * eff(m.del) * (m.del < 0.5 ? m.del : 1));
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (/[一-鿿]/.test(ch) && rnd() < delP) { // pick a wrong character, notice, delete it
        await typeChar(ch, m); await commit(pick([...WRONG])); deletes++;
        await sleep(uni(180, 650));
        await backspace(m);
        await sleep(uni(120, 380));
      }
      await typeChar(ch, m);
      if (/[一-鿿]/.test(ch)) await commit(ch);
      // mid-sentence long pauses (thinking / hesitating / counting)
      const pauseP = m.pause * (0.6 + P.pauseTendency) + (/[，、]/.test(ch) ? 0.15 : 0);
      if (i < chars.length - 1 && rnd() < pauseP) await sleep(uni(800, 2200) * (state.emo === '干擾' ? 1.4 : 1));
    }
    await sleep(uni(250, 700));
    const typed = await B.ev(`document.getElementById('chatInp').value`);
    if (typed !== state.target) note('⚠ 打出來的字和台詞不同', JSON.stringify(typed), '≠', state.target);
    await key('keyDown', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await key('keyUp', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await B.waitFor(`!!document.querySelector('#quickRate [data-voice-correction]') || (document.getElementById('pasteWarn')&&document.getElementById('pasteWarn').style.display==='block')`, { timeout: 15000, label: '③ correction card' });
    const warn = await B.ev(`document.getElementById('pasteWarn') && document.getElementById('pasteWarn').style.display==='block' ? document.getElementById('pasteWarn').textContent : ''`);
    if (warn) throw Error('③ blocked: ' + warn);
    await think(2, 6);
    const target = await B.ev(`document.querySelector('#quickRate [data-voice-correction]').dataset.targetEmotion`);
    const d = decideCorrection(target, { typingBaseline: state.g === 'B', distraction: state.g === 'N' });
    // the distraction box is pre-ticked for the counting round; others tick it only after a rough take
    if (state.g !== 'N' && deletes >= 3 && rnd() < 0.3) await B.click('#quickDist');
    await ctx.applyCorrection('#quickRate', d, `!!document.getElementById('typingContinueBtn')`, `③ ${state.id}`);
    await sleep(700);
    const rec = await B.ev(`(()=>{const r=realRows[realRows.length-1]; return {uid:r.uid, trialId:r.trialId, emo:r.emo, msPerChar:Math.round(r.msPerChar), firstKeyMs:Math.round(r.preLatency||0), pauses:r.pauseCount, dels:r.delCount, keys:r.keys.length, comps:r.commits, feedback:r.emotionFeedback, confirmed:r.confirmedEmotion, immersion:r.immersion, distracted:r.distracted, ts:r.timestamp};})()`);
    const cmp = await B.ev(`(document.querySelector('[data-typing-comparison]')||{}).textContent||''`);
    // was the calibration round rejected? redo it once
    const retry = await B.ev(`!!document.getElementById('typingRetryBtn')`);
    if (retry && !out.typing.some(r => r.trialId === state.id && r.retried)) {
      note('③ 校準回合不像平常，重打一次', state.id);
      out.typing.push({ ...rec, trialId: state.id, retried: true, correction: d, comparison: cmp });
      await think(2, 4);
      await B.click('#typingRetryBtn');
      continue;
    }
    // wait for the cloud status line
    let saved = '';
    for (let w = 0; w < 40; w++) { saved = await B.ev(`(()=>{const e=document.querySelector('#replyDock [data-save-status]'); return e?e.textContent.trim():'';})()`); if (/已存檔，並送到|已送到/.test(saved) || (ctx.DEV && /這台裝置/.test(saved))) break; await sleep(1500); }
    out.typing.push({ ...rec, target: state.target, typed, deletesPlanned: deletes, correction: d, comparison: cmp, saved, at: new Date().toISOString() });
    note(`③ ${state.idx + 1}/${state.n} ${state.id} ${state.emo} 起手${rec.firstKeyMs}ms 每字${rec.msPerChar}ms 選字${rec.comps} 按鍵${rec.keys} 刪${deletes} 校正：${d.value}${d.value === 'differs' ? '→' + d.confirmed : ''} ｜${saved}`);
    save();
    const left = state.n - (state.idx + 1), elapsed = Date.now() - t0;
    const base = uni(4, 10) * 1000 * (FAST ? 0.1 : 1);
    await sleep(left ? Math.max(base, (minTotal - elapsed) / (left + 1) - 18000) : Math.max(base, minTotal - elapsed));
    await B.click('#typingContinueBtn');
    if (left === 0) break;
  }
  // don't close the browser until the header says every record of this round reached the cloud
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
