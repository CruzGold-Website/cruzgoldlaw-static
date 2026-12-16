import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildSession, cleanIp, geoFromCf, isSameSite, onRequestPost, QUIZ_ANSWERS } from '../functions/api/visit.js';
import { onRequestPost as onLeadSubmitPost } from '../functions/api/lead-submit.js';

const ID = 'web_3f2b8c1e-9a4d-4e7f-8b21-0c5d6e7f8a9b';
const ORIGIN = 'https://cruzgoldlaw.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1';
const CF = { city: 'Philadelphia', region: 'Pennsylvania', regionCode: 'PA', country: 'US',
  postalCode: '19109', latitude: '39.95233', longitude: '-75.16379', timezone: 'America/New_York',
  asn: 7922, asOrganization: 'Comcast Cable Communications, LLC' };

function record(overrides = {}) {
  return {
    sessionId: ID,
    reason: 'time_selected',
    bookingPage: '/contact/',
    pageSource: 'website',
    first: {
      url: '/asylum-lawyer/?utm_source=google&utm_medium=cpc&gclid=abc123',
      referrer: 'https://www.google.com/',
      at: '2026-11-24T15:00:00.000Z',
      utm: { utm_source: 'google', utm_medium: 'cpc' },
      ids: { gclid: 'abc123' },
      tagged: true,
      nav: 'navigate',
      hist: 1,
    },
    last: null,
    pages: [
      { p: '/asylum-lawyer/', t: Date.parse('2026-11-24T15:00:00.000Z') },
      { p: '/contact/', t: Date.parse('2026-11-24T15:02:00.000Z') },
    ],
    events: [{ e: 'call_click', v: 'tel:+16099248500', p: '/contact/', t: Date.parse('2026-11-24T15:02:30.000Z') }],
    views: 2,
    ...overrides,
  };
}

