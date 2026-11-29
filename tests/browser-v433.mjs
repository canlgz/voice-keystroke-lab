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
  for (const width of [375,1280]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    for (const file of ['語調情緒解析室.html','index.html','打字語氣測試.html']) {
      await call('Page.navigate',{url:origin+'/'+file+'?cloud=off'});
      await wait(`!!document.querySelector('#roundProgress summary')`);
      await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
        document.getElementById('roundProgress').open=false;await RoundProgressUI.refresh()`);
      assert.equal(await ev(`document.getElementById('roundProgress').open`),false);
      for (const open of [false,true]) {
        await ev(`document.getElementById('roundProgress').open=${open}`);
        await sleep(70);
        const result=await ev(`({width:innerWidth,scroll:document.documentElement.scrollWidth,bar:document.getElementById('roundProgress').getBoundingClientRect().width})`);
        report.push({file,width,open,...result});assert(result.scroll<=width,JSON.stringify(report.at(-1)));assert(result.bar<=width);
      }
      assert(await ev(`document.querySelector('#roundProgress summary').textContent.includes('只存在這台裝置')`));
      assert.equal(await ev(`document.querySelectorAll('#roundProgress strong').length`),1);
      assert.equal(await ev(`document.querySelectorAll('#roundProgress a').length`),2);
      const previous=await ev(`document.getElementById('who').value`);
      await ev(`document.querySelector('[data-round-change]').click();await RoundProgressUI.refresh()`);
      assert.notEqual(await ev(`document.getElementById('who').value`),previous);
    }
  }
  // 真實 DOM：①清單與校正卡不揭露；本人完成後才有判讀，且不補標舊紀錄。
  await call('Page.navigate',{url:origin+'/語調情緒解析室.html?cloud=off'});
  await wait(`!!document.querySelector('#roundProgress summary')`);
  await ev(`ClassroomCloud.uploadRecord=async()=>({skipped:true});ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
    window.qaRec={uid:'blind-live',...VoiceCore.sampleIdentity(labWho()),who:labWho(),inputMode:'microphone',selfIntent:'喜悅興奮',sourceName:'現場錄音',acoustics:{meanF0:180,speechSpanSec:3},runs:[{topEmo:'平靜中性',emotions:{平靜中性:80}}]};
    records=[qaRec];renderHistList();
    getRunBlended=()=>({available:true,topEmo:'平靜中性',label:'偏平靜中性',probs:{平靜中性:80}});
    renderLabConclusion=()=>{};updateLabContribution=()=>{};
    dispatchLab({type:'record',record:qaRec,history:true},false);renderLabAssessment(qaRec,getRunBlended());`);
  assert(await ev(`!document.getElementById('histList').textContent.includes('80%') && !document.getElementById('voiceAssessment').textContent.includes('機器聽起來')`));
  await ev(`document.querySelector('#voiceAssessment [data-emotion-feedback="fits"]').click()`);
  assert(await ev(`qaRec.labelBlind===true && qaRec.emotionFeedback==='fits' && document.getElementById('histList').textContent.includes('80%')`));
  await ev(`delete qaRec.labelBlind;renderLabAssessment(qaRec,getRunBlended())`);
  assert(await ev(`!qaRec.labelBlind && document.getElementById('voiceAssessment').textContent.includes('機器聽起來')`));
  // 真實 DOM：②重錄不加分、沒校正不加分，完成兩種才出勾號。
  await call('Page.navigate',{url:origin+'/index.html?cloud=off'});
  await wait(`!!document.querySelector('#roundProgress summary')`);
  await ev(`window.qaIdentity=VoiceCore.sampleIdentity(whoNow());
    records=[{uid:'one',...qaIdentity,who:whoNow(),inputMode:'microphone',sceneId:'S1',intendedEmo:'冷淡嘲諷',emotionFeedback:'fits'},
      {uid:'repeat',...qaIdentity,who:whoNow(),inputMode:'microphone',sceneId:'S1',intendedEmo:'冷淡嘲諷',emotionFeedback:'unsure'},
      {uid:'missing',...qaIdentity,who:whoNow(),inputMode:'microphone',sceneId:'S1',intendedEmo:'真心開心'}];renderSceneGrid()`);
  assert.equal(await ev(`document.querySelector('[data-id="S1"] .sc-cnt').textContent`),'1/2 種語氣');
  await ev(`records[2].emotionFeedback='unsure';renderSceneGrid();saveRecords();await RoundProgressUI.refresh()`);
  assert.equal(await ev(`document.querySelector('[data-id="S1"] .sc-cnt').textContent`),'✓ 2/2 種語氣');
  // ③同一輪重新開頁：保存原始隨機順序，從第三回合接續；全部做完顯示完成頁。
  await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
  await wait(`!!document.querySelector('#roundProgress summary')`);
  const order=await ev(`realRows=[];startSimulation();clearSimTimers();
    window.qaIds=simQueue.map(q=>q.turn.id);
    realRows=simQueue.slice(0,2).map((q,i)=>({uid:'resume-'+i,...VoiceCore.sampleIdentity(whoNow()),who:whoNow(),trialId:q.turn.id,id:q.turn.id,g:q.turn.g,emo:q.turn.emo,inputMode:'typing',emotionFeedback:'fits',confirmedEmotion:'平靜自然',matchRatio:1,keyCount:20,charCount:10,msPerChar:300,meanDwell:90,rhythmCV:25,pausePer10:1,delRatio:2}));
    saveReal();qaIds`);
  await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
  await wait(`typeof simIndex!=='undefined' && simIndex===2`);
  assert.deepEqual(await ev(`simQueue.map(q=>q.turn.id)`),order);
  assert(await ev(`document.getElementById('chatFeed').textContent.includes('已接續到第 3 回合（前面 2 回合已存檔）')`));
  await ev(`clearSimTimers();realRows=simQueue.map((q,i)=>({...realRows[0],uid:'done-'+i,trialId:q.turn.id,id:q.turn.id,g:q.turn.g,emo:q.turn.emo}));saveReal()`);
  await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
  await wait(`!!document.getElementById('doneRestart')`);
  assert(await ev(`!document.getElementById('simDone').hidden && typingRoundComplete() && document.querySelectorAll('#typingAnalysis tbody tr').length===11`));
  await ev(`document.getElementById('doneRestart').click();clearSimTimers()`);
  assert(await ev(`VoiceCore.sampleIdentity(whoNow()).roundNo===2 && simIndex===0 && !document.getElementById('simChat').hidden`));
  // 校準失敗後重新整理，保留重打入口。
  await ev(`realRows=[{...realRows[0],...VoiceCore.sampleIdentity(whoNow()),who:whoNow(),uid:'retry-resume',trialId:'B-1',id:'B-1',g:'B',emotionFeedback:'unsure',confirmedEmotion:''}];saveReal()`);
  await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
  await wait(`!!document.getElementById('typingRetryBtn')`);
  await ev(`document.getElementById('typingRetryBtn').click()`);
  assert(await ev(`!!document.getElementById('chatInp') && simIndex===0`));
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal(external.length,0,'No production cloud requests should be attempted');
  console.log(JSON.stringify({pass:true,layout:report,checks:'blind labels, scene pairs, saved order, resume, completion, restart and baseline retry'}));
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
