const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CommunityModel = require('../共同模型.js');
const ctx = { document: { addEventListener() {} }, navigator: {}, CommunityModel, TypingCommunityModel: require('../打字共同模型.js') };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0], ctx);
const core = ctx.VoiceCore;
const plain = x => JSON.parse(JSON.stringify(x));
const ac = { featureVersion: 'prosody-v2', meanF0: 180, sylPerSec: 4, semitones: 5,
  tailSt: -1, pauseCount: 1, speechSpanSec: 4, envCv: 0.4, rawMeanDb: -22, voicedFraction: 0.7, clippedFraction: 0 };
const base = { featureVersion: 'prosody-v2', meanF0: 170, sylPerSec: 4, semitones: 4 };
const record = { uid: 'synthetic-turn', participantId: 'anonymous-test', inputMode: 'microphone',
  isPreset: false, confirmedEmotion: CommunityModel.labels[0], emotionFeedback: 'fits', acoustics: ac, personalBaseline: base };
const fakeModel = { schema: CommunityModel.schema, version: 'synthetic-only',
  centroids: Object.fromEntries(CommunityModel.labels.map((e, i) => [e, [i, i / 10, 2 + i, -i, 0.2, 0.4]])),
  validation: { method: 'leave-one-user-out', users: 12, samples: 60, macroF1: 0.68, recall: [0.6, 0.6, 0.6, 0.6, 0.6] } };
const status = (users, usableSamples, extra = {}) => ({ users, usableSamples,
  counts: Object.fromEntries(CommunityModel.labels.map(e => [e, usableSamples / 5])), passed: false, ...extra });

test('位置圖不另加說明區塊；範圍列在搬移節點內，數字的意思寫在卡片上', () => {
  const html = fs.readFileSync(path.join(__dirname, '../情緒對話機器人.html'), 'utf8');
  assert.doesNotMatch(html, /community-map-explain|這張圖怎麼看/);
  const content = html.slice(html.indexOf('<div id="communityMapContent">'), html.indexOf('<div class="line-feed"'));
  for (const id of ['communityScopeLabel', 'communityScopeBtn', 'communityScopeSelect', 'communityScopeNote']) assert(content.includes(`id="${id}"`), id);
  assert.match(content, /<select id="communityScopeSelect"[^>]*hidden/);
  const card = html.slice(html.indexOf('function renderCommunityCard('), html.indexOf('let communityScope'));
  for (const words of ['亂猜', '及格', '全對', '輪流留一位同學當考生', '不是「100 句對幾句」', '每種至少 3 成', '足跡']) assert(card.includes(words), words);
  assert.doesNotMatch(card, /macro-F1|<progress/);
});

