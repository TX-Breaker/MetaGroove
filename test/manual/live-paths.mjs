// What a person does, checked in real Chrome on the real sites: open and
// close the popup, reload, click from page to page, use YouTube in other
// languages. Prints one PASS/FAIL line per check and exits 1 on a failure.
// A temporary profile is used and removed; your own Chrome is untouched.
//
//   node test/manual/live-paths.mjs <extDir> <group> [shotsDir]
//   groups: popup reload navigate languages soundcloud quiet truth playback
//
//   node test/manual/live-paths.mjs <extDir> script <steps.json> [shotsDir]
//   steps, in order: {"go":url} {"filters":{…}} {"prefs":{…}} {"enabled":bool}
//   {"ask":{action…}} {"context":true} {"click":selector} {"eval":"js"}
//   {"popup":["js in the popup",…]} {"wait":ms} {"back":true} {"reload":true} {"shot":name}
//   ("options" as url opens the options page). Each step prints one line.
//
// CHROME_PATH overrides the browser. Runs are independent: start several
// groups at once in separate processes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [extDir, group, ...rest] = process.argv.slice(2);
const shots = group === 'script' ? rest[1] : rest[0];
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-paths-'));
const chrome = spawn(CHROME, ['--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--headless=new',
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1366,1000',
  '--lang=en-US', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

// === Chrome DevTools protocol over the pipe ===

let id = 0; let buffer = ''; const waiting = new Map(); const listeners = [];
chrome.stdio[4].on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  for (let i; (i = buffer.indexOf('\0')) >= 0;) {
    const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else listeners.forEach(fn => fn(m));
  }
});
const cdp = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function run(session, expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, session);
  if (!r.result || r.result.exceptionDetails) throw new Error(`eval: ${JSON.stringify(r.result?.exceptionDetails?.exception?.description || r.error || r).slice(0, 200)}`);
  return r.result.result.value;
}
const call = (session, fn, ...args) => run(session, `(${fn})(...${JSON.stringify(args)})`);
async function until(check, ms = 20000, step = 500) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(step)) { const v = await check(); if (v) return v; }
  return null;
}