function request(body, headers = {}) {
  return new Request(ORIGIN + '/api/visit', {
    method: 'POST',
    headers: { origin: ORIGIN, 'user-agent': UA, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('builds the CRM session from a browser record', () => {
  const session = buildSession(record(), { origin: ORIGIN, cf: CF, userAgent: UA });
  assert.equal(session.sessionId, ID);
  assert.equal(session.data.funnelType, 'website');
  assert.deepEqual(session.data.attribution, {
    landingUrl: ORIGIN + '/asylum-lawyer/?utm_source=google&utm_medium=cpc&gclid=abc123',
    referrer: 'https://www.google.com/',
    utm: { utm_source: 'google', utm_medium: 'cpc' },
    gclid: 'abc123',
    capturedAt: '2026-11-24T15:00:00.000Z',
    navType: 'navigate',
    historyLength: 1,
    userAgent: UA,
  });
  const odd = buildSession(record({ first: { ...record().first, nav: 'weird', hist: 5000 } }), { origin: ORIGIN, cf: CF, userAgent: UA });
  assert.equal(odd.data.attribution.navType, null);
  assert.equal(odd.data.attribution.historyLength, null);
  assert.equal(session.data.visit.bookingPage, '/contact/');
  assert.equal(session.data.visit.pageSource, 'website');
  assert.equal(session.data.visit.pageViews, 2);
  assert.deepEqual(session.data.visit.pages.map((page) => page.p), ['/asylum-lawyer/', '/contact/']);
  assert.equal(session.data.visit.events[0].e, 'call_click');
  assert.equal(session.data.visit.ipAddress, null);
  assert.deepEqual(session.data.visit.geo, { city: 'Philadelphia', region: 'Pennsylvania', regionCode: 'PA',
    country: 'US', postalCode: '19109', latitude: 39.95233, longitude: -75.16379, timezone: 'America/New_York',
    asn: 7922, isp: 'Comcast Cable Communications, LLC' });
});

test('rejects records this site would not send', () => {
  const context = { origin: ORIGIN, cf: CF, userAgent: UA };
  assert.equal(buildSession(record({ sessionId: 'abc' }), context), null);
  assert.equal(buildSession(record({ sessionId: '9f3c1a2b-0000-4000-8000-000000000000' }), context), null);
  assert.equal(buildSession(record({ first: null }), context), null);
  assert.equal(buildSession(record({ first: { url: '/', at: 'not a date' } }), context), null);
  assert.equal(buildSession(null, context), null);
});

test('drops fields it does not know and off-site paths', () => {
  const session = buildSession(record({
    pageSource: 'made_up',
    reason: 'made_up',
    bookingPage: 'https://evil.example/',
    pages: [{ p: 'javascript:alert(1)', t: 1 }, { p: '/about/', t: 1700000000000 }, { p: '/x/', t: 'soon' }],
    events: [{ e: 'made_up', t: 1 }],
    first: { url: '//evil.example', at: '2026-11-24T15:00:00.000Z', utm: { utm_source: 'x', other: 'y' }, ids: { nope: '1' } },
  }), { origin: ORIGIN, cf: null, userAgent: UA });
  assert.equal(session.data.visit.pageSource, null);
  assert.equal(session.data.visit.reason, null);
  assert.equal(session.data.visit.bookingPage, null);
  assert.deepEqual(session.data.visit.pages.map((page) => page.p), ['/about/']);
  assert.deepEqual(session.data.visit.events, []);
  assert.deepEqual(session.data.attribution.utm, { utm_source: 'x' });
  assert.equal(session.data.attribution.nope, undefined);
  assert.equal(session.data.visit.geo, null);
});

test('edge location includes postal ZIP, ASN/ISP, and sanitizes CF-Connecting-IP', () => {
  assert.deepEqual(geoFromCf({ city: 'Houston', postalCode: '77002', latitude: '29.76328', longitude: '-95.36327', asn: 7018, asOrganization: 'AT&T Services, Inc.' }),
    { city: 'Houston', region: null, regionCode: null, country: null, postalCode: '77002', latitude: 29.76328, longitude: -95.36327, timezone: null, asn: 7018, isp: 'AT&T Services, Inc.' });
  assert.equal(geoFromCf({}), null);
  assert.equal(geoFromCf(undefined), null);
  assert.equal(cleanIp('73.194.22.18'), '73.194.22.18');
  assert.equal(cleanIp('2601:40:c000::1'), '2601:40:c000::1');
  assert.equal(cleanIp('evil<script>'), null);
});

test('same-site check', () => {
  assert.equal(isSameSite(request(record())), true);
  assert.equal(isSameSite(request(record(), { origin: 'https://evil.example' })), false);
  const noOrigin = new Request(ORIGIN + '/api/visit', { method: 'POST', headers: { referer: ORIGIN + '/contact/' }, body: '{}' });
  assert.equal(isSameSite(noOrigin), true);
  const bare = new Request(ORIGIN + '/api/visit', { method: 'POST', body: '{}' });
  assert.equal(isSameSite(bare), false);
});

test('handler forwards a valid record to the CRM with the key', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    return new Response('{}', { status: 200 });
  });
  const pending = [];
  const response = await onRequestPost({
    request: Object.assign(request(record({ reason: 'form_submit' }), { 'cf-connecting-ip': '73.194.22.18' }), { cf: CF }),
    env: { CRM_API_URL: 'https://crm.example/', LEAD_WEBHOOK_KEY: 'secret' },
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  assert.equal(response.status, 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://crm.example/api/funnel-sessions');
  assert.equal(calls[0].init.headers['x-api-key'], 'secret');
  const forwarded = JSON.parse(calls[0].init.body);
  assert.equal(forwarded.sessionId, ID);
  assert.equal(forwarded.data.visit.ipAddress, '73.194.22.18');
  assert.equal(forwarded.data.visit.reason, 'form_submit');
  assert.equal(forwarded.data.visit.geo.postalCode, '19109');
});

test('lead-submit forwards sessionId, CF-Connecting-IP and edge geo directly to CRM /api/leads/intake', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ lead_id: 'lead-123', status: 'new_lead' }), { status: 201 });
  });
  const req = Object.assign(new Request(ORIGIN + '/api/lead-submit', {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '73.194.22.18' },
    body: JSON.stringify({
      first_name: 'Jane',
      last_name: 'Doe',
      email: 'jane@example.com',
      source: 'website',
      session_id: ID,
      website: '',
    }),
  }), { cf: CF });
  const res = await onLeadSubmitPost({
    request: req,
    env: { CRM_API_URL: 'https://crm.example/', LEAD_WEBHOOK_KEY: 'secret' },
  });
  assert.equal(res.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://crm.example/api/leads/intake');
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.session_id, ID);
  assert.equal(sent.ip_address, '73.194.22.18');
  assert.equal(sent.geo.postalCode, '19109');
  assert.equal(sent.geo.isp, 'Comcast Cable Communications, LLC');
});

