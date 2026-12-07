// ==UserScript==
// @name         Force Picture-in-Picture
// @name:fa      تصویر در تصویر اجباری
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  Re-enables Picture-in-Picture on videos that sites try to lock down, and adds a small PiP button to every video.
// @description:fa قابلیت تصویر در تصویر را روی ویدیوهایی که سایت‌ها قفلش کرده‌اند دوباره فعال می‌کند و روی هر ویدیو یک دکمهٔ کوچک PiP می‌گذارد.
// @author       kalameh
// @match        *://*/*
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/force-pip.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/force-pip.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Force Picture-in-Picture
  //
  // Some sites set the `disablepictureinpicture` attribute on their videos so
  // the stream can never leave the page. This script removes that attribute
  // (and keeps removing it when a site re-adds it) and puts one small floating
  // button on every video that enters Picture-in-Picture with a single tap.
  //
  // Notes:
  //  - PiP always needs a user gesture, so the button is the trigger; nothing
  //    here tries to start PiP automatically.
  //  - DRM-protected streams (FairPlay/EME) cannot be PiP'd by any script.
  //  - The video element itself is never wrapped, moved or re-controlled.
  // ---------------------------------------------------------------------------

  var BUTTON_CLASS = 'force-pip-btn';
  var Z_INDEX = 2147483646;

  var PIP_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5" stroke="#fff" stroke-width="2"/>' +
    '<rect x="12" y="11" width="7" height="5" rx="1.2" fill="#fff"/>' +
    '</svg>';

  var tracked = new Map(); // video element -> button element
  var rafPending = false;

  function cleanVideo(video) {
    if (video.hasAttribute('disablepictureinpicture')) {
      video.removeAttribute('disablepictureinpicture');
    }
    // Safari exposes the same lock as a property on some builds.
    try {
      if (video.disablePictureInPicture) video.disablePictureInPicture = false;
    } catch (e) { /* read-only on some engines */ }
  }

  function togglePiP(video) {
    // Every step is best-effort: a failed attempt must never break the page.
    try {
      // Already in PiP (standard API) -> leave PiP.
      if (document.pictureInPictureElement === video) {
        document.exitPictureInPicture().catch(function () {});
        return;
      }
      // Already in PiP (Safari API) -> back inline.
      if (typeof video.webkitPresentationMode === 'string' &&
          video.webkitPresentationMode === 'picture-in-picture' &&
          typeof video.webkitSetPresentationMode === 'function') {
        video.webkitSetPresentationMode('inline');
        return;
      }
      // 1) Standard API (iPad Safari, desktop browsers).
      if (typeof video.requestPictureInPicture === 'function') {
        var p = video.requestPictureInPicture();
        if (p && typeof p.catch === 'function') {
          p.catch(function () { fallbackPiP(video); });
        }
        return;
      }
      fallbackPiP(video);
    } catch (e) {
      fallbackPiP(video);
    }
  }

  function fallbackPiP(video) {
    // 2) Safari's presentation-mode API.
    try {
      if (typeof video.webkitSetPresentationMode === 'function') {
        video.webkitSetPresentationMode('picture-in-picture');
        return;
      }
    } catch (e) { /* fall through */ }
    // 3) iPhone fallback: the native fullscreen player, which offers PiP
    //    from its own controls on supported devices.
    try {
      if (typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
      }
    } catch (e) { /* nothing left to try; stay silent */ }
  }

  function makeButton(video) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = BUTTON_CLASS;
    btn.setAttribute('aria-label', 'Picture in Picture');
    btn.title = 'Picture in Picture';
    btn.innerHTML = PIP_ICON;
    btn.style.cssText =
      'position:fixed;' +
      'width:40px;height:30px;' +
      'display:none;' +
      'align-items:center;justify-content:center;' +
      'padding:0;margin:0;' +
      'background:rgba(0,0,0,0.55);' +
      'border:none;border-radius:999px;' +
      'cursor:pointer;' +
      'z-index:' + Z_INDEX + ';' +
      '-webkit-tap-highlight-color:transparent;';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      togglePiP(video);
    });
    (document.body || document.documentElement).appendChild(btn);
    return btn;
  }

  function attach(video) {
    if (tracked.has(video)) return;
    cleanVideo(video);
    var btn = makeButton(video);
    tracked.set(video, btn);
    var update = function () { requestUpdate(); };
    video.addEventListener('loadedmetadata', update);
    video.addEventListener('playing', update);
    video.addEventListener('enterpictureinpicture', update);
    video.addEventListener('leavepictureinpicture', update);
  }

  function detach(video) {
    var btn = tracked.get(video);
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
    tracked.delete(video);
  }

  function updateButton(video, btn) {
    if (!video.isConnected) { detach(video); return; }
    cleanVideo(video);
    var rect = video.getBoundingClientRect();
    var inViewport =
      rect.bottom > 0 && rect.right > 0 &&
      rect.top < window.innerHeight && rect.left < window.innerWidth;
    var usable = inViewport && video.readyState >= 1 && rect.width >= 60 && rect.height >= 40;
    if (!usable) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = 'flex';
    btn.style.top = (rect.top + 8) + 'px';
    btn.style.left = (rect.right - 48) + 'px'; // 40px button + 8px margin
  }

  function updateAll() {
    tracked.forEach(function (btn, video) {
      try { updateButton(video, btn); } catch (e) { /* keep going */ }
    });
  }

  function requestUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      updateAll();
    });
  }

  function scanForVideos(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.tagName === 'VIDEO') attach(root);
    var videos = root.querySelectorAll ? root.querySelectorAll('video') : [];
    for (var i = 0; i < videos.length; i++) attach(videos[i]);
  }

  function startObservers() {
    // New videos appearing in the page.
    var domObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          if (added[j].nodeType === 1) scanForVideos(added[j]);
        }
      }
      requestUpdate();
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });

    // Sites that re-add the lock attribute after we removed it. We only watch
    // this one attribute; our own removal triggers one harmless extra pass.
    var attrObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var t = mutations[i].target;
        if (t && t.tagName === 'VIDEO') cleanVideo(t);
      }
    });
    attrObserver.observe(document.documentElement, {
      attributes: true,
      subtree: true,
      attributeFilter: ['disablepictureinpicture']
    });
  }

  function init() {
    try {
      scanForVideos(document.body || document.documentElement);
      startObservers();
      window.addEventListener('scroll', requestUpdate, { capture: true, passive: true });
      window.addEventListener('resize', requestUpdate);
      // Light housekeeping: catch layout shifts, late videos, removed videos.
      setInterval(function () {
        scanForVideos(document.body || document.documentElement);
        requestUpdate();
      }, 1000);
      requestUpdate();
    } catch (e) { /* never break the page */ }
  }

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } catch (e) { /* never break the page */ }
})();
