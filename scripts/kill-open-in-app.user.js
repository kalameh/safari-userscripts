// ==UserScript==
// @name         Kill "Open in App" Banners
// @name:fa      حذف بنر «باز کردن در برنامه»
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  Removes the page-built "Open in App" banners that sites pin to the top of the screen.
// @description:fa بنرهای «باز کردن در برنامه» را که سایت‌ها بالای صفحه می‌چسبانند حذف می‌کند.
// @author       kalameh
// @match        *://*/*
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/kill-open-in-app.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/kill-open-in-app.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Kill "Open in App" Banners
  //
  // Two layers:
  //  1. A CSS layer that hides elements whose class/id matches the naming
  //     patterns sites commonly use for app-install banners.
  //  2. A JS sweep that recognises the generic shape of these banners:
  //     fixed/sticky, short (<= 130px), pinned to the top of the viewport,
  //     pitching the app in its text, and carrying an app-store link, an
  //     app-scheme link or a close (x) control.
  //
  // Honest limit: Apple's own Smart App Banner (the one a site requests with
  // a <meta name="apple-itunes-app"> tag) is drawn by Safari itself, not by
  // the page, so no script can remove it. Everything the page builds itself —
  // which is most of the annoying ones — is fair game.
  //
  // The rules are deliberately conservative: headers and navigation survive
  // unless they match every single banner criterion, tall promos survive, and
  // main content containers are never hidden.
  // ---------------------------------------------------------------------------

  var STYLE_ID = 'kill-open-in-app-style';
  var HIDDEN_ATTR = 'data-safari-userscripts-hidden';

  var BANNER_CSS = [
    '[class*="app-banner" i]',
    '[class*="app_banner" i]',
    '[id*="app-banner" i]',
    '[class*="open-in-app" i]',
    '[class*="open_app" i]',
    '[class*="open-app" i]',
    '[class*="OpenInApp"]',
    '[class*="smartbanner" i]',
    '[class*="smart-banner" i]',
    '[id*="smartbanner" i]',
    '[class*="app-promo" i]',
    '[class*="apppromo" i]',
    '[class*="download-app" i]',
    '[class*="download_the_app" i]',
    '[class*="get-the-app" i]',
    '[class*="install-app" i]'
  ].join(',\n') + ' {\n  display: none !important;\n}';

  var PITCH_RE = /open in (the )?app|continue in app|use the app|get the app|view in (the )?app|open the app|باز کردن در برنامه|در اپلیکیشن|مشاهده در برنامه/i;
  var STORE_RE = /apps\.apple\.com|itunes\.apple\.com|play\.google\.com|market\.android\.com/i;
  var SCHEME_RE = /^[a-z][a-z0-9.+-]*:/i;
  var CLOSE_TEXT_RE = /^(×|✕|✖|x|بستن)$/i;
  var CLOSE_LABEL_RE = /close|بستن/i;

  var MAX_BANNER_HEIGHT = 130;
  var MAX_BANNER_TEXT = 600;   // banners are short; long text means real content
  var MAX_TOP_OFFSET = 140;    // "pinned to the top" tolerance

  var processed = new WeakSet();

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = BANNER_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function hasAppLinkOrClose(el) {
    var clickables = el.querySelectorAll('a[href], button, [role="button"]');
    for (var i = 0; i < clickables.length; i++) {
      var node = clickables[i];
      var href = node.getAttribute('href') || '';
      if (href) {
        if (STORE_RE.test(href)) return true;
        // App deep links use a custom scheme (reddit://, tg://, ...).
        if (SCHEME_RE.test(href) && !/^https?:/i.test(href)) return true;
      }
      if (CLOSE_TEXT_RE.test((node.textContent || '').trim())) return true;
      if (CLOSE_LABEL_RE.test(node.getAttribute('aria-label') || '')) return true;
      var cls = '';
      try { cls = typeof node.className === 'string' ? node.className : ''; } catch (e) { /* SVG etc. */ }
      if (/\bclose\b/i.test(cls)) return true;
    }
    return false;
  }

  function isBanner(el) {
    var tag = el.tagName;
    if (!tag || tag === 'HTML' || tag === 'BODY' || tag === 'MAIN' ||
        tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return false;
    // Never hide a container that wraps the page's main content.
    if (el.querySelector && el.querySelector('main')) return false;

    var rect;
    try { rect = el.getBoundingClientRect(); } catch (e) { return false; }
    if (!rect || rect.height <= 0 || rect.height > MAX_BANNER_HEIGHT) return false;
    if (rect.top < -20 || rect.top > MAX_TOP_OFFSET) return false;
    if (rect.width < 120) return false;

    var position;
    try { position = window.getComputedStyle(el).position; } catch (e) { return false; }
    if (position !== 'fixed' && position !== 'sticky') return false;

    var text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > MAX_BANNER_TEXT) return false;
    if (!PITCH_RE.test(text)) return false;

    return hasAppLinkOrClose(el);
  }

  function hideElement(el) {
    try {
      el.style.setProperty('display', 'none', 'important');
      el.setAttribute(HIDDEN_ATTR, '1');
    } catch (e) { /* ignore */ }
  }

  var sweepIndex = 0;
  var sweepNodes = null;

  function sweepStep() {
    if (!sweepNodes) return;
    var deadline = Date.now() + 12; // small time slices; never jank the page
    while (sweepIndex < sweepNodes.length && Date.now() < deadline) {
      var el = sweepNodes[sweepIndex++];
      if (!el || processed.has(el)) continue;
      try {
        if (isBanner(el)) {
          hideElement(el);
          processed.add(el);
        } else if ((el.textContent || '').trim().length > 0) {
          // Fully checked with its text in place; don't re-check forever.
          // (Elements still waiting for their text get another chance on the
          // next sweep, e.g. banners whose label loads late.)
          processed.add(el);
        }
      } catch (e) { /* ignore */ }
    }
    if (sweepIndex < sweepNodes.length) {
      setTimeout(sweepStep, 0);
    } else {
      sweepNodes = null;
      sweepIndex = 0;
    }
  }

  function sweep() {
    if (!document.body) return;
    var all = document.body.querySelectorAll('*');
    sweepNodes = [];
    for (var i = 0; i < all.length; i++) sweepNodes.push(all[i]);
    sweepIndex = 0;
    sweepStep();
  }

  var debounceTimer = null;
  function scheduleSweep() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      try { sweep(); } catch (e) { /* ignore */ }
    }, 300);
  }

  function init() {
    try {
      injectCss();
      sweep();
      // Banners love to slide in late; check again shortly after load.
      setTimeout(sweep, 1000);
      setTimeout(sweep, 3000);
      var observer = new MutationObserver(scheduleSweep);
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true
        });
      }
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
