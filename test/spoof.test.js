// Tests for "spoof video streams": the page-world script
// (content/yt/spoof-streams.js) run against a fake YouTube window, and the
// new preferences in the schema (shared/schema.js).

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const SPOOF = fs.readFileSync(path.join(SRC, 'content', 'yt', 'spoof-streams.js'), 'utf8');

function webResponse(videoId, extra = {}) {
  return {
    responseContext: { visitorData: 'VISITOR' },
    playabilityStatus: { status: 'OK' },
    videoDetails: { videoId, title: 'Web title', ...extra },
    streamingData: { adaptiveFormats: [{ itag: 251, mimeType: 'audio/webm' }], serverAbrStreamingUrl: 'https://sabr' },
    playerConfig: { mediaCommonConfig: { useServerDrivenAbr: true } },
    captions: { web: true }
  };
}

const OTHER_OK = {
  playabilityStatus: { status: 'OK' },
  streamingData: {
    adaptiveFormats: [
      { itag: 140, mimeType: 'audio/mp4', url: 'https://gv/audio?c=ANDROID_VR' },
      { itag: 137, mimeType: 'video/mp4', url: 'https://gv/video?c=ANDROID_VR' }
    ],
    serverAbrStreamingUrl: 'https://sabr-other',
    hlsManifestUrl: 'https://hls'
  }
};
const OTHER_BOT = { playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you’re not a bot' } };

// A minimal page: localStorage/sessionStorage, window messages, fetch and a
// synchronous XMLHttpRequest, each scripted by the test.
// `before` / `after`: scripts run in the page before or after MetaGroove's (an
// ad blocker's trap, say). `mediaSource`: a MediaSource stand-in.
function page({ setting = 'ANDROID_VR', path: pathname = '/watch', search = '?v=abc', pageFetch, other = OTHER_OK, before, after, mediaSource } = {}) {
  let inner = null;
  const local = new Map(setting ? [['metagroove:spoofStreams', setting]] : []);
  const session = new Map();
  const messages = [];
  const otherRequests = [];
  const storage = (map) => ({ getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) });
  const answer = (body, url) => ({ ok: true, status: 200, statusText: 'OK', url: `https://www.youtube.com${url}`, type: 'basic', redirected: false, headers: new Map(), json: async () => JSON.parse(JSON.stringify(body)), clone() { return this; } });

  class FakeResponse {
    constructor(text, init) { this.text = text; this.status = init.status; this.ok = init.status === 200; this.headers = init.headers; }
    async json() { return JSON.parse(this.text); }
    clone() { return this; }
  }
  class FakeHeaders {
    constructor(src) { this.map = new Map(src instanceof Map ? src : []); }
    delete(k) { this.map.delete(k); }
  }
  class FakeXHR {
    open(method, url, async) { this.url = url; this.async = async; this.headers = {}; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send(body) {
      otherRequests.push({ via: 'xhr', url: this.url, headers: this.headers, body: JSON.parse(body) });
      this.status = 200;
      this.responseText = JSON.stringify(other);
    }
  }

  const win = {
    location: { pathname, search, href: `https://www.youtube.com${pathname}${search}`, origin: 'https://www.youtube.com' },
    localStorage: storage(local),
    sessionStorage: storage(session),
    ytcfg: { get: (k) => ({ INNERTUBE_CONTEXT_HL: 'it', INNERTUBE_CONTEXT_GL: 'IT' })[k] },
    listeners: [],
    addEventListener(type, fn) { if (type === 'message') this.listeners.push(fn); },
    postMessage(data) {
      messages.push(JSON.parse(data));
      // Inside the vm, window is the context's global proxy, not this object.
      this.listeners.forEach(fn => fn({ source: inner || win, data }));
    },
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (init && init.credentials === 'omit') {
        otherRequests.push({ via: 'fetch', url, headers: init.headers, body: JSON.parse(init.body) });
        return answer(other);
      }
      return answer(pageFetch(url), url);
    },
    MediaSource: mediaSource,
    XMLHttpRequest: FakeXHR,
    Response: FakeResponse,
    Headers: FakeHeaders,
    URL,
    URLSearchParams,
    JSON,
    console
  };
  win.window = win;
  const originalFetch = win.fetch;
  vm.createContext(win);
  if (before) vm.runInContext(before, win);
  vm.runInContext(SPOOF, win);
  if (after) vm.runInContext(after, win);
  inner = vm.runInContext('window', win);
  return { win, messages, otherRequests, session, local, originalFetch };
}

