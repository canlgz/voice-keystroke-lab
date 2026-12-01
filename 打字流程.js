// ③ 的校準、差異文字與完成表資料；不保存、不上傳，也不改寫受試者輸入。
var TypingJourney = (() => {
  const model = TypingCommunityModel;
  function validBases(records, participantId) {
    return records.filter(r => r.participantId === participantId && r.g === 'B' && model.baselineFor([r], participantId));
  }
  function baseline(records, participantId) {
    const rows = validBases(records, participantId);
    if (new Set(rows.map(r => r.trialId || r.id || r.uid)).size < 2) return null;
    return model.baselineFor(rows, participantId);
  }
  function calibrationText(records, participantId) {
    const base = baseline(records, participantId);
    return base ? `✓ 已校準｜平常每字 ${Math.round(base.msPerChar)} 毫秒・按鍵停留 ${Math.round(base.meanDwell)} 毫秒` : '';
  }
  const targetEmotion = record => record.g === 'N' ? '平靜自然' : model.EMO_MAP[record.emo] || '';
  function comparison(record, base) {
    if (!base || !model.features(record, base) || !Number.isFinite(record.pauseCount) || !(record.charCount > 0)) return '無法比較';
    const speed = record.msPerChar / base.msPerChar - 1;
    // 長停頓依這句字數換算基準次數；刪改為比例差（百分點），避免零基準除以零。
    const pauses = record.pauseCount - base.pausePer10 * record.charCount / 10;
    const deletes = record.delRatio - base.delRatio;
    const num = value => Number(Math.abs(value).toFixed(1));
    return `每字${speed >= 0 ? '慢' : '快'} ${num(speed * 10)} 成・長停頓${pauses >= 0 ? '多' : '少'} ${num(pauses)} 次・刪改${deletes >= 0 ? '多' : '少'} ${num(deletes)}%`;
  }
  function feedback(record, value, confirmed) {
    if (!['fits','differs','unsure'].includes(value) || (value !== 'unsure' && !model.labels.includes(confirmed))) return false;
    record.emotionFeedback = value;
    record.confirmedEmotion = value === 'unsure' ? '' : confirmed;
    record.immersion = record.selfRating = value === 'fits' ? 3 : 1;
    return true;
  }
  function analyze(record, records, activeModel) {
    const base = model.baselineFor(records, record.participantId);
    const shared = base && model.accepts(activeModel) ? model.predict(activeModel, record, base) : null;
    const state = {cleanCount:0, cleanSamples:[], speakerBaselines:base ? {
      [String(record.who || '同學').trim().replace(/#R\d+$/i, '').trim() || '同學']:{refSpd:base.msPerChar,refDw:base.meanDwell}
    } : {}};
    // 手寫規則：有個人基準就比「和自己平常差多少」；沒有基準才退回舊的固定規則。
    const own = !shared && base ? TypingCalibrationEngine.rhythmFromBaseline(model.features(record, base)) : null;
    const probs = shared?.probs || own || TypingCalibrationEngine.analyzeTypingWithClassModel(record, {who:record.who, text:record.typed}, state).rhythmProbs;
    const machine = shared?.top || model.labels.slice().sort((a,b)=>probs[b]-probs[a])[0];
    const target = targetEmotion(record);
    const correction = record.emotionFeedback === 'unsure' ? '說不準／只是照打' : record.confirmedEmotion || '未校正';
    return {target, machine, source:shared ? '共同準則' : '手寫規則', correction,
      agrees:target === machine && machine === record.confirmedEmotion && record.emotionFeedback !== 'unsure', comparison:comparison(record, base)};
  }

  // ===== 自由打字（v4.53）：自己的話＋四象限自評。這些紀錄另外看，不進現在的五類共同準則。 =====
  const num = v => Number.isFinite(v);
  const med = xs => { const a = xs.slice().sort((x,y)=>x-y), m = Math.floor(a.length/2); return a.length % 2 ? a[m] : (a[m-1]+a[m])/2; };
  // 四象限：valence（-1 不舒服～1 舒服）、arousal（-1 平靜～1 激動）。
  // 換成五類只為了和舊資料對得上；「字面和心情不一樣」象限上選不出來，要另外勾。
  function affectToEmotion(valence, arousal, mismatch) {
    if (!num(valence) || !num(arousal)) return '';
    if (mismatch) return '冷淡嘲諷';
    if (Math.hypot(valence, arousal) < 0.3) return '平靜自然';
    if (arousal >= 0) return valence >= 0 ? '真心開心' : '激動生氣';
    return valence >= 0 ? '平靜自然' : '放棄委屈';
  }
  function describeAffect(valence, arousal) {
    if (!num(valence) || !num(arousal)) return '';
    const word = (v, neg, pos) => Math.abs(v) < 0.2 ? '' : `${Math.abs(v) < 0.6 ? '有點' : '很'}${v < 0 ? neg : pos}`;
    const parts = [word(valence, '不舒服', '舒服'), word(arousal, '平靜', '激動')].filter(Boolean);
    return parts.length ? parts.join('、') : '在正中間，沒有特別的感覺';
  }
  // 更細的節奏：前半後半的快慢、一口氣打幾鍵、想很久的停頓、刪掉重打幾段。只用按鍵時間，不看內容。
  function fineRhythm(keys, pauseMs = 600) {
    const ks = (keys || []).filter(k => k && num(k.down));
    if (ks.length < 4) return null;
    const gaps = ks.slice(1).map((k, i) => k.down - ks[i].down).filter(g => g >= 0);
    if (gaps.length < 3) return null;
    const half = Math.floor(gaps.length / 2);
    const firstHalfGap = med(gaps.slice(0, half)), secondHalfGap = med(gaps.slice(half));
    const bursts = [1];
    gaps.forEach(g => { if (g >= pauseMs) bursts.push(1); else bursts[bursts.length - 1]++; });
    let delRuns = 0, maxDelRun = 0, run = 0;
    ks.forEach(k => { if (k.del) { run++; if (run === 1) delRuns++; maxDelRun = Math.max(maxDelRun, run); } else run = 0; });
    return {firstHalfGap:Math.round(firstHalfGap), secondHalfGap:Math.round(secondHalfGap),
      halfRatio:firstHalfGap > 0 ? Number((secondHalfGap / firstHalfGap).toFixed(2)) : null,
      burstCount:bursts.length, meanBurstKeys:Number((ks.length / bursts.length).toFixed(1)),
      thinkPauseCount:gaps.filter(g => g >= 2000).length, delRuns, maxDelRun};
  }
  const freeKeys = ['msPerChar','meanDwell','rhythmCV','pausePer10','delRatio'];
  // 自由打字的「平常」：同一個人、同一輪的暖身題（開頭和結尾各一題）取中位數。
  function freeBaseline(records, participantId, roundNo) {
    const rows = (records || []).filter(r => r && r.free && r.promptRole === 'base' && r.participantId === participantId &&
      (roundNo == null || (r.roundNo || 1) === roundNo) && freeKeys.every(k => num(r[k]) && r[k] >= 0) && r.msPerChar > 0 && r.meanDwell > 0);
    if (!rows.length) return null;
    return {...Object.fromEntries(freeKeys.map(k => [k, med(rows.map(r => r[k]))])), count:rows.length};
  }
  function fineText(fine) {
    if (!fine) return '按鍵太少，看不出細節';
    const pace = fine.halfRatio == null ? '' : fine.halfRatio >= 1.25 ? '後半變慢' : fine.halfRatio <= 0.8 ? '後半變快' : '前後差不多';
    return [pace, `一口氣約 ${fine.meanBurstKeys} 鍵`, `想很久（2 秒以上）${fine.thinkPauseCount} 次`, `刪掉重打 ${fine.delRuns} 段`].filter(Boolean).join('・');
  }
  return {validBases, baseline, calibrationText, targetEmotion, comparison, feedback, analyze,
    affectToEmotion, describeAffect, fineRhythm, freeBaseline, fineText};
})();
if (typeof module !== 'undefined') module.exports = TypingJourney;
