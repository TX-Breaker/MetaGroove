// MetaGroove shared core — loaded after the other shared modules (see the js
// arrays in manifest.json). Adds the unified filter engine and multilingual
// date/duration parsers to globalThis.MG; the storage/messaging wrappers live
// in shared/platform.js and shared/messages.js.

'use strict';

globalThis.MG = globalThis.MG || {};

Object.assign(globalThis.MG, (() => {

  // === Platform toggle check (single source: prefs.platforms in the v3 state;
  // the legacy metagroove_platforms key is only read by the migration) ===

  async function isPlatformEnabled(platformKey) {
    const result = await MG.storage.get(MG.schema.STATE_KEY);
    const prefs = result[MG.schema.STATE_KEY]?.prefs;
    const platforms = prefs?.platforms || MG.schema.DEFAULT_PREFS.platforms;
    return platforms[platformKey] === true;
  }

  // Console logger gated by the "debug logs" option (options page).
  function makeLogger(prefix, enabled) {
    if (!enabled) return () => {};
    return (...args) => console.log(`[${prefix}]`, ...args);
  }

  // === Date parsing (multilingual) ===
  //
  // Relative labels ("3 years ago", "2 sett. fa") are *floored* by the
  // platform: "12 years ago" means the upload happened somewhere between 12
  // and 13 years ago, which straddles two calendar years. Parsing it to a
  // single year (currentYear - 12) is wrong for roughly the share of the year
  // that has already elapsed — measured on youtube.com in September 2026, 9 of
  // 12 sampled videos came out one year too late. Every parser below therefore
  // returns a *range* of candidate years; callers decide how to use it.

  // === Labels in every language ===
  // YouTube writes these labels with the same locale data (CLDR) the browser
  // carries in Intl.RelativeTimeFormat. So the forms are generated instead of
  // listed: format "3 years ago" in the page's language, take the number out,
  // and what is left ("vor … Jahren", "… 年前") recognises the label.

  const TEMPLATE_UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'];
  // Covers every plural form: one, two, few, many (Slavic, Arabic) and other.
  const TEMPLATE_AMOUNTS = [1, 2, 3, 5, 8, 11, 21, 22, 100];
  const templateCache = new Map();

  // Arabic, Persian and Indic digits to ASCII; odd spaces and direction marks out.
  function plainLabel(text) {
    return String(text).toLowerCase()
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[\u0966-\u096f]/g, d => String(d.charCodeAt(0) - 0x0966))
      .replace(/[\u09e6-\u09ef]/g, d => String(d.charCodeAt(0) - 0x09e6))
      .replace(/\s+/g, ' ')
      .trim();
  }

  // { numbered: [{ before, after, unit }], whole: Map(label -> { unit, amount }) }
  function labelTemplates(lang) {
    if (templateCache.has(lang)) return templateCache.get(lang);
    const numbered = new Map();
    const whole = new Map();
    for (const style of ['long', 'short', 'narrow']) {
      let formatter;
      try { formatter = new Intl.RelativeTimeFormat(lang, { style, numeric: 'always' }); } catch (e) { continue; }
      for (const unit of TEMPLATE_UNITS) {
        for (const amount of TEMPLATE_AMOUNTS) {
          const label = plainLabel(formatter.format(-amount, unit));
          const at = label.indexOf(String(amount));
          if (at < 0) { whole.set(label, { unit, amount }); continue; }   // Arabic "two months ago" is one word
          const before = label.slice(0, at).trim();
          const after = label.slice(at + String(amount).length).trim();
          const key = `${before}|${after}`;
          if ((before || after) && !numbered.has(key)) numbered.set(key, { before, after, unit });
        }
      }
    }
    // Longest first: "… months ago" before "… m ago".
    const templates = {
      numbered: [...numbered.values()].sort((a, b) => (b.before.length + b.after.length) - (a.before.length + a.after.length)),
      whole
    };
    templateCache.set(lang, templates);
    return templates;
  }

  const LETTER = /[\p{L}\p{N}]/u;
  // Languages written without spaces: no word boundary to look for.
  const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

  // Labels the platforms write with a word for "one".
  const WORD_LABELS = new Map([
    ['un anno fa', { unit: 'year', amount: 1 }], ['un mese fa', { unit: 'month', amount: 1 }],
    ['a year ago', { unit: 'year', amount: 1 }], ['a month ago', { unit: 'month', amount: 1 }],
    ['rok temu', { unit: 'year', amount: 1 }], ['miesiąc temu', { unit: 'month', amount: 1 }]
  ]);

  function pageLanguages() {
    const langs = [];
    try { langs.push(document.documentElement.lang); } catch (e) { /* no document */ }
    try { langs.push(navigator.language); } catch (e) { /* no navigator */ }
    langs.push('en');
    return [...new Set(langs.filter(Boolean))];
  }

  // { unit, amount } of a relative date label ("3 years ago", "Streamed 2
  // weeks ago"), or null. Never a guess: a number needs the words around it.
  function relativeLabel(text, lang) {
    if (!text) return null;
    const label = plainLabel(text);
    if (label.length > 80) return null;   // a label, not a paragraph
    if (WORD_LABELS.has(label)) return WORD_LABELS.get(label);
    for (const language of lang ? [lang] : pageLanguages()) {
      const templates = labelTemplates(language);
      if (templates.whole.has(label)) return templates.whole.get(label);
      for (const match of label.matchAll(/\d+/g)) {
        const left = label.slice(0, match.index).trimEnd();
        const right = label.slice(match.index + match[0].length).trimStart();
        for (const { before, after, unit } of templates.numbered) {
          if (!left.endsWith(before) || !right.startsWith(after)) continue;
          const prev = left[left.length - before.length - 1];
          const next = right[after.length];
          if (before && prev && LETTER.test(prev) && !UNSPACED.test(prev)) continue;
          if (after && next && LETTER.test(next) && !UNSPACED.test(next)) continue;
          return { unit, amount: parseInt(match[0], 10) };
        }
      }
    }
    return listedLabel(label);
  }

  // The abbreviations YouTube and SoundCloud use beyond the locale data.
  function listedLabel(label) {
    if (MARKER.test(label)) {
      for (const [, amount, token] of label.matchAll(/(\d+)\s*([a-zà-ÿ]+)\.?/g)) {
        const unit = UNIT_LOOKUP.get(token);
        if (unit) return { unit, amount: parseInt(amount, 10) };
      }
    }
    // Compact labels ("15y ago", "vor 15 J."). The one-letter units only
    // count right next to the relative marker: "1.2M views" is not a date.
    const compact = label.match(/(\d+)\s*([a-z]{1,3})\.?\s+ago\b/) ||
                    label.match(/\bvor\s+(\d+)\s*([a-z]{1,3})\b/);
    if (compact && COMPACT_UNITS[compact[2]]) {
      return { unit: COMPACT_UNITS[compact[2]], amount: parseInt(compact[1], 10) };
    }
    return null;
  }

  const MARKER = /(^|[^\p{L}])(ago|fa|vor|hace|il y a|atrás|há)(?![\p{L}])/u;

  function hasRelativeDate(text) {
    return relativeLabel(text) !== null;
  }

  // Unit token -> canonical unit. YouTube abbreviates in several locales
  // ("3 gg fa", "2 sett. fa", "8 h fa"), which the v1 patterns never matched.
  const UNIT_TOKENS = {
    year: ['year', 'years', 'yr', 'yrs', 'anno', 'anni', 'ann', 'año', 'años', 'ano', 'anos', 'an', 'ans', 'jahr', 'jahre', 'god', 'godine', 'lat', 'lata'],
    month: ['month', 'months', 'mo', 'mese', 'mesi', 'mes', 'meses', 'monat', 'monate', 'mois', 'mies'],
    week: ['week', 'weeks', 'wk', 'wks', 'settimana', 'settimane', 'sett', 'set', 'semana', 'semanas', 'woche', 'wochen', 'semaine', 'semaines'],
    day: ['day', 'days', 'giorno', 'giorni', 'gg', 'gior', 'dia', 'dias', 'día', 'días', 'tag', 'tage', 'jour', 'jours'],
    hour: ['hour', 'hours', 'hr', 'hrs', 'ora', 'ore', 'h', 'hora', 'horas', 'stunde', 'stunden', 'heure', 'heures'],
    minute: ['minute', 'minutes', 'min', 'mins', 'minuto', 'minuti', 'minutos', 'minute', 'minuten'],
    second: ['second', 'seconds', 'sec', 'secs', 'secondo', 'secondi', 'segundo', 'segundos', 'sekunde']
  };

  // YouTube's compact format (en "15y ago", "3w ago"; de "vor 15 J.").
  const COMPACT_UNITS = {
    y: 'year', j: 'year',
    mo: 'month', mon: 'month',
    w: 'week', wo: 'week',
    d: 'day', t: 'day',
    h: 'hour', std: 'hour',
    m: 'minute', min: 'minute',
    s: 'second'
  };

  const UNIT_LOOKUP = (() => {
    const map = new Map();
    for (const [unit, tokens] of Object.entries(UNIT_TOKENS)) {
      for (const token of tokens) map.set(token, unit);
    }
    return map;
  })();

  function shiftDate(date, unit, amount) {
    const d = new Date(date.getTime());
    switch (unit) {
      case 'year': d.setFullYear(d.getFullYear() - amount); break;
      case 'month': d.setMonth(d.getMonth() - amount); break;
      case 'week': d.setDate(d.getDate() - amount * 7); break;
      case 'day': d.setDate(d.getDate() - amount); break;
      case 'hour': d.setHours(d.getHours() - amount); break;
      case 'minute': d.setMinutes(d.getMinutes() - amount); break;
      case 'second': d.setSeconds(d.getSeconds() - amount); break;
    }
    return d;
  }

  // Returns { min, max, exact } — the candidate calendar years for `text` —
  // or null when no date could be read at all.
  function parseYearRange(text, now, lang) {
    if (!text) return null;
    const lower = String(text).toLowerCase();
    const reference = now || new Date();

    // An explicit 4-digit year wins: it is unambiguous.
    const absolute = lower.match(/\b(19[5-9]\d|20[0-4]\d)\b/);
    if (absolute) {
      const year = parseInt(absolute[1], 10);
      return { min: year, max: year, exact: true };
    }

    return relativeYearRange(text, reference, lang);
  }

  // The same, from a relative label only: a four-digit number in a title
  // ("Best of 2012") is not an upload date.
  function relativeYearRange(text, now, lang) {
    const found = relativeLabel(text, lang);
    return found ? relativeRange(now || new Date(), found.unit, found.amount) : null;
  }

  // Labels are floored, so the upload lies in [now-(n+1)unit, now-n·unit].
  function relativeRange(reference, unit, amount) {
    const latest = shiftDate(reference, unit, amount);
    const earliest = shiftDate(reference, unit, amount + 1);
    const min = earliest.getFullYear();
    const max = latest.getFullYear();
    return { min, max, exact: min === max };
  }

  // Back-compatible single-year reading: the most recent candidate year.
  // Prefer parseYearRange wherever the answer feeds a filter decision.
  function parseYearFromText(text) {
    const range = parseYearRange(text);
    return range ? range.max : null;
  }

  // "1:23:45" / "12:34" → seconds, or null. A colon is required: view counts
  // like "206K" used to parse as 206 seconds through the generic fallbacks.
  function parseDuration(timeString) {
    if (!timeString) return null;
    const trimmed = String(timeString).trim();
    if (!/^\d{1,3}(:[0-5]?\d){1,2}$/.test(trimmed)) return null;
    const parts = trimmed.split(':').map(s => parseInt(s, 10));
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return parts[0] * 60 + parts[1];
  }

  function parseTermList(value) {
    return (value || '')
      .toLowerCase()
      .split(',')
      .map(term => term.trim())
      .filter(Boolean);
  }

  // === Unified filter engine ===
  //
  // data: { title, channel, year, duration, hashtags? }
  //   - title/channel: lowercase strings ('' when unknown)
  //   - year: number | null
  //   - duration: seconds | null (0 also treated as unknown)
  //   - hashtags: lowercase string[] — only platforms that support them (SoundCloud)
  //
  // Normalises the two ways a caller can report a year: an exact number
  // (SoundCloud <time datetime>, resolved YouTube dates) or a { min, max }
  // range read from a floored relative label.
  function yearCandidates(data) {
    const range = data.yearRange;
    if (range && Number.isFinite(range.min) && Number.isFinite(range.max)) return range;
    if (data.year !== null && data.year !== undefined) return { min: data.year, max: data.year };
    return null;
  }

  // Returns true when the item must be hidden.
  function shouldBeFiltered(data, settings) {
    if (!settings || !settings.enabled || !settings.filters) return false;

    const { filters } = settings;
    const title = (data.title || '').toLowerCase();
    const channel = (data.channel || '').toLowerCase();
    const searchableText = `${title} ${channel}`;

    // Allowed channels bypass every other filter.
    if (filters.whitelistChannels?.enabled && filters.whitelistChannels.channels) {
      const allowed = parseTermList(filters.whitelistChannels.channels);
      if (allowed.length > 0 && allowed.some(term => channel.includes(term))) {
        return false;
      }
    }

    // Year range (strict: unknown year hidden unless showUnknownYear).
    // An item whose year is only known approximately ("12 years ago" → 2013
    // or 2014) is kept whenever *any* candidate year falls in range, so a
    // narrow era filter never silently drops half of the wanted years.
    if (filters.year?.enabled) {
      const candidates = yearCandidates(data);
      if (candidates) {
        const minYear = filters.year.min || MG.schema.YEAR_FLOOR;
        const maxYear = filters.year.max || 2030;
        if (candidates.max < minYear || candidates.min > maxYear) return true;
      } else if (filters.year.showUnknownYear !== true) {
        return true;
      }
    }

    // Duration range (unknown duration always shown).
    if (filters.duration?.enabled && data.duration !== null && data.duration !== undefined && data.duration !== 0) {
      const min = filters.duration.min ?? 0;
      const max = filters.duration.max ?? Infinity;
      if (data.duration < min || data.duration > max) return true;
    }

    // Search whitelist: at least one term must appear in title or channel.
    if (filters.genre?.enabled && filters.genre.value) {
      const searchTerms = parseTermList(filters.genre.value);
      if (searchTerms.length > 0 && !searchTerms.some(term => searchableText.includes(term))) {
        return true;
      }
    }

    // Blacklist: any term hides the item.
    if (filters.blacklist?.enabled && filters.blacklist.keywords) {
      const blacklistTerms = parseTermList(filters.blacklist.keywords);
      if (blacklistTerms.length > 0 && blacklistTerms.some(term => searchableText.includes(term))) {
        return true;
      }
    }

    // Required hashtags (platforms that expose them, i.e. SoundCloud).
    if (filters.hashtags?.enabled && filters.hashtags.tags && Array.isArray(data.hashtags)) {
      const requiredTags = parseTermList(filters.hashtags.tags).map(t => t.replace(/^#/, ''));
      if (requiredTags.length > 0) {
        const trackTags = data.hashtags;
        const matchMode = filters.hashtags.matchMode || 'any';
        const isMatch = matchMode === 'all'
          ? requiredTags.every(tag => trackTags.includes(tag))
          : requiredTags.some(tag => trackTags.includes(tag));
        if (!isMatch) return true;
      }
    }

    return false;
  }

  function hasActiveFilters(settings) {
    const filters = settings?.filters;
    if (!filters) return false;
    return !!(filters.year?.enabled || filters.duration?.enabled || filters.genre?.enabled ||
              filters.blacklist?.enabled || filters.hashtags?.enabled || filters.whitelistChannels?.enabled);
  }

  // === v3 evaluation ===
  //
  // Decides AND explains: returns which rule hides the item plus a short
  // localized reason, so the in-page UI can offer "why hidden" tooltips and a
  // "show hidden" mode. Only v3 filter names are understood here; the v2
  // shouldBeFiltered above stays for the legacy dialect and its tests.

  function isV3Filters(filters) {
    if (!filters) return false;
    return !!(filters.exclude || filters.include || filters.alwaysShowChannels ||
              filters.duration?.minSec !== undefined ||
              filters.year?.includeUnknown !== undefined);
  }

  function evaluate(data, filters) {
    const none = { hidden: false, ruleId: null, detail: null };
    if (!filters) return none;

    const title = (data.title || '').toLowerCase();
    const channel = (data.channel || '').toLowerCase();
    const searchableText = `${title} ${channel}`;

    // Allowed channels bypass every other filter.
    if (filters.alwaysShowChannels?.enabled && filters.alwaysShowChannels.channels?.length) {
      // On a channel's own page the cards do not repeat its name: pageChannel.
      const names = [channel, (data.pageChannel || '').toLowerCase()];
      if (filters.alwaysShowChannels.channels.some(term => names.some(name => name.includes(term)))) return none;
    }

    // Before the year: these cards carry no date, and "live" explains more
    // than "no date".
    if (filters.kinds?.enabled && data.kind) {
      if (data.kind === 'live' && filters.kinds.live) return { hidden: true, ruleId: 'kinds', detail: MG.t('mgReasonLive') };
      if (data.kind === 'upcoming' && filters.kinds.upcoming) return { hidden: true, ruleId: 'kinds', detail: MG.t('mgReasonUpcoming') };
      if (data.kind === 'mix' && filters.kinds.mixes) return { hidden: true, ruleId: 'kinds', detail: MG.t('mgReasonMix') };
    }

    if (filters.year?.enabled) {
      const candidates = yearCandidates(data);
      // max null = "up to the current year", evaluated now, never frozen.
      const maxYear = filters.year.max ?? new Date().getFullYear();
      const minYear = filters.year.min || MG.schema.YEAR_FLOOR;
      if (candidates) {
        if (candidates.max < minYear || candidates.min > maxYear) {
          const shown = candidates.min === candidates.max ? `${candidates.max}` : `${candidates.min}–${candidates.max}`;
          return { hidden: true, ruleId: 'year', detail: MG.t('mgReasonYear', [shown]) };
        }
      } else if (filters.year.includeUnknown !== true) {
        return { hidden: true, ruleId: 'year', detail: MG.t('mgReasonYearUnknown') };
      }
    }

    if (filters.duration?.enabled && data.duration !== null && data.duration !== undefined && data.duration !== 0) {
      const minSec = filters.duration.minSec ?? 0;
      const maxSec = filters.duration.maxSec ?? Infinity;
      if (data.duration < minSec || data.duration > maxSec) {
        const mins = Math.round(data.duration / 60);
        return { hidden: true, ruleId: 'duration', detail: MG.t('mgReasonDuration', [String(mins)]) };
      }
    }

    if (filters.include?.enabled && filters.include.terms?.length) {
      if (!filters.include.terms.some(term => searchableText.includes(term))) {
        return { hidden: true, ruleId: 'include', detail: MG.t('mgReasonInclude') };
      }
    }

    if (filters.exclude?.enabled && filters.exclude.terms?.length) {
      const hit = filters.exclude.terms.find(term => searchableText.includes(term));
      if (hit) return { hidden: true, ruleId: 'exclude', detail: MG.t('mgReasonExclude', [hit]) };
    }

    if (filters.hashtags?.enabled && filters.hashtags.tags?.length && Array.isArray(data.hashtags)) {
      const required = filters.hashtags.tags.map(t => t.replace(/^#/, ''));
      const match = filters.hashtags.match === 'all'
        ? required.every(tag => data.hashtags.includes(tag))
        : required.some(tag => data.hashtags.includes(tag));
      if (required.length > 0 && !match) {
        return { hidden: true, ruleId: 'hashtags', detail: MG.t('mgReasonHashtag') };
      }
    }

    return none;
  }

  // === Stats reporting (toolbar badge + popup counters) ===

  // Returns a throttled reporter. Call report() whenever counters may have changed.
  function createStatsReporter(getStats) {
    let timer = null;
    let lastSent = '';

    function send() {
      timer = null;
      const stats = getStats();
      const key = `${stats.scanned}|${stats.hidden}`;
      if (key === lastSent) return;
      lastSent = key;
      MG.sendMessage({ action: 'reportStats', scanned: stats.scanned, hidden: stats.hidden });
    }

    return function report() {
      if (timer) return;
      timer = setTimeout(send, 800);
    };
  }

  return {
    isPlatformEnabled,
    makeLogger,
    hasRelativeDate,
    relativeYearRange,
    parseYearFromText,
    parseYearRange,
    yearCandidates,
    parseDuration,
    parseTermList,
    shouldBeFiltered,
    evaluate,
    isV3Filters,
    hasActiveFilters,
    createStatsReporter
  };
})());
