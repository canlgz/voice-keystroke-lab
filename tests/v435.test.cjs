const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const V = require('../共同模型.js'), T = require('../打字共同模型.js');
const {trainingId} = require('./model-fixtures.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const gas = read('雲端收集器_AppsScript.gs'), html = read('情緒對話機器人.html'), shared = read('共用.js');
const people = Array.from({length:12}, (_, i) => trainingId('v435-person-' + i));
const examIds = Array.from({length:100}, (_, i) => 'v435-exam-' + i).filter(V.isHoldout).slice(0, 2);

// 與 v434 相同：純合成的五類可分資料，真正執行 GS 的讀表、build、GET 與快照。
function fixture(M, ids = people, classCode = '真人A') {
  return ids.flatMap((participantId, u) => {
    const common = {participantId, classCode, emotionFeedback:'fits', timestamp:new Date(1e12 + u * 1000).toISOString()};
    if (M === V) return V.labels.map((confirmedEmotion, i) => ({...common, uid:participantId+'-v'+i,
      inputMode:'microphone', confirmedEmotion, personalBaseline:{featureVersion:'prosody-v2', meanF0:170, sylPerSec:4},
      acoustics:{featureVersion:'prosody-v2', meanF0:170*2**((i-2)*3/12), sylPerSec:2+i, semitones:2+i*4,
        tailSt:-4+i*2, pauseCount:i, speechSpanSec:5, envCv:.2+i*.2, rawMeanDb:-20, voicedFraction:.7, clippedFraction:0}}));
    const metric = {keyCount:20, charCount:10, msPerChar:300, meanDwell:90, rhythmCV:25, pausePer10:.2, delRatio:2};
    return [{...common, ...metric, uid:participantId+'-base', g:'B', emo:'平靜基準', matchRatio:1, confirmedEmotion:'平靜自然'},
      ...T.labels.map((confirmedEmotion, i) => ({...common, ...metric, uid:participantId+'-t'+i, confirmedEmotion,
        msPerChar:300*Math.exp((i-1)*.6), meanDwell:90*Math.exp((i-1)*.35), rhythmCV:25+i*30, pausePer10:.2+i*1.5, delRatio:2+i*12}))];
  });
}
function service(scope = '') {
  const props = new Map(Object.entries({ADMIN_PIN:'teacher', SHEET_TABS_VERSION:'2', TIME_COLUMN_VERSION:'tw-1', COMMUNITY_SCOPE:scope}));
  const sheets = new Map();
  let now = Date.parse('2026-11-29T00:00:00Z'), locked = false, busy = false, attempts = 0, released = 0;
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  const lock = {tryLock() { attempts++; if (busy) return false; assert.equal(locked, false, '不可重複拿鎖'); locked = true; return true; },
    releaseLock() { assert(locked); locked = false; released++; }};
  const sheet = (name, rows) => ({rows, getName:()=>name, getLastRow:()=>rows.length,
    getDataRange:()=>({getValues:()=>rows}), appendRow:row=>rows.push(plain(row))});
  const ss = {getSheetByName:name=>sheets.get(name), insertSheet:name=>{
    const value = sheet(name, []); sheets.set(name, value); return value;
  }};
  const ctx = {Date:Clock, PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key) ?? null,
    setProperty:(key,value)=>props.set(key,value), deleteProperty:key=>props.delete(key)})},
    SpreadsheetApp:{openById:()=>ss}, LockService:{getScriptLock:()=>lock},
    Utilities:{formatDate:date=>new Date(date.getTime()+8*3600000).toISOString().slice(0,19).replace('T',' ')},
    ContentService:{MimeType:{JSON:'json'}, createTextOutput:text=>({text, setMimeType(){return this;}})}};
  vm.createContext(ctx); vm.runInContext(gas, ctx);
  const replace = (branch, records) => {
    const name = ctx.SHEET_NAMES[branch], rows = [['課堂代碼','完整紀錄'], ...records.map(r=>[r.classCode||'', JSON.stringify(r)])];
    sheets.set(name, sheet(name, rows));
  };
  replace('voice', fixture(V)); replace('typing', fixture(T));
  return {ctx, props, sheets, replace, get:parameter=>JSON.parse(ctx.doGet({parameter}).text),
    advance:ms=>{now+=ms;}, busy:value=>{busy=value;}, locks:()=>({attempts,released,locked})};
}
const rebuild = h => h.get({action:'rebuild_community', pin:'teacher'});

