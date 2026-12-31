// The chosen years as a YouTube question (shared/period.js), and the year
// label every shown card gets (content/yt/year-resolver.js).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function sandboxWith(files, globals = {}) {
  const sandbox = vm.createContext({ console, URL, URLSearchParams, setTimeout, clearTimeout, ...globals });
  sandbox.globalThis = sandbox;
  files.forEach(f => vm.runInContext(read(f), sandbox));
  return sandbox;
}

const { MG } = sandboxWith(['shared/schema.js', 'shared/period.js']);
const years = (min, max, enabled = true) => ({ enabled, min, max });
const NOW = 2026;
const ask = (query, added, year) => ({ ...MG.period.searchQuery(query, added, year, NOW) });

test('years become before/after words', () => {
  assert.equal(MG.period.operators(years(2010, 2012), NOW), 'before:2013-01-01 after:2010-01-01');
  assert.equal(MG.period.operators(years(2015, null), NOW), 'after:2015-01-01');
  assert.equal(MG.period.operators(years(2015, 2026), NOW), 'after:2015-01-01');
  assert.equal(MG.period.operators(years(2005, 2009), NOW), 'before:2010-01-01');
  assert.equal(MG.period.operators(years(2005, null), NOW), '');
  assert.equal(MG.period.operators(years(2010, 2012, false), NOW), '');
});

test('a search is asked once inside the years, then left alone', () => {
  const first = ask('minecraft', '', years(2010, 2012));
  assert.equal(first.query, 'minecraft before:2013-01-01 after:2010-01-01');
  assert.deepEqual(ask(first.query, first.added, years(2010, 2012)), first);
});

test('other years replace the old words; no years take them out', () => {
  const { query, added } = ask('daft punk live', '', years(2010, 2012));
  assert.equal(ask(query, added, years(2005, 2007)).query, 'daft punk live before:2008-01-01');
  assert.deepEqual(ask(query, added, null), { query: 'daft punk live', added: '' });
});

test('words added earlier are recognised wherever the user leaves them', () => {
  const { added } = ask('minecraft', '', years(2010, 2012));
  assert.equal(ask(`minecraft ${added} mods`, added, years(2010, 2012)).query, `minecraft mods ${added}`);
  assert.equal(ask('something new', added, years(2010, 2012)).query, `something new ${added}`);
});

test('dates the user typed are theirs', () => {
  const own = 'concert before:2009-06-01';
  assert.deepEqual(ask(own, '', years(2010, 2012)), { query: own, added: '' });
  assert.deepEqual(ask(own, '', null), { query: own, added: '' });
});

test('one of our own links leaves the past like any search', () => {
  const link = new URL(MG.period.topUrl('Music', years(2010, 2012), NOW)).searchParams.get('search_query');
  const opened = ask(link, '', years(2010, 2012));
  assert.equal(opened.query, link);
  assert.equal(ask(link, opened.added, null).query, 'Music');
});

test('the most watched videos of the years', () => {
  const url = new URL(MG.period.topUrl('Music', years(2010, 2012), NOW));
  assert.equal(url.searchParams.get('search_query'), 'Music before:2013-01-01 after:2010-01-01');
  assert.equal(url.searchParams.get('sp'), 'CAMSAhAB');
});

// === Year labels ===

function resolverWith({ year = null, filter = { enabled: false }, badge = true } = {}) {
  const asked = [];
  const labels = [];
  let seen = null;
  const node = { dataset: { mgVid: 'v1' } };
  const s = sandboxWith(['content/yt/year-resolver.js'], {
    MG: {
      yt: {}, t: (k) => k,
      innertube: { resetBudgets() {}, resolveYear: async (id, options) => { asked.push({ id, ...options }); return year; } },
      evaluate: (d, f) => ({ hidden: d.year < f.year.min || d.year > f.year.max })
    },
    CSS: { escape: (x) => x },
    document: { querySelectorAll: () => [node] },
    IntersectionObserver: class { constructor(cb) { seen = () => cb([{ isIntersecting: true, target: node }]); } observe() { this.on = true; } unobserve() {} disconnect() {} }
  });
  const map = new Map();
  const resolver = s.MG.yt.createYouTubeYearResolver({
    activeFilters: () => ({ year: filter }),
    getPrefs: () => ({ showYearBadge: badge }),
    yearsOff: () => false,
    verdicts: { map, touch() {} },
    yearBadge: { remove() {}, inject: (n, label) => labels.push({ ...label }) },
    runtime: { markShown() {}, markHidden() {}, reportStats() {} }
  });
  const verdict = { filtered: false, otherFiltered: false, year: null, yearMin: 2017, yearMax: 2018 };
  map.set('v1', verdict);
  return { asked, labels, resolver, verdict, node, scrollTo: () => seen() };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('label: without a filter, a card asks only when it is on screen', async () => {
  const r = resolverWith({ year: 2018 });
  r.resolver.request(r.node, 'v1', r.verdict);
  await settle();
  assert.equal(r.asked.length, 0);
  r.scrollTo();
  await settle();
  assert.deepEqual(r.asked, [{ id: 'v1', light: true }]);
  assert.deepEqual(r.labels, [{ text: '2018', exact: true }]);
});

test('label: no answer shows both possible years, also when judged again', async () => {
  const r = resolverWith({ year: null });
  r.resolver.request(r.node, 'v1', r.verdict);
  r.scrollTo();
  await settle();
  assert.deepEqual(r.labels, [{ text: '2017–18', exact: false }]);
  assert.deepEqual({ ...r.resolver.labelFor('v1', r.verdict) }, { text: '2017–18', exact: false });
});

test('label: a year that decides is asked at once, with every fallback', async () => {
  const r = resolverWith({ year: 2018, filter: { enabled: true, min: 2010, max: 2017 } });
  r.resolver.request(r.node, 'v1', r.verdict);
  await settle();
  assert.deepEqual(r.asked, [{ id: 'v1', light: false }]);
  assert.equal(r.verdict.filtered, true);
});

test('label: switched off, nothing is asked', async () => {
  const r = resolverWith({ year: 2018, badge: false });
  r.resolver.request(r.node, 'v1', r.verdict);
  r.scrollTo();
  await settle();
  assert.equal(r.asked.length, 0);
});
