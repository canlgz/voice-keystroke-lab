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
  const fixture = JSON.parse(fs.readFileSync(path.join(root,'tests/voice-fixtures.json'),'utf8'))[0].ac;
  const report=[];
  for (const width of [320,375,768,1024,1280,1440]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:origin+'/index.html?cloud=off'});
    await wait(`document.querySelector('#chatStepBar')?.dataset.step`);
    await ev(`window.qaBase={featureVersion:'prosody-v2',meanF0:170,semitones:5,sylPerSec:4,rawMeanDb:-22};
      window.qaAc=${JSON.stringify(fixture)};
      window.qaWrites=[];ClassroomCloud.uploadRecord=(kind,r)=>qaWrites.push({...r});
      ClassroomCloud.fetchCommunityModel=async()=>({ok:false});
      VoiceCore.getVoiceBaseline=()=>null;startScene('S1');`);
    const measure = async stage => {
      const result=await ev(`(()=>{const card=document.querySelector('[data-ecard]'),rect=card?.getBoundingClientRect(),feed=document.querySelector('#chatFeed').getBoundingClientRect();return {
        stage:document.querySelector('#chatStepBar').dataset.step,
        current:document.querySelectorAll('#chatStepBar [aria-current="step"]').length,
        scrollWidth:document.documentElement.scrollWidth,width:innerWidth,
        scrollHeight:document.documentElement.scrollHeight,height:innerHeight,
        cardVisible:!rect||(rect.top>=feed.top-1&&rect.bottom<=feed.bottom+1),
        analysis:!!document.querySelector('[data-chat-analysis]'),replies:document.querySelectorAll('[data-literal-reply], [data-aware-reply], [data-confirmed-reply]').length};})()`);
      assert.equal(result.scrollWidth,result.width,`${width}px ${stage} horizontal overflow`);
      assert.equal(result.current,1);
      if(width>=1024)assert(result.scrollHeight<=result.height,`${width}px ${stage} outer scroll`);
      report.push({width,scenario:stage,...result});return result;
    };
    assert.equal((await measure('uncalibrated')).stage,'1');
    await ev(`VoiceCore.getVoiceBaseline=()=>qaBase;startScene('S1');`);
    assert.equal((await measure('calibrated')).stage,'2');
    await ev(`setPickedEmo('放棄委屈');`);
    assert.equal((await measure('ready')).stage,'3');
    await ev(`window.qaResult=localFallbackAnalyze(qaAc,SCENES[0],qaBase,'你真的幫了超大的忙耶',false);
      window.qaRec={...qaResult,uid:'browser-v415',inputMode:'microphone',intendedEmo:'放棄委屈',who:'同學測試',transcript:'同學說我做得很好',personalBaseline:qaBase,acoustics:qaAc};
      window.qaRow=appendChatHtml('<div class="msg-row me"><div class="mini-av me">我</div><div class="msg-col"><div class="bubble voice-msg"><audio controls></audio><p>同學說我做得很好</p></div><div class="emo-card" data-ecard></div></div></div>');
      window.qaCard=qaRow.querySelector('[data-ecard]');
      window.qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply(65,false);syncPromptCorrection(qaRec);focusChatStage(4,qaCard);`);
    const pendingResult=await measure('pending');assert.equal(pendingResult.stage,'4');assert(!pendingResult.analysis);assert.equal(pendingResult.replies,0);
    if(width===1440) {
      assert(pendingResult.cardVisible,'1440×900 entire correction card must fit');
      const shot=await call('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(os.tmpdir(),'v415-correction-1440.png'),Buffer.from(shot.data,'base64'));
    }
    for(const feedback of ['fits','differs','unsure']) {
      if(feedback!=='fits') await ev(`qaRec.emotionFeedback='';qaRec.confirmedEmotion='';qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply(65,false);syncPromptCorrection(qaRec);`);
      await ev(`qaCard.querySelector('[data-confirmed-emotion]').value='激動生氣';qaCard.querySelector('[data-emotion-feedback="${feedback}"]').click();`);
      const analyzed=await measure(feedback);assert.equal(analyzed.stage,'5');assert(analyzed.analysis);assert.equal(analyzed.replies,3);
      assert.equal(await ev(`qaRec.confirmedEmotion`),feedback==='fits'?'放棄委屈':feedback==='differs'?'激動生氣':'');
      assert.equal(await ev(`qaRec.transcript`),'同學說我做得很好');
      assert(await ev(`document.activeElement===qaCard.querySelector('[data-analysis-title]')`));
    }
    const boxes=await ev(`Array.from(qaCard.querySelectorAll('.chat-replies > section')).map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};})`);
    assert.equal(boxes.length,3);
    if(width===1440) {
      assert(boxes.every(b=>Math.abs(b.y-boxes[0].y)<1),'1440px replies must share one row');
      assert(boxes[0].right<=boxes[1].x && boxes[1].right<=boxes[2].x);
    }
    if(width===375) {
      assert(boxes.every(b=>Math.abs(b.x-boxes[0].x)<1),'375px replies must stack');
      assert(boxes[0].bottom<=boxes[1].y && boxes[1].bottom<=boxes[2].y);
    }
    await ev(`qaRec={...qaRec,emotionFeedback:'differs',confirmedEmotion:'冷淡嘲諷',
      transcript:'喔，哇。你這次，真的幫了超大的忙耶。',
      lexicalProbs:VoiceCore.analyzeChineseLexical('喔，哇。你這次，真的幫了超大的忙耶。','emo5').probs,
      vocalProbs:{'真心開心':100},vocalEvidence:null};
      qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply(65,false);`);
    assert(await ev(`qaCard.querySelector('[data-literal-reply]').textContent===SCENES[0].obliviousPositive && qaCard.querySelector('[data-confirmed-reply]').textContent===SCENES[0].replies['冷淡嘲諷'] && qaCard.querySelector('[data-conflict]').textContent==='話中有話：只看字面會回錯，機器這次也沒聽出來。'`));
    await ev(`qaRec.vocalProbs={'冷淡嘲諷':100};qaApply(0,false);window.qaRepliesBefore=Array.from(qaCard.querySelectorAll('.chat-replies .bubble')).map(el=>el.textContent);
      qaCard.querySelector('[data-turn-range]').value=100;qaCard.querySelector('[data-turn-range]').dispatchEvent(new Event('input'));`);
    assert(await ev(`(()=>{const after=Array.from(qaCard.querySelectorAll('.chat-replies .bubble')).map(el=>el.textContent);return after[0]===qaRepliesBefore[0] && after[1]!==qaRepliesBefore[1] && after[2]===qaRepliesBefore[2] && qaCard.querySelector('[data-conflict]').textContent==='話中有話：只看字面會回錯，但機器聽出來了。';})()`));
    if(width===375||width===1440) {
      await ev(`qaCard.querySelector('.chat-replies').scrollIntoView({block:'center'});`);
      const shot=await call('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(os.tmpdir(),`v415-three-replies-${width}.png`),Buffer.from(shot.data,'base64'));
    }
    await ev(`qaCard.querySelector('details').open=true;qaCard.querySelector('[data-turn-range]').value=100;qaCard.querySelector('[data-turn-range]').dispatchEvent(new Event('input'));`);
    await measure('advanced');
    for(const mode of ['preset','upload']) {
      await ev(`startNextChatLine();qaRec={...qaRec,uid:'${mode}',inputMode:'${mode}',isPreset:${mode==='preset'},emotionFeedback:'',confirmedEmotion:''};qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply(65,false);syncPromptCorrection(qaRec);`);
      assert.equal((await measure(mode)).stage,'5');
      assert(await ev(`!qaCard.querySelector('[data-voice-correction]') && !VoiceCore.communityEligibility(qaRec).eligible`));
    }
    assert(await ev(`!qaCard.querySelector('[data-turn-lexical]')`));
    for (const suggested of [true,false]) {
      await ev(`qaRec={...qaRec,uid:'missing-words',inputMode:'microphone',isPreset:false,emotionFeedback:'differs',confirmedEmotion:'激動生氣',
        hasLexical:false,transcript:'（尚未取得實際逐字稿）',lexicalText:'',
        suggestedLine:${JSON.stringify(suggested?'太棒了謝謝你！'+ '這是錄音當時的建議台詞。'.repeat(8):'')},
        literalReply:'尚未取得文字',awareReply:'還不確定',
        vocalProbs:{'真心開心':0,'平靜自然':0,'冷淡嘲諷':95,'激動生氣':3,'放棄委屈':2},vocalEvidence:null};
        qaApply=mountChatTurn(qaCard,qaRec,SCENES[0]);qaApply(65,false);syncPromptCorrection(qaRec);
        qaCard.querySelector('[data-turn-lexical]').scrollIntoView({block:'center'});`);
      await measure(`missing-words-${suggested}`);
      assert(await ev(`(()=>{const block=qaCard.querySelector('[data-turn-lexical]'),replies=qaCard.querySelector('.chat-replies');return !block.closest('details') && block.getBoundingClientRect().bottom<=replies.getBoundingClientRect().top && getComputedStyle(block).display!=='none' && qaCard.querySelectorAll('[data-turn-lex-inp]').length===1;})()`));
      assert.equal(await ev(`!!qaCard.querySelector('[data-turn-lex-suggest]')`),suggested);
      if(width===320||width===375||width===1440) {
        const shot=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(os.tmpdir(),`v415-lexical-${width}-${suggested}.png`),Buffer.from(shot.data,'base64'));
      }
      await ev(`window.qaBefore=[qaCard.querySelector('[data-literal-reply]').textContent,qaCard.querySelector('[data-aware-reply]').textContent];
        qaCard.querySelector('[data-turn-lex-inp]').value='太棒了謝謝你';
        qaCard.querySelector('[data-turn-lex-inp]').dispatchEvent(new Event('input'));`);
      assert.equal(await ev(`qaRec.hasLexical`),false);
      assert.equal(await ev(`qaRec.transcript`),'（尚未取得實際逐字稿）');
      await ev(suggested ? `qaCard.querySelector('[data-turn-lex-suggest]').click()` : `qaCard.querySelector('[data-turn-lex-form] button').click()`);
      assert(await ev(`qaRec.hasLexical && !!qaRec.lexicalText && !qaCard.querySelector('[data-turn-lex-inp]') && qaCard.querySelector('[data-turn-lexical]').textContent.includes('你說的是：')`));
      assert(await ev(`qaCard.querySelector('[data-literal-reply]').textContent!==qaBefore[0] && qaCard.querySelector('[data-aware-reply]').textContent!==qaBefore[1] && qaCard.querySelector('[data-conflict]').textContent.includes('話中有話：只看字面會回錯，機器這次也沒聽出來。')`));
      await measure('lexical-summary');
      await ev(`qaCard.querySelector('[data-turn-lex-edit]').click()`);
      assert(await ev(`document.activeElement===qaCard.querySelector('[data-turn-lex-inp]') && document.activeElement.value===qaRec.lexicalText`));
      await measure('lexical-edit');
      await ev(`qaCard.querySelector('[data-turn-lex-inp]').value='我很生氣';qaCard.querySelector('[data-turn-lex-form] button').click()`);
      assert.equal(await ev(`qaRec.lexicalText`),'我很生氣');
      assert.equal(await ev(`qaRec.transcript`),'（尚未取得實際逐字稿）');
      assert(await ev(`qaCard.querySelector('[data-conflict]').textContent.includes('這句話字面和心裡想的一致，沒有話中有話。')`));
    }
    const shot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(os.tmpdir(),`v415-analysis-${width}.png`),Buffer.from(shot.data,'base64'));
  }
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal(external.length,0,'No production cloud requests should be attempted');
  fs.writeFileSync(path.join(os.tmpdir(),'v415-layout.json'),JSON.stringify(report,null,2));
  console.log('PASS: six widths, five stages, correction gate, all feedback options, examples, focus, overflow and 1440×900 card visibility.');
} finally {
  chrome.kill();await chromeExit;
  fs.rmSync(profile,{force:true,recursive:true,maxRetries:3,retryDelay:120});
}