test('v4.35 重算先檢查 ADMIN_PIN；沒帶、錯碼、舊預設碼均不改屬性與試算表', () => {
  const h = service('__real__'); h.get({action:'community_model'});
  h.replace('voice', []); h.replace('typing', []);
  const before = [...h.props], rows = plain([...h.sheets.values()].map(s=>s.rows)), locks = h.locks();
  for (const pin of [undefined, 'wrong', '8888']) {
    assert.deepEqual(h.get({action:'rebuild_community', pin}), {ok:false,error:'通行碼錯誤（請輸入老師設定的管理者通行碼）'});
    assert.deepEqual([...h.props], before); assert.deepEqual(plain([...h.sheets.values()].map(s=>s.rows)), rows);
    assert.deepEqual(h.locks(), locks);
  }
});

test('v4.35 拿不到鎖回忙碌錯誤，不重設模型或快照', () => {
  const h = service(); h.get({action:'community_model'}); const before = [...h.props];
  h.busy(true);
  assert.deepEqual(rebuild(h), {ok:false,error:'雲端正在忙，請稍後再試一次'});
  assert.deepEqual([...h.props], before); assert.equal(h.locks().locked, false);
});

for (const scope of ['', '__real__', '真人A']) test(`v4.35 ${scope || '全部課程'} 刪列後立即重算兩模態，範圍不變；不足與全空均清 ACTIVE 並留 PREVIOUS`, () => {
  const h = service(scope);
  if (!scope) h.props.delete('COMMUNITY_SCOPE');
  const first = h.get({action:'community_model'});
  assert(V.accepts(first.model)); assert(T.accepts(first.typing.model));
  assert.equal(first.status.users, 12); assert.equal(first.typing.status.usableSamples, 60);
  for (const [M, branch] of [[V,'voice'], [T,'typing']]) h.replace(branch, fixture(M, people.slice(0,10)));
  const locks = h.locks(), next = rebuild(h); // 不等 30 秒，也只拿一次鎖直到重算結束。
  assert.equal(next.ok, true); assert.equal(next.scope, scope);
  assert.deepEqual(h.locks(), {attempts:locks.attempts+1, released:locks.released+1, locked:false});
  for (const [section, prefix, old] of [[next,'COMMUNITY',first.model], [next.typing,'TYPING_COMMUNITY',first.typing.model]]) {
    assert.equal(section.status.users, 10); assert.equal(section.status.usableSamples, 50); assert(section.status.passed);
    assert.deepEqual(JSON.parse(h.props.get(prefix+'_PREVIOUS')), old);
    assert.equal(h.props.get(prefix+'_PREVIOUS_SCOPE'), scope);
  }
  assert.deepEqual(h.get({action:'community_model'}), next);
  for (const [M, branch] of [[V,'voice'], [T,'typing']]) h.replace(branch, fixture(M, people.slice(0,9)));
  const failed = rebuild(h);
  for (const [section, prefix, old, M] of [[failed,'COMMUNITY',next.model,V], [failed.typing,'TYPING_COMMUNITY',next.typing.model,T]]) {
    assert.equal(section.model, null); assert.equal(section.status.passed, false);
    assert.equal(section.status.users, 9); assert.equal(section.status.usableSamples, 45);
    assert.equal(h.props.has(prefix+'_ACTIVE'), false);
    assert.deepEqual(JSON.parse(h.props.get(prefix+'_PREVIOUS')), old);
    assert.equal(h.props.get(prefix+'_PREVIOUS_SCOPE'), scope);
    assert.deepEqual(section.status, JSON.parse(h.props.get(prefix+'_STATUS')));
    assert.equal(section.status.schema, M.schema);
  }
  const previous = [h.props.get('COMMUNITY_PREVIOUS'), h.props.get('TYPING_COMMUNITY_PREVIOUS')];
  h.replace('voice', []); h.replace('typing', []);
  const empty = rebuild(h);
  assert.equal(empty.status.users, 0); assert.equal(empty.status.usableSamples, 0); assert.equal(empty.model, null);
  assert.equal(empty.typing.status.users, 0); assert.equal(empty.typing.status.usableSamples, 0); assert.equal(empty.typing.model, null);
  assert.deepEqual([h.props.get('COMMUNITY_PREVIOUS'), h.props.get('TYPING_COMMUNITY_PREVIOUS')], previous);
  assert.equal(h.props.get('COMMUNITY_SCOPE'), scope || undefined); assert.equal(empty.scope, scope);
  assert.equal(h.props.has('COMMUNITY_DIRTY'), false);
  assert.doesNotMatch(JSON.stringify(empty), /participantId|v435-person|acoustics|personalBaseline|完整紀錄/);
});

