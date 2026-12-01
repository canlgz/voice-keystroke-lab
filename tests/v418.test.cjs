const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {read, stationHarness, metric} = require('./typing-station-dom.cjs');
const {VoiceCorrection, correctionDOM} = require('./correction-dom.cjs');
const ChatFlow = require('../話中有話流程.js');
const texts = {
  sending:'已存在這台裝置，正在送到雲端…',
  sent:'✓ 已存檔，並送到雲端',
  pending:'已存在這台裝置，還沒送到雲端；網路恢復或下次開這一頁時會自動補送',
  local:'已存在這台裝置（目前沒有連到雲端）'
};
const copy = x => JSON.parse(JSON.stringify(x));
const tick = () => new Promise(resolve => setImmediate(resolve));

// Execute the real queue and DOM listener against fake IndexedDB and timers.
// All HTTP responses are mocked; no server or production endpoint is contacted.
function cloudHarness({saved=[],off=false}={}) {
  const disk = new Map(saved.map(x=>[x.uid,copy(x)])), timers = new Map(), listeners = new Map();
  const events=[], posts=[], nodes=[], data=new Map(); let serial=0;
  const db = {transaction(){
    const tx={objectStore:()=>Object.fromEntries(['getAll','put','delete'].map(method=>[method,value=>{
      const req={};
      queueMicrotask(()=>{
        if(method==='delete'&&h.failDelete){tx.error=Error('storage unavailable');tx.onerror();return;}
        if(method==='getAll')req.result=[...disk.values()].map(copy);
        if(method==='put')disk.set(value.uid,copy(value));
        if(method==='delete')disk.delete(value);
        tx.oncomplete();
      });
      return req;
    }]))}; return tx;
  }};
  const h={disk,timers,events,posts,nodes,reply:async()=>({ok:true,text:async()=>'{"ok":true}'})};
  const c={URLSearchParams,location:{search:off?'?cloud=off':''},
    CLASSROOM_CLOUD_CFG:{DEFAULT_GAS_URL:'https://collector.invalid',DEFAULT_CLASS_CODE:'測試'},
    localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},
    document:{getElementById:()=>null,querySelectorAll:s=>s==='[data-save-status]'?nodes:[]},
    indexedDB:{open(){const req={result:db};queueMicrotask(()=>req.onsuccess());return req;}},
    setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
    addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},
    dispatchEvent:event=>{events.push(copy(event.detail));for(const fn of listeners.get(event.type)||[])fn(event);return true;},
    CustomEvent:class {constructor(type,init){this.type=type;this.detail=init.detail;}},
    fetch:async(url,opts)=>{assert.equal(url,'https://collector.invalid');posts.push(JSON.parse(opts.body));return h.reply(posts.at(-1));}
  };
  c.window=c;vm.createContext(c);
  const source=read('共用.js');vm.runInContext(source.slice(source.indexOf('// ===== 課堂雲端收集器')),c);
  vm.runInContext(read('語音校正.js'),c);
  h.cloud=c.ClassroomCloud;h.correction=c.VoiceCorrection;
  h.online=()=>Promise.all((listeners.get('online')||[]).map(fn=>fn({type:'online'})));
  h.advance=async ms=>{for(const [id,t] of [...timers])if(t.ms===ms&&timers.delete(id))await t.fn();};
  h.line=uid=>{const node={dataset:{saveStatus:uid},textContent:'',hidden:true};nodes.push(node);return node;};
  return h;
}

test('v4.18 共用標題、兩種初始提示與不對提示；選替代語氣前不提交',()=>{
  for(const mode of ['voice','typing']) {
    const html=VoiceCorrection.render({label:'平靜自然'},{uid:'r'},'真心開心',{mode});
    assert.match(html,/<div class="va-title"><b>④ 自己校正（選完自動存檔）<\/b>/);
    assert.equal(html.match(/data-feedback-status role="status">([^<]*)</)[1],mode==='typing'
      ?'選完才會存檔，才能進下一回合。按 1＝對、2＝不對、3＝說不準；展開後按 1–4 選語氣。'
      :'選完才會存檔，也才看得到分析。');
    assert.match(html,/data-save-status="r" role="status" hidden/);
  }
  const dom=correctionDOM('真心開心'),writes=[];
  VoiceCorrection.bind(dom.card,(...args)=>writes.push(args));dom.buttons[1].onclick();
  assert.equal(dom.status.textContent,'請在下方選出自己當時的語氣，選好才會存檔。');
  assert.equal(writes.length,0);dom.tones[0].onclick();assert.equal(writes.length,1);
  assert.match(read('語調情緒解析室.html'),/id="stepTitle4"[^>]*>自己校正<span[^>]*>（選完自動存檔）/);
  assert.match(read('語調情緒解析室.html'),/const labels = \["校準", "目標語氣", "錄音", "自己校正", "分析波形"\]/);
  assert.match(read('打字語氣測試.html'),/③ 自己校正/);
});

