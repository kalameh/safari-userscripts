// Node unit tests for the pure evaluator inside persian-phishing-guard.user.js
// Run: node tests/phishing-unit.test.js
'use strict';

const path = require('path');
const { evaluateRisk, registrableDomain } = require(
  path.join(__dirname, '..', 'scripts', 'persian-phishing-guard.user.js')
);

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('  PASS  ' + name);
  } else {
    failed++;
    console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : ''));
  }
}

function ruleIds(risk) {
  return risk.rules.map(function (r) { return r.id; });
}

// --- registrableDomain helper ------------------------------------------------
console.log('registrableDomain:');
check('www.bmi.ir -> bmi.ir', registrableDomain('www.bmi.ir') === 'bmi.ir', registrableDomain('www.bmi.ir'));
check('app.my.gov.ir -> my.gov.ir', registrableDomain('app.my.gov.ir') === 'my.gov.ir', registrableDomain('app.my.gov.ir'));
check('bankmellat.ir.evil.com -> evil.com', registrableDomain('bankmellat.ir.evil.com') === 'evil.com', registrableDomain('bankmellat.ir.evil.com'));
check('a.b.digikala.com -> digikala.com', registrableDomain('a.b.digikala.com') === 'digikala.com', registrableDomain('a.b.digikala.com'));

// --- Case table ---------------------------------------------------------------
console.log('evaluateRisk cases:');

const cases = [
  {
    name: 'official shaparak subdomain + card form -> silent',
    input: {
      hostname: 'asan.shaparak.ir', origin: 'https://asan.shaparak.ir', isHttps: true,
      title: 'درگاه پرداخت', hasCardForm: true, hasPasswordForm: true,
      formActions: ['https://asan.shaparak.ir/pay']
    },
    expectLevel: null
  },
  {
    name: 'random .xyz host + card form -> RED R1',
    input: {
      hostname: 'pardakht.xyz', origin: 'https://pardakht.xyz', isHttps: true,
      title: 'درگاه پرداخت اینترنتی', hasCardForm: true, hasPasswordForm: false, formActions: []
    },
    expectLevel: 'red', expectRules: ['R1']
  },
  {
    name: 'bankmellat.ir.evil.com (subdomain stuffing) -> RED R2',
    input: { hostname: 'bankmellat.ir.evil.com', isHttps: true, title: '', hasCardForm: false, hasPasswordForm: false, formActions: [] },
    expectLevel: 'red', expectRules: ['R2']
  },
  {
    name: 'bankmellat-secure.xyz -> RED R2',
    input: { hostname: 'bankmellat-secure.xyz', isHttps: true, title: '', hasCardForm: false, hasPasswordForm: true, formActions: [] },
    expectLevel: 'red', expectRules: ['R2']
  },
  {
    name: 'bankmelat.ir (typosquat, 1 edit) -> RED R3',
    input: { hostname: 'bankmelat.ir', isHttps: true, title: '', hasCardForm: false, hasPasswordForm: false, formActions: [] },
    expectLevel: 'red', expectRules: ['R3']
  },
  {
    name: 'bml.ir (typosquat of bmi.ir) -> RED R3',
    input: { hostname: 'bml.ir', isHttps: true, title: '', hasCardForm: false, hasPasswordForm: false, formActions: [] },
    expectLevel: 'red', expectRules: ['R3']
  },
  {
    name: 'official bmi.ir + password form -> silent',
    input: {
      hostname: 'www.bmi.ir', origin: 'https://www.bmi.ir', isHttps: true,
      title: 'بانک ملی ایران', hasCardForm: false, hasPasswordForm: true,
      formActions: ['https://www.bmi.ir/login']
    },
    expectLevel: null
  },
  {
    name: 'official digikala.com + login -> silent',
    input: {
      hostname: 'www.digikala.com', origin: 'https://www.digikala.com', isHttps: true,
      title: 'دیجی‌کالا', hasCardForm: false, hasPasswordForm: true,
      formActions: ['https://www.digikala.com/login']
    },
    expectLevel: null
  },
  {
    name: 'plain http login form -> AMBER R5',
    input: {
      hostname: 'shop-example.com', origin: 'http://shop-example.com', isHttps: false,
      title: 'ورود', hasCardForm: false, hasPasswordForm: true,
      formActions: ['http://shop-example.com/login']
    },
    expectLevel: 'amber', expectRules: ['R5']
  },
  {
    name: 'cross-origin form action -> AMBER R5',
    input: {
      hostname: 'login-page.com', origin: 'https://login-page.com', isHttps: true,
      title: 'ورود', hasCardForm: false, hasPasswordForm: true,
      formActions: ['https://collect.evil.net/x']
    },
    expectLevel: 'amber', expectRules: ['R5']
  },
  {
    name: 'punycode host + password form (banking content) -> AMBER R4',
    input: {
      hostname: 'xn--pgrd-2ya9b.xyz', origin: 'https://xn--pgrd-2ya9b.xyz', isHttps: true,
      title: 'ورود به اینترنت بانک', hasCardForm: false, hasPasswordForm: true, formActions: []
    },
    expectLevel: 'amber', expectRules: ['R4']
  },
  {
    name: 'brand in title on unrelated domain -> AMBER R6',
    input: {
      hostname: 'random-blog.com', origin: 'https://random-blog.com', isHttps: true,
      title: 'بانک ملت — ورود به سامانه', h1: '', hasCardForm: false, hasPasswordForm: false, formActions: []
    },
    expectLevel: 'amber', expectRules: ['R6']
  },
  {
    name: 'localhost + card form -> silent',
    input: { hostname: 'localhost', isHttps: false, hasCardForm: true, hasPasswordForm: true, formActions: [] },
    expectLevel: null
  },
  {
    name: 'IPv4 literal + card form -> silent',
    input: { hostname: '192.168.1.10', isHttps: false, hasCardForm: true, hasPasswordForm: true, formActions: [] },
    expectLevel: null
  },
  {
    name: 'empty hostname (about:blank) -> silent',
    input: { hostname: '', isHttps: false, hasCardForm: true, formActions: [] },
    expectLevel: null
  },
  {
    name: 'plain unrelated https site, no forms -> silent',
    input: { hostname: 'example.org', origin: 'https://example.org', isHttps: true, title: 'Example', hasCardForm: false, hasPasswordForm: false, formActions: [] },
    expectLevel: null
  }
];

for (const c of cases) {
  const risk = evaluateRisk(c.input);
  let ok = risk.level === c.expectLevel;
  if (ok && c.expectRules) {
    const ids = ruleIds(risk);
    ok = c.expectRules.every(function (id) { return ids.indexOf(id) !== -1; });
  }
  check(
    c.name,
    ok,
    'got level=' + risk.level + ' rules=[' + ruleIds(risk).join(',') + ']'
  );
}

console.log('');
console.log('phishing-unit: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
