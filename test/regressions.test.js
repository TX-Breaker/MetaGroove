// The defects found in the 3.1.0 review, each reproduced on the real modules:
// the store under failing or slow storage, who may ask the background what,
// the verdict cache across navigation and reload, and card bookkeeping.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const YEAR = (min, max) => ({ year: { enabled: true, min, max } });
const KEY = 'metagroove_state_v3';

function background({ data = {}, delays = [], failReads = 0, failWrites = 0, tabs = [], worker = false } = {}) {
  const events = {};
  const on = (name) => ({ addListener: (fn) => { events[name] = fn; } });
  const log = { sent: [], reloads: [], fetches: [] };
  let listener;
  const chrome = {
    runtime: {
      lastError: null, getURL: (p) => `chrome-extension://mg/${p}`, onInstalled: on('installed'), onStartup: on('startup'),
      onMessage: { addListener: (fn) => { listener = fn; } }
    },
    storage: { local: {
      get(keys) {
        const snapshot = {};
        [].concat(keys).forEach(k => { if (k in data) snapshot[k] = copy(data[k]); });
        const fail = failReads-- > 0;
        return new Promise((res, rej) => setTimeout(() => (fail ? rej(new Error('io')) : res(snapshot)), delays.shift() || 0));
      },
      set(items) {
        if (failWrites-- > 0) return Promise.reject(new Error('QUOTA_BYTES'));
        Object.assign(data, copy(items));
        return Promise.resolve();
      },
      remove(keys) { [].concat(keys).forEach(k => delete data[k]); return Promise.resolve(); }
    } },
    tabs: {
      query: (q, cb) => cb(tabs),
      sendMessage(id, m, cb) { log.sent.push(m); chrome.runtime.lastError = { message: 'no receiver' }; cb(); chrome.runtime.lastError = null; },
      reload(id) { log.reloads.push(id); return Promise.resolve(); },
      create: () => Promise.resolve(), onRemoved: on('removed'), onCreated: on('created')
    },
    action: { setBadgeBackgroundColor() {}, setBadgeText() {} },
    commands: { onCommand: on('command') }
  };
  const sandbox = { chrome, console, setTimeout, clearTimeout, URL, fetch: async (u) => { log.fetches.push(String(u)); return { ok: false }; } };
  vm.createContext(sandbox);
  const files = ['shared/platform.js', 'shared/messages.js', 'shared/schema.js', 'shared/i18n.js', 'shared/innertube.js', 'background/store.js', 'background/watched.js'];
  if (worker) files.push('background/service-worker.js');
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  const send = (message, url = 'chrome-extension://mg/options/options.html') =>
    new Promise(res => listener(message, { url }, (r) => res(copy(r))));
  return { sandbox, store: sandbox.MG.store, data, log, events, send };
}

async function saved(change) {
  const b = background();
  await b.store.ensureState();
  if (change) await change(b.store);
  return b.data;
}

// === Store ===

test('store: storage that cannot be read never turns into an empty state', async () => {
  const data = await saved(async (s) => { await s.setFilters({ tabId: 1, filters: YEAR(2012, 2014) }); await s.presetSave({ name: 'Mine', filters: YEAR(2012, 2014) }); });
  const once = background({ data, failReads: 1 });
  await once.store.ensureState();
  assert.equal(once.store.state.presets.length, 1, 'one failed read is retried');

  const always = background({ data, failReads: 99 });
  await assert.rejects(always.store.ensureState());
  assert.equal(data[KEY].presets.length, 1, 'nothing was written');
});

test('store: a change that cannot be saved is reported and undone', async () => {
  const b = background({ data: await saved(), failWrites: 0 });
  await b.store.ensureState();
  const broken = background({ data: b.data, failWrites: 2 });
  const r = await broken.store.setFilters({ tabId: 1, filters: YEAR(2012, 2014) });
  assert.deepEqual(copy(r), { success: false, error: 'storage' });
  assert.equal(broken.store.state.global.filters.year.enabled, false);
  assert.equal(broken.store.effectiveFor(1).enabled, false);
});

test('store: a full storage gives up the caches before the settings', async () => {
  const data = await saved();
  data.metagroove_video_dates = { a: 1 };
  const b = background({ data, failWrites: 1 });
  assert.equal((await b.store.setFilters({ tabId: 1, filters: YEAR(2012, 2014) })).success, true);
  assert.equal('metagroove_video_dates' in data, false);
});

