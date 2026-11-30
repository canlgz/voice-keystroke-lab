// ③ 打字節奏：每種心情怎麼打（離線試算與現場操作共用同一份）。
// speed／dwell 是乘在這個人平常每字時間、按鍵停留上的倍數；pause 是每打一個字後停下來想的機率；
// del 乘在這個人平常的打錯率上，delAdd 是另外加的打錯率；start 是看到題目到按下第一個鍵的秒數；
// jitter 是節奏忽快忽慢的程度；kwPause 是在「太周到」前面刻意停一下（慢慢酸）；burst 是發現打錯時一次刪掉幾個字再重打（焦慮）。
// 依據：上一批 30 位與兩批模擬資料一致的方向（開心、生氣、敷衍比平常快；嘲諷、焦慮、猶豫比平常慢、
// 停頓或刪改變多），再把同一方向裡的差別拉開：生氣起手最快、按鍵按得重、急著打偶爾打錯，敷衍起手最快且幾乎不改，嘲諷按鍵按得重、在關鍵字前刻意停一下，
// 開心輕快穩定、焦慮刪改最多、猶豫停頓最久。這是模擬者的假設，不是量真人得到的。
const ACTING = require('./acting.json');
const MOOD = {
  平靜基準: { speed: 1.00, dwell: 1.00, pause: 0.012, del: 1.0, delAdd: 0.00, start: [1.4, 2.6], jitter: 1.0 },
  開心:     { speed: 0.70, dwell: 0.66, pause: 0.01, del: 0.6, delAdd: 0.00, start: [0.8, 1.4], jitter: 0.8 },
  生氣:     { speed: 0.62, dwell: 1.52, pause: 0.01, del: 1.2, delAdd: 0.03, start: [0.4, 0.9], jitter: 1.3 },
  嘲諷:     { speed: 1.20, dwell: 1.34, pause: 0.00, del: 0.5, delAdd: 0.00, start: [2.2, 3.8], jitter: 1.0, kwPause: [1.0, 1.5] },
  敷衍:     { speed: 0.53, dwell: 0.94, pause: 0.00, del: 0.1, delAdd: 0.00, start: [0.3, 0.7], jitter: 0.55 },
  焦慮:     { speed: 1.00, dwell: 1.00, pause: 0.04, del: 2.5, delAdd: 0.22, start: [1.6, 3.0], jitter: 2.2, burst: [1, 3] },
  猶豫無奈: { speed: 1.45, dwell: 1.12, pause: 0.22, del: 1.0, delAdd: 0.02, start: [3.4, 6.0], jitter: 1.2, longPause: [1.4, 3.2] },
  干擾:     { speed: 1.60, dwell: 1.05, pause: 0.28, del: 1.4, delAdd: 0.03, start: [2.0, 4.5], jitter: 1.6, longPause: [1.2, 3.0] },
};
// 第二輪（TYPING_ROUND=2）：同一批人再打一輪，比較入戲——開心更輕快、生氣按得更重起手更急、
// 嘲諷在關鍵字前停更久、敷衍更快更不改。其餘心情和第一輪一樣。
const MOOD_R2 = {
  開心: { speed: 0.68, dwell: 0.64, pause: 0.005, del: 0.5, delAdd: 0.00, start: [0.9, 1.5], jitter: 0.7 },
  生氣: { speed: 0.60, dwell: 1.58, pause: 0.005, del: 1.2, delAdd: 0.04, start: [0.3, 0.7], jitter: 1.5 },
  嘲諷: { speed: 1.18, dwell: 1.38, pause: 0.00, del: 0.4, delAdd: 0.00, start: [2.4, 3.8], jitter: 0.9, kwPause: [1.1, 1.6] },
  敷衍: { speed: 0.51, dwell: 0.92, pause: 0.00, del: 0.05, delAdd: 0.00, start: [0.25, 0.6], jitter: 0.5 },
};
// 有效表現力：很平的人照指定心情打也會有一點差別。
const effScale = p => 0.45 + 0.6 * p.expressScale;
const eff = (p, f) => 1 + (f - 1) * effScale(p);
// 打錯率：平常的打錯率 × 倍數 + 另外加的；敷衍幾乎不改。
const delProb = (p, m) => Math.min(0.4, p.backspaceRate * (m.del < 0.5 ? m.del : eff(p, m.del)) + m.delAdd * effScale(p));
const pauseProb = (p, m, ch) => m.pause * (0.6 + p.pauseTendency) * (m.pause > 0.05 ? effScale(p) : 1) + (/[，、]/.test(ch) ? 0.06 : 0);

