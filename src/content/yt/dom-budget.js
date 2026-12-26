// MetaGroove YouTube DOM budget: reversible hiding plus the two-stage memory
// saver for huge channels. Registered as MG.yt.domBudget.
//
//   1. strip thumbnails of hidden cards — images are the first thing that
//      exhausts memory on 10k+ video channels;
//   2. past HIDDEN_DOM_LIMIT hidden cards, physically remove the oldest ones
//      from the DOM — display:none nodes still cost their whole subtree and
//      OOM-kill the tab around ~10k cards (seen on Firefox). The runtime is
//      told about every removal so it stays in the hidden/pruned counters.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createDomBudget = function (ctx) {

  // Only this many hidden cards stay in the DOM as reversible display:none
  // nodes; a lockup card subtree is hundreds of DOM nodes.
  const HIDDEN_DOM_LIMIT = 1500;
  const hiddenBuffer = new Set();      // oldest first; a card is in it once
  let removedCount = 0;

  function hideVideo(videoNode) {
    videoNode.style.display = 'none';
    videoNode.setAttribute('data-metagroove-hidden', 'true');

    if (ctx.counters.scanned > ctx.PRUNE_THRESHOLD || ctx.isScanning()) {
      videoNode.querySelectorAll('img').forEach(img => {
        img.removeAttribute('src');
        img.removeAttribute('srcset');
      });
    }

    hiddenBuffer.delete(videoNode);
    hiddenBuffer.add(videoNode);
    while (hiddenBuffer.size > HIDDEN_DOM_LIMIT) {
      const oldest = hiddenBuffer.values().next().value;
      hiddenBuffer.delete(oldest);
      if (oldest && oldest.isConnected) {
        oldest.remove();
        removedCount++;
        ctx.runtime.notePruned(oldest);
      }
    }
  }

  function showVideo(videoNode) {
    if (videoNode.getAttribute('data-metagroove-hidden')) {
      videoNode.removeAttribute('data-metagroove-hidden');
    }
    hiddenBuffer.delete(videoNode);
    if (videoNode.style.display === 'none') {
      videoNode.style.display = '';
    }

    // YouTube's lazy loader never re-sets the thumbnail of a node that was
    // recycled while hidden; the URL is deterministic, so restore it.
    const videoId = videoNode.dataset.mgVid;
    if (videoId && !/^track_/.test(videoId)) {
      videoNode.querySelectorAll('img:not([src])').forEach(img => {
        if (img.closest('yt-thumbnail-view-model, ytd-thumbnail, a[href*="watch"]')) {
          img.src = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        }
      });
    }
  }

  // Drop every hidden card still in the DOM from the buffer (state reset);
  // physically removed ones are unrecoverable without a reload.
  function resetMemoryState() {
    const removedBefore = removedCount;
    hiddenBuffer.clear();
    removedCount = 0;
    return removedBefore;
  }

  return {
    hideVideo,
    showVideo,
    resetMemoryState,
    get removedCount() { return removedCount; },
    get bufferedCount() { return hiddenBuffer.size; }
  };

};
