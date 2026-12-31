// Live check of dist/chrome in branded Google Chrome. Chrome ignores
// --load-extension, so the build is loaded with CDP Extensions.loadUnpacked
// over --remote-debugging-pipe (which needs --enable-unsafe-extension-debugging).
// A temporary profile is used and removed; the user's own Chrome is untouched.
//
//   node test/manual/live-chrome.mjs <extDir> <outDir> [probe]
//
// probe "sort" traces a YouTube channel grid across the automatic switch to
// "Oldest"; the default probe visits YouTube, SoundCloud and YouTube Music.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [extDir, out, probe = 'sites'] = process.argv.slice(2);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-chrome-'));
const chrome = spawn(CHROME, [
  '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--headless=new',
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--window-size=1366,1000', '--lang=en-US', '--mute-audio', 'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const toChrome = chrome.stdio[3];
const fromChrome = chrome.stdio[4];

let id = 0; let buf = ''; let current = '';
const pending = new Map(); const errors = {};
fromChrome.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); continue; }
    if (m.method === 'Runtime.exceptionThrown') (errors[current] ||= []).push(m.params.exceptionDetails.exception?.description?.slice(0, 200) || m.params.exceptionDetails.text);
  }
});
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pending.set(i, r); toChrome.write(JSON.stringify({ id: i, method, params, sessionId }) + '\0'); });
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function evalIn(sid, expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid);
  if (r.result?.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}

const ver = (await send('Browser.getVersion')).result;
// Headless Chrome announces itself in the user agent and YouTube Music refuses it.
const UA = ver.userAgent.replace('HeadlessChrome', 'Chrome');
async function open(url, width = 1366, height = 1000, settle = 4000) {
  const { result } = await send('Target.createTarget', { url: 'about:blank' });
  const sid = (await send('Target.attachToTarget', { targetId: result.targetId, flatten: true })).result.sessionId;
  await send('Page.enable', {}, sid); await send('Runtime.enable', {}, sid);
  await send('Emulation.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-US,en' }, sid);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sid);
  await send('Page.navigate', { url }, sid);
  await wait(settle);
  return sid;
}
const shot = async (sid, name) => { const r = await send('Page.captureScreenshot', { format: 'png' }, sid); fs.writeFileSync(`${out}/chrome-${name}.png`, Buffer.from(r.result.data, 'base64')); };
const REJECT = `(() => { const b = [...document.querySelectorAll('button, input[type=submit]')].find(x => /reject all|rifiuta tutto/i.test((x.textContent || x.value || '').trim())); if (b) { b.click(); return 'rejected'; } return 'none'; })()`;
async function consent(sid, url) {
  const c = await evalIn(sid, REJECT);
  if (c === 'rejected') { await wait(5000); if (!(await evalIn(sid, 'location.href')).startsWith(url.slice(0, 25))) { await send('Page.navigate', { url }, sid); await wait(4000); } }
  await evalIn(ext, 'turnOn()');
  await wait(1500);
  return c;
}

const loaded = await send('Extensions.loadUnpacked', { path: path.resolve(extDir) });
if (!loaded.result) { console.log('loadUnpacked failed:', JSON.stringify(loaded)); process.exit(1); }
const base = `chrome-extension://${loaded.result.id}`;
console.log('browser:', ver.product, '| extension:', loaded.result.id);
await wait(2500);

const ext = await open(`${base}/options/options.html`, 800, 600, 1500);
await evalIn(ext, `(async () => {
  const s = await chrome.runtime.sendMessage({ action: 'state/get' });
  const f = JSON.parse(JSON.stringify(s.lastFilters));
  f.year = { ...f.year, enabled: true, min: 2010, max: 2014, includeUnknown: false };
  // Filters belong to a tab: turnOn() switches on every tab of the sites.
  globalThis.turnOn = async () => {
    const tabs = await chrome.tabs.query({ url: ['*://*.youtube.com/*', '*://*.soundcloud.com/*', '*://soundcloud.com/*'] });
    for (const t of tabs) await chrome.runtime.sendMessage({ action: 'filters/set', tabId: t.id, filters: f, enabled: true });
    return tabs.length;
  };
  await chrome.runtime.sendMessage({ action: 'prefs/set', patch: { platforms: { youtubeMusic: true } } });
  return 1;
})()`);
const results = { browser: ver.product };

// What the popup would read: page/context of the tab showing `host`, asked
// from an extension page exactly as the popup asks it.
async function pageContext(host) {
  return JSON.parse(await evalIn(ext, `(async () => {
    const [tab] = await chrome.tabs.query({ url: '*://${host}/*' });
    if (!tab) return JSON.stringify({ error: 'no tab' });
    const r = await chrome.tabs.sendMessage(tab.id, { action: 'page/context' });
    return JSON.stringify(r);
  })()`));
}