const HARD = { 真心開心: 0.08, 平靜自然: 0.0, 冷淡嘲諷: 0.2, 激動生氣: 0.1, 放棄委屈: 0.15 };
const NEAR = { 真心開心: ['激動生氣', '平靜自然'], 平靜自然: ['放棄委屈', '冷淡嘲諷'], 冷淡嘲諷: ['放棄委屈', '平靜自然'], 激動生氣: ['真心開心', '冷淡嘲諷'], 放棄委屈: ['冷淡嘲諷', '平靜自然'] };
// 打完自己校正：覺得像、說不準、像別的（很少，而且是接近的那一種）。
function selfCheck(p, target, rnd, { typingBaseline = false, distraction = false } = {}) {
  if (typingBaseline) { const r = rnd(); return r < 0.93 ? { value: 'fits', confirmed: target } : r < 0.98 ? { value: 'unsure', confirmed: '' } : { value: 'differs', confirmed: '放棄委屈' }; }
  if (distraction) { const r = rnd(); return r < 0.55 ? { value: 'fits', confirmed: target } : { value: 'unsure', confirmed: '' }; }
  const flat = p.expressScale < 0.45;
  let fit = { 普通: 0.88, 很有主見: 0.84, 常拿不定: 0.72, 很好說話: 0.95 }[p.correction] - (HARD[target] || 0) * (flat ? 1 : 0.4);
  const differs = p.correction === '很好說話' ? 0.01 : 0.035;
  const r = rnd();
  if (r < fit) return { value: 'fits', confirmed: target };
  if (r < fit + differs) { const n = NEAR[target] || []; return { value: 'differs', confirmed: n[Math.floor(rnd() * n.length)] || target }; }
  return { value: 'unsure', confirmed: '' };
}

