// ==UserScript==
// @name         Persian RTL Fixer
// @name:fa      راست‌چین‌کن فارسی
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  Detects Persian/Arabic text blocks that websites render left-aligned (GitHub, Reddit, Notion, ...) and switches them to proper RTL layout.
// @description:fa متن‌های فارسی و عربی را که سایت‌ها چپ‌چین نشان می‌دهند پیدا می‌کند و آن‌ها را به‌درستی راست‌چین می‌کند.
// @author       kalameh
// @match        *://*/*
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-rtl-fixer.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-rtl-fixer.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Persian RTL Fixer
  //
  // Many sites render every text block as LTR, so Persian/Arabic comments and
  // paragraphs end up left-aligned with punctuation on the wrong side. This
  // script scans text containers, counts Arabic-script vs Latin letters, and
  // flips blocks that are clearly Persian/Arabic to dir="rtl" + right aligned.
  //
  // Safety rules:
  //  - Only attributes are changed (dir / text-align). The DOM structure is
  //    never touched, so live editors (Notion, Google Docs clones, ...) keep
  //    working.
  //  - Code (pre/code/kbd/samp), textareas, scripts and styles are excluded,
  //    both as targets and when measuring a block's text.
  //  - The heuristic is deliberately conservative: a block needs at least 4
  //    Arabic-script letters and more Arabic-script than Latin letters.
  // ---------------------------------------------------------------------------

  var CANDIDATE_SELECTOR = [
    'p', 'li', 'td', 'th', 'blockquote',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'dd', 'dt', 'figcaption',
    'div', 'span', 'article', 'section'
  ].join(',');

  // Generic containers are only considered when they carry text directly,
  // otherwise every wrapper div on the page would qualify through its children
  // (the real text blocks inside them are candidates on their own).
  var DIRECT_TEXT_TAGS = { DIV: true, SPAN: true, ARTICLE: true, SECTION: true };

  // Never look inside these, neither as a target nor as part of a measurement.
  var SKIP_TAGS = {
    PRE: true, CODE: true, KBD: true, SAMP: true,
    SCRIPT: true, STYLE: true, TEXTAREA: true, NOSCRIPT: true
  };
  var SKIP_ANCESTOR_SELECTOR = 'pre, code, kbd, samp, textarea, script, style, noscript';

  // Arabic script blocks: Arabic, Arabic Supplement, Arabic Extended-A,
  // Arabic Presentation Forms-A and -B.
  var ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
  var LATIN_RE = /[A-Za-z]/g;

  var MIN_ARABIC = 4;          // a block needs at least this many Arabic-script letters
  var LTR_OVERRIDE_MIN = 10;   // an explicit dir="ltr" is only overridden when the
  var LTR_OVERRIDE_RATIO = 3;  // block is unambiguously Persian (>=10 letters, >=3:1)

  var CHUNK_SIZE = 120;        // elements processed per macrotask, keeps pages smooth

  var queue = [];
  var queueScheduled = false;

  function hasDirectText(el) {
    var nodes = el.childNodes;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].nodeType === 3 && /\S/.test(nodes[i].nodeValue)) return true;
    }
    return false;
  }

  // Text of an element, ignoring everything inside code/script/style subtrees.
  function collectText(el) {
    var parts = [];
    var stack = [el];
    while (stack.length) {
      var node = stack.pop();
      if (node.nodeType === 3) {
        parts.push(node.nodeValue);
      } else if (node.nodeType === 1) {
        if (node !== el && SKIP_TAGS[node.tagName]) continue;
        var children = node.childNodes;
        for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
    }
    return parts.join(' ');
  }

  function countMatches(text, re) {
    var m = text.match(re);
    return m ? m.length : 0;
  }

  function fixElement(el) {
    // Skip anything living inside code / form / script territory.
    if (el.closest && el.closest(SKIP_ANCESTOR_SELECTOR)) return;
    if (DIRECT_TEXT_TAGS[el.tagName] && !hasDirectText(el)) return;

    var dirAttr = el.getAttribute('dir');
    if (dirAttr === 'rtl' || el.dir === 'rtl') return; // already correct

    var text = collectText(el);
    if (!text) return;

    var arabic = countMatches(text, ARABIC_RE);
    if (arabic < MIN_ARABIC) return;
    var latin = countMatches(text, LATIN_RE);
    if (arabic <= latin) return; // not predominantly Arabic-script

    if (dirAttr === 'ltr') {
      // The site explicitly claimed LTR. Only override a clearly mislabeled
      // Persian block, never a genuinely mixed one.
      if (arabic < LTR_OVERRIDE_MIN || arabic < LTR_OVERRIDE_RATIO * latin) return;
    }

    el.dir = 'rtl';
    try {
      // Centered blocks (headlines, hero text) keep their centering.
      if (window.getComputedStyle(el).textAlign !== 'center') {
        el.style.textAlign = 'right';
      }
    } catch (e) { /* computed style is best-effort */ }
  }

  function processChunk() {
    queueScheduled = false;
    var n = Math.min(CHUNK_SIZE, queue.length);
    for (var i = 0; i < n; i++) {
      var el = queue.shift();
      try { fixElement(el); } catch (e) { /* one bad node must not stop the rest */ }
    }
    if (queue.length) scheduleProcessing();
  }

  function scheduleProcessing() {
    if (queueScheduled) return;
    queueScheduled = true;
    setTimeout(processChunk, 0);
  }

  function enqueue(el) {
    queue.push(el);
    scheduleProcessing();
  }

  function scanRoot(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(CANDIDATE_SELECTOR)) enqueue(root);
    var found = root.querySelectorAll ? root.querySelectorAll(CANDIDATE_SELECTOR) : [];
    for (var i = 0; i < found.length; i++) enqueue(found[i]);
  }

  // --- Live pages: re-scan whatever changes, debounced. ----------------------
  // We observe childList + characterData only. Our own writes are attribute
  // and style changes, which are NOT observed, so no feedback loop is possible.
  var pendingRoots = [];
  var debounceTimer = null;

  function noteRoot(el) {
    if (!el || el.nodeType !== 1) return;
    pendingRoots.push(el);
    // Text added inside an existing block: the block itself is the candidate.
    if (el.closest) {
      var ancestor = el.closest(CANDIDATE_SELECTOR);
      if (ancestor && ancestor !== el) pendingRoots.push(ancestor);
    }
    if (debounceTimer) return;
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      var roots = pendingRoots;
      pendingRoots = [];
      for (var i = 0; i < roots.length; i++) scanRoot(roots[i]);
    }, 250);
  }

  function startObserver() {
    if (!document.documentElement) return;
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'characterData') {
          noteRoot(m.target.parentElement);
        }
        for (var j = 0; j < m.addedNodes.length; j++) {
          var node = m.addedNodes[j];
          if (node.nodeType === 1) noteRoot(node);
          else if (node.nodeType === 3) noteRoot(node.parentElement);
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function init() {
    try {
      scanRoot(document.body || document.documentElement);
      startObserver();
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