test('範圍：頁面不自己重算，改由雲端設定；送出前先確認，換範圍時不沿用舊範圍的模型', () => {
  const html = fs.readFileSync(path.join(__dirname, '../情緒對話機器人.html'), 'utf8');
  const code = html.slice(html.indexOf('let communityScopeCode'), html.indexOf('let latestCommunityMap'));
  assert.doesNotMatch(html, /pullClassRecords\(b, ""|communityScopeRecords|只在這台裝置/);
  assert.match(code, /ClassroomCloud\.fetchCommunityScopes\(\)/); assert.match(code, /confirm\([^)]*所有人的小聆都會跟著換/);
  assert.match(code, /applyCommunityResponse\(await ClassroomCloud\.setCommunityScope\(code\)\)/);
  assert.match(code, /if \(scope !== communityScopeCode\) \{ window\.activeCommunityModel = null; window\.activeTypingCommunityModel = null; \}/);
  const cloud = fs.readFileSync(path.join(__dirname, '../共用.js'), 'utf8');
  assert.match(cloud, /action=community_scopes/); assert.match(cloud, /action=set_community_scope&classCode=\$\{encodeURIComponent/);
});

test('語音 GENERATED 鏡像與共同模型.js 完全一致；雲端只在統計裡多存足跡', () => {
  const gas = fs.readFileSync(path.join(__dirname, '../雲端收集器_AppsScript.gs'), 'utf8');
  const src = fs.readFileSync(path.join(__dirname, '../共同模型.js'), 'utf8');
  assert.equal(gas.split('// BEGIN GENERATED COMMUNITY MODEL — source: 共同模型.js\n')[1].split('// END GENERATED COMMUNITY MODEL')[0], src);
  assert.doesNotMatch(src, /\|\|=|&&=|\?\?=/);
  assert.match(gas, /review\.history = M\.footprints\(records\);/);
});

test('卡片資料：成績、每種語氣幾成與足跡；和現在同人數的那一步不重複', () => {
  const history = [{ users: 10, samples: 50, macroF1: 0.5 }, { users: 11, samples: 55, macroF1: 0.62 }, { users: 12, samples: 60, macroF1: 0.6 }];
  const s = status(12, 60, { passed: true, macroF1: 0.6, recall: [0.9, 0.8, 0.7, 0.6, 0.5], history });
  const card = plain(core.communityCard(s, fakeModel, CommunityModel.accepts));
  assert.deepEqual(card.trail, [{ x: 10, y: 0.5 }, { x: 11, y: 0.62 }]);
  assert.equal(card.trend, 'down'); assert.equal(card.score, 0.6); assert.deepEqual(card.recall, [0.9, 0.8, 0.7, 0.6, 0.5]);
  const up = core.communityCard({ ...s, macroF1: 0.7 }, fakeModel, CommunityModel.accepts);
  assert.equal(up.trend, 'up');
  assert.equal(core.communityCard({ ...s, macroF1: 0.625 }, fakeModel, CommunityModel.accepts).trend, 'flat');
  // 舊服務沒有 history：不編造足跡，也不改變位置圖原本的資料形狀。
  const old = core.communityCard(status(12, 60, { passed: true }), fakeModel, CommunityModel.accepts);
  assert.equal(old.hasHistory, false); assert.equal(old.trail.length, 0); assert.equal(old.score, 0.68); assert.equal(old.trend, '');
  assert.equal(core.communityCard(status(3, 12), null, CommunityModel.accepts).score, null);
  assert.equal(core.communityCard(null, null, CommunityModel.accepts), null);
  const map = core.communityMap(s, fakeModel, null, null, true);
  assert.deepEqual(plain(map.voice.trail), [{ x: 10, y: 0.5 }, { x: 11, y: 0.62 }]);
  assert.match(map.ariaLabel, /比上一步退步/);
  assert.equal('trail' in core.communityMap(status(12, 60, { passed: true }), fakeModel, null, null, true).voice, false);
});

test('足跡：依時間重播、只回傳彙總數字，最多八步且最後一步等於現在', () => {
  const L = CommunityModel.labels, recs = [];
  let t = 0;
  for (let u = 0; u < 24; u++) for (let k = 0; k < 5; k++) recs.push({ uid: `fp-${u}-${k}`, timestamp: new Date(1e12 + (t++) * 1000).toISOString(),
    participantId: `fp-user-${u}`, inputMode: 'microphone', confirmedEmotion: L[k], emotionFeedback: 'fits', personalBaseline: base,
    acoustics: { ...ac, meanF0: 170 * Math.pow(2, (k * 2 + Math.sin(u)) / 12), semitones: 4 + k * 3, tailSt: k * 2 - 4, pauseCount: k, envCv: 0.3 + k * 0.2 } });
  const steps = CommunityModel.footprints(recs), now = CommunityModel.build(recs);
  assert(steps.length >= 2 && steps.length <= 8);
  assert.deepEqual(Object.keys(steps[0]), ['users', 'samples', 'macroF1', 'passed']);
  assert.equal(steps[0].users, 10);
  const last = steps[steps.length - 1];
  assert.equal(last.users, now.users); assert.equal(last.samples, now.usableSamples); assert.equal(last.macroF1, Math.round(now.macroF1 * 1000) / 1000);
  for (let i = 1; i < steps.length; i++) assert(steps[i].users > steps[i - 1].users);
  assert.doesNotMatch(JSON.stringify(steps), /fp-|participantId|timestamp/);
  // 打亂輸入順序結果相同；未滿 10 位沒有足跡。
  assert.deepEqual(CommunityModel.footprints(recs.slice().reverse()), steps);
  assert.deepEqual(CommunityModel.footprints(recs.slice(0, 40)), []);
  assert.deepEqual(CommunityModel.footprints(null), []);
  assert.equal(typeof require('../打字共同模型.js').footprints, 'function');
});

for (const [name, change, reason] of [
  ['示範', { isPreset: true }, '不是現場錄音（示範／上傳）'],
  ['上傳', { inputMode: 'upload' }, '不是現場錄音（示範／上傳）'],
  ['未校準', { personalBaseline: null }, '還沒做個人校準'],
  ['品質不足', { acoustics: { ...ac, rawMeanDb: -60 } }, '錄音品質不足'],
  ['未標註', { confirmedEmotion: '' }, '還沒標註自己的感受'],
  ['說不準', { emotionFeedback: 'unsure' }, '標了「說不準」'],
  ['合格', {}, ''],
]) {
  test(`採用條件：${name}與 CommunityModel.build 單筆結果一致`, () => {
    const r = { ...record, ...change }, before = JSON.stringify(r);
    const result = core.communityEligibility(r);
    assert.equal(result.reason, reason);
    assert.equal(result.eligible, reason === '');
    assert.equal(CommunityModel.build([r]).usableSamples, Number(result.eligible));
    assert.equal(JSON.stringify(r), before);
  });
}

test('採用條件：品質邊界、舊基準、缺少匿名身分或 UID 都與 build 一致', () => {
  for (const change of [
    { uid: '' }, { participantId: '' }, { inputMode: 'typing' }, { confirmedEmotion: '其他' },
    { personalBaseline: { ...base, featureVersion: 'old' } }, { personalBaseline: { ...base, meanF0: 50 } },
    { personalBaseline: { ...base, sylPerSec: 0 } },
    ...[{ featureVersion: 'old' }, { meanF0: 50 }, { speechSpanSec: 0.79 }, { voicedFraction: 0.119 },
      { rawMeanDb: -55 }, { clippedFraction: 0.1 }, { envCv: NaN }, { tailSt: undefined }].map(c => ({ acoustics: { ...ac, ...c } })),
    { acoustics: { ...ac, speechSpanSec: 0.8, voicedFraction: 0.12, rawMeanDb: -54.99, clippedFraction: 0.099 } }
  ]) {
    const r = { ...record, ...change };
    assert.equal(CommunityModel.build([r]).usableSamples, Number(core.communityEligibility(r).eligible));
  }
  assert.equal(core.communityEligibility({ ...record, personalBaseline: null, confirmedEmotion: '', emotionFeedback: 'unsure' }).reason, '還沒做個人校準');
  assert.equal(core.communityEligibility({ ...record, confirmedEmotion: '', emotionFeedback: 'unsure' }).reason, '還沒標註自己的感受');
});

test('進度：零筆與部分資料的文字、五類筆數及比例', () => {
  const zero = core.communityProgress(status(0, 0));
  assert.equal(zero.summary, '共同數據庫 → 判斷準則｜語音 0／10 位・0／50 筆');
  assert.equal(zero.usersRatio, 0); assert.equal(zero.samplesRatio, 0); assert.match(zero.text, /累積中.*保守/);
  const input = status(3, 12); input.counts = Object.fromEntries(CommunityModel.labels.map((e, i) => [e, [4, 3, 2, 2, 1][i]]));
  const partial = core.communityProgress(input);
  assert.equal(partial.summary, '共同數據庫 → 判斷準則｜語音 3／10 位・12／50 筆');
  assert.equal(partial.usersRatio, 0.3); assert.equal(partial.samplesRatio, 0.24);
  assert.deepEqual(plain(partial.counts), input.counts);
});

test('進度：達門檻仍須驗證；未通過時保留可用舊版', () => {
  const failed = core.communityProgress(status(10, 50, { macroF1: 0.4 }), fakeModel);
  assert.equal(failed.usersRatio, 1); assert.equal(failed.samplesRatio, 1);
  assert.match(failed.text, /驗證未過（保留舊版）/);
  assert.match(failed.text, /12 位同學、60 筆/); assert.match(failed.text, /0\.68/);
  const missingCoverage = core.communityProgress(status(10, 50));
  assert.match(missingCoverage.text, /累積中/);
  const firstFailure = core.communityProgress(status(10, 50, { reason: '跨使用者驗證未達發布門檻' }));
  assert.match(firstFailure.text, /驗證未過（尚無可啟用版本）/);
});

test('進度：已啟用使用模型的驗證統計，進度條最多填滿', () => {
  const result = core.communityProgress(status(12, 60, { passed: true }), fakeModel);
  assert.equal(result.usersRatio, 1); assert.equal(result.samplesRatio, 1);
  assert.match(result.text, /已啟用/); assert.match(result.text, /12 位同學、60 筆/);
  assert.match(result.text, /留一位同學當考生，考出 0\.68 分（及格 0\.55）/); assert.doesNotMatch(result.text, /macro-F1/); assert.match(result.text, /工程門檻不是準確率保證/);
});

test('進度：離線或缺少公開統計時不回傳數字與過期共同數據庫進度', () => {
  for (const result of [core.communityProgress(status(12, 60), fakeModel, false), core.communityProgress(null), core.communityProgress({})]) {
    assert.equal(result.online, false);
    assert.equal(result.text, '目前沒有連線，看不到共同數據庫進度');
    assert.doesNotMatch(result.summary + result.text, /\d/);
    assert.equal(result.usersRatio, null); assert.equal(result.samplesRatio, null); assert.equal(result.counts, null);
  }
});

test('並排對照：可接受的假模型產生五類比例，左欄沿用手寫聲音規則', () => {
  assert(CommunityModel.accepts(fakeModel));
  const before = JSON.stringify({ ac, base, fakeModel });
  const result = core.communityComparison(ac, base, fakeModel);
  assert.deepEqual(plain(result.left), plain(core.scoreContinuousProsody(ac, { baseline: base }).emo5));
  assert.deepEqual(plain(result.right), CommunityModel.predict(fakeModel, ac, base).probs);
  assert.equal(Object.keys(result.right).length, 5);
  assert.equal(Object.values(result.right).reduce((a, b) => a + b), 100);
  assert.equal(JSON.stringify({ ac, base, fakeModel }), before);
});

test('並排對照：無模型、無個人基準或品質不足顯示原因且不補比例', () => {
  for (const [sound, baseline, model, reason] of [
    [ac, base, null, '共同數據庫的資料還不夠'], [ac, null, fakeModel, '需要先做個人校準'],
    [ac, { ...base, featureVersion: 'old' }, fakeModel, '需要先做個人校準'],
    [{ ...ac, speechSpanSec: 0.2 }, base, fakeModel, '錄音品質不足，無法比較']
  ]) {
    const result = core.communityComparison(sound, baseline, model);
    assert.equal(result.right, null); assert.equal(result.reason, reason);
  }
});

// Execute the actual rendering/save/feedback handlers with lightweight DOM boundaries.
// This verifies wiring and text; pixel layout still requires the separate browser test.
function pageHarness() {
  const html = fs.readFileSync(path.join(__dirname, '../情緒對話機器人.html'), 'utf8');
  const storage = new Map(), elements = new Map(), uploads = [];
  const element = () => ({ textContent: '', innerHTML: '', hidden: false, className: '', getBoundingClientRect: () => ({ width: 320 }) });
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const localStorage = { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) };
  const scope = { performance:{now:()=>1000}, document: { addEventListener() {}, getElementById: $ }, navigator: {}, localStorage, sessionStorage: localStorage,
    CommunityModel, TypingCommunityModel: require('../打字共同模型.js'), console, $, botTurns: [], botDefaultWeight: 65, whoNow: () => '同學',
    EMOS: CommunityModel.labels, EMO_META: Object.fromEntries(CommunityModel.labels.map(e => [e, { color: '#333' }])),
    generateLocalChatbotReply: () => ({ reply: '離線測試回覆', aware: false }),
    ClassroomCloud: { uploadRecord: (kind, rec) => uploads.push({ kind, rec }) } };
  scope.window = scope; vm.createContext(scope);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0], scope);
  vm.runInContext(html.slice(html.indexOf('function compactComposition('), html.indexOf('async function handleBotAudio(')), scope);
  vm.runInContext(html.slice(html.indexOf('const PAUSE_MS ='), html.indexOf('function extractLiveTypingMetrics(')), scope);
  vm.runInContext(html.slice(html.indexOf('window.activeCommunityModel = null;'), html.indexOf('$("refreshCommunityBtn").onclick')), scope);
  const eligibility = element(), selfReport = { value: '' }, feedbackStatus = element(), comparison = element();
  const buttons = ['fits', 'differs', 'unsure'].map(value => ({ dataset: { emotionFeedback: value }, pressed: false,
    setAttribute(name, val) { if (name === 'aria-pressed') this.pressed = val === 'true'; } }));
  const cardEl = { ...element(), querySelector(selector) {
    if (selector === '[data-community-eligibility]') return eligibility;
    if (selector === '[data-community-comparison]') return comparison;
    if (selector === '[data-confirmed-emotion]') return selfReport;
    if (selector === '[data-feedback-status]') return feedbackStatus;
    if (selector.includes('aria-pressed')) return buttons.find(b => b.pressed);
  }, querySelectorAll: () => buttons };
  return { scope, $, storage, uploads, cardEl, eligibility, selfReport, buttons, comparison };
}