test('v4.35 同範圍重算通過或不足時，上一版仍考目前同一份考卷', () => {
  const h = service('__real__');
  for (const [M, branch] of [[V,'voice'], [T,'typing']]) h.replace(branch, [...fixture(M), ...fixture(M, examIds)]);
  const first = h.get({action:'community_model'});
  // 舊版中心故意輪換，證明 previous 評的是舊版，不是新模型的重複分數。
  for (const [prefix, M, model] of [['COMMUNITY',V,first.model], ['TYPING_COMMUNITY',T,first.typing.model]]) {
    const old = plain(model), centers = plain(old.centroids);
    M.labels.forEach((label, i)=>old.centroids[label]=centers[M.labels[(i+1)%5]]);
    h.props.set(prefix+'_ACTIVE', JSON.stringify(old));
  }
  const oldModels = [JSON.parse(h.props.get('COMMUNITY_ACTIVE')), JSON.parse(h.props.get('TYPING_COMMUNITY_ACTIVE'))];
  const next = rebuild(h);
  for (const [section, M, old] of [[next,V,oldModels[0]], [next.typing,T,oldModels[1]]]) {
    const records = [...fixture(M), ...fixture(M, examIds)];
    assert.deepEqual(section.status.holdout.current, M.evaluate(section.model, records));
    assert.deepEqual(section.status.holdout.previous, M.evaluate(old, records));
    assert.equal(section.status.holdout.current.macroF1, 1); assert.equal(section.status.holdout.previous.macroF1, 0);
  }
  for (const [M, branch] of [[V,'voice'], [T,'typing']]) h.replace(branch, fixture(M, examIds.slice(0,1)));
  const failed = rebuild(h);
  for (const [section, M, old] of [[failed,V,next.model], [failed.typing,T,next.typing.model]]) {
    assert.equal(section.model, null); assert.equal(section.status.holdout.current.macroF1, null);
    assert.deepEqual(section.status.holdout.previous, M.evaluate(old, fixture(M, examIds.slice(0,1))));
    assert.equal(section.status.holdout.previous.samples, section.status.holdout.current.samples);
  }
});

test('v4.35 立即重算沿用快照去重；同人數刪一筆不新增，人數變或超過24小時才新增', () => {
  const h = service(); h.get({action:'community_model'});
  const rows = h.sheets.get('成績快照').rows; assert.equal(rows.length, 3);
  rebuild(h); assert.equal(rows.length, 3);
  h.replace('voice', fixture(V).slice(1));
  assert.equal(rebuild(h).status.usableSamples, 59); assert.equal(rows.length, 3);
  h.replace('voice', fixture(V, people.slice(0,11))); rebuild(h);
  assert.equal(rows.length, 4); assert.equal(rows.at(-1)[1], '語音');
  h.advance(86400000); rebuild(h); assert.equal(rows.length, 4);
  h.advance(1); rebuild(h); assert.equal(rows.length, 6);
});

function pageHarness() {
  const elements = new Map(), storage = new Map(), events = [];
  const $ = id => {
    if (!elements.has(id)) elements.set(id, {textContent:'', innerHTML:'', hidden:false, disabled:false,
      dataset:{}, getBoundingClientRect:()=>({width:320})});
    return elements.get(id);
  };
  const ctx = {$, document:{getElementById:$, addEventListener(){}}, navigator:{}, botTurns:[],
    localStorage:{getItem:key=>storage.get(key)||null}, CommunityModel:V, TypingCommunityModel:T, EMOS:V.labels, esc:String,
    confirm:text=>{events.push(['confirm',text]); return true;},
    ClassroomCloud:{ensureAdminPin:()=>{events.push(['pin']); return 'teacher';}}};
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(shared.split('// ===== 課堂雲端收集器')[0], ctx);
  vm.runInContext(html.slice(html.indexOf('function renderCommunityComparison('), html.indexOf('function updateCommunityEligibility(')), ctx);
  vm.runInContext(html.slice(html.indexOf('window.activeCommunityModel = null;'), html.indexOf('$("refreshCommunityBtn").onclick')), ctx);
  vm.runInContext(html.match(/\$\("communityRebuildBtn"\)\.onclick = rebuildCommunity;/)[0], ctx);
  return {ctx, $, events};
}
function response(users = 12) {
  const h = service();
  for (const [M, branch] of [[V,'voice'], [T,'typing']]) h.replace(branch, fixture(M, people.slice(0,users)));
  return h.get({action:'community_model'});
}