// ---- 一個回合的按鍵時間表（離線試算和現場操作用同一張）----
// 每個鍵在第幾毫秒按下、第幾毫秒放開；快打時下一鍵可以在上一鍵放開前就按下（和真人一樣）。
// 事件：down/up（組字鍵）、comp（組字中的文字）、commit（選字送出）、pdown/pup（標點）、bsdown/bsup（刪除）。
const BOPO_CODES = ['Digit1','KeyQ','KeyA','KeyZ','Digit2','KeyW','KeyS','KeyX','KeyE','KeyD','KeyC','KeyR','KeyF','KeyV','Digit5','KeyT','KeyG','KeyB','KeyY','KeyH','KeyN','KeyU','KeyJ','KeyM','Digit8','KeyI','KeyK','Comma','Digit9','KeyO','KeyL','Period','Digit0','KeyP','Semicolon','Slash','Minus'];
const TONES = ['Space','Digit6','Digit3','Digit4','Digit7'];
const BOPO = 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ'.split(''), BOPO_V = 'ㄧㄨㄩㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ'.split('');
const CJ = '日月金木水火土竹戈十大中一弓人心手口尸廿山女田卜'.split('');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const WRONG = '的是在有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實日者意無力它與長把機十民第公此已工使情明性知全三又關點正業外將兩高間由問很最重並物手應戰向頭文體政美相見被利什二等產或新己制身果加';
const PUNCT = { '，': 'Comma', '。': 'Period', '！': 'Digit1', '？': 'Slash', '、': 'Backslash' };
function planTurn(p, turn, r) {
  // r = { rnd, gauss, uni }
  const round=turn.round||Number(process.env.TYPING_ROUND||1);
  let m = (round===2 && MOOD_R2[turn.emo]) || MOOD[turn.emo] || MOOD['平靜基準'];
  const a=ACTING[turn.emo]||{};m={...m,speed:m.speed*(a.speed||1),dwell:m.dwell*(a.dwell||1),start:m.start.map(v=>v*(a.start||1)),...(m.kwPause?{kwPause:m.kwPause.map(v=>v*(a.kw||1))}:{})};
  const pick = a => a[Math.floor(r.rnd() * a.length)];
  const ev = []; let t = r.uni(...m.start) * (p.speed === '慢' ? 1.15 : p.speed === '快' ? 0.85 : 1) * 1000;
  let lastCode = '';
  const dw = () => Math.max(35, p.dwellMs * eff(p, m.dwell) * Math.exp(r.gauss() * 0.18));
  const code = list => { let c; do c = pick(list); while (c === lastCode); lastCode = c; return c; };
  function comp(ch) {
    let shown = [], codes = [];
    if (p.ime === '注音' || p.ime === '觸控鍵盤') {
      const n = r.rnd() < 0.55 ? 2 : (r.rnd() < 0.7 ? 3 : 1);
      shown = [pick(BOPO), pick(BOPO_V), pick(BOPO_V)].slice(0, n); codes = shown.map(() => code(BOPO_CODES)); codes.push(code(TONES));
    } else if (p.ime === '倉頡・速成') {
      const n = p.typing === '雙手盲打' ? 2 : (r.rnd() < 0.6 ? 2 : 3);
      shown = Array.from({ length: n }, () => pick(CJ)); codes = shown.map(() => 'Key' + code(LETTERS).toUpperCase().replace(/^KEY/, '')); codes.push(code(['Space']));
    } else {
      const n = 2 + Math.floor(r.rnd() * 4);
      shown = Array.from({ length: n }, () => pick(LETTERS)); codes = shown.map(() => code(LETTERS.map(l => 'Key' + l.toUpperCase()))); codes.push(code(['Space']));
    }
    const per = p.msPerChar * eff(p, m.speed) * Math.exp(r.gauss() * 0.07 * m.jitter);
    const gap = per / codes.length;
    let text = '', lastDown = t;
    for (let k = 0; k < codes.length; k++) {
      const d = dw();
      ev.push({ t, k: 'down', code: codes[k] });
      if (k < shown.length) { text += shown[k]; ev.push({ t: t + 2, k: 'comp', text }); }
      ev.push({ t: t + d, k: 'up', code: codes[k] });
      lastDown = t;
      t += Math.max(18, gap * Math.exp(r.gauss() * 0.07 * m.jitter));
    }
    // 偶爾要多按一個數字鍵選字
    if (false) { t += r.uni(250, 700); const d = dw(), c = code(['Digit1', 'Digit2', 'Digit3']); ev.push({ t, k: 'down', code: c }); ev.push({ t: t + d, k: 'up', code: c }); lastDown = t; t += Math.max(18, gap); }
    // 按下聲調鍵／空白鍵（或選字鍵）那一刻就送出這個字；下一個字可以在這個鍵放開前開始打
    ev.push({ t: lastDown + 3, k: 'commit', text: ch });
    t = Math.max(t, lastDown + 8);
  }
  const chars = [...turn.target];
  const kwAt = turn.target.indexOf('太周到');
  // 個人回刪／停頓習慣每句有相近密度，位置隨機；避免短句幾次偶然回刪把平常基準扭曲。
  const shuffled = a => a.map(i=>({i,u:r.rnd()})).sort((a,b)=>a.u-b.u).map(o=>o.i);
  const eligible=chars.map((ch,i)=>/[一-鿿]/.test(ch)?i:-1).filter(i=>i>=0);
  const delAt=new Set(shuffled(eligible).slice(0,Math.round(eligible.length*delProb(p,m))));
  const pauseAt=new Set(shuffled(eligible.filter(i=>i<chars.length-1)).slice(0,Math.round(eligible.length*m.pause*(0.6+p.pauseTendency)*(m.pause>0.05?effScale(p):1))));
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (m.kwPause && i === kwAt) t += r.uni(...m.kwPause) * 1000 * Math.min(1.2, effScale(p));
    if (delAt.has(i)) {
      comp(pick([...WRONG]));
      t += r.uni(90, 160);
      // 焦慮的人發現打錯會連前面幾個字一起刪掉重打；其他人只刪打錯的那一個
      const back = m.burst ? Math.min(i, Math.floor(r.uni(m.burst[0], m.burst[1] + 1)) - 1) : 0;
      for (let b = 0; b <= back; b++) {
        const d = Math.max(35, p.dwellMs * eff(p, m.dwell) * 0.9);
        ev.push({ t, k: 'bsdown' }); ev.push({ t: t + d, k: 'bsup' });
        t += d + r.uni(45, 90);
      }
      t += r.uni(40, 85);
      for (let b = back; b >= 1; b--) { const prev = chars[i - b]; if (/[一-鿿]/.test(prev)) comp(prev); else { const c = PUNCT[prev] || 'KeyA', d = dw(); ev.push({ t, k: 'pdown', code: c, text: prev }); ev.push({ t: t + d, k: 'pup', code: c }); t += d + 20; } }
    }
    if (/[一-鿿]/.test(ch)) comp(ch);
    else {
      const per = p.msPerChar * eff(p, m.speed) * 0.6, d = dw(), c = PUNCT[ch] || 'KeyA';
      t += per * 0.3; ev.push({ t, k: 'pdown', code: c, text: ch }); ev.push({ t: t + d, k: 'pup', code: c }); t += Math.max(d, per * 0.7) + 5; lastCode = c;
    }
    if (pauseAt.has(i)) t += (m.longPause ? r.uni(...m.longPause) : r.uni(0.8, 2.2)) * 1000;
  }
  // 同一個鍵不能在放開前又按一次：照時間排好後檢查
  ev.sort((a, b) => a.t - b.t || (a.k === 'up' || a.k === 'pup' || a.k === 'bsup' ? -1 : 1));
  return ev;
}
// 照網站 extractMetrics 的公式，從時間表算出節奏數字（離線試算用）。
const {metricsOf}=require('./station_metrics.cjs');

module.exports = { ACTING, MOOD, effScale, eff, delProb, pauseProb, selfCheck, planTurn, metricsOf };
