// 語音考卷評分：同一份考卷，換不同版本的判讀來考，比誰猜得準。
// 用法：node 考卷/評分.cjs                      → 用內附的模擬考卷，考網站現在的判讀（直接載入 共用.js）
//       node 考卷/評分.cjs --考卷 路徑/某考卷.json → 換一份考卷（例如課後的真人考卷），成績單寫在考卷旁邊
//       node 考卷/評分.cjs --音量替代              → 考卷的校準沒有存音量時，用同一個人平靜句的平均音量代替
//       node 考卷/評分.cjs --版本 路徑/別版.cjs     → 考別的版本；要匯出 { 名稱, 判讀(題目, 工具) }，回傳 { 聲音, 字面, 答案 }
// 只讀檔案、不連網路、不改任何資料。
const fs = require('fs'), vm = require('vm'), path = require('path');
const repo = path.join(__dirname, '..');
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];

function 載入現行判讀() {
  const CommunityModel = require(path.join(repo, '共同模型.js'));
  const store = new Map();
  const c = { console, CommunityModel,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    document: { getElementById: () => null, addEventListener() {} }, navigator: { onLine: false } };
  c.window = c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(repo, '共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0], c);
  return c.VoiceCore;
}
const V = 載入現行判讀();
const top = p => EMOS.slice().sort((a, b) => p[b] - p[a])[0];

// 現行版：和 ② 話中有話頁面的本機分析同一條路（聲音給分 → 字面給分 → 語氣 65% 合併）。
const 現行版 = {
  名稱: '現行版',
  判讀(q) {
    const s = V.scoreContinuousProsody(q.聲音, { baseline: q.校準 });
    const lex = V.analyzeChineseLexical(q.文字, 'emo5');
    const b = V.blendDualTrack({ keys: EMOS, lexicalProbs: lex.probs, vocalProbs: s.emo5, vocalWeightPct: Number(process.env.W || 65),
      mode: 'emo5', vocalEvidence: s.evidence, hasLexical: lex.hasLexical, matchedKeyword: lex.matchedKeyword });
    return { 聲音: s.evidence.valid ? top(s.emo5) : '', 字面: lex.hasLexical ? b.lexTopEmo : '', 答案: b.available ? b.topEmo : '' };
  }
};

const 參數 = name => { const i = process.argv.indexOf(name); return i > 0 ? (process.argv[i + 1] || true) : null; };
const 版本 = 參數('--版本') ? require(path.resolve(參數('--版本'))) : 現行版;
const 考卷檔 = 參數('--考卷') ? path.resolve(參數('--考卷')) : path.join(__dirname, '語音考卷.json');
const 考卷 = JSON.parse(fs.readFileSync(考卷檔, 'utf8')).題目;
const 音量替代 = Boolean(參數('--音量替代'));
if (音量替代) {
  const acc = {};
  考卷.filter(q => q.目標語氣 === '平靜自然').forEach(q => (acc[q.人] || (acc[q.人] = [])).push(q.聲音.rawMeanDb));
  考卷.forEach(q => { const v = acc[q.人]; if (v && q.校準 && q.校準.rawMeanDb == null) q.校準 = { ...q.校準, rawMeanDb: v.reduce((a, b) => a + b, 0) / v.length }; });
}
const 有音量 = 考卷.filter(q => q.校準 && Number.isFinite(q.校準.rawMeanDb)).length;
const 結果 = 考卷.map(q => ({ q, r: 版本.判讀(q, { V, EMOS, top }) }));

const pct = (n, d) => d ? `${n}/${d}（${Math.round(n / d * 100)}%）` : '—';
const 對 = (rows, key) => rows.filter(x => x.r[key] === x.q.目標語氣).length;
const out = [];
const 表 = (標題, 分組) => {
  out.push(`\n### ${標題}\n`, '| 組別 | 題數 | 最後答案 | 只聽聲音 | 只看字面 |', '|---|---|---|---|---|');
  const groups = new Map();
  結果.forEach(x => { const k = 分組(x.q); if (k != null) (groups.get(k) || groups.set(k, []).get(k)).push(x); });
  [...groups].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-Hant')).forEach(([k, rows]) =>
    out.push(`| ${k} | ${rows.length} | ${pct(對(rows, '答案'), rows.length)} | ${pct(對(rows, '聲音'), rows.length)} | ${pct(對(rows, '字面'), rows.length)} |`));
};

