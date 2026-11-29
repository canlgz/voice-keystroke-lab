// No server or cloud connection: Chrome requests are fulfilled from local files over CDP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'community-ui-'));
const origin = 'http://127.0.0.1:56035';
const chrome = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--host-resolver-rules=MAP * ~NOTFOUND',
  '--autoplay-policy=no-user-gesture-required', '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
const chromeExit = new Promise(resolve => { chrome.once('exit', resolve); chrome.once('error', resolve); });
let stderr = '', sessionId, seq = 0, buffer = '';
const pending = new Map(), errors = [], external = [];
chrome.stderr.on('data', d => { stderr += d; });
const call = (method, params = {}, session = sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method + '\n' + stderr.slice(-1200))); }, 12000);
  pending.set(id, m => { clearTimeout(timer); m.error ? reject(Error(JSON.stringify(m.error))) : resolve(m.result); });
  chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }) + '\0');
});
chrome.stdio[4].on('data', data => {
  buffer += data.toString();
  let i;
  while ((i = buffer.indexOf('\0')) >= 0) {
    const message = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
    if (message.id) pending.get(message.id)?.(message);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Fetch.requestPaused') serve(message.params).catch(e => errors.push(e.message));
  }
});
async function serve({ requestId, request }) {
  let body, mime = 'application/json', responseCode = 200;
  const url = new URL(request.url);
  if (url.origin !== origin) {
    external.push(request.url); body = Buffer.from('{"ok":false}'); responseCode = 503;
  } else if (url.pathname.startsWith('/api/')) body = Buffer.from('{"local_stt":false}');
  else {
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    assert(file.startsWith(root + path.sep));
    try {
      body = fs.readFileSync(file);
      mime = ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.m4a': 'audio/mp4' })[path.extname(file)] || 'application/octet-stream';
    } catch { body = Buffer.from(''); responseCode = 404; }
  }
  await call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: mime }], body: body.toString('base64') });
}
const ev = async expression => {
  const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const wait = async expression => {
  for (let i = 0; i < 100; i++) { if (await ev(expression)) return; await sleep(60); }
  throw Error('UI timeout: ' + expression);
};
try {
  const target=await call('Target.createTarget',{url:'about:blank'},null);
  sessionId=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await call('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  await call('Runtime.enable');await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:1400,height:1000,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'/index.html?cloud=off'});
  await wait('!!window.ClassroomCloud && !!window.ChatFlow');
  await ev(`
    document.body.innerHTML='<main id="view-chat" style="display:block;width:842px;margin:0"><div class="msg-row me"><div class="msg-col"><div class="emo-card" id="test-card"></div></div></div></main>';
    scheduleSaveRecords=()=>{}; saveRecords=()=>{};
    ClassroomCloud.uploadRecord=()=>{};
    updateVoiceContribution=(card,rec)=>{
      card.querySelector('[data-community-eligibility]').textContent='✗ 不是現場錄音（示範／上傳）';
      card.querySelector('[data-voice-community-progress]').textContent='共同數據庫：語音 30／10 位・299／50 筆';
    };
    window.testRec={uid:'layout',inputMode:'preset',isPreset:true,intendedEmo:'冷淡嘲諷',hasLexical:true,transcript:'太棒了',
      lexicalProbs:{真心開心:80,平靜自然:10,冷淡嘲諷:5,激動生氣:3,放棄委屈:2},
      vocalProbs:{真心開心:20,平靜自然:20,冷淡嘲諷:20,激動生氣:20,放棄委屈:20},
      vocalEvidence:{valid:true,calibrated:false,reliability:.35,reasons:['尚無個人平靜基準']},acoustics:{}};
    window.testCard=document.getElementById('test-card');
    window.testApply=mountChatTurn(testCard,testRec,SCENES[0]);testApply();
  `);
  const layout=()=>ev(`(()=>{
    const q=s=>testCard.querySelector(s), rect=e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height});
    return {card:rect(testCard),columns:getComputedStyle(q('.chat-analysis-main')).gridTemplateColumns.split(' ').length,
      baseline:rect(q('[data-baseline-comparison]')),note:rect(q('[data-mix-note]')),
      noteLineHeight:parseFloat(getComputedStyle(q('[data-mix-note]')).lineHeight),
      fitLine:rect(q('[data-fit]')),fitButtonTop:[...q('[data-fit]').querySelectorAll('button')].map(e=>e.getBoundingClientRect().top),
      footer:rect(q('.chat-analysis-footer')),footerText:q('.chat-analysis-footer').innerText,
      separator:getComputedStyle(q('[data-voice-community-progress]'),'::before').content,
      overflow:testCard.scrollWidth>testCard.clientWidth,folds:testCard.querySelectorAll('details.chat-advanced').length,
      minFont:Math.min(...[...testCard.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().height && getComputedStyle(e).position!=='absolute').map(e=>parseFloat(getComputedStyle(e).fontSize)))};
  })()`);
  const report=[];
  const desktop=await layout();report.push(desktop);
  assert(Math.abs(desktop.card.width-842)<1,JSON.stringify(desktop));assert(desktop.card.height<=520,JSON.stringify(desktop));
  assert.equal(desktop.columns,2);assert.equal(desktop.folds,0);assert(!desktop.overflow);assert(desktop.minFont>=13);
  assert(desktop.note.height<=desktop.noteLineHeight*4+1);assert.equal(new Set(desktop.fitButtonTop).size,1);
  assert.equal(desktop.separator,'"｜"');assert.match(desktop.footerText,/不是現場錄音.*\n?共同數據庫/s);
  await ev(`testCard.querySelector('[data-mix-note]').click()`);
  const expanded=await layout();assert(expanded.note.height>desktop.note.height);
  await ev(`testCard.querySelector('[data-turn-range]').focus();testCard.querySelector('[data-turn-range]').value=10;testCard.querySelector('[data-turn-range]').dispatchEvent(new Event('input'))`);
  assert.match(await ev(`testCard.querySelector('[data-mix-note]').textContent`),/你拉到 10%/);
  for(const width of [759,375]) {
    await ev(`document.getElementById('view-chat').style.width='${width}px'`);
    const narrow=await layout();report.push(narrow);assert.equal(narrow.columns,1);assert(!narrow.overflow);assert(narrow.minFont>=13);
  }
  // The same lexical node stays in the small-print row and expands into a form when edited.
  await ev(`testRec.lexicalText='太棒了';testCard.innerHTML='';testApply=mountChatTurn(testCard,testRec,SCENES[0]);testApply()`);
  assert(await ev(`testCard.querySelector('.chat-analysis-meta [data-turn-lexical] .chat-lexical-summary')!==null`));
  await ev(`testCard.querySelector('[data-turn-lex-edit]').click()`);
  assert(await ev(`testCard.querySelector('[data-turn-lex-form]')!==null`));
  assert.equal(errors.length,0,errors.join('\n'));assert.equal(external.length,0,JSON.stringify(external));
  console.log(JSON.stringify({pass:true,layout:report}));
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
