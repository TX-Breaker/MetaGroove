// Tests for the v3 evaluate() engine (hidden + ruleId + localized reason)
// added to core.js for the lifecycle refactor.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SHARED = path.join(__dirname, '..', 'src', 'shared');
const sandbox = { console: { log() {}, error() {}, warn() {} } };
// i18n first: evaluate() reads MG.t for the localized reason. Without chrome
// it falls back to the key name, which the tests assert against.
vm.runInNewContext(fs.readFileSync(path.join(SHARED, 'i18n.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(SHARED, 'schema.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(SHARED, 'core.js'), 'utf8'), sandbox);
const MG = sandbox.MG;

const F = (over = {}) => ({
  year: { enabled: false, min: 2010, max: null, includeUnknown: false },
  duration: { enabled: false, minSec: 0, maxSec: null },
  include: { enabled: false, terms: [] },
  exclude: { enabled: false, terms: [] },
  alwaysShowChannels: { enabled: false, channels: [] },
  hashtags: { enabled: false, tags: [], match: 'any' },
  ...over
});

test('evaluate: nothing enabled means nothing hidden', () => {
  const r = MG.evaluate({ title: 'anything', year: 1999 }, F());
  assert.strictEqual(r.hidden, false);
  assert.strictEqual(r.ruleId, null);
});

test('evaluate: year rule reports the candidate range and rule id', () => {
  const filters = F({ year: { enabled: true, min: 2010, max: 2014 } });
  const r = MG.evaluate({ title: 'x', yearRange: { min: 2016, max: 2017 } }, filters);
  assert.strictEqual(r.hidden, true);
  assert.strictEqual(r.ruleId, 'year');
  // Without chrome.i18n the t() fallback returns the key, proving the reason
  // is localized rather than hard-coded.
  assert.strictEqual(r.detail, 'mgReasonYear');
  // Unknown year without includeUnknown.
  const unknown = MG.evaluate({ title: 'x', year: null }, filters);
  assert.strictEqual(unknown.ruleId, 'year');
  assert.strictEqual(unknown.detail, 'mgReasonYearUnknown');
  // includeUnknown keeps it.
  const included = MG.evaluate(
    { title: 'x', year: null },
    F({ year: { enabled: true, min: 2010, max: null, includeUnknown: true } }));
  assert.strictEqual(included.hidden, false);
  // max null means "up to the current year" evaluated at call time.
  const openEnded = MG.evaluate({ title: 'x', year: new Date().getFullYear() },
    F({ year: { enabled: true, min: 2010, max: null } }));
  assert.strictEqual(openEnded.hidden, false);
});

test('evaluate: duration rule, 0 still means unknown', () => {
  const filters = F({ duration: { enabled: true, minSec: 300, maxSec: 1800 } });
  assert.strictEqual(MG.evaluate({ duration: 600 }, filters).hidden, false);
  assert.strictEqual(MG.evaluate({ duration: 2400 }, filters).ruleId, 'duration');
  assert.strictEqual(MG.evaluate({ duration: 0 }, filters).hidden, false);
  assert.strictEqual(MG.evaluate({ duration: null }, filters).hidden, false);
});

test('evaluate: include and exclude rules, exclude names the term', () => {
  const include = F({ include: { enabled: true, terms: ['dub'] } });
  assert.strictEqual(MG.evaluate({ title: 'house mix' }, include).ruleId, 'include');
  assert.strictEqual(MG.evaluate({ title: 'dub plate' }, include).hidden, false);

  const exclude = F({ exclude: { enabled: true, terms: ['reaction'] } });
  const hit = MG.evaluate({ title: 'reaction video' }, exclude);
  assert.strictEqual(hit.ruleId, 'exclude');
  assert.strictEqual(hit.detail, 'mgReasonExclude');
});

test('evaluate: allowlist bypasses everything, hashtags any/all', () => {
  const filters = F({
    year: { enabled: true, min: 2010, max: 2014 },
    exclude: { enabled: true, terms: ['mix'] },
    alwaysShowChannels: { enabled: true, channels: ['keepme'] }
  });
  assert.strictEqual(MG.evaluate({ title: 'mix 2049', year: 2049, channel: 'KeepMe' }, filters).hidden, false);

  const any = F({ hashtags: { enabled: true, tags: ['deep'], match: 'any' } });
  assert.strictEqual(MG.evaluate({ hashtags: ['tech'] }, any).ruleId, 'hashtags');
  assert.strictEqual(MG.evaluate({ hashtags: ['deep'] }, any).hidden, false);
  const all = F({ hashtags: { enabled: true, tags: ['deep', 'house'], match: 'all' } });
  assert.strictEqual(MG.evaluate({ hashtags: ['deep'] }, all).hidden, true);
  // No hashtag data: rule does not apply.
  assert.strictEqual(MG.evaluate({ title: 'x' }, any).hidden, false);
});

test('isV3Filters distinguishes the two dialects', () => {
  assert.strictEqual(MG.isV3Filters({ exclude: { enabled: true, terms: [] } }), true);
  assert.strictEqual(MG.isV3Filters({ blacklist: { enabled: true, keywords: '' } }), false);
  assert.strictEqual(MG.isV3Filters(null), false);
});
