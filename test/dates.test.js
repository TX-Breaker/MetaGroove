// Relative date labels as YouTube really writes them, one channel's list read
// in 22 interface languages (December 2026), plus the compact forms.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SHARED = path.join(__dirname, '..', 'src', 'shared');
const sandbox = { console, Intl };
vm.createContext(sandbox);
for (const f of ['schema.js', 'core.js']) vm.runInContext(fs.readFileSync(path.join(SHARED, f), 'utf8'), sandbox);
const MG = sandbox.MG;
const NOW = new Date('2026-12-25T12:00:00Z');
const years = (text, lang) => { const r = MG.parseYearRange(text, NOW, lang); return r ? `${r.min}-${r.max}` : null; };

const MONTHS = {
  it: ['1 mese fa', '11 mesi fa'], en: ['1 month ago', '11 months ago'], de: ['vor 1 Monat', 'vor 11 Monaten'],
  fr: ['il y a 1 mois', 'il y a 11 mois'], es: ['hace 1 mes', 'hace 11 meses'], pt: ['há 1 mês', 'há 11 meses'],
  nl: ['1 maand geleden', '11 maanden geleden'], pl: ['1 miesiąc temu', '2 miesiące temu', '11 miesięcy temu'],
  tr: ['1 ay önce', '11 ay önce'], ru: ['1 месяц назад', '2 месяца назад', '11 месяцев назад'],
  ja: ['1 か月前', '11 か月前'], ko: ['1개월 전', '11개월 전'], 'zh-CN': ['1个月前', '11个月前'],
  sv: ['för 1 månad sedan', 'för 11 månader sedan'], cs: ['před 1 měsícem', 'před 11 měsíci'],
  ro: ['acum 1 lună', 'acum 11 luni'], hu: ['1 hónappal ezelőtt', '11 hónappal ezelőtt'],
  el: ['πριν από 1 μήνα', 'πριν από 11 μήνες'], uk: ['1 місяць тому', '2 місяці тому', '11 місяців тому'],
  ar: ['قبل شهر واحد', 'قبل شهرين', 'قبل 3 أشهر', 'قبل 11 شهرًا'], hi: ['1 माह पहले', '11 माह पहले'],
  id: ['1 bulan yang lalu', '11 bulan yang lalu']
};

for (const [lang, labels] of Object.entries(MONTHS)) {
  test(`dates: ${lang} month labels are read`, () => {
    for (const label of labels) assert.notStrictEqual(years(label, lang), null, `${lang}: ${label}`);
    assert.match(years(labels[labels.length - 1], lang), /^202[56]-202[56]$/);
  });
}

test('dates: "N years ago" gives the two candidate years in every language', () => {
  for (const lang of Object.keys(MONTHS)) {
    for (const n of [3, 5, 13]) {
      const label = new Intl.RelativeTimeFormat(lang, { numeric: 'always' }).format(-n, 'year');
      assert.strictEqual(years(label, lang), `${2025 - n}-${2026 - n}`, `${lang}: ${label}`);
    }
  }
});

test('dates: words around the label do not matter', () => {
  assert.strictEqual(years('Streamed 3 years ago', 'en'), '2022-2023');
  assert.strictEqual(years('Trasmesso in streaming 3 anni fa', 'it'), '2022-2023');
  assert.strictEqual(years('3 年前に配信済み', 'ja'), '2022-2023');
});

test('dates: compact forms', () => {
  assert.strictEqual(years('15y ago', 'en'), '2010-2011');
  assert.strictEqual(years('8mo ago', 'en'), '2026-2026');
  assert.strictEqual(years('vor 15 J.', 'de'), '2010-2011');
  assert.strictEqual(years('un anno fa', 'it'), '2024-2025');
});

test('dates: a page in one language with labels in English still works', () => {
  sandbox.document = { documentElement: { lang: 'ja-JP' } };
  assert.strictEqual(years('3 years ago'), '2022-2023');
  assert.strictEqual(years('3 年前'), '2022-2023');
  delete sandbox.document;
});

test('dates: names, titles and counts are not dates', () => {
  for (const text of ['Fantano', 'Skan', 'Dance Nation', '3 Doors Down', '1.2M views', '206K', '541K238', 'Best of 2012 mix', '3:52']) {
    assert.strictEqual(MG.hasRelativeDate(text), false, text);
  }
});
