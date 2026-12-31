// Filters live in one tab: the one where they were turned on, and the tabs
// opened from it by a link. Also the memory of watched videos and the rule for
// live streams, premieres and mixes.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const YEARS = { year: { enabled: true, min: 2010, max: 2012 } };
const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

function background({ data = {}, failWrites = 0, failReads = 0 } = {}) {
  const events = {};
  const sent = [];
  let listener;
  const on = (name) => ({ addListener: (fn) => { events[name] = fn; } });
  const chrome = {
    runtime: { lastError: null, getURL: (p) => `chrome-extension://mg/${p}`, onInstalled: on('installed'), onStartup: on('startup'),
      onMessage: { addListener: (fn) => { listener = fn; } } },
    storage: { local: {
      get: (keys) => (failReads-- > 0 ? Promise.reject(new Error('io'))
        : Promise.resolve(copy(Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]]))))),
      set: (items) => { if (failWrites-- > 0) return Promise.reject(new Error('QUOTA')); Object.assign(data, copy(items)); return Promise.resolve(); },
      remove: (keys) => { [].concat(keys).forEach(k => delete data[k]); return Promise.resolve(); }
    } },
    tabs: { query: (q, cb) => cb([{ id: 1 }, { id: 2 }, { id: 3 }]), sendMessage: (id, m, cb) => { sent.push({ id, ...copy(m) }); cb({}); },
      create: () => Promise.resolve(), onRemoved: on('removed'), onCreated: on('created'), onReplaced: on('replaced') },
    action: { setBadgeBackgroundColor() {}, setBadgeText() {} },
    commands: { onCommand: on('command') }
  };
  const sandbox = { chrome, console, setTimeout, clearTimeout, URL, fetch: async () => ({ ok: false }) };
  vm.createContext(sandbox);
  ['shared/platform.js', 'shared/messages.js', 'shared/schema.js', 'shared/i18n.js', 'shared/innertube.js',
    'background/store.js', 'background/watched.js', 'background/service-worker.js']
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  const send = (message, sender) => new Promise(res => listener(message, sender, (r) => res(copy(r))));
  return {
    data, sent, events, store: sandbox.MG.store, watched: sandbox.MG.watched,
    fromPage: (tabId, message) => send(message, { tab: { id: tabId }, url: 'https://www.youtube.com/' }),
    fromPopup: (message) => send(message, { url: 'chrome-extension://mg/popup/popup.html' }),
    on: (tabId) => sandbox.MG.store.effectiveFor(tabId).enabled
  };
}

// === One tab ===

test('a new tab is off, whatever another tab does', async () => {
  const b = background();
  await b.fromPopup({ action: 'filters/set', tabId: 1, filters: YEARS, enabled: true });
  assert.deepEqual([b.on(1), b.on(2), b.on(3)], [true, false, false]);
  assert.deepEqual(b.sent.map(m => m.id), [1], 'only that tab hears about it');
});

test('filters of an older version do not switch any tab on', async () => {
  const b = background({ data: { metagroove_state_v3: { schema: 3, global: { enabled: true, filters: YEARS }, tabOverrides: {}, presets: [] } } });
  const r = await b.fromPage(1, { action: 'state/get', openedFromLink: true });
  assert.equal(r.effective.enabled, false);
  assert.equal(r.effective.filters.year.min, 2010, 'they are still there to turn on');
});

test('the badge turns its own tab on with the filters used last, and off again', async () => {
  const b = background();
  await b.fromPopup({ action: 'filters/set', tabId: 1, filters: YEARS, enabled: true });
  await b.fromPage(2, { action: 'filters/set', enabled: true, tabId: 3 });
  assert.deepEqual([b.on(1), b.on(2), b.on(3)], [true, true, false], 'a page cannot speak for another tab');
  assert.equal(b.store.effectiveFor(2).filters.year.max, 2012);
  await b.fromPage(1, { action: 'filters/set', enabled: false });
  assert.deepEqual([b.on(1), b.on(2)], [false, true]);
  assert.equal(b.store.effectiveFor(1).filters.year.min, 2010, 'off keeps the years for later');
});

test('two tabs keep two periods', async () => {
  const b = background();
  await b.store.setFilters({ tabId: 1, filters: YEARS, enabled: true });
  await b.store.setFilters({ tabId: 2, filters: { year: { enabled: true, min: 2016, max: 2018 } }, enabled: true });
  assert.deepEqual([1, 2].map(id => b.store.effectiveFor(id).filters.year.min), [2010, 2016]);
});

// === Child tabs ===

async function child(tab, page, opener = { filters: YEARS, enabled: true }) {
  const b = background();
  await b.store.setFilters({ tabId: 1, ...opener });
  await b.store.onTabCreated({ id: 9, openerTabId: 1, ...tab });
  return { b, answer: page && await b.fromPage(9, { action: 'state/get', ...page }) };
}

test('a link opened in a new tab carries the filters', async () => {
  const { b, answer } = await child({ pendingUrl: YT }, { openedFromLink: true });
  assert.equal(answer.effective.enabled, true);
  await b.store.setFilters({ tabId: 1, enabled: false });
  assert.equal(b.on(9), true, 'from then on the two are separate');
});

test('an empty new tab, a bookmark or a typed address does not', async () => {
  for (const pendingUrl of ['chrome://newtab/', 'about:newtab', 'about:home', 'chrome-extension://other/newtab.html']) {
    const { b } = await child({ pendingUrl });
    assert.equal(b.store.state.tabOverrides['9'], undefined, pendingUrl);
  }
  const { b, answer } = await child({ pendingUrl: 'https://www.youtube.com/' }, { openedFromLink: false });
  assert.equal(answer.effective.enabled, false);
  assert.equal((await b.fromPage(9, { action: 'state/get', openedFromLink: true })).effective.enabled, false, 'and a later link in it changes nothing');
});