test('store: messages that wake the background together do not lose changes', async () => {
  const b = background({ data: await saved(), delays: [1, 40, 1, 40] });
  await Promise.all([
    b.store.setFilters({ tabId: 1, filters: YEAR(2012, 2014) }), b.store.describe(1),
    b.store.setPrefs({ theme: 'dark' }), b.store.presetSave({ name: 'A', filters: {} })
  ]);
  const s = b.data[KEY];
  assert.deepEqual([s.global.filters.year.enabled, s.prefs.theme, s.presets.length], [true, 'dark', 1]);
});

test('store: the same filters again reach no page, and no tab is ever reloaded', async () => {
  const b = background({ tabs: [{ id: 5 }] });
  await b.store.setFilters({ tabId: 5, filters: YEAR(2012, 2014) });
  assert.equal(b.log.sent.length, 1);
  await b.store.setFilters({ tabId: 5, filters: YEAR(2012, 2014) });
  assert.equal(b.log.sent.length, 1);
  assert.deepEqual(b.log.reloads, []);
});

test('store: per-tab filters go with the tab, the session and never into a backup', async () => {
  const data = await saved((s) => s.setFilters({ tabId: 7, enabled: true, filters: YEAR(2012, 2014) }));
  assert.deepEqual(Object.keys(data[KEY].tabOverrides), ['7']);
  const asleep = background({ data: copy(data) });
  await asleep.store.onTabRemoved(7);
  assert.deepEqual(asleep.data[KEY].tabOverrides, {});
  const restarted = background({ data: copy(data) });
  assert.deepEqual(copy((await restarted.store.exportData()).data.state.tabOverrides), {});
  await restarted.store.onBrowserStart();
  assert.deepEqual(restarted.data[KEY].tabOverrides, {});
});

test('store: preferences accept only what the schema knows', async () => {
  const b = background();
  await b.store.setPrefs(JSON.parse('{"__proto__":{"polluted":1},"nonsense":2,"exploration":{"panelOpen":true,"x":1}}'));
  assert.equal(vm.runInContext('({}).polluted', b.sandbox), undefined);
  assert.equal('nonsense' in b.store.state.prefs, false);
  assert.deepEqual(copy(b.store.state.prefs.exploration), { enabled: true, panelOpen: true, autoSelectRelatedChip: true });
});

// === API key ===

test('api key: moved out of the state content scripts read, from 3.1.0 and v2', async () => {
  const old = await saved();
  old[KEY].secrets = { youtubeApiKey: 'K31' };
  const b = background({ data: old });
  assert.equal((await b.store.getSecrets()).youtubeApiKey, 'K31');
  assert.equal(old[KEY].secrets.youtubeApiKey, '');
  const v2 = background({ data: { metagroove_youtube_api_key: 'KV2', metagroove_options: {} } });
  assert.equal((await v2.store.getSecrets()).youtubeApiKey, 'KV2');
  assert.equal('metagroove_youtube_api_key' in v2.data, false);
});

test('api key: a backup without a key keeps the current one; an empty backup is refused', async () => {
  const b = background();
  await b.store.setSecrets({ youtubeApiKey: 'KEY' });
  const backup = copy((await b.store.exportData()).data);
  assert.equal((await b.store.importData(backup)).success, true);
  assert.equal((await b.store.getSecrets()).youtubeApiKey, 'KEY');
  assert.equal((await b.store.importData({ metagrooveBackup: 3, state: {} })).success, false);
});

test('background: settings and secrets answer to our own pages only', async () => {
  const b = background({ worker: true });
  const web = 'https://www.youtube.com/watch?v=x';
  for (const action of ['secrets/get', 'secrets/set', 'data/export', 'data/import', 'data/reset', 'apikey/verify', 'preset/delete']) {
    assert.deepEqual(await b.send({ action }, web), { success: false, error: 'not allowed' }, action);
  }
  assert.equal((await b.send({ action: 'state/get' }, web)).success, true);
  assert.equal((await b.send({ action: 'secrets/get' })).success, true);
  assert.equal((await b.send({ action: 'getYouTubeAPIKey' })).error, 'unknown');
});

