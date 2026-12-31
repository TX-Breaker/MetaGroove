// MetaGroove YouTube verified-year badge: sets the exact year, as a small
// outlined label, next to the relative date on cards whose year got resolved.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createYearBadge = function (ctx) {

  // label: { text, exact }; not exact means two candidate years ("2017–18").
  function inject(container, label) {
    if (container.querySelector('.metagroove-year')) return;

    for (const span of container.querySelectorAll(MG.yt.extract.METADATA_SELECTORS + ', #info span, #date-text yt-formatted-string')) {
      if (span.querySelector('.metagroove-year')) continue;

      const text = span.textContent.trim();
      if (!text) continue;
      if (/\b(19|20)\d{2}\b/.test(text)) continue;   // YouTube already shows an explicit year

      if (MG.hasRelativeDate(text)) {
        try {
          span.appendChild(MG.pageUI.yearTag(label.text, label.exact));
        } catch (e) { /* node may be detached */ }
        return;
      }
    }
  }

  function remove(container) {
    container.querySelectorAll('.metagroove-year').forEach(el => el.remove());
  }

  function removeAll() {
    document.querySelectorAll('.metagroove-year').forEach(el => el.remove());
  }

  return { inject, remove, removeAll };

};
