const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = read('情緒對話機器人.html');
const model = require('../打字共同模型.js');
const keys = model.labels;
const plain = value => JSON.parse(JSON.stringify(value));
const fast = {keyCount:10, charCount:5, msPerChar:120, meanDwell:50, rhythmCV:25,
  pausePer10:0, pauseCount:0, delRatio:0, pasted:false};
const neutral = [
  '收到～這句我還看不太出你的心情，多跟我說一點？',
  '你打這句時，最想讓我知道什麼？我想聽你說。',
  '這句我還拿不準。願意說說剛剛發生了什麼嗎？'
];

function harness() {
  const stored = new Map(), uploads = [], turns = [];
  const input = {};
  const ctx = {
    performance:{now:()=>1000},
    document:{addEventListener(){}, getElementById:()=>input}, busy:false, aiCfg:{provider:'local'},
    localStorage:{getItem:k=>stored.get(k), setItem:(k,v)=>stored.set(k,v)},
    TypingCommunityModel:model, whoNow:()=>'同學#R1', timeNow:()=>'12:00',
    ClassroomCloud:{uploadRecord:(kind,rec)=>uploads.push(rec)},
    sessionTypingSamples:[], typingModelState:{}, recentBotReplies:[],
    registerTurn:turn=>turns.push(turn), updateCommunityTypingCount(){},
    appendChatHtml() {
      const card = {querySelector:()=>null, querySelectorAll:()=>[]};
      const elements = {'[data-comp-card]':card, '[data-reply-text]':{}, '[data-reply-av]':{}};
      return {querySelector:selector=>elements[selector]};
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0], ctx);
  vm.runInContext(read('打字判讀.js'), ctx);
  function load(from, to) {
    const a = html.indexOf(from), b = html.indexOf(to, a);
    assert(a >= 0 && b > a);
    vm.runInContext(html.slice(a,b), ctx);
  }
  load('const EMOS =', 'const ClassCalibrationEngine');
  load('function pickReply(', 'async function generateLlmReplyIfReady(');
  load('function compactComposition(', 'async function handleBotAudio(');
  load('const PAUSE_MS =', '// ===== 5.');
  async function send(text, overrides) {
    ctx.extractLiveTypingMetrics = () => ({...fast, charCount:[...text].length, ...overrides});
    await ctx.handleTextOnlySend(text);
    return turns.at(-1);
  }
  return {ctx, core:ctx.VoiceCore, send, uploads, stored};
}
const replyOf = turn => turn.replyEl.querySelector('[data-reply-text]').textContent;

test('v4.21 四級線索、兩種比重、短句上限與貼上優先', () => {
  const {core} = harness();
  for (const [options, strength, weights, share] of [
    [{pasted:true,usedCommunityModel:true},'none',[0,0],0],
    [{keyCount:1,hasSyncedBaseline:true},'none',[0,0],0],
    [{priorSampleCount:2},'weak',[35,60],.5],
    [{priorSampleCount:3},'medium',[55,80],.75],
    [{hasSyncedBaseline:true},'medium',[55,80],.75],
    [{usedCommunityModel:true},'strong',[78,100],1]
  ]) {
    for (const [i, matchedKeyword] of [true,false].entries()) {
      const check = (metrics, weight) => assert.deepEqual(plain(core.typingEvidencePolicy({
        ...fast,...options,...metrics,matchedKeyword
      })), {strength,rhythmWeight:weight,rhythmShare:share});
      check({}, weights[i]);
      if (strength !== 'none') {
        const cap = strength === 'weak' ? 30 : 50;
        for (const short of [{charCount:3},{keyCount:7}]) check(short, Math.min(weights[i],cap));
      }
    }
  }
});

test('v4.21 快打「好啊隨便你」保留原始 100%，成分與回覆採用弱線索混合', async () => {
  const {send,uploads} = harness();
  const turn = await send('好啊隨便你');
  assert.equal(turn.analysis.handwrittenProbs['真心開心'],100);
  assert.deepEqual(turn.analysis.rhythmProbs,turn.analysis.handwrittenProbs);
  assert.equal(turn.analysis.modelVersion,'typing-v4.7');
  assert.equal(turn.blended.topEmo,'冷淡嘲諷');
  assert.equal(turn.blended.probs['冷淡嘲諷'],50);
  assert.match(turn.cardEl.innerHTML,/線索強度：弱/);
  assert.doesNotMatch(turn.cardEl.innerHTML,/78%/);
  assert.match(replyOf(turn),/無言|敷衍/);
  assert.equal(uploads[0].typingEvidenceStrength,'weak');
  assert.equal(uploads[0].vocalWeight,35);
  assert.deepEqual(uploads[0].rhythmProbs,turn.analysis.rhythmProbs);
  assert.deepEqual(uploads[0].handwrittenProbs,turn.analysis.handwrittenProbs);
});

