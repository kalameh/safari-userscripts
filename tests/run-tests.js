// Headless-Chromium test harness for the safari-userscripts collection.
// Run: node tests/run-tests.js
// (Phishing unit tests live separately in tests/phishing-unit.test.js)
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const pwPath = process.env.PW_PATH ||
  path.join(process.env.HOME, 'workspace/tools/html-video/packages/adapter-hyperframes/node_modules/playwright');
const { chromium } = require(pwPath);

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const SCRIPTS = path.join(ROOT, 'scripts');
const PORT = 8931;
const BASE = 'http://127.0.0.1:' + PORT;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.js': 'text/javascript'
};

let passed = 0;
let failed = 0;
const failures = [];

function check(suite, name, condition, detail) {
  if (condition) {
    passed++;
    console.log('  PASS  [' + suite + '] ' + name);
  } else {
    failed++;
    failures.push('[' + suite + '] ' + name + (detail ? ' -> ' + detail : ''));
    console.log('  FAIL  [' + suite + '] ' + name + (detail ? '  -> ' + detail : ''));
  }
}

function info(suite, msg) {
  console.log('  INFO  [' + suite + '] ' + msg);
}

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(FIXTURES, urlPath === '/' ? 'index.html' : urlPath);
      if (!file.startsWith(FIXTURES) || !fs.existsSync(file)) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(PORT, '127.0.0.1', function () { resolve(server); });
  });
}

function watchErrors(page, bucket) {
  page.on('pageerror', function (err) { bucket.push(String(err)); });
}

