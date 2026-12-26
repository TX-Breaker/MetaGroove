// Screenshots of harness pages in headless Chrome, with their console errors.
// Serve the repo first: node test/manual/serve.js 41873
//
//   node test/manual/shoot.mjs <outDir> <shots.json>
//
// shots.json: [{ "name", "path" (e.g. "/src/popup/popup.html?mock=1&scenario=channel-idle"),
//   "width", "height", "dark": bool, "fullPage": bool, "script": "JS run before the shot",
//   "wait": ms }]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [out, list] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(list, 'utf8'));
const BASE = process.env.MG_BASE || 'http://localhost:41873';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-shoot-'));
const chrome = spawn(CHROME, ['--remote-debugging-pipe', '--headless=new', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const toChrome = chrome.stdio[3];
let id = 0; let buf = ''; const pending = new Map(); const logs = [];
chrome.stdio[4].on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); continue; }
    if (m.method === 'Runtime.exceptionThrown') logs.push(['exception', m.params.exceptionDetails.exception?.description?.slice(0, 300) || m.params.exceptionDetails.text]);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(['console', m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)]);
  }
});
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pending.set(i, r); toChrome.write(JSON.stringify({ id: i, method, params, sessionId }) + '\0'); });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

for (const s of shots) {
  const { result } = await send('Target.createTarget', { url: 'about:blank' });
  const sid = (await send('Target.attachToTarget', { targetId: result.targetId, flatten: true })).result.sessionId;
  await send('Page.enable', {}, sid); await send('Runtime.enable', {}, sid);
  await send('Emulation.setDeviceMetricsOverride', { width: s.width || 380, height: s.height || 600, deviceScaleFactor: s.scale || 2, mobile: false }, sid);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: s.dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: s.reduced ? 'reduce' : 'no-preference' }] }, sid);
  const before = logs.length;
  await send('Page.navigate', { url: BASE + s.path }, sid);
  await wait(s.wait || 1200);
  if (s.script) {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${s.script} })()`, awaitPromise: true, returnByValue: true }, sid);
    if (r.result?.exceptionDetails) logs.push(['script', JSON.stringify(r.result.exceptionDetails).slice(0, 300)]);
    else if (r.result?.result?.value !== undefined) console.log(`${s.name}:`, JSON.stringify(r.result.result.value));
    await wait(s.after || 900);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!s.fullPage }, sid);
  fs.writeFileSync(path.join(out, `${s.name}.png`), Buffer.from(shot.result.data, 'base64'));
  const errs = logs.slice(before);
  console.log(`${s.name}: ${errs.length ? JSON.stringify(errs) : 'ok'}`);
  await send('Target.closeTarget', { targetId: result.targetId });
}
await send('Browser.close').catch(() => {});
await wait(800);
try { chrome.kill(); } catch (e) { /* gone */ }
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit(0);
