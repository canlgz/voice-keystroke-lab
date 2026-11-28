/* ①②共用校正介面；只在選定語氣或「說不準」時提交既有欄位。 */
(function (root) {
  const emotions = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function render(b, record, targetEmotion) {
    const target = emotions.includes(targetEmotion) ? targetEmotion : '';
    const feedback = record.emotionFeedback || '';
    const confirmed = record.confirmedEmotion || '';
    return `<section class="voice-assessment voice-correction" data-voice-correction data-target-emotion="${esc(target)}" data-awaiting-correction aria-label="④ 自己校正">
      <div class="va-title"><b>④ 自己校正</b></div>
      <p class="va-result">機器聽起來：${esc(b.available === false ? '線索不足，暫時說不準' : b.label)}</p>
      <div class="correction-choices" role="group" aria-label="校正自己的語氣" ${!target ? 'hidden' : ''}>
        ${target ? `<button type="button" data-emotion-feedback="fits" aria-pressed="${feedback === 'fits'}">對，我就是${esc(target)}</button>
        <button type="button" data-emotion-feedback="differs" aria-pressed="${feedback === 'differs'}" aria-expanded="${feedback === 'differs'}">不對，我其實是別的</button>` : ''}
        ${target ? `<button type="button" data-emotion-feedback="unsure" aria-pressed="${feedback === 'unsure'}">說不準</button>` : ''}
      </div>
      <div class="correction-alternatives" data-correction-alternatives ${target && feedback !== 'differs' ? 'hidden' : ''}>
        <p>我當時的語氣是：</p><div class="correction-emotions" role="group" aria-label="我當時的語氣是">
        ${emotions.filter(e => e !== target).map(e => `<button type="button" data-correction-emotion="${e}" aria-pressed="${feedback === 'differs' && confirmed === e}">${e}</button>`).join('')}
        </div>
      </div>
      ${!target ? `<div class="correction-choices"><button type="button" data-emotion-feedback="unsure" aria-pressed="${feedback === 'unsure'}">說不準</button></div>` : ''}
      <p data-feedback-status role="status">${feedback ? `已記錄：${esc(feedback === 'unsure' ? '說不準' : confirmed)}。` : '先選自己的感受，完成後才看回覆與分析。'}</p>
      <p class="community-eligibility" data-community-eligibility role="status"></p>
      <p class="community-note" data-voice-community-progress role="status" hidden></p>
    </section>`;
  }
  function bind(card, onFeedback) {
    const target = card.dataset.targetEmotion || '';
    const choices = card.querySelectorAll('[data-emotion-feedback]');
    const alternatives = card.querySelector('[data-correction-alternatives]');
    const tones = card.querySelectorAll('[data-correction-emotion]');
    const different = card.querySelector('[data-emotion-feedback="differs"]');
    const status = card.querySelector('[data-feedback-status]');
    const commit = (value, confirmed = '') => {
      choices.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.emotionFeedback === value)));
      tones.forEach(button => button.setAttribute('aria-pressed', String(value === 'differs' && button.dataset.correctionEmotion === confirmed)));
      alternatives.hidden = Boolean(target && value !== 'differs');
      different?.setAttribute('aria-expanded', String(!alternatives.hidden));
      status.textContent = `已記錄：${value === 'unsure' ? '說不準' : confirmed}。`;
      onFeedback(value, confirmed);
    };
    choices.forEach(button => { button.onclick = () => {
      const value = button.dataset.emotionFeedback;
      if (value === 'differs') {
        alternatives.hidden = false;
        choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice === button)));
        tones.forEach(tone => tone.setAttribute('aria-pressed', 'false'));
        different.setAttribute('aria-expanded', 'true');
        status.textContent = '請在下方選出自己當時的語氣，選好才會記錄。';
        tones[0]?.focus();
      } else if (value === 'unsure' || emotions.includes(target)) commit(value, value === 'fits' ? target : '');
    }; });
    tones.forEach(button => { button.onclick = () => commit('differs', button.dataset.correctionEmotion); });
  }
  const api = {render, bind};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VoiceCorrection = api;
})(typeof window !== 'undefined' ? window : globalThis);
