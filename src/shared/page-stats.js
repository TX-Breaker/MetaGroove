// What the page holds, counted for the popup and the in-page badge panel:
// hidden items per rule and every evaluated item per upload year.
//
// The runtime marks each card it evaluates with data-mg-year ("2013", or
// "2013-2014" when the platform's label only narrows it to two years) and,
// when hidden, data-mg-hidden=<ruleId>. tally() turns those marks into the
// figures the year strip and the "Why hidden" list draw. It is pure, so the
// rules live here and are unit-tested without a DOM.

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const RULES = ['year', 'duration', 'include', 'exclude', 'hashtags', 'kinds'];

  // { min, max } -> "2013" | "2013-2014" | "" (no date).
  function yearAttr(range) {
    if (!range || range.max == null) return '';
    const min = range.min == null ? range.max : range.min;
    return min === range.max ? String(range.max) : `${min}-${range.max}`;
  }

  function parseYearAttr(value) {
    const m = /^(\d{4})(?:-(\d{4}))?$/.exec(value || '');
    if (!m) return null;
    const min = parseInt(m[1], 10);
    return { min, max: m[2] ? parseInt(m[2], 10) : min };
  }

  // entries: [{ id, rule, year }] — rule null means the item is shown; the
  // same non-null id counts once (the last entry wins), anonymous entries
  // count one each. A two-year range is counted under its latest year and
  // flagged as approximate. pruned: { ruleId: n } for hidden cards the
  // platform removed to save memory; they count per rule but have no year.
  function tally(entries, pruned) {
    const byId = new Map();
    const anonymous = [];
    for (const entry of entries || []) {
      if (entry.id) byId.set(entry.id, entry); else anonymous.push(entry);
    }

    const byRule = Object.fromEntries(RULES.map(rule => [rule, 0]));
    const years = {};
    let approxYears = 0;

    for (const entry of [...byId.values(), ...anonymous]) {
      if (entry.rule) byRule[entry.rule] = (byRule[entry.rule] || 0) + 1;
      const range = parseYearAttr(entry.year);
      const key = range ? String(range.max) : 'unknown';
      const slot = years[key] || (years[key] = { kept: 0, hidden: 0, approx: 0 });
      if (entry.rule) slot.hidden++; else slot.kept++;
      if (range && range.min !== range.max) { slot.approx++; approxYears++; }
    }

    for (const [rule, count] of Object.entries(pruned || {})) {
      byRule[rule] = (byRule[rule] || 0) + count;
    }

    return { byRule, years, approxYears };
  }

  // A count as a page prints it: "1.234" / "1,234" / "1 234" are thousands
  // (no platform header prints a fraction), while with a K/M suffix the one
  // separator is a decimal point ("1.2K", "1,2 K").
  function parseCount(digits, suffix) {
    const raw = String(digits || '').trim();
    if (!/^\d[\d.,\s  ]*$/.test(raw)) return null;
    if (!suffix) {
      const n = parseInt(raw.replace(/[.,\s  ]/g, ''), 10);
      return Number.isFinite(n) ? n : null;
    }
    const n = parseFloat(raw.replace(/[\s  ]/g, '').replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    return Math.round(n * (/k/i.test(suffix) ? 1e3 : 1e6));
  }

  // The tally walks every evaluated card, which on a big channel is
  // thousands: recompute only when something changed, at most every `ms`,
  // unless the caller needs it fresh (the popup's page/context).
  function createTallyCache(compute, ms, now = () => Date.now()) {
    let value;
    let at = 0;
    let dirty = true;
    return {
      markDirty() { dirty = true; },
      get(force) {
        if (value === undefined || (dirty && (force || now() - at >= ms))) {
          value = compute();
          at = now();
          dirty = false;
        }
        return value;
      }
    };
  }

  MG.pageStats = { RULES, yearAttr, parseYearAttr, tally, parseCount, createTallyCache };

})();
