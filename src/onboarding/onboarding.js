// MetaGroove welcome, opened once after installing (and from the menus).
// Three steps: what it does, how you use it, how it should behave (real
// switches). It teaches and never asks for years: those are picked on the
// page, when the user wants to go back. Beside the steps an example channel
// shows the idea, with periods to try that change nothing. "Skip" is always
// there; the welcome counts as seen once finished or skipped
// (prefs.onboardingDone).

(function () {
  'use strict';

  const { h, icon, clear, switchEl, toast, format } = MGUI;
  const t = MG.t;
  const MSG = MG.MSG;
  const $ = (id) => document.getElementById(id);

  const STEPS = [stepWhat, stepHow, stepBehaviour];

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

  // Periods to try in the example; null shows everything.
  const PERIODS = [
    { label: () => t('onbDemoToday'), range: null },
    { label: () => t('yearQuick2005'), range: { min: 2005, max: 2009 } },
    { label: () => t('yearQuick2010'), range: { min: 2010, max: 2014 } },
    { label: () => t('yearQuick2015'), range: { min: 2015, max: 2019 } }
  ];
  let period = PERIODS[2];

  async function load() {
    const r = await MG.sendMessage({ action: MSG.STATE_GET });
    if (r && r.success) state = r;
  }

  // === Frame ===

  function render(focus) {
    $('count').textContent = t('onbStepOf', [String(step + 1), String(STEPS.length)]);
    const pane = clear($('pane'));
    STEPS[step](pane);
    pane.append(nav());
    renderDemo();
    if (focus) pane.querySelector('h1').focus();
  }

  function nav() {
    const last = step === STEPS.length - 1;
    return h('div', { class: 'onb-nav' },
      step > 0 ? h('button', { type: 'button', class: 'mg-btn', on: { click: () => go(step - 1) } }, t('onbBack')) : null,
      h('button', {
        type: 'button', class: 'mg-btn mg-btn--primary',
        on: { click: () => (last ? finish() : go(step + 1)) }
      }, last ? t('onbDone') : t('onbNext')),
      last ? null : h('button', { type: 'button', class: 'mg-btn mg-btn--ghost onb-nav__skip', on: { click: finish } }, t('onbSkip')));
  }

  function go(next) {
    step = Math.max(0, Math.min(STEPS.length - 1, next));
    render(true);
  }

  function points(entries) {
    return h('dl', { class: 'onb-where' }, entries.map(([term, text]) =>
      h('div', null, h('dt', { text: term }), h('dd', { text }))));
  }

  // === Step 1: what it does ===

  function stepWhat(pane) {
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbIntroTitle') }),
      h('p', { text: t('onbIntroText') }),
      points([
        [t('onbDoSearch'), t('onbDoSearchText')],
        [t('onbDoChannel'), t('onbDoChannelText')],
        [t('onbDoYear'), t('onbDoYearText')],
        [t('onbDoBack'), t('onbDoBackText')]
      ]));
  }

  // === Step 2: how you use it ===

  function stepHow(pane) {
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbUseTitle') }),
      h('p', { text: t('onbUseText') }),
      points([
        [t('onbUsePick'), t('onbUsePickText')],
        [t('onbUseBrowse'), t('onbUseBrowseText')],
        [t('onbUseCheck'), t('onbUseCheckText')],
        [t('onbUsePause'), shortcut ? t('onbUsePauseText', [shortcut]) : t('onbUsePauseNone')]
      ]));
  }

  // === Step 3: how it should behave ===

  function prefRow({ iconName, title, desc, tag, value, patch }) {
    return h('div', { class: 'onb-site' },
      icon(iconName, 20),
      h('span', { class: 'onb-site__name' },
        h('span', null, title, tag ? h('span', { class: 'mg-tag', text: tag }) : null),
        desc ? h('small', { text: desc }) : null),
      switchEl({
        checked: value, label: title,
        onChange: async (v) => {
          const r = await MG.sendMessage({ action: MSG.PREFS_SET, patch: patch(v) });
          if (!r || !r.success) toast(t('uiSaveFailed'), { error: true });
          await load();
        }
      }));
  }

  function stepBehaviour(pane) {
    const prefs = state ? state.prefs : MG.schema.DEFAULT_PREFS;
    const site = (key, iconName, title, tag) => prefRow({
      iconName, title, tag, value: prefs.platforms[key] !== false, patch: (v) => ({ platforms: { [key]: v } })
    });
    pane.append(
      h('h1', { tabIndex: -1, text: t('onbPrefsTitle') }),
      h('p', { text: t('onbPrefsText') }),
      h('h2', { class: 'onb-sub', text: t('onbPrefsHow') }),
      h('div', { class: 'onb-sites' },
        prefRow({ iconName: 'search', title: t('prefSearchInYears'), desc: t('onbPrefSearchDesc'), value: prefs.searchInYears !== false, patch: (v) => ({ searchInYears: v }) }),
        prefRow({ iconName: 'calendar', title: t('onbPrefYear'), desc: t('onbPrefYearDesc'), value: prefs.showYearBadge !== false, patch: (v) => ({ showYearBadge: v }) }),
        prefRow({ iconName: 'check', title: t('onbPrefBadge'), desc: t('onbPrefBadgeDesc'), value: prefs.showStatusBadge !== false, patch: (v) => ({ showStatusBadge: v }) }),
        prefRow({ iconName: 'eye', title: t('optMarkWatched'), desc: t('onbPrefWatchedDesc'), value: prefs.markWatched !== false, patch: (v) => ({ markWatched: v }) }),
        prefRow({ iconName: 'youtube', title: t('optHideShorts'), desc: t('onbPrefShortsDesc'), value: prefs.cleanup.hideShorts === true, patch: (v) => ({ cleanup: { hideShorts: v } }) })),
      h('h2', { class: 'onb-sub', text: t('onbPrefsSites') }),
      h('div', { class: 'onb-sites' },
        site('youtube', 'youtube', t('platformNameYouTube')),
        site('soundcloud', 'cloud', t('platformNameSoundCloud')),
        site('youtubeMusic', 'music', t('platformNameYouTubeMusic'), t('platformExperimental'))));
  }

  // === Example list ===

  function isOut(year, range) {
    return !!range && (year < range.min || year > range.max);
  }

  function renderDemo() {
    const demo = clear($('demo'));
    const range = period.range;
    const cut = DEMO.filter(d => isOut(d.year, range)).length;
    const label = range ? format.yearSummary(range) : t('rangeAny');
    const tries = h('div', { class: 'mg-quick onb-demo__periods', role: 'group', aria: { label: t('onbDemoPeriods') } },
      PERIODS.map((p, i) => h('button', {
        type: 'button', text: p.label(), aria: { pressed: String(p === period) },
        on: { click: () => { period = p; renderDemo(); $('demo').querySelectorAll('.onb-demo__periods button')[i].focus(); } }
      })));
    demo.append(
      h('div', { class: 'onb-demo__head' },
        h('p', { class: 'onb-demo__title' }, t('onbDemoTitle'), h('small', { text: t('onbDemoSub') })),
        h('span', { class: `mg-band${range ? '' : ' is-off'}`, text: label })),
      tries,
      demoStripFor(range),
      h('ul', { class: 'onb-demo__list' }, DEMO.map(d => {
        const out = isOut(d.year, range);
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
      if (isOut(d.year, range)) slot.hidden++; else slot.kept++;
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
