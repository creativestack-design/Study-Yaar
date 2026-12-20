/* Study Yaar - Zero-Overhead Port Bridge (v3.1.0)
   Runs ONLY on Study Yaar pages. Bridges Focus Guard tab signals AND
   bidirectional transparent floating overlay state/commands with zero polling. */
(function () {
  'use strict';
  const title = (document.title || '').toLowerCase();
  const isSakhiPage =
    title.includes('study yaar') ||
    title.includes('study with sakhi') ||
    title.includes('little desk') ||
    !!document.getElementById('pip-btn');
  if (!isSakhiPage) return;

  const VERSION = '3.2.0';
  let port = null;
  let reconnectTimer = 0;

  function emitSignal(snap) {
    if (!snap || typeof snap.category !== 'string') return;
    window.postMessage({
      type: 'SAKHI_TAB_SIGNAL',
      category: snap.category,
      site: typeof snap.site === 'string' ? snap.site : '',
      title: typeof snap.title === 'string' ? snap.title : '',
      reason: typeof snap.reason === 'string' ? snap.reason : '',
      sticky: !!snap.sticky,
      ts: typeof snap.ts === 'number' ? snap.ts : Date.now(),
      version: VERSION
    }, '*');
  }

  function sayHello() {
    window.postMessage({ type: 'SAKHI_EXT_HELLO', version: VERSION, supportsOverlay: true, supportsScreenTime: true }, '*');
  }

  function postToBg(msg) {
    if (port) {
      try { port.postMessage(msg); return; } catch (_) { port = null; }
    }
    try {
      chrome.runtime.sendMessage(msg, () => { void chrome.runtime.lastError; });
    } catch (_) {}
  }

  function connectPort() {
    clearTimeout(reconnectTimer);
    if (port) return;
    try {
      port = chrome.runtime.connect({ name: 'sakhi-bridge' });
      port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === 'SAKHI_TAB_SIGNAL') {
          emitSignal(msg);
        } else if (msg.type === 'SAKHI_WIDGET_CMD') {
          window.postMessage({ type: 'SAKHI_WIDGET_CMD', cmd: msg.cmd }, '*');
        } else if (msg.type === 'SAKHI_OVERLAY_STATUS') {
          window.postMessage({ type: 'SAKHI_OVERLAY_STATUS', enabled: !!msg.enabled }, '*');
        } else if (msg.type === 'SAKHI_REQUEST_WIDGET_STATE') {
          window.postMessage({ type: 'SAKHI_REQUEST_WIDGET_STATE' }, '*');
        } else if (msg.type === 'SY_SLOT_FIRED' && msg.slotId) {
          window.postMessage({ type: 'SY_SLOT_FIRED', slotId: msg.slotId, startMs: msg.startMs || 0, durationMin: msg.durationMin || 25 }, '*');
        } else if (msg.type === 'SAKHI_SCREENTIME_DATA') {
          window.postMessage({
            type: 'SAKHI_SCREENTIME_DATA',
            enabled: !!msg.enabled,
            days: msg.days || {},
            todayKey: msg.todayKey || '',
            version: VERSION
          }, '*');
        }
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        port = null;
        reconnectTimer = setTimeout(connectPort, 1200);
      });
      sayHello();
      port.postMessage({ type: 'SAKHI_REQUEST_SYNC' });
    } catch (_) {
      port = null;
    }
  }

  if (window.__sakhiFocusGuardBridge) {
    sayHello();
    if (port) {
      try { port.postMessage({ type: 'SAKHI_REQUEST_SYNC' }); } catch (_) { connectPort(); }
    } else {
      connectPort();
    }
    return;
  }
  window.__sakhiFocusGuardBridge = true;
  if (document.documentElement) {
    document.documentElement.dataset.sakhiFocusGuard = VERSION;
  }

  connectPort();

  window.addEventListener('message', (e) => {
    if (!e || e.source !== window || !e.data) return;
    const d = e.data;
    if (d.type === 'SAKHI_APP_PING') {
      sayHello();
      postToBg({ type: 'SAKHI_REQUEST_SYNC' });
    } else if (d.type === 'SAKHI_WIDGET_STATE' && d.state) {
      postToBg({ type: 'SAKHI_WIDGET_STATE', state: d.state });
    } else if (d.type === 'SAKHI_WIDGET_SVGS' && d.svgs) {
      postToBg({ type: 'SAKHI_WIDGET_SVGS', svgs: d.svgs });
    } else if (d.type === 'SAKHI_SET_OVERLAY') {
      postToBg({ type: 'SAKHI_SET_OVERLAY', enabled: !!d.enabled });
    } else if (d.type === 'SAKHI_FOCUS_STATUS') {
      postToBg({ type: 'SAKHI_FOCUS_STATUS', focusRunning: !!d.focusRunning });
    } else if (d.type === 'SAKHI_SET_SCREENTIME') {
      postToBg({ type: 'SAKHI_SET_SCREENTIME', enabled: !!d.enabled });
    } else if (d.type === 'SAKHI_REQUEST_SCREENTIME') {
      postToBg({ type: 'SAKHI_REQUEST_SCREENTIME' });
    } else if (d.type === 'SAKHI_RESET_SCREENTIME') {
      postToBg({ type: 'SAKHI_RESET_SCREENTIME', dayKey: typeof d.dayKey === 'string' ? d.dayKey : '' });
    } else if (d.type === 'SY_SYNC_SLOTS' && Array.isArray(d.slots)) {
      postToBg({ type: 'SY_SYNC_SLOTS', slots: d.slots, companion: d.companion || 'Sakhi' });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'SAKHI_TAB_SIGNAL') {
      emitSignal(msg);
    } else if (msg.type === 'SAKHI_WIDGET_CMD') {
      window.postMessage({ type: 'SAKHI_WIDGET_CMD', cmd: msg.cmd }, '*');
    } else if (msg.type === 'SAKHI_OVERLAY_STATUS') {
      window.postMessage({ type: 'SAKHI_OVERLAY_STATUS', enabled: !!msg.enabled }, '*');
    } else if (msg.type === 'SY_SLOT_FIRED' && msg.slotId) {
      window.postMessage({ type: 'SY_SLOT_FIRED', slotId: msg.slotId, startMs: msg.startMs || 0, durationMin: msg.durationMin || 25 }, '*');
    } else if (msg.type === 'SAKHI_SCREENTIME_DATA') {
      window.postMessage({
        type: 'SAKHI_SCREENTIME_DATA',
        enabled: !!msg.enabled,
        days: msg.days || {},
        todayKey: msg.todayKey || '',
        version: VERSION
      }, '*');
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !port) connectPort();
  });
})();
