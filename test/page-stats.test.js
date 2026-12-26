// Tests for shared/page-stats.js: the per-rule and per-year tally the
// content runtime reports to the popup and the in-page badge panel.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SHARED = path.join(__dirname, '..', 'src', 'shared');
const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(SHARED, 'schema.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(SHARED, 'page-stats.js'), 'utf8'), sandbox);
const { pageStats } = sandbox.MG;

// Structural equality across the vm boundary.
const eq = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

test('yearAttr / parseYearAttr round-trip', () => {
  assert.strictEqual(pageStats.yearAttr({ min: 2013, max: 2013 }), '2013');
  assert.strictEqual(pageStats.yearAttr({ min: 2013, max: 2014 }), '2013-2014');
  assert.strictEqual(pageStats.yearAttr(null), '');
  eq(pageStats.parseYearAttr('2013-2014'), { min: 2013, max: 2014 });
  eq(pageStats.parseYearAttr('2013'), { min: 2013, max: 2013 });
  assert.strictEqual(pageStats.parseYearAttr(''), null);
});

test('tally: kept and hidden per year', () => {
  const r = pageStats.tally([
    { id: 'a', rule: null, year: '2012' },
    { id: 'b', rule: 'year', year: '2016' },
    { id: 'c', rule: 'year', year: '' }
  ], {});
  eq(r.years['2012'], { kept: 1, hidden: 0, approx: 0 });
  eq(r.years['2016'], { kept: 0, hidden: 1, approx: 0 });
  eq(r.years.unknown, { kept: 0, hidden: 1, approx: 0 });
  assert.strictEqual(r.byRule.year, 2);
  assert.strictEqual(r.byRule.exclude, 0);
});

test('tally: duplicate ids', () => {
  const r = pageStats.tally([
    { id: 'a', rule: 'exclude', year: '2020' },
    { id: 'a', rule: 'exclude', year: '2020' },
    { id: null, rule: 'exclude', year: '2020' },
    { id: null, rule: 'exclude', year: '2020' }
  ], {});
  assert.strictEqual(r.byRule.exclude, 3);
  eq(r.years['2020'], { kept: 0, hidden: 3, approx: 0 });
});

test('tally: ranged years', () => {
  const r = pageStats.tally([{ id: 'd', rule: null, year: '2013-2014' }], {});
  assert.strictEqual(r.years['2014'].kept, 1);
  assert.strictEqual(r.years['2014'].approx, 1);
  assert.strictEqual(r.years['2013'], undefined);
  assert.strictEqual(r.approxYears, 1);
});

test('tally: pruned', () => {
  const r = pageStats.tally([{ id: 'e', rule: 'year', year: '2019' }], { year: 5 });
  assert.strictEqual(r.byRule.year, 6);
  eq(Object.keys(r.years), ['2019']);
});

test('parseCount: thousands separators and K/M suffixes', () => {
  assert.strictEqual(pageStats.parseCount('1.234'), 1234);
  assert.strictEqual(pageStats.parseCount('1,234'), 1234);
  assert.strictEqual(pageStats.parseCount('1 234'), 1234);
  assert.strictEqual(pageStats.parseCount('237'), 237);
  assert.strictEqual(pageStats.parseCount('1.2', 'K'), 1200);
  assert.strictEqual(pageStats.parseCount('1,2', 'k'), 1200);
  assert.strictEqual(pageStats.parseCount('3', 'M'), 3000000);
  assert.strictEqual(pageStats.parseCount('abc'), null);
});

test('tallyCache: recomputes only when dirty and old enough, or forced', () => {
  let now = 1000;
  let runs = 0;
  const cache = pageStats.createTallyCache(() => ++runs, 500, () => now);
  assert.strictEqual(cache.get(), 1);
  cache.markDirty();
  now += 100;
  assert.strictEqual(cache.get(), 1);          // dirty, but too soon
  now += 450;
  assert.strictEqual(cache.get(), 2);          // dirty and old enough
  now += 1000;
  assert.strictEqual(cache.get(), 2);          // clean: nothing to redo
  cache.markDirty();
  assert.strictEqual(cache.get(true), 3);      // forced
});
