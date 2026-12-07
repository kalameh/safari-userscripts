// ==UserScript==
// @name         Persian Phishing Guard
// @name:fa      نگهبان فیشینگ فارسی
// @namespace    https://github.com/kalameh/safari-userscripts
// @version      1.0.0
// @description  Warns (in Persian) when a page imitates an Iranian bank, payment gateway or service — fake domains, look-alike domains, card forms off the official Shaparak network.
// @description:fa وقتی صفحه‌ای شبیه بانک، درگاه پرداخت یا سرویس ایرانی جعل شده باشد — دامنهٔ جعلی، دامنهٔ شبیه‌سازی‌شده یا فرم کارت خارج از شبکهٔ رسمی شاپرک — به فارسی هشدار می‌دهد.
// @author       kalameh
// @match        *://*/*
// @grant        none
// @run-at       document-end
// @downloadURL  https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-phishing-guard.user.js
// @updateURL    https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-phishing-guard.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Persian Phishing Guard
  //
  // A warning system, never a hard blocker. It checks the page against a
  // built-in table of official Iranian domains (banks, the Shaparak payment
  // network, major services) and a small set of deterministic rules:
  //
  //   R1 (red)   A bank-card form on a host that is NOT the official
  //              Shaparak payment network (all real Iranian gateways live
  //              on subdomains of shaparak.ir).
  //   R2 (red)   A brand name inside the hostname, but the domain is not
  //              that brand's official domain (incl. subdomain stuffing
  //              like bankmellat.ir.evil.com).
  //   R3 (red)   The domain is 1-2 edits away from an official domain
  //              (typosquatting: bankmelat.ir, bml.ir, ...).
  //   R4 (amber) A punycode (xn--) hostname on a page presenting Persian
  //              banking/payment content.
  //   R5 (amber) A login/card form that submits to a different origin, or
  //              a login/card form served over plain http.
  //   R6 (amber) A brand name in the page title / first heading while the
  //              host has nothing to do with that brand.
  //
  // If the host IS an official domain (or its subdomain), the script stays
  // completely silent. No warning does NOT prove a site is safe — it only
  // means none of these specific traps were detected.
  // ---------------------------------------------------------------------------

  // Brand -> official registrable domains + the names scammers imitate.
  // hostKeywords are matched against hostname labels; textKeywords (Latin +
  // Persian) are matched against the page title / first heading.
  var OFFICIAL_DOMAINS = [
    { brand: 'Shaparak', fa: 'شاپرک', domains: ['shaparak.ir'],
      hostKeywords: ['shaparak'], textKeywords: ['shaparak', 'شاپرک'] },
    { brand: 'Bank Melli', fa: 'بانک ملی', domains: ['bmi.ir'],
      hostKeywords: ['bankmelli', 'melli'], textKeywords: ['bankmelli', 'بانک ملی', 'بانک ملّی'] },
    { brand: 'Bank Mellat', fa: 'بانک ملت', domains: ['bankmellat.ir'],
      hostKeywords: ['bankmellat', 'mellat'], textKeywords: ['bankmellat', 'بانک ملت'] },
    { brand: 'Bank Saderat', fa: 'بانک صادرات', domains: ['bsi.ir'],
      hostKeywords: ['banksaderat', 'saderat'], textKeywords: ['banksaderat', 'بانک صادرات'] },
    { brand: 'Tejarat Bank', fa: 'بانک تجارت', domains: ['tejaratbank.ir'],
      hostKeywords: ['tejaratbank', 'tejarat'], textKeywords: ['tejaratbank', 'بانک تجارت'] },
    { brand: 'Bank Maskan', fa: 'بانک مسکن', domains: ['bank-maskan.ir'],
      hostKeywords: ['bankmaskan', 'maskan'], textKeywords: ['bankmaskan', 'بانک مسکن'] },
    { brand: 'Refah Bank', fa: 'بانک رفاه', domains: ['refah-bank.ir'],
      hostKeywords: ['bankrefah', 'refah'], textKeywords: ['refah', 'بانک رفاه'] },
    { brand: 'Pasargad Bank', fa: 'بانک پاسارگاد', domains: ['bpi.ir'],
      hostKeywords: ['pasargad', 'bankpasargad'], textKeywords: ['pasargad', 'بانک پاسارگاد'] },
    { brand: 'Saman Bank', fa: 'بانک سامان', domains: ['sb24.ir'],
      hostKeywords: ['samanbank', 'saman'], textKeywords: ['saman', 'بانک سامان'] },
    { brand: 'Parsian Bank', fa: 'بانک پارسیان', domains: ['parsian-bank.ir'],
      hostKeywords: ['parsianbank', 'parsian'], textKeywords: ['parsian', 'بانک پارسیان'] },
    { brand: 'Keshavarzi Bank', fa: 'بانک کشاورزی', domains: ['bki.ir'],
      hostKeywords: ['keshavarzi'], textKeywords: ['keshavarzi', 'بانک کشاورزی'] },
    { brand: 'Bank Sepah', fa: 'بانک سپه', domains: ['banksepah.ir'],
      hostKeywords: ['banksepah', 'sepah'], textKeywords: ['banksepah', 'بانک سپه'] },
    { brand: 'MCI (Hamrah Aval)', fa: 'همراه اول', domains: ['mci.ir'],
      hostKeywords: ['mci', 'hamrahaval', 'hamrah'], textKeywords: ['mci', 'hamrah aval', 'همراه اول'] },
    { brand: 'Irancell', fa: 'ایرانسل', domains: ['irancell.ir'],
      hostKeywords: ['irancell'], textKeywords: ['irancell', 'ایرانسل'] },
    { brand: 'TCI', fa: 'مخابرات', domains: ['tci.ir'],
      hostKeywords: ['tci'], textKeywords: ['tci', 'مخابرات'] },
    { brand: 'Adliran (Sana)', fa: 'عدل ایران', domains: ['adliran.ir'],
      hostKeywords: ['adliran', 'sana'], textKeywords: ['adliran', 'عدل ایران', 'سامانه ثنا', 'ثنا'] },
    { brand: 'my.gov.ir', fa: 'دولت من', domains: ['my.gov.ir'],
      hostKeywords: ['mygov'], textKeywords: ['my.gov.ir', 'دولت من', 'پنجره ملی'] },
    { brand: 'Digikala', fa: 'دیجی‌کالا', domains: ['digikala.com'],
      hostKeywords: ['digikala'], textKeywords: ['digikala', 'دیجی‌کالا', 'دیجیکالا'] },
    { brand: 'Snapp', fa: 'اسنپ', domains: ['snapp.ir'],
      hostKeywords: ['snapp'], textKeywords: ['snapp', 'اسنپ'] },
    { brand: 'Aparat', fa: 'آپارات', domains: ['aparat.com'],
      hostKeywords: ['aparat'], textKeywords: ['aparat', 'آپارات'] }
  ];

  // Two-level public suffixes we handle when computing the registrable domain.
  var MULTI_SUFFIXES = ['co.ir', 'org.ir', 'ac.ir', 'gov.ir', 'com.ir', 'net.ir', 'id.ir', 'sch.ir'];

  function registrableDomain(host) {
    var labels = String(host || '').split('.').filter(function (s) { return s.length > 0; });
    if (labels.length <= 2) return labels.join('.');
    var lastTwo = labels.slice(-2).join('.');
    if (MULTI_SUFFIXES.indexOf(lastTwo) !== -1) return labels.slice(-3).join('.');
    return lastTwo;
  }

  function isHostOf(host, domain) {
    return host === domain || host.slice(-(domain.length + 1)) === '.' + domain;
  }

  function officialEntryForHost(host) {
    for (var i = 0; i < OFFICIAL_DOMAINS.length; i++) {
      var entry = OFFICIAL_DOMAINS[i];
      for (var j = 0; j < entry.domains.length; j++) {
        if (isHostOf(host, entry.domains[j])) return entry;
      }
    }
    return null;
  }

  // A hostname label "mentions" a keyword when it equals it, wraps it in
  // hyphens, or (for longer keywords) simply contains it. This catches both
  // bankmellat-secure.xyz and bankmellat.ir.evil.com without flagging every
  // random word that happens to contain a few brand letters.
  function labelMentionsKeyword(label, keyword) {
    if (label === keyword) return true;
    if (label.indexOf(keyword + '-') === 0) return true;
    if (label.slice(-(keyword.length + 1)) === '-' + keyword) return true;
    if (label.indexOf('-' + keyword + '-') !== -1) return true;
    if (keyword.length >= 6 && label.indexOf(keyword) !== -1) return true;
    return false;
  }

  function hostKeywordBrand(host) {
    var labels = host.split('.');
    for (var i = 0; i < OFFICIAL_DOMAINS.length; i++) {
      var entry = OFFICIAL_DOMAINS[i];
      for (var k = 0; k < entry.hostKeywords.length; k++) {
        var kw = entry.hostKeywords[k];
        for (var l = 0; l < labels.length; l++) {
          if (labelMentionsKeyword(labels[l], kw)) return entry;
        }
      }
    }
    return null;
  }

  function levenshtein(a, b) {
    var m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 99; // we only care about distance 1-2
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[n];
  }

  function brandName(entry) {
    return entry.fa || entry.brand;
  }

  // ---------------------------------------------------------------------------
  // Pure evaluator. Input:
  //   { hostname, origin, isHttps, title, h1, bodyText,
  //     hasCardForm, hasPasswordForm, formActions: [absolute URLs] }
  // Output: { level: 'red' | 'amber' | null, rules: [{id, level, message}] }
  // ---------------------------------------------------------------------------
  function evaluateRisk(input) {
    var silent = { level: null, rules: [] };
    if (!input) return silent;

    var host = String(input.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host) return silent; // about:blank and friends
    if (host === 'localhost' || /\.localhost$/.test(host)) return silent;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return silent; // IPv4 literal
    if (host.indexOf(':') !== -1 || host.charAt(0) === '[') return silent; // IPv6 literal

    // Official domain or any of its subdomains: complete silence.
    if (officialEntryForHost(host)) return silent;

    var reg = registrableDomain(host);
    var title = String(input.title || '');
    var h1 = String(input.h1 || '');
    var bodyText = String(input.bodyText || '');
    var hasCard = !!input.hasCardForm;
    var hasPassword = !!input.hasPasswordForm;
    var rules = [];

    // R1 — card form outside the official Shaparak network.
    if (hasCard && !isHostOf(host, 'shaparak.ir')) {
      rules.push({
        id: 'R1', level: 'red',
        message: 'این صفحه فرم کارت بانکی دارد اما روی درگاه رسمی شاپرک نیست.'
      });
    }

    // R2 — brand name in the hostname, but not the brand's real domain.
    var r2Brand = hostKeywordBrand(host);
    if (r2Brand) {
      rules.push({
        id: 'R2', level: 'red',
        message: 'نام «' + brandName(r2Brand) + '» در نشانی این سایت آمده، اما این دامنه، دامنهٔ رسمی ' + brandName(r2Brand) + ' نیست.'
      });
    }

    // R3 — typosquatting: 1-2 edits away from an official domain.
    var closest = null, closestDist = 99;
    for (var i = 0; i < OFFICIAL_DOMAINS.length; i++) {
      var domains = OFFICIAL_DOMAINS[i].domains;
      for (var j = 0; j < domains.length; j++) {
        var d = levenshtein(reg, domains[j]);
        if (d >= 1 && d < closestDist) { closestDist = d; closest = domains[j]; }
      }
    }
    if (closest && closestDist <= 2) {
      rules.push({
        id: 'R3', level: 'red',
        message: 'نشانی این سایت بسیار شبیه دامنهٔ رسمی «' + closest + '» است، اما خودِ آن نیست.'
      });
    }

    // R4 — punycode hostname + Persian banking/payment content.
    var labels = host.split('.');
    var hasPunycode = false;
    for (var p = 0; p < labels.length; p++) {
      if (labels[p].indexOf('xn--') === 0) { hasPunycode = true; break; }
    }
    var bankingContent = hasCard || hasPassword ||
      /بانک|کارت|پرداخت|درگاه|حساب/.test(title + ' ' + h1 + ' ' + bodyText);
    if (hasPunycode && bankingContent) {
      rules.push({
        id: 'R4', level: 'amber',
        message: 'نشانی این سایت با نویسه‌های رمزگذاری‌شده (پانی‌کد) ساخته شده و می‌تواند شبیه یک سایت بانکی واقعی به نظر برسد.'
      });
    }

    // R5 — cross-origin form target, or sensitive form over plain http.
    if (hasCard || hasPassword) {
      var crossOrigin = false;
      if (input.origin && Object.prototype.toString.call(input.formActions) === '[object Array]') {
        for (var a = 0; a < input.formActions.length; a++) {
          var action = input.formActions[a];
          if (!action) continue;
          try {
            if (new URL(action).origin !== input.origin) { crossOrigin = true; break; }
          } catch (e) { /* unparseable action: ignore */ }
        }
      }
      if (crossOrigin) {
        rules.push({
          id: 'R5', level: 'amber',
          message: 'اطلاعات فرم ورود یا کارت این صفحه به نشانی دیگری ارسال می‌شود.'
        });
      } else if (input.isHttps === false) {
        rules.push({
          id: 'R5', level: 'amber',
          message: 'این صفحه روی اتصال ناامن (http) باز شده و فرم ورود یا کارت دارد.'
        });
      }
    }

    // R6 — brand name in title/heading, host unrelated to that brand.
    var titleText = (title + ' ' + h1).toLowerCase();
    for (var t = 0; t < OFFICIAL_DOMAINS.length; t++) {
      var entry = OFFICIAL_DOMAINS[t];
      if (r2Brand && entry === r2Brand) continue; // already reported by R2
      var hit = false;
      for (var w = 0; w < entry.textKeywords.length; w++) {
        if (titleText.indexOf(String(entry.textKeywords[w]).toLowerCase()) !== -1) { hit = true; break; }
      }
      if (hit) {
        rules.push({
          id: 'R6', level: 'amber',
          message: 'عنوان این صفحه نام «' + brandName(entry) + '» را دارد، اما این سایت دامنهٔ رسمی ' + brandName(entry) + ' نیست.'
        });
        break; // one R6 is enough
      }
    }

    var level = null;
    for (var r = 0; r < rules.length; r++) {
      if (rules[r].level === 'red') { level = 'red'; break; }
    }
    if (!level && rules.length) level = 'amber';
    return { level: level, rules: rules };
  }

  // Exposed for the Node unit tests; harmless in the browser.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      evaluateRisk: evaluateRisk,
      registrableDomain: registrableDomain,
      OFFICIAL_DOMAINS: OFFICIAL_DOMAINS
    };
  }

  // ---------------------------------------------------------------------------
  // DOM glue (browser only)
  // ---------------------------------------------------------------------------
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var CARD_HINT_RE = /کارت|شماره کارت|card\s?number|cardnumber|cvv2?|cvc|رمز دوم|رمز پویا|رمز اینترنتی/i;
  var BANNER_ID = 'persian-phishing-guard-banner';
  var OVERLAY_ID = 'persian-phishing-guard-overlay';
  var FONT_STACK = "Vazirmatn, Tahoma, 'Segoe UI', Arial, sans-serif";

  var dismissed = false;       // per page only; nothing is stored anywhere
  var bannerRemovals = 0;      // re-injection guard budget
  var confirmedForms = (typeof WeakSet !== 'undefined') ? new WeakSet() : null;
  var confirmedFallback = [];

  function formIsConfirmed(form) {
    if (confirmedForms) return confirmedForms.has(form);
    return confirmedFallback.indexOf(form) !== -1;
  }
  function confirmForm(form) {
    if (confirmedForms) confirmedForms.add(form);
    else confirmedFallback.push(form);
  }

  function inputHints(input) {
    var parts = [
      input.getAttribute('name') || '',
      input.getAttribute('id') || '',
      input.getAttribute('placeholder') || '',
      input.getAttribute('aria-label') || '',
      input.getAttribute('autocomplete') || ''
    ];
    try {
      if (input.labels && input.labels.length) parts.push(input.labels[0].textContent || '');
      var wrapping = input.closest ? input.closest('label') : null;
      if (wrapping) parts.push(wrapping.textContent || '');
    } catch (e) { /* ignore */ }
    return parts.join(' ');
  }

  function formContainsSensitiveInput(form) {
    var inputs = form.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      if (input.type === 'password') return true;
      if (CARD_HINT_RE.test(inputHints(input))) return true;
      if (input.getAttribute('autocomplete') === 'cc-number') return true;
    }
    return false;
  }

  function collectSignals() {
    var hasCard = false;
    var hasPassword = false;
    var formActions = [];
    var inputs = document.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      if (input.type === 'password') {
        hasPassword = true;
      } else if (CARD_HINT_RE.test(inputHints(input)) ||
                 input.getAttribute('autocomplete') === 'cc-number') {
        hasCard = true;
      }
    }
    var forms = document.querySelectorAll('form');
    for (var f = 0; f < forms.length; f++) {
      if (formContainsSensitiveInput(forms[f])) {
        try { formActions.push(forms[f].action || ''); } catch (e) { /* ignore */ }
      }
    }
    var h1 = '';
    var h1El = document.querySelector('h1');
    if (h1El) h1 = h1El.textContent || '';
    var bodyText = '';
    try {
      bodyText = ((document.body && (document.body.innerText || document.body.textContent)) || '').slice(0, 2000);
    } catch (e) { /* ignore */ }
    return {
      hostname: window.location.hostname,
      origin: window.location.origin,
      isHttps: window.location.protocol === 'https:',
      title: document.title || '',
      h1: h1,
      bodyText: bodyText,
      hasCardForm: hasCard,
      hasPasswordForm: hasPassword,
      formActions: formActions
    };
  }

  function currentRisk() {
    try { return evaluateRisk(collectSignals()); }
    catch (e) { return { level: null, rules: [] }; }
  }

  function setImportant(el, prop, value) {
    try { el.style.setProperty(prop, value, 'important'); } catch (e) { /* ignore */ }
  }

  function showBanner(risk) {
    if (dismissed) return;
    var existing = document.getElementById(BANNER_ID);
    if (existing) existing.parentNode.removeChild(existing);

    var isRed = risk.level === 'red';
    var banner = document.createElement('div');
    banner.id = BANNER_ID;
    banner.setAttribute('dir', 'rtl');
    banner.setAttribute('lang', 'fa');
    setImportant(banner, 'position', 'fixed');
    setImportant(banner, 'top', '0');
    setImportant(banner, 'left', '0');
    setImportant(banner, 'right', '0');
    setImportant(banner, 'z-index', '2147483647');
    setImportant(banner, 'background', isRed ? '#b91c1c' : '#f59e0b');
    setImportant(banner, 'color', isRed ? '#ffffff' : '#111827');
    setImportant(banner, 'font-family', FONT_STACK);
    setImportant(banner, 'font-size', '14px');
    setImportant(banner, 'line-height', '1.7');
    setImportant(banner, 'padding', '10px 14px');
    setImportant(banner, 'box-shadow', '0 2px 10px rgba(0,0,0,0.35)');
    setImportant(banner, 'text-align', 'right');

    var title = document.createElement('div');
    setImportant(title, 'font-weight', 'bold');
    setImportant(title, 'font-size', '15px');
    title.textContent = isRed
      ? '⚠️ هشدار: این سایت احتمالاً جعلی است'
      : '⚠️ احتیاط کنید: این سایت ممکن است جعلی باشد';
    banner.appendChild(title);

    for (var i = 0; i < risk.rules.length; i++) {
      var line = document.createElement('div');
      line.textContent = '• ' + risk.rules[i].message;
      banner.appendChild(line);
    }

    var sub = document.createElement('div');
    setImportant(sub, 'font-size', '11px');
    setImportant(sub, 'opacity', '0.85');
    sub.setAttribute('dir', 'ltr');
    setImportant(sub, 'text-align', 'left');
    sub.textContent = isRed
      ? 'Warning: this site is likely a fake. Do not enter card or banking details.'
      : 'Caution: this site shows signs of impersonation. Double-check the address before continuing.';
    banner.appendChild(sub);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'بستن';
    setImportant(closeBtn, 'position', 'absolute');
    setImportant(closeBtn, 'top', '8px');
    setImportant(closeBtn, 'left', '10px');
    setImportant(closeBtn, 'background', 'rgba(0,0,0,0.25)');
    setImportant(closeBtn, 'color', 'inherit');
    setImportant(closeBtn, 'border', '1px solid rgba(255,255,255,0.5)');
    setImportant(closeBtn, 'border-radius', '6px');
    setImportant(closeBtn, 'padding', '2px 12px');
    setImportant(closeBtn, 'font-family', FONT_STACK);
    setImportant(closeBtn, 'font-size', '13px');
    setImportant(closeBtn, 'cursor', 'pointer');
    closeBtn.addEventListener('click', function () {
      dismissed = true;
      if (banner.parentNode) banner.parentNode.removeChild(banner);
    });
    banner.appendChild(closeBtn);

    (document.body || document.documentElement).appendChild(banner);
    guardBanner(banner);
  }

  // Some pages aggressively clean unknown nodes. If the banner is removed by
  // the page (not by the user), put it back — a few times, not forever.
  function guardBanner(banner) {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    var observer = new MutationObserver(function () {
      if (dismissed) { observer.disconnect(); return; }
      if (!banner.isConnected) {
        bannerRemovals++;
        if (bannerRemovals <= 5) {
          document.body.appendChild(banner);
        } else {
          observer.disconnect();
        }
      }
    });
    observer.observe(document.body, { childList: true });
  }

  function showSubmitOverlay(form, risk) {
    var old = document.getElementById(OVERLAY_ID);
    if (old) old.parentNode.removeChild(old);

    var overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.setAttribute('dir', 'rtl');
    overlay.setAttribute('lang', 'fa');
    setImportant(overlay, 'position', 'fixed');
    setImportant(overlay, 'top', '0');
    setImportant(overlay, 'left', '0');
    setImportant(overlay, 'right', '0');
    setImportant(overlay, 'bottom', '0');
    setImportant(overlay, 'z-index', '2147483647');
    setImportant(overlay, 'background', 'rgba(0,0,0,0.72)');
    setImportant(overlay, 'display', 'flex');
    setImportant(overlay, 'align-items', 'center');
    setImportant(overlay, 'justify-content', 'center');
    setImportant(overlay, 'font-family', FONT_STACK);

    var card = document.createElement('div');
    setImportant(card, 'background', '#ffffff');
    setImportant(card, 'color', '#111827');
    setImportant(card, 'border-radius', '12px');
    setImportant(card, 'padding', '22px');
    setImportant(card, 'max-width', '92vw');
    setImportant(card, 'width', '430px');
    setImportant(card, 'text-align', 'right');
    setImportant(card, 'line-height', '1.8');
    setImportant(card, 'font-size', '14px');

    var heading = document.createElement('div');
    setImportant(heading, 'font-weight', 'bold');
    setImportant(heading, 'font-size', '16px');
    setImportant(heading, 'color', '#b91c1c');
    heading.textContent = '⚠️ هشدار: این سایت احتمالاً جعلی است';
    card.appendChild(heading);

    for (var i = 0; i < risk.rules.length; i++) {
      var line = document.createElement('div');
      line.textContent = '• ' + risk.rules[i].message;
      card.appendChild(line);
    }

    var note = document.createElement('div');
    note.textContent = 'اگر اطلاعات کارت یا رمزتان را اینجا وارد کنید، ممکن است مستقیم به دست کلاهبردار برسد.';
    card.appendChild(note);

    var sub = document.createElement('div');
    setImportant(sub, 'font-size', '11px');
    setImportant(sub, 'opacity', '0.7');
    sub.setAttribute('dir', 'ltr');
    setImportant(sub, 'text-align', 'left');
    sub.textContent = 'This form belongs to a site that is likely a fake. Submitting may hand your details to a scammer.';
    card.appendChild(sub);

    var btnRow = document.createElement('div');
    setImportant(btnRow, 'margin-top', '16px');
    setImportant(btnRow, 'display', 'flex');
    setImportant(btnRow, 'gap', '10px');

    var backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = 'برگرد';
    setImportant(backBtn, 'flex', '1');
    setImportant(backBtn, 'padding', '10px');
    setImportant(backBtn, 'border-radius', '8px');
    setImportant(backBtn, 'border', '1px solid #9ca3af');
    setImportant(backBtn, 'background', '#f3f4f6');
    setImportant(backBtn, 'font-family', FONT_STACK);
    setImportant(backBtn, 'cursor', 'pointer');
    backBtn.addEventListener('click', function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    });

    var goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.textContent = 'خطرات را می‌فهمم و ادامه می‌دهم';
    setImportant(goBtn, 'flex', '1');
    setImportant(goBtn, 'padding', '10px');
    setImportant(goBtn, 'border-radius', '8px');
    setImportant(goBtn, 'border', 'none');
    setImportant(goBtn, 'background', '#b91c1c');
    setImportant(goBtn, 'color', '#ffffff');
    setImportant(goBtn, 'font-family', FONT_STACK);
    setImportant(goBtn, 'cursor', 'pointer');
    goBtn.addEventListener('click', function () {
      confirmForm(form);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      try {
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else form.submit();
      } catch (e) { /* ignore */ }
    });

    btnRow.appendChild(backBtn);
    btnRow.appendChild(goBtn);
    card.appendChild(btnRow);
    overlay.appendChild(card);
    (document.body || document.documentElement).appendChild(overlay);
  }

  function evaluateAndWarn() {
    var risk = currentRisk();
    if (risk.level) showBanner(risk);
    return risk;
  }

  function init() {
    try {
      evaluateAndWarn();
      window.addEventListener('load', evaluateAndWarn);
      // Late-injected forms (SPA checkouts, delayed widgets) get one more pass.
      setTimeout(evaluateAndWarn, 2000);

      // RED only: sensitive forms need an explicit "I understand" tap before
      // they may submit. The check is re-run fresh at submit time so forms
      // injected after page load are covered too.
      document.addEventListener('submit', function (ev) {
        try {
          var form = ev.target;
          if (!form || form.tagName !== 'FORM') return;
          if (formIsConfirmed(form)) return;
          if (!formContainsSensitiveInput(form)) return;
          var risk = currentRisk();
          if (risk.level !== 'red') return;
          ev.preventDefault();
          ev.stopPropagation();
          showSubmitOverlay(form, risk);
        } catch (e) { /* never break the page */ }
      }, true);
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
