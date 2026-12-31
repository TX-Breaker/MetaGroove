// MetaGroove content lifecycle. One implementation of the parts every
// platform used to reinvent with different bugs (per-tab observer vs SPA
// navigation, three hand-copied state resets, hidden cards without a trace):
//
//   - the observer and the navigation watcher ALWAYS run, even when the
//     filters start off, so switching them on from the popup filters new
//     cards and SPA navigations without a reload;
//   - one throttled MutationObserver, not one per feature;
//   - a single state reset instead of three hand-copied ones;
//   - every hidden card carries data-mg-hidden=<ruleId> and a localized
//     data-mg-detail reason (contract §5.3), so "why hidden" and
//     "show hidden" are platform-independent;
//   - the page is interrogable via page/context (stats, scan state,
//     capabilities) and steerable via scan/start, scan/stop, page/revealHidden.
//
// A platform registers with MG.createFilterRuntime({...}) and gets back a
// runtime object; the heavy YouTube behaviours keep their own modules and
// drive the runtime through the same API.

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const MSG = MG.MSG;
  const OBSERVER_THROTTLE_MS = 200;
  const NO_FILTERS = MG.schema.normalizeFilters({});

  MG.createFilterRuntime = function (config) {
    const platform = config.platform;

    let effective = null;      // { enabled, filters } of this tab
    let prefs = null;
    let revision = 0;          // bumps on every state change
    let revealHidden = false;
    let stateChangedAt = 0;    // the last filters/prefs change, for the badge pulse and card fade
    let started = false;

    const hiddenNodes = new Set();
    // Every card marked hidden or shown on this page, for the per-year tally.
    const evaluatedNodes = new Set();
    let prunedByRule = {};
    const stats = { scanned: 0, pruned: 0 };
    const scan = { state: 'idle', mode: null, progress: null, stopReason: '', partial: false };

    // Platforms that run their own pipeline (YouTube) keep the scanned counter
    // internally and hand it over with config.getScanned.
    const scannedCount = () => config.getScanned ? config.getScanned() : stats.scanned;

    const reportToBackground = MG.createStatsReporter(() => ({
      scanned: scannedCount(),
      hidden: hiddenCount()
    }));

    // Every counter change also refreshes the in-page badge, at most once per
    // animation frame.
    function reportStats() {
      reportToBackground();
      refreshUI();
    }

    // === In-page status badge (shared by every platform) ===

    let badge = null;
    let uiFrame = 0;

    // Hidden per rule and every evaluated card per year (shared/page-stats.js),
    // recomputed at most twice a second: the badge refreshes every frame
    // while a channel search runs.
    const tallyCache = MG.pageStats.createTallyCache(computeTally, 500);
    const pageTally = (fresh) => tallyCache.get(fresh);
    function computeTally() {
      const entries = [];
      evaluatedNodes.forEach(node => {
        if (!node.isConnected) { evaluatedNodes.delete(node); return; }
        entries.push({
          id: (node.dataset && node.dataset.mgVid) || null,
          rule: node.getAttribute('data-mg-hidden') || null,
          year: node.getAttribute('data-mg-year') || ''
        });
      });
      return MG.pageStats.tally(entries, prunedByRule);
    }

    function uiState() {
      return {
        enabled: !!(effective && effective.enabled),
        hidden: hiddenCount(),
        scanned: scannedCount(),
        pruned: stats.pruned,
        stateChangedAt,
        // Read by the badge panel only while it is open.
        getTally: () => pageTally(false),
        busy: scan.state === 'running' || !!(config.isBusy && config.isBusy()),
        scan: { ...scan },
        reveal: revealHidden,
        filters: effective ? effective.filters : null,
        prefs: prefs || {},
        // Platform extras for the badge panel: [{ label, value }].
        rows: config.panelRows ? config.panelRows() : []
      };
    }

    function refreshUI() {
      if (!badge || uiFrame) return;
      const run = () => {
        uiFrame = 0;
        try { badge.update(); } catch (e) { /* page tore the host down */ }
      };
      // requestAnimationFrame never fires in a background tab, which left the
      // badge showing a stale "Checking…" until the tab was looked at.
      uiFrame = document.hidden ? setTimeout(run, 250) : requestAnimationFrame(run);
    }

    function startBadge() {
      const caps = config.capabilities ? config.capabilities() : [];
      if (!caps.includes('statusBadge') || !MG.pageUI) return;
      badge = MG.pageUI.createStatusBadge({
        getState: uiState,
        setReveal: (on) => setReveal(on),
        // On or off for this tab; the background answers with STATE_CHANGED.
        setEnabled: (on) => MG.sendMessage({ action: MSG.FILTERS_SET, enabled: on }),
        canStop: () => scan.state === 'running' && !!config.scan,
        stopScan: () => { if (config.scan) config.scan.stop(); }
      });
      refreshUI();
    }

    // Hidden items, counted once per video: the same video can appear in
    // several shelves (YouTube home), and "12 hidden of 10 checked" reads as a
    // bug. Cards without an id (SoundCloud) count one each.
    function hiddenCount() {
      const ids = new Set();
      let anonymous = 0;
      hiddenNodes.forEach(node => {
        // YouTube drops whole feeds when the sort order changes: a node that
        // left the DOM is no longer hidden by us, it is gone.
        if (!node.isConnected) { hiddenNodes.delete(node); return; }
        const id = node.dataset && node.dataset.mgVid;
        if (id) ids.add(id); else anonymous++;
      });
      return ids.size + anonymous + stats.pruned;
    }

    // === Hiding (contract §5.3) ===

    // A hidden card is always marked with its reason; while "show hidden" is
    // on it just stays visible, so cards that arrive during reveal still carry
    // the label and hide as soon as reveal is switched off.
    // range: the item's candidate years ({ min, max }, null for no date);
    // undefined leaves the card's last known year as it is.
    function noteYear(node, range) {
      evaluatedNodes.add(node);
      tallyCache.markDirty();
      if (range === undefined) return;
      try { node.setAttribute('data-mg-year', MG.pageStats.yearAttr(range)); } catch (e) { /* detached */ }
    }

    function markHidden(node, result, range) {
      if (!node.isConnected) return;
      const already = hiddenNodes.has(node);
      noteYear(node, range);
      try {
        node.setAttribute('data-mg-hidden', result.ruleId || 'unknown');
        if (result.detail) node.setAttribute('data-mg-detail', result.detail);
        else node.removeAttribute('data-mg-detail');
      } catch (e) { /* detached mid-flight */ }
      hiddenNodes.add(node);
      if (!revealHidden && !already) hideAfterChange(node, result);
      reportStats();
    }

    // Cards a filter change hides fade out first (160 ms) so the eye sees
    // them go; cards hidden while the page loads or scrolls go at once.
    function hideAfterChange(node, result) {
      const fresh = Date.now() - stateChangedAt < 1500;
      let still = true;
      try { still = globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* no media queries */ }
      if (!fresh || still || !node.isConnected) { config.hide(node, result); return; }
      node.style.setProperty('transition', 'opacity 160ms ease-out');
      node.style.setProperty('opacity', '0');
      setTimeout(() => {
        node.style.removeProperty('transition');
        node.style.removeProperty('opacity');
        if (!revealHidden && node.hasAttribute('data-mg-hidden')) config.hide(node, result);
      }, 170);
    }

    function markShown(node, range) {
      if (node.isConnected) noteYear(node, range);
      // The mark counts too: after a navigation the set starts empty while
      // the platform reuses cards that are still hidden.
      const marked = !!(node.getAttribute && node.hasAttribute('data-mg-hidden'));
      if (marked) {
        node.removeAttribute('data-mg-hidden');
        node.removeAttribute('data-mg-detail');
      }
      if (hiddenNodes.delete(node) || marked) config.show(node);
    }

    // Stops judging a card (an area the user switched off): shown, uncounted.
    function release(node) {
      if (node.hasAttribute('data-mg-hidden')) markShown(node);
      evaluatedNodes.delete(node);
      node.removeAttribute('data-mg-year');
      tallyCache.markDirty();
    }

    // The platform removed a node from the DOM to save memory: it will only
    // come back with a reload, but it still counts as hidden.
    function notePruned(node) {
      if (hiddenNodes.delete(node)) {
        stats.pruned++;
        const rule = node.getAttribute && node.getAttribute('data-mg-hidden');
        if (rule) prunedByRule[rule] = (prunedByRule[rule] || 0) + 1;
      }
      evaluatedNodes.delete(node);
      tallyCache.markDirty();
      reportStats();
    }

    // === Evaluation ===

    // A tab that is off hides nothing, but a platform may still read its cards
    // for what is not a filter (the year on each thumbnail).
    function judging() {
      return !!effective && (effective.enabled || !!(config.readsWhenOff && config.readsWhenOff(prefs || {})));
    }

    // The filters cards are judged by: none while the tab is off.
    function activeFilters() {
      return effective && effective.enabled ? effective.filters : NO_FILTERS;
    }

    // Simple platforms hand over extract(); YouTube installs its own pipeline
    // via config.process and calls markHidden/markShown itself.
    function processNode(node) {
      if (!judging()) return;
      if (!node.isConnected) return;
      if (node.dataset.mgRev === String(revision)) return;
      node.dataset.mgRev = String(revision);

      const data = config.extract(node);
      if (!data) return;
      stats.scanned++;

      const result = MG.evaluate(data, activeFilters());
      const range = MG.yearCandidates(data);
      if (result.hidden) {
        markHidden(node, result, range);
      } else {
        markShown(node, range);
      }
    }

    const pending = new Set();
    let throttleTimer = null;

    function schedule(node) {
      pending.add(node);
      if (!throttleTimer) {
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          const nodes = Array.from(pending);
          pending.clear();
          const process = config.process || processNode;
          nodes.forEach(process);
        }, OBSERVER_THROTTLE_MS);
      }
    }

    function startObserver() {
      if (!config.selectors || started) return;
      started = true;
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            if (node.matches && node.matches(config.selectors)) schedule(node);
            if (node.querySelectorAll) {
              node.querySelectorAll(config.selectors).forEach(schedule);
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    // === State ===

    // Preferences that change what the cards look like. Any other one (theme,
    // panels, badge corner) must not touch them: judging everything again made
    // the hidden cards flash back for a second and a half.
    const CARD_PREFS = ['showYearBadge', 'filterSidebar'];

    function applyPrefs(payload) {
      const before = prefs || {};
      prefs = payload.prefs || prefs;
      applyCleanup();
      config.onPrefs?.(before);
      if (judging() && CARD_PREFS.some(key => before[key] !== prefs[key])) {
        revision++;
        rescanAll();
      }
      reportStats();
    }

    function applyState(payload) {
      if (payload.reason === 'prefs') { applyPrefs(payload); return; }
      effective = payload.effective || effective;
      prefs = payload.prefs || prefs;
      revision++;
      stateChangedAt = Date.now();

      // Everything still in the DOM comes back — via markShown, so the
      // contract attributes (data-mg-hidden/detail) are cleared too; pruned
      // nodes cannot.
      const stale = Array.from(hiddenNodes);
      stale.forEach(node => { if (node.isConnected) markShown(node); });
      hiddenNodes.clear();
      stats.pruned = 0;
      prunedByRule = {};
      tallyCache.markDirty();
      stats.scanned = 0;
      applyCleanup();

      // Changed filters invalidate caches and scans: the platform resets them.
      config.onReapply?.();
      if (judging()) {
        rescanAll();
      }
      reportStats();
    }

    // The same filters, judged again from scratch (the platform learned
    // something about the page).
    function rejudge() {
      revision++;
      rescanAll();
    }

    function rescanAll() {
      if (!config.selectors) return;
      document.querySelectorAll(config.selectors).forEach(config.process || processNode);
    }

    // Reset counters when the SPA shows a different page; the platform hook
    // decides what else to restart (verdicts, scans, panels).
    function handleNavigation() {
      stats.scanned = 0;
      stats.pruned = 0;
      hiddenNodes.clear();
      evaluatedNodes.clear();
      prunedByRule = {};
      tallyCache.markDirty();
      // Cards of a page YouTube shows again were evaluated under the old
      // revision: bump it so the rescan re-marks (and re-counts) them.
      revision++;
      setReveal(false);   // "show hidden" is a look at this page, not a mode
      scan.state = 'idle';
      scan.stopReason = '';
      scan.partial = false;
      config.onNavigate?.();
      reportStats();
    }

    function watchNavigation() {
      let lastHref = location.href;
      (config.navigationEvents || []).forEach(name => {
        window.addEventListener(name, () => {
          if (location.href === lastHref) return;   // spurious re-fire
          lastHref = location.href;
          handleNavigation();
        });
      });
      // Platforms without a navigation event are pushState SPAs: poll the URL.
      if (!config.navigationEvents || config.navigationEvents.length === 0) {
        setInterval(() => {
          if (location.href !== lastHref) {
            lastHref = location.href;
            handleNavigation();
          }
        }, 1000);
      }
    }

    // === Scan state (owned by the platform's scan modules) ===

    function setScanState(patch) {
      Object.assign(scan, patch);
      reportStats();
    }

    // === Show hidden ===
    // Hidden cards belong to the platform's DOM, so the dimming and the reason
    // label come from one small global stylesheet keyed on html[data-mg-reveal]
    // and the contract attributes; the text is data-mg-detail (localized).

    function setReveal(on) {
      revealHidden = !!on;
      const root = document.documentElement;
      if (revealHidden) {
        if (!document.getElementById('metagroove-reveal-css') && MG.uiRevealCss) {
          const style = document.createElement('style');
          style.id = 'metagroove-reveal-css';
          style.textContent = MG.uiRevealCss;
          (document.head || root).appendChild(style);
        }
        root.setAttribute('data-mg-reveal', '');
        hiddenNodes.forEach(node => { if (node.isConnected) config.show(node); });
      } else {
        root.removeAttribute('data-mg-reveal');
        hiddenNodes.forEach(node => {
          if (node.isConnected) {
            config.hide(node, { ruleId: node.getAttribute('data-mg-hidden'), detail: node.getAttribute('data-mg-detail') });
          }
        });
      }
      reportStats();
    }

    // === Page cleanup (prefs.cleanup) ===
    // config.cleanup maps a prefs.cleanup key to the <html> attribute the
    // rules in content/ui-cleanup.css are keyed on. Paused means untouched.

    // Shorts cards carry neither length nor date to judge, so the page rule
    // takes them when the filters rule them all out: a minimum length of a
    // minute or more, or years that end before Shorts existed (late 2020).
    function filtersOutShorts() {
      const { duration: d, year: y } = (effective && effective.filters) || {};
      return !!((d && d.enabled && d.minSec >= 60) || (y && y.enabled && y.max && y.max < 2020));
    }

    function applyCleanup() {
      const root = document.documentElement;
      const wanted = prefs && prefs.cleanup ? prefs.cleanup : {};
      const active = !!(effective && effective.enabled);
      const flags = Object.entries(config.cleanup || {})
        .map(([key, attr]) => [attr, wanted[key] === true || (key === 'hideShorts' && filtersOutShorts())])
        .concat(effective && config.pageFlags ? Object.entries(config.pageFlags(effective.filters, prefs || {})) : []);
      let any = false;
      flags.forEach(([attr, wantedOn]) => {
        const on = active && wantedOn;
        any = any || on;
        if (on) root.setAttribute(attr, '');
        else root.removeAttribute(attr);
      });
      if (any && !document.getElementById('metagroove-cleanup-css') && MG.uiCleanupCss) {
        const style = document.createElement('style');
        style.id = 'metagroove-cleanup-css';
        style.textContent = MG.uiCleanupCss;
        (document.head || root).appendChild(style);
      }
    }

    // === Messages ===

    const messageHandlers = {
      [MSG.STATE_CHANGED](message) {
        applyState(message);
        return { success: true };
      },

      [MSG.PAGE_CONTEXT]() {
        return {
          success: true,
          platform,
          pageType: config.detectPageType ? config.detectPageType() : 'other',
          stats: {
            scanned: scannedCount(),
            hidden: hiddenCount(),
            pruned: stats.pruned,
            ...pageTally(true)
          },
          // Something the user should know about this page, already localized.
          notice: config.notice ? config.notice() : null,
          // Still evaluating (a rescan after a change, a channel search):
          // the popup waits for the count to settle before it answers.
          busy: scan.state === 'running' || !!(config.isBusy && config.isBusy()),
          scan: { ...scan },
          capabilities: config.capabilities ? config.capabilities() : [],
          // What the page is about (for "+ add this channel"); null when unknown.
          page: config.pageInfo ? config.pageInfo() : null,
          revealHidden
        };
      },

      [MSG.REVEAL_HIDDEN](message) {
        setReveal(message.on);
        return { success: true, on: revealHidden };
      },

      [MSG.SCAN_START](message) {
        if (!config.scan) return { success: false, error: 'scan not supported' };
        scan.mode = message.mode || null;
        scan.state = 'running';
        scan.stopReason = '';
        scan.partial = false;
        if (config.scan.start(message.mode) === false) {
          scan.state = 'idle';
          reportStats();
          return { success: false, error: 'nothing to search' };
        }
        return { success: true };
      },

      [MSG.SCAN_STOP]() {
        if (!config.scan) return { success: false, error: 'scan not supported' };
        config.scan.stop();
        return { success: true };
      },

      [MSG.LEGACY_GET_STATS]() {
        return {
          success: true,
          scanned: scannedCount(),
          hidden: hiddenCount()
        };
      },

      ...(config.messages || {})
    };

    // === Init ===

    async function init() {
      MG.listen(messageHandlers);

      const response = await MG.sendMessage({ action: MSG.STATE_GET, openedFromLink: openedFromLink() });
      if (response && response.success) {
        effective = response.effective;
        prefs = response.prefs;
      }

      startObserver();
      watchNavigation();
      applyCleanup();
      config.onReady?.();
      startBadge();
      document.addEventListener('visibilitychange', refreshOffTab);
      if (judging()) rescanAll();
      if (effective && effective.enabled) config.onStart?.();
    }

    // A new tab keeps the filters of the tab it was opened from only when a
    // link led here: a bookmark or a typed address has no referrer.
    function openedFromLink() {
      try { return /(^|\.)(youtube|soundcloud)\.com$/.test(new URL(document.referrer).hostname); } catch (e) { return false; }
    }

    // Filters changed elsewhere are not sent to a tab that is off; its badge
    // offers the ones used last, so it asks when the user comes back to it.
    async function refreshOffTab() {
      if (document.hidden || (effective && effective.enabled)) return;
      const response = await MG.sendMessage({ action: MSG.STATE_GET });
      if (!response || !response.success || (effective && effective.enabled)) return;
      if (response.effective.enabled) { applyState(response); return; }
      effective = response.effective;
      refreshUI();
    }

    return {
      init,
      applyState,
      rescanAll,
      rejudge,
      schedule,
      processNode,
      markHidden,
      markShown,
      release,
      notePruned,
      setScanState,
      reportStats,
      refreshUI,
      setReveal,
      watchForNodes: startObserver,
      scanState: () => ({ ...scan }),
      get effective() { return effective; },
      judging,
      activeFilters,
      get prefs() { return prefs; },
      get revealHidden() { return revealHidden; },
      get revision() { return revision; },
      get stats() { return { ...stats, hidden: hiddenCount() - stats.pruned }; }
    };

  };

})();
