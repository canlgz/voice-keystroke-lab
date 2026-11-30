// 打字考卷評分：用 ③ 打字節奏站的同一段程式（TypingJourney.analyze），只看節奏、和同一個人的校準回合比。
// 用法：node 考卷/評分打字.cjs                         → 內附的模擬考卷
//       node 考卷/評分打字.cjs --考卷 資料/真人打字考卷.json → 換一份考卷，成績單寫在考卷旁邊
//       node 考卷/評分打字.cjs --名稱 舊版                  → 成績單檔名用的版本名稱（預設「現行版」）
// 沒有全班共同模型時的判讀（手寫規則）。只讀檔案、不連網路。
const fs = require('fs'), vm = require('vm'), path = require('path');
const repo = path.join(__dirname, '..');
const 參數 = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const 考卷檔 = 參數('--考卷') ? path.resolve(參數('--考卷')) : path.join(__dirname, '打字考卷.json');
const 名稱 = 參數('--名稱') || '現行版';

const c = { console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { getElementById: () => null, addEventListener() {} }, navigator: { onLine: false } };
c.window = c; vm.createContext(c);
c.CommunityModel = require(path.join(repo, '共同模型.js'));
vm.runInContext(fs.readFileSync(path.join(repo, '共用.js'), 'utf8').split('// ===== 課堂雲端收集器')[0], c);
for (const f of ['打字共同模型.js', '打字判讀.js', '打字流程.js']) vm.runInContext(fs.readFileSync(path.join(repo, f), 'utf8'), c);
const J = vm.runInContext('TypingJourney', c);
const EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈'];

const 全部 = JSON.parse(fs.readFileSync(考卷檔, 'utf8')).題目;
const 同一人 = {};
全部.forEach(r => (同一人[r.participantId] || (同一人[r.participantId] = [])).push(r));
// 校準回合（B）是基準本身，不當題目。
const 結果 = 全部.filter(r => r.g !== 'B' && r.emo).map(r => {
  const a = J.analyze(r, 同一人[r.participantId], null);
  return { r, 劇本: r.g === 'N' ? '干擾題（一邊心算）' : r.emo === '平靜基準' ? '平靜' : r.emo, 目標: a.target, 機器: a.machine, 有基準: a.comparison !== '無法比較' };
});
const 正題 = 結果.filter(x => x.r.g !== 'N'), 干擾 = 結果.filter(x => x.r.g === 'N');
const pct = (n, d) => d ? `${n}/${d}（${Math.round(n / d * 100)}%）` : '—';
const 對 = rows => rows.filter(x => x.機器 === x.目標).length;
const out = [`# 打字考卷成績：${名稱}`, '',
  `考卷：${path.basename(考卷檔)}，共 ${全部.length} 筆打字紀錄（校準回合不算題目）。只看打字節奏、和同一個人的校準回合比，沒有全班共同模型。`,
  '標準答案是「這一回合劇本要演的心情」。同一句話會用不同心情打，所以只看字是猜不出來的。', '',
  `**總分：${pct(對(正題), 正題.length)}**（五選一亂猜約 20%）`,
  `**干擾題被說成平靜：${pct(對(干擾), 干擾.length)}**（一邊心算一邊打，其實沒有情緒）`,
  `算得出個人基準的題目：${pct(結果.filter(x => x.有基準).length, 結果.length)}`];
const 表 = (標題, 分組, rows) => {
  out.push(`\n### ${標題}\n`, '| 組別 | 題數 | 答對 |', '|---|---|---|');
  const g = new Map(); rows.forEach(x => { const k = 分組(x); (g.get(k) || g.set(k, []).get(k)).push(x); });
  [...g].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-Hant')).forEach(([k, v]) => out.push(`| ${k} | ${v.length} | ${pct(對(v), v.length)} |`));
};
表('依劇本心情', x => `${x.劇本} → ${x.目標}`, 正題);
表('依批次', x => x.r.classCode || '課堂實測', 正題);
out.push('\n### 劇本心情被機器說成什麼\n', '| 劇本 ＼ 機器說 | ' + EMOS.join(' | ') + ' |', '|---|' + EMOS.map(() => '---|').join(''));
[...new Set(結果.map(x => x.劇本))].sort((a, b) => a.localeCompare(b, 'zh-Hant')).forEach(k => {
  const rows = 結果.filter(x => x.劇本 === k);
  out.push(`| ${k} | ` + EMOS.map(e => rows.filter(x => x.機器 === e).length).join(' | ') + ' |');
});
const text = out.join('\n') + '\n';
const file = path.join(path.dirname(考卷檔), `成績-${path.basename(考卷檔, '.json')}-${名稱}.md`);
fs.writeFileSync(file, text);
console.log(text); console.log(`已寫入 ${path.relative(repo, file)}`);
