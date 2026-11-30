const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Flow = require('../話中有話流程.js');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const rec = {uid:'compact-test',inputMode:'microphone',intendedEmo:'冷淡嘲諷',emotionFeedback:'fits',confirmedEmotion:'冷淡嘲諷',hasLexical:true};

// Track actual tag ancestry rather than relying on substring order across nested sections.
function parse(markup) {
  const root={tag:'root',attrs:'',children:[]}, stack=[root], nodes=[];
  for (const m of markup.matchAll(/<(\/?)([a-z][\w-]*)\b([^>]*)>/gi)) {
    const [,close,tag,attrs]=m;
    if(close) { assert.equal(stack.pop().tag,tag,`balanced ${tag}`); continue; }
    const node={tag,attrs,parent:stack.at(-1),children:[],start:m.index};
    node.parent.children.push(node);nodes.push(node);
    if(!['input','col','br','hr','img','meta','link'].includes(tag)) stack.push(node);
  }
  assert.equal(stack.length,1);
  const attr=(node,name)=>new RegExp(`(?:^|\\s)${name}(?:[=\\s]|$)`).test(node.attrs);
  const hook=name=>nodes.find(n=>attr(n,name));
  const cls=name=>nodes.find(n=>new RegExp(`class="[^"]*\\b${name}\\b`).test(n.attrs));
  const within=(node,parent)=>{ for(let n=node;n;n=n.parent) if(n===parent) return true;return false; };
  return {nodes,attr,hook,cls,within};
}

test('v4.45 結論列、基準小字、兩欄主區、下一步與頁尾依序排列，沒有摺疊區',()=>{
  const markup=Flow.analysis(rec), d=parse(markup);
  const header=d.cls('chat-analysis-header'), conclusion=d.cls('chat-conclusion-row'), main=d.cls('chat-analysis-main'), next=d.cls('chat-next');
  assert.equal(d.nodes.filter(n=>n.tag==='details').length,0);
  const meta=d.cls('chat-analysis-meta'), footer=d.cls('chat-analysis-footer');
  assert(header.start<conclusion.start && conclusion.start<meta.start && meta.start<main.start && main.start<next.start && next.start<footer.start);
  assert.equal(main.children.length,2);
  assert(d.within(d.cls('chat-mixer'),main));assert(d.within(d.cls('chat-replies'),main));
  for(const hook of ['data-conclusion','data-agreement','data-conflict']) assert(d.within(d.hook(hook),conclusion));
  assert.equal(d.hook('data-agreement').parent,d.hook('data-conflict').parent);
  assert(d.within(d.hook('data-analysis-title'),header));assert(d.within(d.hook('data-edit-correction'),header));
  assert.doesNotMatch(markup,/chat-advanced|<details|<summary/);
});

test('v4.45 原有掛勾保留，貼切度緊接主角回覆，基準摘要同列、採用與進度在頁尾',()=>{
  const d=parse(Flow.analysis({...rec,lexicalText:'同學說得真好'})), footer=d.cls('chat-analysis-footer'),main=d.cls('chat-analysis-main');
  for(const hook of ['data-turn-range','data-reset-weight','data-edit-correction','data-turn-lexical','data-turn-lex-edit','data-fit','data-next-tone','data-next-scene','data-mix-table','data-mix-note','data-aware-reply','data-literal-reply','data-confirmed-reply','data-conclusion','data-baseline-comparison','data-community-eligibility','data-voice-community-progress','data-evidence','data-save-status']) assert(d.hook(hook),hook);
  for(const hook of ['data-turn-range','data-reset-weight','data-mix-table','data-mix-note','data-aware-reply','data-literal-reply','data-confirmed-reply']) assert(d.within(d.hook(hook),main),hook);
  for(const hook of ['data-turn-lexical','data-baseline-comparison']) assert(d.within(d.hook(hook),d.cls('chat-analysis-meta')),hook);
  assert.equal(d.hook('data-baseline-comparison').tag,'span');
  assert.equal(d.hook('data-baseline-comparison').children.length,0);
  assert.equal(d.hook('data-evidence'),d.hook('data-mix-note'));
  assert(!d.hook('data-mini-bars'));
  const primary=d.cls('chat-reply-primary');
  assert(d.within(d.hook('data-fit'),primary));
  assert(primary.children.indexOf(d.hook('data-fit'))>primary.children.indexOf(d.hook('data-aware-reply')));
  for(const hook of ['data-community-eligibility','data-voice-community-progress']) assert(d.within(d.hook(hook),footer),hook);
  assert(d.nodes.some(n=>d.attr(n,'data-save-status') && d.within(n,footer)));
  assert(d.nodes.some(n=>d.attr(n,'data-save-status') && d.within(n,d.cls('chat-save-badge'))));
});

test('v4.37 沒聽清字時補字區在結論列下方、主區上方，只有一份且不藏在摺疊區',()=>{
  const d=parse(Flow.analysis({...rec,hasLexical:false,suggestedLine:'同學做得很好'}));
  const lexical=d.hook('data-turn-lexical');
  assert.equal(d.nodes.filter(n=>d.attr(n,'data-turn-lexical')).length,1);
  assert(lexical.start>d.cls('chat-conclusion-row').start && lexical.start<d.cls('chat-analysis-main').start);
  assert(!d.nodes.some(n=>n.tag==='details'));
  for(const hook of ['data-turn-lex-suggest','data-turn-lex-form','data-turn-lex-inp','data-turn-lex-status']) assert(d.within(d.hook(hook),lexical),hook);
  assert(d.attr(d.hook('data-turn-range'),'disabled'));
});

