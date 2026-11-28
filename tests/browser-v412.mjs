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
  await call('Page.addScriptToEvaluateOnNewDocument', {source:'window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;'});
  const files=['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html'];
  const widths=[320,375,768,1024,1280,1440];
  const report=[];
  for(const file of files) {
    await call('Page.navigate',{url:origin+'/'+encodeURIComponent(file)+'?cloud=off'});
    await wait('!!window.ClassroomCloud && document.readyState === "complete"');
    for(const width of widths) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      await sleep(90);
      if(width<861) await ev('document.querySelector(".mobile-pages").open=true');
      const layout=await ev(`(()=>{
        const h=document.querySelector('header.top'),title=h.querySelector('h1'),sub=h.querySelector('.page-subtitle'),tabs=h.querySelector('.tabs');
        const visible=el=>el.getBoundingClientRect().width>0;
        return {width:innerWidth,scroll:document.documentElement.scrollWidth,bodyHeight:document.body.scrollHeight,
          header:h.offsetHeight,titleSize:parseFloat(getComputedStyle(title).fontSize),subSize:parseFloat(getComputedStyle(sub).fontSize),
          subtitleColor:getComputedStyle(sub).color,titleFits:title.scrollWidth<=title.clientWidth,
          tabsRows:visible(tabs)?new Set(Array.from(tabs.children,a=>a.getBoundingClientRect().top)).size:0,
          tabsFit:!visible(tabs)||tabs.scrollWidth<=tabs.clientWidth,
          workspaceBottom:document.querySelector('main:not([hidden])').getBoundingClientRect().bottom};
      })()`);
      assert.equal(layout.scroll,width,JSON.stringify({file,...layout}));
      assert(layout.titleFits && layout.tabsFit,JSON.stringify({file,...layout}));
      if(width>=1280) assert.equal(layout.tabsRows,1);
      if(width>=861) {assert(layout.bodyHeight<=900,JSON.stringify({file,...layout}));assert(layout.workspaceBottom<=901,JSON.stringify({file,...layout}));}
      assert.equal(layout.titleSize,width<768?20:24);
      assert.equal(layout.subSize,width<768?14:15);
      assert.equal(layout.subtitleColor,'rgb(29, 78, 216)');
      report.push({file,...layout});
      if(width<861) await ev('document.querySelector(".mobile-pages").open=false');
      if([375,1024,1440].includes(width)) {
        const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        fs.writeFileSync(path.join(os.tmpdir(),`v412-${files.indexOf(file)}-${width}.png`),Buffer.from(shot.data,'base64'));
      }
    }
  }
  // A real MediaRecorder records a deterministic WebAudio stream; every request is still local or intercepted.
  for(const file of files.slice(0,2)) {
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:origin+'/'+encodeURIComponent(file)+'?cloud=off'});
    await wait('!!window.ClassroomCloud && document.readyState === "complete"');
    await ev(`(async()=>{
      const ctx=new AudioContext();const buf=await(await fetch(encodeURI('音檔/學生S1-真心.m4a'))).arrayBuffer();
      const src=ctx.createBufferSource();src.buffer=await ctx.decodeAudioData(buf);src.loop=true;
      const dst=ctx.createMediaStreamDestination();src.connect(dst);await ctx.resume();src.start();
      window.testAudio={ctx,src,dst};VoiceCore.releaseWarmMic();VoiceCore.getWarmMicStream=async()=>dst.stream;
      document.querySelector('#who').value='同學校準測試';VoiceCore.clearVoiceBaseline('同學校準測試');renderCalUI();
    })()`);
    await ev('document.querySelector("#calRecBtn").click()');await wait('calBusy && document.querySelector("#calTxt").textContent.includes("10 秒")');
    const cue=file==='index.html'?'#cueQuote':'#calibrationCue';
    assert.equal(await ev(`document.querySelector('${cue}').querySelectorAll('li').length`),3);
    assert.equal(await ev(`document.querySelector('${cue}').getBoundingClientRect().height>0`),true);
    const shot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(os.tmpdir(),`v412-cal-${files.indexOf(file)}.png`),Buffer.from(shot.data,'base64'));
    // The side column must not overflow while a countdown is showing.
    assert.equal(await ev('document.documentElement.scrollWidth'),1280);
    for(let i=0;i<220;i++) {if(await ev('!calBusy'))break;await sleep(60);}
    assert.equal(await ev('calBusy'),false);
    assert.equal(await ev('VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline("同學校準測試"))'),true,
      await ev('document.querySelector("#dockErr,#errMsg").textContent'));
    if(file==='index.html') {
      await ev('document.querySelector("#micBtn").click()');await wait('mediaRecorder?.state==="recording"');
      assert.equal(await ev('Array.from(document.querySelectorAll(".acting-dock>.cue-section")).filter(e=>e.getBoundingClientRect().height>0).length'),4);
      assert.equal(await ev('document.querySelector("#cueContext").textContent===SCENES[0].name'),true);
      assert.equal(await ev('document.querySelector("#cueOpening").textContent.includes(SCENES[0].opening)'),true);
      await ev('document.querySelector("#cancelRecBtn").click()');await wait('!mediaRecorder');
      assert.equal(await ev('document.querySelector("#calScriptFold").open'),false);
      // 真正走錄音結果與三選一 callback；所有請求均由本機回覆或攔截。
      await ev(`ClassroomCloud.fetchCommunityModel=async()=>({ok:true,status:{users:3,usableSamples:12,counts:Object.fromEntries(CommunityModel.labels.map(e=>[e,2])),passed:false}});
      window.makeLocalTurn=async()=>{
        const blob=await(await fetch(encodeURI('音檔/學生S1-真心.m4a'))).blob();
        await handleUserAudio(blob,'麥克風語音');
      };setPickedEmo('放棄委屈');`);
      await ev('makeLocalTurn()');
      await wait('pendingCorrections.size===1 && !busy');
      for(const [width,height] of [[320,900],[375,900],[768,900],[1024,900],[1280,900],[1440,900],[1280,720]]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await sleep(150);
        assert.equal(await ev('document.querySelector("#promptToggleBtn").getAttribute("aria-expanded")'),'false');
        assert.equal(await ev('Array.from(document.querySelectorAll(".acting-dock>.cue-section")).every(e=>e.hidden)'),true);
        await ev('document.querySelector("[data-voice-correction]").scrollIntoView({block:"start",behavior:"instant"})');
        const pendingLayout=await ev(`(()=>{
          const feed=document.querySelector('#chatFeed').getBoundingClientRect(),card=document.querySelector('[data-voice-correction]').getBoundingClientRect();
          return {width:innerWidth,height:innerHeight,feedHeight:feed.height,cardHeight:card.height,
            cardVisible:card.top>=feed.top-1 && card.bottom<=feed.bottom+1,
            progressVisible:document.querySelector('[data-voice-community-progress]').getBoundingClientRect().bottom<=feed.bottom+1,
            progressSingleLine:document.querySelector('[data-voice-community-progress]').offsetHeight<=parseFloat(getComputedStyle(document.querySelector('[data-voice-community-progress]')).lineHeight)+1,
            scrollWidth:document.documentElement.scrollWidth,bodyHeight:document.body.scrollHeight,
            summaryHeight:document.querySelector('.prompt-toolbar').offsetHeight,
            dockHeight:document.querySelector('.acting-dock').offsetHeight};
        })()`);
        assert.equal(pendingLayout.scrollWidth,width,JSON.stringify(pendingLayout));
        if(width>=861) assert(pendingLayout.bodyHeight<=height,JSON.stringify(pendingLayout));
        if(width===1280 && height===720) assert(pendingLayout.feedHeight>=300,JSON.stringify(pendingLayout));
        if(width===1440) {
          assert(pendingLayout.cardVisible && pendingLayout.progressVisible && pendingLayout.progressSingleLine,JSON.stringify(pendingLayout));
          assert(pendingLayout.dockHeight<=pendingLayout.summaryHeight+18,JSON.stringify(pendingLayout));
        }
        report.push({file,state:'pending-correction',...pendingLayout});
        const pendingShot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        fs.writeFileSync(path.join(os.tmpdir(),`v412-correction-${width}-${height}.png`),Buffer.from(pendingShot.data,'base64'));
        // 等待中仍可切換；不影響錄音前選的心情，兩種狀態皆不水平溢位。
        await ev('document.querySelector("#promptToggleBtn").click()');
        assert.equal(await ev('document.querySelector("#promptToggleBtn").getAttribute("aria-expanded")'),'true');
        assert.equal(await ev('document.documentElement.scrollWidth'),width);
        assert.equal(await ev('pickedEmo'),'放棄委屈');
        await ev('document.querySelector("#promptToggleBtn").click()');
      }
      for(const [i,feedback] of ['fits','differs','unsure'].entries()) {
        if(i) {await ev('makeLocalTurn()');await wait('pendingCorrections.size===1 && !busy');}
        await ev(`(()=>{
          const card=Array.from(document.querySelectorAll('[data-voice-correction]')).at(-1);
          if('${feedback}'==='differs') card.querySelector('[data-confirmed-emotion]').value='真心開心';
          card.querySelector('[data-emotion-feedback="${feedback}"]').click();
        })()`);
        assert.equal(await ev('pendingCorrections.size'),0);
        assert.equal(await ev('document.querySelector("#promptToggleBtn").getAttribute("aria-expanded")'),'true');
        assert.equal(await ev('Array.from(document.querySelectorAll(".acting-dock>.cue-section")).every(e=>!e.hidden)'),true);
        assert.equal(await ev('pickedEmo'),'放棄委屈');
      }
    }
    await ev('testAudio.src.stop();testAudio.ctx.close()');
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(os.tmpdir(),'v412-layout.json'),JSON.stringify(report,null,2));
  console.log('24 page/width layouts and pending-correction layouts passed; both real 10-second MediaRecorder calibrations saved; all three corrections restored prompts without changing emotion. External requests intercepted: '+external.length);
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
