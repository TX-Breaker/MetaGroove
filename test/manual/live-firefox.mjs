// Live check of dist/firefox in real Firefox through WebDriver BiDi: a
// temporary profile, the build installed with webExtension.install, then
// YouTube, SoundCloud and YouTube Music probed from the page.
// The user's own Firefox is untouched.
//
//   node test/manual/live-firefox.mjs <extDir> <outDir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [extDir, out] = process.argv.slice(2);
const FIREFOX = process.env.FIREFOX_PATH || 'C:/Program Files (x86)/Mozilla Firefox/firefox.exe';
const PORT = 9230 + Math.floor(Math.random() * 50);
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-firefox-'));
// Year filter 2010–2014 and YouTube Music on, as the Chrome probe sets them.
fs.writeFileSync(path.join(profile, 'user.js'), [
  'user_pref("intl.locale.requested", "en-US");',
  'user_pref("intl.accept_languages", "en-US, en");',
  'user_pref("media.autoplay.default", 5);',
  'user_pref("browser.shell.checkDefaultBrowser", false);'
].join('\n'));
const ff = spawn(FIREFOX, ['--headless', '--no-remote', '-profile', profile, `--remote-debugging-port=${PORT}`, 'about:blank'],
  { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

let ws = null;
for (let i = 0; i < 40 && !ws; i++) {
  await wait(500);
  try {
    const sock = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
    await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
    ws = sock;
  } catch (e) { /* not up yet */ }
}
if (!ws) { console.log('firefox did not open its BiDi port'); ff.kill(); process.exit(1); }

let id = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (context, expression) => {
  const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true, resultOwnership: 'none' });
  return r.result && r.result.result ? r.result.result.value : JSON.stringify(r.error || r.result);
};

const session = await send('session.new', { capabilities: {} });
console.log('browser:', session.result?.capabilities?.browserName, session.result?.capabilities?.browserVersion);
const installed = await send('webExtension.install', { extensionData: { type: 'path', path: path.resolve(extDir) } });
if (installed.error) { console.log('install failed:', installed.error, installed.message); }
console.log('extension:', installed.result?.extension);
await wait(2500);

// Set the filters through the welcome page the extension opened on install,
// or any extension page: find its context, then use the message contract.
const tree = await send('browsingContext.getTree', {});
const extCtx = (tree.result.contexts || []).find(c => c.url.startsWith('moz-extension://'));
if (extCtx) {
  console.log('setup:', await evaluate(extCtx.context, `(async () => {
    const s = await browser.runtime.sendMessage({ action: 'state/get' });
    const f = JSON.parse(JSON.stringify(s.lastFilters));
    f.year = { ...f.year, enabled: true, min: 2010, max: 2014, includeUnknown: false };
    // Filters belong to a tab: turnOn() switches on every tab of the sites.
    globalThis.turnOn = async () => {
      const tabs = await browser.tabs.query({ url: ['*://*.youtube.com/*', '*://*.soundcloud.com/*'] });
      for (const t of tabs) await browser.runtime.sendMessage({ action: 'filters/set', tabId: t.id, filters: f, enabled: true });
      return tabs.length;
    };
    await browser.runtime.sendMessage({ action: 'prefs/set', patch: { platforms: { youtubeMusic: true } } });
    return 'ready';
  })()`));
} else {
  console.log('no extension page open: filters left at their defaults');
}

const PROBE = `JSON.stringify({
  url: location.href,
  hidden: document.querySelectorAll('[data-mg-hidden]').length,
  marked: document.querySelectorAll('[data-mg-year]').length,
  reasons: [...new Set([...document.querySelectorAll('[data-mg-detail]')].map(e => e.getAttribute('data-mg-detail')))].slice(0, 4),
  yearsSeen: [...new Set([...document.querySelectorAll('.metagroove-year')].map(t => t.textContent.trim()))].slice(0, 8),
  badge: (() => { const h = document.querySelector('.metagroove-badge'); const p = h && h.shadowRoot && h.shadowRoot.querySelector('.mgb-pill'); return p ? p.textContent.replace(/\\s+/g, ' ').trim() : null; })()
})`;
const REJECT = `(() => { const b = [...document.querySelectorAll('button, input[type=submit]')].find(x => /reject all|rifiuta tutto/i.test((x.textContent || x.value || '').trim())); if (b) { b.click(); return 'rejected'; } return 'none'; })()`;
const results = {};
for (const [name, url] of [
  ['youtube', 'https://www.youtube.com/@VirtualRiot/videos'],
  ['soundcloud', 'https://soundcloud.com/virtual-riot/tracks'],
  ['youtube-music', 'https://music.youtube.com/search?q=virtual+riot']
]) {
  const ctx = (await send('browsingContext.create', { type: 'tab' })).result.context;
  await send('browsingContext.setViewport', { context: ctx, viewport: { width: 1366, height: 1000 } });
  await send('browsingContext.navigate', { context: ctx, url, wait: 'complete' });
  await wait(3000);
  const consent = await evaluate(ctx, REJECT);
  if (consent === 'rejected') { await wait(5000); await send('browsingContext.navigate', { context: ctx, url, wait: 'complete' }); await wait(3000); }
  const before = JSON.parse(await evaluate(ctx, PROBE));
  console.log(name + ' before turning on:', before.badge, '| hidden', before.hidden);
  if (extCtx) await evaluate(extCtx.context, 'turnOn()');
  for (let i = 0; i < 3; i++) { await evaluate(ctx, 'window.scrollBy(0, 1200), 1'); await wait(2500); }
  await evaluate(ctx, 'window.scrollTo(0, 0), 1'); await wait(1500);
  results[name] = { ...JSON.parse(await evaluate(ctx, PROBE)), consent };
  const shot = await send('browsingContext.captureScreenshot', { context: ctx });
  if (shot.result) fs.writeFileSync(path.join(out, `firefox-${name}.png`), Buffer.from(shot.result.data, 'base64'));
  console.log(name + ':', JSON.stringify(results[name]));
}
fs.writeFileSync(path.join(out, 'firefox-live.json'), JSON.stringify(results, null, 2));
await send('session.end', {}).catch(() => {});
await wait(800);
try { ff.kill(); } catch (e) { /* gone */ }
await wait(1500);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
process.exit(0);
