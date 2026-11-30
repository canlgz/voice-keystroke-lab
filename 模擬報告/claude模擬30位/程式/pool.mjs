// usage: WORK=<資料夾> node pool.mjs <同時幾位> <編號...>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const WORK = process.env.WORK || 'work';
const LOGS = process.env.LOGDIR || path.join(WORK, 'logs');
const EXTRA = (process.env.EXTRA || '').split(' ').filter(Boolean); // 例如 --only=typing
const workers = Number(process.argv[2]);
const queue = process.argv.slice(3).map(n => 'AI模擬' + String(n).padStart(2, '0'));
const status = {};
const runOne = id => new Promise(res => {
  const p = spawn('node', ['run_tester.mjs', id, ...EXTRA], { stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(path.join(LOGS, `${id}.out`), { flags: 'a' });
  p.stdout.pipe(log); p.stderr.pipe(log);
  p.on('exit', code => { status[id] = code === 0 ? 'ok' : 'FAIL'; console.log(new Date().toLocaleTimeString('zh-TW',{hour12:false}), id, status[id]); res(); });
});
fs.mkdirSync(LOGS, { recursive: true });
let started = 0;
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  await new Promise(r => setTimeout(r, w * 25000)); // 錯開開始時間
  while (queue.length) { const id = queue.shift(); started++; await runOne(id); }
}));
console.log('DONE', JSON.stringify(status));