let failed = 0;
function verdict(name, ok, detail) { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`); }

// === Browser helpers ===

let worker; let extension; let page; let targetId;
async function install() {
  const r = await cdp('Extensions.loadUnpacked', { path: path.resolve(extDir) });
  if (!r.result) throw new Error(`loadUnpacked: ${JSON.stringify(r.error)}`);
  extension = r.result.id;
  const target = await until(async () => (await cdp('Target.getTargets')).result.targetInfos.find(t => t.type === 'service_worker' && t.url.includes(extension)));
  worker = (await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true })).result.sessionId;
  await until(() => run(worker, 'typeof MG !== "undefined" && !!MG.store && !!MG.store.state'));
  await setPrefs({ onboardingDone: true });
}
const setPrefs = (patch) => call(worker, (p) => MG.store.setPrefs(p), patch);
const setFilters = (filters) => call(worker, (f) => MG.store.setFilters({ scope: 'global', filters: f }), filters);
const ask = (message) => call(worker, async (m) => {
  const tabs = await chrome.tabs.query({ active: true });
  for (const t of tabs) { try { return await chrome.tabs.sendMessage(t.id, m); } catch (e) { /* not this one */ } }
  return null;
}, message);
const context = () => ask({ action: 'page/context' });
const brief = (c) => c && { scanned: c.stats.scanned, hidden: c.stats.hidden, scan: c.scan.state, why: c.scan.stopReason || undefined };
async function openPage() {
  targetId = (await cdp('Target.createTarget', { url: 'about:blank' })).result.targetId;
  page = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  await cdp('Page.enable', {}, page); await cdp('Network.enable', {}, page);
  const ua = (await cdp('Browser.getVersion')).result.userAgent.replace('HeadlessChrome', 'Chrome');
  await cdp('Emulation.setUserAgentOverride', { userAgent: ua, acceptLanguage: 'en-US,en' }, page);
}
async function go(url, settle = 5000) {
  await cdp('Page.navigate', { url }, page); await wait(3000);
  const rejected = await run(page, `(() => { const b = [...document.querySelectorAll('#onetrust-reject-all-handler, button, input[type=submit]')].find(x => x.id === 'onetrust-reject-all-handler' || /^(reject all|rifiuta tutto|alle ablehnen|alles afwijzen|すべて拒否)$/i.test((x.textContent || x.value || '').trim())); if (b) b.click(); return !!b; })()`).catch(() => false);
  if (rejected) { await wait(3500); if (!(await run(page, 'location.href')).startsWith(url.slice(0, 26))) { await cdp('Page.navigate', { url }, page); await wait(2500); } }
  await wait(settle);
}
async function shot(name) { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); const r = await cdp('Page.captureScreenshot', { format: 'png' }, page); fs.writeFileSync(path.join(shots, `${group}-${name}.png`), Buffer.from(r.result.data, 'base64')); }
// Opens the real toolbar popup, runs `during` with its session, closes it.
async function popup(during) {
  await cdp('Target.activateTarget', { targetId });
  await run(worker, 'chrome.action.openPopup().then(() => 1, e => e.message)');
  const t = await until(async () => (await cdp('Target.getTargets')).result.targetInfos.find(x => x.url.includes('popup.html')), 5000, 200);
  if (!t) throw new Error('popup did not open');
  await wait(1500);
  if (during) await during((await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })).result.sessionId);
  await cdp('Target.closeTarget', { targetId: t.targetId });
  await wait(2000);
}
const alive = () => run(page, 'window.__mark || "reloaded"');
const mark = () => run(page, 'window.__mark = "same page"');
const RIOT = 'https://www.youtube.com/@VirtualRiot/videos';
const BIG = 'https://www.youtube.com/@TheThizzler/videos';
const Y = (min, max, includeUnknown = false) => ({ year: { enabled: true, min, max, includeUnknown } });

const GROUPS = {
  async popup() {
    await openPage(); await go(RIOT, 1000); await mark();
    await install(); await wait(1500);
    await popup();
    verdict('popup on a tab opened before the install: no reload', (await alive()) === 'same page', await alive());
    await go('https://music.youtube.com/', 1500); await mark(); await popup();
    verdict('popup on YouTube Music (off by default): no reload', (await alive()) === 'same page', await alive());
    await setFilters(Y(2012, 2014)); await go(BIG, 4000);
    await popup(async (s) => { await run(s, `document.querySelector('[data-fk="scanStart"]').click()`); await wait(2000); });
    let c = await context();
    verdict('search started in the popup goes on after closing it', c.scan.state === 'running', brief(c));
    await ask({ action: 'scan/stop' });
    await popup(async (s) => {
      await run(s, `document.querySelector('#rangePill').click()`); await wait(400);
      await run(s, `(() => { const i = document.querySelector('#yearMax'); i.value = '2016'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    });
    const max = await run(worker, 'MG.store.state.global.filters.year.max');
    verdict('a year typed just before closing is saved', max === 2016, `max ${max}`);
  },
  async reload() {
    await install(); await openPage(); await setFilters(Y(2012, 2014)); await go(BIG, 9000);
    const before = await context(); await cdp('Page.reload', {}, page); await wait(9000);
    const after = await context(); const st = after.stats;
    const undated = st.years.unknown ? st.years.unknown.hidden + st.years.unknown.kept : 0;
    verdict('after F5 every hidden card keeps its reason', !st.byRule.unknown && Object.values(st.byRule).reduce((a, b) => a + b, 0) === st.hidden && st.hidden > 0, { hidden: st.hidden, byRule: st.byRule });
    verdict('after F5 the years are still known', undated <= (before.stats.years.unknown?.hidden || 0) + 2, { undated, years: Object.keys(st.years) });
    // Only the cards hidden before the change: YouTube keeps adding new ones.
    const cut = await run(page, `(window.__cut = [...document.querySelectorAll('ytd-rich-item-renderer')].filter(e => !e.offsetParent)).length`);
    let back = 0; const change = setPrefs({ theme: 'dark' });
    for (let i = 0; i < 10; i++) { back = Math.max(back, await run(page, 'window.__cut.filter(e => e.offsetParent).length')); await wait(150); } await change;
    verdict('changing the theme does not flash hidden videos', cut > 0 && back === 0, `${back} of ${cut} hidden videos came back`);
    await shot('after');
  },
  async navigate() {
    await install(); await openPage(); await setPrefs({ exploration: { panelOpen: true } }); await go(RIOT, 4000);
    const panel = () => run(page, `(() => { const h = document.querySelector('#metagroove-exploration'); return h && h.shadowRoot.querySelectorAll('.mgs-item').length ? { video: new URLSearchParams(location.search).get('v'), first: h.shadowRoot.querySelector('.mgp-name').textContent, items: h.shadowRoot.querySelectorAll('.mgs-item').length } : null; })()`);
    await run(page, `document.querySelector('ytd-rich-item-renderer a[href*="/watch?v="]').click()`);
    const a = await until(panel, 20000);
    verdict('suggestions appear after clicking a video on a channel', !!a, a || 'no panel');
    await run(page, `(() => { const l = [...document.querySelectorAll('#related yt-lockup-view-model a[href*="/watch?v="]')]; l[Math.min(4, l.length - 1)].click(); })()`); await wait(1500);
    const b = await until(async () => { const p = await panel(); return p && a && p.video !== a.video ? p : null; }, 20000);
    verdict('suggestions change with the next video', !!b && b.first !== a?.first, b || 'no panel');
    await setFilters(Y(2010, null, true)); await go(RIOT, 4000); await ask({ action: 'scan/start', mode: 'index' }); await wait(900);
    await run(page, `document.querySelector('ytd-topbar-logo-renderer a, a#logo').click()`); await wait(6000);
    const stray = await run(page, `location.pathname + ' ' + !!document.querySelector('#metagroove-index')`);
    verdict('the full-list panel stays on its channel', stray === '/ false', stray);
    await setFilters({ exclude: { enabled: true, terms: ['a'] }, alwaysShowChannels: { enabled: true, channels: ['virtual riot'] } });
    await go(RIOT, 5000); let c = await context();
    verdict('"always show" holds on the channel\'s own page', c.stats.scanned > 0 && c.stats.hidden === 0, brief(c));
    verdict('the channel total is known', c.page && c.page.totalVideos > 100, `total ${c.page && c.page.totalVideos}`);
  },
  async languages() {
    await install(); await openPage(); await setFilters(Y(2005, null)); await go(RIOT, 1000);
    for (const hl of ['en', 'de', 'nl', 'ja', 'ru', 'tr']) {
      await cdp('Network.setCookie', { name: 'PREF', value: `hl=${hl}&tz=Europe.Rome`, domain: '.youtube.com', path: '/' }, page);
      await go(RIOT, 3500); const c = await context();
      verdict(`${hl}: "2005 to today" hides nothing`, !!c && c.stats.scanned > 0 && c.stats.hidden === 0 && !c.notice, { ...brief(c), notice: c && c.notice });
    }
  },
  async soundcloud() {
    await install(); await openPage(); await setFilters({ exclude: { enabled: true, terms: ['insanity'] } });
    await go('https://soundcloud.com/virtual-riot/insanity', 4000);
    const hero = await run(page, `(() => { const h = document.querySelector('.fullListenHero__foreground, .fullHero__foreground'); return h ? { shown: !!h.offsetParent, title: h.innerText.slice(0, 40).replace(/\\s+/g, ' ') } : 'no header'; })()`);
    verdict('the track you opened stays, even when a filter matches it', hero.shown === true, hero);
    await shot('track');
    await setFilters(Y(2012, 2014)); await go('https://soundcloud.com/virtual-riot/tracks', 4000);
    const c = await context();
    verdict('a profile is filtered by year', c.stats.hidden > 0, brief(c));
    await run(page, 'window.scrollTo(0, 1200)'); await wait(500); const y = await run(page, 'Math.round(scrollY)');
    await call(worker, () => MG.store.setFilters({ scope: 'global', enabled: false })); await wait(1000);
    const y2 = await run(page, 'Math.round(scrollY)');
    verdict('pausing does not jump to the top', y > 0 && y2 >= y - 50, `${y} -> ${y2}`);
  },
  async quiet() {
    await install(); await openPage(); let lookups = 0;
    listeners.push(m => { if (m.method === 'Network.requestWillBeSent' && /youtubei\/v1\/player\?prettyPrint/.test(m.params.request.url) && !/playbackContext/.test(m.params.request.postData || '')) lookups++; });
    await go(RIOT, 6000);
    verdict('no filter, no date requests to YouTube', lookups === 0, `${lookups} requests`);
    await setFilters({ duration: { enabled: true, minSec: 60, maxSec: null } }); await go('https://www.youtube.com/results?search_query=virtual+riot', 4000);
    const shorts = await run(page, `[...document.querySelectorAll('a[href^="/shorts/"]')].filter(a => a.offsetParent).length`);
    verdict('"No Shorts" leaves no Short on a search page', shorts === 0, `${shorts} visible`);
  },
  // Every video of a channel, its real date from YouTube, against the search.
  async truth() {
    await install(); await openPage(); await go(RIOT, 3000);
    const real = await run(page, `(async () => { const client = { ...ytcfg.get('INNERTUBE_CONTEXT').client, hl: 'en' };
      const post = (p, x) => fetch('/youtubei/v1/' + p + '?prettyPrint=false', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: { client }, ...x }) }).then(r => r.json());
      const ids = new Set(); const eat = (items) => { let t = null; for (const e of items || []) { const l = e.richItemRenderer?.content?.lockupViewModel; if (l) ids.add(l.contentId); if (e.continuationItemRenderer) t = e.continuationItemRenderer.continuationEndpoint.continuationCommand.token; } return t; };
      let t = eat(document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer').data.contents); for (let n = 0; t && n < 15; n++) t = eat((await post('browse', { continuation: t })).onResponseReceivedActions?.[0].appendContinuationItemsAction.continuationItems);
      const list = [...ids]; const hits = []; let i = 0, blind = 0; await Promise.all(Array.from({ length: 8 }, async () => { while (i < list.length) { const v = list[i++]; const d = (await post('player', { videoId: v })).microformat?.playerMicroformatRenderer?.publishDate; if (!d) blind++; else if (/^201[56]/.test(d)) hits.push(v); } }));
      return { total: list.length, blind, hits }; })()`);
    await setFilters(Y(2015, 2016)); await go(RIOT, 5000); await ask({ action: 'scan/start', mode: 'full' });
    await until(async () => (await context()).scan.state !== 'running', 40000, 1000); await wait(3000);
    const shown = await run(page, `[...new Set([...document.querySelectorAll('ytd-rich-item-renderer')].filter(e => e.offsetParent).map(e => e.dataset.mgVid))]`);
    const missing = real.hits.filter(v => !shown.includes(v)); const extra = shown.filter(v => !real.hits.includes(v));
    verdict('the search shows exactly the videos of those years', real.hits.length > 0 && !missing.length && !extra.length, { channel: real.total, undated: real.blind, right: real.hits.length, shown: shown.length, missing, extra });
  },
  async script() {
    const steps = JSON.parse(fs.readFileSync(rest[0], 'utf8'));
    await install(); await openPage();
    for (const step of steps) {
      const [[kind, value]] = Object.entries(step); let out = 'ok';
      try {
        if (kind === 'go') await go(/^(options|onboarding|guide|popup)$/.test(value) ? `chrome-extension://${extension}/${value}/${value}.html` : value, 3500);
        else if (kind === 'filters') out = await setFilters(value);
        else if (kind === 'prefs') out = await setPrefs(value);
        else if (kind === 'enabled') out = await call(worker, (on) => MG.store.setFilters({ scope: 'global', enabled: on }), value);
        else if (kind === 'ask') out = await ask(value);
        else if (kind === 'context') { const c = await context(); out = c && { ...brief(c), byRule: c.stats.byRule, years: Object.fromEntries(Object.entries(c.stats.years).map(([y, v]) => [y, `${v.kept}/${v.hidden}`])), notice: c.notice }; }
        else if (kind === 'click') { out = await call(page, (s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, value); await wait(1500); }
        else if (kind === 'eval') out = await run(page, value);
        else if (kind === 'popup') { out = []; await popup(async (s) => { for (const js of value) { out.push(await run(s, js)); await wait(700); } }); }
        else if (kind === 'wait') await wait(value);
        else if (kind === 'back') { await run(page, 'history.back()'); await wait(4000); }
        else if (kind === 'reload') { await cdp('Page.reload', {}, page); await wait(6000); }
        else if (kind === 'shot') await shot(value);
        else out = 'unknown step';
      } catch (e) { out = `ERROR ${e.message}`; }
      console.log(`${kind}: ${JSON.stringify(out ?? null).slice(0, 700)}`);
    }
  },
  // Personal build only (dist/chrome-playback).
  async playback() {
    await install(); await openPage(); await go('https://www.youtube.com/', 1000); const from = [];
    listeners.push(m => { const u = m.params?.request?.url || ''; if (m.method === 'Network.requestWillBeSent' && u.includes('/videoplayback')) from.push(new URL(u).searchParams.get('ei')); });
    for (const client of ['ANDROID_VR', 'VISIONOS']) {
      await setPrefs({ spoofStreams: { enabled: true, client } }); await go('https://www.youtube.com/', 500); from.length = 0;
      await go('https://www.youtube.com/watch?v=EQF-ubRN49A', 2000); await run(page, `(() => { const v = document.querySelector('video'); v.muted = true; v.play().catch(() => {}); })()`); await wait(7000);
      const r = await run(page, `(() => { const v = document.querySelector('video'); const u = ytInitialPlayerResponse.streamingData.adaptiveFormats[0].url; return { ei: u && new URL(u).searchParams.get('ei'), c: u && new URL(u).searchParams.get('c'), time: v.currentTime }; })()`);
      verdict(`${client}: its streams really play`, r.c === client && from.includes(r.ei) && r.time > 0, r);
    }
  }
};

try {
  if (!GROUPS[group]) throw new Error(`unknown group "${group}": ${Object.keys(GROUPS).join(' ')}`);
  await GROUPS[group]();
} catch (e) { failed++; console.log(`FAIL  ${group} stopped  (${e.message})`); }
await Promise.race([cdp('Browser.close'), wait(2000)]);
await wait(800);
try { chrome.kill(); } catch (e) { /* gone */ }
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch (e) { /* in use */ }
process.exit(failed ? 1 : 0);
