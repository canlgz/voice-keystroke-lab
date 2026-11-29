/* ①②③共用校正介面；只在選定語氣或「說不準」時提交既有欄位。 */
(function (root) {
  const emotions = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function saveStatus(record) {
    const status = root.ClassroomCloud?.getUploadState?.(record.uid);
    return `<p data-save-status="${esc(record.uid)}" role="status" ${status ? '' : 'hidden'}>${esc(status?.text || '')}</p>`;
  }
  function render(b, record, targetEmotion, options = {}) {
    const typing = options.mode === "typing";
    const baseline = typing && record.g === "B";
    const key = n => typing ? `<kbd>${n}</kbd> ` : "";
    const target = emotions.includes(targetEmotion) ? targetEmotion : '';
    const feedback = record.emotionFeedback || '';
    const confirmed = record.confirmedEmotion || '';
    return `<section class="voice-assessment voice-correction" data-voice-correction data-target-emotion="${esc(target)}" data-awaiting-correction aria-label="④ 自己校正">
      <div class="va-title"><b>④ 自己校正（選完自動存檔）</b></div>
      ${typing || !feedback ? '' : `<p class="va-result">機器聽起來：${esc(b.available === false ? '線索不足，暫時說不準' : b.label)}</p>`}
      <div class="correction-choices" role="group" aria-label="校正自己的語氣" ${!target ? 'hidden' : ''}>
        ${target ? `<button type="button" data-emotion-feedback="fits" aria-pressed="${feedback === 'fits'}">${key(1)}${typing ? baseline ? "對，就是平常的樣子" : `對，我是帶著『${esc(target)}』打的` : `對，我就是${esc(target)}`}</button>
        <button type="button" data-emotion-feedback="differs" aria-pressed="${feedback === 'differs'}" aria-expanded="${feedback === 'differs'}">${key(2)}${baseline ? "不對，我其實帶著別的心情" : "不對，我其實是別的"}</button>` : ''}
        ${target ? `<button type="button" data-emotion-feedback="unsure" aria-pressed="${feedback === 'unsure'}">${key(3)}${typing && !baseline ? "說不準／只是照打" : "說不準"}</button>` : ''}
      </div>
      <div class="correction-alternatives" data-correction-alternatives ${target && feedback !== 'differs' ? 'hidden' : ''}>
        <p>我當時的語氣是：</p><div class="correction-emotions" role="group" aria-label="我當時的語氣是">
        ${emotions.filter(e => e !== target).map((e, i) => `<button type="button" data-correction-emotion="${e}" aria-pressed="${feedback === 'differs' && confirmed === e}">${key(i + 1)}${e}</button>`).join('')}
        </div>
      </div>
      ${!target ? `<div class="correction-choices"><button type="button" data-emotion-feedback="unsure" aria-pressed="${feedback === 'unsure'}">${key(3)}${typing && !baseline ? "說不準／只是照打" : "說不準"}</button></div>` : ''}
      <p data-feedback-status role="status">${feedback ? `已記錄：${esc(feedback === 'unsure' ? '說不準' : confirmed)}。` : typing ? '選完才會存檔，才能進下一回合。按 1＝對、2＝不對、3＝說不準；展開後按 1–4 選語氣。' : '選完才會存檔，也才看得到分析。'}</p>
      ${saveStatus(record)}
      <p class="community-eligibility" data-community-eligibility role="status"></p>
      <p class="community-note" data-voice-community-progress role="status" hidden></p>
    </section>`;
  }
  function bind(card, onFeedback, options = {}) {
    let finished = false;
    let choosingAlternative = false;
    const target = card.dataset.targetEmotion || '';
    const choices = card.querySelectorAll('[data-emotion-feedback]');
    const alternatives = card.querySelector('[data-correction-alternatives]');
    const tones = card.querySelectorAll('[data-correction-emotion]');
    const different = card.querySelector('[data-emotion-feedback="differs"]');
    const status = card.querySelector('[data-feedback-status]');
    const commit = (value, confirmed = '') => {
      if (options.once && finished) return;
      finished = true;
      choices.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.emotionFeedback === value)));
      tones.forEach(button => button.setAttribute('aria-pressed', String(value === 'differs' && button.dataset.correctionEmotion === confirmed)));
      alternatives.hidden = Boolean(target && value !== 'differs');
      different?.setAttribute('aria-expanded', String(!alternatives.hidden));
      status.textContent = `已記錄：${value === 'unsure' ? '說不準' : confirmed}。`;
      onFeedback(value, confirmed);
    };
    choices.forEach(button => { button.onclick = () => {
      const value = button.dataset.emotionFeedback;
      if (options.once && finished) return;
      if (value === 'differs') {
        choosingAlternative = true;
        alternatives.hidden = false;
        choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice === button)));
        tones.forEach(tone => tone.setAttribute('aria-pressed', 'false'));
        different.setAttribute('aria-expanded', 'true');
        status.textContent = '請在下方選出自己當時的語氣，選好才會存檔。';
        tones[0]?.focus();
      } else if (value === 'unsure' || emotions.includes(target)) commit(value, value === 'fits' ? target : '');
    }; });
    tones.forEach(button => { button.onclick = () => commit('differs', button.dataset.correctionEmotion); });
    // 打字站採局部鍵盤事件：離開校正區即不攔鍵，語音頁維持既有行為。
    if (options.keyboard) card.onkeydown = event => {
      if (finished || event.isComposing || event.keyCode === 229 || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const tag = event.target?.tagName;
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && event.target.type !== 'checkbox') || event.target?.isContentEditable) return;
      const button = choosingAlternative ? tones[Number(event.key) - 1] : choices[Number(event.key) - 1];
      if (!/^[1-4]$/.test(event.key) || !button) return;
      event.preventDefault();
      button.onclick();
    };
  }
  const api = {render, bind, saveStatus};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VoiceCorrection = api;
})(typeof window !== 'undefined' ? window : globalThis);
