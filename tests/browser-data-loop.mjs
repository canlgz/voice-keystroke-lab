import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import assert from 'node:assert/strict';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'layout-check-')),host=process.env.TEST_SITE_URL||'http://127.0.0.1:56035';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=spawn(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore'});
try{
let port;for(let i=0;i<100;i++){try{port=fs.readFileSync(path.join(dir,'DevToolsActivePort'),'utf8').split('\n')[0];break}catch{await sleep(80)}}
const list=await(await fetch('http://127.0.0.1:'+port+'/json')).json();const ws=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let seq=0;const pending=new Map(),errors=[],requests=[];let blockUploads=true;ws.onmessage=e=>{const m=JSON.parse(e.data);pending.get(m.id)?.(m);
if(m.method==='Fetch.requestPaused'){
 const req=m.params.request; requests.push(req);
 const body=req.url.includes('capabilities')?{local_stt:false}:{ok:true,records:[]};
 call('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:req.postData && blockUploads ? 503 : 200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(body)).toString('base64')}).catch(()=>{});
}
if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);};const call=(method,params={})=>new Promise(res=>{pending.set(++seq,res);ws.send(JSON.stringify({id:seq,method,params}))});
const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.result.exceptionDetails)throw Error(r.result.exceptionDetails.exception?.description);return r.result.result.value;};
const wait=async s=>{for(let i=0;i<130;i++){if(await ev(s))return;await sleep(70)}throw Error('timeout '+s+' '+await ev('document.body.innerText.slice(-500)'))};
await call('Fetch.enable',{patterns:[{urlPattern:'*/api/*'},{urlPattern:'https://script.google.com/*'}]});await call('Runtime.enable');await call('Page.enable');await call('Page.addScriptToEvaluateOnNewDocument',{source:'Math.random=()=>0.31;  window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;'});

await call('Page.navigate',{url:host+'/index.html'});await wait('!!window.ClassroomCloud');
const sample=JSON.parse(fs.readFileSync('tests/voice-fixtures.json','utf8'))[0];
await ev(`window.queueTest={uid:'queue-integration-1',timestamp:new Date().toISOString(),who:'測試',acoustics:${JSON.stringify(sample.ac)},...VoiceCore.sampleIdentity('測試')};ClassroomCloud.uploadRecord('voice',queueTest,{wav16kB64:'dGVzdA=='});`);
await sleep(350);
const queue=()=>ev(`new Promise((resolve,reject)=>{const q=indexedDB.open('emotion-upload-queue-v1');q.onsuccess=()=>{const r=q.result.transaction('samples').objectStore('samples').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}})`);
assert.equal((await queue()).length,1);
await ev(`queueTest.confirmedEmotion='激動生氣';ClassroomCloud.uploadRecord('voice',queueTest)`);await sleep(250);
assert.equal((await queue())[0].options.wav16kB64,'dGVzdA==');
blockUploads=false;await call('Page.reload');
await wait('!!window.ClassroomCloud');await sleep(1700);
assert.equal((await queue()).length,0);
const posted=()=>requests.filter(r=>r.postData).map(r=>{try{return JSON.parse(r.postData)}catch{return {}}});
assert(posted().some(r=>r.record?.uid==='queue-integration-1'&&r.record.confirmedEmotion==='激動生氣'&&r.wav16kB64==='dGVzdA=='));
console.log('Failed upload persisted with audio; latest correction retried after reload; queue drained.');
await call('Page.navigate',{url:host+'/'+encodeURIComponent('情緒對話機器人.html')});await wait('!!document.querySelector("#manualTextInp")');
await ev(`document.querySelector('#manualTextInp').value='今天有點累，事情做不完';`);
await ev(`(async()=>{const blob=await(await fetch(encodeURI('音檔/學生S1-委屈.m4a'))).blob();await handleBotAudio(blob)})()`);
await wait('botTurns.length===1 && !busy');
await ev(`document.querySelector('.va-detail').open=true;document.querySelector('[data-confirmed-emotion]').value='放棄委屈';document.querySelector('[data-confirmed-emotion]').dispatchEvent(new Event('change'));document.querySelector('[data-emotion-feedback=differs]').click()`);
await sleep(500);
assert(posted().some(r=>r.action==='submit_voice'&&r.record?.sourceLabel==='機器人直接實測'&&r.wav16kB64?.length>100));
assert(posted().some(r=>r.record?.confirmedEmotion==='放棄委屈'&&r.record?.emotionFeedback==='differs'&&r.record?.participantId));
assert.equal(await ev(`JSON.parse(localStorage.getItem('bot-measurements-v1'))[0].confirmedEmotion`),'放棄委屈');
console.log('Bot audio, actual text, identity, user correction and same-UID cloud update passed.');
await ev(`handleTextOnlySend('今天做得很好，謝謝你')`);
await wait('botTurns.length===2 && !busy');
await ev(`const root=botTurns[1].cardEl;root.querySelector('[data-confirmed-emotion]').value='真心開心';root.querySelector('[data-confirmed-emotion]').dispatchEvent(new Event('change'));root.querySelector('[data-emotion-feedback=fits]').click()`);
await sleep(500);
assert(posted().some(r=>r.action==='submit_typing'&&r.record?.confirmedEmotion==='真心開心'&&r.record?.participantId));
console.log('Typed conversation measurements and self-report are collected separately.');
await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
await ev(`document.querySelector('.va-detail').open=false;document.querySelector('#chatFeed').scrollTop=99999`);await sleep(100);
assert(await ev('document.documentElement.scrollWidth<=innerWidth'));
let shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/voice-bot-final.png',Buffer.from(shot.result.data,'base64'));
await call('Page.navigate',{url:host+'/'+encodeURIComponent('語調情緒解析室.html')+'?cloud=off'});await wait('!!document.querySelector("#calRecBtn")');
await ev(`(async()=>{const ctx=new AudioContext();const b=await(await fetch(encodeURI('音檔/學生S1-真心.m4a'))).arrayBuffer();const src=ctx.createBufferSource();src.buffer=await ctx.decodeAudioData(b);src.loop=true;const dst=ctx.createMediaStreamDestination();src.connect(dst);await ctx.resume();src.start();window.testAudio={ctx,src,dst};VoiceCore.releaseWarmMic();navigator.mediaDevices.getUserMedia=async()=>dst.stream;})()`);
await ev('document.querySelector("#calRecBtn").click()');await wait('calBusy');await wait('!calBusy');
assert(await ev('VoiceCore.getVoiceBaseline(document.querySelector("#who").value)?.featureVersion==="prosody-v2"'));
console.log('Six-second MediaRecorder calibration with a deterministic audio stream saved a valid personal baseline.');
assert.deepEqual(errors,[]);ws.close();
}finally{chrome.kill();await new Promise(r=>chrome.once('exit',r));fs.rmSync(dir,{force:true,recursive:true,maxRetries:3,retryDelay:120})}
