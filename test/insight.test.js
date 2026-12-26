// Tests for the data shaping in shared/insight.js (MGUI.insight): the year
// strip model and the "Why hidden" rows, against the real English messages.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const messages = JSON.parse(fs.readFileSync(path.join(SRC, '_locales', 'en', 'messages.json'), 'utf8'));
const getMessage = (key, subs) => {
  const entry = messages[key];
  if (!entry) return '';
  const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]);
  return entry.message.replace(/\$(\d)/g, (m, d) => list[d - 1] ?? '');
};

const sandbox = { chrome: { i18n: { getMessage, getUILanguage: () => 'en' } }, Intl, console };
vm.createContext(sandbox);
for (const file of ['shared/schema.js', 'shared/i18n.js', 'shared/ui.js', 'shared/insight.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), sandbox);
}
const { insight } = sandbox.MGUI;
const plain = (v) => JSON.parse(JSON.stringify(v));

const RANGE = { min: 2012, max: 2014 };

test('yearStripModel: no data', () => {
  const m = insight.yearStripModel({}, RANGE, 2026);
  assert.strictEqual(m.empty, true);
  assert.strictEqual(m.bars.length, 0);
  assert.strictEqual(m.unknown, null);
});

test('yearStripModel: no range', () => {
  const m = insight.yearStripModel({ 2016: { kept: 2, hidden: 0, approx: 0 } }, null, 2026);
  assert.ok(m.bars.length > 0);
  assert.ok(m.bars.every(b => b.inRange === false));
});

test('yearStripModel: only unknown', () => {
  const m = insight.yearStripModel({ unknown: { kept: 0, hidden: 3, approx: 0 } }, RANGE, 2026);
  assert.strictEqual(m.bars.length, 0);
  assert.deepEqual(plain(m.unknown), { kept: 0, hidden: 3 });
  assert.strictEqual(m.empty, false);
});

test('yearStripModel: full span labels', () => {
  const m = insight.yearStripModel({
    2005: { kept: 0, hidden: 1, approx: 0 },
    2013: { kept: 4, hidden: 0, approx: 0 },
    2026: { kept: 0, hidden: 7, approx: 0 }
  }, RANGE, 2026);
  assert.strictEqual(m.bars.length, 22);
  assert.deepEqual(plain(m.labels), [2005, 2012, 2014, 2026]);
  assert.strictEqual(m.max, 7);
  assert.strictEqual(m.bars.find(b => b.year === 2013).inRange, true);
  assert.strictEqual(m.bars.find(b => b.year === 2015).kept, 0);
});

test('yearStripModel: starts at the range when nothing older is present', () => {
  const m = insight.yearStripModel({ 2020: { kept: 1, hidden: 0, approx: 0 } }, RANGE, 2026);
  assert.strictEqual(m.bars[0].year, 2012);
  assert.strictEqual(m.bars[m.bars.length - 1].year, 2026);
});

test('yearStripModel: approx flag', () => {
  const m = insight.yearStripModel({ 2014: { kept: 2, hidden: 0, approx: 1 } }, RANGE, 2026);
  assert.strictEqual(m.bars.find(b => b.year === 2014).approx, true);
  assert.strictEqual(m.bars.find(b => b.year === 2013).approx, false);
});

test('whyHiddenModel: non-zero rules, largest first, with labels', () => {
  const filters = { year: { enabled: true, min: 2012, max: 2014 } };
  const rows = plain(insight.whyHiddenModel({ year: 24, exclude: 3, include: 0 }, filters, {}));
  assert.deepEqual(rows.map(r => [r.rule, r.count]), [['year', 24], ['exclude', 3]]);
  assert.strictEqual(rows[0].label, 'Years outside 2012–2014');
});

test('whyHiddenModel: undated items hidden by the year rule get their own line', () => {
  const filters = { year: { enabled: true, min: 2012, max: 2014 } };
  const rows = plain(insight.whyHiddenModel({ year: 24 }, filters, { unknown: { kept: 0, hidden: 4, approx: 0 } }));
  assert.deepEqual(rows.map(r => [r.rule, r.count, r.label]), [
    ['year', 20, 'Years outside 2012–2014'],
    ['yearUnknown', 4, 'No date found']
  ]);
});

test('yearStripModel: years before the floor fold into the first bar', () => {
  const m = insight.yearStripModel({ 1985: { kept: 0, hidden: 3, approx: 0 }, 2013: { kept: 1, hidden: 0, approx: 0 } }, RANGE, 2026);
  assert.strictEqual(m.bars[0].year, 2005);
  assert.strictEqual(m.bars[0].hidden, 3);
  assert.strictEqual(m.bars[0].older, true);
  assert.strictEqual(m.max, 3);
});

test('settleChange: lands only when the page is idle and two readings agree', () => {
  const c = { before: 100 };
  assert.strictEqual(insight.settleChange(c, 30, true), null);    // still rescanning
  assert.strictEqual(insight.settleChange(c, 104, false), null);  // first idle reading
  assert.strictEqual(insight.settleChange(c, 105, false), null);  // changed again
  assert.strictEqual(insight.settleChange(c, 105, false), 5);     // stable: +5
  const same = { before: 7 };
  insight.settleChange(same, 7, false);
  assert.strictEqual(insight.settleChange(same, 7, false), 0);    // settled, nothing moved
});