test('handler refuses other sites, bad input and oversize bodies, and skips bots', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  const env = { CRM_API_URL: 'https://crm.example', LEAD_WEBHOOK_KEY: 'secret' };
  const run = (req) => onRequestPost({ request: req, env, waitUntil: () => {} });
  assert.equal((await run(request(record(), { origin: 'https://evil.example' }))).status, 403);
  assert.equal((await run(request('not json'))).status, 400);
  assert.equal((await run(request(record({ sessionId: 'x' })))).status, 400);
  assert.equal((await run(request(JSON.stringify(record()) + ' '.repeat(30000)))).status, 413);
  assert.equal((await run(request(record(), { 'user-agent': 'Googlebot/2.1' }))).status, 204);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('handler answers 204 and forwards nothing when the CRM settings are missing', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  const response = await onRequestPost({ request: request(record()), env: {}, waitUntil: () => {} });
  assert.equal(response.status, 204);
  assert.equal(fetchMock.mock.callCount(), 0);
});

// ── Booking quiz and the office that stays with the visitor ─────────────────

const CONTEXT = { origin: ORIGIN, cf: CF, userAgent: UA };
const ANSWERS = {
  caseType: 'Family or marriage visa',
  applicant: 'My spouse or fiancé(e)',
  country: 'Outside the United States',
  hireTimeline: 'Within 30 days',
};

test('quiz answers reach the CRM where it reads funnel answers', () => {
  const session = buildSession(record({ reason: 'quiz_complete', answers: ANSWERS }), CONTEXT);
  assert.deepEqual(session.data.answers, ANSWERS);
  assert.equal(session.data.visit.reason, 'quiz_complete');
  assert.equal(session.data.funnelType, 'website');
});

test('a visitor more than 60 days out is recorded, with their answers, without a booking', () => {
  const session = buildSession(record({ reason: 'quiz_later', answers: { ...ANSWERS, hireTimeline: 'More than 60 days from now' } }), CONTEXT);
  assert.equal(session.data.visit.reason, 'quiz_later');
  assert.equal(session.data.answers.hireTimeline, 'More than 60 days from now');
  // The page script sends that answer to the "come back later" page, which has no calendar.
  const script = readFileSync(new URL('../js/calendly-init.v2.js', import.meta.url), 'utf8');
  assert.ok(script.includes("var LATER_ANSWER = 'More than 60 days from now';"));
  assert.ok(QUIZ_ANSWERS.hireTimeline.includes('More than 60 days from now'));
  const later = readFileSync(new URL('../free-consultation/later/index.html', import.meta.url), 'utf8');
  assert.ok(later.includes('noindex'));
  assert.equal(later.includes('calendly-inline-widget'), false);
  assert.ok(later.includes('href="/free-consultation/"'), 'a way back to change the answer');
});

