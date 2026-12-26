// MetaGroove "spoof video streams" — runs in YouTube's own JavaScript world
// ("world": "MAIN" in the manifest), like page-bridge.js.
//
// YouTube's web player takes its video streams from the player response
// (streamingData). With the option on, MetaGroove asks YouTube for the same
// video as another official app would — Android VR (the Meta Quest app) or
// visionOS (the Apple Vision Pro app) — and hands the web player those
// streams instead, keeping everything else of the web response: title,
// captions, chapters, storyboards, ads and tracking. Those apps get plain
// stream URLs (no server-driven ABR, no proof-of-origin token, no throttling
// parameter), which is what helps when web playback stalls, buffers forever
// or fails with an error. ReVanced Extended calls the same idea "spoof
// streaming data" on Android.
//
// Where the player response comes from:
//   - first page load: window.ytInitialPlayerResponse, assigned by an inline
//     script. A setter intercepts it and fetches the other app's answer
//     synchronously, because the player reads the value right after;
//   - navigation inside YouTube: /youtubei/v1/get_watch (an array holding the
//     playerResponse) and /youtubei/v1/player, through a wrapped window.fetch.
// Anything unexpected keeps YouTube's own streams, untouched. Live streams
// and premieres are left alone.
//
// The setting comes from the isolated world (content/yt/spoof-config.js):
// localStorage for the page load, window messages afterwards; the hooks are
// installed only when the option is on at page load. Status goes back as
// window messages. JSON strings only, as in page-bridge.js.
//
// Living with other extensions that patch the same page (measured with the
// filter lists of September 2026):
//   - uBlock Origin (filters.txt, "set, ytInitialPlayerResponse.adPlacements,
//     undefined" and siblings) and AdGuard (Base filter, "set-constant" on the
//     same properties) trap window.ytInitialPlayerResponse with their own
//     accessor. Replacing it silently dropped their trap and the first video
//     played its ads again: the setter here chains to whatever accessor is
//     already installed, the way their scriptlets chain to each other;
//   - their fetch hooks prune ads from /player and /get_watch: the wrapper
//     below stays a plain pass-through around whichever fetch it finds, and a
//     rewritten response keeps url/type/redirected like theirs do;
//   - codec choosers such as enhanced-h264ify answer "no" to
//     MediaSource.isTypeSupported for VP9/AV1: the swapped formats are
//     filtered through that same question, so the choice holds whatever path
//     the web player takes with plain stream URLs.

