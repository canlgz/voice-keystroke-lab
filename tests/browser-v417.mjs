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
  '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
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
  const target = await call('Target.createTarget', {url:'about:blank'}, null);
  sessionId = (await call('Target.attachToTarget', {targetId:target.targetId,flatten:true},null)).sessionId;
  await call('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  await call('Runtime.enable');await call('Page.enable');
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});

  const report=[];
  const key=async n=>{
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:String(n),code:'Digit'+n,windowsVirtualKeyCode:48+Number(n)});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:String(n),code:'Digit'+n,windowsVirtualKeyCode:48+Number(n)});
  };
  async function check(width,stage){
    const result=await ev(`({width:innerWidth,scroll:document.documentElement.scrollWidth,height:innerHeight,outerHeight:document.documentElement.scrollHeight,
      step:document.querySelector('#typingStepBar')?.dataset.step,
      current:document.querySelectorAll('#typingStepBar [aria-current="step"]').length})`);
    report.push({width,stage,...result});assert(result.scroll<=width+1,JSON.stringify(report.at(-1)));
    if(width>860)assert(result.outerHeight<=result.height+1,JSON.stringify(report.at(-1)));
    assert.equal(result.current,1);
  }
  for(const width of [320,375,768,1024,1280,1440]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
    await wait(`typeof startSimulation==='function'`);
    await ev(`realRows=[];window.qaUploads=[];ClassroomCloud.uploadRecord=(kind,r)=>qaUploads.push({...r});
      ClassroomCloud.fetchCommunityModel=async()=>({ok:false});startSimulation();clearSimTimers();
      window.qaSubmit=()=>{const {turn,sc}=simQueue[simIndex];openReplyInput(turn,sc);
        activeTrial.keys=Array.from({length:30},(_,i)=>({down:i*130,up:i*130+80,code:'KeyA',del:false}));
        activeTrial.snaps=[{t:4000,v:turn.target}];document.getElementById('chatInp').value=turn.target;submitReply();};qaSubmit();`);
    await wait(`!!document.querySelector('[data-emotion-feedback="fits"]')`);
    await check(width,'correction');
    assert.equal(await ev(`qaUploads.length`),0);
    await key(2);assert.equal(await ev(`document.querySelector('[data-correction-alternatives]').hidden`),false);
    assert.equal(await ev(`document.querySelectorAll('[data-correction-emotion]').length`),4);
    await check(width,'alternatives');await key(1);
    assert(await ev(`!!document.getElementById('typingRetryBtn')`));
    assert.equal(await ev(`document.activeElement.id`),'typingContinueBtn');
    assert.equal(await ev(`TypingCommunityModel.baselineFor(realRows,realRows[0].participantId)`),null);
    await ev(`document.getElementById('typingRetryBtn').click();qaSubmit()`);
    await wait(`!!document.querySelector('[data-emotion-feedback="fits"]')`);await key(1);
    for(let i=1;i<10;i++){
      await ev(`document.getElementById('typingContinueBtn').click();clearSimTimers();qaSubmit()`);
      await wait(`!!document.querySelector('[data-emotion-feedback="fits"]')`);
      if(i===3){await key(2);await key(4);}else await key(i===4?3:1);
      assert.equal(await ev(`document.activeElement.id`),'typingContinueBtn');
      assert(await ev(`!document.getElementById('replyDock').textContent.includes('機器')`));
      if(i===1)assert(await ev(`document.getElementById('typingCalibrationLine').textContent.includes('✓ 已校準')`));
    }
    await ev(`document.getElementById('typingContinueBtn').click()`);
    assert.equal(await ev(`document.querySelectorAll('#typingAnalysis tbody tr').length`),10);
    assert(await ev(`document.getElementById('typingAnalysis').textContent.includes('三者不一致')`));
    assert(await ev(`document.getElementById('typingAnalysis').textContent.includes('手寫規則')`));
    assert.equal(await ev(`document.querySelectorAll('#simDone canvas,#simDone svg,#simDone progress').length`),0);
    await check(width,'analysis');
    const shot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(os.tmpdir(),`v417-analysis-${width}.png`),Buffer.from(shot.data,'base64'));
    await ev(`document.getElementById('doneRestart').click();clearSimTimers()`);
    assert(await ev(`document.getElementById('typingCalibrationLine').textContent.includes('✓ 已校準')`));
    await check(width,'restart');
  }
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal(external.length,0,'No production cloud requests should be attempted');
  fs.writeFileSync(path.join(os.tmpdir(),'v417-layout.json'),JSON.stringify(report,null,2));
  console.log('PASS: six widths, correction keyboard, retry, baseline, ten rows, focus, retained calibration and overflow.');
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