test('v4.35 ④位置圖的管理者選範圍旁有立即重算與 status，送出順序為 PIN → confirm → 呼叫', async () => {
  assert.match(html, /id="communityScopeBtn"[^>]*>管理者選範圍<\/button>\s*<button[^>]*id="communityRebuildBtn"[^>]*>立即重算<\/button>/);
  assert.match(html, /id="communityRebuildNote"[^>]*role="status"/);
  const h = pageHarness(), data = response();
  h.ctx.ClassroomCloud.rebuildCommunity = async pin=>{h.events.push(['call',pin]); return data;};
  await h.$('communityRebuildBtn').onclick();
  assert.deepEqual(h.events, [['pin'], ['confirm','要照現在試算表裡的資料重新計算小聆的共同準則嗎？所有人的小聆都會跟著換；資料不夠時會回到『累積中』。'], ['call','teacher']]);
  assert.equal(h.$('communityRebuildNote').textContent, '已照現在的資料重算：語音 12 位・60 筆，打字 12 位・60 筆。');
  assert.equal(h.$('communityRebuildBtn').disabled, false);
  assert.equal(h.ctx.activeCommunityModel, data.model); assert.equal(h.ctx.activeTypingCommunityModel, data.typing.model);
  assert.match(h.$('communityMapChart').innerHTML, /data-state="active"/);
  assert.match(h.$('communityProgressMetrics').innerHTML.replace(/<[^>]+>/g, ''), /12／10 位/);
});

test('v4.35 重算不足門檻清掉同範圍舊模型、更新位置圖和卡片，小聆改用無共同模型狀態', async () => {
  const h = pageHarness(), before = response(), after = response(9);
  h.ctx.applyCommunityResponse(before);
  const rendered = [];
  const comparison = {innerHTML:''}, record = fixture(V)[0];
  h.ctx.botTurns.push({modality:'typing'}, {modality:'voice', rec:{ac:record.acoustics,baseline:record.personalBaseline},
    cardEl:{querySelector:()=>comparison}});
  h.ctx.renderTypedTurnEmoAndReply = () => rendered.push(h.ctx.activeTypingCommunityModel);
  h.ctx.ClassroomCloud.rebuildCommunity = async()=>after;
  await h.ctx.rebuildCommunity();
  assert.equal(h.ctx.activeCommunityModel, null); assert.equal(h.ctx.activeTypingCommunityModel, null);
  assert.deepEqual(rendered, [null]);
  assert.match(h.$('communityProgressState').textContent, /累積中/); assert.match(h.$('communityTypingState').textContent, /累積中/);
  assert.match(h.$('communityMapChart').innerHTML, /data-state="unknown"/);
  assert.match(h.$('communityProgressMetrics').innerHTML.replace(/<[^>]+>/g, ''), /9／10 位/);
  assert.match(h.$('communityTypingMetrics').innerHTML.replace(/<[^>]+>/g, ''), /45／50 筆/);
  assert.match(comparison.innerHTML, /共同數據庫的資料還不夠/);
  assert.equal(h.$('communityRebuildNote').textContent, '已照現在的資料重算：語音 9 位・45 筆，打字 9 位・45 筆。');
  // 其他人的④也會透過原本的公開刷新清掉已撤下的模型。
  h.ctx.applyCommunityResponse(before); h.ctx.ClassroomCloud.fetchCommunityModel = async()=>after;
  await h.ctx.refreshCommunityModel();
  assert.equal(h.ctx.activeCommunityModel, null); assert.equal(h.ctx.activeTypingCommunityModel, null);
});

