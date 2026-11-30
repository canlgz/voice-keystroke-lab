// 新版判讀（草稿，只在考卷上比成績，網站還沒有使用）。
// 只重寫兩塊：聲音給分、字面與聲音合併。校準、量聲音、字面給分都沿用現行版。
// 純函式：不讀寫任何儲存、不連網路。之後要搬進 共用.js 時，這兩個函式可以原樣搬。
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];

// 每種語氣「和自己平常比」的典型樣子。數字是手訂的整數級距，不是從考卷逐題擬合。
//   音高：比校準高（＋）或低（－）幾個半音
//   停頓：句子裡停頓佔的比例
//   音量：比校準大聲（＋）或小聲（－）幾 dB；校準沒有存音量時不看這一項
const 典型 = {
  真心開心: { 音高: 3.5, 停頓: 0.08, 音量: 2 },
  平靜自然: { 音高: 0.3, 停頓: 0.06, 音量: 0 },
  冷淡嘲諷: { 音高: -0.3, 停頓: 0.20, 音量: -0.5 },
  激動生氣: { 音高: 2.5, 停頓: 0.06, 音量: 5 },
  放棄委屈: { 音高: -2.4, 停頓: 0.20, 音量: -3.5 }
};
// 差多少算「差一級」。
const 尺度 = { 音高: 2.5, 停頓: 0.12, 音量: 3.5 };

function 聲音給分(ac, base) {
  const ok = ac && base && base.meanF0 > 50 && ac.meanF0 > 50 && (ac.speechSpanSec ?? 0) >= 0.8 &&
    (ac.voicedFraction ?? 0) >= 0.12 && (ac.rawMeanDb ?? -100) > -55 && (ac.clippedFraction ?? 0) < 0.1;
  if (!ok) return { valid: false, probs: Object.fromEntries(EMOS.map(e => [e, 20])), 線索: {} };
  const 線索 = {
    音高: 12 * Math.log2(ac.meanF0 / base.meanF0),
    停頓: (ac.pauseRatioPct ?? 0) / 100
  };
  if (Number.isFinite(base.rawMeanDb) && Number.isFinite(ac.rawMeanDb)) 線索.音量 = ac.rawMeanDb - base.rawMeanDb;
  const raw = EMOS.map(e => {
    let d = 0;
    for (const k of Object.keys(線索)) d += ((線索[k] - 典型[e][k]) / 尺度[k]) ** 2;
    return Math.exp(-0.5 * Math.min(d, 60)) + 0.01;
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  return { valid: true, 線索, probs: Object.fromEntries(EMOS.map((e, i) => [e, raw[i] / sum * 100])) };
}

// 合併：不再取平均。
// 1. 字面是好話或客套話時，本來就可能是反話：
//    稱讚的字，有可能其實是嘲諷；「沒關係」這類字，有可能其實是委屈。先把這個可能性留給字面那一軌。
// 2. 再讓聲音去挑：兩軌相乘，兩邊都說得通的語氣才會勝出。
//    聲音沒有明顯方向時（五種差不多），相乘後仍是字面的第一名。
const 藏反話 = 0.6;   // 好話裡藏嘲諷、客套話裡藏委屈的可能性，相對於照字面解讀
const 字面底分 = 3;   // 字面給 0 分的語氣仍留一點可能，避免聲音完全沒有發言權
const 沒有情緒字 = { 真心開心: 17, 平靜自然: 32, 冷淡嘲諷: 17, 激動生氣: 17, 放棄委屈: 17 };
// 3. 句子裡一個情緒字眼都沒有時（matchedKeyword 為 false），字面其實沒有線索，
//    不該很肯定地說「平靜」；這時只給平靜一點點優勢，主要聽聲音。
function 合併(lexProbs, vocProbs, hasLexical, voiceValid, matchedKeyword = true) {
  if (!hasLexical && !voiceValid) return { probs: null, top: '' };
  if (!hasLexical) return 排名(vocProbs);
  if (!voiceValid) return 排名(lexProbs);
  const lex = matchedKeyword ? { ...lexProbs } : { ...沒有情緒字 };
  lex.冷淡嘲諷 = Math.max(lex.冷淡嘲諷 || 0, 藏反話 * (lex.真心開心 || 0));
  lex.放棄委屈 = Math.max(lex.放棄委屈 || 0, 藏反話 * (lex.平靜自然 || 0));
  return 排名(Object.fromEntries(EMOS.map(e => [e, ((lex[e] || 0) + 字面底分) * (vocProbs[e] || 0)])));
}
function 排名(raw) {
  const sum = EMOS.reduce((n, e) => n + (raw[e] || 0), 0) || 1;
  const probs = Object.fromEntries(EMOS.map(e => [e, (raw[e] || 0) / sum * 100]));
  return { probs, top: EMOS.slice().sort((a, b) => probs[b] - probs[a])[0] };
}

// 給 評分.cjs 用的接口。看音量 = true 時，考卷裡的校準沒有存音量，
// 改用「同一個人的平靜句平均音量」代替（只有考卷這樣做；真人資料之後會直接有校準音量）。
function 做版本(名稱, 看音量) {
  let 平常音量 = null;
  if (看音量) {
    const 題 = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '語音考卷.json'), 'utf8')).題目;
    const acc = {};
    題.filter(q => q.目標語氣 === '平靜自然').forEach(q => (acc[q.人] || (acc[q.人] = [])).push(q.聲音.rawMeanDb));
    平常音量 = Object.fromEntries(Object.entries(acc).map(([p, v]) => [p, v.reduce((a, b) => a + b, 0) / v.length]));
  }
  return { 名稱, 判讀(q, { V, top }) {
    const base = 看音量 && 平常音量[q.人] != null ? { ...q.校準, rawMeanDb: q.校準.rawMeanDb ?? 平常音量[q.人] } : { ...q.校準, rawMeanDb: undefined };
    const voc = 聲音給分(q.聲音, base);
    const lex = V.analyzeChineseLexical(q.文字, 'emo5');
    const m = 合併(lex.probs, voc.probs, lex.hasLexical, voc.valid, lex.matchedKeyword);
    return { 聲音: voc.valid ? top(voc.probs) : '', 字面: lex.hasLexical ? top(lex.probs) : '', 答案: m.top };
  } };
}

module.exports = { EMOS, 典型, 尺度, 聲音給分, 合併, 做版本, ...做版本('新版-不看音量', false) };