const statuses = (messages) => messages.filter(m => m.type === 'metagroove:spoof-status').map(m => m.status.result);

test('spoof: off when no client is stored — fetch is left untouched', () => {
  const pageFetch = () => ({});
  const { win, originalFetch } = page({ setting: null, pageFetch });
  assert.equal(win.fetch, originalFetch);
  assert.equal(Object.getOwnPropertyDescriptor(win, 'ytInitialPlayerResponse'), undefined);
});

test('spoof: get_watch navigation gets the other app\'s streams, the rest stays web', async () => {
  const { win, messages, otherRequests } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }, { watchNextResponse: {} }] });
  const response = await win.fetch('/youtubei/v1/get_watch?prettyPrint=false', { method: 'POST' });
  const data = await response.json();
  const pr = data[0].playerResponse;
  assert.equal(pr.videoDetails.title, 'Web title');
  assert.deepEqual(pr.captions, { web: true });
  assert.equal(pr.streamingData.adaptiveFormats.length, 2);
  assert.equal(pr.streamingData.serverAbrStreamingUrl, undefined);
  assert.equal(pr.streamingData.hlsManifestUrl, undefined);
  assert.equal(pr.playerConfig.mediaCommonConfig.useServerDrivenAbr, false);
  assert.deepEqual(statuses(messages), ['spoofed']);
  // Request built like the app's: its identity, the page's language and region, the visitor id.
  const sent = otherRequests[0];
  assert.equal(sent.body.context.client.clientName, 'ANDROID_VR');
  assert.equal(sent.body.context.client.hl, 'it');
  assert.equal(sent.body.context.client.gl, 'IT');
  assert.equal(sent.body.context.client.visitorData, 'VISITOR');
  assert.equal(sent.headers['X-YouTube-Client-Name'], '28');
  assert.equal(sent.headers['X-Goog-Visitor-Id'], 'VISITOR');
});

test('spoof: visionOS sends its own identity', async () => {
  const { win, otherRequests } = page({ setting: 'VISIONOS', pageFetch: () => [{ playerResponse: webResponse('xyz') }] });
  await win.fetch('/youtubei/v1/get_watch');
  assert.equal(otherRequests[0].body.context.client.clientName, 'VISIONOS');
  assert.equal(otherRequests[0].headers['X-YouTube-Client-Name'], '101');
});

test('spoof: bot check keeps the web streams and pauses further requests', async () => {
  const { win, messages, otherRequests, local } = page({ other: OTHER_BOT, pageFetch: () => [{ playerResponse: webResponse('xyz') }] });
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  assert.equal(data[0].playerResponse.streamingData.serverAbrStreamingUrl, 'https://sabr');
  assert.ok(Number(local.get('metagroove:spoofBlockedUntil')) > Date.now());
  await win.fetch('/youtubei/v1/get_watch');
  assert.equal(otherRequests.length, 1, 'no second request while blocked');
  assert.deepEqual(statuses(messages), ['blocked', 'blocked']);
});

test('spoof: /player for another video (hover preview, autoplay) is left alone', async () => {
  const { win, otherRequests } = page({ pageFetch: () => webResponse('other') });
  const data = await (await win.fetch('/youtubei/v1/player?key=x')).json();
  assert.equal(data.streamingData.serverAbrStreamingUrl, 'https://sabr');
  assert.equal(otherRequests.length, 0);
});

