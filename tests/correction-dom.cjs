// Minimal DOM adapter for the shared correction event handlers.
const VoiceCorrection = require('../語音校正.js');
function correctionDOM(target = '') {
  const node = dataset => ({dataset, hidden:false, setAttribute(k,v){this[k]=v;}, focus(){this.focused=true;}});
  const buttons = (target ? ['fits','differs','unsure'] : ['unsure']).map(emotionFeedback=>node({emotionFeedback}));
  const tones = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'].filter(e=>e!==target).map(correctionEmotion=>node({correctionEmotion}));
  const status = {}, alternatives = {hidden:Boolean(target)};
  const card = {dataset:{targetEmotion:target}, matches:s=>s==='[data-voice-correction]',
    querySelectorAll:s=>s==='[data-emotion-feedback]'?buttons:s==='[data-correction-emotion]'?tones:[],
    querySelector:s=>({'[data-correction-alternatives]':alternatives,'[data-feedback-status]':status})[s] || buttons.find(b=>s===`[data-emotion-feedback="${b.dataset.emotionFeedback}"]`) || tones.find(b=>s===`[data-correction-emotion="${b.dataset.correctionEmotion}"]`)};
  return {card,buttons,tones,status,alternatives};
}
module.exports = {VoiceCorrection,correctionDOM};
