// usage: node pool.mjs <from> <to> <workers>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const workers = Number(process.argv[2]);
const queue = process.argv.slice(3).map(n => 'AI模擬' + String(n).padStart(2, '0'));
const status = {};
const runOne = id => new Promise(res => {
  const p = spawn('node', ['run_tester.mjs', id], { stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(`logs/${id}.out`, { flags: 'a' });
  p.stdout.pipe(log); p.stderr.pipe(log);
  p.on('exit', code => { status[id] = code === 0 ? 'ok' : 'FAIL'; console.log(new Date().toLocaleTimeString('zh-TW',{hour12:false}), id, status[id]); res(); });
});
fs.mkdirSync('logs', { recursive: true });
let started = 0;
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  await new Promise(r => setTimeout(r, w * 40000)); // stagger starts
  while (queue.length) { const id = queue.shift(); started++; await runOne(id); }
}));
console.log('DONE', JSON.stringify(status));