if (probe === 'eval') {
  // Ad-hoc look at one page: MG_URL to open, MG_EXPR evaluated after it settles.
  current = 'eval';
  const s = await open(process.env.MG_URL);
  await consent(s, process.env.MG_URL);
  await evalIn(s, 'window.scrollBy(0, 2400), 1');
  await wait(7000);
  console.log(await evalIn(s, process.env.MG_EXPR));
} else if (probe === 'stats') {
  for (const [name, url, host] of [
    ['youtube', 'https://www.youtube.com/@VirtualRiot/videos', 'www.youtube.com'],
    ['soundcloud', 'https://soundcloud.com/virtual-riot/tracks', 'soundcloud.com'],
    ['youtube-music', 'https://music.youtube.com/search?q=virtual+riot', 'music.youtube.com']
  ]) {
    current = name;
    const s = await open(url);
    await consent(s, url);
    await evalIn(s, 'window.scrollBy(0, 2400), 1');
    await wait(7000);
    const r = await pageContext(host);
    const st = r.stats || {};
    const sum = Object.values(st.byRule || {}).reduce((a, b) => a + b, 0);
    const years = Object.entries(st.years || {}).map(([y, v]) => `${y}:${v.kept}/${v.hidden}${v.approx ? '≈' + v.approx : ''}`).join(' ');
    const dom = JSON.parse(await evalIn(s, `JSON.stringify({ marked: document.querySelectorAll('[data-mg-year]').length, kept: document.querySelectorAll('[data-mg-year]:not([data-mg-hidden])').length, keptNoYearAttr: document.querySelectorAll('[data-mg-rev]:not([data-mg-hidden]):not([data-mg-year])').length })`));
    results[name] = { dom, scanned: st.scanned, hidden: st.hidden, byRule: st.byRule, byRuleSum: sum, sumMatches: sum === st.hidden, approxYears: st.approxYears, years, totalVideos: r.page ? r.page.totalVideos : null };
    console.log(name + ':', JSON.stringify(results[name]));
    await send('Target.closeTarget', { targetId: (await send('Target.getTargets')).result.targetInfos.find(t => t.url.includes(host))?.targetId }).catch(() => {});
  }
} else if (probe === 'sort') {
  // Every card: the id YouTube shows now vs the id MetaGroove last evaluated.
  const TL = `JSON.stringify((() => {
    const cards = [...document.querySelectorAll('ytd-rich-item-renderer')];
    const shownId = (c) => { const h = c.querySelector('[class*="content-id-"]'); const cls = h && [...h.classList].find(x => x.startsWith('content-id-')); if (cls) return cls.slice(11); const a = c.querySelector('a[href*="watch?v="]'); return a ? new URL(a.href).searchParams.get('v') : null; };
    const hrefId = (c) => { const a = c.querySelector('a[href*="watch?v="]'); return a ? new URL(a.href).searchParams.get('v') : null; };
    const chip = [...document.querySelectorAll('chip-view-model, yt-chip-cloud-chip-renderer')].find(c => c.querySelector('[aria-selected=true]') || c.getAttribute('aria-selected') === 'true');
    return {
      chip: chip ? chip.textContent.trim() : '',
      items: cards.length,
      hidden: cards.filter(c => c.hasAttribute('data-mg-hidden')).length,
      staleEval: cards.filter(c => c.dataset.mgVid && c.dataset.mgVid !== shownId(c)).length,
      classVsHref: cards.filter(c => shownId(c) && hrefId(c) && shownId(c) !== hrefId(c)).length,
      first: cards[0] ? (cards[0].innerText.replace(/\\s+/g, ' ').slice(0, 50) + ' | hidden=' + cards[0].hasAttribute('data-mg-hidden') + ' ' + (cards[0].getAttribute('data-mg-detail') || '')) : null,
      tags: [...new Set([...document.querySelectorAll('.metagroove-year')].map(t => t.textContent.trim()))].join(',')
    };
  })())`;
  current = 'sort';
  const url = 'https://www.youtube.com/@VirtualRiot/videos';
  const s = await open(url, 1366, 1000, 3000);
  await consent(s, url);
  for (let i = 0; i < 14; i++) { await wait(1500); console.log(i, await evalIn(s, TL)); if (i === 8) await evalIn(s, 'window.scrollBy(0, 3000), 1'); }
  await shot(s, 'sort');
} else {
  const PROBE = `JSON.stringify({
    url: location.href,
    hidden: document.querySelectorAll('[data-mg-hidden]').length,
    reasons: [...new Set([...document.querySelectorAll('[data-mg-detail]')].map(e => e.getAttribute('data-mg-detail')))].slice(0, 4),
    yearsSeen: [...new Set([...document.querySelectorAll('.metagroove-year')].map(t => t.textContent.trim()))].slice(0, 12),
    badge: (() => { const h = document.querySelector('.metagroove-badge'); const p = h && h.shadowRoot && h.shadowRoot.querySelector('.mgb-pill'); return p ? p.textContent.replace(/\\s+/g, ' ').trim() : null; })()
  })`;
  for (const [name, url, scrolls] of [
    ['youtube', 'https://www.youtube.com/@VirtualRiot/videos', 4],
    ['soundcloud', 'https://soundcloud.com/virtual-riot/tracks', 4],
    ['youtube-music', 'https://music.youtube.com/search?q=virtual+riot', 2]
  ]) {
    current = name;
    const s = await open(url);
    const c = await consent(s, url);
    for (let i = 0; i < scrolls; i++) { await wait(2500); await evalIn(s, 'window.scrollBy(0, 1200), 1'); }
    await wait(5000);
    await evalIn(s, 'window.scrollTo(0, 0), 1'); await wait(1200);
    results[name] = { ...JSON.parse(await evalIn(s, PROBE)), consent: c };
    await shot(s, name);
    console.log(name + ':', JSON.stringify(results[name]));
  }
}

results.errors = errors;
console.log('page exceptions:', JSON.stringify(errors));
fs.writeFileSync(`${out}/chrome-${probe}.json`, JSON.stringify(results, null, 2));
await send('Browser.close').catch(() => {});
await wait(1500);
try { chrome.kill(); } catch (e) { /* already gone */ }
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
process.exit(0);
