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
  await call('Emulation.setDeviceMetricsOverride',{width:375,height:900,deviceScaleFactor:1,mobile:false});
  const report=[];
  await call('Page.navigate',{url:origin+'/情緒對話機器人.html?cloud=off'});
  await wait('!!window.ClassroomCloud && !!window.VoiceCore');
  await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
    const counts=Object.fromEntries(CommunityModel.labels.map(l=>[l,12]));
    const holdout={current:{users:3,samples:15,macroF1:.8},previous:{macroF1:.7}};
    applyCommunityResponse({ok:true,scope:'__real__',model:null,status:{users:12,usableSamples:60,counts,passed:false,macroF1:.6,recall:[.6,.6,.6,.6,.6],history:[],holdout},
      typing:{model:null,status:{users:12,usableSamples:60,counts,passed:false,macroF1:.7,recall:[.7,.7,.7,.7,.7],history:[],holdout}}});
    ClassroomCloud.fetchCommunityScopes=async()=>({ok:true,scope:'__real__',options:[{code:'非常長的真人課程代碼測試A',users:12,records:60}],real:{users:15,records:100}});
    await loadCommunityScopeChoices();
    document.getElementById('communityMapContent').hidden=false;
    document.getElementById('communityProgress').open=false;`);
  // The map normally moves into an overlay; open it with the page's own entry point.
  await ev(`document.getElementById('communityProgressSummary').click()`);
  await wait(`!document.getElementById('mapOverlay').hidden && document.querySelector('.cm-holdout').getBoundingClientRect().width>0`);
  await sleep(150);
  const cardResult=await ev(`({scroll:document.documentElement.scrollWidth,width:innerWidth,lines:document.querySelectorAll('.cm-holdout').length,
    text:document.getElementById('communityMapContent').textContent})`);
  assert.equal(cardResult.lines,2);assert.match(cardResult.text,/只用真人資料/);assert.match(cardResult.text,/人數還少，只能參考/);
  assert(cardResult.scroll<=375,JSON.stringify(cardResult));report.push({page:'小聆',...cardResult,text:undefined});
  // v4.35：所有回應均為本機模擬，驗證重算完成與長錯誤提示在 375px 不溢出。
  await ev(`ClassroomCloud.ensureAdminPin=()=> 'offline-test';
    window.confirm=message=>{window.rebuildConfirm=message;return true;};
    ClassroomCloud.rebuildCommunity=async pin=>{
      if(pin!=='offline-test')throw Error('沒有帶通行碼');
      const status={users:9,usableSamples:45,counts:Object.fromEntries(CommunityModel.labels.map(l=>[l,9])),passed:false};
      return {ok:true,scope:'__real__',model:null,status,typing:{model:null,status}};
    };
    await document.getElementById('communityRebuildBtn').onclick();`);
  const rebuildResult=await ev(`({scroll:document.documentElement.scrollWidth,width:innerWidth,
    text:document.getElementById('communityRebuildNote').textContent,
    disabled:document.getElementById('communityRebuildBtn').disabled,confirm:window.rebuildConfirm,
    right:document.getElementById('communityRebuildBtn').getBoundingClientRect().right})`);
  assert.match(rebuildResult.confirm,/所有人的小聆都會跟著換/);
  assert.equal(rebuildResult.text,'已照現在的資料重算：語音 9 位・45 筆，打字 9 位・45 筆。');
  assert.equal(rebuildResult.disabled,false);assert(rebuildResult.scroll<=375,JSON.stringify(rebuildResult));assert(rebuildResult.right<=375);
  report.push({page:'立即重算',...rebuildResult});
  await ev(`ClassroomCloud.rebuildCommunity=async()=>{throw Error('本機測試錯誤'.repeat(30));};
    await document.getElementById('communityRebuildBtn').onclick();`);
  assert(await ev(`document.documentElement.scrollWidth<=375 && document.getElementById('communityRebuildNote').textContent.startsWith('沒有重算成功：')`));
  await call('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync(path.join(os.tmpdir(),'v434-map-375.png'),Buffer.from(r.data,'base64')));
  await call('Page.navigate',{url:origin+'/打字語氣測試.html?cloud=off'});
  await wait(`!!window.ClassroomCloud && !!document.getElementById('roundRosterLoad').onclick`);
  await ev(`document.getElementById('view-sim').hidden=true;document.getElementById('view-analytics').hidden=false;
    document.getElementById('roundRoster').open=true;
    ClassroomCloud.ensureAdminPin=()=> 'offline-test';
    ClassroomCloud.pullClassRecords=async branch=>Array.from({length:12},(_,i)=>({uid:branch+i,classCode:'1203-真人A-很長的課程代碼',
      participantId:'offline-person-'+i,roundNo:i+1,who:'同學甲',timestamp:'2026-11-29T02:03:04Z',inputMode:'microphone',emotionFeedback:'fits',selfIntent:'真心開心'}));
    await document.getElementById('roundRosterLoad').onclick();`);
  await sleep(100);
  const rosterResult=await ev(`({width:innerWidth,scroll:document.documentElement.scrollWidth,container:document.querySelector('.round-roster-scroll').clientWidth,
    table:document.querySelector('.round-roster-scroll table').scrollWidth,rows:document.getElementById('roundRosterRows').children.length})`);
  assert.equal(rosterResult.rows,12);assert(rosterResult.scroll<=375,JSON.stringify(rosterResult));assert(rosterResult.table>rosterResult.container);
  report.push({page:'輪次表',...rosterResult});
  await call('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync(path.join(os.tmpdir(),'v434-roster-375.png'),Buffer.from(r.data,'base64')));
  assert.equal(errors.length,0,errors.join('\n'));assert.equal(external.length,0);
  console.log(JSON.stringify({pass:true,layout:report}));
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
