// ==UserScript==
// @name         کتابخوان مینیمال
// @name:en      Minimal Book Reader
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  کتابخوان مینیمال و زیبا برای فایل‌های EPUB و TXT با کتابخانهٔ شخصی روی خود دستگاه — بدون سرور و بدون آپلود؛ کتاب‌ها و جای خواندنتان فقط پیش خودتان می‌ماند.
// @description:en A beautiful, minimal EPUB/TXT reader with a private on-device library — no servers, no uploads; your books and reading position never leave your device.
// @author       kalameh
// @match        *://*/*
// @grant        GM.setValue
// @grant        GM.getValue
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/minimal-book-reader.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/minimal-book-reader.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Minimal Book Reader (کتابخوان مینیمال)
  //
  // A small floating button opens a private bookshelf. Books (EPUB or TXT)
  // are parsed entirely on the device with a dependency-free ZIP/EPUB engine
  // and read in a calm, paper-like reader: three themes, adjustable type,
  // per-book direction (RTL for Persian/Arabic books), chapter list, and a
  // remembered reading position per book.
  //
  // Library: when the userscript manager provides GM storage (the
  // Userscripts app on Safari does — its storage is namespaced to this
  // script and shared across all sites), books can be stored in that space:
  // raw bytes as base64, split into chunks of at most ~500 KB per value,
  // plus a small index. Caps are enforced honestly: at most 10 MB per book
  // and ~40 MB for the whole library. If only localStorage is available
  // (plain page context), the library is disabled with a clear note and
  // books are read for the session only; positions still persist.
  //
  // The book's own CSS is ignored on purpose — the reader's typography is
  // the product. Chapter HTML is sanitized with a DOM walk (scripts,
  // iframes, forms, event handlers and javascript: URLs are removed).
  //
  // Honest limits:
  //  - DEFLATE-compressed EPUB entries need DecompressionStream
  //    (Safari 16.4+). STORE-only EPUBs work without it.
  //  - Library books live in the Userscripts app's storage on this device
  //    only — no iCloud, no sync. Removing the app's data removes them.
  //  - Image-heavy EPUBs may exceed the caps; the original file in the
  //    Files app is never touched either way.
  // ---------------------------------------------------------------------------

  // ------------------------------------------------------------- constants
  var POS_PREFIX = 'mbr-pos:';
  var LIB_INDEX_KEY = 'mbr-lib:index';
  var LIB_CHUNK_PREFIX = 'mbr-lib:'; // + bookKey + ':' + chunkIndex
  var SETTINGS_KEY = 'mbr-settings';
  var CHUNK_CHARS = 500 * 1024;              // max characters per stored value
  var MAX_BOOK_BYTES = 10 * 1024 * 1024;     // per-book raw cap
  var MAX_LIBRARY_BYTES = 40 * 1024 * 1024;  // total stored (base64) budget
  var Z_BUTTON = 2147483646;
  var Z_OVERLAY = 2147483647;
  var FONT_FA = "Vazirmatn, Tahoma, 'Segoe UI', Arial, sans-serif";
  var FONT_BOOK_RTL = "Vazirmatn, Tahoma, Georgia, serif";
  var FONT_BOOK_LTR = "Georgia, 'Times New Roman', Times, serif";

  var BOOK_ICON =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<path d="M12 5.5 C10.2 4 7.6 3.4 4.5 3.6 L4.5 19.4 C7.6 19.2 10.2 19.8 12 21.3 C13.8 19.8 16.4 19.2 19.5 19.4 L19.5 3.6 C16.4 3.4 13.8 4 12 5.5 Z" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/>' +
    '<path d="M12 5.5 L12 21.3" stroke="#fff" stroke-width="1.7"/>' +
    '</svg>';

  // ------------------------------------------------------------- utilities
  function toFaDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) {
      return '۰۱۲۳۴۵۶۷۸۹'.charAt(Number(d));
    });
  }

  function formatSize(bytes) {
    if (bytes < 1024) return toFaDigits(bytes) + ' بایت';
    if (bytes < 1024 * 1024) return toFaDigits((bytes / 1024).toFixed(1)) + ' کیلوبایت';
    return toFaDigits((bytes / (1024 * 1024)).toFixed(1)) + ' مگابایت';
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  // Tiny FNV-1a hash over the first bytes of a file — part of the book key.
  function hashHead(bytes) {
    var h = 0x811c9dc5;
    var n = Math.min(bytes.length, 8192);
    for (var i = 0; i < n; i++) {
      h ^= bytes[i];
      h = (h * 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function makeBookKey(name, size, bytes) {
    return 'b' + size.toString(36) + '-' + hashHead(bytes) + '-' +
      String(name || 'book').replace(/[^a-zA-Z0-9]+/g, '').slice(0, 12).toLowerCase();
  }

  // ------------------------------------------------------------- storage
  // GM storage is the library's home. All values are stored as strings so
  // every backend behaves identically.
  function detectGm() {
    try {
      if (typeof GM !== 'undefined' && GM &&
          typeof GM.setValue === 'function' && typeof GM.getValue === 'function') {
        return {
          set: function (k, v) { return Promise.resolve(GM.setValue(k, v)); },
          get: function (k, d) { return Promise.resolve(GM.getValue(k, d)); },
          del: function (k) {
            if (typeof GM.deleteValue === 'function') return Promise.resolve(GM.deleteValue(k));
            return Promise.resolve(GM.setValue(k, ''));
          }
        };
      }
    } catch (e) { /* fall through */ }
    try {
      if (typeof GM_setValue === 'function' && typeof GM_getValue === 'function') {
        return {
          set: function (k, v) { GM_setValue(k, v); return Promise.resolve(); },
          get: function (k, d) {
            var v = GM_getValue(k, d);
            return Promise.resolve(v === undefined ? d : v);
          },
          del: function (k) {
            if (typeof GM_deleteValue === 'function') { GM_deleteValue(k); return Promise.resolve(); }
            GM_setValue(k, '');
            return Promise.resolve();
          }
        };
      }
    } catch (e) { /* fall through */ }
    return null;
  }

  var gmApi = detectGm();
  var backend = gmApi ? 'gm' : 'local';
  var LS_PREFIX = 'mbr-ls:';

  function storageGet(key) {
    if (gmApi) {
      return gmApi.get(key, null).then(function (v) {
        return (v === undefined || v === '') ? null : v;
      });
    }
    try {
      var v = window.localStorage.getItem(LS_PREFIX + key);
      return Promise.resolve(v);
    } catch (e) { return Promise.resolve(null); }
  }

  function storageSet(key, value) {
    if (gmApi) return gmApi.set(key, value);
    try { window.localStorage.setItem(LS_PREFIX + key, value); } catch (e) { /* quota */ }
    return Promise.resolve();
  }

  function storageDelete(key) {
    if (gmApi) return gmApi.del(key);
    try { window.localStorage.removeItem(LS_PREFIX + key); } catch (e) { /* ignore */ }
    return Promise.resolve();
  }

  function storageGetJSON(key) {
    return storageGet(key).then(function (raw) {
      if (!raw) return null;
      try { return JSON.parse(raw); } catch (e) { return null; }
    });
  }

  function storageSetJSON(key, obj) {
    return storageSet(key, JSON.stringify(obj));
  }

  // ------------------------------------------------------------- library
  function storedBytesFor(sizeBytes) {
    return Math.ceil(sizeBytes / 3) * 4; // base64 expansion
  }

  // Pure size guard — also exposed for tests via window.__mbrReader.
  function checkLibraryCaps(sizeBytes, index) {
    if (sizeBytes > MAX_BOOK_BYTES) return { ok: false, reason: 'book' };
    var need = storedBytesFor(sizeBytes);
    var used = 0;
    (index || []).forEach(function (e) {
      used += e.storedBytes || storedBytesFor(e.sizeBytes || 0);
    });
    if (used + need > MAX_LIBRARY_BYTES) return { ok: false, reason: 'library' };
    return { ok: true, need: need, used: used };
  }

  function loadIndex() {
    if (backend !== 'gm') return Promise.resolve([]);
    return storageGetJSON(LIB_INDEX_KEY).then(function (idx) {
      return Array.isArray(idx) ? idx : [];
    });
  }

  function saveIndex(idx) {
    return storageSetJSON(LIB_INDEX_KEY, idx);
  }

  function bufToB64(buf) {
    var bytes = new Uint8Array(buf);
    var out = '';
    var STEP = 0x8000;
    for (var i = 0; i < bytes.length; i += STEP) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
    }
    return btoa(out);
  }

  function b64ToBuf(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function deleteChunks(entry) {
    var jobs = [];
    for (var i = 0; i < (entry.chunks || 0); i++) {
      jobs.push(storageDelete(LIB_CHUNK_PREFIX + entry.bookKey + ':' + i));
    }
    return Promise.all(jobs);
  }

  // Store a book's raw bytes. Resolves {ok:true} or {ok:false, reason}.
  function addBookToLibrary(bookKey, meta, buffer) {
    return loadIndex().then(function (index) {
      var existing = null;
      index = index.filter(function (e) {
        if (e.bookKey === bookKey) { existing = e; return false; }
        return true;
      });
      var cap = checkLibraryCaps(buffer.byteLength, index);
      if (!cap.ok) return cap;
      var b64 = bufToB64(buffer);
      var chunks = Math.ceil(b64.length / CHUNK_CHARS) || 1;
      var jobs = [];
      for (var i = 0; i < chunks; i++) {
        jobs.push(storageSet(
          LIB_CHUNK_PREFIX + bookKey + ':' + i,
          b64.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS)
        ));
      }
      return Promise.all(jobs).then(function () {
        var entry = {
          bookKey: bookKey,
          title: meta.title || 'بدون عنوان',
          author: meta.author || '',
          lang: meta.lang || '',
          sizeBytes: buffer.byteLength,
          storedBytes: b64.length,
          chunks: chunks,
          chapterCount: meta.chapterCount || 1,
          addedAt: existing ? existing.addedAt : Date.now(),
          lastReadAt: Date.now()
        };
        index.push(entry);
        return saveIndex(index).then(function () {
          if (existing && existing.chunks > chunks) {
            // stale tail chunks from a previous, larger copy
            var stale = [];
            for (var j = chunks; j < existing.chunks; j++) {
              stale.push(storageDelete(LIB_CHUNK_PREFIX + bookKey + ':' + j));
            }
            return Promise.all(stale).then(function () { return { ok: true, entry: entry }; });
          }
          return { ok: true, entry: entry };
        });
      });
    });
  }

  function readBookFromLibrary(entry) {
    var jobs = [];
    for (var i = 0; i < (entry.chunks || 0); i++) {
      jobs.push(storageGet(LIB_CHUNK_PREFIX + entry.bookKey + ':' + i));
    }
    return Promise.all(jobs).then(function (parts) {
      var b64 = '';
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] === null || parts[i] === undefined) {
          throw new Error('library-missing-chunk');
        }
        b64 += parts[i];
      }
      return b64ToBuf(b64);
    });
  }

  function deleteBookFromLibrary(bookKey) {
    return loadIndex().then(function (index) {
      var entry = null;
      var rest = index.filter(function (e) {
        if (e.bookKey === bookKey) { entry = e; return false; }
        return true;
      });
      var jobs = [saveIndex(rest), storageDelete(POS_PREFIX + bookKey)];
      if (entry) jobs.push(deleteChunks(entry));
      return Promise.all(jobs);
    });
  }

  function touchLastRead(bookKey) {
    if (backend !== 'gm') return Promise.resolve();
    return loadIndex().then(function (index) {
      var changed = false;
      index.forEach(function (e) {
        if (e.bookKey === bookKey) { e.lastReadAt = Date.now(); changed = true; }
      });
      if (changed) return saveIndex(index);
      return null;
    }).catch(function () { /* never block reading */ });
  }

  // ------------------------------------------------------------- ZIP reader
  function ZipReader(buf) {
    this.buf = buf;
    this.dv = new DataView(buf);
    this.entries = {}; // normalized path -> {method, compSize, offset}
    this.cache = {};
  }

  ZipReader.prototype.parse = function () {
    var len = this.dv.byteLength;
    var start = Math.max(0, len - 65558);
    var eocd = -1;
    for (var i = len - 22; i >= start; i--) {
      if (this.dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('bad-zip');
    var count = this.dv.getUint16(eocd + 10, true);
    var off = this.dv.getUint32(eocd + 16, true);
    var decoder = new TextDecoder('utf-8');
    for (var n = 0; n < count; n++) {
      if (off + 46 > len || this.dv.getUint32(off, true) !== 0x02014b50) break;
      var method = this.dv.getUint16(off + 10, true);
      var compSize = this.dv.getUint32(off + 20, true);
      var nameLen = this.dv.getUint16(off + 28, true);
      var extraLen = this.dv.getUint16(off + 30, true);
      var commentLen = this.dv.getUint16(off + 32, true);
      var localOff = this.dv.getUint32(off + 42, true);
      var nameBytes = new Uint8Array(this.buf, off + 46, nameLen);
      var name = normalizePath(decoder.decode(nameBytes));
      this.entries[name] = { method: method, compSize: compSize, offset: localOff };
      off += 46 + nameLen + extraLen + commentLen;
    }
    if (!Object.keys(this.entries).length) throw new Error('bad-zip');
    return this;
  };

  ZipReader.prototype.getBytes = function (name) {
    var self = this;
    var key = normalizePath(name);
    if (this.cache[key]) return Promise.resolve(this.cache[key]);
    var entry = this.entries[key];
    if (!entry) return Promise.reject(new Error('zip-missing'));
    var lo = entry.offset;
    if (this.dv.getUint32(lo, true) !== 0x04034b50) {
      return Promise.reject(new Error('bad-zip'));
    }
    var nameLen = this.dv.getUint16(lo + 26, true);
    var extraLen = this.dv.getUint16(lo + 28, true);
    var dataStart = lo + 30 + nameLen + extraLen;
    var raw = new Uint8Array(this.buf, dataStart, entry.compSize);
    var done = function (bytes) {
      self.cache[key] = bytes;
      return bytes;
    };
    if (entry.method === 0) return Promise.resolve(done(raw.slice()));
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        return Promise.reject(new Error('no-decompression'));
      }
      var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).arrayBuffer().then(function (ab) {
        return done(new Uint8Array(ab));
      });
    }
    return Promise.reject(new Error('zip-method'));
  };

  ZipReader.prototype.getText = function (name) {
    return this.getBytes(name).then(function (bytes) {
      return new TextDecoder('utf-8').decode(bytes);
    });
  };

  function normalizePath(p) {
    var parts = String(p).split('/');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (seg === '' || seg === '.') continue;
      if (seg === '..') { out.pop(); continue; }
      out.push(seg);
    }
    return out.join('/');
  }

  // Resolve href (possibly percent-encoded, possibly with #fragment) taken
  // from the document at basePath, to a normalized zip path.
  function resolvePath(basePath, href) {
    var clean = String(href).split('#')[0];
    var dirParts = String(basePath).split('/');
    dirParts.pop();
    var parts = dirParts.concat(clean.split('/'));
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = safeDecode(parts[i]);
      if (seg === '' || seg === '.') continue;
      if (seg === '..') { out.pop(); continue; }
      out.push(seg);
    }
    return out.join('/');
  }

  // ------------------------------------------------------------- XML helpers
  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, 'text/xml');
    var err = doc.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('bad-xml');
    return doc;
  }

  function elsByLocal(root, localName) {
    var all = root.getElementsByTagName('*');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].localName === localName) out.push(all[i]);
    }
    return out;
  }

  function firstByLocal(root, localName) {
    var els = elsByLocal(root, localName);
    return els.length ? els[0] : null;
  }

  // ------------------------------------------------------------- sanitizer
  var DROP_WITH_CONTENT = {
    SCRIPT: 1, STYLE: 1, IFRAME: 1, FORM: 1, OBJECT: 1, EMBED: 1, LINK: 1,
    META: 1, TITLE: 1, HEAD: 1, NOSCRIPT: 1, INPUT: 1, TEXTAREA: 1,
    SELECT: 1, BUTTON: 1, AUDIO: 1, VIDEO: 1, CANVAS: 1, MAP: 1, AREA: 1,
    BASE: 1, FRAME: 1, FRAMESET: 1, APPLET: 1
  };
  var ALLOWED = {
    P: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, UL: 1,
    OL: 1, LI: 1, EM: 1, I: 1, STRONG: 1, B: 1, A: 1, IMG: 1, BR: 1, HR: 1,
    DIV: 1, SPAN: 1, SECTION: 1, ARTICLE: 1, FIGURE: 1, FIGCAPTION: 1,
    TABLE: 1, THEAD: 1, TBODY: 1, TFOOT: 1, TR: 1, TD: 1, TH: 1, SUP: 1,
    SUB: 1, SMALL: 1, PRE: 1, CODE: 1, DL: 1, DT: 1, DD: 1, Q: 1, CITE: 1,
    ABBR: 1, U: 1, S: 1, MARK: 1, WBR: 1
  };
  var MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp'
  };

  // ctx: { zip, chapterPath, chapterIndexByPath, blobUrls }
  function sanitizeChildren(container, ctx) {
    var nodes = Array.prototype.slice.call(container.childNodes);
    var jobs = nodes.map(function (node) { return sanitizeNode(node, ctx); });
    return Promise.all(jobs);
  }

  function sanitizeNode(node, ctx) {
    if (node.nodeType === 3 || node.nodeType === 8) return Promise.resolve(); // text/comment kept
    if (node.nodeType !== 1) { node.remove(); return Promise.resolve(); }
    var tag = node.tagName.toUpperCase();

    if (tag === 'SVG') return sanitizeSvg(node, ctx);
    if (DROP_WITH_CONTENT[tag]) { node.remove(); return Promise.resolve(); }
    if (!ALLOWED[tag]) {
      // unwrap: sanitize children, then replace the element by its children
      return sanitizeChildren(node, ctx).then(function () {
        var parent = node.parentNode;
        if (!parent) return;
        while (node.firstChild) parent.insertBefore(node.firstChild, node);
        node.remove();
      });
    }

    // strip attributes (keep a tiny whitelist, filled in below)
    var keep = {};
    if (tag === 'A') {
      var href = node.getAttribute('href');
      if (href) keep.href = href;
    }
    if (tag === 'IMG') {
      var src = node.getAttribute('src');
      if (src) keep.src = src;
      var alt = node.getAttribute('alt');
      if (alt) keep.alt = alt;
    }
    if (tag === 'TD' || tag === 'TH') {
      if (node.getAttribute('colspan')) keep.colspan = node.getAttribute('colspan');
      if (node.getAttribute('rowspan')) keep.rowspan = node.getAttribute('rowspan');
    }
    if (node.getAttribute('dir')) keep.dir = node.getAttribute('dir');
    var attrs = Array.prototype.slice.call(node.attributes || []);
    attrs.forEach(function (a) { node.removeAttribute(a.name); });
    Object.keys(keep).forEach(function (k) { node.setAttribute(k, keep[k]); });

    if (tag === 'A') return sanitizeChildren(node, ctx).then(function () { fixLink(node, ctx); });
    if (tag === 'IMG') return fixImage(node, ctx);
    return sanitizeChildren(node, ctx);
  }

  function sanitizeSvg(node, ctx) {
    // Rescue raster images referenced from inline SVG, drop the rest.
    var images = node.getElementsByTagName('image');
    var parent = node.parentNode;
    if (!parent || !images.length) { node.remove(); return Promise.resolve(); }
    var jobs = [];
    var frag = document.createDocumentFragment();
    for (var i = 0; i < images.length; i++) {
      var href = images[i].getAttribute('href') ||
        (images[i].getAttributeNS && images[i].getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
      if (!href) continue;
      var img = document.createElement('img');
      img.setAttribute('src', href);
      frag.appendChild(img);
      jobs.push(fixImage(img, ctx));
    }
    parent.insertBefore(frag, node);
    node.remove();
    return Promise.all(jobs);
  }

  function fixLink(a, ctx) {
    var href = a.getAttribute('href');
    if (!href) { a.removeAttribute('href'); return; }
    if (/^\s*javascript:/i.test(href) || /^\s*data:/i.test(href)) {
      a.removeAttribute('href');
      return;
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      return;
    }
    if (href.charAt(0) === '#') return; // in-page fragment; ids are stripped, harmless
    var target = resolvePath(ctx.chapterPath, href);
    if (ctx.chapterIndexByPath && target in ctx.chapterIndexByPath) {
      a.setAttribute('data-mbr-chapter', String(ctx.chapterIndexByPath[target]));
      a.setAttribute('href', '#');
    } else {
      a.removeAttribute('href');
    }
  }

  function fixImage(img, ctx) {
    var src = img.getAttribute('src');
    if (!src || /^\s*(javascript:|data:)/i.test(src)) {
      // data: URIs embedded by the book itself are self-contained; keep them
      if (src && /^\s*data:image\//i.test(src)) return Promise.resolve();
      img.remove();
      return Promise.resolve();
    }
    var path = resolvePath(ctx.chapterPath, src);
    return ctx.zip.getBytes(path).then(function (bytes) {
      var ext = (path.split('.').pop() || '').toLowerCase();
      var mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      ctx.blobUrls.push(url);
      img.setAttribute('src', url);
    }).catch(function () {
      var alt = img.getAttribute('alt');
      if (alt) {
        var span = document.createElement('span');
        span.textContent = alt;
        if (img.parentNode) img.parentNode.replaceChild(span, img);
      } else {
        img.remove();
      }
    });
  }

  // ------------------------------------------------------------- EPUB engine
  function countScriptChars(text) {
    var arabic = 0, latin = 0;
    var re = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
    var m = text.match(re);
    arabic = m ? m.length : 0;
    m = text.match(/[A-Za-z]/g);
    latin = m ? m.length : 0;
    return { arabic: arabic, latin: latin };
  }

  function parseEpub(buf) {
    var zip = new ZipReader(buf).parse();
    return zip.getText('META-INF/container.xml').then(function (containerText) {
      var cdoc = parseXml(containerText);
      var rootfile = firstByLocal(cdoc, 'rootfile');
      var opfPath = rootfile && rootfile.getAttribute('full-path');
      if (!opfPath) throw new Error('bad-epub');
      opfPath = normalizePath(opfPath);
      return zip.getText(opfPath).then(function (opfText) {
        return buildBookFromOpf(zip, opfPath, parseXml(opfText));
      });
    });
  }

  function buildBookFromOpf(zip, opfPath, opf) {
    var metadata = firstByLocal(opf, 'metadata');
    function metaText(name) {
      if (!metadata) return '';
      var els = elsByLocal(metadata, name);
      return els.length ? (els[0].textContent || '').trim() : '';
    }
    var title = metaText('title');
    var author = metaText('creator');
    var lang = metaText('language');

    var manifest = {};
    elsByLocal(opf, 'item').forEach(function (item) {
      var id = item.getAttribute('id');
      var href = item.getAttribute('href');
      if (!id || !href) return;
      manifest[id] = {
        path: resolvePath(opfPath, href),
        type: item.getAttribute('media-type') || '',
        props: item.getAttribute('properties') || ''
      };
    });

    var spineEl = firstByLocal(opf, 'spine');
    var ppd = spineEl ? spineEl.getAttribute('page-progression-direction') : null;
    var spineIds = [];
    elsByLocal(opf, 'itemref').forEach(function (ref) {
      if (ref.getAttribute('linear') === 'no') return;
      var idref = ref.getAttribute('idref');
      if (idref && manifest[idref]) spineIds.push(idref);
    });
    if (!spineIds.length) throw new Error('bad-epub');

    var chapterIndexByPath = {};
    spineIds.forEach(function (id, i) { chapterIndexByPath[manifest[id].path] = i; });

    return loadTocLabels(zip, opf, manifest, spineEl).then(function (labels) {
      var blobUrls = [];
      var chapters = [];
      var chain = Promise.resolve();
      spineIds.forEach(function (id, idx) {
        chain = chain.then(function () {
          var item = manifest[id];
          return zip.getText(item.path).then(function (html) {
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var body = doc.body;
            if (!body) throw new Error('bad-epub');
            var bodyDir = body.getAttribute('dir') ||
              (doc.documentElement && doc.documentElement.getAttribute('dir'));
            var holder = document.createElement('div');
            holder.innerHTML = body.innerHTML;
            var ctx = {
              zip: zip, chapterPath: item.path,
              chapterIndexByPath: chapterIndexByPath, blobUrls: blobUrls
            };
            return sanitizeChildren(holder, ctx).then(function () {
              chapters.push({
                title: labels[item.path] || ('فصل ' + toFaDigits(idx + 1)),
                html: holder.innerHTML,
                text: holder.textContent || '',
                bodyDir: bodyDir
              });
            });
          });
        });
      });
      return chain.then(function () {
        var rtl = false;
        if (ppd === 'rtl') rtl = true;
        else if (ppd === 'ltr') rtl = false;
        else if (chapters.length && chapters[0].bodyDir === 'rtl') rtl = true;
        else if (/^(fa|ar|ur|he|ps|sd)\b/i.test(lang)) rtl = true;
        else if (chapters.length) {
          var c = countScriptChars(chapters[0].text);
          rtl = c.arabic >= 20 && c.arabic > c.latin;
        }
        return {
          title: title, author: author, lang: lang, rtl: rtl,
          chapters: chapters, blobUrls: blobUrls
        };
      });
    });
  }

  function loadTocLabels(zip, opf, manifest, spineEl) {
    var labels = {};
    var ncxId = spineEl && spineEl.getAttribute('toc');
    var ncxItem = ncxId && manifest[ncxId];
    if (!ncxItem) {
      Object.keys(manifest).forEach(function (id) {
        if (/dtbncx/.test(manifest[id].type)) ncxItem = manifest[id];
      });
    }
    if (ncxItem) {
      return zip.getText(ncxItem.path).then(function (text) {
        var doc = parseXml(text);
        elsByLocal(doc, 'navPoint').forEach(function (np) {
          var labelEl = firstByLocal(np, 'text');
          var contentEl = firstByLocal(np, 'content');
          if (labelEl && contentEl && contentEl.getAttribute('src')) {
            labels[resolvePath(ncxItem.path, contentEl.getAttribute('src'))] =
              (labelEl.textContent || '').trim();
          }
        });
        return labels;
      }).catch(function () { return labels; });
    }
    var navItem = null;
    Object.keys(manifest).forEach(function (id) {
      if (/\bnav\b/.test(manifest[id].props)) navItem = manifest[id];
    });
    if (navItem) {
      return zip.getText(navItem.path).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var links = doc.querySelectorAll('nav a[href], a[href]');
        for (var i = 0; i < links.length; i++) {
          var p = resolvePath(navItem.path, links[i].getAttribute('href'));
          if (!labels[p]) labels[p] = (links[i].textContent || '').trim();
        }
        return labels;
      }).catch(function () { return labels; });
    }
    return Promise.resolve(labels);
  }

  // ------------------------------------------------------------- TXT engine
  function parseTxt(buf, fileName) {
    var text = new TextDecoder('utf-8').decode(buf);
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var paras = text.split(/\n\s*\n/).map(function (p) { return p.trim(); })
      .filter(function (p) { return p.length; });
    if (!paras.length && text.trim()) paras = [text.trim()];
    var html = paras.map(function (p) {
      return '<p>' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
    var c = countScriptChars(text);
    var rtl = c.arabic >= 20 && c.arabic > c.latin;
    var title = String(fileName || 'کتاب').replace(/\.[^.]+$/, '');
    return {
      title: title, author: '', lang: rtl ? 'fa' : '',
      rtl: rtl,
      chapters: [{ title: 'متن کامل', html: html, text: text, bodyDir: null }],
      blobUrls: []
    };
  }

  // ------------------------------------------------------------- UI state
  var state = {
    settings: { theme: 'paper', fontSize: 19 },
    book: null, // parsed book + { key, rawName, rawBuffer, inLibrary }
    chapterIndex: 0,
    hasRendered: false,
    saveTimer: null,
    lastScrollTop: 0,
    barHidden: false,
    restoring: false,
    deleteArmKey: null,
    deleteArmTimer: null
  };

  var els = {}; // filled by buildUi

  function setImportant(elm, prop, value) {
    try { elm.style.setProperty(prop, value, 'important'); } catch (e) { /* ignore */ }
  }

  function makeEl(tag, cssText, text) {
    var e = document.createElement(tag);
    if (cssText) e.style.cssText = cssText;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  var STYLE_TEXT = [
    '#minimal-book-reader-overlay{--mbr-bg:#f6efe0;--mbr-ink:#3a3226;--mbr-bar:#efe5cd;--mbr-line:#ddd0ae;--mbr-accent:#8a6d3b;--mbr-soft:#e7dcc0}',
    '#minimal-book-reader-overlay[data-theme="light"]{--mbr-bg:#ffffff;--mbr-ink:#1d1d1f;--mbr-bar:#f5f5f7;--mbr-line:#e2e2e6;--mbr-accent:#1f4e5f;--mbr-soft:#e8edef}',
    '#minimal-book-reader-overlay[data-theme="dark"]{--mbr-bg:#17181c;--mbr-ink:#e9e6df;--mbr-bar:#1f2026;--mbr-line:#33343c;--mbr-accent:#7fb3c8;--mbr-soft:#26272e}',
    '#minimal-book-reader-overlay{background:var(--mbr-bg)!important;color:var(--mbr-ink)!important;font-family:' + FONT_FA + '!important}',
    '.mbr-content p{margin:0 0 1em!important}',
    '.mbr-content h1,.mbr-content h2,.mbr-content h3{line-height:1.5!important;margin:1.2em 0 .6em!important;font-weight:700!important}',
    '.mbr-content h1{font-size:1.5em!important}.mbr-content h2{font-size:1.28em!important}.mbr-content h3{font-size:1.12em!important}',
    '.mbr-content blockquote{margin:1em 0!important;padding:.4em 1em!important;border-inline-start:3px solid var(--mbr-accent)!important;background:var(--mbr-soft)!important}',
    '.mbr-content img{max-width:100%!important;height:auto!important;display:block!important;margin:1em auto!important}',
    '.mbr-content a{color:var(--mbr-accent)!important}',
    '.mbr-content ul,.mbr-content ol{margin:0 0 1em!important;padding-inline-start:1.4em!important}',
    '.mbr-content pre{white-space:pre-wrap!important;direction:ltr!important;text-align:left!important}',
    '.mbr-content table{border-collapse:collapse!important;margin:1em 0!important}',
    '.mbr-content td,.mbr-content th{border:1px solid var(--mbr-line)!important;padding:.3em .6em!important}',
    '.mbr-topbar{transition:transform .25s ease,opacity .25s ease!important}',
    '.mbr-topbar.mbr-hidden{transform:translateY(-110%)!important;opacity:0!important;pointer-events:none!important}'
  ].join('\n');

  function barBtn(text, title) {
    var b = makeEl('button',
      'flex:none;background:transparent;border:1px solid var(--mbr-line);color:var(--mbr-ink);' +
      'border-radius:9px;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer;line-height:1.4', text);
    b.type = 'button';
    if (title) b.title = title;
    return b;
  }

  function buildUi() {
    var style = document.createElement('style');
    style.id = 'minimal-book-reader-style';
    style.textContent = STYLE_TEXT;
    document.head.appendChild(style);

    // floating button (bottom-right; converter is bottom-left)
    var fab = makeEl('button',
      'position:fixed;right:14px;bottom:14px;width:48px;height:48px;display:flex;' +
      'align-items:center;justify-content:center;background:rgba(0,0,0,0.55);border:none;' +
      'border-radius:50%;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;' +
      'box-shadow:0 2px 10px rgba(0,0,0,0.35);');
    fab.id = 'minimal-book-reader-button';
    fab.type = 'button';
    setImportant(fab, 'z-index', String(Z_BUTTON));
    fab.setAttribute('aria-label', 'کتابخوان مینیمال');
    fab.title = 'کتابخوان مینیمال';
    fab.innerHTML = BOOK_ICON;
    fab.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      openOverlay();
    });
    (document.body || document.documentElement).appendChild(fab);
    els.fab = fab;

    // hidden file input
    var input = document.createElement('input');
    input.type = 'file';
    input.id = 'minimal-book-reader-file';
    input.accept = '.epub,.txt,application/epub+zip,text/plain';
    input.style.display = 'none';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      if (file) openFileFromPicker(file);
    });
    (document.body || document.documentElement).appendChild(input);
    els.fileInput = input;

    // overlay
    var ov = makeEl('div',
      'position:fixed;inset:0;display:none;flex-direction:column;direction:rtl;' +
      'overscroll-behavior:contain;');
    ov.id = 'minimal-book-reader-overlay';
    ov.setAttribute('dir', 'rtl');
    ov.setAttribute('data-theme', state.settings.theme);
    setImportant(ov, 'z-index', String(Z_OVERLAY));
    els.overlay = ov;

    // progress hairline
    var progWrap = makeEl('div', 'flex:none;height:3px;background:var(--mbr-soft);direction:ltr');
    var progFill = makeEl('div', 'height:100%;width:0%;background:var(--mbr-accent);transition:width .15s ease');
    progWrap.appendChild(progFill);
    ov.appendChild(progWrap);
    els.progressFill = progFill;

    // ---- reader top bar
    var bar = makeEl('div',
      'flex:none;background:var(--mbr-bar);border-bottom:1px solid var(--mbr-line);' +
      'padding:8px 10px;display:none;flex-direction:column;gap:7px');
    bar.className = 'mbr-topbar';
    els.topbar = bar;

    var row1 = makeEl('div', 'display:flex;align-items:center;gap:8px');
    var shelfBtn = barBtn('کتابخانه', 'بازگشت به کتابخانه');
    shelfBtn.id = 'mbr-open-shelf';
    shelfBtn.addEventListener('click', function () { showShelf(); });
    var titleEl = makeEl('div',
      'flex:1;min-width:0;font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    titleEl.id = 'mbr-book-title';
    var closeBtn = barBtn('✕', 'بستن');
    closeBtn.id = 'mbr-close';
    closeBtn.addEventListener('click', function () { closeOverlay(); });
    row1.appendChild(shelfBtn);
    row1.appendChild(titleEl);
    row1.appendChild(closeBtn);
    bar.appendChild(row1);

    var row2 = makeEl('div', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap');
    var select = document.createElement('select');
    select.id = 'mbr-chapter-select';
    select.style.cssText =
      'flex:1;min-width:110px;background:var(--mbr-bg);color:var(--mbr-ink);' +
      'border:1px solid var(--mbr-line);border-radius:9px;padding:6px 8px;font:inherit;font-size:13px';
    select.addEventListener('change', function () {
      goChapter(Number(select.value), null);
    });
    row2.appendChild(select);
    els.chapterSelect = select;

    [['paper', 'کاغذی'], ['light', 'روشن'], ['dark', 'تیره']].forEach(function (pair) {
      var b = barBtn(pair[1], 'پوسته');
      b.setAttribute('data-mbr-theme', pair[0]);
      b.addEventListener('click', function () { setTheme(pair[0]); });
      row2.appendChild(b);
    });
    var fontMinus = barBtn('آ−', 'کوچک‌تر');
    fontMinus.id = 'mbr-font-minus';
    fontMinus.addEventListener('click', function () { setFontSize(state.settings.fontSize - 1); });
    var fontPlus = barBtn('آ+', 'بزرگ‌تر');
    fontPlus.id = 'mbr-font-plus';
    fontPlus.addEventListener('click', function () { setFontSize(state.settings.fontSize + 1); });
    row2.appendChild(fontMinus);
    row2.appendChild(fontPlus);

    var addBtn = barBtn('افزودن به کتابخانه', 'ذخیره در کتابخانهٔ این دستگاه');
    addBtn.id = 'mbr-add-library';
    addBtn.style.display = 'none';
    addBtn.addEventListener('click', onAddToLibrary);
    row2.appendChild(addBtn);
    els.addLibraryBtn = addBtn;

    var progLabel = makeEl('span', 'flex:none;font-size:12.5px;color:var(--mbr-accent);min-width:38px;text-align:center', '۰٪');
    progLabel.id = 'mbr-progress-label';
    row2.appendChild(progLabel);
    els.progressLabel = progLabel;
    bar.appendChild(row2);
    ov.appendChild(bar);

    // ---- shelf view
    var shelf = makeEl('div', 'flex:1;overflow-y:auto;display:none;flex-direction:column;padding:14px;gap:10px');
    shelf.id = 'mbr-shelf';
    var shelfHead = makeEl('div', 'display:flex;align-items:center;gap:8px');
    var shelfTitle = makeEl('div', 'flex:1;font-size:19px;font-weight:700', 'کتابخانهٔ من');
    var shelfClose = barBtn('✕', 'بستن');
    shelfClose.id = 'mbr-shelf-close';
    shelfClose.addEventListener('click', function () { closeOverlay(); });
    shelfHead.appendChild(shelfTitle);
    shelfHead.appendChild(shelfClose);
    shelf.appendChild(shelfHead);
    var shelfNote = makeEl('div', 'display:none;font-size:13px;line-height:1.9;opacity:.85');
    shelfNote.id = 'mbr-shelf-note';
    shelf.appendChild(shelfNote);
    els.shelfNote = shelfNote;
    var shelfAdd = makeEl('button',
      'flex:none;background:var(--mbr-accent);color:#fff;border:none;border-radius:11px;' +
      'padding:12px;font:inherit;font-size:15px;font-weight:700;cursor:pointer',
      'افزودن کتاب');
    shelfAdd.type = 'button';
    shelfAdd.id = 'mbr-shelf-add';
    shelfAdd.addEventListener('click', function () { els.fileInput.click(); });
    shelf.appendChild(shelfAdd);
    var shelfList = makeEl('div', 'display:flex;flex-direction:column;gap:9px');
    shelfList.id = 'mbr-shelf-list';
    shelfList.addEventListener('click', onShelfClick);
    shelf.appendChild(shelfList);
    els.shelfList = shelfList;
    ov.appendChild(shelf);
    els.shelf = shelf;

    // ---- reader view
    var reader = makeEl('div', 'flex:1;display:none;flex-direction:column;min-height:0');
    reader.id = 'mbr-reader';
    var scroller = makeEl('div',
      'flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain');
    scroller.id = 'mbr-scroll';
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('click', onContentClick);
    var content = makeEl('div',
      'max-width:680px;margin:0 auto;padding:26px 22px 60px;line-height:1.9;word-wrap:break-word');
    content.id = 'mbr-content';
    content.className = 'mbr-content';
    scroller.appendChild(content);
    reader.appendChild(scroller);
    ov.appendChild(reader);
    els.readerView = reader;
    els.scroller = scroller;
    els.content = content;

    // ---- message view (loading / error)
    var msg = makeEl('div',
      'flex:1;display:none;flex-direction:column;align-items:center;justify-content:center;' +
      'gap:14px;padding:24px;text-align:center');
    msg.id = 'mbr-message';
    var msgText = makeEl('div', 'font-size:15.5px;line-height:2;max-width:420px');
    msgText.id = 'mbr-message-text';
    var msgClose = barBtn('بستن', 'بستن');
    msgClose.id = 'mbr-message-close';
    msgClose.addEventListener('click', function () { showShelf(); });
    msg.appendChild(msgText);
    msg.appendChild(msgClose);
    ov.appendChild(msg);
    els.message = msg;
    els.messageText = msgText;

    // ---- toast
    var toast = makeEl('div',
      'position:absolute;left:50%;bottom:26px;transform:translateX(-50%);background:#22252b;' +
      'color:#fff;padding:9px 16px;border-radius:999px;font-size:13.5px;display:none;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.3);white-space:nowrap');
    toast.id = 'mbr-toast';
    setImportant(toast, 'z-index', String(Z_OVERLAY));
    ov.appendChild(toast);
    els.toast = toast;

    (document.body || document.documentElement).appendChild(ov);
  }

  var toastTimer = null;
  function showToast(text) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.style.display = 'block';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.style.display = 'none'; }, 2600);
  }

  // ------------------------------------------------------------- view control
  function showView(name) {
    els.shelf.style.display = name === 'shelf' ? 'flex' : 'none';
    els.readerView.style.display = name === 'reader' ? 'flex' : 'none';
    els.message.style.display = name === 'message' ? 'flex' : 'none';
    els.topbar.style.display = name === 'reader' ? 'flex' : 'none';
  }

  function openOverlay() {
    els.overlay.style.display = 'flex';
    document.documentElement.style.overflow = 'hidden';
    if (document.body) document.body.style.overflow = 'hidden';
    showShelf();
  }

  function closeOverlay() {
    savePosition();
    els.overlay.style.display = 'none';
    document.documentElement.style.overflow = '';
    if (document.body) document.body.style.overflow = '';
  }

  function showMessage(text, withClose) {
    showView('message');
    els.messageText.textContent = text;
    els.message.querySelector('#mbr-message-close').style.display = withClose ? '' : 'none';
  }

  function errorText(err) {
    var msg = err && err.message ? err.message : '';
    if (msg === 'bad-zip' || msg === 'bad-epub' || msg === 'bad-xml') {
      return 'این فایل کتاب EPUB سالم نیست یا ساختارش خوانا نیست.';
    }
    if (msg === 'no-decompression') {
      return 'این کتاب فشرده است و مرورگر شما ابزار باز کردن فشرده‌سازی را ندارد. در سافاریِ تازه‌تر دوباره تلاش کنید.';
    }
    if (msg === 'library-missing-chunk') {
      return 'بخشی از دادهٔ این کتاب در کتابخانه پیدا نشد.';
    }
    return 'باز کردن این فایل ممکن نشد.';
  }

  // ------------------------------------------------------------- shelf
  function showShelf() {
    showView('shelf');
    renderShelf();
  }

  function renderShelf() {
    var list = els.shelfList;
    list.innerHTML = '';
    if (backend !== 'gm') {
      els.shelfNote.style.display = 'block';
      els.shelfNote.textContent =
        'در این محیط، کتابخانه در دسترس نیست — کتاب‌ها فقط در همین نشست خوانده می‌شوند.';
      var hint = makeEl('div', 'font-size:13.5px;opacity:.75;line-height:1.9;padding:6px 2px',
        'با دکمهٔ «افزودن کتاب» یک فایل EPUB یا TXT انتخاب کنید تا همین‌جا خوانده شود.');
      list.appendChild(hint);
      return;
    }
    els.shelfNote.style.display = 'none';
    loadIndex().then(function (index) {
      index.sort(function (a, b) { return (b.lastReadAt || 0) - (a.lastReadAt || 0); });
      if (!index.length) {
        list.appendChild(makeEl('div', 'font-size:14px;opacity:.75;line-height:2;padding:8px 2px',
          'هنوز کتابی در کتابخانه ندارید. با دکمهٔ «افزودن کتاب» اولین کتابتان را انتخاب کنید؛ اگر بخواهید، روی همین دستگاه ذخیره می‌شود.'));
        return;
      }
      var posJobs = index.map(function (e) { return storageGetJSON(POS_PREFIX + e.bookKey); });
      Promise.all(posJobs).then(function (positions) {
        list.innerHTML = '';
        index.forEach(function (entry, i) {
          list.appendChild(shelfRow(entry, positions[i]));
        });
      });
    });
  }

  function shelfRow(entry, pos) {
    var row = makeEl('div',
      'display:flex;gap:10px;align-items:center;background:var(--mbr-bar);' +
      'border:1px solid var(--mbr-line);border-radius:12px;padding:11px 12px');
    var info = makeEl('div', 'flex:1;min-width:0');
    var title = makeEl('div',
      'font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
      entry.title || 'بدون عنوان');
    info.appendChild(title);
    var metaBits = [];
    if (entry.author) metaBits.push(entry.author);
    metaBits.push(formatSize(entry.sizeBytes || 0));
    if (pos && typeof pos.progress === 'number' && pos.progress > 0.005) {
      metaBits.push(toFaDigits(Math.round(pos.progress * 100)) + '٪ خوانده شده');
    }
    info.appendChild(makeEl('div', 'font-size:12.5px;opacity:.75;margin-top:2px', metaBits.join(' · ')));
    row.appendChild(info);
    var readBtn = barBtn('خواندن', 'خواندن کتاب');
    readBtn.setAttribute('data-mbr-action', 'read');
    readBtn.setAttribute('data-mbr-key', entry.bookKey);
    row.appendChild(readBtn);
    var delBtn = barBtn(
      state.deleteArmKey === entry.bookKey ? 'حذف شود؟' : 'حذف', 'حذف از کتابخانه');
    delBtn.setAttribute('data-mbr-action', 'delete');
    delBtn.setAttribute('data-mbr-key', entry.bookKey);
    if (state.deleteArmKey === entry.bookKey) delBtn.style.color = '#c0392b';
    row.appendChild(delBtn);
    return row;
  }

  function onShelfClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-mbr-action]') : null;
    if (!btn) return;
    var key = btn.getAttribute('data-mbr-key');
    var action = btn.getAttribute('data-mbr-action');
    if (action === 'read') openLibraryBook(key);
    else if (action === 'delete') onDeleteBook(btn, key);
  }

  function onDeleteBook(btn, key) {
    if (state.deleteArmKey !== key) {
      state.deleteArmKey = key;
      btn.textContent = 'حذف شود؟';
      btn.style.color = '#c0392b';
      if (state.deleteArmTimer) clearTimeout(state.deleteArmTimer);
      state.deleteArmTimer = setTimeout(function () {
        state.deleteArmKey = null;
        renderShelf();
      }, 2600);
      return;
    }
    state.deleteArmKey = null;
    deleteBookFromLibrary(key).then(function () {
      if (state.book && state.book.key === key) state.book = null;
      showToast('از کتابخانه حذف شد.');
      renderShelf();
    });
  }

  function openLibraryBook(bookKey) {
    showMessage('در حال باز کردن…', false);
    loadIndex().then(function (index) {
      var entry = null;
      index.forEach(function (e) { if (e.bookKey === bookKey) entry = e; });
      if (!entry) throw new Error('library-missing-chunk');
      return readBookFromLibrary(entry).then(function (buf) {
        return openParsedBook(buf, entry.title, bookKey, true);
      });
    }).catch(function (err) {
      showMessage(errorText(err), true);
    });
  }

  // ------------------------------------------------------------- opening books
  function openFileFromPicker(file) {
    showMessage('در حال باز کردن…', false);
    var name = file.name || 'book';
    file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var key = makeBookKey(name, file.size, bytes);
      return openParsedBook(buf, name, key, false);
    }).catch(function (err) {
      showMessage(errorText(err), true);
    });
  }

  function openParsedBook(buf, name, bookKey, fromLibrary) {
    var isEpub = /\.epub$/i.test(name || '') ||
      (buf.byteLength > 1 && new Uint8Array(buf)[0] === 0x50 && new Uint8Array(buf)[1] === 0x4B);
    var parsePromise = isEpub ? parseEpub(buf) : Promise.resolve(parseTxt(buf, name));
    return parsePromise.then(function (parsed) {
      // free previous book's image URLs
      if (state.book && state.book.blobUrls) {
        state.book.blobUrls.forEach(function (u) { URL.revokeObjectURL(u); });
      }
      parsed.key = bookKey;
      parsed.rawBuffer = buf;
      parsed.rawName = name;
      parsed.inLibrary = !!fromLibrary;
      state.book = parsed;
      state.chapterIndex = 0;
      state.hasRendered = false;
      applyBookChrome();
      return storageGetJSON(POS_PREFIX + bookKey).then(function (pos) {
        var resume = pos && (pos.chapterIndex > 0 || (pos.scrollRatio || 0) > 0.02) &&
          pos.chapterIndex < parsed.chapters.length;
        if (fromLibrary || parsed.inLibrary) touchLastRead(bookKey);
        if (!fromLibrary) {
          // a picker-opened book that is already stored counts as read now
          loadIndex().then(function (index) {
            var found = index.some(function (e) { return e.bookKey === bookKey; });
            if (found) {
              parsed.inLibrary = true;
              updateAddButton();
              touchLastRead(bookKey);
            }
          });
        }
        if (resume) {
          goChapter(pos.chapterIndex, pos.scrollRatio || 0);
          showToast('ادامه از جای قبلی');
        } else {
          goChapter(0, 0);
        }
        updateAddButton();
      });
    }).catch(function (err) {
      showMessage(errorText(err), true);
    });
  }

  function applyBookChrome() {
    var book = state.book;
    els.overlay.setAttribute('data-theme', state.settings.theme);
    var titleText = book.title || book.rawName || 'کتاب';
    els.topbar.querySelector('#mbr-book-title').textContent = titleText;
    var sel = els.chapterSelect;
    sel.innerHTML = '';
    book.chapters.forEach(function (ch, i) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = ch.title;
      sel.appendChild(opt);
    });
    els.content.setAttribute('dir', book.rtl ? 'rtl' : 'ltr');
    els.content.style.fontFamily = book.rtl ? FONT_BOOK_RTL : FONT_BOOK_LTR;
    els.content.style.fontSize = state.settings.fontSize + 'px';
    els.content.style.textAlign = book.rtl ? 'right' : 'left';
    showView('reader');
    setBarHidden(false);
  }

  function updateAddButton() {
    var btn = els.addLibraryBtn;
    if (!state.book || backend !== 'gm') { btn.style.display = 'none'; return; }
    if (state.book.inLibrary) {
      btn.style.display = '';
      btn.textContent = 'در کتابخانه است ✓';
      btn.disabled = true;
      btn.style.opacity = '.65';
    } else {
      btn.style.display = '';
      btn.textContent = 'افزودن به کتابخانه';
      btn.disabled = false;
      btn.style.opacity = '';
    }
  }

  function onAddToLibrary() {
    var book = state.book;
    if (!book || !book.rawBuffer || backend !== 'gm') return;
    var btn = els.addLibraryBtn;
    btn.disabled = true;
    btn.textContent = 'در حال ذخیره…';
    addBookToLibrary(book.key, {
      title: book.title || book.rawName,
      author: book.author || '',
      lang: book.lang || '',
      chapterCount: book.chapters.length
    }, book.rawBuffer).then(function (res) {
      if (res.ok) {
        book.inLibrary = true;
        showToast('به کتابخانه افزوده شد.');
      } else if (res.reason === 'book') {
        showToast('این کتاب بزرگ‌تر از سقف ۱۰ مگابایت است و ذخیره نشد.');
      } else {
        showToast('فضای کتابخانه (حدود ۴۰ مگابایت) پر است و این کتاب ذخیره نشد.');
      }
      updateAddButton();
    }).catch(function () {
      showToast('ذخیره در کتابخانه ممکن نشد.');
      updateAddButton();
    });
  }

  // ------------------------------------------------------------- reading
  function goChapter(index, restoreRatio) {
    var book = state.book;
    if (!book) return;
    index = Math.max(0, Math.min(index, book.chapters.length - 1));
    // Persist the position of the chapter we are leaving (the scroller
    // still shows it). Skipped for the very first render of a fresh book,
    // so a stored resume point is never clobbered before it is applied.
    if (state.hasRendered) savePosition();
    state.chapterIndex = index;
    var parts = [];
    if (index > 0) {
      parts.push('<div style="text-align:center;margin:0 0 18px"><button type="button" data-mbr-nav="prev" ' +
        'style="background:transparent;border:1px solid var(--mbr-line);color:var(--mbr-accent);border-radius:9px;' +
        'padding:8px 14px;font:inherit;font-size:13.5px;cursor:pointer">فصل قبل</button></div>');
    }
    parts.push(book.chapters[index].html);
    var navBottom = '<div style="display:flex;justify-content:space-between;gap:8px;margin-top:26px">';
    navBottom += index > 0
      ? '<button type="button" data-mbr-nav="prev" style="background:transparent;border:1px solid var(--mbr-line);color:var(--mbr-accent);border-radius:9px;padding:9px 14px;font:inherit;font-size:13.5px;cursor:pointer">فصل قبل</button>'
      : '<span></span>';
    navBottom += index < book.chapters.length - 1
      ? '<button type="button" data-mbr-nav="next" style="background:transparent;border:1px solid var(--mbr-line);color:var(--mbr-accent);border-radius:9px;padding:9px 14px;font:inherit;font-size:13.5px;cursor:pointer">فصل بعد</button>'
      : '<span></span>';
    navBottom += '</div>';
    parts.push(navBottom);
    els.content.innerHTML = parts.join('');
    els.chapterSelect.value = String(index);
    state.restoring = true;
    var applyScroll = function () {
      var max = Math.max(0, els.scroller.scrollHeight - els.scroller.clientHeight);
      els.scroller.scrollTop = (restoreRatio || 0) * max;
    };
    applyScroll();
    requestAnimationFrame(function () {
      applyScroll();
      setTimeout(function () { applyScroll(); state.restoring = false; }, 160);
    });
    state.hasRendered = true;
    updateProgress();
  }

  function currentScrollRatio() {
    var max = Math.max(1, els.scroller.scrollHeight - els.scroller.clientHeight);
    return Math.min(1, Math.max(0, els.scroller.scrollTop / max));
  }

  function overallProgress() {
    if (!state.book) return 0;
    var n = state.book.chapters.length;
    return Math.min(1, (state.chapterIndex + currentScrollRatio()) / n);
  }

  function updateProgress() {
    var p = overallProgress();
    els.progressFill.style.width = (p * 100).toFixed(1) + '%';
    els.progressLabel.textContent = toFaDigits(Math.round(p * 100)) + '٪';
  }

  function savePosition() {
    if (!state.book || state.restoring) return;
    var pos = {
      chapterIndex: state.chapterIndex,
      scrollRatio: currentScrollRatio(),
      progress: overallProgress(),
      updatedAt: Date.now()
    };
    storageSetJSON(POS_PREFIX + state.book.key, pos).catch(function () {});
  }

  function onScroll() {
    var st = els.scroller.scrollTop;
    if (!state.restoring) {
      if (st > state.lastScrollTop + 4 && st > 90) setBarHidden(true);
      else if (st < state.lastScrollTop - 4) setBarHidden(false);
    }
    state.lastScrollTop = st;
    updateProgress();
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(savePosition, 400);
  }

  function setBarHidden(hidden) {
    state.barHidden = hidden;
    if (hidden) els.topbar.classList.add('mbr-hidden');
    else els.topbar.classList.remove('mbr-hidden');
  }

  function onContentClick(ev) {
    var nav = ev.target && ev.target.closest ? ev.target.closest('[data-mbr-nav]') : null;
    if (nav) {
      ev.preventDefault();
      goChapter(state.chapterIndex + (nav.getAttribute('data-mbr-nav') === 'next' ? 1 : -1), 0);
      return;
    }
    var chapterLink = ev.target && ev.target.closest ? ev.target.closest('[data-mbr-chapter]') : null;
    if (chapterLink) {
      ev.preventDefault();
      goChapter(Number(chapterLink.getAttribute('data-mbr-chapter')), 0);
      return;
    }
    if (ev.target && ev.target.closest && ev.target.closest('a, button, select, img')) return;
    setBarHidden(!state.barHidden);
  }

  // ------------------------------------------------------------- settings
  function setTheme(theme) {
    state.settings.theme = theme;
    els.overlay.setAttribute('data-theme', theme);
    storageSetJSON(SETTINGS_KEY, state.settings).catch(function () {});
  }

  function setFontSize(px) {
    px = Math.max(16, Math.min(24, px));
    state.settings.fontSize = px;
    els.content.style.fontSize = px + 'px';
    storageSetJSON(SETTINGS_KEY, state.settings).catch(function () {});
  }

  function loadSettings() {
    return storageGetJSON(SETTINGS_KEY).then(function (s) {
      if (s && typeof s === 'object') {
        if (s.theme === 'paper' || s.theme === 'light' || s.theme === 'dark') {
          state.settings.theme = s.theme;
        }
        if (typeof s.fontSize === 'number') {
          state.settings.fontSize = Math.max(16, Math.min(24, s.fontSize));
        }
      }
      if (els.overlay) els.overlay.setAttribute('data-theme', state.settings.theme);
    }).catch(function () {});
  }

  // ------------------------------------------------------------- boot
  function init() {
    buildUi();
    loadSettings();
    window.addEventListener('pagehide', function () { savePosition(); });
  }

  // Small handle for tests and debugging.
  window.__mbrReader = {
    version: '1.0.0',
    backend: backend,
    checkLibraryCaps: checkLibraryCaps,
    caps: {
      maxBookBytes: MAX_BOOK_BYTES,
      maxLibraryBytes: MAX_LIBRARY_BYTES,
      chunkChars: CHUNK_CHARS
    }
  };

  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init);
})();