test('v4.21 缺詞且線索弱時顯示原因、淡化比例，三句中性回覆輪替並略過外部 AI', async () => {
  const {ctx,send,uploads,stored} = harness();
  let requests = 0;
  ctx.aiCfg = {provider:'openai',oaiKey:'offline-test-only'};
  ctx.generateLlmReplyIfReady = async () => { requests++; return '測試'; };
  for (let i=0; i<4; i++) {
    // 三次按鍵有節奏，但不足以新增工作階段參考句。
    const turn = await send('鉛筆在桌上',{keyCount:3});
    assert.equal(turn.blended.uncertain,true);
    assert.match(turn.cardEl.innerHTML,/<strong>說不準<\/strong>.*沒有明顯的情緒字/);
    assert.match(turn.cardEl.innerHTML,/typing-reference[\s\S]*成分僅供參考/);
    assert.equal(replyOf(turn),neutral[i % 3]);
    ctx.renderTypedTurnEmoAndReply(turn);
    assert.equal(replyOf(turn),neutral[i % 3]);
  }
  assert.equal(requests,0);
  assert.equal(uploads.length,4);
  assert(JSON.parse(stored.get('bot-measurements-v1')).every(r=>r.uncertain && r.emotionFeedback === ''));
});

test('v4.21 重新判為說不準後，延遲到達的外部回覆不覆蓋中性回覆', async () => {
  const {ctx,send} = harness();
  ctx.typingModelState.speakerBaselines = {'同學':{refSpd:320}};
  ctx.aiCfg = {provider:'openai',oaiKey:'offline-test-only'};
  let finish;
  ctx.generateLlmReplyIfReady = () => new Promise(resolve => { finish = resolve; });
  const turn = await send('鉛筆在桌上');
  assert.equal(turn.blended.uncertain,false);
  ctx.typingModelState.speakerBaselines = {};
  turn.analysis = ctx.analyzeChatTyping(turn.rec.metrics,turn.rec.text,turn.who,turn.priorSampleCount);
  ctx.renderTypedTurnEmoAndReply(turn);
  assert.equal(turn.blended.uncertain,true);
  finish('測試用的舊回覆');
  await new Promise(resolve => setImmediate(resolve));
  assert(neutral.includes(replyOf(turn)));
  assert.equal(turn.llmReply,null);
});

test('v4.21 第四句才用前三句當個人參考，同步個人基準則可從第一句使用', async () => {
  const {ctx,send} = harness();
  const first = await send('明天在教室');
  await send('明天在教室',{pasted:true});
  await send('明天在教室');
  assert.equal((await send('明天在教室')).blended.strength,'weak');
  const fourth = await send('明天在教室');
  assert.equal(fourth.blended.strength,'medium');
  assert.match(fourth.cardEl.innerHTML,/線索強度：中，跟你這次對話前幾句比/);
  ctx.renderTypedTurnEmoAndReply(first);
  assert.equal(first.blended.strength,'weak');
  const rerun = () => {
    first.analysis = ctx.analyzeChatTyping(first.rec.metrics,first.rec.text,first.who,first.priorSampleCount);
    ctx.renderTypedTurnEmoAndReply(first);
  };
  const previousSpeed = first.analysis.rel.relSpd;
  rerun();
  assert.equal(first.analysis.rel.relSpd,previousSpeed);
  ctx.typingModelState.speakerBaselines = {'同學':{refSpd:0}};
  rerun();
  assert.equal(first.blended.strength,'weak');
  ctx.typingModelState.speakerBaselines['同學'].refSpd = 600;
  rerun();
  assert.equal(first.blended.strength,'medium');
  assert.equal(first.analysis.rel.relSpd,.2);
  assert.match(first.cardEl.innerHTML,/同步過的個人打字基準/);
});

