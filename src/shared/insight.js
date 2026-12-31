// What the page holds, drawn: the year strip, the "Why hidden" rows, and the
// small motions that answer an action (a count rolling to its new value, a
// "−8" beside the control that caused it, a view transition).
//
// The models are pure and unit-tested (test/insight.test.js); the renderers
// build plain DOM with MGUI.h and work in extension pages and in the Shadow
// DOM the content scripts draw inside YouTube and SoundCloud.
//
// Registered as MGUI.insight. Loaded after shared/ui.js.

'use strict';

(() => {

  const { h, format, t } = MGUI;

  const reducedMotion = () => {
    try { return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  };

  // === Models (pure) ===

  // years: { '2013': { kept, hidden, approx }, unknown: {...} } from
  // MG.pageStats.tally. range: the year filter's { min, max } (max null =
  // this year), or null when the filter is off. One bar per year from the
  // earliest year present (or the range start, if earlier; never before
  // YouTube's first year) to nowYear.
  function yearStripModel(years, range, nowYear) {
    const floor = MG.schema.YEAR_FLOOR;
    const present = Object.keys(years || {}).filter(k => /^\d{4}$/.test(k)).map(Number);
    const u = years && years.unknown;
    const unknown = u && (u.kept || u.hidden) ? { kept: u.kept || 0, hidden: u.hidden || 0 } : null;
    const rangeMax = range ? (range.max == null ? nowYear : range.max) : null;

    const bars = [];
    if (present.length) {
      let start = Math.min(...present);
      if (range && range.min != null) start = Math.min(start, range.min);
      start = Math.max(floor, start);
      const end = Math.max(nowYear, ...present);
      for (let year = start; year <= end; year++) {
        const slot = years[String(year)] || {};
        bars.push({
          year,
          kept: slot.kept || 0,
          hidden: slot.hidden || 0,
          approx: !!slot.approx,
          inRange: !!range && year >= (range.min == null ? floor : range.min) && year <= rangeMax
        });
      }
      // Release years older than the floor (YouTube Music albums from 1985)
      // join the first bar, labelled "≤2005", so they are never dropped.
      for (const year of present.filter(y => y < start)) {
        const slot = years[String(year)];
        bars[0].kept += slot.kept || 0;
        bars[0].hidden += slot.hidden || 0;
        bars[0].older = true;
      }
    }

    let labels = [];
    if (bars.length) {
      const first = bars[0].year;
      const last = bars[bars.length - 1].year;
      labels = [first, last];
      if (range) labels.push(range.min == null ? floor : range.min, rangeMax);
      labels = [...new Set(labels.filter(y => y >= first && y <= last))].sort((a, b) => a - b);
    }

    const max = Math.max(0, ...bars.map(b => b.kept + b.hidden), unknown ? unknown.kept + unknown.hidden : 0);
    return { bars, unknown, max, labels, empty: !bars.length && !unknown };
  }

  // One row per rule that hid something, largest first. Undated items the
  // year rule hid get their own line: "No date found" is a different fix
  // ("keep videos with no date") from "outside your years".
  function whyHiddenModel(byRule, filters, years) {
    const counts = { ...(byRule || {}) };
    const yearFilter = filters && filters.year;
    let undated = 0;
    if (counts.year && yearFilter && yearFilter.enabled && !yearFilter.includeUnknown) {
      undated = Math.min(counts.year, (years && years.unknown && years.unknown.hidden) || 0);
      counts.year -= undated;
    }
    const label = {
      year: () => t('whyYear', [format.yearSummary(yearFilter || {})]),
      yearUnknown: () => t('whyYearUnknown'),
      duration: () => t('whyDuration'),
      include: () => t('whyInclude'),
      exclude: () => t('whyExclude'),
      hashtags: () => t('whyHashtags'),
      kinds: () => t('whyKinds')
    };
    const order = ['year', 'yearUnknown', 'duration', 'include', 'exclude', 'hashtags', 'kinds'];
    if (undated) counts.yearUnknown = undated;
    return order
      .filter(rule => counts[rule] > 0)
      .map(rule => ({ rule, count: counts[rule], label: label[rule]() }))
      .sort((a, b) => b.count - a.count);
  }

  // A filter change lands in several steps: the page resets its count and
  // rescans in batches. The answer to show is the settled one: read while
  // the page is idle, and the same twice in a row. Returns the difference
  // from change.before once settled (0 when nothing moved), else null.
  function settleChange(change, hidden, busy) {
    if (busy) { change.last = undefined; return null; }
    if (change.last !== hidden) { change.last = hidden; return null; }
    return hidden - change.before;
  }

  // === Year strip ===

  function pct(n, of) { return of ? `${(n / of) * 100}%` : '0%'; }

  function column(bar, max, extraClass) {
    const col = h('span', { class: `mg-strip__col${bar.approx ? ' is-approx' : ''}${bar.inRange ? ' is-in' : ''}${extraClass || ''}` },
      h('i', { class: 'mg-strip__kept' }),
      h('i', { class: 'mg-strip__cut' }));
    setColumn(col, bar, max);
    return col;
  }

  function setColumn(col, bar, max) {
    col.children[0].style.height = pct(bar.kept, max);
    col.children[1].style.height = pct(bar.hidden, max);
  }

  function captionFor(bar) {
    const year = bar.year == null ? t('stripNoDate') : String(bar.year);
    return t('stripBar', [year, format.number(bar.kept), format.number(bar.hidden)]);
  }

  // The axis labels as drawn: a year label needs about 30px, so labels closer
  // than that merge — the two ends of a short range become "2012–14" under
  // its middle, any other crowded label gives way to the first and last.
  function axisLabels(model, compact) {
    const span = model.bars.length;
    const minGap = Math.max(1, Math.ceil(span * (compact ? 0.2 : 0.14)));
    const range = model.bars.filter(b => b.inRange);
    const rangeEnds = range.length ? [range[0].year, range[range.length - 1].year] : [];
    const out = [];
    for (const year of model.labels) {
      const prev = out[out.length - 1];
      if (prev && year - prev.at < minGap) {
        if (rangeEnds[0] === prev.at && rangeEnds[1] === year) {
          out[out.length - 1] = { at: (prev.at + year) / 2, text: `${prev.at}–${String(year).slice(2)}` };
        } else if (year === model.labels[model.labels.length - 1]) {
          out[out.length - 1] = { at: year, text: String(year) };
        }
        continue;
      }
      out.push({ at: year, text: String(year) });
    }
    if (out.length && model.bars[0].older && out[0].at === model.bars[0].year) out[0].text = `\u2264${out[0].text}`;
    return out;
  }

  // Returns the strip element; el.mgUpdate(model) changes the bars in place
  // (their heights transition) when the span of years is unchanged.
  function yearStrip(model, { compact = false } = {}) {
    const root = h('div', { class: `mg-strip${compact ? ' mg-strip--compact' : ''}`, tabindex: '0', role: 'group', aria: { label: t('stripLabel') } });
    const caption = h('p', { class: 'mg-strip__caption', aria: { live: 'polite' } });
    let current = null;
    let focusIndex = -1;

    function allBars() {
      return current.unknown ? [...current.bars, { year: null, ...current.unknown }] : current.bars;
    }

    function showFocus() {
      const list = allBars();
      root.querySelectorAll('.mg-strip__col').forEach((c, i) => c.classList.toggle('is-focus', i === focusIndex));
      caption.textContent = focusIndex >= 0 && list[focusIndex] ? captionFor(list[focusIndex]) : '';
      root.classList.toggle('is-captioned', !!caption.textContent);
    }

    function build(model) {
      current = model;
      MGUI.clear(root);
      if (model.empty) return;
      const first = model.bars.length ? model.bars[0].year : 0;
      const span = model.bars.length;
      const plot = h('div', { class: 'mg-strip__plot' });
      const inRange = model.bars.filter(b => b.inRange);
      if (inRange.length) {
        plot.append(h('i', { class: 'mg-strip__band', style: {
          left: pct(inRange[0].year - first, span),
          width: pct(inRange.length, span)
        } }));
      }
      const cols = h('div', { class: 'mg-strip__cols' }, ...model.bars.map(b => column(b, model.max)));
      plot.append(cols);
      const row = h('div', { class: 'mg-strip__row' }, plot);
      if (model.unknown) {
        row.append(h('div', { class: 'mg-strip__nodate' },
          column({ year: null, ...model.unknown }, model.max, ' mg-strip__col--unknown')));
      }
      const ticks = h('div', { class: 'mg-strip__ticks' },
        ...axisLabels(model, compact).map((l, i, all) => h('span', {
          class: `mg-strip__tick${i === 0 ? ' is-first' : ''}${i === all.length - 1 && i > 0 ? ' is-last' : ''}`,
          style: { left: pct(l.at - first + 0.5, span) }, text: l.text
        })));
      const axis = h('div', { class: 'mg-strip__axis', aria: { hidden: true } }, ticks);
      if (model.unknown) axis.append(h('span', { class: 'mg-strip__nodatelabel', text: t('stripNoDate') }));
      root.append(row, axis, caption);
      root.querySelectorAll('.mg-strip__col').forEach((col, i) => {
        col.addEventListener('pointerenter', () => { focusIndex = i; showFocus(); });
      });
    }

    root.addEventListener('keydown', (e) => {
      if (!current || current.empty) return;
      const n = allBars().length;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        focusIndex = focusIndex < 0
          ? Math.max(0, current.bars.findIndex(b => b.inRange))
          : (focusIndex + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
        showFocus();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        focusIndex = e.key === 'Home' ? 0 : n - 1;
        showFocus();
      }
    });
    root.addEventListener('focus', () => { if (focusIndex < 0 && current && !current.empty) { focusIndex = Math.max(0, current.bars.findIndex(b => b.inRange)); showFocus(); } });
    root.addEventListener('pointerleave', () => { if (document.activeElement !== root) { focusIndex = -1; showFocus(); } });
    root.addEventListener('blur', () => { focusIndex = -1; showFocus(); });

    root.mgUpdate = (next) => {
      const same = current && !current.empty && !next.empty &&
        current.bars.length === next.bars.length &&
        (current.bars[0] || {}).year === (next.bars[0] || {}).year &&
        !!current.unknown === !!next.unknown &&
        current.labels.join() === next.labels.join() &&
        current.bars.every((b, i) => b.inRange === next.bars[i].inRange);
      if (!same) { build(next); return; }
      current = next;
      const cols = root.querySelectorAll('.mg-strip__col');
      next.bars.forEach((b, i) => { setColumn(cols[i], b, next.max); cols[i].classList.toggle('is-approx', b.approx); });
      if (next.unknown) setColumn(cols[cols.length - 1], { year: null, ...next.unknown }, next.max);
      showFocus();
    };

    build(model);
    // The bars grow once when the strip first appears.
    if (!reducedMotion()) {
      root.classList.add('is-entering');
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-entering')));
    }
    return root;
  }

  // === Why hidden ===

  function whyHidden(rows) {
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    return h('ul', { class: 'mg-why', aria: { label: t('whyTitle') } },
      ...rows.map(r => h('li', { class: 'mg-why__row' },
        h('span', { class: 'mg-why__label', text: r.label }),
        h('span', { class: 'mg-why__count mg-num', text: format.number(r.count) }),
        h('i', { class: 'mg-why__bar', aria: { hidden: true } },
          h('b', { style: { width: pct(r.count, total) } })))));
  }

  // === Motion that answers an action ===

  function duration(el, name, fallback) {
    try {
      const v = getComputedStyle(el).getPropertyValue(name).trim();
      const ms = parseFloat(v);
      return Number.isFinite(ms) ? ms : fallback;
    } catch (e) { return fallback; }
  }

  // The number in `el` counts to `to`. Tabular figures keep the width still.
  function roll(el, to) {
    const from = Number(el.dataset.value);
    el.dataset.value = String(to);
    const ms = duration(el, '--mg-dur-roll', 320);
    if (!Number.isFinite(from) || from === to || !ms || reducedMotion()) {
      el.textContent = format.number(to);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      if (el.dataset.value !== String(to)) return;   // a newer roll took over
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = format.number(Math.round(from + (to - from) * eased));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // A view transition for an in-place change, where the browser has one and
  // motion is welcome. Extension pages only: in a host page it would
  // snapshot YouTube itself.
  function morph(update) {
    if (typeof document !== 'undefined' && document.startViewTransition && !reducedMotion()) {
      try { document.startViewTransition(update); return; } catch (e) { /* fall through */ }
    }
    update();
  }

  // "+8" / "−3" next to `anchor` for two seconds: how many more (or fewer)
  // items the change hid. Nothing when the count did not move.
  function delta(anchor, diff) {
    if (!anchor || !diff) return;
    const old = anchor.parentNode && anchor.parentNode.querySelector(':scope > .mg-delta');
    if (old) old.remove();
    const chip = h('span', {
      class: `mg-delta ${diff > 0 ? 'mg-delta--cut' : 'mg-delta--kept'}`,
      aria: { hidden: true },
      text: `${diff > 0 ? '+' : '−'}${format.number(Math.abs(diff))}`
    });
    anchor.after(chip);
    setTimeout(() => chip.remove(), 2000);
  }

  MGUI.insight = { yearStripModel, whyHiddenModel, settleChange, yearStrip, whyHidden, roll, morph, delta };

})();
