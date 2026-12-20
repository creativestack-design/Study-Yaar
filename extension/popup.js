'use strict';

let ovEnabled = true;

function render(snap) {
  const conn = document.getElementById('conn');
  const verdict = document.getElementById('verdict');
  const reason = document.getElementById('reason');
  const detail = document.getElementById('detail');
  const ovBtn = document.getElementById('ovToggle');
  if (!snap) return;

  if (snap.sakhiTabs > 0) {
    conn.textContent = 'Connected ✓';
    conn.classList.remove('warn');
  } else {
    conn.textContent = 'Open App Tab';
    conn.classList.add('warn');
  }

  ovEnabled = !!snap.overlayEnabled;
  ovBtn.classList.toggle('is-on', ovEnabled);
  ovBtn.textContent = ovEnabled
    ? '✨ Transparent Web Overlay: ON'
    : '✨ Transparent Web Overlay: OFF';

  const cat = snap.category || 'neutral';
  const tags = {
    study: 'PRODUCTIVE · ALLOWED',
    distraction: 'USELESS · FOCUS GUARD',
    music: 'MUSIC · CHILL ON BREAK',
    neutral: 'NEUTRAL'
  };
  verdict.className = 'verdict ' + cat;
  verdict.textContent = tags[cat] || 'NEUTRAL';
  reason.textContent = snap.reason || '—';
  detail.textContent = snap.title
    ? `${snap.site ? snap.site + ': ' : ''}${snap.title}`
    : 'Open any website to see live classification.';
  const stLine = document.getElementById('stLine');
  const stVal = document.getElementById('stVal');
  if (stLine && stVal) {
    if (snap.screenTimeEnabled) {
      const td = snap.todayScreenTime || { productiveSec: 0, uselessSec: 0 };
      const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; };
      stLine.style.display = 'block';
      stVal.textContent = `✓ ${fmt(td.productiveSec)} productive · ✕ ${fmt(td.uselessSec)} useless`;
    } else {
      stLine.style.display = 'none';
    }
  }
}

function syncNow() {
  chrome.runtime.sendMessage({ type: 'SAKHI_POPUP_STATUS' }, (snap) => {
    void chrome.runtime.lastError;
    render(snap);
  });
}

document.getElementById('ovToggle').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'SAKHI_SET_OVERLAY', enabled: !ovEnabled }, (snap) => {
    void chrome.runtime.lastError;
    render(snap);
  });
});

document.getElementById('popDesktop').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'SAKHI_WIDGET_CMD', cmd: 'openDesktopPiP' }, () => {
    void chrome.runtime.lastError;
    window.close();
  });
});

document.getElementById('sync').addEventListener('click', syncNow);
syncNow();