test('畫面流程：補標註／說不準即時更新採用狀態，沿用同一 UID 保存與補送', () => {
  const h = pageHarness(), { scope } = h;
  const dsp = scope.VoiceCore.scoreContinuousProsody(ac, { baseline: base });
  const turn = { modality: 'voice', cardEl: h.cardEl, replyEl: { ...h.cardEl, querySelector: () => ({}) },
    rec: { ac, baseline: base, inputMode: 'microphone', transcript: '今天來上課' }, analysis: { dsp, vocalProbs: dsp.emo5 } };
  scope.renderTurnEmoAndReply(turn); scope.saveBotSample(turn, 'synthetic-audio');
  assert.match(h.cardEl.innerHTML, /手寫規則 vs\. 共同數據庫/);
  assert.match(h.eligibility.textContent, /不會拿去教小聆/);
  h.selfReport.value = '平靜自然'; h.selfReport.onchange();
  assert.match(h.eligibility.textContent, /不會拿去教小聆/);
  h.buttons[2].onclick(); assert.match(h.eligibility.textContent, /不會拿去教小聆/);
  h.buttons[0].onclick(); assert.match(h.eligibility.textContent, /不會拿去教小聆/);
  const saved = JSON.parse(h.storage.get('bot-measurements-v1'));
  assert.equal(saved.length, 1); assert.equal(saved[0].confirmedEmotion, '平靜自然');
  assert.equal(saved[0].emotionFeedback, 'fits');
  assert(h.uploads.every(u => u.rec.uid === saved[0].uid));
  // Re-rendering after a model refresh must not leave the status blank.
  scope.renderTurnEmoAndReply(turn); assert.match(h.eligibility.textContent, /不會拿去教小聆/);
});

