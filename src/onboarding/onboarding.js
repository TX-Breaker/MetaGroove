// MetaGroove welcome, opened once after installing (and from the menus).
// Three steps: pick your years (it really sets the year filter, with Undo),
// pick the sites (real switches), see where MetaGroove shows itself. Beside
// the steps an example channel list reacts to the years as they are typed.
// "Skip" is always there; the welcome counts as seen once finished or skipped
// (prefs.onboardingDone).

(function () {
  'use strict';

  const { h, icon, clear, switchEl, toast, format } = MGUI;
  const t = MG.t;
  const MSG = MG.MSG;
  const $ = (id) => document.getElementById(id);

  const CURRENT_YEAR = new Date().getFullYear();
  const YEAR_MIN = MG.schema.YEAR_FLOOR;
  const YEAR_MAX = CURRENT_YEAR + 1;
  const STEPS = [stepYears, stepSites, stepWhere];

  // Example list for the demo: invented titles and channels, never shown as
  // real ones (the panel is labelled as an example).
  const DEMO = [
    { title: 'Night Bus Home (Original Mix)', channel: 'Kessler Tapes', year: 2011, length: '5:42', color: '#2b5d4f' },
    { title: 'Glasshouse, live at Hall 3', channel: 'Ostrava Sound', year: 2017, length: '1:02:10', color: '#8a4a26' },
    { title: 'Paper Cranes', channel: 'Mira Lund', year: 2013, length: '4:08', color: '#3b3f6b' },
    { title: 'Summer Static', channel: 'Mira Lund', year: 2009, length: '3:51', color: '#6f6330' },
    { title: 'Copper Line', channel: 'Kessler Tapes', year: 2012, length: '6:15', color: '#5a2f4a' },
    { title: 'Weightless, Pt. 2', channel: 'Hollow Pines', year: 2014, length: '7:03', color: '#1f6274' },
    { title: 'Dial Tone Dub', channel: 'Ostrava Sound', year: 2021, length: '5:20', color: '#7d3528' }
  ];

  let step = 0;
  let demoStrip = null;      // kept across renders so its bars move with the years
  let state = null;
  let shortcut = '';
  const years = { min: 2010, max: 2014 };

  async function load() {
    const r = await MG.sendMessage({ action: MSG.STATE_GET });
    if (r && r.success) state = r;
  }

  // === Frame ===

  function render(focus) {
    $('count').textContent = t('onbStepOf', [String(step + 1), String(STEPS.length)]);
    const pane = clear($('pane'));
    STEPS[step](pane);
    if (step > 0) pane.append(nav());
    renderDemo();
    if (focus) pane.querySelector('h1').focus();
  }

  function nav() {
    const last = step === STEPS.length - 1;
    return h('div', { class: 'onb-nav' },
      step > 0 ? h('button', { type: 'button', class: 'mg-btn', on: { click: () => go(step - 1) } }, t('onbBack')) : null,
      step > 0 ? h('button', {
        type: 'button', class: 'mg-btn mg-btn--primary',
        on: { click: () => (last ? finish() : go(step + 1)) }
      }, last ? t('onbDone') : t('onbNext')) : null,
      last ? null : h('button', { type: 'button', class: 'mg-btn mg-btn--ghost onb-nav__skip', on: { click: finish } }, t('onbSkip')));
  }

  function go(next) {
    step = Math.max(0, Math.min(STEPS.length - 1, next));
    render(true);
  }

  // === Step 1: years ===

  function yearFilterOn() {
    const y = state && state.global.filters.year;
    return y && y.enabled ? y : null;
  }

  function stepYears(pane) {
    const current = yearFilterOn();
    if (current) { years.min = current.min; years.max = current.max === null ? CURRENT_YEAR : current.max; }

    const error = h('p', { class: 'mg-field-error', role: 'alert', hidden: true });
    const minInput = h('input', { type: 'number', class: 'mg-input', id: 'onbMin', min: String(YEAR_MIN), max: String(YEAR_MAX), value: String(years.min), inputMode: 'numeric' });
    const maxInput = h('input', { type: 'number', class: 'mg-input', id: 'onbMax', min: String(YEAR_MIN), max: String(YEAR_MAX), value: String(years.max), inputMode: 'numeric' });
    const quick = [
      { label: t('yearQuick2005'), min: 2005, max: 2009 },
      { label: t('yearQuick2010'), min: 2010, max: 2014 },
      { label: t('yearQuick2015'), min: 2015, max: 2019 }
    ];
    const quickBox = h('div', { class: 'mg-quick', role: 'group', aria: { label: t('yearQuickLabel') } });
    const paintQuick = () => quickBox.querySelectorAll('button').forEach((b, i) => {
      b.setAttribute('aria-pressed', String(quick[i].min === years.min && quick[i].max === years.max));
    });
    quick.forEach(q => quickBox.append(h('button', {
      type: 'button', text: q.label,
      on: { click: () => { years.min = q.min; years.max = q.max; minInput.value = String(q.min); maxInput.value = String(q.max); valid(); } }
    })));

    const apply = h('button', { type: 'button', class: 'mg-btn mg-btn--primary', on: { click: applyYears } });
    const paintApply = () => {
      const on = yearFilterOn();
      const same = on && on.min === years.min && (on.max === null ? CURRENT_YEAR : on.max) === years.max;
      MGUI.append(clear(apply), [same ? icon('check', 15) : null, same ? t('onbYearsOn') : t('onbYearsUse', [format.yearSummary({ min: years.min, max: years.max })])]);
      apply.disabled = !!same;
    };

    function valid() {
      const min = parseInt(minInput.value, 10);
      const max = parseInt(maxInput.value, 10);
      let message = null;
      if (!Number.isFinite(min) || !Number.isFinite(max) || min < YEAR_MIN || max > YEAR_MAX) message = t('filterYearInvalid', [String(YEAR_MIN), String(YEAR_MAX)]);
      else if (min > max) message = t('filterYearOrder');
      error.hidden = !message;
      error.textContent = message || '';
      apply.disabled = !!message;
      [minInput, maxInput].forEach(i => i.setAttribute('aria-invalid', String(!!message)));
      if (message) return false;
      years.min = min;
      years.max = max;
      paintQuick();
      paintApply();
      renderDemo();
      return true;
    }
    minInput.addEventListener('input', valid);
    maxInput.addEventListener('input', valid);

    async function applyYears() {
      if (!valid()) return;
      const previous = JSON.parse(JSON.stringify(state.global.filters));
      const filters = JSON.parse(JSON.stringify(state.global.filters));
      // Up to this year means "up to today", next year included.
      filters.year = { ...filters.year, enabled: true, min: years.min, max: years.max === CURRENT_YEAR ? null : years.max };
      await MG.sendMessage({ action: MSG.FILTERS_SET, scope: 'global', filters });
      await load();
      toast(t('onbYearsApplied', [format.yearSummary(filters.year)]), {
        actionLabel: t('uiUndo'),
        onAction: async () => {
          await MG.sendMessage({ action: MSG.FILTERS_SET, scope: 'global', filters: previous });
          await load();
          render(false);
        }
      });
      go(1);
    }

    paintQuick();
    paintApply();
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbYearsTitle') }),
      h('p', { text: t('onbYearsText') }),
      h('div', { class: 'onb-years' },
        h('div', { class: 'onb-years__fields' },
          h('label', { for: 'onbMin', text: t('filterYearFrom') }), minInput,
          h('label', { for: 'onbMax', text: t('filterYearTo') }), maxInput),
        error, quickBox),
      h('div', { class: 'onb-nav' }, apply,
        h('button', { type: 'button', class: 'mg-btn', on: { click: () => go(1) } }, t('onbYearsLater')),
        h('button', { type: 'button', class: 'mg-btn mg-btn--ghost onb-nav__skip', on: { click: finish } }, t('onbSkip'))));
  }

  // === Step 2: sites ===

  function stepSites(pane) {
    const platforms = [
      { key: 'youtube', iconName: 'youtube', name: t('platformNameYouTube') },
      { key: 'soundcloud', iconName: 'cloud', name: t('platformNameSoundCloud') },
      { key: 'youtubeMusic', iconName: 'music', name: t('platformNameYouTubeMusic'), experimental: true }
    ];
    const list = h('div', { class: 'onb-sites' }, platforms.map(p => h('div', { class: 'onb-site' },
      icon(p.iconName, 20),
      h('span', { class: 'onb-site__name' }, p.name, p.experimental ? h('span', { class: 'mg-tag', text: t('platformExperimental') }) : null),
      switchEl({
        checked: state ? state.prefs.platforms[p.key] !== false : p.key !== 'youtubeMusic',
        label: p.name,
        onChange: async (v) => {
          await MG.sendMessage({ action: MSG.PREFS_SET, patch: { platforms: { [p.key]: v } } });
          await load();
        }
      }))));
    pane.append(h('h1', { tabIndex: -1, text: t('onbWhereTitle') }), h('p', { text: t('onbWhereText') }), list);
  }

  // === Step 3: where it shows ===

  function stepWhere(pane) {
    const entry = (term, text) => h('div', null, h('dt', { text: term }), h('dd', { text }));
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbSeeTitle') }),
      h('p', { text: t('onbSeeText') }),
      h('dl', { class: 'onb-where' },
        entry(t('onbSeeIcon'), t('onbSeeIconText')),
        entry(t('onbSeeBadge'), t('onbSeeBadgeText')),
        entry(t('onbSeeReveal'), t('onbSeeRevealText')),
        entry(t('onbSeeShortcut'), shortcut ? t('onbSeeShortcutText', [shortcut]) : t('onbSeeShortcutNone'))));
  }

  // === Example list ===

  function renderDemo() {
    const demo = clear($('demo'));
    const range = { min: years.min, max: years.max };
    const cut = DEMO.filter(d => d.year < range.min || d.year > range.max).length;
    const label = format.yearSummary(range);
    demo.append(
      h('div', { class: 'onb-demo__head' },
        h('p', { class: 'onb-demo__title' }, t('onbDemoTitle'), h('small', { text: t('onbDemoSub') })),
        h('span', { class: 'mg-band', text: label })),
      demoStripFor(range),
      h('ul', { class: 'onb-demo__list' }, DEMO.map(d => {
        const out = d.year < range.min || d.year > range.max;
        return h('li', { class: `onb-demo__item${out ? ' is-cut' : ''}` },
          h('span', { class: 'onb-demo__thumb', aria: { hidden: true } }, h('i', { style: { background: d.color } })),
          h('div', null,
            h('p', { class: 'onb-demo__name', text: d.title }),
            h('p', { class: 'onb-demo__meta', text: `${d.channel} · ${d.length}` })),
          h('span', { class: 'onb-demo__year', text: String(d.year) }),
          out ? h('span', { class: 'onb-demo__reason', text: t('onbDemoReason') }) : null);
      })),
      h('div', { class: 'onb-demo__foot' },
        h('span', { text: t('onbDemoFoot') }),
        h('span', { class: 'onb-demo__count', text: cut === 1 ? t('pgBadgeHiddenOne') : t('pgBadgeHidden', [String(cut)]) })));
  }

  // The example list as the popup draws a page: one bar per year.
  function demoStripFor(range) {
    const years = {};
    for (const d of DEMO) {
      const slot = years[d.year] || (years[d.year] = { kept: 0, hidden: 0, approx: 0 });
      if (d.year < range.min || d.year > range.max) slot.hidden++; else slot.kept++;
    }
    const model = MGUI.insight.yearStripModel(years, range, new Date().getFullYear());
    if (demoStrip) demoStrip.mgUpdate(model); else demoStrip = MGUI.insight.yearStrip(model, { compact: true });
    return h('div', { class: 'onb-demo__strip' }, demoStrip);
  }

  // === Done ===

  async function finish() {
    await MG.sendMessage({ action: MSG.PREFS_SET, patch: { onboardingDone: true } });
    const pane = clear($('pane'));
    $('count').textContent = '';
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbReadyTitle') }),
      h('p', { text: t('onbReadyText') }),
      h('div', { class: 'onb-nav' },
        h('a', { class: 'mg-btn mg-btn--primary', href: 'https://www.youtube.com/', text: t('onbOpenYouTube') }),
        h('a', { class: 'mg-btn', href: 'https://soundcloud.com/', text: t('onbOpenSoundCloud') })));
    pane.querySelector('h1').focus();
  }

  async function init() {
    MG.applyI18n();
    try {
      chrome.commands.getAll((commands) => {
        void chrome.runtime.lastError;
        const cmd = (commands || []).find(c => c.name === 'toggle-filters');
        shortcut = cmd && cmd.shortcut ? cmd.shortcut : '';
      });
    } catch (e) { /* commands API missing */ }
    await load();
    render(false);
  }

  init();
})();