test('v4.21 通過驗收且適用本句的共同準則沿用舊混合與反差，並排仍顯示原始手寫規則', async () => {
  const {ctx,core,send} = harness();
  const turn = await send('太棒了謝謝你幫忙');
  ctx.activeTypingCommunityModel = {
    schema:model.schema, version:'offline-test',
    validation:{method:'leave-one-user-out',users:10,samples:50,macroF1:.7,recall:[.7,.7,.7,.7,.7]},
    centroids:Object.fromEntries(keys.map(k=>[k,[Array(7).fill(k === '冷淡嘲諷' ? 0 : 8)]]))
  };
  ctx.renderTypedTurnEmoAndReply(turn);
  assert.equal(turn.blended.strength,'weak');
  ctx.syncedTypingBaselineRecords = [{...fast, uid:'base', participantId:turn.rec.identity.participantId,
    g:'B',emo:'平靜基準',matchRatio:1,immersion:2}];
  for (const text of ['太棒了謝謝你幫忙','鉛筆在桌上']) {
    turn.rec.text = text;
    ctx.renderTypedTurnEmoAndReply(turn);
    const predicted = model.predict(ctx.activeTypingCommunityModel,turn.rec.metrics,fast).probs;
    const lex = core.analyzeChineseLexical(text);
    const old = core.blendDualTrack({channel:'typing', keys, lexicalProbs:lex.probs, vocalProbs:predicted,
      vocalWeightPct:lex.matchedKeyword ? 78 : 100, hasLexical:lex.matchedKeyword});
    assert.equal(turn.blended.strength,'strong');
    assert.deepEqual(plain(turn.blended.probs),plain(old.probs));
    assert.equal(turn.blended.mismatch,old.mismatch);
    assert.equal(turn.analysis.modelVersion,'offline-test');
    assert.deepEqual(plain(turn.analysis.rhythmProbs),predicted);
    assert.equal(turn.analysis.handwrittenProbs['真心開心'],100);
    assert.match(turn.cardEl.innerHTML,/線索強度：強，用了共同準則和你的個人基準/);
  }
});

test('v4.21 沒有命中詞仍按比例拉平，反差只在中強線索標出，最高值 40% 才有結論', () => {
  const {core} = harness();
  const raw = Object.fromEntries(keys.map(k=>[k,k === '冷淡嘲諷' ? 100 : 0]));
  for (const [reference, expected] of [[{},false],[{priorSampleCount:3},true],[{usedCommunityModel:true},true]]) {
    const result = core.blendChatTyping(fast,core.analyzeChineseLexical('謝謝你'),raw,reference);
    assert.equal(result.mismatch,expected);
  }
  const lex = core.analyzeChineseLexical('鉛筆在桌上');
  for (const [reference,expected] of [[{},37],[{priorSampleCount:3},64]]) {
    const result = core.blendChatTyping(fast,lex,raw,reference);
    assert.equal(result.probs['冷淡嘲諷'],expected);
  }
  for (const [peak,uncertain] of [[39,true],[40,false]]) {
    const split = Object.fromEntries(keys.map((k,i)=>[k,[peak,61-peak,15,12,12][i]]));
    const result = core.blendChatTyping(fast,lex,split,{usedCommunityModel:true});
    assert.equal(result.uncertain,uncertain);
    if (uncertain) assert.match(result.reason,/線索分散/);
  }
});

test('v4.21 貼上與極少按鍵保留提示，有詞只看字面、沒詞就平靜', async () => {
  const {send,core} = harness();
  for (const metrics of [{pasted:true},{keyCount:1}]) {
    const cold = await send('你開心就好',metrics);
    assert.equal(cold.blended.strength,'none');
    assert.deepEqual(cold.blended.probs,core.analyzeChineseLexical(cold.rec.text).probs);
    assert.match(cold.cardEl.innerHTML,/偵測為貼上或極少按鍵/);
    assert.doesNotMatch(cold.cardEl.innerHTML,/線索強度：/);
    const calm = await send('桌上的鉛筆',metrics);
    assert.equal(calm.blended.probs['平靜自然'],60);
    assert.equal(calm.blended.uncertain,false);
  }
});

test('v4.21 十二個冷淡片語先於內含單字，獨立舊詞原樣分類', () => {
  const {core} = harness();
  const top = (text,mode) => {
    const lex = core.analyzeChineseLexical(text,mode);
    assert(lex.matchedKeyword,text);
    return Object.keys(lex.probs).sort((a,b)=>lex.probs[b]-lex.probs[a])[0];
  };
  for (const phrase of '隨便你 隨便啦 你說了算 你高興就好 你開心就好 無所謂 沒差 好啦好啦 是喔 呵呵 喔好 都可以啦'.split(' ')) {
    assert.equal(top(phrase,'emo5'),'冷淡嘲諷',phrase);
    assert.equal(top(phrase,'emo10'),'冷淡敷衍',phrase);
  }
  for (const [text,five,ten] of [
    ['我很開心','真心開心','喜悅興奮'],['隨便','放棄委屈','委屈難過'],['算了','放棄委屈','委屈難過'],
    ['都可以','平靜自然','平靜中性'],['都好','平靜自然','平靜中性']
  ]) {
    assert.equal(top(text,'emo5'),five);
    assert.equal(top(text,'emo10'),ten);
  }
});

