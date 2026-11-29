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
  const target = await call('Target.createTarget', { url: 'about:blank' }, null);
  sessionId = (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null)).sessionId;
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Runtime.enable'); await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride', { width:1280, height:720, deviceScaleFactor:1, mobile:false });
  await call('Page.navigate', { url: origin + '/' + encodeURIComponent('情緒對話機器人.html') + '?cloud=off' });
  await wait('!!window.ClassroomCloud && document.querySelector("#communityProgressState").textContent.includes("沒有連線")');
  assert.equal(await ev('document.querySelector("#communityProgress").open'), false);
  assert.equal(await ev('document.querySelector("#communityProgressMetrics").innerHTML'), '');
  assert.doesNotMatch(await ev('document.querySelector("#communityProgressSummary").textContent'), /\d/);
  await ev(`localStorage.setItem('bot-measurements-v1', JSON.stringify([{uid:'old-typing',inputMode:'typing'},{uid:'old-voice',inputMode:'microphone'}]));updateCommunityTypingCount()`);
  assert.match(await ev('document.querySelector("#communityTypingCount").textContent'), /已存 1 輪/);

  const labels = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];
  const model = { schema: 'community-voice-v1', version: 'synthetic-only', centroids: Object.fromEntries(labels.map((e, i) => [e, [i, i / 10, 2 + i, -i, 0.2, 0.4]])),
    validation: { method: 'leave-one-user-out', users: 10, samples: 50, macroF1: 0.68, recall: [0.6, 0.6, 0.6, 0.6, 0.6] } };
  const status = { users: 3, usableSamples: 12, counts: Object.fromEntries(labels.map((e, i) => [e, [4, 3, 2, 2, 1][i]])), passed: false };
  await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:true,status:${JSON.stringify(status)},model:null});await refreshCommunityModel()`);
  assert.match(await ev('document.querySelector("#communityProgressSummary").textContent'), /小聆現在的位置｜語音 3／10 位・打字 —/);
  assert.equal(await ev('document.querySelectorAll(".community-progress progress").length'), 0);
  assert.match(await ev('document.querySelector("#communityProgressMetrics").textContent'), /3／10 位・12／50 筆/);
  assert.equal(await ev('document.querySelectorAll("[data-map-point]").length'), 1);

  assert.match(await ev('document.querySelector("#communityTypingState").textContent'), /尚未更新/);
  assert.equal(await ev('document.querySelector("#communityTypingMetrics").innerHTML'), '');

  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests/voice-fixtures.json'), 'utf8'))[0];
  await ev(`VoiceCore.getVoiceBaseline=()=>(${JSON.stringify(fixture.ac)});document.querySelector('#manualTextInp').value='今天有點累';
    await handleBotAudio(await (await fetch(encodeURI('音檔/學生S1-委屈.m4a'))).blob(),{inputMode:'microphone'})`);
  await wait('botTurns.length===1 && !busy');
  assert.match(await ev('botTurns[0].cardEl.querySelector("[data-community-eligibility]").textContent'), /還沒標註自己的感受/);
  assert.equal(await ev('botTurns[0].cardEl.querySelector(".community-comparison").open'), false);
  assert.match(await ev('botTurns[0].cardEl.querySelector("[data-community-comparison]").textContent'), /共同數據庫的資料還不夠/);
  await ev(`const card=botTurns[0].cardEl;card.querySelector('[data-confirmed-emotion]').value='放棄委屈';card.querySelector('[data-confirmed-emotion]').dispatchEvent(new Event('change'))`);
  assert.equal(await ev('botTurns[0].cardEl.querySelector("[data-community-eligibility]").textContent'), '✓ 這筆符合採用條件，可用來建立共同準則');
  await ev(`botTurns[0].cardEl.querySelector('[data-emotion-feedback=unsure]').click()`);
  assert.match(await ev('botTurns[0].cardEl.querySelector("[data-community-eligibility]").textContent'), /標了「說不準」/);
  await ev(`botTurns[0].cardEl.querySelector('[data-emotion-feedback=fits]').click()`);
  assert.match(await ev('botTurns[0].cardEl.querySelector("[data-community-eligibility]").textContent'), /✓/);
  assert.equal(await ev('JSON.parse(localStorage.getItem("bot-measurements-v1")).length'), 3);
  await ev(`await handleTextOnlySend('謝謝同學幫忙')`);
  assert(await ev(`botTurns[0].cardEl.hidden && !botTurns[1].cardEl.hidden &&
    botTurns[1].analysisButton.getAttribute('aria-pressed')==='true' &&
    botTurns[1].cardEl.parentNode===$('analysisCards')`));
  assert.match(await ev('botTurns[1].cardEl.querySelector("[data-community-eligibility]").textContent'), /是貼上的/);
  assert.match(await ev('document.querySelector("#communityTypingCount").textContent'), /已存 2 輪/);
  await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:true,status:${JSON.stringify({ ...status, users: 10, usableSamples: 50, passed: true })},model:${JSON.stringify(model)}});await refreshCommunityModel()`);
  assert.match(await ev('document.querySelector("#communityProgressState").textContent'), /已啟用.*0\.68/);
  assert.equal(await ev('botTurns[0].cardEl.querySelectorAll(".community-comparison-grid section:last-child progress").length'), 5);
  await ev(`renderCommunityProgress({...${JSON.stringify(status)},users:10,usableSamples:50,macroF1:0.4,passed:false},true)`);
  assert.match(await ev('document.querySelector("#communityProgressState").textContent'), /驗證未過（保留舊版）/);
  await ev(`ClassroomCloud.fetchCommunityModel=async()=>{throw Error('offline')};await refreshCommunityModel()`);
  assert.equal(await ev('document.querySelector("#communityProgressMetrics").innerHTML'), '');
  assert.match(await ev('document.querySelector("#communityProgressState").textContent'), /目前沒有連線，看不到共同數據庫進度/);
  assert.equal(await ev('CommunityModel.accepts(window.activeCommunityModel)'), true);

  // v4.13: use a synthetic typing aggregate and local B rounds only. No real records or cloud.
  const typingModel = { ...model, schema: 'community-typing-v1',
    centroids: Object.fromEntries(labels.map((e, i) => [e, [i / 5, i / 10, i * 5, i / 2, i * 3]])) };
  const typingStatus = { ...status, users: 10, usableSamples: 50, passed: true };
  await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:true,status:${JSON.stringify(status)},model:${JSON.stringify(model)},typing:{model:${JSON.stringify(typingModel)},status:${JSON.stringify(typingStatus)}}});await refreshCommunityModel();
    typingCapture={...createFreshTypingCapture(),keys:Array.from({length:20},(_,i)=>({down:i*150,up:i*150+80,del:false}))};
    await handleTextOnlySend('同學謝謝你今天幫忙')`);
  assert.match(await ev('document.querySelector("#communityProgressSummary").textContent'), /打字 10／10 位/);
  assert.equal(await ev('document.querySelectorAll("[data-map-point]").length'), 2);
  assert.match(await ev('botTurns[2].cardEl.querySelector(".community-comparison-grid section:last-child").textContent'), /先到 ③/);
  await ev(`const person=botTurns[2].rec.identity.participantId;
    localStorage.setItem('keystroke-emotion-lab-v2',JSON.stringify([0,1].map(i=>({uid:'synthetic-base-'+i,participantId:person,g:'B',emo:'平靜基準',immersion:2,matchRatio:1,keyCount:20,charCount:10,msPerChar:300+i*20,meanDwell:90+i*5,rhythmCV:25,pausePer10:0.2,delRatio:2}))));
    renderTypedTurnEmoAndReply(botTurns[2]);
    const typingCard=botTurns[2].cardEl;typingCard.querySelector('[data-confirmed-emotion]').value='平靜自然';typingCard.querySelector('[data-confirmed-emotion]').dispatchEvent(new Event('change'));`);
  assert.match(await ev('botTurns[2].cardEl.querySelector("[data-community-eligibility]").textContent'), /✓.*符合採用條件/);
  assert.equal(await ev('botTurns[2].cardEl.querySelectorAll(".community-comparison-grid section:last-child progress").length'), 5);
  assert.deepEqual(await ev('botTurns[2].analysis.rhythmProbs'), await ev('TypingCommunityModel.predict(activeTypingCommunityModel,botTurns[2].rec.metrics,TypingCommunityUI.baseline(botTurns[2].rec.identity.participantId)).probs'));
  await ev(`botTurns[2].cardEl.querySelector('[data-emotion-feedback=unsure]').click()`);
  assert.match(await ev('botTurns[2].cardEl.querySelector("[data-community-eligibility]").textContent'), /標了說不準/);

  // Measure inside cards as well as the document; overflow:hidden must not mask a clipped grid.
  await ev(`renderCommunityProgress(${JSON.stringify({ ...status, users: 10, usableSamples: 50, passed: true })},true,{model:${JSON.stringify(typingModel)},status:${JSON.stringify(typingStatus)}})`);
  await ev(`window.originalCards=botTurns.map(turn=>turn.cardEl);window.originalMap=$('communityMapContent');
    window.originalExplain=originalMap.querySelector('.community-map-explain')`);
  assert(await ev(`originalExplain && !originalExplain.open && originalExplain.querySelectorAll('h3').length===6`));
  for (const width of [320, 375, 768, 1024, 1179, 1180, 1280, 1440, 1920, 375]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: width === 1280 ? 720 : width === 1920 ? 1080 : width === 375 ? 667 : 900, deviceScaleFactor: 1, mobile: false });
    const wide = width >= 1180;
    await wait(`wideChat === ${wide}`);
    assert(await ev(`botTurns.every((turn,i)=>turn.cardEl===originalCards[i]) &&
      document.querySelectorAll('.line-emo-card').length===originalCards.length &&
      document.querySelectorAll('#communityMapContent').length===1 && originalMap===$('communityMapContent') &&
      originalExplain===originalMap.querySelector('.community-map-explain')`));
    assert(await ev(`document.querySelector('.line-dock').getBoundingClientRect().bottom<=innerHeight+1`));
    if (wide) {
      assert(await ev(`originalMap.parentNode===$('wideMapSlot') && !$('communityProgress').getClientRects().length &&
        !document.querySelector('.line-chat .line-emo-card') &&
        document.querySelector('.line-chat').getBoundingClientRect().height>0 &&
        [...document.querySelectorAll('.line-side')].every(side=>Math.abs(side.clientHeight-document.querySelector('.line-chat').clientHeight)<=1)`));
      // Select a voice turn from the keyboard, then exercise its original feedback binding in the side panel.
      await ev('botTurns[0].analysisButton.focus()');
      await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      assert(await ev(`botTurns[0].analysisButton.getAttribute('aria-pressed')==='true' &&
        botTurns[0].analysisButton.getBoundingClientRect().height>=32 &&
        $('analysisStatus').textContent.startsWith('第 1 句・語音') &&
        botTurns.every((turn,i)=>turn.cardEl.hidden===(i!==0))`));
      await ev(`originalCards[0].querySelectorAll('details').forEach(d=>d.open=true);
        originalCards[0].querySelector('[data-emotion-feedback=unsure]').click()`);
      assert.match(await ev("originalCards[0].querySelector('[data-community-eligibility]').textContent"), /說不準/);
      await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      assert(await ev(`Math.abs($('communityMapChart').clientWidth-$('communityMapChart').querySelector('svg').viewBox.baseVal.width)<=1 &&
        document.documentElement.scrollHeight<=innerHeight+1 && document.documentElement.scrollWidth<=innerWidth &&
        [...document.querySelectorAll('.line-side-body,.line-chat,.line-feed,.line-emo-card')].every(el=>el.scrollWidth<=el.clientWidth+1)`), `three-column overflow or map width at ${width}`);
    } else {
      assert(await ev(`originalMap.parentNode===$('mapOverlay') && botTurns.every(turn=>
        turn.replyEl.contains(turn.cardEl) && !turn.cardEl.hidden && !turn.analysisButton.getClientRects().length)`));
      const feedBefore = await ev(`document.querySelector('#communityProgress').open=false;document.querySelector('#chatFeed').getBoundingClientRect().height`);
      for (const open of [false, true]) {
        await ev(`document.querySelector('#communityProgress').open=${open};document.querySelectorAll('.community-comparison').forEach(el=>el.open=${open});botTurns[0].cardEl.querySelector('.va-detail').open=${open};document.querySelector('#chatFeed').scrollTop=0`);
        assert(await ev(`document.documentElement.scrollWidth<=innerWidth && Array.from(document.querySelectorAll('.line-chat,.line-feed,.line-emo-card,.community-comparison-grid,.community-progress-body')).every(el=>el.scrollWidth<=el.clientWidth+1)`), `horizontal overflow at ${width}, open=${open}`);
        // Native toggle paints first; the panel is absolute and must never resize the feed.
        await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        assert.equal(await ev(`document.querySelector('#chatFeed').getBoundingClientRect().height`), feedBefore);
        assert(await ev('document.documentElement.scrollHeight<=innerHeight+1'), `whole-page vertical overflow at ${width}`);
        if (open) {
          const metrics = await ev(`(() => {
            const panel=document.querySelector('.community-progress-body').getBoundingClientRect();
            const chat=document.querySelector('.line-chat').getBoundingClientRect();
            const dock=document.querySelector('.line-dock').getBoundingClientRect();
            const svg=document.querySelector('#communityMapChart svg'), box=svg.getBoundingClientRect(), vb=svg.viewBox.baseVal;
            const layout=getComputedStyle(document.querySelector('.community-map-layout')).gridTemplateColumns;
            return {height:panel.height,limit:chat.height*0.7,bottom:panel.bottom,dockTop:dock.top,fontPx:13*box.width/vb.width,layout};
          })()`);
          assert(metrics.height<=metrics.limit+1, `panel exceeds 70% at ${width}`);
          assert(metrics.bottom<=metrics.dockTop+1, `panel covers input at ${width}`);
          if (width>=375) assert(metrics.fontPx>=12.99, `SVG text shrunk at ${width}`);
          if (width<=600) assert.equal(metrics.layout.split(' ').length,1);
          assert.equal(await ev(`document.querySelectorAll('[data-map-label]').length`),2);
        }
      }
    }
    // The same static explanation moves with the map. Native summary activation must work
    // in both the bounded overlay and the independently scrolling desktop side panel.
    await ev(`if (!wideChat) $('communityProgress').open=true;
      originalExplain.querySelector('summary').click()`);
    await wait('originalExplain.open');
    await ev(`originalExplain.querySelector('summary').click()`);
    await wait('!originalExplain.open');
    await ev(`originalExplain.querySelector('summary').focus()`);
    if (wide) assert(await ev(`document.activeElement.getBoundingClientRect().height>=32`));
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await wait('originalExplain.open');
    assert(await ev(`getComputedStyle(document.activeElement).outlineStyle==='solid' &&
      getComputedStyle(document.activeElement).outlineWidth==='3px'`), `explanation focus outline at ${width}`);
    await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    assert(await ev(`document.documentElement.scrollWidth<=innerWidth &&
      [originalMap,originalExplain,...originalExplain.querySelectorAll('summary,h3,p,ul,ol,li')].every(el=>el.scrollWidth<=el.clientWidth+1)`),
      `expanded explanation horizontal overflow at ${width}`);
    assert(await ev(`(() => {
      const panel=wideChat ? originalMap.closest('.line-side-body') : $('mapOverlay');
      panel.scrollTop=panel.scrollHeight;
      const last=originalExplain.lastElementChild.getBoundingClientRect(), box=panel.getBoundingClientRect();
      return getComputedStyle(panel).overflowY==='auto' && panel.scrollHeight>panel.clientHeight &&
        last.bottom<=box.top+panel.clientTop+panel.clientHeight+1 && last.top>=box.top;
    })()`), `explanation ending must be reachable inside the panel at ${width}`);
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(os.tmpdir(), `community-ui-${width}.png`), Buffer.from(shot.data, 'base64'));
    await ev(`originalExplain.querySelector('summary').focus()`);
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await wait('!originalExplain.open');
  }
  // Real keyboard activation and Escape, plus close button and focus restoration.
  await ev(`document.querySelector('#communityProgress').open=false;document.querySelector('#communityProgress summary').focus()`);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await wait(`document.querySelector('#communityProgress').open`);
  await ev(`document.querySelector('#closeCommunityProgress').focus()`);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  assert.equal(await ev(`document.querySelector('#communityProgress').open`),false);
  assert.equal(await ev(`document.activeElement===document.querySelector('#communityProgress summary')`),true);
  await ev(`document.querySelector('#communityProgress').open=true;document.querySelector('#closeCommunityProgress').focus();document.querySelector('#closeCommunityProgress').click()`);
  assert.equal(await ev(`document.querySelector('#communityProgress').open`),false);
  assert.equal(await ev(`document.activeElement===document.querySelector('#communityProgress summary')`),true);
  await ev(`document.querySelector('#communityProgress summary').click()`);
  await wait(`document.querySelector('#communityProgress').open`);
  await ev(`document.querySelector('#communityProgress summary').click()`);
  await wait(`!document.querySelector('#communityProgress').open`);
  await ev(`botTurns[0].rec.baseline=null;botTurns[0].cardEl.querySelector('[data-community-comparison]').innerHTML=renderCommunityComparison(botTurns[0])`);
  assert.match(await ev('botTurns[0].cardEl.querySelector(".community-comparison-grid section:last-child").textContent'), /需要先做個人校準/);
  assert.equal(await ev('botTurns[0].cardEl.querySelectorAll(".community-comparison-grid section:last-child progress").length'), 0);
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  console.log('Passed: offline/partial/active/retained progress; live feedback; typing count; five-class comparison; 320–1920px, three-column selection, 1179/1180 breakpoint and return to mobile; XY map, overlay height/feed stability, SVG font size, mobile stacking, keyboard open/Esc/close, typing feedback and common-model inference; map explanation default collapse, node identity, click/Enter/Space, focus outline, no horizontal overflow and reachable ending in both panels. No cloud requests.');
} finally {
  chrome.kill();
  await chromeExit;
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
}
