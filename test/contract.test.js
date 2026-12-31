// Tests for the v3 UI contract extensions: preference
// normalization for the new fields and the store's secrets API. The store
// runs against an in-memory chrome.storage in a vm sandbox.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');

function makeSandbox() {
  const data = {};
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const chrome = {
    runtime: { lastError: null, onMessage: { addListener() {} } },
    storage: {
      local: {
        get(keys) {
          const out = {};
          (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (k in data) out[k] = clone(data[k]); });
          return Promise.resolve(out);
        },
        set(items) { Object.assign(data, clone(items)); return Promise.resolve(); },
        remove(keys) { (Array.isArray(keys) ? keys : [keys]).forEach(k => delete data[k]); return Promise.resolve(); }
      }
    },
    tabs: {
      query(q, cb) { cb([]); },
      sendMessage(id, m, cb) { cb(undefined); },
      reload() { return Promise.resolve(); }
    }
  };
  const sandbox = { chrome, console: { log() {}, error() {}, warn() {} }, data };
  vm.createContext(sandbox);
  for (const file of ['shared/platform.js', 'shared/messages.js', 'shared/schema.js', 'background/store.js']) {
    vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), sandbox);
  }
  return sandbox;
}

const plain = (v) => JSON.parse(JSON.stringify(v));

test('prefs: statusBadgeCorner defaults to br and rejects unknown corners', () => {
  const { MG } = makeSandbox();
  assert.strictEqual(MG.schema.defaultState().prefs.statusBadgeCorner, 'br');
  const state = MG.schema.normalizeState({ schema: 3, prefs: { statusBadgeCorner: 'middle' } });
  assert.strictEqual(state.prefs.statusBadgeCorner, 'br');
  const kept = MG.schema.normalizeState({ schema: 3, prefs: { statusBadgeCorner: 'tl' } });
  assert.strictEqual(kept.prefs.statusBadgeCorner, 'tl');
});

test('prefs: an unknown scan mode or theme falls back to the default', () => {
  const { MG } = makeSandbox();
  const state = MG.schema.normalizeState({ schema: 3, prefs: { theme: 'neon', channelScan: { defaultMode: 'eager' } } });
  assert.strictEqual(state.prefs.theme, 'auto');
  assert.strictEqual(state.prefs.channelScan.defaultMode, 'ask');
});

test('store: secrets are trimmed, readable, and left out of a default export', async () => {
  const { MG } = makeSandbox();
  await MG.store.setSecrets({ youtubeApiKey: '  AIza-key  ' });
  assert.deepStrictEqual(plain(await MG.store.getSecrets()), { success: true, youtubeApiKey: 'AIza-key' });

  const plainExport = await MG.store.exportData();
  assert.strictEqual('secrets' in plainExport.data.state, false);
  const withSecrets = await MG.store.exportData({ includeSecrets: true });
  assert.strictEqual(withSecrets.data.state.secrets.youtubeApiKey, 'AIza-key');
});

test('store: a preset turns on the tab it is applied to, and needs one', async () => {
  const { MG } = makeSandbox();
  const saved = await MG.store.presetSave({
    name: 'Mixes',
    filters: { duration: { enabled: true, minSec: 1800, maxSec: null } }
  });
  assert.strictEqual((await MG.store.presetApply({ id: saved.id })).success, false);
  await MG.store.presetApply({ id: saved.id, tabId: 4 });
  assert.strictEqual(MG.store.effectiveFor(4).enabled, true);
  assert.strictEqual(MG.store.effectiveFor(4).filters.duration.minSec, 1800);
  assert.strictEqual(MG.store.effectiveFor(5).enabled, false);
});

test('messages: every contract action name is unique', () => {
  const { MG } = makeSandbox();
  const values = Object.values(MG.MSG);
  assert.strictEqual(new Set(values).size, values.length);
  for (const name of ['ui/open', 'secrets/get', 'secrets/set', 'apikey/verify']) {
    assert.ok(values.includes(name), name);
  }
});
