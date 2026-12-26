// WCAG AA contrast of the design tokens (shared/theme.css), light and dark:
// text pairs need 4.5:1, control boundaries and the focus ring 3:1 (1.4.11).
// Reads the real stylesheet, so changing a token that breaks AA fails here.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'theme.css'), 'utf8');

function block(selectorRe) {
  const m = css.match(selectorRe);
  assert.ok(m, `token block ${selectorRe} not found`);
  const tokens = {};
  for (const [, name, value] of m[1].matchAll(/--(mg-[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) tokens[name] = value;
  return tokens;
}

const light = block(/:root \{([\s\S]*?)\n\}/);
const dark = { ...light, ...block(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/) };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS = [
  ['mg-text', 'mg-bg'], ['mg-text', 'mg-surface'], ['mg-text', 'mg-surface-2'], ['mg-text', 'mg-sunken'],
  ['mg-text-muted', 'mg-bg'], ['mg-text-muted', 'mg-surface'], ['mg-text-muted', 'mg-surface-2'],
  ['mg-brand-text', 'mg-surface'], ['mg-brand-text', 'mg-brand-soft'], ['mg-brand-text', 'mg-bg'],
  ['mg-on-brand', 'mg-brand'], ['mg-on-brand', 'mg-brand-strong'],
  ['mg-success', 'mg-surface'], ['mg-success', 'mg-success-bg'],
  ['mg-warning', 'mg-warning-bg'], ['mg-warning', 'mg-surface'],
  ['mg-danger', 'mg-surface'], ['mg-danger', 'mg-danger-bg'],
  ['mg-info', 'mg-info-bg'],
  ['mg-cut-text', 'mg-surface'], ['mg-cut-text', 'mg-cut-soft'], ['mg-cut-text', 'mg-bg'], ['mg-on-cut', 'mg-cut'],
  ['mg-on-band', 'mg-band'], ['mg-on-band-dim', 'mg-band'], ['mg-on-band', 'mg-band-deep'],
  ['mg-text', 'mg-card'], ['mg-text-muted', 'mg-card'], ['mg-cut-text', 'mg-card'], ['mg-brand-text', 'mg-card']
];

const UI_PAIRS = [
  ['mg-border-strong', 'mg-surface'], ['mg-border-strong', 'mg-surface-2'],
  ['mg-focus', 'mg-surface'], ['mg-focus', 'mg-bg'],
  ['mg-brand', 'mg-surface'], ['mg-cut', 'mg-surface'], ['mg-cut', 'mg-bg'], ['mg-brand', 'mg-card'], ['mg-cut', 'mg-card']
];

for (const [name, tokens] of [['light', light], ['dark', dark]]) {
  test(`contrast (${name}): text pairs reach 4.5:1`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const r = ratio(tokens[fg], tokens[bg]);
      assert.ok(r >= 4.5, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} = ${r.toFixed(2)}`);
    }
  });
  test(`contrast (${name}): control boundaries and focus reach 3:1`, () => {
    for (const [fg, bg] of UI_PAIRS) {
      const r = ratio(tokens[fg], tokens[bg]);
      assert.ok(r >= 3, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} = ${r.toFixed(2)}`);
    }
  });
}