test('background: "erase everything" forgets the dates too', async () => {
  const b = background({ worker: true });
  await b.send({ action: 'year/remember', videoId: 'abc', year: 2013 });
  await b.send({ action: 'data/reset' });
  assert.equal((await b.send({ action: 'cache/stats' })).count, 0);
});

test('background: the watch page is read only when asked for', async () => {
  const b = background({ worker: true });
  await b.send({ action: 'year/resolve', videoId: 'abc' }, 'https://www.youtube.com/');
  assert.equal(b.log.fetches.length, 0);
  await b.send({ action: 'year/resolve', videoId: 'abc', allowPage: true }, 'https://music.youtube.com/');
  assert.equal(b.log.fetches.length, 1);
});

// === Verdict cache ===

function verdictCache(data, filters = { a: 1 }) {
  const sandbox = { console, location: { pathname: '/@A/videos' }, chrome: { storage: { local: {
    get: async (k) => copy({ [k]: data[k] }), set: async (i) => { Object.assign(data, copy(i)); }
  } } } };
  vm.createContext(sandbox);
  ['shared/platform.js', 'content/yt/verdicts.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  const v = sandbox.MG.yt.createVerdicts({ activeFilters: () => filters, log() {} });
  v.refreshFingerprint();
  v.channelKey = '@A';
  return v;
}

test('verdicts: reason, detail and years survive a reload', async () => {
  const data = {};
  const a = verdictCache(data);
  const full = { filtered: true, ruleId: 'year', detail: '2011 · outside your years', otherFiltered: false, year: null, yearMin: 2010, yearMax: 2011 };
  a.remember('x', full);
  await a.saveFor();
  const b = verdictCache(data);
  await b.loadFor();
  assert.deepEqual(copy(b.map.get('x')), full);
});

test('verdicts: leaving a channel keeps what was judged there', async () => {
  const data = {};
  const v = verdictCache(data);
  for (let i = 0; i < 350; i++) v.remember(`id${i}`, { filtered: true, ruleId: 'year', detail: 'd', otherFiltered: false, year: 2011 });
  v.saveFor('@A'); v.clear(); v.channelKey = '@B'; v.loadFor();   // youtube.js onNavigate
  await sleep(20);
  assert.equal(Object.keys(data.metagroove_yt_verdicts['@A'].v).length, 350);
});

// === Cards ===

class Card {
  constructor(title) { this.title = title; this.attrs = {}; this.dataset = {}; this.isConnected = true; this.style = { display: '', setProperty() {}, removeProperty() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  querySelectorAll() { return []; }
  remove() { this.isConnected = false; }
}

async function pageWith(cards, { startScan, enabled = true, labels = false } = {}) {
  let handle; const windowEvents = {}; const page = { cards };
  const root = new Card();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0, Node: { ELEMENT_NODE: 1 }, location: { href: 'one', pathname: '/' },
    MutationObserver: class { observe() {} }, requestAnimationFrame: (f) => f(), matchMedia: () => ({ matches: true }),
    document: { documentElement: root, body: root, head: root, hidden: false, getElementById: () => null, querySelectorAll: () => page.cards, addEventListener() {}, referrer: '' },
    window: { addEventListener: (n, f) => { windowEvents[n] = f; } }
  };
  const state = { effective: { enabled, filters: null }, prefs: { theme: 'auto', showYearBadge: true, filterSidebar: true } };
  sandbox.chrome = { runtime: { lastError: null, onMessage: { addListener: (f) => { handle = f; } },
    sendMessage: (m, cb) => cb(m.action === 'state/get' ? { success: true, ...state } : { success: true }) } };
  vm.createContext(sandbox);
  ['shared/platform.js', 'shared/messages.js', 'shared/schema.js', 'shared/i18n.js', 'shared/core.js', 'shared/page-stats.js', 'content/lifecycle.js', 'content/yt/dom-budget.js']
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  state.effective.filters = sandbox.MG.schema.normalizeFilters({ exclude: { enabled: true, terms: ['bad'] } });
  let judged = 0; let rt;
  const budget = sandbox.MG.yt.createDomBudget({ counters: { scanned: 0 }, PRUNE_THRESHOLD: 1e9, isScanning: () => false, get runtime() { return rt; } });
  rt = sandbox.MG.createFilterRuntime({
    platform: 'test', selectors: 'x', readsWhenOff: () => labels, extract: (n) => { judged++; return { title: n.title, channel: '' }; },
    hide: (n) => budget.hideVideo(n), show: (n) => budget.showVideo(n),
    navigationEvents: ['nav'], onNavigate: () => budget.resetMemoryState(), scan: { start: startScan || (() => true), stop() {} }
  });
  await rt.init();
  const ask = (m) => { let answer; handle(m, {}, (r) => { answer = r; }); return copy(answer); };
  const navigate = (to) => { sandbox.location.href = to; windowEvents.nav(); rt.rescanAll(); };
  return { rt, budget, page, ask, navigate, state, judged: () => judged };
}

test('cards: one reused by the platform after a navigation shows again', async () => {
  const card = new Card('bad song');
  const p = await pageWith([card]);
  assert.equal(card.style.display, 'none');
  card.title = 'good song';
  p.navigate('two');
  assert.equal(card.style.display, '');
});

test('cards: a preference that is not about them leaves them alone', async () => {
  const p = await pageWith([new Card('bad song')]);
  const before = p.judged();
  p.ask({ action: 'state/changed', reason: 'prefs', effective: p.state.effective, prefs: { ...p.state.prefs, theme: 'dark' } });
  assert.equal(p.judged(), before);
  assert.equal(p.page.cards[0].style.display, 'none');
});

test('cards: a visible one is never pruned; counts start over on a new page', async () => {
  const p = await pageWith([]);
  const shown = new Card();
  p.budget.hideVideo(shown); p.budget.hideVideo(shown); p.budget.showVideo(shown);
  for (let i = 0; i < 1600; i++) p.budget.hideVideo(new Card());
  assert.equal(shown.isConnected, true);
  assert.equal(p.budget.removedCount, 100);

  const card = new Card('bad'); p.page.cards = [card]; p.rt.rescanAll(); p.rt.notePruned(card);
  assert.equal(p.ask({ action: 'page/context' }).stats.pruned, 1);
  p.page.cards = [];
  p.navigate('three');
  assert.equal(p.ask({ action: 'page/context' }).stats.hidden, 0);
});

test('cards: a tab that is off hides nothing, and reads cards only for the year labels', async () => {
  const quiet = await pageWith([new Card('bad song')], { enabled: false });
  assert.equal(quiet.judged(), 0);
  const p = await pageWith([new Card('bad song')], { enabled: false, labels: true });
  assert.equal(p.judged(), 1);
  assert.equal(p.page.cards[0].style.display, '');
  p.ask({ action: 'state/changed', effective: { ...p.state.effective, enabled: true }, prefs: p.state.prefs });
  assert.equal(p.page.cards[0].style.display, 'none');
  p.ask({ action: 'state/changed', effective: p.state.effective, prefs: p.state.prefs });
  assert.equal(p.page.cards[0].style.display, '');
});

test('search: one with nothing to search for does not stay "running"', async () => {
  const p = await pageWith([], { startScan: () => false });
  assert.equal(p.ask({ action: 'scan/start', mode: 'full' }).success, false);
  assert.equal(p.ask({ action: 'page/context' }).scan.state, 'idle');
});

test('engine: "always show" knows the channel whose page it is on', () => {
  const sandbox = { console, Intl };
  vm.createContext(sandbox);
  ['shared/schema.js', 'shared/core.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  sandbox.MG.t = (k) => k;
  const filters = sandbox.MG.schema.normalizeFilters({ exclude: { enabled: true, terms: ['a'] }, alwaysShowChannels: { enabled: true, channels: ['virtual riot'] } });
  assert.equal(sandbox.MG.evaluate({ title: 'a', channel: '' }, filters).hidden, true);
  assert.equal(sandbox.MG.evaluate({ title: 'a', channel: '', pageChannel: 'Virtual Riot' }, filters).hidden, false);
});

test('popup save: flush runs only what is waiting', async () => {
  const text = fs.readFileSync(path.join(SRC, 'shared', 'ui.js'), 'utf8');
  const body = text.slice(text.indexOf('function debounce'), text.indexOf('function uiLanguage'));
  const debounce = vm.runInNewContext(`${body}; debounce`, { setTimeout, clearTimeout });
  let runs = 0;
  const save = debounce(() => { runs++; }, 10);
  save.flush();
  assert.equal(runs, 0);
  save(); save.flush(); await sleep(20);
  assert.equal(runs, 1);
  save.now();
  assert.equal(runs, 2);
});