test('spoof: /player for the video being watched is swapped; heartbeat is not touched', async () => {
  const { win, otherRequests } = page({ pageFetch: (url) => (url.includes('heartbeat') ? { heartbeat: true } : webResponse('abc')) });
  const data = await (await win.fetch({ url: 'https://www.youtube.com/youtubei/v1/player?key=x' })).json();
  assert.equal(data.streamingData.adaptiveFormats[0].itag, 140);
  const beat = await (await win.fetch('/youtubei/v1/player/heartbeat')).json();
  assert.deepEqual(beat, { heartbeat: true });
  assert.equal(otherRequests.length, 1);
});

test('spoof: live streams keep YouTube\'s streams', async () => {
  const { win, messages, otherRequests } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz', { isLive: true }) }] });
  await win.fetch('/youtubei/v1/get_watch');
  assert.equal(otherRequests.length, 0);
  assert.deepEqual(statuses(messages), ['skipped']);
});

test('spoof: first page load swaps ytInitialPlayerResponse synchronously', () => {
  const { win, otherRequests } = page({ pageFetch: () => ({}) });
  win.ytInitialPlayerResponse = webResponse('abc');
  assert.equal(otherRequests[0].via, 'xhr');
  assert.equal(win.ytInitialPlayerResponse.streamingData.adaptiveFormats[1].itag, 137);
  assert.equal(win.ytInitialPlayerResponse.videoDetails.title, 'Web title');
});

test('spoof: switched off live, the next navigation passes through', async () => {
  const { win, otherRequests } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }] });
  win.postMessage(JSON.stringify({ type: 'metagroove:spoof-config', client: '' }));
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  assert.equal(data[0].playerResponse.streamingData.serverAbrStreamingUrl, 'https://sabr');
  assert.equal(otherRequests.length, 0);
});

test('spoof: status request is answered with the last result', async () => {
  const { win, messages } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }] });
  await win.fetch('/youtubei/v1/get_watch');
  const before = messages.length;
  win.postMessage(JSON.stringify({ type: 'metagroove:spoof-status-request' }));
  const replies = messages.slice(before).filter(m => m.type === 'metagroove:spoof-status');
  assert.equal(replies.length, 1);
  const last = replies[0];
  assert.equal(last.status.result, 'spoofed');
  assert.equal(last.status.videoId, 'xyz');
  assert.equal(last.status.installed, true);
});

// === Living with other extensions ===

// The trap ad blockers put on window.ytInitialPlayerResponse (uBlock Origin
// "set, ytInitialPlayerResponse.adPlacements, undefined", AdGuard
// "set-constant" on the same path): an accessor that, on assignment, pins
// adPlacements to undefined, chaining to an accessor already there.
const BLOCKER_TRAP = `(() => {
  window.__blockerSaw = 0;
  const prev = Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse');
  let v;
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    configurable: true,
    get() { if (prev && prev.get) prev.get(); return v; },
    set(a) {
      if (prev && prev.set) prev.set(a);
      v = a;
      if (a && typeof a === 'object') {
        window.__blockerSaw++;
        Object.defineProperty(a, 'adPlacements', { configurable: false, get() { return undefined; }, set() {} });
      }
    }
  });
})();`;

const withAds = (id) => ({ ...webResponse(id), adPlacements: [{ ad: 1 }] });

test('coexistence: an ad blocker trap installed BEFORE MetaGroove keeps removing the first video\'s ads', () => {
  const { win, otherRequests } = page({ pageFetch: () => ({}), before: BLOCKER_TRAP });
  win.ytInitialPlayerResponse = withAds('abc');
  assert.equal(win.__blockerSaw, 1, 'the blocker setter still runs');
  assert.equal(win.ytInitialPlayerResponse.adPlacements, undefined, 'ads stay removed');
  assert.equal(win.ytInitialPlayerResponse.streamingData.adaptiveFormats[1].itag, 137, 'streams still swapped');
  assert.equal(otherRequests.length, 1);
});

