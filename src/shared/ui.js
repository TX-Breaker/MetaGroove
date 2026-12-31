// MetaGroove UI kit — small DOM components shared by the extension pages and
// by the UI drawn inside YouTube / SoundCloud (there inside a Shadow DOM).
// No framework: every component returns a real element and wires its own
// keyboard behaviour and ARIA. Strings go through MG.t; nothing here parses
// HTML from data (icon paths are constants below).
//
// Registered as globalThis.MGUI. Loaded after shared/i18n.js.

'use strict';

globalThis.MG = globalThis.MG || {};

globalThis.MGUI = (() => {

  const t = (key, subs) => (MG.t ? MG.t(key, subs) : key);

  // === Icons (24px grid, stroked) ===

  const ICONS = {
    power: '<path d="M12 3v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 3.5l9.5 17h-19z"/><path d="M12 10v4.5"/><path d="M12 17.6v.01"/>',
    info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.6v.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>',
    scan: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><path d="M4 12h16"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    tab: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M9 5v4"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v16H5.5A1.5 1.5 0 0 0 4 20.5z"/><path d="M4 20.5A1.5 1.5 0 0 0 5.5 22H20"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1 0 8z"/>',
    youtube: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>',
    wave: '<path d="M3 12h2l2-6 3 12 3-9 2 5 2-2h4"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    sort: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
    cornerTl: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="7" width="6" height="4" rx="1" fill="currentColor" stroke="none"/>',
    cornerTr: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="7" width="6" height="4" rx="1" fill="currentColor" stroke="none"/>',
    cornerBl: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="13" width="6" height="4" rx="1" fill="currentColor" stroke="none"/>',
    cornerBr: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="13" width="6" height="4" rx="1" fill="currentColor" stroke="none"/>'
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function icon(name, size = 16, extraClass = '') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', `mg-ic ${extraClass}`.trim());
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = ICONS[name] || '';   // constant path data, never input
    return svg;
  }

  // === DOM builder ===
  // h('button', { class: 'mg-btn', on: { click }, aria: { expanded: false } }, icon('x'), 'Text')

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    const p = props || {};
    for (const [key, value] of Object.entries(p)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key === 'on') for (const [ev, fn] of Object.entries(value)) el.addEventListener(ev, fn);
      else if (key === 'aria') for (const [a, v] of Object.entries(value)) { if (v !== undefined && v !== null) el.setAttribute(`aria-${a}`, String(v)); }
      else if (key === 'data') for (const [d, v] of Object.entries(value)) el.dataset[d] = v;
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
      else if (key in el && typeof value !== 'string') el[key] = value;
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    append(el, children);
    return el;
  }

  function append(el, children) {
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  // === Switch ===

  function switchEl({ checked = false, label, disabled = false, onChange } = {}) {
    const el = h('button', {
      type: 'button', class: 'mg-switch', role: 'switch',
      aria: { checked: !!checked, label }, disabled
    });
    el.addEventListener('click', () => {
      const next = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(next));
      if (onChange) onChange(next);
    });
    return el;
  }
  function setSwitch(el, checked) { el.setAttribute('aria-checked', String(!!checked)); }

  // === Roving radio group (segmented control and radio cards) ===

  function wireRadioGroup(group, onChange) {
    const radios = () => Array.from(group.querySelectorAll('[role="radio"]'));
    const select = (radio, focus) => {
      radios().forEach(r => {
        const on = r === radio;
        r.setAttribute('aria-checked', String(on));
        r.tabIndex = on ? 0 : -1;
      });
      if (focus) radio.focus();
      if (onChange) onChange(radio.dataset.value);
    };
    group.addEventListener('click', (e) => {
      const radio = e.target.closest('[role="radio"]');
      if (radio && group.contains(radio) && !radio.disabled) select(radio, false);
    });
    group.addEventListener('keydown', (e) => {
      const list = radios();
      const i = list.indexOf(document.activeElement) >= 0
        ? list.indexOf(document.activeElement)
        : list.indexOf(e.target.closest('[role="radio"]'));
      if (i < 0) return;
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = list[(i + 1) % list.length];
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = list[(i - 1 + list.length) % list.length];
      if (e.key === 'Home') next = list[0];
      if (e.key === 'End') next = list[list.length - 1];
      if ((e.key === ' ' || e.key === 'Enter') && list[i].tagName !== 'BUTTON') { e.preventDefault(); select(list[i], true); return; }
      if (next) { e.preventDefault(); select(next, true); }
    });
    return {
      set(value) {
        radios().forEach(r => {
          const on = r.dataset.value === value;
          r.setAttribute('aria-checked', String(on));
          r.tabIndex = on ? 0 : -1;
        });
      }
    };
  }

  function segmented({ options, value, label, full = false, onChange }) {
    const group = h('div', { class: `mg-seg${full ? ' mg-seg--full' : ''}`, role: 'radiogroup', aria: { label } },
      options.map(o => h('button', {
        type: 'button', role: 'radio', data: { value: o.value },
        aria: { checked: o.value === value, label: o.ariaLabel },
        tabIndex: o.value === value ? 0 : -1, title: o.title
      }, o.icon ? icon(o.icon, 14) : null, o.label || null)));
    group.control = wireRadioGroup(group, onChange);
    return group;
  }

  function radioCards({ options, value, label, onChange }) {
    const group = h('div', { class: 'mg-radios', role: 'radiogroup', aria: { label } },
      options.map(o => h('div', {
        class: 'mg-radio', role: 'radio', data: { value: o.value },
        aria: { checked: o.value === value }, tabIndex: o.value === value ? 0 : -1
      },
      h('span', { class: 'mg-radio__mark', aria: { hidden: true } }),
      h('span', { class: 'mg-radio__title', text: o.title }),
      h('span', { class: 'mg-radio__desc', text: o.desc }))));
    group.control = wireRadioGroup(group, onChange);
    return group;
  }

  // === Chip input ===
  // Enter or comma adds; pasting "a, b, c" or several lines adds each;
  // Backspace in the empty field removes the last chip.

  function chipInput({ values = [], placeholder, label, normalize = (s) => s.trim().toLowerCase(), onChange }) {
    let list = values.slice();
    const input = h('input', { type: 'text', placeholder, aria: { label }, autocomplete: 'off', spellcheck: false });
    const box = h('div', { class: 'mg-chips' });
    box.addEventListener('click', (e) => { if (e.target === box) input.focus(); });

    function render() {
      box.querySelectorAll('.mg-chip').forEach(c => c.remove());
      list.forEach((value, index) => {
        const remove = h('button', {
          type: 'button', aria: { label: t('uiRemoveItem', [value]) },
          on: { click: () => { list.splice(index, 1); render(); emit(); input.focus(); } }
        }, icon('x', 12));
        box.insertBefore(h('span', { class: 'mg-chip' }, h('span', { text: value }), remove), input);
      });
    }
    function add(raw) {
      let changed = false;
      String(raw).split(/[,\n]/).map(normalize).filter(Boolean).forEach(v => {
        if (!list.includes(v)) { list.push(v); changed = true; }
      });
      if (changed) { render(); emit(); }
      return changed;
    }
    function emit() { if (onChange) onChange(list.slice()); }

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        add(input.value);
        input.value = '';
      } else if (e.key === 'Backspace' && input.value === '' && list.length) {
        list.pop(); render(); emit();
      }
    });
    input.addEventListener('paste', (e) => {
      const text = (e.clipboardData || window.clipboardData).getData('text');
      if (!/[,\n]/.test(text)) return;
      e.preventDefault();
      add(text);
    });
    input.addEventListener('blur', () => { if (input.value.trim()) { add(input.value); input.value = ''; } });

    box.append(input);
    render();
    box.chips = {
      add,
      get values() { return list.slice(); },
      set values(v) { list = (v || []).slice(); render(); },
      input
    };
    return box;
  }

  // === Duration range (two thumbs on a non-linear scale) ===

  const DURATION_STEPS = [0, 30, 60, 120, 180, 240, 300, 420, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 10800, null];

  function stepIndex(seconds, isMax) {
    if (seconds === null || seconds === undefined) return isMax ? DURATION_STEPS.length - 1 : 0;
    let best = 0;
    for (let i = 0; i < DURATION_STEPS.length - 1; i++) {
      if (DURATION_STEPS[i] <= seconds) best = i;
    }
    return best;
  }

  function durationRange({ minSec = 0, maxSec = null, onInput, onChange }) {
    const last = DURATION_STEPS.length - 1;
    const lo = h('input', { type: 'range', min: '0', max: String(last), step: '1', value: String(stepIndex(minSec, false)), aria: { label: t('filterDurationMinLabel') } });
    const hi = h('input', { type: 'range', min: '0', max: String(last), step: '1', value: String(stepIndex(maxSec, true)), aria: { label: t('filterDurationMaxLabel') } });
    const fill = h('div', { class: 'mg-range2__fill' });
    const wrap = h('div', { class: 'mg-range2' }, h('div', { class: 'mg-range2__track' }), fill, lo, hi);

    function read() {
      let a = +lo.value; let b = +hi.value;
      if (a > b) [a, b] = [b, a];
      return { minSec: DURATION_STEPS[a] || 0, maxSec: DURATION_STEPS[b], a, b };
    }
    function paint() {
      const { a, b } = read();
      fill.style.left = `calc(8px + (100% - 16px) * ${a / last})`;
      fill.style.width = `calc((100% - 16px) * ${(b - a) / last})`;
      lo.setAttribute('aria-valuetext', format.duration(DURATION_STEPS[+lo.value]));
      hi.setAttribute('aria-valuetext', format.duration(DURATION_STEPS[+hi.value]));
    }
    [lo, hi].forEach(input => {
      input.addEventListener('input', () => { paint(); if (onInput) onInput(read()); });
      input.addEventListener('change', () => { if (onChange) onChange(read()); });
    });
    paint();
    wrap.range = {
      read,
      set(minS, maxS) { lo.value = String(stepIndex(minS, false)); hi.value = String(stepIndex(maxS, true)); paint(); }
    };
    return wrap;
  }

  // === Menu (button + popup list) ===

  function menu(button, buildItems, { align = 'left', container } = {}) {
    let panel = null;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');

    function close(focusButton) {
      if (!panel) return;
      panel.remove();
      panel = null;
      button.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      if (focusButton) button.focus();
    }
    function outside(e) {
      if (panel && !panel.contains(e.target) && !button.contains(e.target)) close(false);
    }
    function open() {
      const items = buildItems();
      panel = h('div', { class: 'mg-menu', role: 'menu' });
      for (const item of items) {
        if (item === 'sep') { panel.append(h('div', { class: 'mg-menu__sep', role: 'separator' })); continue; }
        if (item.label && item.heading) { panel.append(h('div', { class: 'mg-menu__label', text: item.label })); continue; }
        const el = h('button', {
          type: 'button', class: 'mg-menu__item', role: item.checked === undefined ? 'menuitem' : 'menuitemradio',
          aria: { checked: item.checked === undefined ? undefined : !!item.checked }, tabIndex: -1,
          disabled: item.disabled
        }, item.icon ? icon(item.icon, 15) : null, h('span', { text: item.label }),
        item.hint ? h('span', { class: 'mg-menu__hint', text: item.hint }) : null);
        el.addEventListener('click', () => { close(true); if (item.onSelect) item.onSelect(); });
        panel.append(el);
      }
      const host = container || button.offsetParent || document.body;
      host.append(panel);
      const hostRect = host.getBoundingClientRect();
      const r = button.getBoundingClientRect();
      const below = r.bottom + panel.offsetHeight + 8 < (window.innerHeight || 600);
      panel.style.top = `${(below ? r.bottom + 4 : r.top - panel.offsetHeight - 4) - hostRect.top + host.scrollTop}px`;
      if (align === 'right') panel.style.right = `${hostRect.right - r.right}px`;
      else panel.style.left = `${r.left - hostRect.left}px`;
      button.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outside, true);
      const first = panel.querySelector('.mg-menu__item:not([disabled])');
      if (first) first.focus();

      panel.addEventListener('keydown', (e) => {
        const list = Array.from(panel.querySelectorAll('.mg-menu__item:not([disabled])'));
        const i = list.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
        else if (e.key === 'Tab') close(false);
      });
    }
    button.addEventListener('click', () => (panel ? close(true) : open()));
    button.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && !panel) { e.preventDefault(); open(); }
    });
    return { close: () => close(false) };
  }

  // === Toast (one per page, with an optional action such as Undo) ===

  let toastEl = null;
  let toastTimer = null;
  function toast(message, { actionLabel, onAction, error = false, timeout = 4500, root } = {}) {
    if (!toastEl || !toastEl.isConnected) {
      toastEl = h('div', { class: 'mg-toast', role: 'status', aria: { live: 'polite' } });
      (root || document.body).append(toastEl);
    }
    clear(toastEl);
    toastEl.classList.toggle('mg-toast--error', !!error);
    toastEl.append(icon(error ? 'alert' : 'check', 15), h('span', { text: message }));
    if (actionLabel) {
      toastEl.append(h('button', {
        type: 'button', text: actionLabel,
        on: { click: () => { hide(); if (onAction) onAction(); } }
      }));
    }
    toastEl.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, timeout);
    function hide() { if (toastEl) toastEl.classList.remove('is-shown'); }
  }

  // === Banner ===

  function banner({ kind = 'info', iconName, text, strong, actions = [] }) {
    const icons = { warn: 'alert', info: 'info', brand: 'tab', danger: 'alert', success: 'check' };
    const p = h('p', null, strong ? h('b', { text: strong }) : null, strong && text ? ' ' : null, text || null);
    const el = h('div', { class: `mg-banner mg-banner--${kind}`, role: kind === 'warn' || kind === 'danger' ? 'alert' : null },
      icon(iconName || icons[kind] || 'info', 15), p);
    if (actions.length) {
      el.append(h('div', { class: 'mg-banner__actions' }, actions.map(a => h('button', {
        type: 'button', class: 'mg-btn mg-btn--sm', on: { click: a.onClick }
      }, a.icon ? icon(a.icon, 13) : null, a.label))));
    }
    return el;
  }

  // === "Saved" indicator ===

  function savedIndicator() {
    const el = h('span', { class: 'mg-saved', role: 'status', aria: { live: 'polite' } });
    let timer = null;
    el.flash = (ok = true, message) => {
      clear(el);
      el.classList.toggle('is-error', !ok);
      el.append(icon(ok ? 'check' : 'alert', 13), message || (ok ? t('uiSaved') : t('uiSaveFailed')));
      el.classList.add('is-shown');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('is-shown'), ok ? 1600 : 5000);
    };
    return el;
  }

  // === Utilities ===

  function debounce(fn, ms) {
    let timer = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    const now = () => { cancel(); return fn(); };
    const wrapped = () => { cancel(); timer = setTimeout(now, ms); };
    wrapped.now = now;                                  // run at once
    wrapped.flush = () => (timer ? now() : undefined);  // run only what is waiting
    wrapped.cancel = cancel;
    return wrapped;
  }

  function uiLanguage() {
    try { return (chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) || 'en'; } catch (e) { return 'en'; }
  }

  // === Formatting (pure; unit-tested) ===

  const format = {
    number(n) {
      try { return new Intl.NumberFormat(uiLanguage()).format(n || 0); } catch (e) { return String(n || 0); }
    },
    // 30 → "30 s", 600 → "10 min", 5400 → "1 h 30 min", null → "no limit"
    duration(seconds) {
      if (seconds === null || seconds === undefined) return t('filterDurationNoLimit');
      if (seconds < 60) return t('unitSeconds', [String(seconds)]);
      if (seconds < 3600) return t('unitMinutes', [String(Math.round(seconds / 60))]);
      const hours = Math.floor(seconds / 3600);
      const mins = Math.round((seconds % 3600) / 60);
      return mins ? t('unitHoursMinutes', [String(hours), String(mins)]) : t('unitHours', [String(hours)]);
    },
    durationSummary(d) {
      const min = d && d.minSec ? d.minSec : 0;
      const max = d ? d.maxSec : null;
      if (!min && (max === null || max === undefined)) return t('filterDurationNoLimit');
      if (!min) return t('filterSummaryAtMost', [format.duration(max)]);
      if (max === null || max === undefined) return t('filterSummaryAtLeast', [format.duration(min)]);
      return t('filterSummaryBetween', [format.duration(min), format.duration(max)]);
    },
    yearSummary(y, now = new Date()) {
      if (!y) return '';
      const min = y.min || MG.schema.YEAR_FLOOR;
      if (y.max === null || y.max === undefined) return t('filterYearFromOn', [String(min)]);
      return min === y.max ? String(min) : `${min}–${y.max}`;
    },
    countWords(n) { return n === 1 ? t('filterSummaryOneWord') : t('filterSummaryWords', [String(n)]); },
    countChannels(n) { return n === 1 ? t('filterSummaryOneChannel') : t('filterSummaryChannels', [String(n)]); },
    countTags(n, match) {
      const base = n === 1 ? t('filterSummaryOneTag') : t('filterSummaryTags', [String(n)]);
      return n > 1 ? `${base} · ${match === 'all' ? t('filterHashtagsAll') : t('filterHashtagsAny')}` : base;
    },
    // One line describing a filter set: "Year 2011–2013 · Hide if it contains: 3 words".
    kindsSummary(k) {
      return [k.live && t('kindLive'), k.upcoming && t('kindUpcoming'), k.mixes && t('kindMixes')].filter(Boolean).join(', ') || '–';
    },
    filtersSummary(f) {
      if (!f) return t('filtersSummaryNone');
      const parts = [];
      if (f.year && f.year.enabled) parts.push(`${t('filterYear')} ${format.yearSummary(f.year)}`);
      if (f.duration && f.duration.enabled) parts.push(`${t('filterDuration')} ${format.durationSummary(f.duration)}`);
      if (f.include && f.include.enabled && f.include.terms.length) parts.push(`${t('filterInclude')}: ${format.countWords(f.include.terms.length)}`);
      if (f.exclude && f.exclude.enabled && f.exclude.terms.length) parts.push(`${t('filterExclude')}: ${format.countWords(f.exclude.terms.length)}`);
      if (f.alwaysShowChannels && f.alwaysShowChannels.enabled && f.alwaysShowChannels.channels.length) parts.push(`${t('filterAlways')}: ${format.countChannels(f.alwaysShowChannels.channels.length)}`);
      if (f.hashtags && f.hashtags.enabled && f.hashtags.tags.length) parts.push(`${t('filterHashtags')}: ${format.countTags(f.hashtags.tags.length, f.hashtags.match)}`);
      if (f.kinds && f.kinds.enabled) parts.push(t('kindsSummary', [format.kindsSummary(f.kinds)]));
      return parts.length ? parts.join(' · ') : t('filtersSummaryNone');
    },
    date(ms) {
      if (!ms) return '';
      try { return new Intl.DateTimeFormat(uiLanguage(), { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms)); } catch (e) { return ''; }
    },
    bytes(bytes) {
      if (!bytes || bytes < 1024) return t('unitBytes', [String(bytes || 0)]);
      if (bytes < 1024 * 1024) return t('unitKilobytes', [(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)]);
      return t('unitMegabytes', [(bytes / (1024 * 1024)).toFixed(1)]);
    }
  };

  // Every video id in a YouTube history file (Google Takeout, JSON or HTML):
  // JSON writes "=" as \u003d.
  function watchedIds(text) {
    return [...new Set([...String(text || '').matchAll(/youtube\.com\/watch\?v(?:=|\\u003d)([\w-]{11})/gi)].map(m => m[1]))];
  }

  return {
    watchedIds,
    ICONS, icon, h, append, clear,
    switchEl, setSwitch, segmented, radioCards, wireRadioGroup,
    chipInput, durationRange, DURATION_STEPS,
    menu, toast, banner, savedIndicator,
    debounce, format, t
  };

})();
