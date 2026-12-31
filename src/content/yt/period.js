// MetaGroove on YouTube's search and home: keeps them inside the chosen years.
//
// Search: a page of results from today, filtered to 2010-2012, is an empty
// page. The search is asked again with YouTube's own date words, once, in
// place of the first one (Back still goes where the user came from). Turning
// the years off, or pausing, asks the plain search again.
//
// Home: YouTube only recommends recent videos there and takes no dates, so a
// card says it and links to the most watched videos of those years.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createPeriod = function (ctx) {

  // The words added to this tab's search. Kept in the page's own session
  // storage because the search page is loaded again.
  const ADDED_KEY = 'metagroove-search-years';
  const TOPICS = ['periodTopicMusic', 'periodTopicGames', 'periodTopicComedy', 'periodTopicFilm'];

  let host = null;
  let timer = null;

  function activeYears() {
    const effective = ctx.getEffective();
    const year = effective && effective.enabled && effective.filters ? effective.filters.year : null;
    return year && year.enabled ? year : null;
  }

  // === Search ===

  function readAdded() {
    try { return sessionStorage.getItem(ADDED_KEY) || ''; } catch (e) { return ''; }
  }

  // Every word added in this tab is remembered, so an older search reached
  // with Back can still be put right.
  function noteAdded(words) {
    const all = new Set(`${readAdded()} ${words}`.split(' ').filter(Boolean));
    try { sessionStorage.setItem(ADDED_KEY, [...all].join(' ')); return true; } catch (e) { return false; }
  }

  function applySearch() {
    if (location.pathname !== '/results') return false;
    const url = new URL(location.href);
    const query = url.searchParams.get('search_query') || '';
    if (!query) return false;
    const years = ctx.getPrefs()?.searchInYears === false ? null : activeYears();
    const wanted = MG.period.searchQuery(query, readAdded(), years);
    // Without the note of what was added it could not be taken out again.
    if (wanted.added && !noteAdded(wanted.added)) return false;
    if (wanted.query === query) { showPlainQuery(wanted); return false; }
    url.searchParams.set('search_query', wanted.query);
    ctx.log('search asked again inside the years:', wanted.query);
    location.replace(url.href);
    return true;
  }

  // The search box keeps the words the user typed.
  function showPlainQuery({ query, added }) {
    if (!added) return;
    const box = document.querySelector('input[name="search_query"], input#search');
    if (box && box !== document.activeElement && box.value.trim() === query) box.value = MG.period.strip(query, added);
  }

  // === Home ===

  function removeCard() {
    if (host) MG.pageUI.releaseHost(host);
    host = null;
  }

  function renderHome() {
    const years = location.pathname === '/' ? activeYears() : null;
    const mount = years && document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) #primary');
    if (!mount) { removeCard(); return; }
    const { h } = MGUI;
    const label = MGUI.format.yearSummary(years);
    if (host && host.isConnected && host.dataset.years === label) return;
    removeCard();
    const created = MG.pageUI.createHost('metagroove-home');
    host = created.host;
    host.dataset.years = label;
    host.style.margin = '24px 24px 8px';
    created.root.append(h('section', { class: 'mgh', aria: { label: 'MetaGroove' } },
      h('span', { class: 'mg-band mgh-years', text: label }),
      h('div', { class: 'mgh-text' },
        h('h2', { text: MG.t('homeTitle', [label]) }),
        h('p', { text: ctx.getPrefs()?.searchInYears === false ? MG.t('homeTextPlain') : MG.t('homeText') })),
      h('nav', { class: 'mgh-links', aria: { label: MG.t('homeLinks', [label]) } },
        TOPICS.map(key => h('a', { class: 'mg-btn', href: MG.period.topUrl(MG.t(key), years), text: MG.t(key) })))));
    mount.prepend(host);
  }

  // === Lifecycle ===

  // YouTube draws the page a moment after it changes the address.
  function onPage() {
    if (applySearch()) return;
    renderHome();
    clearTimeout(timer);
    timer = setTimeout(() => { if (!applySearch()) renderHome(); }, 1200);
  }

  // Years are typed a digit at a time: wait until they settle.
  function onChange() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!applySearch()) renderHome(); }, 600);
  }

  // The address changes before the results are drawn: act as soon as it does.
  ['yt-navigate-start', 'yt-page-data-fetched'].forEach(name => window.addEventListener(name, () => {
    if (ctx.getEffective()) applySearch();
  }));

  return { onPage, onChange };

};
