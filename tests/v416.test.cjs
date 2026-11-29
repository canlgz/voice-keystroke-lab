const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {VoiceCorrection, correctionDOM} = require('./correction-dom.cjs');
const ChatFlow = require('../話中有話流程.js');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const shared = read('共用.js'), lab = read('語調情緒解析室.html');
const extract = (source,name) => source.match(new RegExp(`function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`))[0];

test('v4.16 不對立即展開四種語氣、排除原目標並聚焦；未選語氣不寫入',()=>{
  for(const target of ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈']) {
    const h=correctionDOM(target),writes=[];
    VoiceCorrection.bind(h.card,(emotionFeedback,confirmedEmotion)=>writes.push({emotionFeedback,confirmedEmotion}));
    h.buttons[1].onclick();
    assert.equal(h.alternatives.hidden,false);assert.equal(h.tones[0].focused,true);
    assert.equal(h.buttons[1]['aria-expanded'],'true');assert.equal(h.buttons[1]['aria-pressed'],'true');
    assert.match(h.status.textContent,/請在下方選出.*選好才會存檔/);assert.equal(writes.length,0);
    const html=VoiceCorrection.render({label:'測試'}, {},target);
    const rendered=[...html.matchAll(/data-correction-emotion="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(rendered.length,4);assert(!rendered.includes(target));assert.doesNotMatch(html,/<select/);
    h.tones[0].onclick();
    assert.deepEqual(writes,[{emotionFeedback:'differs',confirmedEmotion:h.tones[0].dataset.correctionEmotion}]);
    assert.equal(h.tones[0]['aria-pressed'],'true');
    h.buttons[2].onclick();assert.equal(writes.at(-1).confirmedEmotion,'');
    assert(h.tones.every(t=>t['aria-pressed']==='false'));
  }
});

test('v4.16 沒有預選目標直接提供五種語氣與說不準；不顯示對或不對',()=>{
  const html=VoiceCorrection.render({label:'真心開心'}, {},'');
  assert.doesNotMatch(html,/data-emotion-feedback="(?:fits|differs)"|<select/);
  assert.equal((html.match(/data-correction-emotion=/g)||[]).length,5);
  assert(html.indexOf('我當時的語氣是')<html.indexOf('data-emotion-feedback="unsure"'));
  const h=correctionDOM(),writes=[];VoiceCorrection.bind(h.card,(...v)=>writes.push(v));
  assert.equal(h.alternatives.hidden,false);h.tones[4].onclick();
  assert.deepEqual(writes,[['differs','放棄委屈']]);
});

test('v4.16 兩頁渲染與綁定使用同一套程式，支援校正卡本身或外層節點',()=>{
  const c={VoiceCorrection};vm.createContext(c);
  vm.runInContext(extract(shared,'renderVoiceCorrection')+'\n'+extract(shared,'bindVoiceAssessment'),c);
  const rec={intendedEmo:'冷淡嘲諷'},b={label:'測試'};
  assert.equal(ChatFlow.correction(rec,b),c.renderVoiceCorrection(b,rec,rec.intendedEmo));
  for(const wrapped of [false,true]) {
    const h=correctionDOM(rec.intendedEmo),writes=[];
    c.bindVoiceAssessment(wrapped?{querySelector:()=>h.card}:h.card,(...args)=>writes.push(args));
    h.buttons[1].onclick();assert.equal(writes.length,0);h.tones[0].onclick();
    assert.deepEqual(writes,[['differs','真心開心']]);
  }
  for(const file of ['index.html','語調情緒解析室.html']) assert.match(read(file),/語音校正.js\?v=4.39/);
});

test('v4.16 聲音校準室沒有拉桿、快選、匯流卡、補字欄及文字／融合比較欄',()=>{
  assert.doesNotMatch(lab,/<input[^>]*type="range"|stageWeightPills|stageWeightRange|sideWeightRange|inlineLexInput|lexNodeWeight|blendNodeTag/);
  const table=extract(lab,'renderPkTableHtml');assert.doesNotMatch(table,/文字主判|融合主情緒/);
  assert.match(lab,/這一頁只看聲音，不看字面/);
  assert.match(lab,/const vocalWeightPct = 100/);
});

test('v4.16 聲音校準室機器結果等於純聲音；傳入舊權重或反向文字也不混入',()=>{
  const c={console,document:{addEventListener(){}},navigator:{onLine:false}};c.window=c;vm.createContext(c);
  vm.runInContext(shared.split('// ===== 課堂雲端收集器')[0],c);
  vm.runInContext(lab.match(/const EMO10 = \[[\s\S]*?const EMO10_IDS = [^;]+;/)[0],c);
  vm.runInContext(extract(lab,'getRunBlended')+'\nconst vocalWeightPct=100;\n'+extract(lab,'normalizeDissection'),c);
  const vocalEmotions={'反諷嘲弄':80,'平靜中性':20};
  for(const w of [0,65,100]) for(const hasLexical of [true,false]) {
    const b=c.getRunBlended({vocalEmotions,lexicalEmotions:{'喜悅興奮':100},hasLexical,transcript:'謝謝你真的太棒了'},w);
    assert.equal(b.topEmo,'反諷嘲弄');assert.equal(b.probs['反諷嘲弄'],80);
    assert.equal(b.probs['喜悅興奮'],0);assert.equal(b.vocalWeight,100);
  }
  const rec=c.normalizeDissection({vocal_emotions:vocalEmotions,lexical_emotions:{'喜悅興奮':100},transcript:'太棒了'},'測試','');
  assert.equal(rec.vocalWeight,100);assert.equal(rec.topEmo,'反諷嘲弄');assert.equal(rec.lexicalEmotions['喜悅興奮'],100);
});

test('v4.16 話中有話只有分析時提供拉桿，位於左欄、三回覆之前與摺疊區之外；無逐字稿停用',()=>{
  const rec={inputMode:'microphone',emotionFeedback:'fits',confirmedEmotion:'真心開心',hasLexical:true};
  assert.equal(ChatFlow.analysis({inputMode:'microphone'}),'');
  assert.doesNotMatch(ChatFlow.correction(rec,{label:'測試'}),/type="range"/);
  const html=ChatFlow.analysis(rec),range=html.indexOf('data-turn-range');
  assert(range<html.indexOf('data-confirmed-reply'));assert.doesNotMatch(html,/<details[^>]*chat-advanced/);
  assert.equal((html.match(/type="range"/g)||[]).length,1);assert.doesNotMatch(html,/data-turn-pills|dm-presets/);
  assert.match(html,/aria-label="聲音語調權重百分比"/);
  assert.match(ChatFlow.analysis({...rec,hasLexical:false}),/<input[^>]*data-turn-range[^>]* disabled>/);
  assert.match(html,/data-edit-correction/);
  const page=read('index.html');assert.doesNotMatch(page.match(/<aside class="side-rail"[\s\S]*?<\/aside>/)[0],/type="range"/);
});

test('v4.16 小聆仍使用原回饋下拉選單，且不載入新校正元件',()=>{
  const render=extract(shared,'renderVoiceAssessment');assert.match(render,/不太符合/);assert.match(render,/<select data-confirmed-emotion>/);
  assert.doesNotMatch(read('情緒對話機器人.html'),/語音校正.js/);
});

// 驗收補充：機器把稱讚當真時，中間那格要跟「只看字面」是同一句，不能掉到制式回覆；旁白括號不進泡泡。
test('② 機器聽成正向時，與只看字面用同一句「把話當真」的回覆', () => {
  const Flow = require('../話中有話流程.js');
  const scene = {obliviousPositive:'「哈哈不客氣啦！」（只看字面稱讚，完全沒聽出你在酸他）', replies:{'冷淡嘲諷':'抱歉，你是在酸我吧？'}};
  const rec = {emotionFeedback:'fits', confirmedEmotion:'冷淡嘲諷'};
  const r = Flow.replyComparison(rec, scene, {available:true, hasLexical:true, lexTopEmo:'真心開心', topEmo:'真心開心'});
  assert.equal(r.literalReply, '「哈哈不客氣啦！」');
  assert.equal(r.machineReply, r.literalReply);
  assert.equal(r.confirmedReply, '抱歉，你是在酸我吧？');
  assert.doesNotMatch(r.machineReply, /（/);
});
