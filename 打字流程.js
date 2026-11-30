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
  return {validBases, baseline, calibrationText, targetEmotion, comparison, feedback, analyze};
})();
if (typeof module !== 'undefined') module.exports = TypingJourney;
