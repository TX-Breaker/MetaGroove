// MetaGroove settings schema v3. One storage key
// holds everything, and every preference has exactly one source of truth.
//
//   { schema, global: { filters }, tabOverrides: { <tabId>: { enabled, filters } },
//     presets: [ { id, name, filters, updatedAt } ], prefs, secrets }
//
// Filters act only in the tabs listed in tabOverrides: the ones where the user
// turned them on, and the tabs opened from those by a link. global.filters is
// the set used last; it is what the next "turn on" starts from and never
// filters anything by itself.
//
// `null` means "unbounded": year.max null = the current year evaluated at
// filter time (never a year frozen at startup), duration.maxSec null = no cap.
// migrate(raw) — the v2 → v3 conversion — is added with the store (phase 2).

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const STATE_KEY = 'metagroove_state_v3';
  const SCHEMA_VERSION = 3;

  const DEFAULT_PREFS = Object.freeze({
    theme: 'auto',
    platforms: { youtube: true, soundcloud: true, youtubeMusic: false },
    showYearBadge: true,
    // YouTube searches are asked inside the chosen years (content/yt/period.js).
    searchInYears: true,
    showStatusBadge: true,
    statusBadgeCorner: 'br',                          // br | bl | tr | tl
    filterSidebar: true,                              // ex filterRecommendations
    // The Subscriptions page is about what is new: the years leave it alone.
    keepSubscriptions: true,
    // Red bar on videos already watched (content/yt/watched.js).
    markWatched: true,
    exploration: { enabled: true, panelOpen: false, autoSelectRelatedChip: true },
    channelScan: { defaultMode: 'ask' },              // ask | progressive | full | index
    autoPickSortOrder: true,
    // Page cleanup: whole sections of the platform hidden by CSS, independent
    // of the filters (no counts, no "show hidden"); off while paused.
    cleanup: { hideShorts: false, hideReposts: false },
    // YouTube playback: fetch the video streams as another client would
    // (content/yt/spoof-streams.js). Options page only.
    spoofStreams: { enabled: false, client: 'ANDROID_VR' },
    debugLogs: false,
    onboardingDone: false
  });

  const BADGE_CORNERS = ['br', 'bl', 'tr', 'tl'];
  const SCAN_MODES = ['ask', 'progressive', 'full', 'index'];
  const THEMES = ['auto', 'light', 'dark'];
  const SPOOF_CLIENTS = ['ANDROID_VR', 'VISIONOS'];

  // The earliest year a filter can mean: YouTube opened in 2005, so no upload
  // (and no date MetaGroove can read) comes before it.
  const YEAR_FLOOR = 2005;

  const DEFAULT_FILTERS = Object.freeze({
    year:             { enabled: false, min: 2010, max: null, includeUnknown: false },
    duration:         { enabled: false, minSec: 0, maxSec: null },
    include:          { enabled: false, terms: [] },
    exclude:          { enabled: false, terms: [] },
    alwaysShowChannels: { enabled: false, channels: [] },
    hashtags:         { enabled: false, tags: [], match: 'any' },
    // What is not a finished video: live now, not started yet, endless mixes.
    kinds:            { enabled: false, live: true, upcoming: true, mixes: true }
  });

  function defaultState() {
    return {
      schema: SCHEMA_VERSION,
      global: { filters: cloneFilters(DEFAULT_FILTERS) },
      tabOverrides: {},
      presets: [],
      prefs: clone(DEFAULT_PREFS),
      secrets: { youtubeApiKey: '' },
      migratedFrom: 0
    };
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function cloneFilters(filters) {
    return clone(filters || DEFAULT_FILTERS);
  }

  // Comma strings and arrays alike become a normalized lowercase array.
  function normalizeTermList(value) {
    if (Array.isArray(value)) {
      return value.map(t => String(t).trim().toLowerCase()).filter(Boolean);
    }
    return String(value || '')
      .toLowerCase()
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
  }

  // Coerces any partial or legacy-shaped filters object into the canonical v3
  // shape. Unknown keys are dropped; missing numbers fall back to unbounded.
  function normalizeFilters(raw) {
    const f = raw && typeof raw === 'object' ? raw : {};
    const bool = (v, fallback = false) => typeof v === 'boolean' ? v : fallback;
    // Accepts numbers spelled as strings ("2005" from a hand-edited backup);
    // anything else that is not a finite number means "unset".
    const num = (v) => {
      if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const tags = normalizeTermList(f.hashtags && f.hashtags.tags)
      .map(t => t.replace(/^#+/, ''))
      .filter(Boolean);   // stored without '#': track hashtags never carry it
    return {
      year: {
        enabled: bool(f.year && f.year.enabled),
        min: num(f.year && f.year.min) ?? DEFAULT_FILTERS.year.min,
        max: f.year && f.year.max === undefined ? null : num(f.year && f.year.max),
        includeUnknown: bool(f.year && f.year.includeUnknown)
      },
      duration: {
        enabled: bool(f.duration && f.duration.enabled),
        minSec: num(f.duration && f.duration.minSec) ?? 0,
        maxSec: num(f.duration && f.duration.maxSec)
      },
      include: {
        enabled: bool(f.include && f.include.enabled),
        terms: normalizeTermList(f.include && f.include.terms)
      },
      exclude: {
        enabled: bool(f.exclude && f.exclude.enabled),
        terms: normalizeTermList(f.exclude && f.exclude.terms)
      },
      alwaysShowChannels: {
        enabled: bool(f.alwaysShowChannels && f.alwaysShowChannels.enabled),
        channels: normalizeTermList(f.alwaysShowChannels && f.alwaysShowChannels.channels)
      },
      hashtags: {
        enabled: bool(f.hashtags && f.hashtags.enabled),
        tags,
        match: (f.hashtags && f.hashtags.match) === 'all' ? 'all' : 'any'
      },
      kinds: {
        enabled: bool(f.kinds && f.kinds.enabled),
        live: bool(f.kinds && f.kinds.live, true),
        upcoming: bool(f.kinds && f.kinds.upcoming, true),
        mixes: bool(f.kinds && f.kinds.mixes, true)
      }
    };
  }

  // Fills every missing field of a (possibly hand-edited or partially loaded)
  // v3 state with defaults, without discarding what is there.
  function normalizeState(raw) {
    const state = raw && typeof raw === 'object' ? raw : {};
    const out = defaultState();
    if (state.schema !== SCHEMA_VERSION) out.migratedFrom = state.migratedFrom || 0;

    if (state.global && typeof state.global === 'object') {
      out.global = { filters: normalizeFilters(state.global.filters) };
    }
    if (state.tabOverrides && typeof state.tabOverrides === 'object') {
      for (const [tabId, override] of Object.entries(state.tabOverrides)) {
        if (!override || typeof override !== 'object') continue;
        out.tabOverrides[tabId] = {
          enabled: typeof override.enabled === 'boolean' ? override.enabled : true,
          filters: normalizeFilters(override.filters)
        };
        // A child tab still waiting for its page to say it came from a link.
        if (override.pending === true) out.tabOverrides[tabId].pending = true;
      }
    }
    if (Array.isArray(state.presets)) {
      out.presets = state.presets
        .filter(p => p && typeof p === 'object' && p.name)
        .map(p => ({
          id: String(p.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
          name: String(p.name),
          filters: normalizeFilters(p.filters),
          updatedAt: Number(p.updatedAt) || 0
        }));
    }
    if (state.prefs && typeof state.prefs === 'object') {
      const prefs = { ...out.prefs, ...state.prefs };
      prefs.platforms = { ...out.prefs.platforms, ...(state.prefs.platforms || {}) };
      prefs.exploration = { ...out.prefs.exploration, ...(state.prefs.exploration || {}) };
      prefs.channelScan = { ...out.prefs.channelScan, ...(state.prefs.channelScan || {}) };
      prefs.cleanup = { ...out.prefs.cleanup, ...(state.prefs.cleanup || {}) };
      prefs.spoofStreams = { ...out.prefs.spoofStreams, ...(state.prefs.spoofStreams || {}) };
      prefs.cleanup.hideShorts = prefs.cleanup.hideShorts === true;
      prefs.cleanup.hideReposts = prefs.cleanup.hideReposts === true;
      prefs.spoofStreams.enabled = prefs.spoofStreams.enabled === true;
      prefs.searchInYears = prefs.searchInYears !== false;
      prefs.keepSubscriptions = prefs.keepSubscriptions !== false;
      prefs.markWatched = prefs.markWatched !== false;
      if (!SPOOF_CLIENTS.includes(prefs.spoofStreams.client)) prefs.spoofStreams.client = DEFAULT_PREFS.spoofStreams.client;
      if (!BADGE_CORNERS.includes(prefs.statusBadgeCorner)) prefs.statusBadgeCorner = DEFAULT_PREFS.statusBadgeCorner;
      if (!SCAN_MODES.includes(prefs.channelScan.defaultMode)) prefs.channelScan.defaultMode = DEFAULT_PREFS.channelScan.defaultMode;
      if (!THEMES.includes(prefs.theme)) prefs.theme = DEFAULT_PREFS.theme;
      out.prefs = prefs;
    }
    if (state.secrets && typeof state.secrets === 'object') {
      out.secrets = { youtubeApiKey: String(state.secrets.youtubeApiKey || '') };
    }
    if (typeof state.migratedFrom === 'number') out.migratedFrom = state.migratedFrom;
    return out;
  }

  // The single resolution rule: a tab filters with its own entry; every other
  // tab is off. It still gets the filters used last, so they can be offered.
  function effectiveFilters(state, tabId) {
    const override = tabId != null ? state.tabOverrides && state.tabOverrides[String(tabId)] : null;
    if (override) return { enabled: override.enabled && !override.pending, filters: override.filters };
    return { enabled: false, filters: state.global.filters };
  }

  // v3 shape of "is anything actually filtering" (allowlist never hides).
  function hasActiveFilters(filters) {
    if (!filters) return false;
    return !!(filters.year?.enabled || filters.duration?.enabled ||
              filters.include?.enabled || filters.exclude?.enabled ||
              filters.hashtags?.enabled || filters.kinds?.enabled);
  }

  // === v2 → v3 migration ===

  const LEGACY_LOAD_MODES = { lazy: 'progressive', eager: 'full', index: 'index' };

  // v2 filter objects (comma strings, 1800 slider ceiling, current-year max
  // frozen at startup) → canonical v3. `null` replaces both "up to today"
  // spellings so the current year is always computed at evaluation time.
  function migrateFilters(legacy, now) {
    const f = legacy && typeof legacy === 'object' ? legacy : {};
    const year = f.year || {};
    const duration = f.duration || {};
    const genre = f.genre || {};
    const blacklist = f.blacklist || {};
    const whitelist = f.whitelistChannels || {};
    const hashtags = f.hashtags || {};
    return normalizeFilters({
      year: {
        enabled: year.enabled === true,
        min: Number.isFinite(year.min) ? year.min : DEFAULT_FILTERS.year.min,
        max: year.max === undefined || year.max === null || year.max >= now.getFullYear()
          ? null : year.max,
        includeUnknown: year.showUnknownYear === true
      },
      duration: {
        enabled: duration.enabled === true,
        minSec: Number.isFinite(duration.min) ? duration.min : 0,
        maxSec: duration.max === 1800 || duration.max === undefined || duration.max === null
          ? null : duration.max
      },
      include: { enabled: genre.enabled === true, terms: normalizeTermList(genre.value) },
      exclude: { enabled: blacklist.enabled === true, terms: normalizeTermList(blacklist.keywords) },
      alwaysShowChannels: { enabled: whitelist.enabled === true, channels: normalizeTermList(whitelist.channels) },
      hashtags: { enabled: hashtags.enabled === true, tags: normalizeTermList(hashtags.tags), match: hashtags.matchMode }
    });
  }

  // Pure v2 → v3 conversion. `raw` is a storage.local snapshot of the v2 keys;
  // `openTabIds` decides which per-tab settings survive as overrides. Leaves
  // every question of *writing* to the caller (the store).
  const V2_KEYS = [
    'metagroove_tab_settings', 'metagroove_default_settings', 'metagroove_presets',
    'metagroove_options', 'metagroove_platforms', 'metagroove_theme',
    'metagroove_exploration_collapsed', 'metagroove_youtube_api_key'
  ];

  function migrate(raw, { now = new Date(), openTabIds = [] } = {}) {
    const snap = raw && typeof raw === 'object' ? raw : {};
    // A fresh install has nothing to migrate: it gets the v3 defaults, not the
    // v2 behaviour kept for upgraders (auto-scroll on every channel).
    if (!V2_KEYS.some(key => key in snap)) return defaultState();
    const options = snap.metagroove_options || {};
    const platforms = { ...DEFAULT_PREFS.platforms };
    const legacyPlatforms = snap.metagroove_platforms || {};
    // v2 spelled the music platform youtube_music and defaulted it to false.
    platforms.youtube = legacyPlatforms.youtube === undefined ? true : legacyPlatforms.youtube === true;
    platforms.soundcloud = legacyPlatforms.soundcloud === undefined ? true : legacyPlatforms.soundcloud === true;
    platforms.youtubeMusic = legacyPlatforms.youtube_music === true;

    const syncFilters = options.syncFilters !== false;
    const legacyDefault = snap.metagroove_default_settings || null;

    const state = defaultState();
    state.migratedFrom = 2;

    state.global = { filters: migrateFilters(legacyDefault && legacyDefault.filters, now) };

    // With sync on (the v2 default) the per-tab map was ignored, so none of it
    // survives; with sync off the still-open tabs keep their filters.
    if (!syncFilters) {
      const openIds = new Set(openTabIds.map(String));
      const perTab = snap.metagroove_tab_settings || {};
      for (const [tabId, saved] of Object.entries(perTab)) {
        if (!openIds.has(String(tabId))) continue;
        state.tabOverrides[String(tabId)] = {
          enabled: saved ? saved.enabled !== false : true,
          filters: migrateFilters(saved && saved.filters, now)
        };
      }
    }

    const legacyFilters = (legacyDefault && legacyDefault.filters) || {};
    state.prefs = {
      ...state.prefs,
      theme: snap.metagroove_theme || 'auto',
      platforms,
      // The options-page showVerifiedYear toggle was dead; the live one was the
      // per-state option read by the content scripts.
      showYearBadge: (legacyDefault && legacyDefault.options && legacyDefault.options.showVerifiedYear) !== false,
      showStatusBadge: options.showStatusBadge !== false,
      filterSidebar: options.filterRecommendations !== false,
      exploration: {
        ...state.prefs.exploration,
        enabled: options.explorationMode !== false &&
                 legacyFilters.explorationMode?.enabled !== false,
        panelOpen: snap.metagroove_exploration_collapsed === false
      },
      // v2 always auto-picked the sorting tab; there was no setting.
      autoPickSortOrder: true,
      debugLogs: options.debugLogs === true,
      channelScan: {
        defaultMode: LEGACY_LOAD_MODES[(legacyDefault && legacyDefault.loadMode)] || 'full'
      }
    };

    state.secrets = { youtubeApiKey: String(snap.metagroove_youtube_api_key || '') };

    const legacyPresets = snap.metagroove_presets || {};
    state.presets = Object.entries(legacyPresets).map(([name, saved]) => ({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name: String(name),
      filters: migrateFilters(saved && saved.filters, now),
      updatedAt: now.getTime()
    }));

    return normalizeState(state);
  }

  MG.schema = {
    STATE_KEY,
    SCHEMA_VERSION,
    DEFAULT_PREFS,
    DEFAULT_FILTERS,
    YEAR_FLOOR,
    BADGE_CORNERS,
    SCAN_MODES,
    SPOOF_CLIENTS,
    defaultState,
    normalizeTermList,
    normalizeFilters,
    normalizeState,
    effectiveFilters,
    hasActiveFilters,
    migrate,
    migrateFilters
  };

})();
