// MetaGroove "spoof video streams" — settings relay (isolated world,
// document_start). The page-world script (content/yt/spoof-streams.js) has no
// chrome.* access and must decide synchronously at page load, so the chosen
// client is mirrored into the page's localStorage for the next load and sent
// as a window message for the current one. Off when YouTube is switched off
// in MetaGroove. Standalone on purpose: it runs before the shared modules.

(() => {
  'use strict';

  const STATE_KEY = 'metagroove_state_v3';
  const SETTING_KEY = 'metagroove:spoofStreams';
  const CLIENTS = ['ANDROID_VR', 'VISIONOS'];

  function clientFrom(state) {
    const prefs = state && state.prefs;
    if (!prefs || (prefs.platforms && prefs.platforms.youtube === false)) return '';
    const spoof = prefs.spoofStreams;
    return spoof && spoof.enabled === true && CLIENTS.includes(spoof.client) ? spoof.client : '';
  }

  function publish(client) {
    try {
      if (client) localStorage.setItem(SETTING_KEY, client);
      else localStorage.removeItem(SETTING_KEY);
    } catch (e) { /* storage blocked: the option simply stays off */ }
    window.postMessage(JSON.stringify({ type: 'metagroove:spoof-config', client }), location.origin);
  }

  try {
    chrome.storage.local.get(STATE_KEY, (result) => {
      void chrome.runtime.lastError;
      publish(clientFrom(result && result[STATE_KEY]));
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STATE_KEY]) publish(clientFrom(changes[STATE_KEY].newValue));
    });
  } catch (e) { /* extension reloaded under the page */ }
})();