test('畫面流程：進度刷新、保留舊模型、斷線清除全班數字與本機打字計數', async () => {
  const h = pageHarness(), { scope, $ } = h;
  h.storage.set('bot-measurements-v1', JSON.stringify([{ inputMode: 'typing' }, { inputMode: 'typing' }, record]));
  scope.ClassroomCloud.fetchCommunityModel = async () => ({ ok: true, status: status(3, 12), model: null });
  await scope.refreshCommunityModel();
  assert.match($('communityProgressSummary').textContent, /小聆現在的位置｜語音 3／10 位・打字 —/);
  assert.match($('communityProgressMetrics').innerHTML.replace(/<[^>]+>/g,''), /3／10 位[\s\S]*12／50 筆[\s\S]*還沒考/);
  assert.match($('communityMapChart').innerHTML, /data-state="unknown"/);
  assert.doesNotMatch($('communityProgressMetrics').innerHTML, /<progress/);
  assert.match($('communityTypingCount').textContent, /已存 2 輪/);
  scope.ClassroomCloud.fetchCommunityModel = async () => ({ ok: true, status: status(12, 60, { passed: true }), model: fakeModel });
  await scope.refreshCommunityModel();
  assert.match($('communityProgressState').textContent, /已啟用.*0\.68/);
  assert.equal(scope.activeCommunityModel, fakeModel);
  scope.ClassroomCloud.fetchCommunityModel = async () => ({ ok: true, status: status(12, 60, { macroF1: 0.4 }), model: fakeModel });
  await scope.refreshCommunityModel();
  assert.match($('communityProgressState').textContent, /驗證未過（保留舊版）/);
  scope.ClassroomCloud.fetchCommunityModel = async () => { throw Error('offline'); };
  await scope.refreshCommunityModel();
  assert.equal($('communityProgressMetrics').hidden, true);
  assert.equal($('communityProgressMetrics').innerHTML, '');
  assert.doesNotMatch($('communityProgressSummary').textContent + $('communityProgressState').textContent, /\d/);
  assert.equal(scope.activeCommunityModel, fakeModel);
  h.storage.set('bot-measurements-v1', 'invalid-json'); scope.updateCommunityTypingCount();
  assert.match($('communityTypingCount').textContent, /暫時無法讀取/);
});

test('畫面流程：並排欄輸出五類比例；缺模型或缺基準時右欄沒有數字', () => {
  const { scope } = pageHarness(), turn = { rec: { ac, baseline: base } };
  const right = html => html.split('<b>共同數據庫</b>')[1].split('</section>')[0];
  assert.match(right(scope.renderCommunityComparison(turn)), /共同數據庫的資料還不夠/);
  assert.doesNotMatch(right(scope.renderCommunityComparison(turn)), /\d|<progress/);
  scope.activeCommunityModel = fakeModel;
  const result = right(scope.renderCommunityComparison(turn));
  assert.equal((result.match(/<progress /g) || []).length, 5);
  for (const emotion of CommunityModel.labels) assert(result.includes(emotion));
  turn.rec.baseline = null;
  assert.match(right(scope.renderCommunityComparison(turn)), /需要先做個人校準/);
  assert.doesNotMatch(right(scope.renderCommunityComparison(turn)), /\d|<progress/);
});