test('v4.18 skipped／ok／queued 對應固定文字，沒有 ok 或尚待送絕不宣告 sent',()=>{
  const {uploadState}=cloudHarness().cloud;
  for(const [result,queued,state] of [
    [{skipped:true},false,'local'],[{ok:true},false,'sent'],[{queued:true},true,'pending'],
    [{ok:true},true,'pending'],[{ok:true,queued:true},false,'pending'],[{sending:true},true,'sending'],
    [{ok:false},false,'pending'],[{},false,'pending'],[{ok:'true'},false,'pending']
  ])assert.deepEqual(copy(uploadState(result,queued)),{state,text:texts[state]});
  for(const result of [{},{queued:true},{ok:false},{skipped:true},{sending:true}]){
    assert.notEqual(uploadState(result).state,'sent');assert.notEqual(uploadState(result).text,texts.sent);
  }
});

test('v4.18 送失敗留佇列 → online 補送成功；同 uid 所有狀態行自動更新',async()=>{
  const h=cloudHarness(),first=h.line('r'),second=h.line('r'),other=h.line('other');
  const record={uid:'r',emotionFeedback:'fits',confirmedEmotion:'平靜自然'};
  h.reply=async()=>{throw Error('offline');};
  assert.deepEqual(copy(await h.cloud.uploadRecord('voice',record)),{queued:true,ok:false});
  assert(h.disk.has('r'));assert.equal(h.cloud.getUploadState('r').state,'pending');
  assert.deepEqual(h.events.map(x=>x.state),['sending','pending']);
  for(const node of [first,second])assert.equal(node.textContent,texts.pending);
  h.reply=async()=>({ok:true,text:async()=>'{"ok":true}'});await h.online();
  assert(!h.disk.has('r'));assert.equal(h.cloud.getUploadState('r').state,'sent');
  assert.deepEqual(h.events.map(x=>x.state),['sending','pending','sending','sent']);
  for(const node of [first,second]){assert.equal(node.textContent,texts.sent);assert.equal(node.hidden,false);}
  assert.equal(other.textContent,'');assert.equal(other.hidden,true);
  assert.deepEqual(record,{uid:'r',emotionFeedback:'fits',confirmedEmotion:'平靜自然'});
  assert.match(h.correction.saveStatus(record),/data-save-status="r" role="status" >✓ 已存檔，並送到雲端/);
});

test('v4.18 HTTP 成功但回應沒有 ok，仍是 pending；60 秒後自動補送',async()=>{
  const h=cloudHarness();h.reply=async()=>({ok:true,text:async()=>'{"count":1}'});
  await h.cloud.uploadRecord('typing',{uid:'r'});assert.equal(h.cloud.getUploadState('r').state,'pending');
  assert(!h.events.some(x=>x.state==='sent'));h.reply=async()=>({ok:true,text:async()=>'{"ok":true}'});
  await h.advance(60000);assert.equal(h.cloud.getUploadState('r').state,'sent');
});

test('v4.18 雲端未啟用只顯示 local、不排隊也不送出',async()=>{
  const h=cloudHarness({off:true}),line=h.line('r');
  assert.deepEqual(copy(await h.cloud.uploadRecord('voice',{uid:'r'})),{skipped:true});
  assert.equal(line.textContent,texts.local);assert.equal(h.posts.length,0);assert.equal(h.disk.size,0);
  assert.deepEqual(h.events,[{uid:'r',state:'local'}]);
});

