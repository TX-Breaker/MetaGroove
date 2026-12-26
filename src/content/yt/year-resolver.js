// MetaGroove exact-year resolver. A floored "N years ago" label spans two
// calendar years; when that ambiguity actually changes the verdict — one
// candidate inside the wanted range, the other outside — the background
// resolves the real upload date (one ~7 KB innertube call, cached), so
// boundary years stop leaking in and out of the filter.
//
// Generic queue with bounded concurrency and a per-page budget; YouTube and
// YouTube Music both run it through MG.yt.createYearResolver.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createYearResolver = function (config) {
  // config: {
  //   lookup(videoId) → Promise<year|null>,
  //   apply(videoId, year),             // re-evaluate the card(s) on screen
  //   needsResolve(itemData) → bool,
  //   budget = 400, concurrency = 4,
  //   log = () => {}
  // }

  const concurrency = config.concurrency || 4;
  const queue = [];
  const requested = new Set();
  let inFlight = 0;
  let budgetLeft = config.budget || 400;

  function reset() {
    queue.length = 0;
    requested.clear();
    budgetLeft = config.budget || 400;
    MG.innertube.resetBudgets();
  }

  function queueResolve(videoId) {
    if (requested.has(videoId) || budgetLeft <= 0) return;
    requested.add(videoId);
    budgetLeft--;
    queue.push(videoId);
    pump();
  }

  function pump() {
    while (inFlight < concurrency && queue.length > 0) {
      const videoId = queue.shift();
      inFlight++;
      config.lookup(videoId)
        .then((year) => { if (year) config.apply(videoId, year); })
        .catch(() => {})
        .then(() => { inFlight--; pump(); });
    }
  }

  return { queueResolve, reset, get budgetLeft() { return budgetLeft; } };

};

// === YouTube wiring of the resolver ===
// Decides when an ambiguous date is worth a lookup and re-decides the verdict
// with the exact year. Registered as MG.yt.yearResolver.

MG.yt.createYouTubeYearResolver = function (ctx) {

  // The non-year filters already ran on the full metadata; re-deciding after a
  // date lookup must only revisit the year rule.
  function yearRejects(year) {
    const filters = ctx.getEffective()?.filters;
    if (!filters?.year?.enabled) return false;
    return MG.evaluate({ year, duration: null }, { year: filters.year }).hidden;
  }

  // Only a card on screen is worth a request, and only while the user filters
  // by year: hidden cards stay hidden whichever of the two years is right.
  function needsExactYear(verdict) {
    if (verdict.year || !verdict.yearMin) return false;       // already exact / unknown
    if (verdict.yearMin === verdict.yearMax || verdict.filtered) return false;
    return yearRejects(verdict.yearMin) !== yearRejects(verdict.yearMax) || !!ctx.getPrefs()?.showYearBadge;
  }

  // Without a year filter the date only decorates: show it when a past lookup
  // already found it, never ask YouTube for it.
  function lookup(videoId) {
    const cacheOnly = !ctx.getEffective()?.filters?.year?.enabled;
    return MG.innertube.resolveYear(videoId, { cacheOnly });
  }

  function applyExactYear(videoId, year) {
    const verdicts = ctx.verdicts.map;
    const verdict = verdicts.get(videoId);
    if (!year || !verdict || verdict.year === year) return;

    verdict.year = year;
    verdict.yearMin = year;
    verdict.yearMax = year;
    // Persisted verdicts from the v2 format carry otherFiltered = null (the
    // other rules' decision is unknown): in that case the year lookup may
    // hide the card but must never unhide it.
    const yearRule = yearRejects(year);
    verdict.filtered = verdict.otherFiltered === null
      ? (verdict.filtered || yearRule)
      : (verdict.otherFiltered || yearRule);
    if (yearRule) {
      verdict.ruleId = 'year';
      verdict.detail = MG.t('mgReasonYear', [String(year)]);
    }
    verdicts.set(videoId, verdict);
    ctx.verdicts.touch();

    // Re-evaluate the card in place, if it is still on screen.
    for (const node of document.querySelectorAll(`[data-mg-vid="${CSS.escape(videoId)}"]`)) {
      ctx.yearBadge.remove(node);       // drop the now-obsolete "2012–2013" range
      if (verdict.filtered) {
        ctx.runtime.markHidden(node, { ruleId: verdict.ruleId, detail: verdict.detail }, { min: year, max: year });
      } else {
        ctx.runtime.markShown(node, { min: year, max: year });
        if (ctx.getPrefs()?.showYearBadge) ctx.yearBadge.inject(node, `${year}`);
      }
    }
    ctx.runtime.reportStats();
  }

  const resolver = MG.yt.createYearResolver({
    // Cache first, then the page's own request, then background fallbacks.
    lookup,
    apply: applyExactYear,
    needsResolve: needsExactYear,
    log: ctx.log
  });

  function queueExactYear(videoId) {
    resolver.queueResolve(videoId);
  }

  return { needsExactYear, queueExactYear, reset: resolver.reset, applyExactYear };

};
