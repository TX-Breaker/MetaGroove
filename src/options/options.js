// MetaGroove options: five sections (General, Behaviour, Presets, Data,
// Advanced; Playback too in the personal build), each preference in exactly one place. Rows save themselves and
// confirm next to the control. Destructive actions confirm inline and say
// exactly what goes; imports show what a file contains before anything is
// replaced.
//
// Contract only: state/get, prefs/set, preset/*, filters/set, cache/*,
// data/*, secrets/*, apikey/verify.

(function () {
  'use strict';

  const { h, icon, clear, switchEl, segmented, toast, banner, savedIndicator, format } = MGUI;
  const t = MG.t;
  const MSG = MG.MSG;
  const $ = (id) => document.getElementById(id);
  const isFirefox = /firefox/i.test(navigator.userAgent);

  const S = { prefs: null, presets: [], lastFilters: null, shortcut: '' };

  const TABS = [
    { id: 'general', icon: 'sliders', label: 'optTabGeneral', render: renderGeneral },
    { id: 'behavior', icon: 'eye', label: 'optTabBehavior', render: renderBehavior },
    ...(MG.hasPlayback() ? [{ id: 'playback', icon: 'play', label: 'optTabPlayback', render: renderPlayback }] : []),
    { id: 'presets', icon: 'layers', label: 'optTabPresets', render: renderPresets },
    { id: 'data', icon: 'database', label: 'optTabData', render: renderData },
    { id: 'advanced', icon: 'key', label: 'optTabAdvanced', render: renderAdvanced }
  ];

  // === State ===

  async function load() {
    const r = await MG.sendMessage({ action: MSG.STATE_GET });
    if (!r || !r.success) throw new Error('state/get failed');
    S.prefs = r.prefs;
    S.presets = r.presets || [];
    S.lastFilters = r.lastFilters;
  }

  async function setPrefs(patch, indicator) {
    const r = await MG.sendMessage({ action: MSG.PREFS_SET, patch });
    if (indicator) indicator.flash(!!(r && r.success));
    await load();
    return r;
  }

  // === Building blocks ===

  function panel(titleKey, introKey) {
    return h('section', { class: 'op-panel' },
      h('div', { class: 'op-panel__head' },
        h('h2', { text: t(titleKey) }),
        introKey ? h('p', { text: t(introKey) }) : null));
  }

  function group(titleKey, ...rows) {
    return h('div', { class: 'op-group', role: 'group', aria: { label: t(titleKey) } },
      h('h3', { text: t(titleKey) }), rows);
  }

  // A settings row: text on the left, control(s) and a saved indicator on the
  // right. Rows carry no icons: the title says what the row is.
  function row({ title, desc, tag, controls = [], indicator }) {
    return h('div', { class: 'op-row' },
      h('div', { class: 'op-row__text' },
        h('p', { class: 'op-row__title' }, title, tag ? h('span', { class: 'mg-tag', text: tag }) : null),
        desc ? h('p', { class: 'op-row__desc', text: desc }) : null),
      h('div', { class: 'op-row__controls' }, indicator || null, controls));
  }

  // A row with a switch bound to a preference path such as 'exploration.panelOpen'.
  function prefSwitch({ path, title, desc, iconName, tag, extra = [] }) {
    const indicator = savedIndicator();
    const value = path.split('.').reduce((o, k) => (o ? o[k] : undefined), S.prefs);
    const control = switchEl({
      checked: value !== false, label: title,
      onChange: (v) => setPrefs(buildPatch(path, v), indicator)
    });
    return row({ iconName, title, desc, tag, controls: [...extra, control], indicator });
  }

  function buildPatch(path, value) {
    const keys = path.split('.');
    const patch = {};
    let node = patch;
    keys.forEach((k, i) => { node[k] = i === keys.length - 1 ? value : {}; node = node[k]; });
    return patch;
  }

  function download(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  // === General ===

  function renderGeneral() {
    const p = panel('optTabGeneral', 'optGeneralIntro');

    const themeIndicator = savedIndicator();
    const theme = segmented({
      label: t('menuTheme'), value: MGTheme.get(),
      options: [
        { value: 'auto', label: t('theme_auto'), icon: 'contrast' },
        { value: 'light', label: t('theme_light'), icon: 'sun' },
        { value: 'dark', label: t('theme_dark'), icon: 'moon' }
      ],
      onChange: (v) => { MGTheme.set(v); themeIndicator.flash(true); paintSwatches(); }
    });
    // What each theme looks like: paper, a card, your range and a hidden bar.
    const swatches = h('div', { class: 'op-swatches', aria: { hidden: true } },
      ['auto', 'light', 'dark'].map(m => h('span', { class: `op-swatch op-swatch--${m}`, data: { mode: m } },
        h('i', { class: 'op-swatch__pill' }), h('i', { class: 'op-swatch__bar' }))));
    const paintSwatches = () => swatches.querySelectorAll('.op-swatch').forEach(sw => sw.classList.toggle('is-on', sw.dataset.mode === MGTheme.get()));
    paintSwatches();

    const platforms = [
      { key: 'youtube', iconName: 'youtube', title: t('platformNameYouTube'), desc: t('optPlatformYouTubeDesc') },
      { key: 'soundcloud', iconName: 'cloud', title: t('platformNameSoundCloud'), desc: t('optPlatformSoundCloudDesc') },
      { key: 'youtubeMusic', iconName: 'music', title: t('platformNameYouTubeMusic'), desc: t('optPlatformYouTubeMusicDesc'), tag: t('platformExperimental') }
    ].map(pl => prefSwitch({ path: `platforms.${pl.key}`, title: pl.title, desc: pl.desc, iconName: pl.iconName, tag: pl.tag }));

    const shortcut = S.shortcut ? h('span', { class: 'mg-kbd', text: S.shortcut }) : h('span', { class: 'op-row__desc', text: t('shortcutNone') });
    const change = isFirefox
      ? h('p', { class: 'op-row__desc', text: t('optShortcutFirefox') })
      : h('button', {
        type: 'button', class: 'mg-btn mg-btn--sm',
        on: { click: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) }
      }, t('optShortcutChange'));

    p.append(
      group('optGroupAppearance', row({ iconName: 'contrast', title: t('menuTheme'), desc: t('optThemeDesc'), controls: [swatches, theme], indicator: themeIndicator })),
      group('optGroupPlatforms', ...platforms, h('p', { class: 'op-note', text: t('optPlatformsReload') })),
      group('optGroupShortcut', row({ iconName: 'keyboard', title: t('optShortcutTitle'), desc: t('optShortcutDesc'), controls: [shortcut, change] })),
      group('optGroupHelp',
        row({
          iconName: 'spark', title: t('menuWelcome'), desc: t('optWelcomeDesc'),
          controls: [h('button', { type: 'button', class: 'mg-btn mg-btn--sm', on: { click: () => chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') }) } }, t('uiOpen'))]
        }),
        row({
          iconName: 'book', title: t('menuGuide'), desc: t('optGuideDesc'),
          controls: [h('button', { type: 'button', class: 'mg-btn mg-btn--sm', on: { click: () => chrome.tabs.create({ url: chrome.runtime.getURL('guide/guide.html') }) } }, t('uiOpen'))]
        }))
    );
    return p;
  }

  // === Behaviour ===

  function renderBehavior() {
    const p = panel('optTabBehavior', 'optBehaviorIntro');

    const cornerIndicator = savedIndicator();
    const corner = segmented({
      label: t('optBadgeCorner'), value: S.prefs.statusBadgeCorner || 'br',
      options: [
        { value: 'tl', icon: 'cornerTl', ariaLabel: t('optCornerTopLeft'), title: t('optCornerTopLeft') },
        { value: 'tr', icon: 'cornerTr', ariaLabel: t('optCornerTopRight'), title: t('optCornerTopRight') },
        { value: 'bl', icon: 'cornerBl', ariaLabel: t('optCornerBottomLeft'), title: t('optCornerBottomLeft') },
        { value: 'br', icon: 'cornerBr', ariaLabel: t('optCornerBottomRight'), title: t('optCornerBottomRight') }
      ],
      onChange: (v) => { setPrefs({ statusBadgeCorner: v }, cornerIndicator); cornerPreview.dataset.corner = v; }
    });
    const cornerPreview = h('div', { class: 'op-page-preview', data: { corner: S.prefs.statusBadgeCorner || 'br' }, role: 'img', aria: { label: t('previewBadgeCorner') } },
      h('i', { class: 'op-page-preview__grid' }), h('i', { class: 'op-page-preview__pill' }));

    const scanIndicator = savedIndicator();
    const scanSelect = h('select', { class: 'mg-select', id: 'scanMode', aria: { label: t('optScanDefault') } },
      [['ask', 'optScanAsk'], ['full', 'scanModeFull'], ['index', 'scanModeIndex']].map(([value, key]) => {
        const current = S.prefs.channelScan.defaultMode === 'progressive' ? 'ask' : S.prefs.channelScan.defaultMode;
        return h('option', { value, text: t(key), selected: current === value });
      }));
    scanSelect.addEventListener('change', () => setPrefs({ channelScan: { defaultMode: scanSelect.value } }, scanIndicator));

    p.append(
      group('optGroupPeriod',
        prefSwitch({ path: 'searchInYears', title: t('prefSearchInYears'), desc: t('prefSearchInYearsDesc'), iconName: 'search' }),
        prefSwitch({ path: 'filterSidebar', title: t('prefFilterSidebar'), desc: t('optFilterSidebarDesc'), iconName: 'sliders' }),
        prefSwitch({ path: 'keepSubscriptions', title: t('optKeepSubscriptions'), desc: t('optKeepSubscriptionsDesc'), iconName: 'calendar' }),
        prefSwitch({ path: 'cleanup.hideShorts', title: t('optHideShorts'), desc: t('optHideShortsDesc'), iconName: 'youtube' })),
      group('optGroupInPage',
        prefSwitch({ path: 'showYearBadge', title: t('optYearBadge'), desc: t('optYearBadgeDesc'), iconName: 'calendar',
          extra: [h('span', { class: 'op-sample', aria: { hidden: true } }, t('previewYearBadge'), h('b', { text: String(new Date().getFullYear() - 13) }))] }),
        prefSwitch({ path: 'markWatched', title: t('optMarkWatched'), desc: t('optMarkWatchedDesc'), iconName: 'eye',
          extra: [h('span', { class: 'op-sample op-sample--watched', aria: { hidden: true } })] }),
        prefSwitch({ path: 'showStatusBadge', title: t('optStatusBadge'), desc: t('optStatusBadgeDesc'), iconName: 'check' }),
        row({ iconName: 'layers', title: t('optBadgeCorner'), desc: t('optBadgeCornerDesc'), controls: [cornerPreview, corner], indicator: cornerIndicator })),
      group('optGroupSuggestions',
        prefSwitch({ path: 'exploration.enabled', title: t('suggestTitle'), desc: t('optSuggestDesc'), iconName: 'spark' }),
        prefSwitch({ path: 'exploration.panelOpen', title: t('optSuggestOpen'), desc: t('optSuggestOpenDesc'), iconName: 'eye' }),
        prefSwitch({ path: 'exploration.autoSelectRelatedChip', title: t('prefRelatedChip'), desc: t('optRelatedChipDesc'), iconName: 'check' })),
      group('optGroupChannels',
        row({ iconName: 'scan', title: t('optScanDefault'), desc: t('optScanDefaultDesc'), controls: [scanSelect], indicator: scanIndicator }),
        prefSwitch({ path: 'autoPickSortOrder', title: t('optSortOrder'), desc: t('optSortOrderDesc'), iconName: 'sort' })),
      group('optGroupCleanup',
        prefSwitch({ path: 'cleanup.hideReposts', title: t('optHideReposts'), desc: t('optHideRepostsDesc'), iconName: 'cloud' }),
        h('p', { class: 'op-note', text: t('optCleanupNote') }))
    );
    return p;
  }

  // === Playback ===
  // Only here, on purpose: swapping the video streams is a deliberate choice,
  // not a popup toggle to flip by accident.

  function renderPlayback() {
    const p = panel('optTabPlayback', 'optPlaybackIntro');
    const spoof = S.prefs.spoofStreams || { enabled: false, client: 'ANDROID_VR' };

    const enabledIndicator = savedIndicator();
    const enabledSwitch = switchEl({
      checked: spoof.enabled === true, label: t('optSpoofTitle'),
      onChange: (v) => setPrefs({ spoofStreams: { enabled: v } }, enabledIndicator)
    });

    const clientIndicator = savedIndicator();
    const client = segmented({
      label: t('optSpoofClient'), value: spoof.client,
      options: [
        { value: 'ANDROID_VR', label: 'Android VR' },
        { value: 'VISIONOS', label: 'visionOS' }
      ],
      onChange: (v) => setPrefs({ spoofStreams: { client: v } }, clientIndicator)
    });

    p.append(
      group('optGroupStreams',
        row({ iconName: 'wave', title: t('optSpoofTitle'), desc: t('optSpoofDesc'), tag: t('platformExperimental'), controls: [enabledSwitch], indicator: enabledIndicator }),
        row({ iconName: 'layers', title: t('optSpoofClient'), desc: t('optSpoofClientDesc'), controls: [client], indicator: clientIndicator })),
      group('optSpoofNoteTitle',
        h('ul', { class: 'op-steps' },
          ['optSpoofNoteTabs', 'optSpoofNoteKeep', 'optSpoofNoteOthers', 'optSpoofNoteFallback', 'optSpoofNoteBadge', 'optSpoofNoteUnofficial']
            .map(key => h('li', { text: t(key) }))))
    );
    return p;
  }

  // === Presets ===

  function renderPresets() {
    const p = panel('optTabPresets', 'optPresetsIntro');
    const list = h('div', { class: 'op-presets' });
    const box = h('div', { class: 'op-group' }, list);

    const presets = S.presets.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (!presets.length) {
      list.append(h('div', { class: 'mg-empty' },
        h('h2', { text: t('optPresetsEmptyTitle') }),
        h('p', { text: t('optPresetsEmptyText') })));
    }
    presets.forEach(preset => list.append(presetItem(preset)));

    const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    importInput.addEventListener('change', async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || data.metagroovePreset !== 1 || !data.name || !data.filters) throw new Error('not a preset');
        const exists = S.presets.some(x => x.name === data.name);
        const name = exists ? t('optPresetCopyName', [data.name]) : data.name;
        await MG.sendMessage({ action: MSG.PRESET_SAVE, name, filters: data.filters });
        await load();
        rerender();
        toast(t('presetSaved', [name]));
      } catch (e) {
        toast(t('optPresetImportFailed'), { error: true });
      }
    });

    p.append(box, h('div', { class: 'op-actions' },
      h('button', {
        type: 'button', class: 'mg-btn',
        on: { click: () => savePresetFromLast() }
      }, icon('plus', 14), t('optPresetFromLast')),
      h('button', { type: 'button', class: 'mg-btn', on: { click: () => importInput.click() } }, icon('upload', 14), t('optPresetImport')),
      importInput));
    return p;
  }

  function presetItem(preset) {
    const item = h('div', { class: 'op-preset' });
    const draw = () => {
      clear(item);
      item.append(
        h('div', { class: 'op-preset__text' },
          h('p', { class: 'op-preset__name', text: preset.name }),
          h('p', { class: 'op-preset__sum', text: `${format.filtersSummary(preset.filters)}${preset.updatedAt ? ` · ${t('optPresetUpdatedOn', [format.date(preset.updatedAt)])}` : ''}` })),
        h('div', { class: 'op-preset__acts' },
          actionBtn('optPresetRefresh', 'refresh', () => refreshPreset(preset), 'optPresetRefreshAria', preset.name),
          actionBtn('uiRename', 'edit', () => renameForm(), 'optPresetRenameAria', preset.name),
          actionBtn('uiDuplicate', 'copy', () => duplicatePreset(preset), 'optPresetDuplicateAria', preset.name),
          actionBtn('uiExport', 'download', () => download(`metagroove-preset-${preset.name.replace(/[^\w-]+/g, '_')}.json`, { metagroovePreset: 1, name: preset.name, filters: preset.filters }), 'optPresetExportAria', preset.name),
          actionBtn('uiDelete', 'trash', () => deletePreset(preset), 'optPresetDeleteAria', preset.name, true)));
    };
    function renameForm() {
      clear(item);
      const input = h('input', { type: 'text', class: 'mg-input', value: preset.name, maxLength: 60, aria: { label: t('presetNamePlaceholder') } });
      const form = h('form', null, input,
        h('button', { type: 'submit', class: 'mg-btn mg-btn--primary mg-btn--sm', text: t('uiSave') }),
        h('button', { type: 'button', class: 'mg-btn mg-btn--ghost mg-btn--sm', text: t('uiCancel'), on: { click: draw } }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name || name === preset.name) { draw(); return; }
        await MG.sendMessage({ action: MSG.PRESET_RENAME, id: preset.id, name });
        await load();
        rerender();
        toast(t('optPresetRenamed', [name]));
      });
      form.addEventListener('keydown', (e) => { if (e.key === 'Escape') draw(); });
      item.append(form);
      input.focus();
      input.select();
    }
    draw();
    return item;
  }

  function actionBtn(labelKey, iconName, onClick, ariaKey, name, danger) {
    return h('button', {
      type: 'button', class: `mg-btn mg-btn--sm ${danger ? 'mg-btn--danger' : 'mg-btn--ghost'}`,
      aria: { label: t(ariaKey, [name]) }, on: { click: onClick }
    }, icon(iconName, 13), t(labelKey));
  }

  async function refreshPreset(preset) {
    const previous = JSON.parse(JSON.stringify(preset.filters));
    await MG.sendMessage({ action: MSG.PRESET_SAVE, id: preset.id, name: preset.name, filters: S.lastFilters });
    await load();
    rerender();
    toast(t('presetUpdated', [preset.name]), {
      actionLabel: t('uiUndo'),
      onAction: async () => { await MG.sendMessage({ action: MSG.PRESET_SAVE, id: preset.id, name: preset.name, filters: previous }); await load(); rerender(); }
    });
  }

  async function duplicatePreset(preset) {
    let name = t('optPresetCopyName', [preset.name]);
    let n = 2;
    while (S.presets.some(p => p.name === name)) name = `${t('optPresetCopyName', [preset.name])} ${n++}`;
    await MG.sendMessage({ action: MSG.PRESET_SAVE, name, filters: preset.filters });
    await load();
    rerender();
    toast(t('presetSaved', [name]));
  }

  async function deletePreset(preset) {
    await MG.sendMessage({ action: MSG.PRESET_DELETE, id: preset.id });
    await load();
    rerender();
    toast(t('optPresetDeleted', [preset.name]), {
      actionLabel: t('uiUndo'),
      onAction: async () => { await MG.sendMessage({ action: MSG.PRESET_SAVE, name: preset.name, filters: preset.filters }); await load(); rerender(); }
    });
  }

  async function savePresetFromLast() {
    let name = t('optPresetNewName');
    let n = 2;
    while (S.presets.some(p => p.name === name)) name = `${t('optPresetNewName')} ${n++}`;
    await MG.sendMessage({ action: MSG.PRESET_SAVE, name, filters: S.lastFilters });
    await load();
    rerender();
    toast(t('presetSaved', [name]));
  }

  // === Data ===

  function renderData() {
    const p = panel('optTabData', 'optDataIntro');

    // Date cache
    const stats = h('div', { class: 'op-stats' }, h('div', null, h('b', { text: '…' }), h('span', { text: t('optCacheCount') })));
    const cacheGroup = h('div', { class: 'op-group', role: 'group', aria: { label: t('optGroupCache') } },
      h('h3', { text: t('optGroupCache') }));
    const clearBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--danger' }, icon('trash', 14), t('optCacheClear'));
    const cacheRow = row({ iconName: 'database', title: t('optCacheTitle'), desc: t('optCacheDesc'), controls: [clearBtn] });
    cacheGroup.append(h('div', { class: 'op-row' }, stats), cacheRow);
    async function loadCache() {
      const r = await MG.sendMessage({ action: MSG.CACHE_STATS });
      clear(stats);
      if (!r || !r.success) { stats.append(h('span', { text: t('optCacheUnavailable') })); return; }
      stats.append(
        h('div', null, h('b', { text: format.number(r.count) }), h('span', { text: t('optCacheCount') })),
        h('div', null, h('b', { text: format.bytes(r.sizeBytes) }), h('span', { text: t('optCacheSize') })),
        h('div', null, h('b', { text: t('optCacheDays', [String(r.ttlDays)]) }), h('span', { text: t('optCacheTtl') })));
      clearBtn.disabled = !r.count;
      clearBtn.dataset.count = String(r.count);
    }
    clearBtn.addEventListener('click', () => {
      confirmPanel(cacheGroup, {
        text: t('optCacheConfirm', [format.number(Number(clearBtn.dataset.count || 0))]),
        confirmLabel: t('optCacheClear'),
        onConfirm: async () => {
          await MG.sendMessage({ action: MSG.CACHE_CLEAR });
          await loadCache();
          toast(t('optCacheCleared'));
        }
      });
    });
    loadCache();

    // Watched videos
    const watchedStats = h('div', { class: 'op-stats' });
    const watchedGroup = h('div', { class: 'op-group', role: 'group', aria: { label: t('optGroupWatched') } },
      h('h3', { text: t('optGroupWatched') }));
    const forgetBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--danger' }, icon('trash', 14), t('optWatchedClear'));
    const historyInput = h('input', { type: 'file', accept: '.json,.html,.htm,application/json,text/html', hidden: true });
    const historyBtn = h('button', { type: 'button', class: 'mg-btn', on: { click: () => historyInput.click() } }, icon('upload', 14), t('optBackupChoose'));
    watchedGroup.append(
      h('div', { class: 'op-row' }, watchedStats),
      row({ iconName: 'eye', title: t('optWatchedTitle'), desc: t('optWatchedDesc'), controls: [forgetBtn] }),
      row({ iconName: 'upload', title: t('optWatchedImportTitle'), desc: t('optWatchedImportDesc'), controls: [historyBtn, historyInput] }));
    let watchedCount = 0;
    async function loadWatched() {
      const r = await MG.sendMessage({ action: MSG.WATCHED_STATS });
      const ok = !!(r && r.success);
      watchedCount = ok ? r.count : 0;
      clear(watchedStats).append(ok
        ? h('div', null, h('b', { text: format.number(watchedCount) }), h('span', { text: t('optWatchedCount') }))
        : h('span', { text: t('optWatchedUnavailable') }));
      forgetBtn.disabled = !watchedCount;
    }
    forgetBtn.addEventListener('click', () => confirmPanel(watchedGroup, {
      text: t('optWatchedConfirm', [format.number(watchedCount)]),
      confirmLabel: t('optWatchedClear'),
      onConfirm: async () => {
        const r = await MG.sendMessage({ action: MSG.WATCHED_CLEAR });
        await loadWatched();
        toast(r && r.success ? t('optWatchedCleared') : t('uiSaveFailed'), { error: !(r && r.success) });
      }
    }));
    // The history file Google Takeout gives: web page or JSON, both carry
    // plain watch links, so the ids are read from those alone.
    historyInput.addEventListener('change', async () => {
      const file = historyInput.files[0];
      historyInput.value = '';
      if (!file) return;
      historyBtn.disabled = true;
      const ids = MGUI.watchedIds(await file.text());
      const r = ids.length ? await MG.sendMessage({ action: MSG.WATCHED_ADD, ids }) : null;
      historyBtn.disabled = false;
      if (!ids.length) { toast(t('optWatchedImportNone', [file.name]), { error: true }); return; }
      if (!r || !r.success) { toast(t('uiSaveFailed'), { error: true }); return; }
      await loadWatched();
      toast(t('optWatchedImported', [format.number(ids.length), format.number(r.added)]));
    });
    loadWatched();

    // Backup
    const includeKey = h('input', { type: 'checkbox', id: 'includeKey' });
    const keyWarning = h('p', { class: 'op-row__desc', hidden: true, style: { color: 'var(--mg-warning)' }, text: t('optBackupKeyWarning') });
    includeKey.addEventListener('change', () => { keyWarning.hidden = !includeKey.checked; });
    const exportBtn = h('button', { type: 'button', class: 'mg-btn' }, icon('download', 14), t('uiExport'));
    exportBtn.addEventListener('click', async () => {
      const r = await MG.sendMessage({ action: MSG.DATA_EXPORT, includeSecrets: includeKey.checked });
      if (!r || !r.success) { toast(t('uiSaveFailed'), { error: true }); return; }
      download(`metagroove-backup-${today()}.json`, r.data);
      toast(t('optBackupExported'));
    });

    const backupGroup = h('div', { class: 'op-group', role: 'group', aria: { label: t('optGroupBackup') } }, h('h3', { text: t('optGroupBackup') }));
    const exportRow = h('div', { class: 'op-row' },
      h('div', { class: 'op-row__text' },
        h('p', { class: 'op-row__title', text: t('optBackupExportTitle') }),
        h('label', { class: 'mg-check', style: { marginTop: '8px' } }, includeKey, h('span', { text: t('optBackupIncludeKey') })),
        keyWarning),
      h('div', { class: 'op-row__controls' }, exportBtn));

    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const importBtn = h('button', { type: 'button', class: 'mg-btn', on: { click: () => fileInput.click() } }, icon('upload', 14), t('optBackupChoose'));
    const importRow = row({ iconName: 'upload', title: t('optBackupImportTitle'), desc: t('optBackupImportDesc'), controls: [importBtn, fileInput] });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      let data = null;
      try { data = JSON.parse(await file.text()); } catch (e) { data = null; }
      showImportPreview(backupGroup, file.name, data);
    });
    backupGroup.append(exportRow, importRow);

    // Reset
    const resetGroup = h('div', { class: 'op-group', role: 'group', aria: { label: t('optGroupReset') } }, h('h3', { text: t('optGroupReset') }));
    const resetBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--danger' }, t('optResetButton'));
    resetGroup.append(row({ iconName: 'refresh', title: t('optResetTitle'), desc: t('optResetDesc'), controls: [resetBtn] }));
    resetBtn.addEventListener('click', () => confirmPanel(resetGroup, {
      text: t('optResetConfirmTitle'),
      items: [t('optResetItemFilters'), t('optResetItemPresets'), t('optResetItemPrefs'), t('optResetItemKey'), t('optResetItemCache'), t('optResetItemWatched')],
      confirmLabel: t('optResetConfirm'),
      onConfirm: async () => {
        await MG.sendMessage({ action: MSG.DATA_RESET });
        MGTheme.set('auto');
        await load();
        rerender();
        toast(t('optResetDone'));
      }
    }));

    p.append(watchedGroup, cacheGroup, backupGroup, resetGroup);
    return p;
  }

  // Inline confirmation inside a group; the only way through is an explicit button.
  function confirmPanel(container, { text, items = [], confirmLabel, onConfirm }) {
    const existing = container.querySelector('.op-confirm');
    if (existing) existing.remove();
    const confirmBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--danger', text: confirmLabel });
    const box = h('div', { class: 'op-confirm', role: 'alertdialog', aria: { label: text } },
      h('p', { style: { margin: '0' } }, h('b', { text })),
      items.length ? h('ul', null, items.map(i => h('li', { text: i }))) : null,
      h('div', { class: 'op-confirm__actions' }, confirmBtn,
        h('button', { type: 'button', class: 'mg-btn', text: t('uiCancel'), on: { click: () => box.remove() } })));
    confirmBtn.addEventListener('click', async () => { confirmBtn.disabled = true; await onConfirm(); box.remove(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.remove(); });
    container.append(box);
    confirmBtn.focus();
  }

  function describeBackup(data) {
    if (!data || typeof data !== 'object') return null;
    if (data.metagrooveBackup === 3 && data.state) {
      const s = data.state;
      return {
        version: 3,
        filters: s.global && s.global.filters,
        presets: Array.isArray(s.presets) ? s.presets.length : 0,
        hasKey: !!(s.secrets && s.secrets.youtubeApiKey)
      };
    }
    if (data.metagrooveBackup === 2) {
      const migrated = MG.schema.migrate(data, {});
      return {
        version: 2,
        filters: migrated.global.filters,
        presets: migrated.presets.length,
        hasKey: !!migrated.secrets.youtubeApiKey
      };
    }
    return null;
  }

  function showImportPreview(container, fileName, data) {
    const old = container.querySelector('.op-preview');
    if (old) old.remove();
    const info = describeBackup(data);
    if (!info) {
      container.append(h('div', { class: 'op-preview' }, banner({ kind: 'danger', text: t('optBackupNotValid', [fileName]) })));
      return;
    }
    const importBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--primary mg-btn--sm', text: t('optBackupImportConfirm') });
    const box = h('div', { class: 'op-preview', role: 'region', aria: { label: fileName } },
      h('p', { style: { margin: '0' } }, h('b', { text: fileName }), ` · ${info.version === 2 ? t('optBackupOldFormat') : t('optBackupFormat')}`),
      h('ul', null,
        h('li', { text: t('optBackupPreviewFilters', [format.filtersSummary(MG.schema.normalizeFilters(info.filters))]) }),
        h('li', { text: t('optBackupPreviewPresets', [String(info.presets), String(S.presets.length)]) }),
        h('li', { text: info.hasKey ? t('optBackupPreviewKey') : t('optBackupPreviewNoKey') })),
      h('p', { class: 'op-row__desc', style: { margin: '0' }, text: t('optBackupPreviewWarn') }),
      h('div', { class: 'op-confirm__actions' }, importBtn,
        h('button', { type: 'button', class: 'mg-btn mg-btn--ghost mg-btn--sm', text: t('uiCancel'), on: { click: () => box.remove() } })));
    importBtn.addEventListener('click', async () => {
      const r = await MG.sendMessage({ action: MSG.DATA_IMPORT, data });
      if (!r || !r.success) { toast(t('optBackupNotValid', [fileName]), { error: true }); return; }
      await load();
      MGTheme.set(S.prefs.theme);
      rerender();
      toast(t('optBackupImported'));
    });
    container.append(box);
    importBtn.focus();
  }

  // === Advanced ===

  function renderAdvanced() {
    const p = panel('optTabAdvanced', 'optAdvancedIntro');

    const keyInput = h('input', { type: 'password', class: 'mg-input', id: 'apiKey', autocomplete: 'off', spellcheck: false, placeholder: t('optKeyPlaceholder'), aria: { label: t('optKeyTitle') } });
    const showBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--sm', aria: { pressed: false } }, icon('eye', 13), t('uiShow'));
    showBtn.addEventListener('click', () => {
      const show = keyInput.type === 'password';
      keyInput.type = show ? 'text' : 'password';
      showBtn.setAttribute('aria-pressed', String(show));
      clear(showBtn).append(icon(show ? 'eyeOff' : 'eye', 13), show ? t('uiHide') : t('uiShow'));
    });
    const result = h('div', { role: 'status', aria: { live: 'polite' } });
    const indicator = savedIndicator();
    const verifyBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--sm', text: t('optKeyVerify') });
    const saveBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--primary mg-btn--sm', text: t('uiSave') });
    const removeBtn = h('button', { type: 'button', class: 'mg-btn mg-btn--danger mg-btn--sm', text: t('optKeyRemove') });

    verifyBtn.addEventListener('click', async () => {
      verifyBtn.disabled = true;
      clear(result).append(h('p', { class: 'op-row__desc', text: t('optKeyChecking') }));
      const r = await MG.sendMessage({ action: MSG.APIKEY_VERIFY, apiKey: keyInput.value });
      verifyBtn.disabled = false;
      clear(result).append(r && r.ok
        ? banner({ kind: 'success', text: t('optKeyValid') })
        : banner({ kind: 'danger', text: r && r.error === 'empty' ? t('optKeyEmpty') : t('optKeyInvalid', [(r && r.error) || '?']) }));
    });
    saveBtn.addEventListener('click', async () => {
      const r = await MG.sendMessage({ action: MSG.SECRETS_SET, youtubeApiKey: keyInput.value });
      indicator.flash(!!(r && r.success));
    });
    removeBtn.addEventListener('click', async () => {
      const previous = keyInput.value;
      const r = await MG.sendMessage({ action: MSG.SECRETS_SET, youtubeApiKey: '' });
      keyInput.value = '';
      clear(result);
      indicator.flash(!!(r && r.success), t('optKeyRemoved'));
      if (previous) {
        toast(t('optKeyRemoved'), {
          actionLabel: t('uiUndo'),
          onAction: async () => { await MG.sendMessage({ action: MSG.SECRETS_SET, youtubeApiKey: previous }); keyInput.value = previous; }
        });
      }
    });
    MG.sendMessage({ action: MSG.SECRETS_GET }).then(r => { if (r && r.success) keyInput.value = r.youtubeApiKey || ''; });

    const keyGroup = h('div', { class: 'op-group', role: 'group', aria: { label: t('optKeyTitle') } },
      h('h3', { text: t('optKeyTitle') }),
      h('div', { class: 'op-row op-row--stack' },
        h('p', { class: 'op-row__desc', style: { margin: '0' }, text: t('optKeyDesc') }),
        h('div', { class: 'op-key' }, keyInput, showBtn, verifyBtn, saveBtn, removeBtn, indicator),
        result,
        h('p', { class: 'op-row__desc', style: { margin: '0' } },
          t('optKeyHowTo'), ' ',
          h('a', { href: 'https://console.cloud.google.com/apis/credentials', target: '_blank', rel: 'noopener', text: t('optKeyHowToLink') }))));

    p.append(keyGroup,
      group('optGroupDiagnostics', prefSwitch({ path: 'debugLogs', title: t('optDebugLogs'), desc: t('optDebugLogsDesc'), iconName: 'info' })));
    return p;
  }

  // === Tabs ===

  let current = 'general';

  function rerender() {
    const tab = TABS.find(x => x.id === current) || TABS[0];
    const main = clear($('main'));
    const content = tab.render();
    content.id = `panel-${tab.id}`;
    content.setAttribute('role', 'tabpanel');
    content.setAttribute('aria-labelledby', `tab-${tab.id}`);
    content.tabIndex = -1;
    main.append(content);
  }

  function select(id, focusPanel) {
    current = TABS.some(x => x.id === id) ? id : 'general';
    document.querySelectorAll('#tabs [role="tab"]').forEach(btn => {
      const on = btn.dataset.tab === current;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    if (location.hash !== `#${current}`) history.replaceState(null, '', `#${current}`);
    rerender();
    if (focusPanel) $(`panel-${current}`).focus();
  }

  function buildTabs() {
    const list = $('tabs');
    TABS.forEach(tab => list.append(h('button', {
      type: 'button', role: 'tab', id: `tab-${tab.id}`, data: { tab: tab.id },
      aria: { controls: `panel-${tab.id}`, selected: false }, tabIndex: -1,
      on: { click: () => select(tab.id, false) }
    }, t(tab.label))));
    list.addEventListener('keydown', (e) => {
      const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      let next = null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      if (e.key === 'Home') next = tabs[0];
      if (e.key === 'End') next = tabs[tabs.length - 1];
      if (next) { e.preventDefault(); select(next.dataset.tab, false); next.focus(); }
    });
  }

  // === Init ===

  async function init() {
    MG.applyI18n();
    try { $('version').textContent = `v${chrome.runtime.getManifest().version}`; } catch (e) { /* no manifest */ }
    try {
      chrome.commands.getAll((commands) => {
        void chrome.runtime.lastError;
        const cmd = (commands || []).find(c => c.name === 'toggle-filters');
        S.shortcut = cmd && cmd.shortcut ? cmd.shortcut : '';
        if (current === 'general') rerender();
      });
    } catch (e) { /* commands API missing */ }
    buildTabs();
    try {
      await load();
    } catch (e) {
      $('main').append(banner({ kind: 'danger', text: t('popupLoadFailed') }));
      return;
    }
    select(location.hash.replace('#', '') || 'general', false);
    window.addEventListener('hashchange', () => select(location.hash.replace('#', ''), true));
  }

  init();
})();