test('pages that name a place also say the firm serves clients worldwide', () => {
  const run = spawnSync(process.execPath, ['.build-sources/reach-line.mjs', '--check'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout);
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(home.includes('across the globe'));
  const houston = readFileSync(new URL('../immigration-lawyer-houston/index.html', import.meta.url), 'utf8');
  assert.ok(houston.includes('for clients in Houston, across the U.S. and worldwide, in English or Spanish.'));
  assert.equal(houston.includes('cg-reach'), false, 'the wording is part of the hero paragraph, not a line of its own');
  assert.ok(/foot-about">[^<]*worldwide/.test(home));
});

test('only answers the site offers are kept', () => {
  const session = buildSession(record({
    answers: { caseType: 'Work visa', applicant: '<script>alert(1)</script>', country: 42, extra: 'Me', hireTimeline: 'Tomorrow' },
  }), CONTEXT);
  assert.deepEqual(session.data.answers, { caseType: 'Work visa' });
  assert.equal('answers' in buildSession(record(), CONTEXT).data, false);
  assert.equal('answers' in buildSession(record({ answers: { caseType: 'nope' } }), CONTEXT).data, false);
  assert.equal('answers' in buildSession(record({ answers: 'Work visa' }), CONTEXT).data, false);
});

test('the quiz in the page script offers exactly the answers the collector accepts', () => {
  const script = readFileSync(new URL('../js/calendly-init.v2.js', import.meta.url), 'utf8');
  const literal = script.match(/var QUIZ = (\[[\s\S]*?\n {2}\]);/);
  assert.ok(literal, 'QUIZ list not found in js/calendly-init.v2.js');
  const quiz = new Function('return ' + literal[1])();
  assert.deepEqual(Object.fromEntries(quiz.map((step) => [step.key, step.options])), QUIZ_ANSWERS);
  for (const step of quiz) {
    // Every answer is a tile with a photo or an icon.
    assert.equal((step.images || step.icons || []).length, step.options.length, step.key + ' tiles');
    for (const image of step.images || []) {
      assert.ok(existsSync(new URL('..' + image, import.meta.url)), image + ' is missing');
    }
    for (const icon of step.icons || []) assert.ok(script.includes('\n    ' + icon + ": '<"), icon + ' icon is missing');
  }
  const press = new Function('return ' + script.match(/var PRESS = (\[[\s\S]*?\n {2}\]);/)[1])();
  for (const [, file] of press) {
    assert.ok(existsSync(new URL('../images/quiz/logos/' + file, import.meta.url)), file + ' is missing');
  }
});

test('question 1 on the pages matches the script, and the quiz page holds the calendar', () => {
  // The cards are written by quiz-embed.mjs; --check fails when a page is out of date.
  const result = spawnSync(process.execPath, ['.build-sources/quiz-embed.mjs', '--check'],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((home.match(/data-cgq-entry/g) || []).length, 2, 'home: hero card and booking-section card');
  assert.ok(home.includes('data-place="hero" data-source="website"'));
  assert.ok(home.includes('href="/free-consultation/?a=0" data-option="0"'));
  assert.ok(home.includes('/css/cg-quiz.css'));
  assert.equal(home.includes('calendly-inline-widget'), false, 'home no longer embeds the calendar');
  // The card says what the visitor is booking and with whom.
  assert.ok(home.includes('<p class="cgq-eye">Free Immigration Consultation</p>'));
  assert.ok(home.includes('Your consultation is with attorney Zachary Gold.'));
  assert.equal(home.includes('quick questions, then pick a time'), false);

  // A city page's cards carry the city's source tag, which the quiz page books under.
  const houston = readFileSync(new URL('../immigration-lawyer-houston/index.html', import.meta.url), 'utf8');
  assert.equal((houston.match(/data-cgq-entry data-place="[a-z]+" data-source="houston"/g) || []).length, 2);
  assert.ok(houston.includes('class="l-office"'), 'the office card stays in the hero');

  const funnel = readFileSync(new URL('../free-consultation/index.html', import.meta.url), 'utf8');
  assert.ok(funnel.includes('class="calendly-inline-widget"'));
  assert.ok(funnel.includes('noindex'));
  assert.equal(funnel.includes('data-cgq-entry'), false);
});

test('labels follow the casing style: "Free Consultation", Title Case buttons, menu and footer links', async () => {
  const result = spawnSync(process.execPath, ['.build-sources/fix-casing.mjs', '--check'],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  const { titleCase } = await import('./fix-casing.mjs');
  assert.equal(titleCase('Book a free consultation'), 'Book a Free Consultation');
  assert.equal(titleCase('Family-based immigration'), 'Family-Based Immigration');
  assert.equal(titleCase('K-1 fiancé(e) visa'), 'K-1 Fiancé(e) Visa');
  assert.equal(titleCase('EB-1A, EB-1B and EB-1C'), 'EB-1A, EB-1B and EB-1C');
  assert.equal(titleCase('TN (Canada and Mexico)'), 'TN (Canada and Mexico)');
  assert.equal(titleCase('Read them on Google'), 'Read Them on Google');
  assert.equal(titleCase('(609) 924-8500'), '(609) 924-8500');
  assert.equal(titleCase('info@cruzgoldlaw.com'), 'info@cruzgoldlaw.com');
});

test('office claim: a tagged arrival or an office page, nothing else', () => {
  const office = (value) => buildSession(record({ office: value }), CONTEXT).data.visit.office;
  assert.deepEqual(office({ s: 'hackensack', via: 'utm' }), { source: 'hackensack', via: 'utm', page: null });
  assert.deepEqual(office({ s: 'houston', via: 'page', p: '/immigration-lawyer-houston/' }),
    { source: 'houston', via: 'page', page: '/immigration-lawyer-houston/' });
  assert.equal(office({ s: 'houston', via: 'page', p: 'https://evil.example/' }), null);
  assert.equal(office({ s: 'houston', via: 'page' }), null);
  assert.equal(office({ s: 'website', via: 'utm' }), null);
  assert.equal(office({ s: 'dallas', via: 'utm' }), null);
  assert.equal(office({ s: 'houston', via: 'guess' }), null);
  assert.equal(office('houston'), null);
  assert.equal(office(null), null);
  assert.equal(buildSession(record(), CONTEXT).data.visit.office, null);
});
