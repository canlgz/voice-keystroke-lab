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
  const key = async (key,code,virtualKey) => {
    await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:virtualKey});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtualKey});
  };
  for (const width of [320,375,1440]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:origin+'/index.html?cloud=off'});
    await wait(`document.querySelector('#chatStepBar')?.dataset.step`);
    await ev(`localStorage.setItem('voice-dual-weight-v1','23')`);
    await call('Page.reload');
    await wait(`document.querySelector('#chatStepBar')?.dataset.step`);
    assert.equal(await ev(`vocalWeightPct`),65);
    await ev(`window.qaWrites=[];ClassroomCloud.uploadRecord=(kind,r)=>qaWrites.push({...r});
      ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
      VoiceCore.getVoiceBaseline=()=>({featureVersion:'prosody-v2',meanF0:170,semitones:5,sylPerSec:4});
      startScene('S1');
      window.qaRec={uid:'weight-test',inputMode:'microphone',intendedEmo:'冷淡嘲諷',emotionFeedback:'fits',confirmedEmotion:'冷淡嘲諷',
        hasLexical:true,transcript:'太棒了',lexicalProbs:{'真心開心':100},vocalProbs:{'冷淡嘲諷':100},vocalEvidence:null,acoustics:{}};
      window.qaRow=appendChatHtml('<div class="msg-row me"><div class="msg-col"><div class="emo-card" data-ecard></div></div></div>');
      window.qaCard=qaRow.querySelector('[data-ecard]');
      window.qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply();syncPromptCorrection(qaRec);
      window.qaFixed=()=>Array.from(qaCard.querySelectorAll('[data-conclusion],[data-agreement],[data-literal-reply],[data-confirmed-reply]')).map(e=>e.textContent);
      window.qaBefore=qaFixed();
      window.qaReply=qaCard.querySelector('[data-aware-reply]').textContent;
      window.qaConclusion=qaCard.querySelector('[data-conflict]').textContent;
      qaCard.querySelector('[data-turn-range]').focus();`);
    await key('ArrowRight','ArrowRight',39);
    assert.equal(await ev(`qaRec.vocalWeight`),66);
    assert.equal(await ev(`qaCard.querySelector('[data-reset-weight]').hidden`),false);
    await key('Home','Home',36);
    assert.equal(await ev(`qaRec.vocalWeight`),0);
    assert.deepEqual(await ev(`qaFixed()`),await ev(`qaBefore`));
    assert(await ev(`qaCard.querySelector('[data-aware-reply]').textContent!==qaReply && qaCard.querySelector('[data-conflict]').textContent!==qaConclusion`));
    assert.equal(await ev(`localStorage.getItem('voice-dual-weight-v1')`),'23');
    await key('Tab','Tab',9);
    assert(await ev(`document.activeElement===qaCard.querySelector('[data-reset-weight]')`));
    await key('Enter','Enter',13);
    assert(await ev(`qaRec.vocalWeight===65 && qaRec.initialVocalWeight===65 && qaCard.querySelector('[data-reset-weight]').hidden && document.activeElement===qaCard.querySelector('[data-turn-range]')`));
    assert.equal(await ev(`qaCard.querySelector('[data-aware-reply]').textContent`),await ev(`qaReply`));
    const measure = async stage => {
      const result=await ev(`(()=>{const marker=qaCard.querySelector('[data-initial-marker]'),scale=marker.parentElement.getBoundingClientRect(),m=marker.getBoundingClientRect();return {
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
        overflow:Array.from(qaCard.querySelectorAll('*')).filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName),
        markerPosition:((m.left+m.right)/2-scale.left)/scale.width,markerText:marker.textContent,
        initialText:qaCard.querySelector('[data-initial-weight]').textContent};})()`);
      assert.equal(result.scrollWidth,width,`${width}px ${stage} overflow`);
      assert.deepEqual(result.overflow,[]);
      assert(Math.abs(result.markerPosition-0.65)<0.005);
      assert.equal(result.markerText,'一開始');
      assert.equal(result.initialText,'機器一開始用的比例：字面 35%／語氣 65%');
      report.push({stage,...result});
    };
    await measure('initial');
    await ev(`qaRec.vocalEvidence={valid:true,calibrated:true,reliability:0.55};qaApply(65);qaCard.querySelector('.chat-mixer').scrollIntoView({block:'center'})`);
    assert(await ev(`qaCard.querySelector('[data-aware-reply]').textContent.includes('字面 35%／語氣 65%｜聽成：') && qaCard.querySelector('[data-aware-reply]').textContent.includes('實際只算 51%')`));
    await measure('discount');
    const shot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(os.tmpdir(),`v416-weight-${width}.png`),Buffer.from(shot.data,'base64'));
    await ev(`qaApply(0);qaCard.querySelector('[data-reset-weight]').scrollIntoView({block:'center'})`);
    await measure('reset-visible');
    await ev(`qaRec.hasLexical=false;qaApply(65)`);
    assert(await ev(`qaCard.querySelector('[data-turn-range]').disabled && !qaCard.querySelector('[data-weight-unavailable]').hidden && !qaCard.querySelector('[data-aware-reply]').textContent.includes('實際只算')`));
    await measure('no-transcript');
    // 管理者回放仍可自行調整，不改寫紀錄。
    await ev(`qaRec.hasLexical=true;qaRec.vocalWeight=23;window.qaSaved=JSON.stringify(qaRec);inspectRecord(qaRec);
      document.querySelector('#admSimRange').value=100;document.querySelector('#admSimRange').dispatchEvent(new Event('input'));`);
    assert.equal(await ev(`document.querySelector('#admSimRatio').textContent`),'文字 0% : 語調 100%');
    assert.equal(await ev(`JSON.stringify(qaRec)`),await ev(`qaSaved`));
  }
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal(external.length,0,'No production cloud requests should be attempted');
  fs.writeFileSync(path.join(os.tmpdir(),'v416-weight-layout.json'),JSON.stringify(report,null,2));
  console.log('PASS: 320/375/1440px, initial marker, keyboard slider/reset, fixed summary, discount, no transcript and admin replay.');
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
