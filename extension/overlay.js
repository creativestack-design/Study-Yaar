/* Study Yaar - Transparent Floating Overlay (v2.9.6)
   Top-frame ONLY (all_frames: false) — NEVER injected into YouTube iframes.
   Does ZERO work when overlay is OFF. Zero background box, zero titlebar,
   100% GPU-composited full-body animations, draggable anywhere on screen. */
(function () {
  'use strict';
  if (window.top !== window) return;

  // Only skip inside the actual Study Yaar app page itself (never skip other sites mentioning Sakhi)
  if (document.getElementById('pip-btn') && (document.getElementById('scene') || document.getElementById('monitor'))) {
    return;
  }

  const OVERLAY_BUILD = '3.1.0';
  if (window.__sakhiTransparentOverlay === OVERLAY_BUILD) return;
  try { if (typeof window.__sakhiOverlayCleanup === 'function') window.__sakhiOverlayCleanup(); } catch (_) {}
  window.__sakhiTransparentOverlay = OVERLAY_BUILD;

  let host = null;
  let shadow = null;
  let wrap = null;
  let tickTimer = 0;
  let dialogueTimer = 0;
  let bubbleTimer = 0;
  let bubbleHideTimer = 0;
  let lastSvg = '';
  let lastGuard = 'normal';
  let lastPlayKey = '';
  let resizeRaf = 0;
  let lastBubbleSeq = -1;
  let currentState = null;
  let cachedSvgs = null;
  let needsSync = false;
  let bgReleaseTimer = 0;
  const ANGRY_LINES = [
    'Close that! Back to study!',
    'Hey! Stop watching & focus!',
    'Close the tab — you have goals!',
    'No distractions! Close it now!',
    'Don\'t break your streak — close it!',
    'Eyes back on your work!'
  ];
  const BREAK_LINES = [
    'Hare Krishna!',
    'Chill time! Enjoy the vibe~',
    'Relax & recharge with me!',
    'You earned this breather!',
    'Good vibes — sip some water!',
    'Unwind before the next round!'
  ];
  let angryIdx = 0, breakIdx = 0;
  let overlayEnabled = true;
  const FALLBACK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="96" height="96"><circle cx="60" cy="60" r="46" fill="#FFD4DF" stroke="#29141C" stroke-width="5"/><path d="M56 72 C36 72 22 61 18 49 C34 49 46 57 56 72 Z" fill="#FF9EB8" stroke="#29141C" stroke-width="4" stroke-linejoin="round"/><path d="M64 72 C84 72 98 61 102 49 C86 49 74 57 64 72 Z" fill="#FF9EB8" stroke="#29141C" stroke-width="4" stroke-linejoin="round"/><path d="M60 28 C48 44 48 62 60 76 C72 62 72 44 60 28 Z" fill="#FF6D96" stroke="#29141C" stroke-width="4.2" stroke-linejoin="round"/><circle cx="60" cy="64" r="6" fill="#F9C94E" stroke="#29141C" stroke-width="3"/></svg>';
  const FALLBACK_STATE = {
    running: false, endAt: null, remSec: 1500, mode: 'idle', status: 'idle',
    guard: 'normal', name: 'Sakhi', greeting: 'Hare Krishna!', waterCount: 0, waterGoal: 8,
    waterRinging: false, alarmRinging: false, siteLabel: '', siteCls: '',
    bubbleText: '', bubbleKind: 'normal', bubbleSeq: 0, svgMarkup: FALLBACK_SVG
  };
  let pos = { right: 20, bottom: 20 };

  function curGreet() { const g = currentState && typeof currentState.greeting === 'string' ? currentState.greeting.trim() : ''; return g || 'Hare Krishna!'; }

  function fmtHMS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function computeRem(st) {
    if (!st) return 0;
    if (st.running && typeof st.endAt === 'number') {
      return Math.max(0, Math.ceil((st.endAt - Date.now()) / 1000));
    }
    return Math.max(0, Math.floor(st.remSec || 0));
  }

  function sendCmd(cmd) {
    try {
      chrome.runtime.sendMessage({ type: 'SAKHI_WIDGET_CMD', cmd }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  }

  function getViewportScale() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    if (vw < 480 || vh < 420) return 0.72;
    if (vw < 760 || vh < 560) return 0.84;
    if (vw < 1180 || vh < 680) return 0.92;
    return 1;
  }

  function applyPos() {
    if (!host) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const sc = getViewportScale();
    if (wrap) {
      wrap.style.transformOrigin = 'bottom right';
      wrap.style.transform = sc < 1 ? `scale(${sc})` : '';
    }
    const effW = Math.round(356 * sc);
    const effH = Math.round(208 * sc);
    const maxRight = Math.max(8, vw - effW - 8);
    const maxBottom = Math.max(8, vh - effH - 8);
    const r = Math.min(Math.max(8, pos.right), maxRight);
    const b = Math.min(Math.max(8, pos.bottom), maxBottom);
    host.style.right = r + 'px';
    host.style.bottom = b + 'px';
  }

  function savePos() {
    try {
      chrome.storage.local.set({ overlayPos: pos }, () => { void chrome.runtime.lastError; });
    } catch (_) {}
  }

  function loadPos() {
    try {
      chrome.storage.local.get(['overlayPos'], (res) => {
        void chrome.runtime.lastError;
        if (res && res.overlayPos && typeof res.overlayPos.right === 'number' && typeof res.overlayPos.bottom === 'number') {
          pos = { right: res.overlayPos.right, bottom: res.overlayPos.bottom };
          applyPos();
        }
      });
    } catch (_) {}
  }

  function unmount() {
    clearInterval(tickTimer); tickTimer = 0;
    clearInterval(dialogueTimer); dialogueTimer = 0;
    clearTimeout(bubbleTimer); bubbleTimer = 0;
    clearTimeout(bubbleHideTimer); bubbleHideTimer = 0;
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = null; shadow = null; wrap = null;
    lastSvg = ''; lastGuard = 'normal'; lastPlayKey = '';
  }
  window.__sakhiOverlayCleanup = unmount;

  function ensureMounted() {
    if (host && host.isConnected) return;
    const stale = document.getElementById('sakhi-transparent-overlay');
    if (stale && stale !== host && stale.parentNode) stale.parentNode.removeChild(stale);
    const mountParent = document.documentElement || document.body;
    if (!mountParent) return;

    host = document.createElement('div');
    host.id = 'sakhi-transparent-overlay';
    host.style.cssText = [
      'all:initial',
      'position:fixed !important',
      'display:block !important',
      'visibility:visible !important',
      'opacity:1 !important',
      'z-index:2147483647 !important',
      'right:20px',
      'bottom:20px',
      'width:356px !important',
      'height:208px !important',
      'background:transparent !important',
      'border:none !important',
      'box-shadow:none !important',
      'margin:0 !important',
      'padding:0 !important',
      'pointer-events:none !important',
      'overflow:visible !important',
      'user-select:none !important',
      'transform:none !important'
    ].join(';');

    shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>
      :host{all:initial;background:transparent !important;background-color:transparent !important}
      *{box-sizing:border-box;margin:0;padding:0}
      .root{
        background:transparent !important;background-color:transparent !important;
        --outline:#29141C;
        --pill-bg:#F6E7D8; --pill-ink:#2E1814;
        --btn-bg:#784E3B; --btn-bg-hover:#633E2D; --btn-ink:#FFFDF9;
        --clock-ink:#FFF8EE;
        --lotus-outer:#F8BBD0; --lotus-center:#F48FB1;
        position:relative;width:100%;height:100%;
        display:flex;align-items:center;gap:10px;
        background:transparent;
        font-family:'Fredoka','Nunito','Segoe UI',system-ui,-apple-system,sans-serif;
        pointer-events:auto;
        touch-action:none;
        -webkit-tap-highlight-color:transparent;
        cursor:grab;
        animation:ovSpawnIn .38s cubic-bezier(.22,1.28,.36,1) both;
      }
      .root.is-hidden, .root.is-hidden *{animation-play-state:paused !important}
      .root{contain:layout style paint;isolation:isolate}
.root.is-dragging{will-change:transform}
.root.is-dragging #ov-char{filter:none}
.root.is-hidden,.root.is-hidden *{animation-play-state:paused !important}
      @keyframes ovSpawnIn{
        0%{opacity:0;transform:translate3d(0,18px,0) scale(.86)}
        65%{opacity:1;transform:translate3d(0,-3px,0) scale(1.02)}
        100%{opacity:1;transform:translate3d(0,0,0) scale(1)}
      }
      @keyframes ovLotusSway{
        0%,100%{transform:rotate(-5deg) scale(1)}
        50%{transform:rotate(5deg) scale(1.07)}
      }
      @keyframes ovCharBoing{
        0%{transform:translate3d(0,0,0) scale(1)}
        30%{transform:translate3d(0,-10px,0) scale(1.06,.94)}
        60%{transform:translate3d(0,2px,0) scale(.96,1.04)}
        100%{transform:translate3d(0,0,0) scale(1)}
      }
      .root.is-dragging{cursor:grabbing}
      .root[data-mode="focus"]{
        --pill-bg:#FFD4DF; --pill-ink:#32141E;
        --btn-bg:#C91E5A; --btn-bg-hover:#B0174D; --btn-ink:#FFFDF9;
        --lotus-outer:#FF9EB8; --lotus-center:#FF6D96;
      }
      .root[data-mode="break"]{
        --pill-bg:#D9EEFF; --pill-ink:#142E4C;
        --btn-bg:#2D6CB5; --btn-bg-hover:#235898; --btn-ink:#FFFDF9;
        --lotus-outer:#9CCBFF; --lotus-center:#5FA4F5;
      }
      .root[data-guard="angry"]{
        --pill-bg:#FFD2CE; --pill-ink:#5C1318;
        --btn-bg:#C93238; --btn-bg-hover:#AD242A; --btn-ink:#FFFDF9;
      }
      .root[data-alarm="1"]{
        --pill-bg:#FFE0D1; --pill-ink:#4E1A0E;
      }
      /* 100% GPU-composited full-body animations (transform & opacity only) */
      @keyframes pipBlink{0%,90%,100%{transform:scaleY(1)}94%{transform:scaleY(.07)}97%{transform:scaleY(1)}}
      @keyframes pipBreathe{0%,100%{transform:translate3d(0,0,0) scaleY(1)}50%{transform:translate3d(0,-2.4px,0) scaleY(1.012)}}
      @keyframes pipIdleHead{0%,100%{transform:translate3d(0,0,0) rotate(-1.3deg)}50%{transform:translate3d(0,-1.6px,0) rotate(1.5deg)}}
      @keyframes pipHairSway{0%,100%{transform:rotate(-1.4deg)}50%{transform:rotate(1.6deg)}}
      @keyframes pipBookBob{0%,100%{transform:translate3d(0,0,0) rotate(-.6deg)}50%{transform:translate3d(0,-2.4px,0) rotate(.7deg)}}
      @keyframes pipStandSway{0%,100%{transform:translate3d(0,0,0)}50%{transform:translate3d(0,-.8px,0)}}
      @keyframes pipSitSwingL{0%,100%{transform:rotate(-3.5deg)}50%{transform:rotate(5.5deg)}}
      @keyframes pipSitSwingR{0%,100%{transform:rotate(5.5deg)}50%{transform:rotate(-3.5deg)}}
      @keyframes pipFocusNod{0%,100%{transform:translate3d(0,0,0) rotate(-1.1deg)}50%{transform:translate3d(0,-1.8px,0) rotate(1.1deg)}}
      @keyframes pipAngryShake{
        0%,100%{transform:translate3d(0,0,0) rotate(0deg)}
        10%{transform:translate3d(-2.5px,-.8px,0) rotate(-1.3deg)}
        20%{transform:translate3d(2.5px,.7px,0) rotate(1.3deg)}
        30%{transform:translate3d(-2.2px,.6px,0) rotate(-1.1deg)}
        40%{transform:translate3d(2.1px,-.7px,0) rotate(1.0deg)}
        50%{transform:translate3d(-1.5px,.5px,0) rotate(-.7deg)}
        60%{transform:translate3d(1.2px,-.4px,0) rotate(.5deg)}
        74%{transform:translate3d(-.5px,0,0) rotate(-.2deg)}
        86%{transform:translate3d(0,0,0) rotate(0deg)}
      }
      @keyframes pipAngryTremble{
        0%,100%{transform:translate3d(0,0,0)}
        15%{transform:translate3d(-1.4px,.6px,0)}
        30%{transform:translate3d(1.5px,-.6px,0)}
        45%{transform:translate3d(-1.2px,-.5px,0)}
        60%{transform:translate3d(1.2px,.5px,0)}
        75%{transform:translate3d(-.7px,.3px,0)}
      }
      @keyframes pipAngryHead{
        0%{transform:translate3d(0,1.4px,0) rotate(-2.8deg)}
        14%{transform:translate3d(0,4.5px,0) rotate(-6.4deg)}
        28%{transform:translate3d(0,2.0px,0) rotate(5.8deg)}
        42%{transform:translate3d(0,4.6px,0) rotate(-5.8deg)}
        56%{transform:translate3d(0,1.8px,0) rotate(4.6deg)}
        72%{transform:translate3d(0,4.2px,0) rotate(-3.8deg)}
        86%{transform:translate3d(0,1.8px,0) rotate(2.0deg)}
        100%{transform:translate3d(0,1.4px,0) rotate(-2.8deg)}
      }
      @keyframes pipAngryBody{
        0%,100%{transform:translate3d(0,0,0) scaleY(1)}
        18%{transform:translate3d(0,-7px,0) scaleY(1.03)}
        34%{transform:translate3d(0,2.4px,0) scaleY(.972)}
        52%{transform:translate3d(0,-6.2px,0) scaleY(1.026)}
        68%{transform:translate3d(0,2.0px,0) scaleY(.978)}
        84%{transform:translate3d(0,-3.5px,0) scaleY(1.014)}
      }
      @keyframes pipAngryStompL{
        0%,100%{transform:translate(0px,0px) rotate(-3deg)}
        25%{transform:translate(-2px,-6px) rotate(10deg)}
        50%{transform:translate(0px,1px) rotate(-3deg)}
        75%{transform:translate(-2px,-5px) rotate(9deg)}
      }
      @keyframes pipAngryStompR{
        0%,100%{transform:translate(2px,-5px) rotate(-9deg)}
        25%{transform:translate(0px,1px) rotate(3deg)}
        50%{transform:translate(2px,-6px) rotate(-10deg)}
        75%{transform:translate(0px,0px) rotate(3deg)}
      }
      @keyframes pipAngryArmL{
        0%,100%{transform:translate3d(0,0,0) rotate(0deg)}
        25%{transform:translate3d(-3px,-5px,0) rotate(6deg)}
        50%{transform:translate3d(1px,2px,0) rotate(-4deg)}
        75%{transform:translate3d(-2px,-4px,0) rotate(4deg)}
      }
      @keyframes pipAngryArmR{
        0%,100%{transform:translate3d(0,0,0) rotate(0deg)}
        25%{transform:translate3d(3px,-5px,0) rotate(-6deg)}
        50%{transform:translate3d(-1px,2px,0) rotate(4deg)}
        75%{transform:translate3d(2px,-4px,0) rotate(-4deg)}
      }
      @keyframes pipAngryShadow{
        0%,100%{transform:scaleX(1);opacity:.28}
        18%,52%{transform:scaleX(.86);opacity:.18}
        34%,68%{transform:scaleX(1.1);opacity:.38}
      }
      @keyframes pipAngryBrows{0%,100%{transform:translate3d(0,.4px,0)}45%{transform:translate3d(0,5.2px,0)}75%{transform:translate3d(0,2.2px,0)}}
      @keyframes pipAngryVein{0%,100%{transform:scale(.92) rotate(-4deg)}45%{transform:scale(1.48) rotate(6deg)}75%{transform:scale(1.04) rotate(-2deg)}}
      @keyframes pipSteamRise{0%{opacity:0;transform:translate3d(0,14px,0) scale(.62)}18%{opacity:.98}72%{opacity:.86}100%{opacity:0;transform:translate3d(0,-28px,0) scale(1.26)}}
      /* Break Mode: joyful lo-fi chair bounce, synchronized head-bob & zero-collision outward sneaker kicks */
      @keyframes pipVibeBounce{
        0%,100%{transform:translate3d(0,0,0) rotate(-1.2deg) scale(1)}
        25%{transform:translate3d(0,-4px,0) rotate(0deg) scale(1.015,.988)}
        50%{transform:translate3d(0,1px,0) rotate(1.2deg) scale(.992,1.008)}
        75%{transform:translate3d(0,-4px,0) rotate(0deg) scale(1.015,.988)}
      }
      @keyframes pipVibeHead{
        0%,100%{transform:translate(-2px,-1px) rotate(-6.5deg)}
        24%{transform:translate(0px,3px) rotate(-1.2deg)}
        50%{transform:translate(2px,-1px) rotate(6.5deg)}
        74%{transform:translate(0px,3px) rotate(1.2deg)}
      }
      @keyframes pipVibeBody{
        0%,100%{transform:translate(-2px,-1.5px) scaleY(1.015) rotate(-2.2deg)}
        24%{transform:translate(0px,2.5px) scaleY(.982) rotate(0deg)}
        50%{transform:translate(2px,-1.5px) scaleY(1.015) rotate(2.2deg)}
        74%{transform:translate(0px,2.5px) scaleY(.982) rotate(0deg)}
      }
      @keyframes pipVibeChairBack{
        0%,100%{transform:rotate(-1.6deg)}
        50%{transform:rotate(1.6deg)}
      }
      @keyframes pipVibeLegL{
        0%,100%{transform:translate(0px,0px) rotate(-3deg)}
        24%{transform:translate(-2px,-4px) rotate(11deg)}
        38%{transform:translate(-1px,-1px) rotate(4deg)}
        50%{transform:translate(-2px,-3px) rotate(9.5deg)}
        76%{transform:translate(0px,0px) rotate(-2.5deg)}
      }
      @keyframes pipVibeLegR{
        0%,100%{transform:translate(2px,-3px) rotate(-9.5deg)}
        26%{transform:translate(0px,0px) rotate(2.5deg)}
        50%{transform:translate(0px,0px) rotate(3deg)}
        74%{transform:translate(2px,-4px) rotate(-11deg)}
        88%{transform:translate(1px,-1px) rotate(-4deg)}
      }
      @keyframes pipVibeArmL{
        0%,100%{transform:translate(-1px,-2px) rotate(-6deg)}
        25%{transform:translate(0px,1px) rotate(1deg)}
        50%{transform:translate(1px,-1px) rotate(5.5deg)}
        75%{transform:translate(0px,1px) rotate(1deg)}
      }
      @keyframes pipVibeArmR{
        0%,100%{transform:translate(1px,-1px) rotate(5.5deg)}
        25%{transform:translate(0px,1px) rotate(-1deg)}
        50%{transform:translate(-1px,-2px) rotate(-6deg)}
        75%{transform:translate(0px,1px) rotate(-1deg)}
      }
      @keyframes pipVibeShadow{
        0%,100%{transform:scaleX(1);opacity:.26}
        24%,74%{transform:scaleX(1.08);opacity:.34}
        50%{transform:scaleX(.92);opacity:.20}
      }
      @keyframes pipChillHair{
        0%,100%{transform:translate(0px,0px) rotate(-4.5deg)}
        25%{transform:translate(0px,2px) rotate(.8deg)}
        50%{transform:translate(0px,0px) rotate(4.5deg)}
        75%{transform:translate(0px,2px) rotate(-.8deg)}
      }
      @keyframes pipWindFlutter{
        0%,100%{transform:rotate(-5deg)}
        50%{transform:rotate(5.5deg)}
      }
      @keyframes pipNoteFloat{
        0%{transform:translate(-4px,8px) rotate(-10deg) scale(.86);opacity:.15}
        30%{transform:translate(4px,-5px) rotate(6deg) scale(1.04);opacity:1}
        72%{transform:translate(-3px,-15px) rotate(10deg) scale(1.12);opacity:.92}
        100%{transform:translate(4px,-24px) rotate(-6deg) scale(.9);opacity:.05}
      }
      /* Idle Mode: cozy daydream look-around, synced notebook cuddle & zero-collision sneaker dangle */
      @keyframes pipIdleCozyHead{
        0%,100%{transform:translate(-1.5px,0px) rotate(-6deg)}
        24%{transform:translate(-2px,-2.5px) rotate(-7.2deg)}
        44%{transform:translate(0px,-.5px) rotate(0deg)}
        66%{transform:translate(2px,-2.5px) rotate(6.8deg)}
        80%{transform:translate(1px,1.5px) rotate(4.2deg)}
      }
      @keyframes pipIdleCozyBody{
        0%,100%{transform:translate(-1.2px,0px) scaleY(1) rotate(-1.6deg)}
        28%{transform:translate(-.8px,-3.8px) scaleY(1.018) rotate(-.9deg)}
        54%{transform:translate(1.2px,.6px) scaleY(.992) rotate(1.6deg)}
        78%{transform:translate(.8px,-3.2px) scaleY(1.015) rotate(.9deg)}
      }
      @keyframes pipIdleCozyChairBack{
        0%,100%{transform:rotate(-1.2deg)}
        52%{transform:rotate(1.2deg)}
      }
      @keyframes pipIdleCozyHair{
        0%,100%{transform:rotate(-3.6deg)}
        50%{transform:rotate(3.8deg)}
      }
      @keyframes pipIdleCozyBook{
        0%,100%{transform:translate(-1px,0px) rotate(-2.4deg)}
        28%{transform:translate(-.6px,-3.8px) rotate(.6deg)}
        58%{transform:translate(1px,.4px) rotate(2.4deg)}
        82%{transform:translate(.6px,-3.2px) rotate(-.6deg)}
      }
      @keyframes pipIdleCozyLegL{
        0%,100%{transform:translate(0px,0px) rotate(-2.5deg)}
        26%{transform:translate(-2px,-3px) rotate(10.5deg)}
        40%{transform:translate(-1px,-1px) rotate(4.5deg)}
        52%{transform:translate(-2px,-2.5px) rotate(9deg)}
        78%{transform:translate(0px,0px) rotate(-2.5deg)}
      }
      @keyframes pipIdleCozyLegR{
        0%,100%{transform:translate(2px,-2.5px) rotate(-9deg)}
        28%{transform:translate(0px,0px) rotate(2.5deg)}
        54%{transform:translate(0px,0px) rotate(1.5deg)}
        76%{transform:translate(2px,-3px) rotate(-10.5deg)}
        88%{transform:translate(1px,-1px) rotate(-4.5deg)}
      }
      @keyframes pipIdleCozyArmL{
        0%,100%{transform:translate(0px,0px) rotate(-3.2deg)}
        50%{transform:translate(0px,-1.5px) rotate(3.2deg)}
      }
      @keyframes pipIdleCozyArmR{
        0%,100%{transform:translate(0px,0px) rotate(3.2deg)}
        50%{transform:translate(0px,-1.5px) rotate(-3.2deg)}
      }
      @keyframes pipIdleCozyShadow{
        0%,100%{transform:scaleX(1);opacity:.26}
        30%,78%{transform:scaleX(.94);opacity:.20}
      }
      @keyframes pipBell{0%,100%{transform:rotate(0)}20%{transform:rotate(14deg)}40%{transform:rotate(-13deg)}60%{transform:rotate(9deg)}80%{transform:rotate(-6deg)}}
      @keyframes pipPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}
      .char-wrap{position:relative;flex:none;width:118px;height:202px;display:flex;align-items:center;justify-content:center}
      #ov-char{
        width:118px;height:202px;display:grid;place-items:center;
        background:transparent;border:none;cursor:pointer;overflow:visible;
  contain:layout style paint;
        transition:transform .14s ease;
      }
      #ov-char:hover{transform:translateY(-2px) scale(1.02)}
      #ov-char:active{transform:scale(.94)}
      #ov-char.is-boing{animation:ovCharBoing .36s cubic-bezier(.22,1.25,.36,1)}
      #ov-char svg{width:100%;height:100%;display:block;overflow:visible;backface-visibility:hidden}
      #ov-char svg [data-rig]{backface-visibility:hidden}
      #ov-char svg .ch-blink{transform-box:fill-box;transform-origin:center;animation:pipBlink 4.3s ease-in-out infinite}
      #ov-char svg [data-rig="body"]{transform-origin:200px 350px;animation:pipBreathe 3.4s ease-in-out infinite}
      #ov-char svg [data-rig="head"]{transform-origin:200px 215px;animation:pipIdleHead 4.5s ease-in-out infinite}
      #ov-char svg [data-rig="hair"]{transform-origin:200px 160px;animation:pipHairSway 4.0s ease-in-out infinite}
      #ov-char svg [data-rig="book"],#ov-char svg [data-rig="notebook"]{transform-origin:200px 325px;animation:pipBookBob 3.4s ease-in-out infinite}
      #ov-char svg [data-rig="legs"]{transform-origin:200px 546px;animation:pipStandSway 4.8s ease-in-out infinite}
      #ov-char svg [data-rig="legL"]{transform-origin:172px 394px;animation:pipSitSwingL 3.2s ease-in-out infinite}
      #ov-char svg [data-rig="legR"]{transform-origin:228px 394px;animation:pipSitSwingR 3.2s ease-in-out infinite}
      #ov-char svg [data-rig="armL"]{transform-origin:152px 286px}
      #ov-char svg [data-rig="armR"]{transform-origin:248px 286px}
      #ov-char svg [data-rig="shadow"]{transform-origin:200px 548px}
      .root[data-mode="focus"]:not([data-guard="angry"]) #ov-char svg [data-rig="head"]{animation:pipFocusNod 4.4s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char{animation:pipAngryShake .60s cubic-bezier(.36,.07,.19,.97) infinite}
      .root[data-guard="angry"] #ov-char svg{animation:pipAngryTremble .32s linear infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="head"]{transform-origin:200px 210px;animation:pipAngryHead .82s cubic-bezier(.4,.05,.6,.95) infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="body"]{animation:pipAngryBody .68s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="legs"]{animation:none}
      .root[data-guard="angry"] #ov-char svg [data-rig="legL"]{animation:pipAngryStompL .68s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="legR"]{animation:pipAngryStompR .68s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="armL"]{animation:pipAngryArmL .48s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="armR"]{animation:pipAngryArmR .48s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="shadow"]{animation:pipAngryShadow .68s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg [data-rig="brows"]{animation:pipAngryBrows .44s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg .ch-angry-vein{transform-box:fill-box;transform-origin:50% 50%;animation:pipAngryVein .42s ease-in-out infinite}
      .root[data-guard="angry"] #ov-char svg .ch-steam-l{animation:pipSteamRise .80s ease-out infinite}
      .root[data-guard="angry"] #ov-char svg .ch-steam-r{animation:pipSteamRise .80s ease-out .38s infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="head"]{transform-origin:200px 218px;animation:pipIdleCozyHead 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="body"]{transform-origin:200px 350px;animation:pipIdleCozyBody 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="chairBack"]{transform-origin:200px 368px;animation:pipIdleCozyChairBack 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="hair"]{transform-origin:200px 160px;animation:pipIdleCozyHair 3.8s ease-in-out .16s infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg .wind-lock-l,
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg .wind-lock-r{transform-box:fill-box;transform-origin:50% 0%;animation:pipWindFlutter 3.2s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="book"],
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="notebook"]{transform-origin:200px 325px;animation:pipIdleCozyBook 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="legL"]{transform-origin:172px 394px;animation:pipIdleCozyLegL 3.2s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="legR"]{transform-origin:228px 394px;animation:pipIdleCozyLegR 3.2s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="armL"]{transform-origin:152px 286px;animation:pipIdleCozyArmL 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="armR"]{transform-origin:248px 286px;animation:pipIdleCozyArmR 3.8s ease-in-out infinite}
      .root[data-mode="idle"]:not([data-guard="angry"]):not([data-guard="vibe"]) #ov-char svg [data-rig="shadow"]{transform-origin:200px 534px;animation:pipIdleCozyShadow 3.8s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char:not(.is-boing),
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char:not(.is-boing){animation:pipVibeBounce 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="head"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="head"]{transform-origin:200px 220px;animation:pipVibeHead 1.6s cubic-bezier(.45,.05,.55,.95) infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="body"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="body"]{transform-origin:200px 350px;animation:pipVibeBody 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="chairBack"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="chairBack"]{transform-origin:200px 368px;animation:pipVibeChairBack 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="legs"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="legs"]{animation:none}
      .root[data-guard="vibe"] #ov-char svg [data-rig="legL"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="legL"]{transform-origin:172px 394px;animation:pipVibeLegL 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="legR"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="legR"]{transform-origin:228px 394px;animation:pipVibeLegR 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="armL"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="armL"]{transform-origin:152px 286px;animation:pipVibeArmL 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="armR"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="armR"]{transform-origin:248px 286px;animation:pipVibeArmR 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="shadow"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="shadow"]{transform-origin:200px 534px;animation:pipVibeShadow 1.6s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg [data-rig="hair"],
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg [data-rig="hair"]{transform-origin:200px 160px;animation:pipChillHair 1.6s ease-in-out .12s infinite}
      .root[data-guard="vibe"] #ov-char svg .wind-lock-l,
      .root[data-guard="vibe"] #ov-char svg .wind-lock-r,
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg .wind-lock-l,
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg .wind-lock-r{transform-box:fill-box;transform-origin:50% 0%;animation:pipWindFlutter 1.6s ease-in-out .12s infinite}
      .root[data-guard="vibe"] #ov-char svg .ch-float,
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg .ch-float{animation:pipNoteFloat 2.4s ease-in-out infinite}
      .root[data-guard="vibe"] #ov-char svg .ch-twinkle2,
      .root[data-mode="break"]:not([data-guard="angry"]) #ov-char svg .ch-twinkle2{animation:pipNoteFloat 2.4s ease-in-out .9s infinite}
      .info{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}
      .name-pill{
        display:inline-flex;align-items:center;gap:6px;
        padding:5px 15px 5px 11px;
        background:var(--pill-bg);color:var(--pill-ink);
        border:2.4px solid var(--outline);border-radius:999px;
        font-size:17px;font-weight:800;letter-spacing:.01em;line-height:1;
        box-shadow:0 3px 0 rgba(0,0,0,.32);
        transition:background .3s ease,color .3s ease;
      }
      .name-pill .np-lotus{width:22px;height:18px;flex:none;display:block;transform-origin:50% 80%;animation:ovLotusSway 3.6s ease-in-out infinite}
      .name-pill .np-lotus .lo{fill:var(--lotus-outer);stroke:var(--outline)}
      .name-pill .np-lotus .lc{fill:var(--lotus-center);stroke:var(--outline)}
      #ov-clock{
        font-size:42px;font-weight:900;line-height:1;letter-spacing:.03em;
        font-variant-numeric:tabular-nums;color:var(--clock-ink);
        -webkit-text-stroke:5px var(--outline);paint-order:stroke fill;
        text-shadow:0 2px 0 rgba(0,0,0,.42);
        -webkit-font-smoothing:antialiased;
        cursor:pointer;
      }
      .btns{display:flex;align-items:center;justify-content:center;gap:8px;width:100%}
      button{
        font:inherit;font-size:14.5px;font-weight:800;line-height:1;
        height:36px;padding:0 14px;
        display:inline-flex;align-items:center;justify-content:center;gap:6px;
        border:2.4px solid var(--outline);border-radius:999px;
        cursor:pointer;white-space:nowrap;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
        box-shadow:0 3px 0 rgba(0,0,0,.32);
        transition:transform .12s ease,background .22s ease,color .22s ease;
      }
      button:hover{transform:translateY(-1px)}
      button:active{transform:translateY(1px)}
      #ov-play{background:var(--btn-bg);color:var(--btn-ink);min-width:96px}
      #ov-play:hover{background:var(--btn-bg-hover)}
      #ov-play .btn-ico{width:13px;height:13px;flex:none;display:block}
      #ov-water{background:#FFF8EE;color:#2E1814;min-width:92px}
      #ov-water:hover{background:#F5EAD8}
      #ov-water .w-drop{width:14px;height:16px;flex:none;display:block}
      #ov-water.is-ringing{background:#2D6CB5;color:#FFFDF8;border-color:#0F2744;animation:pipPulse .95s ease-in-out infinite}
      #ov-alarm-stop{flex:1;background:#D4553A;color:#FFFDF8;border-color:#4A1A11;animation:pipPulse 1.0s ease-in-out infinite}
      #ov-alarm-stop[hidden],#ov-play[hidden]{display:none}
      #ov-alarm-stop .bell-ico{width:16px;height:16px;flex:none;transform-origin:50% 15%;animation:pipBell .7s ease-in-out infinite}
      #ov-site{
        max-width:100%;font-size:11px;font-weight:800;line-height:1.15;
        padding:3px 10px;border-radius:999px;border:1.8px solid var(--outline);
        background:rgba(28,18,24,.92);color:#FFF8EE;
        box-shadow:0 2px 0 rgba(0,0,0,.28);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
      }
      #ov-site[hidden]{display:none}
      #ov-site.is-study{background:#E3F8EA;border-color:#1B5A31;color:#144625}
      #ov-site.is-useless{background:#FFE4E6;border-color:#9C1D24;color:#781319}
      #ov-site.is-music{background:#E2F1FF;border-color:#1D5392;color:#143C6E}
      /* Hover-only subtle close button so resting widget has zero chrome */
      #ov-close,#ov-popout{
        position:absolute;top:0;width:24px;height:24px;padding:0;
        border-radius:999px;border:2px solid var(--outline);
        background:rgba(28,18,24,.88);color:#FFF8EE;font-size:12px;font-weight:900;
        opacity:0;pointer-events:none;transition:opacity .18s ease,transform .12s ease;
        box-shadow:0 2px 0 rgba(0,0,0,.3);
      }
      #ov-close{right:0;font-size:13px}
      #ov-popout{right:28px;font-size:11px}
      .root:hover #ov-close,.root:hover #ov-popout{opacity:1;pointer-events:auto}
      @media (hover:none){#ov-close,#ov-popout{opacity:.78;pointer-events:auto}}
      /* Floating Speech Bubble — positioned cleanly above Nidhi's head with comic tail, zero overlap */
      #ov-bubble{
        position:absolute;left:10px;bottom:calc(100% + 6px);z-index:30;pointer-events:none;
        max-width:316px;width:max-content;
        display:inline-flex;align-items:center;gap:6px;
        padding:7px 12px;white-space:normal;word-break:break-word;
        background:#FFF8EE;border:2.2px solid var(--outline);
        border-radius:16px;box-shadow:0 4px 12px rgba(0,0,0,.32);
        font-size:13px;font-weight:800;line-height:1.28;letter-spacing:.01em;color:#2E1814;
        -webkit-font-smoothing:antialiased;
        opacity:0;transform:translate3d(0,6px,0) scale(.9);
        transform-origin:42px 100%;
        transition:opacity .2s ease,transform .24s cubic-bezier(.22,1.2,.36,1);
      }
      #ov-bubble::before{
        content:'';position:absolute;left:42px;top:100%;
        border:7px solid transparent;border-top-color:var(--outline);
      }
      #ov-bubble::after{
        content:'';position:absolute;left:44px;top:calc(100% - 1px);
        border:5px solid transparent;border-top-color:#FFF8EE;
      }
      #ov-bubble.is-below{
        bottom:auto;top:calc(100% + 6px);
        transform-origin:42px 0%;
      }
      #ov-bubble.is-below::before{
        top:auto;bottom:100%;
        border-top-color:transparent;border-bottom-color:var(--outline);
      }
      #ov-bubble.is-below::after{
        top:auto;bottom:calc(100% - 1px);
        border-top-color:transparent;border-bottom-color:#FFF8EE;
      }
      #ov-bubble.is-show{will-change:transform,opacity;opacity:1;transform:translate3d(0,0,0) scale(1)}
      #ov-bubble.is-leaving{opacity:0;transform:translate3d(0,-4px,0) scale(.94)}
      #ov-bubble.is-angry{background:#FFF1EF;border-color:#A82C32;color:#6E1419}
      #ov-bubble.is-angry::before{border-top-color:#A82C32}
      #ov-bubble.is-angry::after{border-top-color:#FFF1EF}
      #ov-bubble.is-angry.is-below::before{border-top-color:transparent;border-bottom-color:#A82C32}
      #ov-bubble.is-angry.is-below::after{border-top-color:transparent;border-bottom-color:#FFF1EF}
      #ov-bubble.is-angry .pb-lotus{display:none}
      #ov-bubble.is-angry .pb-anger{display:inline-block}
      #ov-bubble.is-chill{background:#EFF7FF;border-color:#2D6CB5;color:#18385E}
      #ov-bubble.is-chill::before{border-top-color:#2D6CB5}
      #ov-bubble.is-chill::after{border-top-color:#EFF7FF}
      #ov-bubble.is-chill.is-below::before{border-top-color:transparent;border-bottom-color:#2D6CB5}
      #ov-bubble.is-chill.is-below::after{border-top-color:transparent;border-bottom-color:#EFF7FF}
      #ov-bubble .pb-lotus{width:16px;height:14px;flex:none;display:block}
      #ov-bubble .pb-lotus .lo{fill:var(--lotus-outer);stroke:var(--outline)}
      #ov-bubble .pb-lotus .lc{fill:var(--lotus-center);stroke:var(--outline)}
      #ov-bubble .pb-anger{display:none;flex:none;font-size:13px;line-height:1}
      #ov-bubble #ov-bubble-txt{min-width:0;display:block}
    </style>
    <div class="root" id="ov-root">
      <button type="button" id="ov-popout" title="Pop out for Desktop / New Tab">⧉</button>
      <button type="button" id="ov-close" title="Hide floating widget">×</button>
      <div id="ov-bubble" role="status" aria-live="polite">
        <span class="pb-anger" aria-hidden="true">💢</span>
        <svg class="pb-lotus" viewBox="0 0 38 32" aria-hidden="true">
          <path class="lo" d="M18.5 22.5 C11.5 22 6.5 17.5 4.8 11.5 C9.8 11.8 14.8 15.2 18.5 22.5 Z" stroke-width="2" stroke-linejoin="round"/>
          <path class="lo" d="M19.5 22.5 C26.5 22 31.5 17.5 33.2 11.5 C28.2 11.8 23.2 15.2 19.5 22.5 Z" stroke-width="2" stroke-linejoin="round"/>
          <path class="lc" d="M19 3 C14.8 8.6 14.5 16.5 19 22.6 C23.5 16.5 23.2 8.6 19 3 Z" stroke-width="2.1" stroke-linejoin="round"/>
        </svg>
        <span id="ov-bubble-txt">Hare Krishna!</span>
      </div>
      <div class="char-wrap">
        <div id="ov-char" role="button" tabindex="0" title="Click to cheer · Drag to move"></div>
      </div>
      <div class="info">
        <div class="name-pill">
          <svg class="np-lotus" viewBox="0 0 38 30" aria-hidden="true">
            <path class="lo" d="M17.5 23 C9.5 23 4 19 2.5 14.5 C8.5 14.5 13.5 17.5 17.5 23 Z" stroke-width="2.1" stroke-linejoin="round"/>
            <path class="lo" d="M20.5 23 C28.5 23 34 19 35.5 14.5 C29.5 14.5 24.5 17.5 20.5 23 Z" stroke-width="2.1" stroke-linejoin="round"/>
            <path class="lo" d="M18.5 22.5 C11.5 21 7 15.5 6.8 9 C12 10.5 15.8 15 18.5 22.5 Z" stroke-width="2.1" stroke-linejoin="round"/>
            <path class="lo" d="M19.5 22.5 C26.5 21 31 15.5 31.2 9 C26 10.5 22.2 15 19.5 22.5 Z" stroke-width="2.1" stroke-linejoin="round"/>
            <path class="lc" d="M19 3.5 C14.5 9.5 14.5 17 19 23.2 C23.5 17 23.5 9.5 19 3.5 Z" stroke-width="2.2" stroke-linejoin="round"/>
            <circle cx="19" cy="19.5" r="2.2" fill="#F9C94E" stroke="#29141C" stroke-width="1.3"/>
          </svg>
          <span id="ov-kind">Sakhi</span>
        </div>
        <div id="ov-clock" title="Double-click to reset timer">25:00</div>
        <div class="btns">
          <button type="button" id="ov-alarm-stop" hidden title="Stop alarm">
            <svg class="bell-ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3.2 C8.2 3.4 6.2 6.4 6 10.4 L5.2 15.2 C4.9 16.4 4 17.2 3.4 17.8 L20.6 17.8 C20 17.2 19.1 16.4 18.8 15.2 L18 10.4 C17.8 6.4 15.8 3.4 12 3.2 Z" fill="#FDE181" stroke="#2A1D17" stroke-width="2" stroke-linejoin="round"/>
              <path d="M9.6 18.2 C10 20 11 20.8 12 20.8 C13 20.8 14 20 14.4 18.2" fill="none" stroke="#2A1D17" stroke-width="2" stroke-linecap="round"/>
            </svg>
            <span>Stop Alarm</span>
          </button>
          <button type="button" id="ov-play"><span>Start</span></button>
          <button type="button" id="ov-water" title="Log a glass of water">
            <svg class="w-drop" viewBox="0 0 20 24" aria-hidden="true">
              <path d="M10 1.8 C10 1.8 18 10.6 18 15.4 C18 19.8 14.4 22.8 10 22.8 C5.6 22.8 2 19.8 2 15.4 C2 10.6 10 1.8 10 1.8 Z" fill="#5CC2FF" stroke="#1E73B8" stroke-width="1.8" stroke-linejoin="round"/>
              <path d="M6.4 14.6 C6.4 12.2 8.2 9.4 9.2 7.8" fill="none" stroke="#DDF4FF" stroke-width="2" stroke-linecap="round"/>
            </svg>
            <span class="w-txt">Drink</span>
          </button>
        </div>
        <div id="ov-site" hidden></div>
      </div>
    </div>`;

    wrap = shadow.getElementById('ov-root');
    const charEl = shadow.getElementById('ov-char');
    const playBtn = shadow.getElementById('ov-play');
    const waterBtn = shadow.getElementById('ov-water');
    const alarmBtn = shadow.getElementById('ov-alarm-stop');
    const closeBtn = shadow.getElementById('ov-close');
    const popoutBtn = shadow.getElementById('ov-popout');
    const clockEl = shadow.getElementById('ov-clock');

    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      // Optimistic 0ms UI feedback while Sakhi tab confirms
      if (currentState) {
        const nowRun = !currentState.running;
        const rem = computeRem(currentState);
        currentState = Object.assign({}, currentState, {
          running: nowRun,
          status: nowRun ? 'running' : 'paused',
          remSec: rem,
          endAt: nowRun ? (Date.now() + rem * 1000) : null
        });
        renderState(currentState);
      }
      sendCmd('toggle');
    });
    waterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (currentState) {
        const nextC = (currentState.waterCount || 0) + 1;
        const goal = currentState.waterGoal || 8;
        currentState = Object.assign({}, currentState, { waterCount: nextC, waterRinging: false });
        renderState(currentState);
        showBubble(`Hydrated! 💧 (${nextC}/${goal})`, 'chill');
      }
      sendCmd('water');
    });
    alarmBtn.addEventListener('click', (e) => { e.stopPropagation(); sendCmd('stopAlarm'); });
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); sendCmd('closeOverlay'); });
    popoutBtn.addEventListener('click', (e) => { e.stopPropagation(); sendCmd('openDesktopPiP'); });
    clockEl.addEventListener('dblclick', (e) => { e.stopPropagation(); sendCmd('reset'); });

    let suppressClick = false;
    charEl.addEventListener('click', (e) => {
      if (suppressClick) { suppressClick = false; return; }
      e.stopPropagation();
      charEl.classList.remove('is-boing');
      void charEl.offsetWidth;
      charEl.classList.add('is-boing');
      setTimeout(() => charEl && charEl.classList.remove('is-boing'), 380);
      const g = (currentState && currentState.guard) || 'normal';
      const gr = curGreet();
      if (g === 'angry') showBubble(gr + ' Close that tab!', 'angry');
      else if (g === 'vibe') showBubble(gr + ' ✨', 'chill');
      else showBubble(gr, 'normal');
      sendCmd('boing');
    });

    // Smooth dragging WITHOUT stealing clicks from #ov-char (no premature setPointerCapture!)
    let tracking = false, dragged = false, startX = 0, startY = 0, origRight = 20, origBottom = 20;
    const onWinMove = (e) => {
      if (!tracking) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragged && Math.hypot(dx, dy) > 5) {
        dragged = true;
        wrap.classList.add('is-dragging');
      }
      if (dragged) {
        pos.right = Math.max(8, origRight - dx);
        pos.bottom = Math.max(8, origBottom - dy);
        applyPos();
      }
    };
    const onWinUp = () => {
      if (!tracking) return;
      tracking = false;
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      wrap.classList.remove('is-dragging');
      if (dragged) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 60);
        savePos();
      }
      dragged = false;
    };
    wrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      tracking = true;
      dragged = false;
      startX = e.clientX;
      startY = e.clientY;
      origRight = pos.right;
      origBottom = pos.bottom;
      window.addEventListener('pointermove', onWinMove);
      window.addEventListener('pointerup', onWinUp);
      window.addEventListener('pointercancel', onWinUp);
    });

    (document.documentElement || document.body).appendChild(host);
    applyPos();
    loadPos();
  }

  function showBubble(text, kind) {
    if (!shadow) return;
    const bub = shadow.getElementById('ov-bubble');
    const txt = shadow.getElementById('ov-bubble-txt');
    if (!bub || !txt || !text) return;
    bub.classList.toggle('is-angry', kind === 'angry');
    bub.classList.toggle('is-chill', kind === 'chill');
    const nearTop = host && host.getBoundingClientRect().top < 68;
    bub.classList.toggle('is-below', !!nearTop);
    txt.textContent = text;
    clearTimeout(bubbleTimer);
    clearTimeout(bubbleHideTimer);
    bub.classList.remove('is-leaving', 'is-show');
    requestAnimationFrame(() => {
      if (!shadow) return;
      void bub.offsetWidth;
      bub.classList.add('is-show');
    });
    bubbleTimer = setTimeout(() => {
      if (!shadow) return;
      bub.classList.add('is-leaving');
      bubbleHideTimer = setTimeout(() => {
        if (bub) bub.classList.remove('is-show', 'is-leaving');
      }, 240);
    }, 4000);
  }

  function renderClock() {
    if (!shadow || !currentState) return;
    const el = shadow.getElementById('ov-clock');
    if (!el) return;
    const str = fmtHMS(computeRem(currentState));
    if (el.textContent !== str) el.textContent = str;
  }

  function syncTicker() {
    clearInterval(tickTimer);
    tickTimer = 0;
    if (overlayEnabled && currentState && currentState.running && !document.hidden) {
      tickTimer = setInterval(renderClock, 1000);
    }
    clearInterval(dialogueTimer);
    dialogueTimer = 0;
    if (overlayEnabled && currentState && !document.hidden) {
      const g = currentState.guard || 'normal';
      if (g === 'angry') {
        dialogueTimer = setInterval(() => {
          if (!overlayEnabled || document.hidden || !currentState || currentState.guard !== 'angry') return;
          showBubble(ANGRY_LINES[angryIdx++ % ANGRY_LINES.length], 'angry');
        }, 5200);
      } else if (g === 'vibe') {
        dialogueTimer = setInterval(() => {
          if (!overlayEnabled || document.hidden || !currentState || currentState.guard !== 'vibe') return;
          const ln = BREAK_LINES[breakIdx++ % BREAK_LINES.length]; showBubble(ln === 'Hare Krishna!' ? curGreet() : ln, 'chill');
        }, 5800);
      }
    }
  }

  function renderState(st) {
    if (!overlayEnabled || !st) {
      unmount();
      return;
    }
    currentState = st;
    if (document.hidden) {
      needsSync = true;
      syncTicker();
      return;
    }
    needsSync = false;
    ensureMounted();
    if (!shadow || !wrap) return;

    wrap.dataset.mode = st.mode || 'idle';
    wrap.dataset.guard = st.guard && st.guard !== 'normal' ? st.guard : '';
    wrap.dataset.alarm = st.alarmRinging ? '1' : '';
    wrap.classList.toggle('is-hidden', !!document.hidden);

    const kindEl = shadow.getElementById('ov-kind');
    if (kindEl && kindEl.textContent !== (st.name || 'Sakhi')) {
      kindEl.textContent = st.name || 'Sakhi';
    }

    renderClock();

    const playBtn = shadow.getElementById('ov-play');
    const alarmBtn = shadow.getElementById('ov-alarm-stop');
    if (alarmBtn) alarmBtn.hidden = !st.alarmRinging;
    if (playBtn) {
      playBtn.hidden = !!st.alarmRinging;
      const isRun = !!st.running;
      const lblTxt = isRun ? 'Pause' : (st.status === 'paused' ? 'Resume' : 'Start');
      const pKey = (isRun ? '1' : '0') + '|' + lblTxt;
      if (pKey !== lastPlayKey) {
        lastPlayKey = pKey;
        const ico = isRun
          ? '<svg class="btn-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2.2" width="3.8" height="11.6" rx="1.6" fill="currentColor"/><rect x="9.2" y="2.2" width="3.8" height="11.6" rx="1.6" fill="currentColor"/></svg>'
          : '<svg class="btn-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 2.4 C3.6 2.1 3 2.5 3 3.2 V12.8 C3 13.5 3.6 13.9 4.2 13.6 L12.8 8.8 C13.4 8.5 13.4 7.5 12.8 7.2 Z" fill="currentColor"/></svg>';
        playBtn.innerHTML = ico + '<span>' + lblTxt + '</span>';
      }
    }

    const wb = shadow.getElementById('ov-water');
    if (wb) {
      const txtEl = wb.querySelector('.w-txt');
      const wLabel = st.waterRinging ? 'Drink!' : 'Drink';
      if (txtEl && txtEl.textContent !== wLabel) txtEl.textContent = wLabel;
      wb.classList.toggle('is-ringing', !!st.waterRinging);
      wb.title = `Log a glass of water (${st.waterCount || 0}/${st.waterGoal || 8} today)`;
    }

    const siteEl = shadow.getElementById('ov-site');
    if (siteEl) {
      if (st.siteLabel) {
        if (siteEl.textContent !== st.siteLabel) siteEl.textContent = st.siteLabel;
        siteEl.className = st.siteCls || '';
        siteEl.hidden = false;
      } else {
        siteEl.hidden = true;
      }
    }

    const gKey = (st.guard === 'angry') ? 'angry' : (st.guard === 'vibe' || st.mode === 'break' ? 'vibe' : 'normal');
    const chosenSvg = (cachedSvgs && cachedSvgs[gKey]) || st.svgMarkup || FALLBACK_SVG;
    if (chosenSvg && chosenSvg !== lastSvg) {
      lastSvg = chosenSvg;
      const charEl = shadow.getElementById('ov-char');
      if (charEl) charEl.innerHTML = chosenSvg;
    }

    const curGuard = st.guard || 'normal';
    const guardChanged = curGuard !== lastGuard;
    lastGuard = curGuard;

    if (st.bubbleText && typeof st.bubbleSeq === 'number' && st.bubbleSeq !== lastBubbleSeq) {
      lastBubbleSeq = st.bubbleSeq;
      showBubble(st.bubbleText, st.bubbleKind || 'normal');
    } else if (guardChanged) {
      if (curGuard === 'angry') showBubble(ANGRY_LINES[angryIdx++ % ANGRY_LINES.length], 'angry');
      else if (curGuard === 'vibe') showBubble(curGreet(), 'chill');
    }

    syncHostVisibility();
    syncTicker();
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'SAKHI_OVERLAY_STATE') return;
    overlayEnabled = !!msg.enabled;
    if (!overlayEnabled) {
      unmount();
    } else if (msg.state) {
      renderState(msg.state);
    }
  });

  function syncHostVisibility() {
    if (!host) return;
    const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    host.style.display = fs ? 'none' : '';
    if (wrap) {
      wrap.classList.toggle('is-hidden', !!document.hidden || fs);
    }
  }
  document.addEventListener('fullscreenchange', syncHostVisibility, { passive: true });
  document.addEventListener('webkitfullscreenchange', syncHostVisibility, { passive: true });

  document.addEventListener('visibilitychange', () => {
    syncHostVisibility();
    syncTicker();
    if (document.hidden) {
      // Release cached character SVG strings after 30s in background to keep RAM near zero
      clearTimeout(bgReleaseTimer);
      bgReleaseTimer = setTimeout(() => {
        if (document.hidden) { cachedSvgs = null; needsSync = true; }
      }, 30000);
    } else {
      clearTimeout(bgReleaseTimer);
      bgReleaseTimer = 0;
      if (needsSync || !cachedSvgs || !host) {
        hydrateFromStorage();
      } else if (overlayEnabled && currentState) {
        renderState(currentState);
        renderClock();
      }
    }
  });

  window.addEventListener('resize', () => {
    if (document.hidden || !host || resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; applyPos(); });
  }, { passive: true });
  window.addEventListener('pageshow', () => { if (!document.hidden) hydrateFromStorage(); }, { passive: true });
  window.addEventListener('focus', () => {
    if (!document.hidden && overlayEnabled) {
      if (needsSync || !cachedSvgs || !host) hydrateFromStorage();
      else { ensureMounted(); renderClock(); }
    }
  }, { passive: true });

  function hydrateFromStorage() {
    if (document.hidden) { needsSync = true; return; }
    try {
      chrome.storage.local.get(['overlayEnabled', 'widgetState', 'widgetSvgs', 'overlayPos'], (res) => {
        void chrome.runtime.lastError;
        if (!res || document.hidden) { if (document.hidden) needsSync = true; return; }
        if (res.widgetSvgs) cachedSvgs = res.widgetSvgs;
        if (res.overlayPos && typeof res.overlayPos.right === 'number' && typeof res.overlayPos.bottom === 'number') {
          pos = { right: res.overlayPos.right, bottom: res.overlayPos.bottom };
        }
        overlayEnabled = (typeof res.overlayEnabled === 'boolean') ? res.overlayEnabled : true;
        if (!overlayEnabled) {
          unmount();
        } else if (res.widgetState) {
          renderState(res.widgetState);
        } else {
          renderState(FALLBACK_STATE);
          try {
            chrome.runtime.sendMessage({ type: 'SAKHI_OVERLAY_HELLO' }, (r) => {
              void chrome.runtime.lastError;
              if (r && r.enabled && r.state && !document.hidden) {
                overlayEnabled = true;
                renderState(r.state);
              }
            });
          } catch (_) {}
        }
      });
    } catch (_) {}
  }

  // Live reactive sync: zero DOM/memory churn on hidden background tabs!
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes) return;
      if (changes.overlayEnabled) {
        overlayEnabled = !!changes.overlayEnabled.newValue;
        if (!overlayEnabled) { unmount(); cachedSvgs = null; return; }
      }
      if (document.hidden) {
        // Defer all state/SVG updates until user actually switches back to this tab
        needsSync = true;
        return;
      }
      if (changes.overlayPos && changes.overlayPos.newValue) {
        const p = changes.overlayPos.newValue;
        if (typeof p.right === 'number' && typeof p.bottom === 'number') {
          pos = { right: p.right, bottom: p.bottom };
          applyPos();
        }
      }
      if (changes.widgetSvgs && changes.widgetSvgs.newValue) {
        cachedSvgs = changes.widgetSvgs.newValue;
      }
      if (changes.widgetState && changes.widgetState.newValue) {
        currentState = changes.widgetState.newValue;
      }
      if (overlayEnabled && currentState) {
        renderState(currentState);
      } else if (overlayEnabled) {
        hydrateFromStorage();
      }
    });
  } catch (_) {}

  // Idle-defer first mount so heavy websites never contend with overlay during initial load
  if (!document.hidden) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => { if (!document.hidden) hydrateFromStorage(); }, { timeout: 500 });
    } else {
      setTimeout(() => { if (!document.hidden) hydrateFromStorage(); }, 120);
    }
  } else {
    needsSync = true;
  }
})();
