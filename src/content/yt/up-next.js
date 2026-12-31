// MetaGroove at the end of a video: what plays next stays inside the filters.
//
// YouTube's autoplay picks its next video on its own, usually a recent one, so
// a tab in 2012 walks back to today by itself. When autoplay is on, the first
// suggestion the filters kept plays instead; without one, a search from the
// video just played; without that, playback stops. Playlists and mixes go on
// as they are: the user chose them.
//
// Tied to "Filter suggestions" (prefs.filterSidebar): who wants YouTube's
// suggestions as they are gets its autoplay and its end screen too.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createUpNext = function (ctx) {

  const PAUSE_MS = 5000;
  const played = new Set();      // never the same two videos in circles

  function wanted(filters, prefs) {
    return !!(prefs && prefs.filterSidebar !== false && MG.schema.hasActiveFilters(filters));
  }

  function active() {
    const effective = ctx.getEffective();
    return !!(effective && effective.enabled && wanted(effective.filters, ctx.getPrefs()));
  }

  const autoplayOn = () => !!document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');

  // The first suggestion that was judged and kept.
  function fromSidebar() {
    const yearOn = ctx.getEffective().filters.year.enabled;
    for (const card of ctx.extract.activeRoot().querySelectorAll('#secondary [data-mg-vid], #related [data-mg-vid]')) {
      const id = card.dataset.mgVid;
      if (id.length !== 11 || played.has(id) || card.hasAttribute('data-mg-hidden')) continue;
      if (yearOn && !card.getAttribute('data-mg-year')) continue;
      const link = card.querySelector('a[href*="/watch?v="]');
      if (link) return { id, link };
    }
    return null;
  }

  // At the end YouTube counts down about eight seconds, then moves on. Its
  // Cancel button is always in the page but answers only during the countdown:
  // the player loses this class when it starts and has it back once cancelled.
  const CANCELLED = 'ytp-autonav-endscreen-cancelled-state';

  function stopAutoplay(player, video) {
    let left = 60;
    const timer = setInterval(() => {
      if (!video.ended || --left < 0) { clearInterval(timer); return; }
      if (player.classList.contains(CANCELLED)) return;
      player.querySelector('.ytp-autonav-endscreen-upnext-cancel-button')?.click();
    }, 100);
  }

  async function onEnded(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || location.pathname !== '/watch') return;
    const player = video.closest('#movie_player');
    if (!player || player.classList.contains('ad-showing')) return;
    const here = new URLSearchParams(location.search);
    if (here.get('list') || !active() || !autoplayOn()) return;

    played.add(here.get('v'));
    stopAutoplay(player, video);
    // The same pause YouTube leaves, to replay or go elsewhere.
    const pause = new Promise(resolve => setTimeout(resolve, PAUSE_MS));
    const kept = fromSidebar();
    const next = kept ? kept.id : await ctx.exploration.findNext(played);
    await pause;
    const same = location.pathname === '/watch' && new URLSearchParams(location.search).get('v') === here.get('v');
    if (!next || !same || !video.ended || !active()) return;
    ctx.log('up next inside the filters:', next);
    // A plain address when the card is gone or carries a mix along.
    if (kept && kept.link.isConnected && !/[?&]list=/.test(kept.link.href)) kept.link.click();
    else location.assign(`/watch?v=${next}`);
  }

  function start() {
    document.addEventListener('ended', onEnded, true);
  }

  return { start, wanted };

};
