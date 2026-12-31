// MetaGroove YouTube chips: structural chip discovery (legacy + lockup
// markup), channel sort-order detection and the watch-page "Related videos"
// chip. Registered as MG.yt.chips.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createChips = function (ctx) {

  // Chip discovery is deliberately structural rather than a list of tag names.
  // YouTube ships at least three generations of this control and they are not
  // served to every session: the watch-page chip row renders for some users and
  // not others, so it cannot be inspected reliably. Matching "anything that
  // behaves like a tab" inside the given scope survives a generation we have
  // never seen, which a hard-coded tag list does not.
  function getChips(scope) {
    const root = scope || document;
    const found = [];
    const seen = new Set();
    const add = (el) => { if (el && !seen.has(el)) { seen.add(el); found.push(el); } };

    root.querySelectorAll('yt-chip-cloud-chip-renderer, chip-view-model').forEach(add);
    // Tab-like controls that are not inside a chip element we already collected.
    root.querySelectorAll('[role="tab"]').forEach(el => {
      if (!el.closest('yt-chip-cloud-chip-renderer, chip-view-model')) add(el);
    });

    return found.map(chip => {
      const button = chip.querySelector('button');
      return {
        el: chip,
        text: chip.textContent.trim().toLowerCase(),
        selected: chip.getAttribute('aria-selected') === 'true' ||
                  chip.hasAttribute('selected') ||
                  chip.getAttribute('aria-current') === 'true' ||
                  button?.getAttribute('aria-selected') === 'true' ||
                  !!chip.querySelector('[aria-selected="true"]'),
        // One press, on one element. Pressing the button and everything around
        // it made YouTube load the same list three times over (measured on its
        // own chip component, December 2026).
        click() { (button || chip).click(); },
        hide() { chip.style.display = 'none'; }
      };
    });
  }

  const NEWEST_LABELS = ['più recenti', 'newest', 'most recent', 'latest', 'neueste', 'más recientes', 'plus récents'];
  const OLDEST_LABELS = ['meno recenti', 'oldest', 'alte', 'más antiguos', 'plus anciens'];

  // Identifying the sort chips without depending on the user's language.
  //
  // The continuation token does encode the sort order, but its textual position
  // shifts with the channel id's length and decoding it reliably means parsing
  // an undocumented nested protobuf — tested, too brittle to ship.
  //
  // What is stable is the bar itself: YouTube serves exactly three sort chips
  // in a fixed server-side order (newest, popular, oldest), identical across
  // every locale checked. So labels are tried first, and when they do not match
  // — which is the normal case outside the handful of languages listed above —
  // position is used, but only when the bar has exactly the expected three
  // chips. Anything else is left alone rather than guessed at.
  const SORT_ORDER_BY_POSITION = ['newest', 'popular', 'oldest'];

  function sortOrderOfChip(chip, index, total) {
    if (NEWEST_LABELS.some(k => chip.text.includes(k))) return 'newest';
    if (OLDEST_LABELS.some(k => chip.text.includes(k))) return 'oldest';
    if (total === SORT_ORDER_BY_POSITION.length && index >= 0) {
      return SORT_ORDER_BY_POSITION[index];
    }
    return null;
  }

  // Only the visible page's bar: the previous page stays in the DOM, hidden.
  function getSortChipBar() {
    const root = MG.yt.extract.activeRoot();
    return root.querySelector('ytd-feed-filter-chip-bar-renderer') ||
           root.querySelector('ytd-rich-grid-renderer chip-bar-view-model') ||
           root.querySelector('#header chip-bar-view-model');
  }

  function getCurrentSortOrder() {
    const bar = getSortChipBar();
    if (!bar) return null;
    const chips = getChips(bar);
    for (let i = 0; i < chips.length; i++) {
      if (!chips[i].selected) continue;
      const order = sortOrderOfChip(chips[i], i, chips.length);
      if (order === 'newest' || order === 'oldest') return order;
    }
    return null;
  }

  // === Watch sidebar: "Related videos" chip ===
  // YouTube's sidebar carries a row of feed chips (All / From <channel> /
  // Related videos / For you / ...). Selecting "Related videos" is still the
  // cheapest way to cut algorithmic noise. It is not a filter: like the year
  // labels it works in every tab, also where the filters are off, and it does
  // not depend on the suggestions panel. Its one switch is
  // prefs.exploration.autoSelectRelatedChip.
  //
  // The chips are session-dependent: they do not render for every visitor, and
  // they appear after the sidebar has settled, so this retries for a while and
  // simply does nothing when they never show up.
  //
  // Language: chip labels are localised, and the extension is used worldwide.
  // Matching therefore goes (1) by continuation-token marker, which carries no
  // language at all, then (2) by label across the locales listed below, and it
  // gives up rather than clicking an unidentified chip.

  const RELATED_CHIP_TOKEN_MARKERS = [];   // filled in once a marker is confirmed

  const RELATED_CHIP_LABELS = [
    'related', 'related videos',                       // en
    'video correlati', 'correlati',                    // it
    'ähnliche videos', 'ähnliche', 'passende videos',  // de
    'vídeos relacionados', 'videos relacionados', 'relacionados',   // es / pt
    'vidéos associées', 'associés', 'associées',       // fr
    'gerelateerde videos', 'gerelateerd',              // nl
    'powiązane filmy', 'powiązane',                    // pl
    'ilgili videolar', 'ilgili',                       // tr
    'relaterade videor', 'relaterte videoer',          // sv / no
    'aiheeseen liittyvät', 'relaterede videoer',       // fi / da
    'похожие видео', 'похожие',                        // ru
    'релевантні відео',                                // uk
    'فيديوهات ذات صلة', 'ذات صلة',                      // ar
    'סרטונים קשורים',                                   // he
    'संबंधित वीडियो',                                    // hi
    '関連動画',                                          // ja
    '관련 동영상',                                        // ko
    '相关视频', '相關影片',                               // zh-Hans / zh-Hant
    'วิดีโอที่เกี่ยวข้อง',                                      // th
    'video terkait',                                   // id
    'video liên quan'                                  // vi
  ];

  const MAX_PRESSES = 3;
  let relatedChipVideoId = null;
  let relatedRow = '';
  let relatedPresses = 0;

  // Scope, not tag names, is what broke this before. The chip row is a
  // yt-chip-cloud-chip-renderer set inside an iron-selector[role="tablist"]
  // that is NOT a descendant of ytd-watch-next-secondary-results-renderer, so
  // the old lookup searched a subtree the chips were never in and quietly found
  // nothing. The tablist is the precise anchor and needs no language; the
  // column is kept as a fallback.
  function watchChips() {
    // The reported ancestor chain ended at div#scroll-container without ever
    // reaching #related or #secondary, so scoping to those columns can miss the
    // row entirely. The last resort is the whole visible page: the channel left
    // behind stays in the document, hidden, with its own tabs and chips.
    const page = MG.yt.extract.activeRoot();
    const scopes = [
      ...document.querySelectorAll('#secondary [role="tablist"], #related [role="tablist"]'),
      page.querySelector('yt-chip-cloud-renderer'),
      document.querySelector('#related'),
      document.querySelector('#secondary'),
      ...page.querySelectorAll('[role="tablist"]'),
      page
    ].filter(Boolean);

    for (const scope of scopes) {
      const chips = getChips(scope)
        // Chapters/transcript panels live in the same column and also use chips.
        .filter(chip => !chip.el.closest('ytd-engagement-panel-section-list-renderer'));
      if (chips.length) return chips;
    }
    return [];
  }

  function chipToken(chip) {
    try {
      return chip.el.data?.tapCommand?.innertubeCommand?.continuationCommand?.token || '';
    } catch (e) {
      return '';
    }
  }

  function resetRelatedChip() {
    relatedChipVideoId = null;
  }

  const wantsRelated = () => ctx.getPrefs()?.exploration?.autoSelectRelatedChip !== false;

  // A chip the user picks wins until the next video.
  function onUserClick(event) {
    if (!event.isTrusted || location.pathname !== '/watch') return;
    const chip = event.target.closest?.('yt-chip-cloud-chip-renderer, chip-view-model, [role="tab"]');
    if (chip && watchChips().some(c => c.el === chip || c.el.contains(chip) || chip.contains(c.el))) {
      relatedChipVideoId = new URLSearchParams(location.search).get('v');
    }
  }

  function selectRelatedChip() {
    if (!wantsRelated()) return false;
    if (location.pathname !== '/watch') return false;

    const videoId = new URLSearchParams(location.search).get('v');
    if (!videoId) return false;
    if (relatedChipVideoId === videoId) return true;

    const chips = watchChips();
    if (!chips.length) return false;

    ctx.log('sidebar chips:', chips.map(c => `${c.text}${c.selected ? '*' : ''} [${chipToken(c).slice(-12)}]`));

    let target = chips.find(chip =>
      RELATED_CHIP_TOKEN_MARKERS.some(marker => chipToken(chip).includes(marker)));

    if (!target) {
      target = chips.find(chip => RELATED_CHIP_LABELS.includes(chip.text)) ||
               chips.find(chip => RELATED_CHIP_LABELS.some(label => chip.text.includes(label)));
    }

    if (!target) {
      ctx.log('no "related videos" chip identified among:', chips.map(c => c.text));
      return false;
    }

    if (target.selected) {
      relatedChipVideoId = videoId;
      ctx.log(`"${target.text}" chip already selected`);
      return true;
    }

    // The row is drawn in steps: press it once it has stopped changing, and
    // never keep pressing one that does not answer.
    const row = chips.map(c => c.text).join('|');
    if (row !== relatedRow) { relatedRow = row; return false; }
    if (relatedPresses >= MAX_PRESSES) return true;
    relatedPresses++;

    ctx.log(`selecting "${target.text}" chip`);
    target.click();

    // Only treat it as done once YouTube agrees. Reporting success on a click
    // that changed nothing is how this stayed broken through two releases.
    setTimeout(() => {
      const now = watchChips().find(c => c.text === target.text);
      if (now && now.selected) {
        relatedChipVideoId = videoId;
        ctx.log(`"${target.text}" chip is now selected`);
      } else {
        ctx.log(`"${target.text}" chip did not react to the click; will retry`);
      }
    }, 700);
    return false;
  }

  // The chip row renders well after the rest of the sidebar, so poll briefly
  // instead of assuming it is there on the first look.
  let relatedTimer = null;
  function watchRelatedChip() {
    clearInterval(relatedTimer);   // one watcher, for the video on screen
    relatedRow = '';
    relatedPresses = 0;
    if (location.pathname !== '/watch' || !wantsRelated()) return;
    // The row can render well after the rest of the sidebar, and a click that
    // does not take needs another go, so this runs for a while rather than a
    // fixed handful of tries.
    let attempts = 45;
    const timer = relatedTimer = setInterval(() => {
      if (location.pathname !== '/watch' || --attempts <= 0) return clearInterval(timer);
      if (selectRelatedChip()) clearInterval(timer);
    }, 1000);
  }

  document.addEventListener('click', onUserClick, true);

  return {
    getChips,
    sortOrderOfChip,
    getSortChipBar,
    getCurrentSortOrder,
    watchChips,
    chipToken,
    watchRelatedChip,
    resetRelatedChip,
    selectRelatedChip
  };

};