test('coexistence: an ad blocker trap installed AFTER MetaGroove works too', () => {
  const { win } = page({ pageFetch: () => ({}), after: BLOCKER_TRAP });
  win.ytInitialPlayerResponse = withAds('abc');
  assert.equal(win.__blockerSaw, 1);
  assert.equal(win.ytInitialPlayerResponse.adPlacements, undefined);
  assert.equal(win.ytInitialPlayerResponse.streamingData.adaptiveFormats[1].itag, 137);
});

test('coexistence: with the bot check refusing the other app, the blocker trap still works', () => {
  const { win } = page({ pageFetch: () => ({}), other: OTHER_BOT, before: BLOCKER_TRAP });
  win.ytInitialPlayerResponse = withAds('abc');
  assert.equal(win.__blockerSaw, 1);
  assert.equal(win.ytInitialPlayerResponse.adPlacements, undefined);
  assert.equal(win.ytInitialPlayerResponse.streamingData.serverAbrStreamingUrl, 'https://sabr');
});

// enhanced-h264ify: MediaSource.isTypeSupported says '' for vp8/vp9/vp09/av01
// (and for framerate above 30 when "block 60 fps" is on).
function h264ifyLike({ block60 = false, understandsParams = true } = {}) {
  return {
    isTypeSupported(type) {
      if (/vp8|vp9|vp09|av01/.test(type)) return false;
      if (!understandsParams && /;\s*(width|height|framerate)=/.test(type)) return false;
      const fps = /framerate=(\d+)/.exec(type);
      if (block60 && fps && Number(fps[1]) > 30) return false;
      return true;
    }
  };
}

const OTHER_CODECS = {
  playabilityStatus: { status: 'OK' },
  streamingData: {
    adaptiveFormats: [
      { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', url: 'https://gv/a' },
      { itag: 248, mimeType: 'video/webm; codecs="vp9"', width: 1920, height: 1080, fps: 30, url: 'https://gv/vp9' },
      { itag: 399, mimeType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, fps: 30, url: 'https://gv/av1' },
      { itag: 137, mimeType: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, fps: 30, url: 'https://gv/h264' },
      { itag: 299, mimeType: 'video/mp4; codecs="avc1.64002a"', width: 1920, height: 1080, fps: 60, url: 'https://gv/h264-60' }
    ]
  }
};

test('coexistence: formats a codec chooser refuses are not handed to the player', async () => {
  const { win } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }], other: OTHER_CODECS, mediaSource: h264ifyLike() });
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  const itags = data[0].playerResponse.streamingData.adaptiveFormats.map(f => f.itag);
  assert.deepEqual(itags, [140, 137, 299]);
});

test('coexistence: "block 60 fps" is obeyed through the framerate the player would ask about', async () => {
  const { win } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }], other: OTHER_CODECS, mediaSource: h264ifyLike({ block60: true }) });
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  assert.deepEqual(data[0].playerResponse.streamingData.adaptiveFormats.map(f => f.itag), [140, 137]);
});

test('coexistence: a browser that rejects size/framerate parameters is asked the bare type', async () => {
  const { win } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }], other: OTHER_CODECS, mediaSource: h264ifyLike({ understandsParams: false }) });
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  assert.deepEqual(data[0].playerResponse.streamingData.adaptiveFormats.map(f => f.itag), [140, 137, 299]);
});

test('coexistence: when every video format is refused, YouTube\'s own streams stay', async () => {
  const onlyVp9 = { playabilityStatus: { status: 'OK' }, streamingData: { adaptiveFormats: OTHER_CODECS.streamingData.adaptiveFormats.slice(0, 3) } };
  const { win, messages } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }], other: onlyVp9, mediaSource: h264ifyLike() });
  const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
  assert.equal(data[0].playerResponse.streamingData.serverAbrStreamingUrl, 'https://sabr');
  assert.deepEqual(statuses(messages), ['codecs']);
});

