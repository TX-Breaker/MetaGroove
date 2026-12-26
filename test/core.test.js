// Characterization tests for the current src/shared/core.js filter engine and
// parsers. They pin the behaviour as it ships today (main @ 34c8725) so the
// state-v3 refactor can prove it did not drift. core.js is a classic script
// that registers globalThis.MG, so it is loaded through vm in a fresh context.
// Objects built inside that context carry a different Object.prototype, so
// comparisons go through assert.deepEqual (structural), never deepStrictEqual.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// schema.js first: core.js reads MG.schema.YEAR_FLOOR.
const SCHEMA_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'shared', 'schema.js'), 'utf8');
const CORE_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'shared', 'core.js'), 'utf8');

// Shared capture list wired into the sandbox console so makeLogger output can
// be observed from the host side.
const consoleCalls = [];
const sandbox = {
  console: {
    log: (...a) => consoleCalls.push(a),
    error: () => {},
    warn: () => {}
  }
};
vm.runInNewContext(`${SCHEMA_SRC}\n${CORE_SRC}\nglobalThis.__MG = MG;`, sandbox);
const MG = sandbox.__MG;


// Structural equality across the vm boundary.
function eq(actual, expected) {
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
}

// Fixed clock so relative dates are deterministic.
const NOW = new Date('2026-09-15T12:00:00Z');

test('parseYearRange: explicit 4-digit year is exact', () => {
  eq(MG.parseYearRange('uploaded 2014', NOW), { min: 2014, max: 2014, exact: true });
});

test('parseYearRange: floored relative label becomes a two-year range', () => {
  // "12 years ago" at 2026-09-15 spans [2013-09-15 .. 2014-09-15) -> 2013..2014
  eq(MG.parseYearRange('12 years ago', NOW), { min: 2013, max: 2014, exact: false });
  eq(MG.parseYearRange('12 anni fa', NOW), { min: 2013, max: 2014, exact: false });
});

test('parseYearRange: short ranges collapse to a single exact year', () => {
  // "3 days ago" from 2026-09-15 stays inside 2026 either way.
  eq(MG.parseYearRange('3 gg fa', NOW), { min: 2026, max: 2026, exact: true });
  eq(MG.parseYearRange('2 sett. fa', NOW), { min: 2026, max: 2026, exact: true });
  eq(MG.parseYearRange('5 ore fa', NOW), { min: 2026, max: 2026, exact: true });
});

test('parseYearRange: compact relative labels ("15y ago", "vor 15 J.")', () => {
  // YouTube's compact date format, seen live in December 2026.
  eq(MG.parseYearRange('15y ago', NOW), { min: 2010, max: 2011, exact: false });
  eq(MG.parseYearRange('70K views 15y ago', NOW), { min: 2010, max: 2011, exact: false });
  eq(MG.parseYearRange('Streamed 3y ago', NOW), { min: 2022, max: 2023, exact: false });
  eq(MG.parseYearRange('3w ago', NOW), { min: 2026, max: 2026, exact: true });
  eq(MG.parseYearRange('2d ago', NOW), { min: 2026, max: 2026, exact: true });
  eq(MG.parseYearRange('10m ago', NOW), { min: 2026, max: 2026, exact: true });
  eq(MG.parseYearRange('vor 15 J.', NOW), { min: 2010, max: 2011, exact: false });
  // A view count is not a date, even next to one.
  eq(MG.parseYearRange('1.2M views • 1mo ago', NOW), { min: 2026, max: 2026, exact: true });
  assert.strictEqual(MG.parseYearRange('1.2M views', NOW), null);
  assert.strictEqual(MG.parseYearRange('Track 2d', NOW), null);
});

test('parseYearRange: year-boundary reference date', () => {
  const jan = new Date('2026-01-15T12:00:00Z');
  // latest = 2025-01-15 (2025), earliest = 2024-01-15 (2024)
  eq(MG.parseYearRange('1 year ago', jan), { min: 2024, max: 2025, exact: false });
});

