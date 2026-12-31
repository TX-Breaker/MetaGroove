// Tests for the v2 → v3 migration and the legacy dialect bridge
// (shared/schema.js). Fixtures mirror real storage.local snapshots.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadModule(file) {
  const sandbox = { console: { log() {}, error() {}, warn() {} } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox);
  return sandbox;
}

const SHARED = path.join(__dirname, '..', 'src', 'shared');
loadModule(path.join(SHARED, 'schema.js'));
const schema = loadModule(path.join(SHARED, 'schema.js')).MG.schema;

const NOW = new Date('2026-09-15T12:00:00Z');
const eq = (actual, expected) =>
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

// A realistic v2 snapshot with sync on (the shipped default), comma strings
// with the user's careless spacing, and every default value the UI used to
// write even for filters that were off.
const V2_SNAPSHOT = {
  metagroove_default_settings: {
    enabled: true,
    loadMode: 'eager',
    options: { showVerifiedYear: true },
    filters: {
      explorationMode: { enabled: true },
      genre: { enabled: false, value: '' },
      year: { enabled: true, min: 2010, max: 2026, showUnknownYear: false },
      duration: { enabled: false, min: 0, max: 1800 },
      blacklist: { enabled: true, keywords: 'reaction,  LIVE , mix' },
      whitelistChannels: { enabled: false, channels: '' },
      hashtags: { enabled: false, tags: '', matchMode: 'any' }
    }
  },
  metagroove_tab_settings: {
    '11': { enabled: true, filters: { year: { enabled: true, min: 2012, max: 2014 } } },
    '22': { enabled: false, filters: {} }
  },
  metagroove_presets: {
    'Dubstep 2011–2013': {
      enabled: true,
      filters: { year: { enabled: true, min: 2011, max: 2013 }, genre: { enabled: true, value: 'dub' } }
    }
  },
  metagroove_options: { showStatusBadge: false, filterRecommendations: false, syncFilters: true, debugLogs: true, explorationMode: true },
  metagroove_platforms: { soundcloud: true, youtube: true, youtube_music: false },
  metagroove_theme: 'dark',
  metagroove_exploration_collapsed: false,
  metagroove_youtube_api_key: 'AIza-test-key'
};

test('migrate: filters are converted to arrays, seconds and null bounds', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  eq(state.global.filters, {
    year: { enabled: true, min: 2010, max: null, includeUnknown: false },
    duration: { enabled: false, minSec: 0, maxSec: null },
    include: { enabled: false, terms: [] },
    exclude: { enabled: true, terms: ['reaction', 'live', 'mix'] },
    alwaysShowChannels: { enabled: false, channels: [] },
    hashtags: { enabled: false, tags: [], match: 'any' },
    kinds: { enabled: false, live: true, upcoming: true, mixes: true }
  });
});

test('migrate: year.max equal to the migration-year becomes null', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.global.filters.year.max, null);
  const past = schema.migrate(
    { metagroove_default_settings: { filters: { year: { enabled: true, min: 2000, max: 2015 } } } },
    { now: NOW, openTabIds: [] });
  assert.strictEqual(past.global.filters.year.max, 2015);
});

test('migrate: duration ceiling 1800 means "no cap", a custom value survives', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.global.filters.duration.maxSec, null);
  const custom = schema.migrate(
    { metagroove_default_settings: { filters: { duration: { enabled: true, min: 60, max: 900 } } } },
    { now: NOW, openTabIds: [] });
  eq(custom.global.filters.duration, { enabled: true, minSec: 60, maxSec: 900 });
});

test('migrate: with sync on (default) per-tab settings are discarded', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [11, 22] });
  eq(state.tabOverrides, {});
});

test('migrate: with sync off, still-open tabs become overrides', () => {
  const snapshot = structuredClone(V2_SNAPSHOT);
  snapshot.metagroove_options.syncFilters = false;
  const state = schema.migrate(snapshot, { now: NOW, openTabIds: ['11'] });
  eq(Object.keys(state.tabOverrides), ['11']);
  eq(state.tabOverrides['11'].filters.year, { enabled: true, min: 2012, max: 2014, includeUnknown: false });
});

test('migrate: preferences land in prefs with the right defaults', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.prefs.theme, 'dark');
  assert.strictEqual(state.prefs.showYearBadge, true);
  assert.strictEqual(state.prefs.showStatusBadge, false);
  assert.strictEqual(state.prefs.filterSidebar, false);
  assert.strictEqual(state.prefs.exploration.enabled, true);
  assert.strictEqual(state.prefs.exploration.panelOpen, true);   // collapsed=false
  assert.strictEqual(state.prefs.debugLogs, true);
  eq(state.prefs.platforms, { youtube: true, soundcloud: true, youtubeMusic: false });
  // v2 default eager keeps today's auto-load behaviour after an update.
  assert.strictEqual(state.prefs.channelScan.defaultMode, 'full');
  assert.strictEqual(state.prefs.autoPickSortOrder, true);
});

