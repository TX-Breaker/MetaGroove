// MetaGroove YouTube verdict cache. A verdict is the filtering decision for a
// videoId: { filtered, ruleId, detail, otherFiltered, year, yearMin, yearMax }. It survives
// YouTube's node recycling so re-rendered cards skip extraction, and it is
// persisted per channel so a reload — e.g. to recover pruned cards —
// re-filters a 10k-video channel instantly. Entries are bound to a fingerprint
// of the active filters and expire after 48 hours.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createVerdicts = function (ctx) {

  const VERDICT_STORE_KEY = 'metagroove_yt_verdicts';
  // Bumped when the packed shape changes: older entries are ignored.
  const FORMAT = 2;
  const VERDICT_TTL_MS = 48 * 60 * 60 * 1000;
  const MAX_STORED_CHANNELS = 3;
  const MAX_VERDICTS = 30000;
  const PERSIST_EVERY = 200;

  const map = new Map();
  let persistedDirty = 0;
  let unsaved = false;
  let fingerprint = '';
  let channelKey = null;

  function computeFingerprint() {
    return JSON.stringify(ctx.getEffective()?.filters || {});
  }

  function remember(videoId, verdict) {
    if (map.size >= MAX_VERDICTS) {
      // Drop the oldest fifth (Map preserves insertion order).
      let dropped = 0;
      for (const key of map.keys()) {
        map.delete(key);
        if (++dropped >= MAX_VERDICTS / 5) break;
      }
    }
    map.set(videoId, verdict);
    unsaved = true;

    if (++persistedDirty >= PERSIST_EVERY) {
      persistedDirty = 0;
      saveFor(channelKey);
    }
  }

  // Format: videoId -> [filtered, year, otherFiltered, rule, detail, yearMin,
  // yearMax]; rule and detail are indexes into the entry's word list `w` (a
  // channel repeats a handful of reasons thousands of times). "Why hidden",
  // the year strip and the red labels all read these after a reload, so the
  // whole verdict is kept, not only its outcome. otherFiltered records what
  // every rule except the year decided, so the exact-year resolver can revisit
  // the year rule alone without re-extracting the card.
  async function loadFor(explicitKey) {
    const key = explicitKey !== undefined ? explicitKey : channelKey;
    if (!key) return;
    try {
      const result = await MG.storage.get(VERDICT_STORE_KEY);
      const store = result[VERDICT_STORE_KEY] || {};
      const entry = store[key];
      if (!entry || entry.f !== FORMAT || channelKey !== key) return;
      if (Date.now() - entry.ts > VERDICT_TTL_MS || entry.fp !== fingerprint) return;

      const word = (i) => (i ? entry.w[i - 1] : null);
      for (const [videoId, p] of Object.entries(entry.v)) {
        if (map.has(videoId)) continue;   // judged while storage was read
        map.set(videoId, {
          filtered: p[0] === 1,
          year: p[1] || null,
          otherFiltered: p[2] === 1,
          ruleId: word(p[3]),
          detail: word(p[4]),
          yearMin: p[5] || null,
          yearMax: p[6] || null
        });
      }
      ctx.log(`verdict cache: restored ${map.size} verdicts for ${key}`);
    } catch (e) {
      ctx.log('verdict cache: load failed', e.message);
    }
  }

  async function saveFor(explicitKey) {
    const key = explicitKey !== undefined ? explicitKey : channelKey;
    if (!key || map.size === 0 || !unsaved) return;
    // Packed before the first await: on a navigation the caller empties the
    // map right after this call.
    const packed = {};
    const words = [];
    const index = (text) => {
      if (!text) return 0;
      let i = words.indexOf(text);
      if (i < 0) i = words.push(text) - 1;
      return i + 1;
    };
    for (const [videoId, v] of map) {
      packed[videoId] = [
        v.filtered ? 1 : 0, v.year || 0, v.otherFiltered ? 1 : 0,
        index(v.ruleId), index(v.detail), v.yearMin || 0, v.yearMax || 0
      ];
    }
    const entry = { f: FORMAT, ts: Date.now(), fp: fingerprint, w: words, v: packed };
    unsaved = false;
    try {
      const result = await MG.storage.get(VERDICT_STORE_KEY);
      const store = result[VERDICT_STORE_KEY] || {};
      store[key] = entry;

      // Keep only the most recent channels and drop expired entries.
      const entries = Object.entries(store)
        .filter(([, e]) => Date.now() - e.ts <= VERDICT_TTL_MS)
        .sort((a, b) => b[1].ts - a[1].ts)
        .slice(0, MAX_STORED_CHANNELS);
      await MG.storage.set({ [VERDICT_STORE_KEY]: Object.fromEntries(entries) });
      ctx.log(`verdict cache: saved ${Object.keys(packed).length} verdicts for ${key}`);
    } catch (e) {
      ctx.log('verdict cache: save failed', e.message);
    }
  }

  // YouTube is a single-page app; verdicts are keyed per channel on disk.
  function currentChannelKey() {
    const m = location.pathname.match(/^\/(@[^/]+|channel\/[^/]+)/);
    return m ? m[1] : null;
  }

  return {
    map,
    remember,
    computeFingerprint,
    loadFor,
    saveFor,
    currentChannelKey,
    touch: () => { unsaved = true; },   // a verdict changed in place
    clear: () => { map.clear(); unsaved = false; },
    resetDirty: () => { persistedDirty = 0; },
    refreshFingerprint: () => { fingerprint = computeFingerprint(); },
    get fingerprint() { return fingerprint; },
    get channelKey() { return channelKey; },
    set channelKey(key) { channelKey = key; }
  };

};