test('v4.35 取消 PIN 或 confirm 不呼叫、不改模型；處理中停用且防止重複送出', async () => {
  const h = pageHarness(), data = response(); h.ctx.applyCommunityResponse(data);
  let calls = 0, finish;
  h.ctx.ClassroomCloud.rebuildCommunity = ()=>{calls++; return new Promise(resolve=>{finish=resolve;});};
  h.ctx.ClassroomCloud.ensureAdminPin = ()=>null; await h.ctx.rebuildCommunity();
  assert.equal(calls, 0); assert.equal(h.events.length, 0); assert.equal(h.$('communityRebuildBtn').disabled, false);
  h.ctx.ClassroomCloud.ensureAdminPin = ()=>'teacher'; h.ctx.confirm = ()=>false; await h.ctx.rebuildCommunity();
  assert.equal(calls, 0); assert.equal(h.ctx.activeCommunityModel, data.model);
  h.ctx.confirm = ()=>true;
  const pending = h.ctx.rebuildCommunity(); assert.equal(h.$('communityRebuildBtn').disabled, true);
  await h.ctx.rebuildCommunity(); assert.equal(calls, 1);
  finish(data); await pending; assert.equal(h.$('communityRebuildBtn').disabled, false);
});

test('v4.35 呼叫失敗顯示原因，位置圖、卡片與兩模型維持原樣，按鈕恢復', async () => {
  const h = pageHarness(), data = response(); h.ctx.applyCommunityResponse(data);
  const before = [...['communityMapChart','communityProgressMetrics','communityTypingMetrics'].map(id=>h.$(id).innerHTML), h.$('communityProgressState').textContent];
  h.ctx.ClassroomCloud.rebuildCommunity = async()=>{throw Error('雲端正在忙，請稍後再試一次');};
  await h.ctx.rebuildCommunity();
  assert.equal(h.$('communityRebuildNote').textContent, '沒有重算成功：雲端正在忙，請稍後再試一次');
  assert.deepEqual([...['communityMapChart','communityProgressMetrics','communityTypingMetrics'].map(id=>h.$(id).innerHTML), h.$('communityProgressState').textContent], before);
  assert.equal(h.ctx.activeCommunityModel, data.model); assert.equal(h.ctx.activeTypingCommunityModel, data.typing.model);
  assert.equal(h.$('communityRebuildBtn').disabled, false);
});

test('v4.35 ClassroomCloud.rebuildCommunity 沿用管理者 GET，錯碼清 session PIN、下次重問，錯誤原因可讀', async () => {
  const saved = new Map(), requests = [], prompts = [];
  let reply = {ok:true,status:{users:0},typing:{status:{users:0}}};
  const ctx = {URLSearchParams, location:{search:'',hostname:'classroom.invalid',protocol:'https:'},
    CLASSROOM_CLOUD_CFG:{DEFAULT_GAS_URL:'https://collector.invalid/exec?local=1'},
    localStorage:{getItem:()=>null}, sessionStorage:{getItem:key=>saved.get(key)||null, setItem:(key,value)=>saved.set(key,value)},
    document:{getElementById:()=>null, querySelectorAll:()=>[]}, addEventListener(){}, setTimeout(){},
    prompt:text=>{prompts.push(text); return 'teacher';},
    fetch:async(url,options)=>{requests.push([url,options]); return {json:async()=>reply};}};
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(shared.slice(shared.indexOf('// ===== 課堂雲端收集器')), ctx);
  assert.deepEqual(await ctx.ClassroomCloud.rebuildCommunity('p &碼'), reply);
  const [url, options] = requests[0];
  assert.equal(new URL(url).searchParams.get('action'), 'rebuild_community');
  assert.equal(new URL(url).searchParams.get('pin'), 'p &碼'); assert.equal(options.cache, 'no-store'); assert.equal(prompts.length, 0);
  saved.set('classroom-admin-unlocked-v1','wrong'); reply = {ok:false,error:'通行碼錯誤'};
  await assert.rejects(ctx.ClassroomCloud.rebuildCommunity(), /通行碼錯誤/);
  assert.equal(saved.get('classroom-admin-unlocked-v1'), '');
  reply = {ok:true}; await ctx.ClassroomCloud.rebuildCommunity(); assert.equal(prompts.length, 1);
  assert.equal(new URL(requests.at(-1)[0]).searchParams.get('pin'), 'teacher');
  reply = {ok:false,error:'Unknown action: rebuild_community'};
  await assert.rejects(ctx.ClassroomCloud.rebuildCommunity('teacher'), /雲端服務還沒更新.*立即重算/);
  reply = {ok:false,error:'雲端正在忙，請稍後再試一次'};
  await assert.rejects(ctx.ClassroomCloud.rebuildCommunity('teacher'), /雲端正在忙/);
});