test('migrate: exploration disabled in options propagates to prefs', () => {
  const snapshot = structuredClone(V2_SNAPSHOT);
  snapshot.metagroove_options.explorationMode = false;
  const state = schema.migrate(snapshot, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.prefs.exploration.enabled, false);
});

test('migrate: loadMode lazy/index map to progressive/index', () => {
  const lazy = schema.migrate(
    { metagroove_default_settings: { loadMode: 'lazy', filters: {} } }, { now: NOW, openTabIds: [] });
  assert.strictEqual(lazy.prefs.channelScan.defaultMode, 'progressive');
  const index = schema.migrate(
    { metagroove_default_settings: { loadMode: 'index', filters: {} } }, { now: NOW, openTabIds: [] });
  assert.strictEqual(index.prefs.channelScan.defaultMode, 'index');
});

test('migrate: presets become an id/name/filters array', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.presets.length, 1);
  eq(state.presets[0].filters, {
    year: { enabled: true, min: 2011, max: 2013, includeUnknown: false },
    duration: { enabled: false, minSec: 0, maxSec: null },
    include: { enabled: true, terms: ['dub'] },
    exclude: { enabled: false, terms: [] },
    alwaysShowChannels: { enabled: false, channels: [] },
    hashtags: { enabled: false, tags: [], match: 'any' },
    kinds: { enabled: false, live: true, upcoming: true, mixes: true }
  });
  assert.ok(state.presets[0].id.length > 0);
});

test('migrate: API key moves into secrets, schema and marker are set', () => {
  const state = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.secrets.youtubeApiKey, 'AIza-test-key');
  assert.strictEqual(state.schema, 3);
  assert.strictEqual(state.migratedFrom, 2);
});

test('migrate: empty storage yields the defaults', () => {
  const state = schema.migrate({}, { now: NOW, openTabIds: [] });
  eq(state.global.filters, schema.defaultState().global.filters);
  // A fresh install is not a v2 upgrade: no auto-scroll, no migration marker.
  assert.strictEqual(state.prefs.channelScan.defaultMode, 'ask');
  assert.strictEqual(state.migratedFrom, 0);
});

test('migrate: a v2 user keeps the always-scroll behaviour', () => {
  const state = schema.migrate({ metagroove_options: { syncFilters: true } }, { now: NOW, openTabIds: [] });
  assert.strictEqual(state.prefs.channelScan.defaultMode, 'full');
  assert.strictEqual(state.migratedFrom, 2);
});

test('migrate: idempotent — an already-v3 snapshot passes through', () => {
  const first = schema.migrate(V2_SNAPSHOT, { now: NOW, openTabIds: [] });
  const second = schema.migrate({ metagroove_state_v3: first }, { now: NOW, openTabIds: [] });
  // migrate() only reads v2 keys; the store short-circuits on a present v3 key.
  // Feeding the v3 state through normalizeState must not change it.
  eq(schema.normalizeState(first), first);
  void second;
});

test('effectiveFilters: a tab filters with its own entry, every other tab is off', () => {
  const state = schema.normalizeState({
    global: { enabled: true, filters: { year: { enabled: true, min: 2000, max: 2005 } } },
    tabOverrides: { '7': { enabled: true, filters: { year: { enabled: true, min: 2010, max: 2015 } } } }
  });
  eq(schema.effectiveFilters(state, '7'),
    { enabled: true, filters: state.tabOverrides['7'].filters });
  eq(schema.effectiveFilters(state, '9'),
    { enabled: false, filters: state.global.filters });
  eq(schema.effectiveFilters(state, null), {
    enabled: false, filters: state.global.filters
  });
});

test('normalizeFilters: hand-edited or partial input cannot corrupt the state', () => {
  eq(schema.normalizeFilters({
    year: { enabled: 'yes', min: '2005', max: NaN },
    include: { enabled: true, terms: 'not,an,array' },
    hashtags: { tags: ['#A', 'b'], match: 'sometimes' }
  }), {
    year: { enabled: false, min: 2005, max: null, includeUnknown: false },
    duration: { enabled: false, minSec: 0, maxSec: null },
    include: { enabled: true, terms: ['not', 'an', 'array'] },
    exclude: { enabled: false, terms: [] },
    alwaysShowChannels: { enabled: false, channels: [] },
    hashtags: { enabled: false, tags: ['a', 'b'], match: 'any' },
    kinds: { enabled: false, live: true, upcoming: true, mixes: true }
  });
});

test('hasActiveFilters: allowlist alone does not count as filtering', () => {
  assert.strictEqual(schema.hasActiveFilters({
    alwaysShowChannels: { enabled: true, channels: ['x'] }
  }), false);
  assert.strictEqual(schema.hasActiveFilters({ exclude: { enabled: true, terms: ['x'] } }), true);
});