for(const inputMode of ['preset','upload']) test(`v4.37 ${inputMode} 卡片內排除／本機保留說明只說一次，沒有修改校正或本人存檔狀態`,()=>{
  const markup=Flow.analysis({...rec,inputMode}), d=parse(markup);
  assert.equal(markup.split('不計入共同數據庫').length-1,1);
  assert.equal(markup.split('只留在這台裝置').length-1,1);
  assert(!d.hook('data-edit-correction'));assert(!d.hook('data-save-status'));
  const page=read('index.html'), prompt=page.match(/function renderPromptDock\([^\n]*\) \{[\s\S]*?\n\}/)[0];
  assert.doesNotMatch(prompt,/不計入共同數據庫|demoNote/);
});

for(const feedback of ['', 'differs']) test(`v4.37 校正未完成（${feedback || '尚未選'}）不產生任何分析內容`,()=>{
  assert.equal(Flow.analysis({...rec,emotionFeedback:feedback,confirmedEmotion:''}),'');
  const correction=Flow.correction({...rec,emotionFeedback:feedback,confirmedEmotion:''},{label:'不應先揭露機器結果'});
  assert.doesNotMatch(correction,/data-chat-analysis|data-conclusion|data-mix-table|data-aware-reply|data-analysis-title/);
});

test('v4.37 CSS 以卡片容器 760px 分欄、固定表格、次要回覆兩行，提供全文與鍵盤焦點',()=>{
  const css=read('話中有話流程.css'), markup=Flow.analysis({...rec,emotionFeedback:'unsure',confirmedEmotion:''});
  assert.match(css,/\.msg-col:has\(> \.emo-card > \[data-chat-analysis\]\) \{ container:chat-card \/ inline-size;/);
  assert.match(css,/@container chat-card \(min-width:760px\) \{\s*#view-chat \.chat-analysis-main \{ grid-template-columns:minmax\(0,1.1fr\) minmax\(0,1fr\);/);
  assert.match(css,/\.chat-analysis-main \{[^}]*grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/height:24px;[^}]*border-bottom/);
  assert.match(css,/\.chat-reply-secondary \.bubble \{[^}]*-webkit-line-clamp:2;[^}]*overflow:hidden;[^}]*font-size:14px/);
  assert.match(css,/\.chat-reply-unconfirmed \.bubble \{ -webkit-line-clamp:1;/);
  assert.match(css,/\.chat-reply-secondary \.bubble:focus-visible \{ -webkit-line-clamp:unset;/);
  for(const hook of ['data-literal-reply','data-confirmed-reply','data-mix-note']) assert.match(markup,new RegExp(`${hook}[^>]*tabindex="0"`));
  assert.match(markup,/data-analysis-title/);
  assert.match(read('index.html'),/root\?\.querySelector\("\[data-analysis-title\]"\)/);
  for(const match of css.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) assert(Number(match[1])>=13);
  for(const file of ['語調情緒解析室.html','打字語氣測試.html','情緒對話機器人.html']) assert.doesNotMatch(read(file),/話中有話流程\.css/);
});

test('v4.37 已有雲端事件仍會更新主區標記與頁尾的完整狀態',()=>{
  const source=read('共用.js'), listener=source.match(/window.addEventListener\("classroom-upload-state", \(\{detail\}\) => \{[\s\S]*?\n  \}\);/)[0];
  let callback;
  const nodes=[{dataset:{saveStatus:rec.uid},hidden:true},{dataset:{saveStatus:rec.uid},hidden:true},{dataset:{saveStatus:'other'},hidden:true}];
  const ctx={window:{addEventListener:(_,fn)=>callback=fn},document:{querySelectorAll:()=>nodes},uploadStates:new Map([[rec.uid,{state:'pending',text:'已存在這台裝置，還沒送到雲端；網路恢復會補送'}]])};
  vm.runInNewContext(listener,ctx);callback({detail:{uid:rec.uid}});
  for(const n of nodes.slice(0,2)) { assert.equal(n.hidden,false);assert.match(n.textContent,/還沒送到雲端/);assert.equal(n.dataset.uploadState,'pending'); }
  assert.equal(nodes[2].hidden,true);
});

test('v4.45 合併說明最多四行，聚焦或點擊可展開，保留整列容器寬度與頁尾分隔',()=>{
  const css=read('話中有話流程.css'), page=read('index.html');
  assert.match(css,/\.msg-row\.me:has\(\[data-chat-analysis\]\) \{ width:100%; \}/);
  assert.match(css,/\[data-mix-note\] \{[^}]*-webkit-line-clamp:4;[^}]*overflow:hidden/);
  assert.match(css,/\[data-mix-note\]:focus \{[^}]*-webkit-line-clamp:unset;[^}]*overflow:visible/);
  assert.match(page,/mixNote\.onclick = \(\) => mixNote\.focus\(\)/);
  assert.match(css,/\.chat-analysis-footer \{[^}]*display:flex;[^}]*flex-wrap:wrap/);
  assert.match(css,/\.chat-analysis-footer[^}]*::before \{ content:'｜'/);
  assert.doesNotMatch(css,/chat-advanced/);
});
