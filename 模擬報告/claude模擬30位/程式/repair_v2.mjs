// 補校正：② 每個情境的第二句，當時模擬程式誤以為已經校正過而跳過（網站新版校正後會把卡片換成分析卡，
// 舊的判斷條件因此提早成立）。這支程式用同一位的同一個瀏覽器設定檔重開 ②，把那一句「錄完當下就決定好」的
// 校正（manifest 的 selfFeedback／selfLabel，現場紀錄裡的 correction）寫回同一筆紀錄，再用網站自己的上傳函式送出。
// 雲端用紀錄 ID 更新原本那一列，不會多一列、不重錄、不動錄音。
// usage: WORK=<資料夾> node repair_v2.mjs <同時幾位> [代稱...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.WORK || path.join(HERE, 'work');
const ROOM = 'claude模擬30位';
const BASE = 'https://canlgz.github.io/voice-keystroke-lab/';
const workers = Number(process.argv[2] || 4);
let ids = process.argv.slice(3);
if (!ids.length) ids = Array.from({ length: 30 }, (_, i) => 'AI模擬' + String(i + 1).padStart(2, '0'));

async function repairOne(pid) {
  const logFile = path.join(WORK, 'logs', pid + '.json');
  const out = JSON.parse(fs.readFileSync(logFile, 'utf8'));
  const targets = out.v2.filter(r => r.site && r.site.uid && !r.site.feedback && !r.repaired);
  if (!targets.length) return `${pid} 不用補`;
  const B = await launch({ profileTag: pid, headless: true, profileDir: path.join(WORK, 'profiles', pid) });
  try {
    await B.goto(`${BASE}index.html?room=${encodeURIComponent(ROOM)}`);
    await B.waitFor(`document.readyState==='complete' && typeof records!=='undefined' && typeof ClassroomCloud!=='undefined' && !!document.getElementById('who')`, { timeout: 40000 });
    await sleep(1500);
    const who = await B.ev(`document.getElementById('who').value`);
    if (who !== pid) throw Error('代稱不對：' + who);
    const lines = [];
    for (const t of targets) {
      const d = t.correction;
      const res = await B.ev(`(async()=>{
        const r = records.find(x=>x.uid===${JSON.stringify(t.site.uid)});
        if (!r) return {err:'找不到紀錄'};
        if (r.intendedEmo !== ${JSON.stringify(t.emo)}) return {err:'要演的語氣不符：'+r.intendedEmo};
        if (r.emotionFeedback) return {skip:'已有校正：'+r.emotionFeedback};
        r.labelBlind = true;
        r.emotionFeedback = ${JSON.stringify(d.value)};
        r.confirmedEmotion = ${JSON.stringify(d.value)} === 'fits' ? r.intendedEmo : ${JSON.stringify(d.confirmed || '')};
        r.correctionRepairedBySim = true;
        saveRecords();
        const up = await ClassroomCloud.uploadRecord('voice', r);
        return {ok: up.ok, queued: up.queued, feedback: r.emotionFeedback, confirmed: r.confirmedEmotion, classCode: r.classCode || ''};
      })()`, { timeout: 90000 });
      if (res.err) throw Error(t.site.uid + ' ' + res.err);
      if (res.ok) { t.repaired = true; t.site.feedback = res.feedback; t.site.confirmed = res.confirmed; t.repairedAt = new Date().toISOString(); }
      lines.push(`${t.scene} ${t.emo} → ${res.skip || (res.feedback + (res.confirmed ? '/' + res.confirmed : '') + (res.ok ? ' 已送到' : ' ⚠ 還在佇列'))}`);
    }
    fs.writeFileSync(logFile, JSON.stringify(out, null, 1));
    return `${pid} ${lines.join('｜')}`;
  } finally { await B.close(); }
}

const queue = ids.slice();
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  await sleep(w * 3000);
  while (queue.length) {
    const pid = queue.shift();
    try { console.log(await repairOne(pid)); } catch (e) { console.log(`${pid} ✗ ${e.message}`); }
  }
}));
console.log('DONE');
