// Tests for the pure formatting helpers of shared/ui.js (MGUI.format), run
// against the real English messages with Chrome's substitution rules.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const messages = JSON.parse(fs.readFileSync(path.join(SRC, '_locales', 'en', 'messages.json'), 'utf8'));

function getMessage(key, subs) {
  const entry = messages[key];
  if (!entry) return '';
  const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]);
  const ph = entry.placeholders || {};
  return entry.message
    .replace(/\$([A-Za-z0-9_@]+)\$/g, (m, name) => (ph[name.toLowerCase()]
      ? ph[name.toLowerCase()].content.replace(/\$(\d)/g, (x, d) => list[d - 1] ?? '')
      : m))
    .replace(/\$(\d)/g, (m, d) => list[d - 1] ?? '');
}

const sandbox = {
  chrome: { i18n: { getMessage, getUILanguage: () => 'en' } },
  Intl,
  console
};
vm.createContext(sandbox);
for (const file of ['shared/schema.js', 'shared/i18n.js', 'shared/ui.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), sandbox);
}
const { format } = sandbox.MGUI;

test('format.duration: seconds, minutes, hours, unbounded', () => {
  assert.strictEqual(format.duration(30), '30 s');
  assert.strictEqual(format.duration(600), '10 min');
  assert.strictEqual(format.duration(3600), '1 h');
  assert.strictEqual(format.duration(5400), '1 h 30 min');
  assert.strictEqual(format.duration(null), 'no limit');
});

test('format.durationSummary: every combination of bounds', () => {
  assert.strictEqual(format.durationSummary({ minSec: 0, maxSec: null }), 'no limit');
  assert.strictEqual(format.durationSummary({ minSec: 60, maxSec: null }), '1 min and up');
  assert.strictEqual(format.durationSummary({ minSec: 0, maxSec: 600 }), 'up to 10 min');
  assert.strictEqual(format.durationSummary({ minSec: 60, maxSec: 600 }), '1 min–10 min');
});

test('format.yearSummary: open-ended ranges read "–today"', () => {
  assert.strictEqual(format.yearSummary({ min: 2012, max: 2014 }), '2012–2014');
  assert.strictEqual(format.yearSummary({ min: 2013, max: 2013 }), '2013');
  assert.strictEqual(format.yearSummary({ min: 2012, max: null }), '2012–today');
});

test('format counts use the singular for one', () => {
  assert.strictEqual(format.countWords(1), '1 word');
  assert.strictEqual(format.countWords(3), '3 words');
  assert.strictEqual(format.countChannels(1), '1 channel');
  assert.strictEqual(format.countTags(2, 'all'), '2 tags · all');
});

test('format.bytes', () => {
  assert.strictEqual(format.bytes(512), '512 B');
  assert.strictEqual(format.bytes(2048), '2.0 KB');
  assert.strictEqual(format.bytes(3 * 1024 * 1024), '3.0 MB');
});
