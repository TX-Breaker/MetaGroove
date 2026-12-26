// MetaGroove guide: texts come from _locales (plain strings, no markup).
// The two figures under "Reading the popup" are drawn by shared/insight.js
// from a fixed example page, so they always look like the real popup.

(function () {
  'use strict';

  if (!MG.hasPlayback()) document.querySelectorAll('[data-playback]').forEach(el => el.remove());
  MG.applyI18n();
  try {
    document.getElementById('version').textContent = `v${chrome.runtime.getManifest().version}`;
  } catch (e) { /* no manifest */ }

  // An example channel page: 2011–2014 kept, the rest hidden.
  const NOW = new Date().getFullYear();
  const RANGE = { min: 2011, max: 2014 };
  const KEPT = { 2011: 4, 2012: 8, 2013: 9, 2014: 6 };
  const years = {};
  for (let y = 2009; y <= NOW; y++) {
    const inRange = y >= RANGE.min && y <= RANGE.max;
    years[y] = { kept: KEPT[y] || 0, hidden: inRange ? (y === 2013 ? 1 : 0) : 1 + ((y * 7) % 4), approx: y === 2014 ? 1 : 0 };
  }
  years.unknown = { kept: 0, hidden: 2, approx: 0 };
  const outside = Object.entries(years)
    .filter(([y]) => y !== 'unknown' && (+y < RANGE.min || +y > RANGE.max))
    .reduce((n, [, v]) => n + v.hidden, 0);
  const filters = { year: { enabled: true, ...RANGE, includeUnknown: false } };
  const byRule = { year: outside + years.unknown.hidden, exclude: 1 };

  const strip = document.getElementById('figStrip');
  if (strip) strip.append(MGUI.insight.yearStrip(MGUI.insight.yearStripModel(years, RANGE, NOW)));
  const why = document.getElementById('figWhy');
  if (why) why.append(MGUI.insight.whyHidden(MGUI.insight.whyHiddenModel(byRule, filters, years)));
})();
