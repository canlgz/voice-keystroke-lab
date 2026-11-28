/* Five-step UI state only. Acoustic rules and persisted records stay in VoiceCore. */
(function (root) {
  const targets = ["喜悅興奮", "平靜中性", "反諷嘲弄", "憤怒激動", "委屈難過"];
  const corrected = record => Boolean(record && (record.emotionFeedback === "unsure" ||
    (["fits", "differs"].includes(record.emotionFeedback) &&
    ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"].includes(record.confirmedEmotion))));
  const example = record => Boolean(record && (record.isPreset || record.inputMode !== "microphone"));
  function initial(calibrated = false) { return {calibrated, target:"", record:null, current:calibrated ? 2 : 1}; }
  function transition(state, action) {
    const s = {...state};
    switch (action.type) {
      case "reset": return initial(action.calibrated ?? s.calibrated);
      case "calibrated": return initial(action.valid);
      case "target":
        if (s.calibrated && s.current === 2) s.target = targets.includes(action.value) ? action.value : "";
        break;
      case "next": if (s.current === 2 && s.calibrated && targets.includes(s.target)) s.current = 3; break;
      case "record":
        if (!action.record) break;
        if (!action.history && !example(action.record) && (!s.calibrated || !targets.includes(s.target))) break;
        s.record = action.record;
        s.target = action.record.selfIntent || "";
        s.current = example(s.record) || corrected(s.record) ? 5 : 4;
        break;
      case "feedback":
        if (s.record) { s.record = action.record; s.current = corrected(s.record) || example(s.record) ? 5 : 4; }
        break;
      case "edit":
        if (action.step === 1) return {...initial(s.calibrated), current:1};
        if (action.step === 2 && s.calibrated) return {...initial(true), target:s.target};
        if (action.step === 3 && s.calibrated && targets.includes(s.target)) return {...s, record:null, current:3};
        if (action.step === 4 && s.record && !example(s.record)) s.current = 4;
        break;
    }
    return s;
  }
  function stepState(s, step) {
    if (step === s.current) return "active";
    if (example(s.record) && step < 4) return "pending";
    if (step < s.current) return "done";
    return "pending";
  }
  function comparison(ac = {}, base) {
    const valid = n => Number.isFinite(n) && n > 0;
    if (!base) return ["無法比較", "無法比較", "無法比較"];
    const pitch = valid(ac.meanF0) && valid(base.meanF0) ? 12 * Math.log2(ac.meanF0 / base.meanF0) : null;
    const speed = valid(ac.sylPerSec) && valid(base.sylPerSec) ? (ac.sylPerSec / base.sylPerSec - 1) * 10 : null;
    const span = Number.isFinite(ac.semitones) && ac.semitones >= 0 && valid(base.semitones) ? ac.semitones - base.semitones : null;
    return [pitch === null ? "無法比較" : `${pitch >= 0 ? "高" : "低"} ${Math.abs(pitch).toFixed(1)} 個半音`,
      speed === null ? "無法比較" : `${speed >= 0 ? "快" : "慢"} ${Math.abs(speed).toFixed(1)} 成`,
      span === null ? "無法比較" : `${span >= 0 ? "大" : "小"} ${Math.abs(span).toFixed(1)} 個半音`];
  }
  const api = {initial, transition, stepState, corrected, example, comparison, targets};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CalibrationFlow = api;
})(typeof window !== "undefined" ? window : globalThis);