// The blockers' fetch hooks (uBO json-prune-fetch-response, AdGuard's too):
// a wrapper that drops adPlacements from /player and /get_watch answers.
const BLOCKER_FETCH = `(() => {
  const inner = window.fetch;
  window.fetch = async function (input, init) {
    const response = await inner.apply(this, arguments);
    const url = typeof input === 'string' ? input : input.url;
    if (!/get_watch|player/.test(url) || init && init.credentials === 'omit') return response;
    const data = await response.clone().json();
    (Array.isArray(data) ? data.map(p => p.playerResponse) : [data]).forEach(p => { if (p) delete p.adPlacements; });
    return { ...response, json: async () => data, clone() { return this; } };
  };
})();`;

for (const order of ['before', 'after']) {
  test(`coexistence: a blocker fetch hook installed ${order.toUpperCase()} MetaGroove still prunes navigation ads`, async () => {
    const { win } = page({ pageFetch: () => [{ playerResponse: withAds('xyz') }], [order]: BLOCKER_FETCH });
    const data = await (await win.fetch('/youtubei/v1/get_watch')).json();
    assert.equal(data[0].playerResponse.adPlacements, undefined);
    assert.equal(data[0].playerResponse.streamingData.adaptiveFormats[1].itag, 137);
  });
}

test('coexistence: a rewritten response keeps url, type and redirected', async () => {
  const { win } = page({ pageFetch: () => [{ playerResponse: webResponse('xyz') }] });
  const response = await win.fetch('/youtubei/v1/get_watch?prettyPrint=false');
  assert.equal(response.url, 'https://www.youtube.com/youtubei/v1/get_watch?prettyPrint=false');
  assert.equal(response.type, 'basic');
  assert.equal(response.redirected, false);
});

// === Preferences ===

function loadSchema() {
  const sandbox = { console };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, 'shared', 'schema.js'), 'utf8'), sandbox);
  return sandbox.MG.schema;
}

test('prefs: new installs get cleanup and spoofing off, Android VR preselected', () => {
  const schema = loadSchema();
  const prefs = schema.defaultState().prefs;
  assert.deepEqual(JSON.parse(JSON.stringify(prefs.cleanup)), { hideShorts: false, hideReposts: false });
  assert.deepEqual(JSON.parse(JSON.stringify(prefs.spoofStreams)), { enabled: false, client: 'ANDROID_VR' });
});

test('prefs: states saved before 2.7 gain the new keys; bad values are repaired', () => {
  const schema = loadSchema();
  const old = schema.normalizeState({ schema: 3, prefs: { theme: 'dark' } });
  assert.equal(old.prefs.theme, 'dark');
  assert.equal(old.prefs.spoofStreams.client, 'ANDROID_VR');
  assert.equal(old.prefs.cleanup.hideShorts, false);
  const bad = schema.normalizeState({ schema: 3, prefs: { spoofStreams: { enabled: 'yes', client: 'WEB' }, cleanup: { hideShorts: 1 } } });
  assert.equal(bad.prefs.spoofStreams.enabled, false);
  assert.equal(bad.prefs.spoofStreams.client, 'ANDROID_VR');
  assert.equal(bad.prefs.cleanup.hideShorts, false);
  const good = schema.normalizeState({ schema: 3, prefs: { spoofStreams: { enabled: true, client: 'VISIONOS' }, cleanup: { hideReposts: true } } });
  assert.equal(good.prefs.spoofStreams.client, 'VISIONOS');
  assert.equal(good.prefs.spoofStreams.enabled, true);
  assert.equal(good.prefs.cleanup.hideReposts, true);
});