test('v4.18 重新開頁讀回 IndexedDB 待送資料；收到 ok 前不顯示送達',async()=>{
  const item={uid:'restored',branch:'voice',record:{uid:'restored'},endpoint:'https://collector.invalid',revision:1,options:{}};
  const h=cloudHarness({saved:[item]}),line=h.line('restored');
  let resolve;h.reply=()=>new Promise(r=>{resolve=r;});
  const running=h.advance(1000);await tick();
  assert(h.disk.has(item.uid));assert.equal(line.textContent,texts.sending);assert(!h.events.some(x=>x.state==='sent'));
  resolve({ok:true,text:async()=>'{"ok":true}'});await running;
  assert.equal(line.textContent,texts.sent);assert.equal(h.disk.size,0);
});

test('v4.18 debounce 多次更新只送最新版本，最後為 sent',async()=>{
  const h=cloudHarness(),line=h.line('r');
  for(const vocalWeight of [10,50,90]){
    const res=await h.cloud.uploadRecord('voice',{uid:'r',vocalWeight},{debounceMs:500});
    assert(res.queued);assert(!res.ok);
  }
  assert.equal(h.posts.length,0);assert.equal(line.textContent,texts.sending);
  await h.advance(500);assert.equal(h.posts.length,1);assert.equal(h.posts[0].record.vocalWeight,90);
  assert.equal(line.textContent,texts.sent);assert.equal(h.disk.size,0);
  const update=h.cloud.uploadRecord('voice',{uid:'r',vocalWeight:100},{debounceMs:500});
  assert.equal(line.textContent,texts.sending); // Immediately replace the previous sent state.
  await update;await h.advance(500);assert.equal(line.textContent,texts.sent);
});

test('v4.18 收到 ok 但 IndexedDB 尚未移除 uid 時仍是 pending，成功清除才為 sent',async()=>{
  const h=cloudHarness();h.failDelete=true;
  const result=await h.cloud.uploadRecord('voice',{uid:'r'});
  assert.equal(result.queued,true);assert.equal(result.ok,false);assert(h.disk.has('r'));
  assert.equal(h.cloud.getUploadState('r').state,'pending');assert(!h.events.some(x=>x.state==='sent'));
  h.failDelete=false;await h.online();assert.equal(h.cloud.getUploadState('r').state,'sent');assert.equal(h.disk.size,0);
});

test('v4.18 舊版正在送時更新相同 uid，舊 ok 不可提早宣告新版送達',async()=>{
  const h=cloudHarness(),resolvers=[];h.reply=()=>new Promise(resolve=>resolvers.push(resolve));
  const first=h.cloud.uploadRecord('voice',{uid:'r',vocalWeight:10});await tick();
  await h.cloud.uploadRecord('voice',{uid:'r',vocalWeight:90},{debounceMs:500});
  resolvers.shift()({ok:true,text:async()=>'{"ok":true}'});await tick();
  assert.equal(h.posts.length,2);assert.equal(h.posts[1].record.vocalWeight,90);
  assert.equal(h.cloud.getUploadState('r').state,'sending');assert(!h.events.some(x=>x.state==='sent'));assert(h.disk.has('r'));
  resolvers.shift()({ok:true,text:async()=>'{"ok":true}'});await first;
  await h.advance(500);assert.equal(h.cloud.getUploadState('r').state,'sent');assert.equal(h.posts.length,2);
});

test('v4.18 ③ 選完後 replyDock 存檔行在採用狀態上方，保存與 Enter 流程保留',()=>{
  const h=stationHarness();h.submit({...metric,id:'E-1',g:'R',emo:'開心',target:'收到',typed:'收到'});
  assert.equal(h.uploads.length,0);h.key('2');assert.equal(h.uploads.length,0);h.key('1');
  const html=h.$('replyDock').innerHTML,uid=h.uploads[0].uid;
  assert.match(html,new RegExp(`data-save-status="${uid}" role="status"`));
  assert(html.indexOf('data-save-status')<html.indexOf('data-typing-eligibility'));
  assert.match(html,/下一回合|看分析/);assert(h.$('typingContinueBtn').focused);
  h.$('typingContinueBtn').onclick();assert.equal(h.ctx.simIndex,1);
  assert.match(read('打字語氣測試.html'),/已保存自己校正完成的 \$\{[^}]+\} 回合；打完本輪才看分析。/);
});