(() => {
  'use strict';

  const SETTING_KEY = 'metagroove:spoofStreams';
  const BLOCKED_KEY = 'metagroove:spoofBlockedUntil';
  // After YouTube's bot check refuses the other app, stop asking for a while,
  // in every tab: each refused request would only delay the page.
  const BLOCK_MS = 10 * 60 * 1000;
  const CONFIG = 'metagroove:spoof-config';
  const STATUS = 'metagroove:spoof-status';
  const STATUS_REQUEST = 'metagroove:spoof-status-request';

  // Client identities as the official apps send them (the values yt-dlp and
  // ReVanced use; measured working against youtube.com, September 2026).
  const CLIENTS = {
    ANDROID_VR: {
      id: 28,
      client: {
        clientName: 'ANDROID_VR', clientVersion: '1.65.10',
        deviceMake: 'Oculus', deviceModel: 'Quest 3',
        androidSdkVersion: 32, osName: 'Android', osVersion: '12L'
      }
    },
    VISIONOS: {
      id: 101,
      client: {
        clientName: 'VISIONOS', clientVersion: '0.1',
        deviceMake: 'Apple', deviceModel: 'RealityDevice14,1',
        osName: 'visionOS', osVersion: '1.3.21O771'
      }
    }
  };

  function readSetting() {
    try {
      const value = localStorage.getItem(SETTING_KEY);
      return CLIENTS[value] ? value : null;
    } catch (e) { return null; }
  }

  let clientKey = readSetting();
  const installed = !!clientKey;
  let status = { installed, client: clientKey, videoId: null, result: installed ? 'waiting' : 'off' };

  function post(type, payload) {
    window.postMessage(JSON.stringify({ type, ...payload }), location.origin);
  }

  function report(patch) {
    status = { ...status, ...patch, installed, client: clientKey };
    post(STATUS, { status });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || typeof event.data !== 'string' || !event.data.includes('metagroove:spoof-')) return;
    let message = null;
    try { message = JSON.parse(event.data); } catch (e) { return; }
    if (!message) return;
    if (message.type === CONFIG) {
      clientKey = CLIENTS[message.client] ? message.client : null;
      report({});
    } else if (message.type === STATUS_REQUEST) {
      post(STATUS, { status });
    }
  });

  if (!installed) return;

  // === Deciding ===

  function currentVideoId() {
    return location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  }

  function isBlocked() {
    try { return Number(localStorage.getItem(BLOCKED_KEY) || 0) > Date.now(); } catch (e) { return false; }
  }

  function setBlocked() {
    try { localStorage.setItem(BLOCKED_KEY, String(Date.now() + BLOCK_MS)); } catch (e) { /* storage off */ }
  }

  // A playable, on-demand video on the page being watched. `anyVideo` is set
  // for get_watch, which is by definition a watch-page navigation.
  function wanted(response, anyVideo) {
    const details = response && response.videoDetails;
    if (!clientKey || !details || !details.videoId || !response.streamingData) return false;
    if (!response.playabilityStatus || response.playabilityStatus.status !== 'OK') return false;
    if (details.isLive || details.isUpcoming) {
      report({ videoId: details.videoId, result: 'skipped' });
      return false;
    }
    if (!anyVideo && details.videoId !== currentVideoId()) return false;
    if (isBlocked()) {
      report({ videoId: details.videoId, result: 'blocked' });
      return false;
    }
    return true;
  }

  function config(key, fallback) {
    try { return (window.ytcfg && window.ytcfg.get(key)) || fallback; } catch (e) { return fallback; }
  }

  function requestFor(response) {
    const { id, client } = CLIENTS[clientKey];
    // YouTube refuses these apps without a visitor id. The web player response
    // does not carry it (it did not in December 2026 either): the page
    // configuration does.
    const page = config('INNERTUBE_CONTEXT', null);
    const visitorData = (response.responseContext && response.responseContext.visitorData) ||
      (page && page.client && page.client.visitorData);
    const headers = {
      'Content-Type': 'application/json',
      'X-YouTube-Client-Name': String(id),
      'X-YouTube-Client-Version': client.clientVersion
    };
    if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;
    // hl picks the default audio track of dubbed videos: keep the page's.
    const body = JSON.stringify({
      context: { client: { ...client, hl: config('INNERTUBE_CONTEXT_HL', 'en'), gl: config('INNERTUBE_CONTEXT_GL', 'US'), visitorData } },
      videoId: response.videoDetails.videoId,
      contentCheckOk: true,
      racyCheckOk: true
    });
    return { url: '/youtubei/v1/player?prettyPrint=false', headers, body };
  }

  // What the page's MediaSource accepts, asked the way YouTube's player asks
  // (size and frame rate appended when the browser understands them), so an
  // extension that answers "no" for some codecs or for 60 fps is obeyed.
  let typeParamsOk = null;
  function accepted(format) {
    const source = window.MediaSource || window.ManagedMediaSource;
    const type = format && format.mimeType;
    if (!source || typeof source.isTypeSupported !== 'function' || !type) return true;
    try {
      if (typeParamsOk === null) typeParamsOk = source.isTypeSupported('video/mp4; codecs="avc1.4d401e"; width=640; height=360; framerate=30');
      let query = type;
      if (typeParamsOk && /^video\//.test(type) && format.width && format.height) {
        query += `; width=${format.width}; height=${format.height}` + (format.fps ? `; framerate=${format.fps}` : '');
      }
      return source.isTypeSupported(query);
    } catch (e) { return true; }
  }

  // Swaps the web streams for the other app's; true when it did.
  function merge(web, other) {
    const videoId = web.videoDetails.videoId;
    const playability = other && other.playabilityStatus ? other.playabilityStatus : { status: 'ERROR' };
    const streaming = other && other.streamingData;
    const withUrl = streaming && Array.isArray(streaming.adaptiveFormats) ? streaming.adaptiveFormats.filter(f => f && f.url) : [];
    const adaptive = withUrl.filter(accepted);
    const complete = (list) => list.some(f => /^audio\//.test(f.mimeType || '')) && list.some(f => /^video\//.test(f.mimeType || ''));
    if (playability.status !== 'OK' || !complete(adaptive)) {
      // "Sign in to confirm you're not a bot": LOGIN_REQUIRED for Android VR,
      // UNPLAYABLE for visionOS, the word "bot" in every language measured.
      // LOGIN_REQUIRED alone can also mean a private or age-restricted video.
      const botCheck = /\bbot\b/i.test(playability.reason || '');
      if (botCheck) setBlocked();
      // Playable, but nothing left once the browser (or a codec chooser) said
      // which formats it takes: YouTube's own streams respect that choice.
      const refusedFormats = playability.status === 'OK' && complete(withUrl);
      report({ videoId, result: botCheck ? 'blocked' : refusedFormats ? 'codecs' : 'unavailable' });
      return false;
    }
    const streams = { ...streaming, adaptiveFormats: adaptive };
    if (Array.isArray(streaming.formats)) streams.formats = streaming.formats.filter(f => f && f.url && accepted(f));
    // Without these the web player would still ask for server-driven streams.
    delete streams.serverAbrStreamingUrl;
    delete streams.hlsManifestUrl;
    web.streamingData = streams;
    const media = web.playerConfig && web.playerConfig.mediaCommonConfig;
    if (media) media.useServerDrivenAbr = false;
    report({ videoId, result: 'spoofed' });
    return true;
  }

  // === First page load ===

  function fetchSync(response) {
    const request = requestFor(response);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', request.url, false);
    Object.entries(request.headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
    xhr.send(request.body);
    return xhr.status === 200 ? JSON.parse(xhr.responseText) : null;
  }

  function swapInitial(value) {
    try {
      if (wanted(value, false)) merge(value, fetchSync(value));
    } catch (e) {
      report({ result: 'error' });
    }
  }

  // Chains to an accessor another extension installed first (an ad blocker's
  // set-constant trap): the value still goes through its setter and is read
  // back through its getter. One installed later chains to this one in turn.
  function trapInitialResponse() {
    const previous = Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse');
    if (previous && previous.configurable === false) return;   // cannot intercept: navigation still works
    const chained = !!(previous && (previous.get || previous.set));
    let own = previous && 'value' in previous ? previous.value : undefined;
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: previous ? previous.enumerable : true,
      get() {
        return chained && previous.get ? previous.get.call(this) : own;
      },
      set(value) {
        swapInitial(value);
        if (chained && previous.set) previous.set.call(this, value);
        else own = value;
      }
    });
  }

  try { trapInitialResponse(); } catch (e) { /* navigation still works */ }

  // === Navigation inside YouTube ===

  const PATHS = new Set(['/youtubei/v1/player', '/youtubei/v1/get_watch']);
  const nativeFetch = window.fetch;

  async function fetchOther(response) {
    try {
      const request = requestFor(response);
      const answer = await nativeFetch.call(window, request.url, {
        method: 'POST', credentials: 'omit', headers: request.headers, body: request.body
      });
      return answer.ok ? await answer.json() : null;
    } catch (e) { return null; }
  }

  async function rewrite(response, path) {
    if (!response.ok) return response;
    try {
      const data = await response.clone().json();
      const isGetWatch = path === '/youtubei/v1/get_watch';
      const targets = isGetWatch
        ? (Array.isArray(data) ? data.map(part => part && part.playerResponse).filter(Boolean) : [])
        : [data];
      let changed = false;
      for (const target of targets) {
        if (!wanted(target, isGetWatch)) continue;
        changed = merge(target, await fetchOther(target)) || changed;
      }
      if (!changed) return response;
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      const rewritten = new Response(JSON.stringify(data), { status: response.status, statusText: response.statusText, headers });
      // A constructed Response has no url/type: keep the original's, as the
      // ad blockers' own response rewriters do, for code that reads them.
      try {
        Object.defineProperties(rewritten, {
          url: { value: response.url },
          type: { value: response.type },
          redirected: { value: response.redirected }
        });
      } catch (e) { /* read-only in this engine: the body is what matters */ }
      return rewritten;
    } catch (e) {
      report({ result: 'error' });
      return response;
    }
  }

  window.fetch = function (input, init) {
    const pending = nativeFetch.apply(this, arguments);
    if (!clientKey) return pending;
    let path = '';
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || String(input);
      path = new URL(url, location.href).pathname;
    } catch (e) { return pending; }
    return PATHS.has(path) ? pending.then(response => rewrite(response, path)) : pending;
  };
})();
