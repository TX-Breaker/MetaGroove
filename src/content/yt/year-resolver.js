// MetaGroove exact-year resolver. A floored "N years ago" label spans two
// calendar years; when that ambiguity actually changes the verdict — one
// candidate inside the wanted range, the other outside — the background
// resolves the real upload date (one ~7 KB innertube call, cached), so
// boundary years stop leaking in and out of the filter.
//
// A card that is merely shown gets its year too, but only once it is on
// screen, and with the light request alone. When YouTube does not answer, the
// label shows the two possible years instead of nothing.
//
// Generic queue with bounded concurrency and a per-page budget; YouTube and
// YouTube Music both run it through MG.yt.createYearResolver.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createYearResolver = function (config) {
  // config: {
  //   lookup(videoId) → Promise<year|null>,
  //   apply(videoId, year),             // re-evaluate the card(s) on screen
  //   miss(videoId),                    // no answer, or no budget left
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
    if (requested.has(videoId)) return;
    requested.add(videoId);
    if (budgetLeft <= 0) { config.miss?.(videoId); return; }
    budgetLeft--;
    queue.push(videoId);
    pump();
  }

  function pump() {
    while (inFlight < concurrency && queue.length > 0) {
      const videoId = queue.shift();
      inFlight++;
      config.lookup(videoId)
        .then((year) => { if (year) config.apply(videoId, year); else config.miss?.(videoId); })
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
    const filters = ctx.activeFilters();
    if (!filters.year.enabled || ctx.yearsOff()) return false;
    return MG.evaluate({ year, duration: null }, { year: filters.year }).hidden;
  }

  // Hidden cards stay hidden whichever of the two years is right.
  function isAmbiguous(verdict) {
    return !verdict.year && !!verdict.yearMin && verdict.yearMin !== verdict.yearMax && !verdict.filtered;
  }

  // The exact year decides whether the card stays.
  function needsExactYear(verdict) {
    return isAmbiguous(verdict) && yearRejects(verdict.yearMin) !== yearRejects(verdict.yearMax);
  }

  // The exact year only labels the card.
  function wantsLabel(verdict) {
    return isAmbiguous(verdict) && !!ctx.getPrefs()?.showYearBadge;
  }

  function lookup(videoId) {
    const verdict = ctx.verdicts.map.get(videoId);
    return MG.innertube.resolveYear(videoId, { light: !verdict || !needsExactYear(verdict) });
  }

  // === Cards on screen ===

  const onScreen = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        onScreen.unobserve(target);
        const videoId = target.dataset.mgVid;
        const verdict = ctx.verdicts.map.get(videoId);
        if (verdict && wantsLabel(verdict)) resolver.queueResolve(videoId);
      }
    }, { rootMargin: '200px 0px' })
    : null;

  // Called for every judged card.
  function request(node, videoId, verdict) {
    if (needsExactYear(verdict)) { resolver.queueResolve(videoId); return; }
    if (!onScreen) return;
    onScreen.unobserve(node);          // a reused card must report again
    if (wantsLabel(verdict)) onScreen.observe(node);
  }

  // Videos YouTube gave no date for: labelled with both candidate years.
  const unanswered = new Set();

  // The label a shown card deserves now: { text, exact }, or null.
  function labelFor(videoId, verdict) {
    if (verdict.year) return { text: String(verdict.year), exact: true };
    if (!unanswered.has(videoId) || !isAmbiguous(verdict)) return null;
    return { text: `${verdict.yearMin}–${String(verdict.yearMax).slice(-2)}`, exact: false };
  }

  function applyRange(videoId) {
    unanswered.add(videoId);
    const verdict = ctx.verdicts.map.get(videoId);
    const label = verdict && ctx.getPrefs()?.showYearBadge && labelFor(videoId, verdict);
    if (!label) return;
    for (const node of document.querySelectorAll(`[data-mg-vid="${CSS.escape(videoId)}"]`)) ctx.yearBadge.inject(node, label);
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
        if (ctx.getPrefs()?.showYearBadge) ctx.yearBadge.inject(node, { text: String(year), exact: true });
      }
    }
    ctx.runtime.reportStats();
  }

  const resolver = MG.yt.createYearResolver({
    // Cache first, then the page's own request, then background fallbacks.
    lookup,
    apply: applyExactYear,
    miss: applyRange,
    log: ctx.log
  });

  function reset() {
    resolver.reset();
    unanswered.clear();
    if (onScreen) onScreen.disconnect();
  }

  return { needsExactYear, wantsLabel, request, labelFor, reset, applyExactYear };

};
