// MetaGroove state store (background context). The only writer of
// metagroove_state_v3 and the only place that resolves "what does tab N
// filter with": its own entry, or nothing at all.
// Loaded after the shared modules and before service-worker.js.
//
// Three rules keep the user's settings safe:
//   - a failed read is an error, never "nothing saved yet": defaults are
//     written only when storage answered and really holds no state;
//   - changes run one at a time (mutate), so two messages that wake the
//     background together cannot overwrite each other;
//   - a change that could not be saved is undone and reported as failed.

'use strict';

(() => {

  const STATE_KEY = MG.schema.STATE_KEY;
  // The API key lives apart from the state: content scripts read the state
  // key on every page and must not carry the secret along.
  const SECRETS_KEY = 'metagroove_secrets';
  const V2_API_KEY = 'metagroove_youtube_api_key';
  const V2_KEYS = [
    'metagroove_tab_settings',
    'metagroove_default_settings',
    'metagroove_presets',
    'metagroove_options',
    'metagroove_platforms',
    'metagroove_theme',
    'metagroove_exploration_collapsed',
    V2_API_KEY
  ];
  // Cleared by data/reset, and given up first when storage is full.
  const CACHE_KEYS = ['metagroove_video_dates', 'metagroove_yt_verdicts'];

  let stateMemo = null;
  let secretsMemo = { youtubeApiKey: '' };
  let loading = null;

  const copy = (value) => JSON.parse(JSON.stringify(value));

  // === Loading ===

  async function readStrict(keys) {
    let failure = null;
    for (const wait of [0, 60, 250]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      try { return await MG.storage.getStrict(keys); } catch (e) { failure = e; }
    }
    throw new Error(`storage read failed: ${failure && failure.message}`);
  }

  // Lazy migration: the first reader after an update converts the v2 keys into
  // metagroove_state_v3 (runtime.onInstalled also forces it). Idempotent: a
  // present v3 key short-circuits. Concurrent callers share one load.
  function ensureState() {
    if (stateMemo) return Promise.resolve(stateMemo);
    if (!loading) {
      loading = load().finally(() => { loading = null; });
    }
    return loading;
  }

  async function load() {
    const stored = await readStrict([STATE_KEY, SECRETS_KEY]);
    let state;
    let dirty = false;
    if (stored[STATE_KEY]) {
      state = MG.schema.normalizeState(stored[STATE_KEY]);
    } else {
      const v2 = await readStrict(V2_KEYS);
      const openTabs = await MG.tabsQuery({});
      state = MG.schema.migrate(v2, { openTabIds: openTabs.map(t => t.id) });
      dirty = true;
    }
    const secrets = { youtubeApiKey: String((stored[SECRETS_KEY] || {}).youtubeApiKey || '') };
    // Up to 3.1.0 the key was part of the state: move it out once.
    if (state.secrets.youtubeApiKey) {
      if (!secrets.youtubeApiKey) secrets.youtubeApiKey = state.secrets.youtubeApiKey;
      dirty = true;
    }
    state.secrets = { youtubeApiKey: '' };
    if (dirty) {
      const ok = await MG.storage.set({ [STATE_KEY]: state, [SECRETS_KEY]: secrets });
      if (ok) await MG.storage.remove([V2_API_KEY]);
    }
    stateMemo = state;
    secretsMemo = secrets;
    return stateMemo;
  }

  // === Saving ===

  let queue = Promise.resolve();

  // Runs `change` alone, after the changes already waiting. It edits
  // stateMemo / secretsMemo and returns its answer; { success: false } or
  // { unchanged: true } skips the save.
  function mutate(change) {
    const run = queue.then(async () => {
      await ensureState();
      const before = { state: copy(stateMemo), secrets: copy(secretsMemo) };
      const result = change();
      if (result.success === false || result.unchanged) return result;
      stateMemo = MG.schema.normalizeState(stateMemo);
      stateMemo.secrets = { youtubeApiKey: '' };
      if (await persist()) return result;
      stateMemo = before.state;
      secretsMemo = before.secrets;
      return { success: false, error: 'storage' };
    });
    queue = run.catch(() => {});
    return run;
  }

  async function persist() {
    const items = { [STATE_KEY]: stateMemo, [SECRETS_KEY]: secretsMemo };
    if (await MG.storage.set(items)) return true;
    // Full storage: the caches can be rebuilt, the user's filters cannot.
    await MG.storage.remove(CACHE_KEYS);
    return MG.storage.set(items);
  }

  function effectiveFor(tabId) {
    return MG.schema.effectiveFilters(stateMemo, tabId);
  }

  // === Live propagation ===

  // Pushes the new state to one tab, or to every MetaGroove tab. A tab without
  // a content script simply does not answer: it is never reloaded from here
  // (that used to stop the music), the popup offers the reload instead.
  // reason: 'filters' (the result of a scan is invalidated) or 'prefs'.
  async function broadcast(reason, tabId) {
    const ids = tabId != null ? [tabId] : (await MG.tabsQuery({
      url: ['*://*.youtube.com/*', '*://*.music.youtube.com/*', '*://*.soundcloud.com/*']
    })).map(t => t.id).filter(Boolean);
    await Promise.all(ids.map(id => MG.tabsSendMessage(id, {
      action: MG.MSG.STATE_CHANGED,
      effective: effectiveFor(id),
      prefs: stateMemo.prefs,
      reason
    })));
  }

  async function announce(result, reason = 'filters', tabId = null) {
    if (result.success && !result.unchanged) await broadcast(reason, tabId);
    return result;
  }

  // === Mutations ===

  // Filters belong to one tab. A tab without an entry is off and starts from
  // the filters used last; no other tab hears about the change.
  async function setFilters({ tabId, filters = null, enabled = null }) {
    if (tabId == null) return { success: false, error: 'tabId missing' };
    const key = String(tabId);
    const result = await mutate(() => {
      const current = effectiveFor(tabId);
      const next = {
        enabled: typeof enabled === 'boolean' ? enabled : current.enabled,
        filters: filters ? MG.schema.normalizeFilters(filters) : copy(current.filters)
      };
      // The same filters again must not reach the page: it would drop a
      // running channel search for nothing.
      if (JSON.stringify(next) === JSON.stringify(current)) return { success: true, unchanged: true, enabled: next.enabled };
      stateMemo.tabOverrides[key] = next;
      if (filters) stateMemo.global = { filters: copy(next.filters) };
      return { success: true, enabled: next.enabled };
    });
    return announce(result, 'filters', tabId);
  }

  // Only preferences the schema knows, at the depth it knows them.
  function mergeKnown(target, patch, shape) {
    for (const key of Object.keys(shape)) {
      if (!patch || !Object.prototype.hasOwnProperty.call(patch, key)) continue;
      const value = patch[key];
      if (shape[key] && typeof shape[key] === 'object') {
        if (value && typeof value === 'object') mergeKnown(target[key], value, shape[key]);
      } else if (['string', 'number', 'boolean'].includes(typeof value)) {
        target[key] = value;
      }
    }
  }

  async function setPrefs(patch) {
    const result = await mutate(() => {
      const before = JSON.stringify(stateMemo.prefs);
      mergeKnown(stateMemo.prefs, patch, MG.schema.DEFAULT_PREFS);
      return { success: true, unchanged: JSON.stringify(stateMemo.prefs) === before };
    });
    return announce(result, 'prefs');
  }

  // === Presets (named filter snapshots) ===

  function makeId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function presetSave({ id = null, name, filters = null }) {
    return mutate(() => {
      if (!name) return { success: false, error: 'name missing' };
      const existing = (id && stateMemo.presets.find(p => p.id === id)) || stateMemo.presets.find(p => p.name === name);
      if (existing) {
        existing.name = name;
        if (filters) existing.filters = MG.schema.normalizeFilters(filters);
        existing.updatedAt = Date.now();
        return { success: true, id: existing.id };
      }
      const preset = { id: makeId(), name, filters: MG.schema.normalizeFilters(filters), updatedAt: Date.now() };
      stateMemo.presets.push(preset);
      return { success: true, id: preset.id };
    });
  }

  async function presetApply({ id, tabId }) {
    await ensureState();
    const preset = stateMemo.presets.find(p => p.id === id);
    if (!preset) return { success: false, error: 'preset not found' };
    return setFilters({ tabId, filters: preset.filters, enabled: true });
  }

  function presetRename({ id, name }) {
    return mutate(() => {
      const preset = stateMemo.presets.find(p => p.id === id);
      if (!preset || !name) return { success: false, error: 'preset/name not found' };
      preset.name = name;
      preset.updatedAt = Date.now();
      return { success: true };
    });
  }

  function presetDelete({ id }) {
    return mutate(() => {
      stateMemo.presets = stateMemo.presets.filter(p => p.id !== id);
      return { success: true };
    });
  }

  // === Secrets (never broadcast, never exported unless asked) ===

  async function getSecrets() {
    await ensureState();
    return { success: true, youtubeApiKey: secretsMemo.youtubeApiKey };
  }

  function setSecrets({ youtubeApiKey }) {
    return mutate(() => {
      secretsMemo = { youtubeApiKey: String(youtubeApiKey || '').trim() };
      return { success: true };
    });
  }

  // === Snapshot for the UI ===

  async function describe(tabId) {
    await ensureState();
    return {
      success: true,
      effective: effectiveFor(tabId),
      lastFilters: stateMemo.global.filters,
      prefs: stateMemo.prefs,
      presets: stateMemo.presets
    };
  }

  // === Backup / reset ===

  // Per-tab filters belong to tabs of this session: they stay out of backups.
  async function exportData({ includeSecrets = false } = {}) {
    await ensureState();
    const state = copy(stateMemo);
    delete state.secrets;
    state.tabOverrides = {};
    if (includeSecrets) state.secrets = copy(secretsMemo);
    return { success: true, data: { metagrooveBackup: 3, exportedAt: Date.now(), state } };
  }

  // A backup without an API key leaves the current key alone.
  async function importData(data) {
    if (!data || typeof data !== 'object') return { success: false, error: 'Invalid data' };
    let imported;
    if (data.metagrooveBackup === 3 && data.state && data.state.global && typeof data.state.global === 'object') {
      imported = MG.schema.normalizeState(data.state);
    } else if (data.metagrooveBackup === 2) {
      // v2 backup: the raw keys ride along at the top level.
      imported = MG.schema.migrate(data, {});
    } else {
      return { success: false, error: 'No MetaGroove backup found' };
    }
    const result = await mutate(() => {
      if (imported.secrets.youtubeApiKey) secretsMemo = { youtubeApiKey: imported.secrets.youtubeApiKey };
      stateMemo = imported;
      stateMemo.tabOverrides = {};
      return { success: true };
    });
    return announce(result);
  }

  async function resetAll() {
    const result = await mutate(() => {
      stateMemo = MG.schema.defaultState();
      secretsMemo = { youtubeApiKey: '' };
      return { success: true };
    });
    if (result.success) await MG.storage.remove([...V2_KEYS, ...CACHE_KEYS]);
    return announce(result);
  }

  // === Tab lifecycle ===

  function onTabRemoved(tabId) {
    return mutate(() => {
      if (!stateMemo.tabOverrides[String(tabId)]) return { success: true, unchanged: true };
      delete stateMemo.tabOverrides[String(tabId)];
      return { success: true };
    });
  }

  // A link opened in a new tab carries the filters of the tab it came from.
  // Browsers also name an opener for an empty new tab, a bookmark or a typed
  // address: an empty tab is left out here, the others when their page says
  // it was not reached from a link (confirmChild).
  function onTabCreated(tab) {
    const address = tab.pendingUrl || tab.url || '';
    if (!tab.openerTabId || !tab.id || !/^(https?:|about:blank$|$)/.test(address)) {
      return Promise.resolve({ success: true, unchanged: true });
    }
    return mutate(() => {
      const opener = stateMemo.tabOverrides[String(tab.openerTabId)];
      if (!opener || !opener.enabled || opener.pending) return { success: true, unchanged: true };
      stateMemo.tabOverrides[String(tab.id)] = { ...copy(opener), pending: true };
      return { success: true };
    });
  }

  // The first page of a tab says whether a link of a supported site led there.
  function confirmChild(tabId, fromLink) {
    return mutate(() => {
      const entry = stateMemo.tabOverrides[String(tabId)];
      if (!entry || !entry.pending) return { success: true, unchanged: true };
      if (fromLink) delete entry.pending;
      else delete stateMemo.tabOverrides[String(tabId)];
      return { success: true };
    });
  }

  // Chrome can swap a tab for another one with a new id (discarded tabs).
  function onTabReplaced(newId, oldId) {
    return mutate(() => {
      const entry = stateMemo.tabOverrides[String(oldId)];
      if (!entry) return { success: true, unchanged: true };
      stateMemo.tabOverrides[String(newId)] = entry;
      delete stateMemo.tabOverrides[String(oldId)];
      return { success: true };
    });
  }

  // Tab ids start over with the browser: last session's overrides would land
  // on unrelated tabs.
  function onBrowserStart() {
    return mutate(() => {
      if (!Object.keys(stateMemo.tabOverrides).length) return { success: true, unchanged: true };
      stateMemo.tabOverrides = {};
      return { success: true };
    });
  }

  // Keyboard shortcut: this tab on or off.
  async function toggleEnabled(tabId) {
    await ensureState();
    return setFilters({ tabId, enabled: !effectiveFor(tabId).enabled });
  }

  MG.store = {
    ensureState,
    effectiveFor,
    describe,
    setFilters,
    setPrefs,
    presetSave,
    presetApply,
    presetRename,
    presetDelete,
    getSecrets,
    setSecrets,
    exportData,
    importData,
    resetAll,
    onTabRemoved,
    onTabCreated,
    onTabReplaced,
    confirmChild,
    onBrowserStart,
    toggleEnabled,
    get state() { return stateMemo; }
  };

})();