test('parseYearRange: no date at all returns null', () => {
  assert.strictEqual(MG.parseYearRange('some random title', NOW), null);
  assert.strictEqual(MG.parseYearRange('', NOW), null);
  assert.strictEqual(MG.parseYearRange(null, NOW), null);
  // View counts look like numbers but carry no date unit.
  assert.strictEqual(MG.parseYearRange('206K views', NOW), null);
});

test('parseYearRange: unknown language falls back to nothing', () => {
  // No recognised unit token -> null even though digits are present.
  assert.strictEqual(MG.parseYearRange('3 voroscope', NOW), null);
});

test('parseDuration: h:mm:ss, m:ss and garbage', () => {
  assert.strictEqual(MG.parseDuration('1:23:45'), 5025);
  assert.strictEqual(MG.parseDuration('12:34'), 754);
  assert.strictEqual(MG.parseDuration('0:59'), 59);
  assert.strictEqual(MG.parseDuration('1:00:00'), 3600);
  assert.strictEqual(MG.parseDuration('206K'), null);   // view counts are not durations
  assert.strictEqual(MG.parseDuration('abc'), null);
  assert.strictEqual(MG.parseDuration(''), null);
  assert.strictEqual(MG.parseDuration(null), null);
});

test('parseTermList: comma strings become normalized arrays', () => {
  eq(MG.parseTermList(' Dub,  HEAVY ,,metal'), ['dub', 'heavy', 'metal']);
  eq(MG.parseTermList(''), []);
  eq(MG.parseTermList(null), []);
});

test('yearCandidates: range wins over a plain year field', () => {
  eq(MG.yearCandidates({ year: 2010, yearRange: { min: 2019, max: 2019 } }), { min: 2019, max: 2019 });
  eq(MG.yearCandidates({ year: 2010 }), { min: 2010, max: 2010 });
  assert.strictEqual(MG.yearCandidates({ year: null }), null);
});

const SETTINGS = (filters, extra) => ({ enabled: true, filters, ...extra });

test('shouldBeFiltered: guard clauses', () => {
  assert.strictEqual(MG.shouldBeFiltered({ year: 2013 }, null), false);
  assert.strictEqual(MG.shouldBeFiltered({ year: 2013 }, { enabled: false, filters: {} }), false);
  assert.strictEqual(MG.shouldBeFiltered({ year: 2013 }, SETTINGS({})), false);
});

test('shouldBeFiltered: year filter', () => {
  const year = { enabled: true, min: 2010, max: 2014 };
  assert.strictEqual(MG.shouldBeFiltered({ year: 2013 }, SETTINGS({ year })), false);
  assert.strictEqual(MG.shouldBeFiltered({ year: 2016 }, SETTINGS({ year })), true);
  // Unknown year is hidden unless explicitly included.
  assert.strictEqual(MG.shouldBeFiltered({ year: null }, SETTINGS({ year })), true);
  assert.strictEqual(MG.shouldBeFiltered(
    { year: null }, SETTINGS({ year: { ...year, showUnknownYear: true } })), false);
  // Defaults when min/max missing: the floor is YouTube's first year (2005).
  assert.strictEqual(MG.shouldBeFiltered({ year: 2006 }, SETTINGS({ year: { enabled: true } })), false);
  assert.strictEqual(MG.shouldBeFiltered({ year: 1999 }, SETTINGS({ year: { enabled: true } })), true);
  assert.strictEqual(MG.shouldBeFiltered({ year: 2040 }, SETTINGS({ year: { enabled: true } })), true);
});

test('shouldBeFiltered: ambiguous range overlapping the filter is kept', () => {
  const year = { enabled: true, min: 2014, max: 2014 };
  // "12 years ago" could be 2013 or 2014; one candidate in range keeps it.
  assert.strictEqual(MG.shouldBeFiltered({ yearRange: { min: 2013, max: 2014 } }, SETTINGS({ year })), false);
  // Entirely outside the wanted era.
  assert.strictEqual(MG.shouldBeFiltered({ yearRange: { min: 2015, max: 2016 } }, SETTINGS({ year })), true);
});