test('a tab that is off gives nothing to the tabs opened from it', async () => {
  const { answer } = await child({ pendingUrl: YT }, { openedFromLink: true }, { filters: YEARS, enabled: false });
  assert.equal(answer.effective.enabled, false);
});

test('a tab the browser swaps for another keeps its filters', async () => {
  const b = background();
  await b.store.setFilters({ tabId: 1, filters: YEARS, enabled: true });
  await b.store.onTabReplaced(8, 1);
  assert.deepEqual([b.on(8), b.on(1)], [true, false]);
});

// === Watched videos ===

const A = 'jNQXAC9IVRw'; const B = 'dQw4w9WgXcQ'; const C = '-7rurBIgjgw';

test('watched: remembered across restarts, asked for by id only', async () => {
  const b = background();
  await b.fromPage(1, { action: 'watched/add', ids: [A, C, A, 'RDtoolongforanid', 42] });
  const later = background({ data: b.data });
  assert.deepEqual((await later.fromPage(1, { action: 'watched/check', ids: [A, B, C] })).watched, [A, C]);
  assert.equal((await later.fromPopup({ action: 'watched/stats' })).count, 2);
  assert.equal((await later.fromPage(1, { action: 'watched/clear' })).success, false, 'a page cannot delete it');
});

test('watched: a read that fails never empties the list', async () => {
  const b = background({ data: { metagroove_watched: { v: 1, ids: A + B } } });
  await b.store.ensureState();
  const failing = background({ data: b.data, failReads: 99 });
  await assert.rejects(failing.watched.add([C]));
  assert.equal(b.data.metagroove_watched.ids, A + B);
});

test('watched: a save that fails says so', async () => {
  const b = background();
  await b.store.ensureState();
  const full = background({ data: b.data, failWrites: 1 });
  await full.store.ensureState();
  assert.equal((await full.fromPage(1, { action: 'watched/add', ids: [A] })).success, false);
  assert.deepEqual(copy(await full.watched.check([A])), []);
});

test('watched: goes into the backup, adds up on import, leaves with a reset', async () => {
  const b = background({ data: { metagroove_watched: { v: 1, ids: A } } });
  const backup = (await b.fromPopup({ action: 'data/export' })).data;
  const other = background({ data: { metagroove_watched: { v: 1, ids: B } } });
  assert.equal((await other.fromPopup({ action: 'data/import', data: backup })).success, true);
  assert.equal(await other.watched.count(), 2);
  await other.fromPopup({ action: 'data/reset' });
  assert.equal(await other.watched.count(), 0);
  assert.equal('metagroove_watched' in other.data, false);
});

test('watched: ids are read from a Google Takeout file, JSON or web page', () => {
  const text = fs.readFileSync(path.join(SRC, 'shared', 'ui.js'), 'utf8');
  const body = text.slice(text.indexOf('  function watchedIds'), text.indexOf('  return {\n    watchedIds'.replace('\n', text.includes('\r\n') ? '\r\n' : '\n')));
  const watchedIds = vm.runInNewContext(`${body}; watchedIds`);
  const json = `[{"titleUrl":"https://www.youtube.com/watch?v\\u003d${A}"},{"titleUrl":"https://www.youtube.com/watch?v\\u003d${A}"}]`;
  const html = `<a href="https://www.youtube.com/watch?v=${B}">x</a> <a href="https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx">y</a>`;
  assert.deepEqual(copy(watchedIds(json)), [A]);
  assert.deepEqual(copy(watchedIds(html)), [B]);
});

// === Live, premieres, mixes ===

function engine() {
  const sandbox = { console, Intl };
  vm.createContext(sandbox);
  ['shared/schema.js', 'shared/core.js', 'content/yt/extract.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox));
  sandbox.MG.t = (k) => k;
  return sandbox.MG;
}

test('kinds: each one is hidden by its own switch, before the year rule', () => {
  const MG = engine();
  const rule = (kind, kinds) => MG.evaluate({ title: 'x', kind }, MG.schema.normalizeFilters({ ...YEARS, kinds: { enabled: true, ...kinds } })).ruleId;
  assert.equal(rule('live'), 'kinds');
  assert.equal(rule('upcoming'), 'kinds');
  assert.equal(rule('mix'), 'kinds');
  assert.equal(rule('live', { live: false }), 'year');
  assert.equal(MG.evaluate({ title: 'x', kind: 'mix' }, MG.schema.normalizeFilters({})).hidden, false);
});

test('kinds: told apart by ids and classes, not by words', () => {
  const { extractKind } = engine().yt.createExtract();
  const card = (found, badges = []) => ({
    querySelector: (s) => (found && s.includes(found) ? {} : null),
    querySelectorAll: (s) => (s === '.ytBadgeShapeThumbnailBadge' ? badges.map(textContent => ({ textContent }))
      : found && s.includes(found) ? [{ closest: () => null }] : [])
  });
  assert.equal(extractKind(card(), 'RDVeauURD-qLk'), 'mix');
  assert.equal(extractKind(card('.ytBadgeShapeThumbnailLive', ['IN DIRETTA']), A), 'live');
  assert.equal(extractKind(card(null, ['In arrivo']), A), 'upcoming');
  assert.equal(extractKind(card(null, ['18:08']), A), null);
  assert.equal(extractKind(card('a[href*="/shorts/"]', ['SHORTS']), A), null);
  assert.equal(extractKind(card(), A), null);
});