test('v4.21 打字與語音都能區分幫忙、道謝與工作繁忙', () => {
  const {ctx} = harness();
  const probs = {真心開心:95,平靜自然:5,冷淡嘲諷:0,激動生氣:0,放棄委屈:0};
  const readReply = (text,isVoice,options={}) =>
    ctx.generateLocalChatbotReply({probs,topEmo:'真心開心',...options},text,{isVoice}).reply;
  for (const voice of [true,false]) {
    for (const thanks of ['太棒了謝謝你幫忙','感謝你幫了大忙','作業謝啦','天氣很好，謝謝你幫忙']) {
      assert.match(readReply(thanks,voice),/不客氣|不用謝/);
    }
    for (const help of ['幫忙','幫個忙','幫了大忙']) {
      assert.doesNotMatch(readReply(help,voice),/壓力|負荷|喘不過氣|趕不上|最近忙|手上的事/);
    }
    assert.match(readReply('最近報告好忙',voice),/忙|趕不上|手上的事/);
    for (const [text,mismatch] of [['謝謝，但我很累',false],['謝啦',true]]) {
      assert.doesNotMatch(readReply(text,voice,{mismatch,topEmo:'放棄委屈'}),/不客氣|不用謝/);
    }
  }
});

test('v4.21 語音示範 20 段逐一比對 v4.20 的五類與十類字面比例', () => {
  // 固定自修改前的 analyzeChineseLexical，依情緒欄位順序列出每個百分比。
  const expected = {
    '學生S1-真心': ['76,19,5,0,0','55,31,14,0,0,0,0,0,0,0'],
    '學生S1-平靜': ['18,58,12,0,12','0,32,48,20,0,0,0,0,0,0'],
    '學生S1-嘲諷': ['75,20,5,0,0','55,31,14,0,0,0,0,0,0,0'],
    '學生S1-生氣': ['0,7,9,70,14','0,0,7,0,0,64,19,0,0,10'],
    '學生S1-委屈': ['0,20,7,11,62','0,0,10,0,0,0,0,38,34,18'],
    '學生S2-真心': ['76,19,5,0,0','55,31,14,0,0,0,0,0,0,0'],
    '學生S2-平靜': ['18,58,12,0,12','0,32,48,20,0,0,0,0,0,0'],
    '學生S2-嘲諷': ['16,28,42,0,14','0,0,30,16,28,0,26,0,0,0'],
    '學生S2-生氣': ['0,7,9,69,15','0,0,7,0,0,62,20,0,0,11'],
    '學生S2-委屈': ['0,20,7,11,62','0,0,10,0,0,0,0,38,34,18'],
    '學生S3-真心': ['74,20,6,0,0','52,33,15,0,0,0,0,0,0,0'],
    '學生S3-平靜': ['18,58,12,0,12','0,32,48,20,0,0,0,0,0,0'],
    '學生S3-嘲諷': ['16,28,42,0,14','0,0,30,16,28,0,26,0,0,0'],
    '學生S3-生氣': ['0,7,9,69,15','0,0,7,0,0,62,20,0,0,11'],
    '學生S3-委屈': ['18,58,12,0,12','0,32,48,20,0,0,0,0,0,0'],
    '學生S4-真心': ['75,20,5,0,0','55,31,14,0,0,0,0,0,0,0'],
    '學生S4-平靜': ['18,58,12,0,12','0,32,48,20,0,0,0,0,0,0'],
    '學生S4-嘲諷': ['16,28,42,0,14','0,0,30,16,28,0,26,0,0,0'],
    '學生S4-生氣': ['0,7,9,69,15','0,0,7,0,0,62,20,0,0,11'],
    '學生S4-委屈': ['0,20,7,11,62','0,0,10,0,0,0,0,38,34,18'],
  };
  const fixtures = JSON.parse(read('tests/voice-fixtures.json'));
  const {core} = harness();
  assert.equal(fixtures.length,20);
  for (const {file,line} of fixtures) {
    const name = path.basename(file,'.m4a');
    const actual = ['emo5','emo10'].map(mode => {
      const result = core.analyzeChineseLexical(line,mode);
      assert(result.matchedKeyword,name);
      return Object.values(result.probs).join(',');
    });
    assert.deepEqual(actual,expected[name],name);
  }
});

test('v4.21 四頁版本、快取網址與筆數模板', () => {
  for (const file of ['index.html','語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html']) {
    const page = read(file);
    assert.match(page,/id="verPill"[^>]*>v4\.52</);
    for (const [,url] of page.matchAll(/(?:src|href)="([^"]+\.(?:css|js)(?:\?[^"]*)?)"/g)) {
      assert.match(url,/\?v=4\.52$/);
    }
    if (['index.html','語調情緒解析室.html'].includes(file)) assert(page.includes('v4.52 · ${j.count} 筆'));
  }
});
