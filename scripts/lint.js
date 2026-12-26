#!/usr/bin/env node
/**
 * MetaGroove lint - zero dependencies. Checks that cannot be delegated to a
 * dependency without violating the no-npm rule:
 *
 *   1. every .js in src/ and scripts/ parses (node --check)
 *   2. every i18n key referenced from code (chrome.i18n.getMessage('<key>')
 *      or data-i18n*="<key>" in HTML) exists in src/_locales/en/messages.json
 *   3. no bare console.log outside an approved logger (fail unless the exact
 *      call is in CONSOLE_LOG_EXCEPTIONS)
 *   4. no hard-coded user-visible string in src/content/* assigned straight
 *      to textContent/innerText/title/placeholder (fail unless the literal is
 *      in LITERAL_EXCEPTIONS) - user-facing strings must go through MG.t()
 *
 * Usage: node scripts/lint.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

let failed = false;
function fail(file, line, msg) {
  failed = true;
  process.stderr.write(`[lint] ${path.relative(ROOT, file)}:${line} ${msg}\n`);
}

function listFiles(dir, exts, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, exts, base));
    else if (exts.some(ext => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

// --- 1. Syntax check ---------------------------------------------------------

const JS_FILES = [
  ...listFiles(path.join(ROOT, 'src'), ['.js']),
  ...listFiles(path.join(ROOT, 'scripts'), ['.js'])
];

for (const file of JS_FILES) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    fail(file, 0, `syntax error: ${e.stderr.toString().trim().split('\n')[0]}`);
  }
}

// --- 2. i18n keys ------------------------------------------------------------

const EN_MESSAGES = path.join(ROOT, 'src', '_locales', 'en', 'messages.json');
const enKeys = new Set(Object.keys(JSON.parse(fs.readFileSync(EN_MESSAGES, 'utf8'))));

// Literal keys passed to chrome.i18n.getMessage, MG.t or a local t().
// Keys built at runtime cannot be checked here.
for (const file of listFiles(path.join(ROOT, 'src'), ['.js'])) {
  const text = fs.readFileSync(file, 'utf8');
  const re = /(?:getMessage|\bMG\.t|(?<![.\w])t)\(\s*['"]([\w]+)['"]\s*[,)]/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!enKeys.has(m[1])) {
      fail(file, text.slice(0, m.index).split('\n').length, `i18n key "${m[1]}" not in _locales/en`);
    }
  }
}

// Placeholder contents must be "$1".."$9": Chrome and Firefox substitute
// "$1" and keep any trailing "$" literally ("12$ hidden").
for (const locale of fs.readdirSync(path.join(ROOT, 'src', '_locales'))) {
  const file = path.join(ROOT, 'src', '_locales', locale, 'messages.json');
  const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [key, entry] of Object.entries(messages)) {
    for (const [name, ph] of Object.entries(entry.placeholders || {})) {
      if (!/^\$\d$/.test(ph.content)) {
        fail(file, 0, `placeholder "${name}" of "${key}" has content "${ph.content}" (use "$1".."$9")`);
      }
      if (!entry.message.toLowerCase().includes(`$${name.toLowerCase()}$`)) {
        fail(file, 0, `placeholder "${name}" of "${key}" is never used in the message`);
      }
    }
  }
}

for (const file of listFiles(path.join(ROOT, 'src'), ['.html'])) {
  const text = fs.readFileSync(file, 'utf8');
  const re = /data-i18n(?:-placeholder|-title|-html|-aria-label)?="([^"]+)"/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!enKeys.has(m[1])) {
      fail(file, text.slice(0, m.index).split('\n').length, `i18n key "${m[1]}" not in _locales/en`);
    }
  }
}

// --- 3. console.log ----------------------------------------------------------
// The makeLogger line in core.js IS the logger. Everything else must be gated
// by it (or removed). Exceptions pin the file and the exact trimmed line, so
// an edited call stops matching while unrelated edits above it do not break
// the pin (line numbers did, on every change to the file).

const CONSOLE_LOG_EXCEPTIONS = new Set([
  // The makeLogger factory itself.
  'src/shared/core.js|return (...args) => console.log(`[${prefix}]`, ...args);',
]);

for (const file of JS_FILES) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (!rel.startsWith('src/')) continue;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!/console\.log\(/.test(line)) return;
    if (!CONSOLE_LOG_EXCEPTIONS.has(`${rel}|${line.trim()}`)) {
      fail(file, i + 1, 'bare console.log (use the debugLogs-gated logger)');
    }
  });
}

// --- 4. Hard-coded user-visible strings in content scripts -------------------
// Heuristic: a literal or template with a run of 3+
// letters assigned to a visible property. CSS blocks injected through
// style.textContent are matched too, so "!important" marks them as CSS.

const CONTENT_FILES = listFiles(path.join(ROOT, 'src', 'content'), ['.js']);

// Substrings that mark a match as acceptable. Markers:
//   '!important' / '#${'  -> CSS blocks injected through style.textContent
//   '(${year})'           -> "(2014)" chips, no words in them
const LITERAL_EXCEPTIONS = {
  'soundcloud.js': ['!important', '#${', '(${year})'],
  'youtube-music.js': ['(${year})'],
  'year-badge.js': ['(${year})']
};

const VISIBLE_ASSIGN_RE = /\.(textContent|innerText|title|placeholder)\s*=\s*(['"`])((?:[^\\]|\\.)*?)\2/g;

for (const file of CONTENT_FILES) {
  const base = path.basename(file);
  const allowed = LITERAL_EXCEPTIONS[base] || [];
  const text = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = VISIBLE_ASSIGN_RE.exec(text)) !== null) {
    const literal = m[3];
    if (!/[a-zA-Z]{3,}/.test(literal)) continue;
    if (allowed.some(s => literal.includes(s))) continue;
    fail(file, text.slice(0, m.index).split('\n').length,
      `hard-coded user-visible string: "${literal.slice(0, 60)}" (use MG.t)`);
  }
}

// --- 5. Harnesses load exactly what ships ------------------------------------
// test/manual harnesses run the real content scripts; if their script list
// drifts from the manifest they test something that does not ship (a missing
// module in the manifest once went unnoticed because a harness loaded it).

const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
// Values are manifest content_scripts indexes, in load order: harness-yt-ui
// also runs the main-world page bridge (entry 3) before the isolated scripts.
const HARNESS_PLATFORM = {
  'harness-yt.html': [0],
  'harness-yt-ui.html': [3, 0],
  'harness-ytm.html': [1],
  'harness-sc.html': [2]
};
for (const [name, indexes] of Object.entries(HARNESS_PLATFORM)) {
  const file = path.join(ROOT, 'test', 'manual', name);
  if (!fs.existsSync(file)) continue;
  const loaded = [...fs.readFileSync(file, 'utf8').matchAll(/<script src="\.\.\/\.\.\/src\/([^"]+)"/g)].map(m => m[1]);
  const shipped = indexes.flatMap(i => MANIFEST.content_scripts[i].js);
  const index = indexes.join('+');
  if (JSON.stringify(loaded) !== JSON.stringify(shipped)) {
    fail(file, 0, `script list differs from manifest content_scripts[${index}]:\n  harness : ${loaded.join(' ')}\n  manifest: ${shipped.join(' ')}`);
  }
}

// --- Summary -----------------------------------------------------------------

if (failed) {
  process.stderr.write('[lint] FAILED\n');
  process.exit(1);
}
process.stdout.write(`[lint] OK (${JS_FILES.length} files checked)\n`);
