// Minimal CDP driver over --remote-debugging-pipe.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function launch({ profileTag = 'sim', headless = true, extraArgs = [], profileDir = null } = {}) {
  const keep = Boolean(profileDir);
  if (keep) fs.mkdirSync(profileDir, { recursive: true });
  const profile = keep ? profileDir : fs.mkdtempSync(path.join(os.tmpdir(), `sim30-${profileTag}-`));
  const args = [
    ...(headless ? [process.env.HEADLESS === 'old' ? '--headless=old' : '--headless=new'] : []), '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--disable-background-networking','--disable-component-update','--disable-sync','--disable-domain-reliability','--metrics-recording-only','--window-size=1440,900', '--lang=zh-TW', '--remote-debugging-pipe', '--user-data-dir=' + profile, ...extraArgs, 'about:blank'
  ];
  const chrome = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let stderr = '', seq = 0, buffer = '';
  const pending = new Map(), listeners = new Set();
  chrome.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
  chrome.stdio[4].on('data', data => {
    buffer += data.toString();
    let i;
    while ((i = buffer.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
      if (process.env.CDPDBG && msg.id) console.log('<-', msg.id, msg.error ? 'ERR' : 'ok', Date.now() % 100000);
      if (msg.id) pending.get(msg.id)?.(msg);
      else for (const l of listeners) l(msg);
    }
  });
  const raw = (method, params = {}, sessionId, timeout = 30000) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout ' + method)); }, timeout);
    pending.set(id, m => { clearTimeout(timer); pending.delete(id); m.error ? reject(Error(method + ' ' + JSON.stringify(m.error))) : resolve(m.result); });
    if (process.env.CDPDBG) console.log('->', id, method, Date.now() % 100000);
    chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  let targetInfos;
  try { ({targetInfos}=await raw('Target.getTargets',{},undefined,15000)); } catch(e) { chrome.kill('SIGKILL');if(!keep)fs.rmSync(profile,{recursive:true,force:true});throw Error(e.message+'\nChrome stderr: '+stderr); }
  const page = targetInfos.find(t => t.type === 'page');
  const { sessionId } = await raw('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  const call = (m, p, t) => raw(m, p, sessionId, t);
  const errors = [];
  listeners.add(msg => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  });
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  await call('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  async function ev(expr, { awaitPromise = true, timeout = 60000 } = {}) {
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true, userGesture: true }, timeout);
    if (r.exceptionDetails) throw Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '\n  in: ' + expr.slice(0, 200));
    return r.result.value;
  }
  async function waitFor(expr, { timeout = 30000, every = 250, label = expr } = {}) {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch (e) { v = false; }
      if (v) return v;
      if (Date.now() - t0 > timeout) throw Error('waitFor timeout: ' + String(label).slice(0, 200));
      await sleep(every);
    }
  }
  async function goto(url) {
    const loaded = new Promise(res => { const l = m => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { listeners.delete(l); res(); } }; listeners.add(l); });
    await call('Page.navigate', { url });
    await Promise.race([loaded, sleep(30000)]);
    await sleep(800);
  }
  // Real mouse click at element center (scrolls into view first).
  async function click(selector) {
    const box = await ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}); if(!el) return null; el.scrollIntoView({block:'center',inline:'center'}); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height};})()`);
    if (!box || !box.w) throw Error('click: not found/visible ' + selector);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(60 + Math.random() * 90);
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  }
  async function close() { try { await raw('Browser.close'); } catch (e) {} setTimeout(() => { try { chrome.kill('SIGKILL'); } catch (e) {} if (!keep) fs.rmSync(profile, { recursive: true, force: true }); }, 1500); }
  return { call, ev, waitFor, goto, click, close, errors, listeners, sessionId, stderr: () => stderr };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
