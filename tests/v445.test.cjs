// Run: node --test tests/v445.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('v4.45 ① 只標第 2 步的五顆語氣按鈕：校正卡也帶 data-target-emotion，不能一起抓而出錯', () => {
  const html = read('語調情緒解析室.html');
  const body = html.slice(html.indexOf('function markTargetProgress'), html.indexOf('$("targetOptions").onclick'));
  assert.match(body, /\$\("targetOptions"\)\.querySelectorAll\("button\[data-target-emotion\]"\)/);
  assert.doesNotMatch(body, /document\.querySelectorAll\("\[data-target-emotion\]"\)/);
});
test('v4.45 頁面自己的標示出錯時，進度列照樣更新；課堂標籤載入時換成實際的課堂代碼', () => {
  const js = read('共用.js');
  assert.match(js, /try \{ options\.onProgress\?\.\(progress\); \} catch \(e\) \{ console\.error\(e\); \}/);
  const mount = js.slice(js.indexOf('function mountHeaderCloudUI'), js.indexOf('const btn = document.createElement("button")'));
  assert.match(mount, /\[data-cloud-room-label\]"\)\.forEach\(el => \{ el\.textContent = getClassCode\(\); \}\)/);
  // 標籤要在「已經掛過就離開」之前更新。
  assert(mount.indexOf('data-cloud-room-label') < mount.indexOf('document.getElementById("cloudPill")'));
});
test('五頁（含 ⓪ 直接問 AI）顯示同一個版本號，資源的快取版本也一致', () => {
  const pages = ['直接問AI.html', 'index.html', '語調情緒解析室.html', '打字語氣測試.html', '情緒對話機器人.html'];
  const versions = pages.map(f => read(f).match(/id="verPill"[^>]*>v([0-9.]+)</)?.[1]);
  assert(versions[0]); assert.deepEqual(versions, pages.map(() => versions[0]));
  for (const f of pages) for (const m of read(f).matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g)) assert.equal(m[1], versions[0], f);
});
