// ==UserScript==
// @name         تبدیل عکس (HEIC به JPEG و PNG و WebP)
// @name:en      Image Converter (HEIC to JPEG/PNG/WebP)
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  عکس‌های HEIC و بقیهٔ قالب‌ها را به JPEG و PNG و WebP تبدیل و فشرده می‌کند — کاملاً روی خود دستگاه، بدون هیچ آپلودی.
// @description:en Converts HEIC/HEIF photos and other images to JPEG, PNG or WebP and compresses/resizes them — 100% on-device, nothing is uploaded.
// @author       kalameh
// @match        *://*/*
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/image-converter.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/image-converter.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Image Converter
  //
  // iPhones shoot HEIC, which many sites and apps refuse. Safari itself can
  // decode HEIC natively (the OS does it), so an <img> can render a HEIC file
  // and a <canvas> can re-encode it as JPEG/PNG/WebP. This script builds a
  // small converter panel on top of that: pick photos, choose format /
  // quality / max size, convert, download. Everything happens on the device;
  // no image ever leaves the page.
  //
  // Honest limits:
  //  - HEIC decoding works because Safari/iOS supports it natively. The same
  //    script in a browser without HEIC support (e.g. desktop Chrome) cannot
  //    decode HEIC files — those files get a clear per-file error instead.
  //  - iOS canvas limits are real: output is clamped to 4096 px per side and
  //    ~16 MP total, even if you picked "Original".
  //  - Canvas re-encoding strips EXIF/metadata (a privacy plus) and Live
  //    Photos are converted as still images only.
  // ---------------------------------------------------------------------------

  var Z_BUTTON = 2147483645;
  var Z_PANEL = 2147483647;
  var FONT_STACK = "Vazirmatn, Tahoma, 'Segoe UI', Arial, sans-serif";

  var MAX_SIDE = 4096;          // iOS canvas ceiling, per side
  var MAX_AREA = 16777216;      // ~16 MP iOS canvas ceiling, total pixels

  var IMAGE_ICON =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<rect x="3" y="4.5" width="18" height="15" rx="2.5" stroke="#fff" stroke-width="1.8"/>' +
    '<circle cx="9" cy="10" r="1.6" fill="#fff"/>' +
    '<path d="M4 18.5 L10 12.5 L13.5 16 L16.5 13.2 L20 16.8" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var entries = [];   // { id, file, name, size, width, height, error, resultUrl }
  var nextId = 1;
  var webpSupported = null; // decided by a real test encode, once

  function setImportant(el, prop, value) {
    try { el.style.setProperty(prop, value, 'important'); } catch (e) { /* ignore */ }
  }

  function el(tag, cssText, text) {
    var node = document.createElement(tag);
    if (cssText) node.style.cssText = cssText;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' بایت';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' کیلوبایت';
    return (bytes / (1024 * 1024)).toFixed(2) + ' مگابایت';
  }

  function baseName(name) {
    var dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
  }

  // --- Decoding ---------------------------------------------------------------
  // Returns { source, width, height } where source is an ImageBitmap or an
  // HTMLImageElement ready for drawImage. Throws when the browser cannot
  // decode the file (e.g. HEIC outside Safari).
  function decodeFile(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file).then(function (bitmap) {
        return { source: bitmap, width: bitmap.width, height: bitmap.height };
      });
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var out = { source: img, width: img.naturalWidth, height: img.naturalHeight };
        // Keep the object URL alive only until drawImage has run; callers
        // that need it longer use the thumbnail path below instead.
        setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
        resolve(out);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('decode failed'));
      };
      img.src = url;
    });
  }

  // Small data-URL thumbnail, so no object URL has to stay alive.
  function makeThumbnail(decoded) {
    try {
      var scale = Math.min(1, 96 / Math.max(decoded.width, decoded.height));
      var w = Math.max(1, Math.round(decoded.width * scale));
      var h = Math.max(1, Math.round(decoded.height * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(decoded.source, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', 0.7);
    } catch (e) {
      return null;
    }
  }

  function closeDecoded(decoded) {
    try {
      if (decoded && decoded.source && typeof decoded.source.close === 'function') {
        decoded.source.close(); // ImageBitmap only
      }
    } catch (e) { /* ignore */ }
  }

  function targetSize(width, height, maxDim) {
    var scale = 1;
    if (maxDim > 0) scale = Math.min(scale, maxDim / Math.max(width, height));
    var w = Math.round(width * scale);
    var h = Math.round(height * scale);
    var clamped = false;
    if (w > MAX_SIDE || h > MAX_SIDE) {
      var sideScale = MAX_SIDE / Math.max(w, h);
      w = Math.round(w * sideScale);
      h = Math.round(h * sideScale);
      clamped = true;
    }
    if (w * h > MAX_AREA) {
      var areaScale = Math.sqrt(MAX_AREA / (w * h));
      w = Math.round(w * areaScale);
      h = Math.round(h * areaScale);
      clamped = true;
    }
    return { width: Math.max(1, w), height: Math.max(1, h), clamped: clamped };
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve) {
      try {
        canvas.toBlob(function (blob) { resolve(blob); }, type, quality);
      } catch (e) {
        resolve(null);
      }
    });
  }

  // --- Panel ------------------------------------------------------------------

  var panel = null;
  var listBox = null;
  var formatSelect = null;
  var qualityRange = null;
  var qualityValue = null;
  var dimSelect = null;
  var convertBtn = null;

  function buildPanel() {
    panel = el('div', null);
    panel.id = 'image-converter-panel';
    panel.setAttribute('dir', 'rtl');
    panel.setAttribute('lang', 'fa');
    setImportant(panel, 'position', 'fixed');
    setImportant(panel, 'top', '0');
    setImportant(panel, 'left', '0');
    setImportant(panel, 'right', '0');
    setImportant(panel, 'bottom', '0');
    setImportant(panel, 'z-index', String(Z_PANEL));
    setImportant(panel, 'background', 'rgba(0,0,0,0.6)');
    setImportant(panel, 'display', 'none');
    setImportant(panel, 'align-items', 'flex-start');
    setImportant(panel, 'justify-content', 'center');
    setImportant(panel, 'overflow-y', 'auto');
    setImportant(panel, 'font-family', FONT_STACK);

    var card = el('div',
      'background:rgba(17,24,39,0.97);color:#f9fafb;border-radius:14px;' +
      'width:520px;max-width:94vw;margin:4vh 0;padding:18px;box-sizing:border-box;' +
      'box-shadow:0 10px 40px rgba(0,0,0,0.5);line-height:1.7;font-size:14px;');

    var header = el('div', 'display:flex;align-items:center;justify-content:space-between;');
    var title = el('div', null);
    var titleFa = el('div', 'font-weight:bold;font-size:16px;', 'تبدیل و فشرده‌سازی عکس');
    title.appendChild(titleFa);
    var closeBtn = el('button',
      'background:rgba(255,255,255,0.12);color:#fff;border:none;border-radius:8px;' +
      'width:34px;height:34px;font-size:16px;cursor:pointer;', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'بستن');
    closeBtn.addEventListener('click', hidePanel);
    header.appendChild(title);
    header.appendChild(closeBtn);
    card.appendChild(header);

    // File picker
    var fileLabel = el('label',
      'display:block;margin-top:14px;background:#2563eb;color:#fff;text-align:center;' +
      'padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;',
      'انتخاب عکس‌ها');
    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*,.heic,.heif';
    fileInput.multiple = true;
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files.length) addFiles(fileInput.files);
      fileInput.value = '';
    });
    fileLabel.appendChild(fileInput);
    card.appendChild(fileLabel);

    // Controls
    var controls = el('div', 'display:flex;flex-wrap:wrap;gap:12px;margin-top:14px;');

    var formatWrap = el('label', 'flex:1;min-width:130px;display:block;');
    formatWrap.appendChild(el('span', 'display:block;font-size:12px;opacity:0.85;', 'قالب خروجی'));
    formatSelect = document.createElement('select');
    formatSelect.style.cssText = 'width:100%;margin-top:4px;padding:8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff;';
    var formats = [
      ['image/jpeg', 'JPEG'],
      ['image/png', 'PNG'],
      ['image/webp', 'WebP']
    ];
    for (var i = 0; i < formats.length; i++) {
      var opt = document.createElement('option');
      opt.value = formats[i][0];
      opt.textContent = formats[i][1];
      formatSelect.appendChild(opt);
    }
    formatSelect.addEventListener('change', syncQualityEnabled);
    formatWrap.appendChild(formatSelect);
    controls.appendChild(formatWrap);

    var dimWrap = el('label', 'flex:1;min-width:130px;display:block;');
    dimWrap.appendChild(el('span', 'display:block;font-size:12px;opacity:0.85;', 'بیشترین اندازه'));
    dimSelect = document.createElement('select');
    dimSelect.style.cssText = formatSelect.style.cssText;
    var dims = [
      ['0', 'اصلی'],
      ['3840', '۳۸۴۰ پیکسل'],
      ['2048', '۲۰۴۸ پیکسل'],
      ['1280', '۱۲۸۰ پیکسل'],
      ['800', '۸۰۰ پیکسل']
    ];
    for (var d = 0; d < dims.length; d++) {
      var dopt = document.createElement('option');
      dopt.value = dims[d][0];
      dopt.textContent = dims[d][1];
      dimSelect.appendChild(dopt);
    }
    dimWrap.appendChild(dimSelect);
    controls.appendChild(dimWrap);

    var qualityWrap = el('label', 'flex:1 1 100%;display:block;');
    var qLabel = el('span', 'display:block;font-size:12px;opacity:0.85;');
    qLabel.textContent = 'کیفیت: ';
    qualityValue = el('span', null, '0.82');
    qLabel.appendChild(qualityValue);
    qualityWrap.appendChild(qLabel);
    qualityRange = document.createElement('input');
    qualityRange.type = 'range';
    qualityRange.min = '0.3';
    qualityRange.max = '1';
    qualityRange.step = '0.01';
    qualityRange.value = '0.82';
    qualityRange.style.cssText = 'width:100%;margin-top:4px;';
    qualityRange.addEventListener('input', function () {
      qualityValue.textContent = Number(qualityRange.value).toFixed(2);
    });
    qualityWrap.appendChild(qualityRange);
    controls.appendChild(qualityWrap);
    card.appendChild(controls);

    convertBtn = el('button',
      'display:block;width:100%;margin-top:14px;background:#059669;color:#fff;border:none;' +
      'padding:11px;border-radius:8px;font-weight:bold;font-size:15px;cursor:pointer;font-family:inherit;',
      'تبدیل همه');
    convertBtn.type = 'button';
    convertBtn.addEventListener('click', convertAll);
    card.appendChild(convertBtn);

    listBox = el('div', 'margin-top:14px;display:flex;flex-direction:column;gap:10px;');
    card.appendChild(listBox);

    var footer = el('div', 'margin-top:14px;font-size:12px;opacity:0.8;border-top:1px solid rgba(255,255,255,0.15);padding-top:10px;',
      'همهٔ پردازش روی همین دستگاه انجام می‌شود و هیچ عکسی به اینترنت ارسال نمی‌شود. ' +
      'اطلاعات EXIF (مثل مکان عکس) در خروجی حذف می‌شود و عکس‌های Live Photo به‌صورت عکس ثابت تبدیل می‌شوند.');
    card.appendChild(footer);

    panel.appendChild(card);
    panel.addEventListener('click', function (ev) {
      if (ev.target === panel) hidePanel();
      ev.stopPropagation();
    });
    (document.body || document.documentElement).appendChild(panel);

    detectWebp();
  }

  function syncQualityEnabled() {
    var isPng = formatSelect.value === 'image/png';
    qualityRange.disabled = isPng;
    qualityRange.style.opacity = isPng ? '0.4' : '1';
  }

  function detectWebp() {
    if (webpSupported !== null) return;
    try {
      var test = document.createElement('canvas');
      test.width = 1;
      test.height = 1;
      canvasToBlob(test, 'image/webp', 0.8).then(function (blob) {
        webpSupported = !!(blob && blob.type === 'image/webp');
        if (!webpSupported && formatSelect) {
          for (var i = 0; i < formatSelect.options.length; i++) {
            if (formatSelect.options[i].value === 'image/webp') {
              formatSelect.remove(i);
              break;
            }
          }
          syncQualityEnabled();
        }
      });
    } catch (e) {
      webpSupported = false;
    }
  }

  function showPanel() {
    if (!panel) buildPanel();
    panel.style.setProperty('display', 'flex', 'important');
  }

  function hidePanel() {
    if (panel) panel.style.setProperty('display', 'none', 'important');
  }

  // --- File rows ----------------------------------------------------------------

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () { return addOneFile(file); });
    });
    return chain;
  }

  function addOneFile(file) {
    var entry = {
      id: nextId++,
      file: file,
      name: file.name || 'image',
      size: file.size || 0,
      width: 0,
      height: 0,
      error: false,
      resultUrl: null
    };
    entries.push(entry);
    var row = renderRow(entry);
    listBox.appendChild(row);
    return decodeFile(file).then(function (decoded) {
      entry.width = decoded.width;
      entry.height = decoded.height;
      var thumb = makeThumbnail(decoded);
      closeDecoded(decoded);
      fillRowDecoded(entry, row, thumb);
    }).catch(function () {
      entry.error = true;
      fillRowError(entry, row);
    });
  }

  function renderRow(entry) {
    var row = el('div',
      'display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,0.06);' +
      'border-radius:10px;padding:10px;');
    row.id = 'image-converter-row-' + entry.id;
    row.setAttribute('data-entry-id', String(entry.id));

    var thumbBox = el('div',
      'width:56px;height:56px;flex:0 0 56px;border-radius:8px;background:rgba(255,255,255,0.1);' +
      'display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:10px;opacity:0.9;',
      '…');
    thumbBox.className = 'ic-thumb';
    row.appendChild(thumbBox);

    var info = el('div', 'flex:1;min-width:0;');
    var nameLine = el('div', 'font-weight:bold;word-break:break-all;', entry.name);
    nameLine.className = 'ic-name';
    var metaLine = el('div', 'font-size:12px;opacity:0.8;', formatBytes(entry.size));
    metaLine.className = 'ic-meta';
    var statusLine = el('div', 'font-size:12px;margin-top:2px;');
    statusLine.className = 'ic-status';
    statusLine.textContent = 'در حال خواندن…';
    info.appendChild(nameLine);
    info.appendChild(metaLine);
    info.appendChild(statusLine);
    row.appendChild(info);
    return row;
  }

  function fillRowDecoded(entry, row, thumbDataUrl) {
    var thumbBox = row.querySelector('.ic-thumb');
    if (thumbBox && thumbDataUrl) {
      var img = document.createElement('img');
      img.src = thumbDataUrl;
      img.alt = '';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;';
      thumbBox.textContent = '';
      thumbBox.appendChild(img);
    } else if (thumbBox) {
      thumbBox.textContent = '🖼';
    }
    var meta = row.querySelector('.ic-meta');
    if (meta) meta.textContent = formatBytes(entry.size) + ' · ' + entry.width + '×' + entry.height;
    var status = row.querySelector('.ic-status');
    if (status) status.textContent = 'آمادهٔ تبدیل است';
  }

  function fillRowError(entry, row) {
    var status = row.querySelector('.ic-status');
    if (status) {
      status.style.color = '#fca5a5';
      status.textContent = 'این فایل قابل خواندن نیست.';
    }
    var thumbBox = row.querySelector('.ic-thumb');
    if (thumbBox) thumbBox.textContent = '⚠';
  }

  // --- Conversion -----------------------------------------------------------------

  function convertAll() {
    var format = formatSelect.value;
    var quality = Number(qualityRange.value);
    var maxDim = Number(dimSelect.value);
    var ext = format === 'image/png' ? '.png' : (format === 'image/webp' ? '.webp' : '.jpg');

    convertBtn.disabled = true;
    convertBtn.style.opacity = '0.6';

    var chain = Promise.resolve();
    entries.forEach(function (entry) {
      chain = chain.then(function () {
        if (entry.error) return null;
        return convertOne(entry, format, quality, maxDim, ext);
      });
    });
    return chain.then(function () {
      convertBtn.disabled = false;
      convertBtn.style.opacity = '1';
    });
  }

  function convertOne(entry, format, quality, maxDim, ext) {
    var row = document.getElementById('image-converter-row-' + entry.id);
    var status = row ? row.querySelector('.ic-status') : null;
    if (status) status.textContent = 'در حال تبدیل…';

    return decodeFile(entry.file).then(function (decoded) {
      var size = targetSize(decoded.width, decoded.height, maxDim);
      var canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      var ctx = canvas.getContext('2d');
      if (format === 'image/jpeg') {
        // Flatten transparency onto white instead of black.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size.width, size.height);
      }
      ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
      closeDecoded(decoded);
      return canvasToBlob(canvas, format, quality).then(function (blob) {
        return { blob: blob, size: size };
      });
    }).then(function (result) {
      if (!result.blob) throw new Error('encode failed');
      if (entry.resultUrl) URL.revokeObjectURL(entry.resultUrl);
      entry.resultUrl = URL.createObjectURL(result.blob);
      if (status) {
        status.style.color = '#6ee7b7';
        var saved = entry.size > 0 ? Math.round((1 - result.blob.size / entry.size) * 100) : 0;
        var savedText = saved >= 0
          ? saved + '٪ کوچک‌تر'
          : Math.abs(saved) + '٪ بزرگ‌تر';
        var clampNote = result.size.clamped ? ' · (محدودیت بوم سافاری)' : '';
        status.textContent =
          result.size.width + '×' + result.size.height + ' · ' +
          formatBytes(result.blob.size) + ' · ' + savedText + clampNote;
      }
      if (row) {
        var old = row.querySelector('.ic-download');
        if (old) old.parentNode.removeChild(old);
        var link = document.createElement('a');
        link.className = 'ic-download';
        link.href = entry.resultUrl;
        link.download = baseName(entry.name) + ext;
        link.textContent = '⬇ ذخیره';
        link.style.cssText =
          'display:inline-block;margin-top:6px;background:#2563eb;color:#fff;' +
          'padding:6px 14px;border-radius:7px;text-decoration:none;font-size:13px;';
        var info = row.querySelector('.ic-status').parentNode;
        info.appendChild(link);
      }
    }).catch(function () {
      if (status) {
        status.style.color = '#fca5a5';
        status.textContent = 'تبدیل این فایل ناموفق بود.';
      }
    });
  }

  // --- Floating button --------------------------------------------------------------

  function buildButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'image-converter-button';
    btn.setAttribute('aria-label', 'تبدیل عکس');
    btn.title = 'تبدیل عکس';
    btn.innerHTML = IMAGE_ICON;
    btn.style.cssText =
      'position:fixed;left:14px;bottom:14px;width:48px;height:48px;' +
      'display:flex;align-items:center;justify-content:center;' +
      'background:rgba(0,0,0,0.55);border:none;border-radius:50%;cursor:pointer;' +
      'z-index:' + Z_BUTTON + ';padding:0;-webkit-tap-highlight-color:transparent;' +
      'box-shadow:0 2px 10px rgba(0,0,0,0.35);';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      showPanel();
    });
    (document.body || document.documentElement).appendChild(btn);
  }

  function init() {
    try { buildButton(); } catch (e) { /* never break the page */ }
  }

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } catch (e) { /* never break the page */ }
})();
