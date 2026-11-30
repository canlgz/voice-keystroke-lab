// usage: WORK=<資料夾> node pool.mjs <同時幾位> <編號...>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.WORK || path.resolve(HERE,'../../../資料/codex模擬30位-work');
const LOGS = process.env.LOGDIR || path.join(WORK, 'logs');
const EXTRA = (process.env.EXTRA || '').split(' ').filter(Boolean); // 例如 --only=typing
const workers = Number(process.argv[2]);
if(!Number.isInteger(workers)||workers<1||workers>8)throw Error('同時幾位必須1–8，建議最多4');
const queue = process.argv.slice(3).map(n => 'AI模擬C' + String(n).padStart(2, '0'));
if(new Set(queue).size!==queue.length||queue.some(id=>!/^AI模擬C(0[1-9]|[12][0-9]|30)$/.test(id)))throw Error('編號必須1–30且不可重複');
const status = {};
const runOne = id => new Promise(res => {
  const p = spawn('node', [path.join(HERE,'run_tester.mjs'), id, ...EXTRA], { stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(path.join(LOGS, `${id}.out`), { flags: 'a' });
  p.stdout.pipe(log); p.stderr.pipe(log);
  p.on('error',e=>{status[id]='FAIL';log.write(String(e));res();});
  p.on('exit', code => { status[id] = code === 0 ? 'ok' : 'FAIL'; console.log(new Date().toLocaleTimeString('zh-TW',{hour12:false}), id, status[id]); res(); });
});
fs.mkdirSync(LOGS, { recursive: true });
let started = 0;
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  await new Promise(r => setTimeout(r, w * 25000)); // 錯開開始時間
  while (queue.length) { const id = queue.shift(); started++; await runOne(id); }
}));
console.log('DONE', JSON.stringify(status));

if(Object.values(status).some(v=>v!=='ok'))process.exitCode=1;
