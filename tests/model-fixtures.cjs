const M = require('../共同模型.js');
// 保留原測試的精確人數與分數：只改代碼，不改特徵、標籤或發布門檻。
function trainingId(value) {
  let id = String(value);
  while (M.isHoldout(id)) id += '-train';
  return id;
}
module.exports = {trainingId};
