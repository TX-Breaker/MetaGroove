// MetaGroove watched marks: a full red bar along the bottom of the thumbnail,
// like YouTube's own, on every video the user has already watched. YouTube
// forgets after a while; this memory (background/watched.js) does not. Watched
// videos are only marked, never hidden, and the marks do not depend on the
// filters: they show in every YouTube tab.
//
// A video is learned when half of it, or ten minutes, has really been played,
// and when a card carries YouTube's own red bar past the half.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createWatched = function (ctx) {

  const ENOUGH_SEC = 600;
  const FLUSH_MS = 400;
  const known = new Map();       // videoId -> watched?, for the videos this page showed
  const waiting = new Set();     // cards to look at
  let timer = null;
  let observer = null;

  const enabled = () => ctx.getPrefs()?.markWatched !== false;

  // === Marking cards ===

  function unmark(card) {
    card.querySelectorAll('.metagroove-watched').forEach(el => el.remove());
  }

  function mark(card) {
    const thumb = card.querySelector('yt-thumbnail-view-model, ytd-thumbnail, a#thumbnail');
    if (!thumb || thumb.querySelector('.metagroove-watched')) return;
    if (getComputedStyle(thumb).position === 'static') thumb.style.position = 'relative';
    const bar = document.createElement('div');
    bar.className = 'metagroove-watched';
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', MG.t('watchedLabel'));
    Object.assign(bar.style, {
      position: 'absolute', left: '0', right: '0', bottom: '0', height: '4px',
      background: '#f03', zIndex: '2', pointerEvents: 'none'
    });
    thumb.append(bar);
  }

  // How much of the video YouTube's own bar says was watched, 0 to 1.
  function youtubeProgress(card) {
    const bar = card.querySelector(
      'yt-thumbnail-overlay-progress-bar-view-model [style*="width"], ytd-thumbnail-overlay-resume-playback-renderer #progress');
    const width = bar ? /^([\d.]+)%$/.exec(bar.style.width) : null;
    return width ? Number(width[1]) / 100 : 0;
  }

  // Video ids are 11 characters; longer ones are playlists and mixes.
  function idOf(card) {
    const id = ctx.extract.extractVideoId(card);
    return id && id.length === 11 ? id : null;
  }

  async function flush() {
    timer = null;
    const cards = [...waiting].filter(card => card.isConnected);
    waiting.clear();
    if (!enabled()) return;
    const ask = new Set();
    const learned = new Set();
    for (const card of cards) {
      const id = idOf(card);
      if (!id) continue;
      if (!known.has(id)) ask.add(id);
      if (!known.get(id) && youtubeProgress(card) >= 0.5) learned.add(id);
    }
    if (ask.size) {
      const response = await MG.sendMessage({ action: MG.MSG.WATCHED_CHECK, ids: [...ask] });
      if (!response || !response.success) return;
      ask.forEach(id => known.set(id, false));
      response.watched.forEach(id => known.set(id, true));
    }
    const fresh = [...learned].filter(id => !known.get(id));
    if (fresh.length) remember(fresh);
    // YouTube reuses a card for another video: its mark goes with the old one.
    for (const card of cards) {
      if (known.get(idOf(card))) mark(card); else unmark(card);
    }
  }

  function queue(node) {
    waiting.add(ctx.extract.normalizeContainer(node));
    if (!timer) timer = setTimeout(flush, FLUSH_MS);
  }

  function queueAll() {
    document.querySelectorAll(ctx.extract.VIDEO_SELECTORS).forEach(queue);
  }

  function remember(ids) {
    ids.forEach(id => known.set(id, true));
    // A private window leaves no trace here either.
    if (chrome.extension && chrome.extension.inIncognitoContext) return;
    MG.sendMessage({ action: MG.MSG.WATCHED_ADD, ids });
  }

  // === Watching ===

  let current = { id: null, played: 0, at: 0, done: false };

  // The video in the main player: also while it plays small in a corner of
  // another page. Previews on cards are other players.
  function playingId(video) {
    if (video.closest('#shorts-player')) return (/^\/shorts\/([\w-]{11})/.exec(location.pathname) || [])[1] || null;
    const player = video.closest('#movie_player');
    if (!player || player.classList.contains('ad-showing')) return null;
    if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v');
    return current.id;
  }

  // Only time that went by at playing pace counts, not jumps.
  function onTime(event) {
    const video = event.target;
    if (!enabled() || !(video instanceof HTMLVideoElement)) return;
    const id = playingId(video);
    if (!id) return;
    const now = video.currentTime;
    if (current.id !== id) { current = { id, played: 0, at: now, done: known.get(id) === true }; return; }
    const step = now - current.at;
    current.at = now;
    if (current.done || step <= 0 || step > 2 * Math.max(1, video.playbackRate)) return;
    current.played += step;
    const enough = Number.isFinite(video.duration) ? Math.min(video.duration / 2, ENOUGH_SEC) : ENOUGH_SEC;
    if (current.played < enough) return;
    current.done = true;
    remember([id]);
    queueAll();
  }

  // === Lifecycle ===

  function start() {
    document.addEventListener('timeupdate', onTime, true);
    // Cards arrive, and existing ones get a new picture, as added nodes.
    observer = new MutationObserver((mutations) => {
      if (!enabled()) return;
      for (const { addedNodes } of mutations) {
        for (const node of addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE || node.classList.contains('metagroove-watched')) continue;
          const card = node.closest(ctx.extract.VIDEO_SELECTORS);
          if (card) queue(card);
          else node.querySelectorAll(ctx.extract.VIDEO_SELECTORS).forEach(queue);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    if (enabled()) queueAll();
  }

  function onPage() {
    if (observer && enabled()) setTimeout(queueAll, 1200);
  }

  function onPrefs() {
    if (enabled()) queueAll();
    else document.querySelectorAll('.metagroove-watched').forEach(el => el.remove());
  }

  return { start, onPage, onPrefs };

};