test('v4.18 ② 重建分析卡保留存檔行；示範與上傳音檔不顯示本人送達狀態',()=>{
  const rec={uid:'r',inputMode:'microphone',emotionFeedback:'fits',confirmedEmotion:'真心開心'};
  assert.match(ChatFlow.analysis(rec),/<footer class="chat-analysis-footer"[\s\S]*data-save-status="r"/);
  for(const inputMode of ['preset','upload'])assert.doesNotMatch(ChatFlow.analysis({...rec,inputMode}),/data-save-status/);
});

test('v4.18 ① 完成後收合的第 4 步摘要仍顯示存檔與採用條件兩行',async()=>{
  const h=cloudHarness({off:true}),nodes=new Map();
  const $=id=>{
    if(!nodes.has(id))nodes.set(id,{dataset:{},querySelector:()=>({}),append(el){this.adoption=el;}});
    return nodes.get(id);
  };
  const rec={uid:'r',inputMode:'microphone',selfIntent:'喜悅興奮',emotionFeedback:'fits',confirmedEmotion:'真心開心'};
  await h.cloud.uploadRecord('prosody',rec);
  const c={$ ,CalibrationFlow:require('../聲音校準流程.js'),labState:{calibrated:true,target:rec.selfIntent,record:rec,current:5},
    VoiceCorrection:h.correction,VoiceCore:{getVoiceBaseline:()=>null,communityEligibility:()=>({eligible:true})},
    labWho:()=>'',voiceTargetEmotion:x=>x,targetHints:[],labEsc:x=>x,
    document:{querySelectorAll:()=>[],createElement:()=>({})},requestAnimationFrame:()=>{}};
  vm.createContext(c);
  const fn=read('語調情緒解析室.html').match(/function renderLabFlow\([^\n]*\) \{[\s\S]*?\n\}/)[0];
  vm.runInContext(fn,c);c.renderLabFlow();
  assert.equal($('stepBody4').hidden,true);assert.equal($('stepSummary4').hidden,false);
  assert.match($('stepSummary4').innerHTML,/已記錄：真心開心。<p data-save-status="r"/);
  assert($('stepSummary4').innerHTML.includes(texts.local));
  assert.equal($('stepSummary4').adoption.textContent,'✓ 符合採用條件（資料夠多、通過檢查後才會用上）');
  for(const inputMode of ['preset','upload']){
    c.labState.record={...rec,inputMode};$('stepSummary4').innerHTML='';c.renderLabFlow();
    assert.doesNotMatch($('stepSummary4').innerHTML,/data-save-status/);
  }
});

test('v4.18 四頁版本、筆數模板與靜態資源快取版本一致',()=>{
  for(const file of ['語調情緒解析室.html','index.html','打字語氣測試.html','情緒對話機器人.html']){
    const html=read(file);assert.match(html,/id="verPill"[^>]*>v4\.53<\/span>/);assert.doesNotMatch(html,/v4\.17|\?v=4\.17/);
    for(const m of html.matchAll(/(?:src|href)="[^"?]+\.(?:js|css)\?v=([^"]+)"/g))assert.equal(m[1],'4.53');
    if(['index.html','語調情緒解析室.html'].includes(file))assert.match(html,/`v4\.53 · \$\{j.count\} 筆`/);
  }
});

// 後台畫面會把頁籤換成「← 返回」，筆數標記暫時不存在；寫入前一定要先確認元素在。
test('index.html: 後台同步不會因為筆數標記不在而出錯', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  const unguarded = html.split('\n').filter(l => /^\s*\$\("navCount"\)\.textContent\s*=/.test(l));
  require('node:assert').deepStrictEqual(unguarded, []);
});

test('示範音檔與示範資料不送到試算表，也不進待送佇列；其他紀錄照送', async () => {
  const h = cloudHarness();
  for (const rec of [{uid:'d1',isPreset:true},{uid:'d2',inputMode:'preset'},{uid:'d3',isDemo:true}]) {
    assert.deepEqual(copy(await h.cloud.uploadRecord('prosody', rec)), {skipped:true, demo:true});
    assert(!h.disk.has(rec.uid));
    assert.match(h.cloud.demoNote(rec), /只留在這台裝置，不送到雲端/);
  }
  assert.equal(h.posts.length, 0);
  assert.equal(h.cloud.demoNote({uid:'u1',inputMode:'upload'}), '');
  await h.cloud.uploadRecord('prosody', {uid:'u1',inputMode:'upload'});
  assert.equal(h.posts.length, 1);
});
