/* 對話頁管理顯示階段與回覆對照；聲學、校正有效性與基準比較沿用共用來源。 */
(function (root) {
  const flow = typeof module !== 'undefined' && module.exports ? require('./聲音校準流程.js') : root.CalibrationFlow;
  const correctionUI = typeof module !== 'undefined' && module.exports ? require('./語音校正.js') : root.VoiceCorrection;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const emotions = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  const MACHINE_INITIAL_WEIGHT = 65;
  const defaultReplies = {
    '冷淡嘲諷': '你是對這件事有些不滿，還是在開玩笑呢？可以多說一點嗎？',
    '激動生氣': '你提到的安排似乎讓你很困擾。最希望先改哪一件事？',
    '放棄委屈': '你說的事情聽起來不輕鬆。需要一起想想怎麼分擔嗎？',
    '真心開心': '謝謝你告訴我！這件事對你來說感覺如何？',
    '平靜自然': '好喔收到！聽起來進度滿穩的，有需要幫忙隨時跟我說一聲～'
  };
  // 對方把話當成稱讚／沒事時會說的話：三格共用同一句，去掉資料裡附帶的旁白括號。
  const faceValueReply = scene => String(scene?.obliviousPositive || '').replace(/（[^）]*）\s*$/, '').trim();
  const replyForEmotion = (scene, emotion) => scene?.replies?.[emotion]
    || (['真心開心','平靜自然'].includes(emotion) && faceValueReply(scene))
    || defaultReplies[emotion] || '我還不確定你的意思，可以多說一點嗎？';
  const literalReply = (scene, emotion, hasLexical) => !hasLexical
    ? '還沒有文字，無法只看字面回覆' : replyForEmotion(scene, emotion);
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
    return correctionUI.render(b, rec, rec.intendedEmo);
  }

  function analysis(rec) {
    if (!canAnalyze(rec)) return '';
    const example = flow.example(rec);
    const lexical = !rec.hasLexical || rec.lexicalText
      ? `<section class="chat-lexical" data-turn-lexical aria-label="補上自己說的話">${lexicalEditor(rec)}</section>` : '';
    return `<section class="chat-analysis" data-chat-analysis>
      <header class="chat-analysis-header">
        <h3 tabindex="-1" data-analysis-title>⑤ 看分析</h3>
        ${example ? '<p class="example-note">示範／上傳僅供比較，不計入共同數據庫、只留在這台裝置。</p>' : ''}
        ${!example ? `<div class="chat-save-badge" aria-label="存檔提醒">${correctionUI.saveStatus(rec)}</div>` : ''}
        ${!example ? '<button type="button" class="text-button" data-edit-correction>修改自己的校正</button>' : ''}
      </header>
      <div class="chat-conclusion-row">
        <div class="chat-three" data-conclusion></div>
        <p class="chat-verdict"><span data-agreement></span><span data-conflict></span></p>
      </div>
      ${!rec.hasLexical ? lexical : ''}
      <div class="chat-analysis-main">
      <section class="chat-mixer" aria-label="調調看">
        <h4>調調看：多看字面，還是多聽語氣？</h4>
        <div class="chat-mixer-labels"><span>只看字面</span><output data-weight-label></output><span>只聽語氣</span></div>
        <div class="chat-range-wrap" style="--initial-weight:${MACHINE_INITIAL_WEIGHT}%">
          <input type="range" data-turn-range min="0" max="100" step="1" value="${MACHINE_INITIAL_WEIGHT}" aria-label="聲音語調權重百分比" aria-valuetext="語氣 ${MACHINE_INITIAL_WEIGHT}%，字面 ${100-MACHINE_INITIAL_WEIGHT}%" ${!rec.hasLexical ? 'disabled' : ''}>
          <div class="chat-range-scale"><span data-initial-marker>一開始</span></div>
          <button type="button" class="text-button" data-reset-weight hidden>回到一開始</button>
        </div>
        <div class="chat-mix-scroll" role="region" aria-label="字面與語氣佔比對照表，可左右捲動" tabindex="0">
          <table class="chat-mix-table" data-mix-table>
            <caption class="sr-only">五種情緒的字面、目前混合比例與語氣線索佔比</caption>
            <colgroup><col class="mix-emotion"><col class="mix-endpoint"><col class="mix-current"><col class="mix-endpoint"></colgroup>
            <thead><tr><th scope="col">情緒</th><th scope="col">只看字面</th><th scope="col" class="mix-current">現在這個比例</th><th scope="col">只聽語氣</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <p data-mix-note tabindex="0"><span data-weight-unavailable ${rec.hasLexical ? 'hidden' : ''}>補上你說的話，才能比較字面與語氣</span><span data-mix-formula></span></p>
        <p class="chat-mixer-hint" tabindex="0" title="一開始：字面 35%／語氣 65%；拉動只改現在佔比與機器回覆，自己的校正不變。佔比是線索，不是準確率。"><span data-initial-weight>起始${100-MACHINE_INITIAL_WEIGHT}／${MACHINE_INITIAL_WEIGHT}</span>；只改佔比與回覆。佔比是線索，不是準確率。</p>
      </section>
      <div class="chat-replies" aria-label="字面、機器語氣與自己校正的三種回覆">
        <h4>對方會怎麼回</h4>
        <section class="chat-reply-primary"><h5>照機器現在聽到的</h5><div class="bubble aware" data-aware-reply></div></section>
        <section class="chat-reply-secondary"><h5>只看字面</h5><div class="bubble" data-literal-reply tabindex="0"></div></section>
        <section class="chat-reply-secondary ${example || rec.emotionFeedback === 'unsure' || !emotions.includes(rec.confirmedEmotion) ? 'chat-reply-unconfirmed' : ''}"><h5>照自己校正</h5><div class="bubble confirmed" data-confirmed-reply tabindex="0"></div></section>
      </div>
      </div>
      <div class="chat-next"><button type="button" class="text-button" data-next-tone>同一情境換個語氣</button><button type="button" class="text-button" data-next-scene>換一個情境</button></div>
      <details class="more-fold chat-advanced"><summary>更多：跟自己平常比、判讀依據、資料有沒有被採用</summary>
        ${rec.hasLexical ? lexical : ''}
        <h4>跟自己平常比</h4><div class="chat-three" data-baseline-comparison></div>
        <h4>判讀依據</h4><div data-evidence></div>
        <div class="mini-bars" data-mini-bars></div>
        <div class="fit-bar" data-fit><span>聽語氣的回覆貼切嗎？</span>${[['good','貼切'],['mid','普通'],['miss','沒懂我']].map(([v,label])=>`<button type="button" class="fit-btn ${v}" data-v="${v}" aria-pressed="false">${label}</button>`).join('')}</div>
        <p data-community-eligibility role="status"></p><p data-voice-community-progress role="status">目前沒有連線，看不到共同數據庫進度</p>
        ${!example ? `<p data-feedback-status role="status">已記錄：${escape(rec.emotionFeedback === 'unsure' ? '說不準' : rec.confirmedEmotion)}。</p>${correctionUI.saveStatus(rec)}` : ''}
      </details>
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
  const api = {MACHINE_INITIAL_WEIGHT, current, canAnalyze, journey, correction, analysis, suggestedLine, lexicalEditor, confirmLexical, replyForEmotion, literalReply, replyComparison, comparison:flow.comparison};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChatFlow = api;
})(typeof window !== 'undefined' ? window : globalThis);
