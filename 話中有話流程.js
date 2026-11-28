/* 對話頁管理顯示階段與回覆對照；聲學、校正有效性與基準比較沿用共用來源。 */
(function (root) {
  const flow = typeof module !== 'undefined' && module.exports ? require('./聲音校準流程.js') : root.CalibrationFlow;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const emotions = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  const defaultReplies = {
    '冷淡嘲諷': '你是對這件事有些不滿，還是在開玩笑呢？可以多說一點嗎？',
    '激動生氣': '你提到的安排似乎讓你很困擾。最希望先改哪一件事？',
    '放棄委屈': '你說的事情聽起來不輕鬆。需要一起想想怎麼分擔嗎？',
    '真心開心': '謝謝你告訴我！這件事對你來說感覺如何？',
    '平靜自然': '好喔收到！聽起來進度滿穩的，有需要幫忙隨時跟我說一聲～'
  };
  const replyForEmotion = (scene, emotion) => scene?.replies?.[emotion] || defaultReplies[emotion] || '我還不確定你的意思，可以多說一點嗎？';
  const literalReply = (scene, emotion, hasLexical) => !hasLexical
    ? '還沒有文字，無法只看字面回覆'
    : ['真心開心','平靜自然'].includes(emotion) && scene?.obliviousPositive
      ? scene.obliviousPositive : replyForEmotion(scene, emotion);
  function replyComparison(rec, scene, b) {
    const confirmed = rec.emotionFeedback === 'unsure' ? '' : rec.confirmedEmotion;
    const hasConfirmed = emotions.includes(confirmed);
    const machine = b.available ? b.topEmo : '';
    const hasLiteral = b.hasLexical && emotions.includes(b.lexTopEmo);
    let conclusion;
    if (!hasConfirmed) conclusion = rec.emotionFeedback === 'unsure'
      ? '自己也說不準，暫時無法比較回覆是否聽懂。'
      : '這次沒有自己的校正，暫時無法比較回覆是否聽懂。';
    else if (!machine) conclusion = '機器的線索不足，暫時無法比較回覆是否聽懂。';
    else if (!hasLiteral) conclusion = machine === confirmed
      ? '機器這次聽出話裡的意思了。沒有文字，無法比較是否有話中有話。'
      : '機器這次沒聽出自己校正的語氣。沒有文字，無法比較是否有話中有話。';
    // 比較語氣標籤，不比較句子：不同語氣可能共用同一句字面回覆。
    else if (machine === confirmed) conclusion = b.lexTopEmo === confirmed
      ? '機器這次聽出話裡的意思了。'
      : '話中有話：只看字面會回錯，但機器聽出來了。';
    else conclusion = b.lexTopEmo === confirmed
      ? '這句話字面和心裡想的一致，沒有話中有話。'
      : '話中有話：只看字面會回錯，機器這次也沒聽出來。';
    return {
      literalReply: literalReply(scene, b.lexTopEmo, hasLiteral),
      machineReply: replyForEmotion(scene, machine),
      confirmedReply: rec.emotionFeedback === 'unsure'
        ? '自己也說不準，所以沒有標準回覆。這種時候，對方最好先問清楚。'
        : hasConfirmed ? replyForEmotion(scene, confirmed) : '這次沒有自己的校正，所以沒有標準回覆。',
      conclusion
    };
  }
  const canAnalyze = rec => Boolean(rec && (flow.example(rec) || flow.corrected(rec)));
  function current({calibrated, target, record, pending = false, calibrating = false}) {
    if (calibrating) return 1;
    if (pending) return 4;
    if (record) return canAnalyze(record) ? 5 : 4;
    return !calibrated ? 1 : emotions.includes(target) ? 3 : 2;
  }
  function journey(current, example = false) {
    return ['校準','選情境與語氣','錄音','自己校正','看分析'].map((label,i) =>
      `<span class="vf-step ${current === i+1 ? 'active' : current > i+1 ? 'done' : ''}" ${current === i+1 ? 'aria-current="step"' : ''}><span aria-hidden="true">${['①','②','③','④','⑤'][i]}</span> ${label}<small>${current === i+1 ? '進行中' : current > i+1 ? (example ? '略過' : '已完成') : '待進行'}</small></span>`).join('<span class="vf-arr" aria-hidden="true">→</span>');
  }
  function correction(rec, b) {
    const target = emotions.includes(rec.intendedEmo) ? rec.intendedEmo : '';
    return `<section class="voice-assessment voice-correction" data-voice-correction data-awaiting-correction aria-label="④ 自己校正">
      <h3>④ 自己校正</h3><p>機器判讀：${escape(b.available ? b.label : '線索不足，暫時說不準')}</p>
      <div class="correction-choices" role="group" aria-label="三選一，校正自己的語氣">
        <div><button type="button" data-emotion-feedback="fits" aria-pressed="false">對，我就是${escape(target || '＿＿')}</button><label hidden>自己選的語氣<select data-fit-emotion><option selected>${escape(target)}</option></select></label></div>
        <div><button type="button" data-emotion-feedback="differs" aria-pressed="false">不對，我其實是＿＿</button><label>自己真正的語氣<select data-confirmed-emotion><option value="">請選一種語氣</option>${emotions.map(e=>`<option>${e}</option>`).join('')}</select></label></div>
        <button type="button" data-emotion-feedback="unsure" aria-pressed="false">說不準</button>
      </div><p data-feedback-status role="status">先選自己的感受，完成後才看對方回覆與分析。</p>
    </section>`;
  }
  function analysis(rec) {
    if (!canAnalyze(rec)) return '';
    return `<section class="chat-analysis" data-chat-analysis>
      <h3 tabindex="-1" data-analysis-title>⑤ 看分析</h3>
      ${flow.example(rec) ? '<p class="example-note">示範／上傳音檔，不需要校正，也不計入全班資料。</p>' : ''}
      <div class="chat-three" data-conclusion></div><p data-agreement></p>
      ${!rec.hasLexical || rec.lexicalText ? `<section class="chat-lexical" data-turn-lexical aria-label="補上自己說的話">${lexicalEditor(rec)}</section>` : ''}
      <div class="chat-replies" aria-label="字面、機器語氣與自己校正的三種回覆">
        <section><h4>只看字面，對方會這樣回</h4><div class="bubble" data-literal-reply></div></section>
        <section><h4>照機器聽到的語氣，對方會這樣回</h4><div class="bubble aware" data-aware-reply></div></section>
        <section><h4>照自己校正的語氣，對方該這樣回</h4><div class="bubble confirmed" data-confirmed-reply></div></section>
      </div><p data-conflict></p>

      <h4>跟自己平常比</h4><div class="chat-three" data-baseline-comparison></div>
      <p data-community-eligibility role="status"></p><p data-voice-community-progress role="status">目前沒有連線，看不到全班進度</p>
      <details class="more-fold chat-advanced"><summary>情緒線索占比、文字 × 語氣與判讀依據</summary>
        <h4>情緒線索占比</h4><p>占比是線索，不是準確率，也不是心情的定論。</p><div class="mini-bars" data-mini-bars></div>
        <h4>文字 × 語氣拉桿</h4><label>語氣權重 <span data-weight-label></span><input type="range" data-turn-range min="0" max="100" step="1" aria-label="聲音語調權重百分比"></label>
        <div class="dm-presets" data-turn-pills>${[0,65,100].map(w=>`<button type="button" class="dm-pill" data-w="${w}">${w === 0 ? '純文字' : w === 100 ? '純語氣' : '起始'} ${w}%</button>`).join('')}</div>
        <h4>判讀依據</h4><div data-evidence></div>
      <div class="fit-bar" data-fit><span>聽語氣的回覆貼切嗎？</span>${[['good','貼切'],['mid','普通'],['miss','沒懂我']].map(([v,label])=>`<button type="button" class="fit-btn ${v}" data-v="${v}" aria-pressed="false">${label}</button>`).join('')}</div>
      </details>
      <div class="chat-next"><button type="button" class="text-button" data-next-tone>同一情境換個語氣</button><button type="button" class="text-button" data-next-scene>換一個情境</button></div>
    </section>`;
  }
  function suggestedLine(scene, target, metadata) {
    if (!scene || scene.id === 'S4') return '';
    return metadata?.[scene.samples?.[target]]?.line || scene.refLine || '';
  }
  function lexicalEditor(rec, editing = false) {
    if (rec.lexicalText && !editing) return `<div class="chat-lexical-summary"><span>你說的是：『${escape(rec.lexicalText)}』</span><span>｜</span><button type="button" class="text-button" data-turn-lex-edit>修改</button></div>`;
    return `<p>機器沒聽清楚你說的字。你剛才說的是？</p>
      ${rec.suggestedLine ? `<button type="button" class="chat-lexical-suggest" data-turn-lex-suggest>就是這句：『${escape(rec.suggestedLine)}』</button>` : ''}
      <form data-turn-lex-form><label>自己說的話<input type="text" class="inline-lex-inp" data-turn-lex-inp value="${escape(rec.lexicalText || '')}" placeholder="輸入剛才實際說的話" required></label><button type="submit">用這句</button></form>
      <p data-turn-lex-status role="status"></p>`;
  }
  // 僅在使用者明確確認後呼叫；補字另存，不覆寫辨識器的原始逐字稿。
  function confirmLexical(rec, text, voiceCore) {
    const value = String(text || '').trim();
    if (!value) return false;
    const lr = voiceCore.analyzeChineseLexical(value, 'emo5');
    if (!lr.hasLexical) return false;
    rec.lexicalText = value;
    rec.lexicalProbs = lr.probs;
    rec.hasLexical = lr.hasLexical;
    rec.lexicalNote = lr.lexSummary;
    return true;
  }
  const api = {current, canAnalyze, journey, correction, analysis, suggestedLine, lexicalEditor, confirmLexical, replyForEmotion, literalReply, replyComparison, comparison:flow.comparison};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChatFlow = api;
})(typeof window !== 'undefined' ? window : globalThis);
