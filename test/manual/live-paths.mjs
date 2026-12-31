// What a person does, checked in real Chrome on the real sites: open and
// close the popup, reload, click from page to page, use YouTube in other
// languages. Prints one PASS/FAIL line per check and exits 1 on a failure.
// A temporary profile is used and removed; your own Chrome is untouched.
//
//   node test/manual/live-paths.mjs <extDir> <group> [shotsDir]
//   groups: popup reload navigate languages soundcloud music quiet period tabs watched next related search truth playback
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
// Filters belong to a tab: these act on the one under test.
const setTab = (change) => call(worker, async (c) => {
  const tabs = (await chrome.tabs.query({ active: true })).filter(t => !/^chrome-extension:/.test(t.url || ''));
  return MG.store.setFilters({ tabId: tabs[tabs.length - 1].id, ...c });
}, change);
const setFilters = (filters) => setTab({ filters, enabled: true });
const setEnabled = (enabled) => setTab({ enabled });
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
let refused = false;
async function go(url, settle = 5000) {
  await cdp('Page.navigate', { url }, page); await wait(3000);
  const reject = () => run(page, `(() => { const b = [...document.querySelectorAll('#onetrust-reject-all-handler, button, input[type=submit]')].find(x => x.id === 'onetrust-reject-all-handler' || /^(reject all|rifiuta tutto|alle ablehnen|alles afwijzen|すべて拒否)$/i.test((x.textContent || x.value || '').trim())); if (b) b.click(); return !!b; })()`).catch(() => false);
  // The cookie question can take a few seconds to show; it covers the page.
  const rejected = refused ? await reject() : await until(reject, 5000, 500);
  if (rejected) refused = true;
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
    await setEnabled(true);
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
    await setEnabled(false); await wait(1000);
    const y2 = await run(page, 'Math.round(scrollY)');
    verdict('pausing does not jump to the top', y > 0 && y2 >= y - 50, `${y} -> ${y2}`);
    // A set's own list has no dates: its rows go with the set.
    const rows = () => run(page, `(() => { const all = [...document.querySelectorAll('li.compactTrackList__item, li.trackList__item')].filter(r => { const set = r.closest('li.soundList__item'); return !set || set.offsetParent; }); return { rows: all.length, shown: all.filter(r => r.offsetParent).length }; })()`);
    await setFilters(Y(2017, 2017)); await go('https://soundcloud.com/ketanoise/sets', 5000);
    let r = await rows(); let st = (await context()).stats;
    verdict('a set of those years keeps its track list', r.rows > 0 && r.shown === r.rows, r);
    verdict('and its rows are not counted as undated', !st.years.unknown || st.years.unknown.hidden < 10, st.years.unknown || 'none');
    await shot('sets');
    await setFilters(Y(2019, 2019)); await go('https://soundcloud.com/ketanoise/sets/mashup', 5000); r = await rows();
    verdict('on a set page the tracks follow the date of the set', r.rows > 0 && r.shown === r.rows, r);
  },
  // YouTube Music releases have no video of their own, only a year under them.
  async music() {
    await install(); await openPage(); await setPrefs({ platforms: { youtube: true, soundcloud: true, youtubeMusic: true } });
    await setFilters(Y(2012, 2024)); await go('https://music.youtube.com/@VirtualRiot', 6000);
    await run(page, 'window.scrollTo(0, 1500)'); await wait(3000);
    const r = await run(page, `[...document.querySelectorAll('ytmusic-two-row-item-renderer')].filter(e => e.querySelector('a[href*="browse/MPRE"]')).map(e => ({ year: +(e.querySelector('.subtitle')?.textContent.match(/20\\d\\d$/) || [0])[0], shown: !e.hasAttribute('data-metagroove-hidden') })).filter(x => x.year)`);
    const wrong = r.filter(x => (x.year <= 2024) !== x.shown);
    verdict('albums and singles follow the year printed under them', r.some(x => x.shown) && r.some(x => !x.shown) && !wrong.length, { releases: r.length, wrong: wrong.map(x => x.year) });
    await shot('releases');
    await setEnabled(false); await wait(2000);
    const left = await run(page, `document.querySelectorAll('[data-metagroove-hidden]').length`);
    verdict('and all come back when off', left === 0, `${left} still hidden`);
  },
  async quiet() {
    await install(); await openPage(); let lookups = 0;
    listeners.push(m => { if (m.method === 'Network.requestWillBeSent' && /youtubei\/v1\/player\?prettyPrint/.test(m.params.request.url) && !/playbackContext/.test(m.params.request.postData || '')) lookups++; });
    await setPrefs({ showYearBadge: false }); await go(RIOT, 6000);
    verdict('no filter and no year labels: no date requests to YouTube', lookups === 0, `${lookups} requests`);
    await setPrefs({ showYearBadge: true }); await go('https://www.youtube.com/results?search_query=skrillex', 6000);
    const near = await run(page, `[...document.querySelectorAll('[data-mg-year]')].filter(e => { const r = e.getBoundingClientRect(); return e.offsetParent && r.top < innerHeight + 250 && r.left < innerWidth + 250; }).length`);
    verdict('year labels ask only for the videos on screen', lookups > 0 && lookups <= near, `${lookups} requests, ${near} videos on or near the screen`);
    await setFilters({ duration: { enabled: true, minSec: 60, maxSec: null } }); await go('https://www.youtube.com/results?search_query=virtual+riot', 4000);
    const shorts = await run(page, `[...document.querySelectorAll('a[href^="/shorts/"]')].filter(a => a.offsetParent).length`);
    verdict('"No Shorts" leaves no Short on a search page', shorts === 0, `${shorts} visible`);
  },
  // The chosen years as a place: search, links, back to today.
  async period() {
    await install(); await openPage(); let loads = 0;
    listeners.push(m => { if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId && /\/results/.test(m.params.frame.url)) loads++; });
    const RESULTS = 'https://www.youtube.com/results?search_query=';
    const CARDS = `[...document.querySelectorAll('ytd-video-renderer, yt-lockup-view-model')].filter(e => e.offsetParent && e.dataset.mgYear)`;   // cards with a date: not mixes, ads or channels
    const look = () => run(page, `(() => { const c = ${CARDS}; const seen = c.filter(e => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 && r.left < innerWidth; });
      return { query: new URLSearchParams(location.search).get('search_query'), box: document.querySelector('input[name="search_query"]')?.value, videos: c.length, seen: seen.length, labels: seen.map(e => e.querySelector('.metagroove-year')?.textContent || '') }; })()`);
    await go(RESULTS + 'skrillex', 5000); let r = await look();
    verdict('no filter: every video on screen shows its year', r.seen > 0 && r.labels.every(Boolean), r);
    await setFilters(Y(2010, 2012)); loads = 0; await go(RESULTS + 'minecraft', 6000); r = await look();
    verdict('a search brings the videos of the chosen years', r.videos >= 10 && r.labels.every(y => y >= 2010 && y <= 2012), r);
    verdict('the search box keeps the words typed', r.box === 'minecraft', r.box);
    verdict('the search is asked again once, not in a loop', loads === 2, `${loads} loads`);
    await setEnabled(false); await wait(7000); r = await look();
    verdict('pausing brings today\'s results back', r.query === 'minecraft', r.query);
    await setEnabled(true); await go(RESULTS + 'concert+before:2009-06-01', 5000); r = await look();
    verdict('dates typed by the user are left alone', r.query === 'concert before:2009-06-01', r.query);
    await go('https://www.youtube.com/', 4000);
    const link = await run(page, `document.querySelector('.metagroove-home')?.shadowRoot.querySelector('a')?.click() ?? !!document.querySelector('.metagroove-home')`); await wait(8000); r = await look();
    verdict('the home leads to the most watched of those years', link && r.videos >= 10 && r.labels.every(y => y >= 2010 && y <= 2012), r); await shot('top');
    await setEnabled(false); await wait(7000); r = await look();
    verdict('and pausing there comes back to today too', !/before:|after:/.test(r.query), r.query);
  },
  // Filters stay in the tab where they were turned on, and in its links.
  async tabs() {
    await install(); await openPage(); await go('https://www.youtube.com/results?search_query=skrillex', 3000);
    const badge = (s) => run(s, `document.querySelector('.metagroove-badge')?.shadowRoot.querySelector('.mgb-pill')?.innerText.replace(/\\s+/g, ' ').trim() || ''`);
    const press = () => run(page, `document.querySelector('.metagroove-badge').shadowRoot.querySelector('.mgb-lamp').click()`);
    const hidden = async () => (await context()).stats.hidden;
    verdict('a fresh tab filters nothing, and its badge says so', (await hidden()) === 0 && /off/i.test(await badge(page)), await badge(page));
    await setFilters({ exclude: { enabled: true, terms: ['skrillex'] } }); await wait(4000); const on = await hidden();
    await press(); await wait(3000); const off = await hidden(); const offText = await badge(page); await press(); await wait(4000);
    verdict('the badge turns the filters off and on', on > 0 && off === 0 && (await hidden()) > 0, { on, off, offText, again: await badge(page) });
    // Opened tabs are attached by address, whoever opened them.
    const other = async (open) => {
      const known = new Set((await cdp('Target.getTargets')).result.targetInfos.map(t => t.targetId));
      await open(); const t = await until(async () => (await cdp('Target.getTargets')).result.targetInfos.find(x => x.type === 'page' && !known.has(x.targetId)), 8000);
      if (!t) return 'no tab opened';
      const s = (await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })).result.sessionId; await wait(7000);
      const text = await badge(s); await cdp('Target.closeTarget', { targetId: t.targetId }); await cdp('Target.activateTarget', { targetId }); return text;
    };
    const make = (own) => call(worker, async (o) => { const [t] = (await chrome.tabs.query({ active: true })).slice(-1); await chrome.tabs.create({ url: 'https://www.youtube.com/results?search_query=skrillex', active: false, ...(o ? { openerTabId: t.id } : {}) }); }, own);
    let text = await other(() => make(false)); verdict('another YouTube tab stays clean', /off/i.test(text), text);
    text = await other(() => make(true)); verdict('so does a bookmark opened next to it', /off/i.test(text), text);
    text = await other(async () => {
      const at = await run(page, `(() => { const a = [...document.querySelectorAll('ytd-topbar-logo-renderer a')].find(e => e.offsetParent); const r = a.getBoundingClientRect(); return { x: r.x + 12, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'middle', buttons: 4, clickCount: 1 }, page);
    });
    verdict('a link opened from it carries the filters', !!text && !/off|no tab/i.test(text), text);
  },
  // Watched videos keep a red bar; live streams and mixes can go.
  async watched() {
    await install(); await openPage(); const ZOO = 'jNQXAC9IVRw';
    const bars = () => run(page, `(() => { const b = [...document.querySelectorAll('.metagroove-watched')]; return { bars: b.length, zoo: b.some(e => e.closest('ytd-video-renderer, yt-lockup-view-model')?.innerHTML.includes('${ZOO}')), wide: b.every(e => e.offsetWidth >= e.parentElement.offsetWidth - 2) }; })()`);
    const SEARCH = 'https://www.youtube.com/results?search_query=me+at+the+zoo';
    await go(SEARCH, 3000); let r = await bars(); verdict('nothing watched, no bar', r.bars === 0, r);
    await go('https://www.youtube.com/watch?v=' + ZOO, 1000); await run(page, `(() => { const v = document.querySelector('video'); v.muted = true; v.currentTime = 0; v.play().catch(() => {}); })()`);
    const count = () => call(worker, () => MG.watched.count());
    await wait(3000); verdict('a few seconds are not enough', (await count()) === 0, `${await count()}`);
    await until(count, 15000); await go(SEARCH, 3000); r = await bars(); await shot('bar');
    verdict('once watched it has a full red bar, with no filter on', r.zoo && r.wide, r);
    await setPrefs({ markWatched: false }); await wait(800); r = await bars(); verdict('and none when marks are off', r.bars === 0, r);
    const visible = () => run(page, `[...document.querySelectorAll('[data-mg-vid]')].filter(e => e.offsetParent).length`);
    await go('https://www.youtube.com/results?search_query=music&sp=EgJAAQ%253D%253D', 3000);
    await setFilters({ kinds: { enabled: true, live: true, upcoming: true, mixes: true } }); await wait(4000); let c = await context();
    verdict('live streams go', c.stats.byRule.kinds >= 5 && (await visible()) === 0, { hidden: c.stats.byRule.kinds, left: await visible() });
    await go('https://www.youtube.com/results?search_query=daft+punk+mix', 3000); c = await context();
    const mixes = await run(page, `[...document.querySelectorAll('[class*="content-id-RD"]')].filter(e => e.offsetParent).length`);
    verdict('mixes go, recordings stay', mixes === 0 && c.stats.byRule.kinds > 0 && c.stats.hidden < c.stats.scanned, brief(c));
  },
  // The end of a video: what plays next comes from the chosen years.
  async next() {
    await install(); await openPage(); const ZOO = 'jNQXAC9IVRw'; const START = 'https://www.youtube.com/watch?v=' + ZOO;
    // Played for real: after a jump to the end the stream may never finish.
    const finish = async () => {
      await run(page, `(() => { const v = document.querySelector('video'); v.muted = true; v.currentTime = 0; v.play().catch(() => {}); v.playbackRate = 2; })()`);
      await until(() => run(page, `document.querySelector('video').ended`), 20000, 250); await wait(1500);
      return run(page, `(() => { const seen = (s) => [...document.querySelectorAll(s)].filter(e => e.offsetParent).length; return { ended: document.querySelector('video').ended, autoplay: document.querySelector('.ytp-autonav-toggle-button')?.getAttribute('aria-checked'), countdown: seen('.ytp-autonav-endscreen-countdown-overlay'), wall: seen('.ytp-modern-videowall-still, .ytp-ce-video, .ytp-endscreen-content') }; })()`);
    };
    const now = () => run(page, `new URLSearchParams(location.search).get('v')`);
    await go(START, 1000); await setFilters(Y(2005, 2009)); await wait(4000); let end = await finish();
    verdict('at the end: no countdown to YouTube\'s choice, no suggestions', end.ended && end.autoplay === 'true' && !end.countdown && !end.wall, end); await shot('end');
    await until(async () => (await now()) !== ZOO, 9000); const id = await now(); await wait(2500);
    const year = await run(page, `fetch('/youtubei/v1/player?prettyPrint=false', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: { client: ytcfg.get('INNERTUBE_CONTEXT').client }, videoId: '${id}' }) }).then(r => r.json()).then(d => +(d.microformat?.playerMicroformatRenderer?.publishDate || '').slice(0, 4))`);
    verdict('autoplay goes to a video of those years', id !== ZOO && year >= 2005 && year <= 2009, { id, year });
    await go(START, 1000); await setFilters({ include: { enabled: true, terms: ['zqxjkvbnm'] } }); await wait(2000); end = await finish(); await wait(10000);
    verdict('nothing fits: playback stops there', end.ended && (await now()) === ZOO, { end, at: await now() });
  },
  // "Related videos" above the side column, in a tab with the filters off.
  // YouTube shows those chips only to signed-in users, so the row is built here
  // from YouTube's own component; what is tested is when and how it is pressed.
  async related() {
    await install(); await openPage();
    const row = () => run(page, `(() => { document.querySelector('#mg-test-row')?.remove(); const r = document.createElement('div'); r.id = 'mg-test-row'; const cloud = document.createElement('yt-chip-cloud-renderer'); r.append(cloud);
      document.querySelector('#secondary').prepend(r);
      const chip = (t) => ({ chipCloudChipRenderer: { text: { simpleText: t }, isSelected: t === 'Tutti', style: { styleType: 'STYLE_HOME_FILTER' }, trackingParams: 'x', navigationEndpoint: { clickTrackingParams: 'x', commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: '/youtubei/v1/next' } }, continuationCommand: { token: 'mg-test-token', request: 'CONTINUATION_REQUEST_TYPE_WATCH_NEXT' } } } });
      cloud.data = { chips: ['Tutti', 'Di Virtual Riot', 'Video correlati', 'Per te'].map(chip), trackingParams: 'x' }; return 1; })()`);
    const picked = () => run(page, `document.querySelector('#mg-test-row [aria-selected="true"]')?.textContent.trim() || ''`);
    await go('https://www.youtube.com/watch?v=CyXZh2ylJ0c', 2000); await row(); await wait(4500); let p = await picked();
    const off = (await run(page, `document.querySelector('.metagroove-badge')?.shadowRoot.querySelector('.mgb-pill')?.innerText || ''`)).trim();
    verdict('a video opened in a tab that is off: "Related videos" is picked', p === 'Video correlati' && /off/i.test(off), { picked: p, badge: off });
    // The made-up token is refused: those answers are ours.
    const asked = await run(page, `performance.getEntriesByType('resource').filter(e => /youtubei\\/v1\\/next/.test(e.name) && e.responseStatus === 400).length`);
    verdict('one press, one list asked to YouTube', asked === 1, `${asked} requests`);
    const at = await run(page, `(() => { const r = [...document.querySelectorAll('#mg-test-row button')][3].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, page);
    await wait(3000); p = await picked(); verdict('the user\'s own pick stays', p === 'Per te', p);
    await run(page, `[...document.querySelectorAll('#related yt-lockup-view-model a[href*="/watch?v="]')][1].click()`); await wait(3000); await row(); await wait(5000); p = await picked();
    verdict('picked again on the next video', p === 'Video correlati', p);
    await setPrefs({ exploration: { autoSelectRelatedChip: false } }); await go('https://www.youtube.com/watch?v=RHxSo_2jh-U', 2000); await row(); await wait(4500); p = await picked();
    verdict('and left alone when the switch is off', p === 'Tutti', p);
  },
  // A search started right after the page loads, then how it ends.
  async search() {
    await install(); await openPage(); await setFilters(Y(2012, 2014)); await go(BIG, 4000);
    await ask({ action: 'scan/start', mode: 'full' }); await wait(1500);
    await until(async () => (await context()).scan.state !== 'running', 300000, 1000);
    const c = await context(); const kept = Object.entries(c.stats.years).filter(([y]) => y >= 2012 && y <= 2014).reduce((n, [, v]) => n + v.kept, 0);
    verdict('the search gets past the feed it replaced', kept > 500, { ...brief(c), kept });
    const more = await run(page, `!!document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer ytd-continuation-item-renderer')`);
    verdict('it never says "end of the list" while there is more to load', !(more && c.scan.stopReason === 'end of the list'), { more, why: c.scan.stopReason });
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
        else if (kind === 'enabled') out = await setEnabled(value);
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