// ---------------------------------------------------------------- RTL suite
async function testRtl(browser) {
  const suite = 'rtl';
  console.log('\n== Persian RTL Fixer ==');
  const page = await browser.newPage();
  const errors = [];
  watchErrors(page, errors);
  await page.goto(BASE + '/rtl.html');
  const before = await page.evaluate(function () {
    return {
      editorChildren: document.querySelectorAll('#editor *').length,
      editorText: document.getElementById('editor').textContent
    };
  });
  await page.addScriptTag({ path: path.join(SCRIPTS, 'persian-rtl-fixer.user.js') });
  await page.waitForTimeout(900);
  const after = await page.evaluate(function () {
    function cs(id, prop) { return window.getComputedStyle(document.getElementById(id))[prop]; }
    return {
      faDir: document.getElementById('fa-comment').getAttribute('dir'),
      faAlign: cs('fa-comment', 'textAlign'),
      enDir: document.getElementById('en-comment').getAttribute('dir'),
      preDir: document.getElementById('code-block').getAttribute('dir'),
      mixedDir: document.getElementById('mixed').getAttribute('dir'),
      notionDir: document.getElementById('notion-block').getAttribute('dir'),
      editorChildren: document.querySelectorAll('#editor *').length,
      editorText: document.getElementById('editor').textContent
    };
  });
  check(suite, 'Persian comment gains dir=rtl', after.faDir === 'rtl', 'dir=' + after.faDir);
  check(suite, 'Persian comment is right-aligned', after.faAlign === 'right', 'textAlign=' + after.faAlign);
  check(suite, 'English paragraph untouched', after.enDir === null, 'dir=' + after.enDir);
  check(suite, 'code block (pre) with Persian comment untouched', after.preDir === null, 'dir=' + after.preDir);
  check(suite, 'English-dominant mixed paragraph untouched', after.mixedDir === null, 'dir=' + after.mixedDir);
  check(suite, 'contenteditable block gains dir=rtl', after.notionDir === 'rtl', 'dir=' + after.notionDir);
  check(suite, 'editor structure intact (element count unchanged)',
    after.editorChildren === before.editorChildren,
    before.editorChildren + ' -> ' + after.editorChildren);
  check(suite, 'editor text intact', after.editorText === before.editorText);
  check(suite, 'no page errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ---------------------------------------------------------------- PiP suite
async function testPip(browser) {
  const suite = 'pip';
  console.log('\n== Force Picture-in-Picture ==');
  const page = await browser.newPage();
  const errors = [];
  watchErrors(page, errors);
  await page.goto(BASE + '/pip.html');
  await page.addScriptTag({ path: path.join(SCRIPTS, 'force-pip.user.js') });
  await page.evaluate(function () {
    var v = document.getElementById('v');
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  });
  let ready = true;
  try {
    await page.waitForFunction(function () {
      return document.getElementById('v').readyState >= 2;
    }, null, { timeout: 6000 });
  } catch (e) { ready = false; }
  info(suite, 'video readyState>=2 reached: ' + ready);
  await page.waitForTimeout(600);

  const state = await page.evaluate(function () {
    var v = document.getElementById('v');
    var btn = document.querySelector('.force-pip-btn');
    return {
      attrPresent: v.hasAttribute('disablepictureinpicture'),
      btnExists: !!btn,
      btnDisplay: btn ? window.getComputedStyle(btn).display : '(none)'
    };
  });
  check(suite, 'disablepictureinpicture attribute removed', state.attrPresent === false);
  check(suite, 'PiP button injected', state.btnExists === true);
  check(suite, 'PiP button visible while video is usable', state.btnDisplay !== 'none', 'display=' + state.btnDisplay);

  let clicked = 'real';
  try {
    await page.click('.force-pip-btn', { timeout: 3000 });
  } catch (e) {
    clicked = 'synthetic (real click failed: ' + e.message.split('\n')[0] + ')';
    await page.evaluate(function () { document.querySelector('.force-pip-btn').click(); });
  }
  await page.waitForTimeout(1000);
  const pipActive = await page.evaluate(function () { return !!document.pictureInPictureElement; });
  info(suite, 'button click path used: ' + clicked);
  info(suite, 'requestPictureInPicture actually resolved in headless Chromium: ' + pipActive +
    (pipActive ? '' : ' (headless Chromium commonly cannot open a PiP window; the click path itself is asserted error-free below)'));
  check(suite, 'click path executed without page errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ------------------------------------------------------------- Banner suite
async function testBanner(browser) {
  const suite = 'banner';
  console.log('\n== Kill "Open in App" Banners ==');
  const page = await browser.newPage();
  const errors = [];
  watchErrors(page, errors);
  await page.goto(BASE + '/banner.html');
  await page.addScriptTag({ path: path.join(SCRIPTS, 'kill-open-in-app.user.js') });
  await page.waitForTimeout(1500);
  const state = await page.evaluate(function () {
    function disp(id) { return window.getComputedStyle(document.getElementById(id)).display; }
    return {
      topbar: disp('topbar'),
      promoCss: disp('promo-css'),
      header: disp('site-header'),
      tallPromo: disp('tall-promo'),
      content: disp('content')
    };
  });
  check(suite, 'fixed "Open in App" bar hidden (JS layer)', state.topbar === 'none', 'display=' + state.topbar);
  check(suite, 'class-matched promo hidden (CSS layer)', state.promoCss === 'none', 'display=' + state.promoCss);
  check(suite, 'normal sticky header survives', state.header !== 'none', 'display=' + state.header);
  check(suite, 'tall promo section (>130px) survives', state.tallPromo !== 'none', 'display=' + state.tallPromo);
  check(suite, 'main content survives', state.content !== 'none', 'display=' + state.content);
  check(suite, 'no page errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ----------------------------------------------------------- Phishing suite
async function testPhishing(browser) {
  const suite = 'phishing';
  console.log('\n== Persian Phishing Guard (browser fixture) ==');
  const page = await browser.newPage();
  const errors = [];
  watchErrors(page, errors);
  const fixtureHtml = fs.readFileSync(path.join(FIXTURES, 'phishing-fake.html'), 'utf8');
  await page.route('http://pardakht-jali.xyz/**', function (route) {
    const url = new URL(route.request().url());
    if (url.pathname === '/pay') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<html><body>PAYMENT_RESULT_OK</body></html>' });
    }
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixtureHtml });
  });
  await page.goto('http://pardakht-jali.xyz/');
  await page.addScriptTag({ path: path.join(SCRIPTS, 'persian-phishing-guard.user.js') });
  await page.waitForTimeout(700);

  const banner = await page.evaluate(function () {
    var b = document.getElementById('persian-phishing-guard-banner');
    return b ? { exists: true, text: b.textContent, bg: window.getComputedStyle(b).backgroundColor } : { exists: false };
  });
  check(suite, 'RED banner renders on fake gateway host', banner.exists === true);
  check(suite, 'banner shows the warning headline', banner.exists && banner.text.indexOf('هشدار') !== -1);
  check(suite, 'banner names the Shaparak reason (R1)', banner.exists && banner.text.indexOf('شاپرک') !== -1);
  check(suite, 'banner is red', banner.exists && banner.bg === 'rgb(185, 28, 28)', 'bg=' + (banner && banner.bg));

  await page.fill('input[name="cardnumber"]', '6037991122223333');
  await page.fill('input[name="pin2"]', '1234');
  await page.evaluate(function () { document.querySelector('#pay-form button[type="submit"]').click(); });
  await page.waitForTimeout(600);
  const overlay = await page.evaluate(function () {
    var o = document.getElementById('persian-phishing-guard-overlay');
    return o ? { exists: true, display: window.getComputedStyle(o).display } : { exists: false };
  });
  check(suite, 'submit is intercepted by the confirmation overlay', overlay.exists === true && overlay.display !== 'none');

  await page.locator('#persian-phishing-guard-overlay button', { hasText: 'می‌فهمم' }).click();
  let submitted = true;
  try {
    await page.waitForFunction(function () {
      return document.body && document.body.textContent.indexOf('PAYMENT_RESULT_OK') !== -1;
    }, null, { timeout: 5000 });
  } catch (e) { submitted = false; }
  check(suite, 'after explicit confirmation the submit proceeds', submitted === true);
  check(suite, 'no page errors', errors.length === 0, errors.join(' | '));
  await page.close();
}

// ----------------------------------------------------------- Converter suite
async function openConverterPage(browser) {
  const page = await browser.newPage();
  const errors = [];
  watchErrors(page, errors);
  await page.goto(BASE + '/converter.html');
  await page.addScriptTag({ path: path.join(SCRIPTS, 'image-converter.user.js') });
  await page.click('#image-converter-button');
  await page.waitForTimeout(300);
  return { page: page, errors: errors };
}

async function feedAndWaitReady(page, filePath) {
  await page.setInputFiles('#image-converter-panel input[type="file"]', filePath);
  await page.waitForFunction(function () {
    var s = document.querySelector('#image-converter-panel .ic-status');
    return s && s.textContent.indexOf('آمادهٔ تبدیل است') !== -1;
  }, null, { timeout: 8000 });
}

async function convertAndGetBlob(page) {
  await page.locator('#image-converter-panel button', { hasText: 'تبدیل همه' }).click();
  await page.waitForFunction(function () {
    return !!document.querySelector('#image-converter-panel .ic-download');
  }, null, { timeout: 15000 });
  return page.evaluate(async function () {
    var link = document.querySelector('#image-converter-panel .ic-download');
    var resp = await fetch(link.href);
    var blob = await resp.blob();
    var url = URL.createObjectURL(blob);
    var dims = await new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
      img.onerror = function () { resolve({ w: 0, h: 0 }); };
      img.src = url;
    });
    return { type: blob.type, size: blob.size, w: dims.w, h: dims.h, downloadName: link.download };
  });
}

async function testConverter(browser) {
  const suite = 'converter';
  console.log('\n== Image Converter ==');

  // Scenario A: 2400x1600 JPEG -> WebP, quality 0.7, max-dim 800
  {
    const ctx = await openConverterPage(browser);
    const page = ctx.page;
    const panelDisplay = await page.evaluate(function () {
      return window.getComputedStyle(document.getElementById('image-converter-panel')).display;
    });
    check(suite, 'panel opens from the floating button', panelDisplay === 'flex', 'display=' + panelDisplay);
    const jpgPath = path.join(FIXTURES, 'photo-2400x1600.jpg');
    const jpgSize = fs.statSync(jpgPath).size;
    await feedAndWaitReady(page, jpgPath);
    await page.locator('#image-converter-panel select').nth(0).selectOption('image/webp');
    await page.locator('#image-converter-panel select').nth(1).selectOption('800');
    await page.evaluate(function () {
      var r = document.querySelector('#image-converter-panel input[type="range"]');
      r.value = '0.7';
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const blob = await convertAndGetBlob(page);
    check(suite, 'JPEG->WebP result type is image/webp', blob.type === 'image/webp', 'type=' + blob.type);
    check(suite, 'longest side is exactly 800', Math.max(blob.w, blob.h) === 800, blob.w + 'x' + blob.h);
    check(suite, 'WebP result is smaller than the original JPEG', blob.size < jpgSize, blob.size + ' < ' + jpgSize);
    check(suite, 'download name ends with .webp', /\.webp$/.test(blob.downloadName), blob.downloadName);
    check(suite, 'no page errors (WebP scenario)', ctx.errors.length === 0, ctx.errors.join(' | '));
    await page.close();
  }

  // Scenario B: PNG with alpha -> JPEG (alpha flattened, no crash)
  {
    const ctx = await openConverterPage(browser);
    const page = ctx.page;
    await feedAndWaitReady(page, path.join(FIXTURES, 'alpha.png'));
    await page.locator('#image-converter-panel select').nth(0).selectOption('image/jpeg');
    const blob = await convertAndGetBlob(page);
    check(suite, 'PNG->JPEG result type is image/jpeg', blob.type === 'image/jpeg', 'type=' + blob.type);
    const corner = await page.evaluate(async function () {
      var link = document.querySelector('#image-converter-panel .ic-download');
      var resp = await fetch(link.href);
      var blob = await resp.blob();
      var bmp = await createImageBitmap(blob);
      var canvas = document.createElement('canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      var cx = canvas.getContext('2d');
      cx.drawImage(bmp, 0, 0);
      var px = cx.getImageData(2, 2, 1, 1).data;
      return { r: px[0], g: px[1], b: px[2], a: px[3] };
    });
    check(suite, 'alpha flattened onto white (corner pixel opaque white)',
      corner.a === 255 && corner.r > 245 && corner.g > 245 && corner.b > 245,
      JSON.stringify(corner));
    check(suite, 'no page errors (PNG scenario)', ctx.errors.length === 0, ctx.errors.join(' | '));
    await page.close();
  }

  // Scenario C: corrupt file -> per-file Persian error, panel stays alive
  {
    const ctx = await openConverterPage(browser);
    const page = ctx.page;
    await page.setInputFiles('#image-converter-panel input[type="file"]', path.join(FIXTURES, 'corrupt.jpg'));
    let errorShown = true;
    try {
      await page.waitForFunction(function () {
        var s = document.querySelector('#image-converter-panel .ic-status');
        return s && s.textContent.indexOf('این فایل قابل خواندن نیست') !== -1;
      }, null, { timeout: 8000 });
    } catch (e) { errorShown = false; }
    check(suite, 'corrupt file shows the per-file Persian error', errorShown === true);
    const alive = await page.evaluate(function () {
      var p = document.getElementById('image-converter-panel');
      return p && window.getComputedStyle(p).display === 'flex';
    });
    check(suite, 'panel stays alive after the corrupt file', alive === true);
    check(suite, 'no page errors (corrupt scenario)', ctx.errors.length === 0, ctx.errors.join(' | '));
    await page.close();
  }
}

// ------------------------------------------------------------------- main
(async function main() {
  const server = await startServer();
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']
  });
  try {
    await testRtl(browser);
    await testPip(browser);
    await testBanner(browser);
    await testPhishing(browser);
    await testConverter(browser);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n========================================');
  console.log('run-tests: ' + passed + ' passed, ' + failed + ' failed');
  if (failures.length) {
    console.log('failures:');
    failures.forEach(function (f) { console.log('  - ' + f); });
  }
  process.exit(failed ? 1 : 0);
})().catch(function (err) {
  console.error('harness crashed:', err);
  process.exit(2);
});