out.push(`# 語音考卷成績：${版本.名稱}`, '',
  `考卷：${path.basename(考卷檔)}，共 ${考卷.length} 題。標準答案是「這一句原本要演的語氣」。`,
  `校準裡有平常音量的題目：${有音量} 題${音量替代 ? '（用同一個人平靜句的平均音量代替，不是真的校準音量）' : ''}。`, '',
  `**總分：最後答案 ${pct(對(結果, '答案'), 結果.length)}｜只聽聲音 ${pct(對(結果, '聲音'), 結果.length)}｜只看字面 ${pct(對(結果, '字面'), 結果.length)}**`);

const 話中有話 = 結果.filter(x => x.r.字面 !== x.q.目標語氣);
out.push('', `**話中有話題（字面猜不到、要靠聲音才答得對的題目）：${pct(對(話中有話, '答案'), 話中有話.length)}**`);
const 字面就對 = 結果.filter(x => x.r.字面 === x.q.目標語氣);
out.push(`**字面就對的題目（聲音不要把它帶歪）：${pct(對(字面就對, '答案'), 字面就對.length)}**`);

表('依目標語氣', q => q.目標語氣);
表('依批次', q => q.批次);
表('依站別', q => q.站 === '①' ? '① 聲音校準室' : '② 話中有話');
表('② 話中有話：依情境與語氣', q => q.站 === '②' ? `${q.情境} ${q.目標語氣}` : null);

const 混淆 = key => {
  out.push('', '| 要演的 ＼ 機器說 | ' + EMOS.join(' | ') + ' | 沒答 |', '|---|' + EMOS.map(() => '---|').join('') + '---|');
  EMOS.forEach(t => { const rows = 結果.filter(x => x.q.目標語氣 === t);
    out.push(`| ${t} | ` + EMOS.map(e => rows.filter(x => x.r[key] === e).length).join(' | ') + ` | ${rows.filter(x => !x.r[key]).length} |`); });
};
out.push('\n### 最後答案：要演的語氣被機器說成什麼'); 混淆('答案');
out.push('\n### 只聽聲音：要演的語氣被機器說成什麼'); 混淆('聲音');

const 有校正 = 結果.filter(x => x.q.自己校正);
out.push('\n### 參考：改用「自己校正」當標準答案', '',
  `有校正且不是「說不準」的 ${有校正.length} 題：最後答案 ${pct(有校正.filter(x => x.r.答案 === x.q.自己校正).length, 有校正.length)}。`,
  '模擬測試者的校正是照固定比例抽的，只能當參考。');

if (false) {
  const 同 = 結果.filter(x => x.q.站 === '②' && x.q.當時機器答案);
  out.push('\n### 檢查：重算和當時網頁上的答案一不一樣', '',
    `② 的 ${同.length} 題裡，重算和當時網頁記下的答案相同 ${pct(同.filter(x => x.r.答案 === x.q.當時機器答案).length, 同.length)}。`,
    '全部相同，代表這份考卷重算出來的就是當時網頁上的答案。不同時先查考卷，不要先怪判讀。');
}

const text = out.join('\n') + '\n';
const file = path.join(path.dirname(考卷檔), `成績-${path.basename(考卷檔, '.json')}-${版本.名稱}${音量替代 ? '-音量替代' : ''}.md`);
fs.writeFileSync(file, text);
console.log(text);
console.log(`已寫入 ${path.relative(repo, file)}`);