test('shouldBeFiltered: duration filter treats 0 and null as unknown', () => {
  const duration = { enabled: true, min: 300, max: 1800 };
  assert.strictEqual(MG.shouldBeFiltered({ duration: 600 }, SETTINGS({ duration })), false);
  assert.strictEqual(MG.shouldBeFiltered({ duration: 100 }, SETTINGS({ duration })), true);
  assert.strictEqual(MG.shouldBeFiltered({ duration: 2400 }, SETTINGS({ duration })), true);
  assert.strictEqual(MG.shouldBeFiltered({ duration: 0 }, SETTINGS({ duration })), false);
  assert.strictEqual(MG.shouldBeFiltered({ duration: null }, SETTINGS({ duration })), false);
});

test('shouldBeFiltered: include (genre) requires a term match', () => {
  const genre = { enabled: true, value: 'dub, techno' };
  assert.strictEqual(MG.shouldBeFiltered({ title: 'dub plate vol. 2' }, SETTINGS({ genre })), false);
  assert.strictEqual(MG.shouldBeFiltered({ title: 'house mix', channel: 'someone' }, SETTINGS({ genre })), true);
  // Channel name counts as searchable text.
  assert.strictEqual(MG.shouldBeFiltered({ title: '', channel: 'Techno Vault' }, SETTINGS({ genre })), false);
});

test('shouldBeFiltered: exclude (blacklist) hides on any term match', () => {
  const blacklist = { enabled: true, keywords: 'reaction, live' };
  assert.strictEqual(MG.shouldBeFiltered({ title: 'Live at Tresor' }, SETTINGS({ blacklist })), true);
  assert.strictEqual(MG.shouldBeFiltered({ title: 'reaction video' }, SETTINGS({ blacklist })), true);
  assert.strictEqual(MG.shouldBeFiltered({ title: 'studio mix' }, SETTINGS({ blacklist })), false);
});

test('shouldBeFiltered: allowed channels bypass every other filter', () => {
  const filters = {
    blacklist: { enabled: true, keywords: 'mix' },
    year: { enabled: true, min: 2010, max: 2014 },
    whitelistChannels: { enabled: true, channels: 'keepme' }
  };
  assert.strictEqual(MG.shouldBeFiltered(
    { title: 'mix 2049', year: 2049, channel: 'KeepMe Official' }, SETTINGS(filters)), false);
  assert.strictEqual(MG.shouldBeFiltered(
    { title: 'mix 2049', year: 2049, channel: 'other' }, SETTINGS(filters)), true);
});

test('shouldBeFiltered: hashtags any/all modes', () => {
  const any = { enabled: true, tags: '#deep, house', matchMode: 'any' };
  const all = { enabled: true, tags: 'deep, house', matchMode: 'all' };
  assert.strictEqual(MG.shouldBeFiltered({ hashtags: ['deep'] }, SETTINGS({ hashtags: any })), false);
  assert.strictEqual(MG.shouldBeFiltered({ hashtags: ['tech'] }, SETTINGS({ hashtags: any })), true);
  assert.strictEqual(MG.shouldBeFiltered({ hashtags: ['deep'] }, SETTINGS({ hashtags: all })), true);
  assert.strictEqual(MG.shouldBeFiltered({ hashtags: ['deep', 'house'] }, SETTINGS({ hashtags: all })), false);
  // Platforms without hashtags skip the rule entirely.
  assert.strictEqual(MG.shouldBeFiltered({ title: 'x' }, SETTINGS({ hashtags: any })), false);
});

test('hasActiveFilters mirrors the six filter switches', () => {
  assert.strictEqual(MG.hasActiveFilters(SETTINGS({})), false);
  assert.strictEqual(MG.hasActiveFilters(SETTINGS({ year: { enabled: true } })), true);
  assert.strictEqual(MG.hasActiveFilters(SETTINGS({ whitelistChannels: { enabled: true } })), true);
  assert.strictEqual(MG.hasActiveFilters(null), false);
});

test('makeLogger: disabled logger is a no-op, enabled one prefixes', () => {
  const before = consoleCalls.length;
  MG.makeLogger('X', false)('silent');
  assert.strictEqual(consoleCalls.length, before);

  MG.makeLogger('X', true)('hello', 42);
  eq(consoleCalls[consoleCalls.length - 1], ['[X]', 'hello', 42]);
});
