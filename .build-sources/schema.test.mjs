// Google rating, attorney schema and the Written by / Reviewed by / video boxes (2026-12-07).
// Run with `npm test`. Website Design SOP: AggregateRating is allowed only when the page shows the
// same numbers, and only from the reviews worker; nothing in the static HTML may carry a typed-in rating or count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://cruzgoldlaw.com';
const PERSON = SITE + '/about/#zachary-gold';

function pages(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...pages(p));
    else if (e.name === 'index.html') out.push(p);
  }
  return out;
}
const all = pages(root).map((file) => {
  const html = readFileSync(file, 'utf8');
  const page = '/' + relative(root, file).replace(/\\/g, '/').replace(/index\.html$/, '');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  return { file, page, html, blocks, nodes: blocks.flatMap((b) => b['@graph'] || [b]) };
});

test('no page carries a typed-in rating, review count or AggregateRating', () => {
  for (const p of all) {
    assert.equal(/aggregateRating/i.test(p.html), false, p.page + ' has AggregateRating in the static HTML');
    for (const bad of ['Google reviews across our four offices', 'More than 90 Google', '110 Google reviews', 'Rated 5.0 on Google', 'reviews, four offices'])
      assert.equal(p.html.includes(bad), false, p.page + ': ' + bad);
    // the star line must be empty until the script fills it
    for (const m of p.html.matchAll(/<(strong|span)[^>]*data-cg-r[^>]*>([^<]*)</g)) assert.equal(m[2], '', p.page + ' has a typed rating');
    for (const m of p.html.matchAll(/<span data-cg-n>([^<]*)</g)) assert.equal(m[1], '', p.page + ' has a typed count');
  }
});

test('pages that can show the rating load the script, and only those', () => {
  for (const p of all) {
    const marked = p.html.includes('data-cg-yes');
    const loads = /<script src="\/js\/cg-reviews\.js\?v=\d+[a-z]*" defer><\/script>/.test(p.html);
    assert.equal(loads, marked, p.page);
    if (marked) assert.ok(p.nodes.some((n) => n['@id'] === SITE + '/#organization'), p.page + ' has no business entity for AggregateRating');
  }
  assert.ok(all.filter((p) => p.html.includes('data-cg-yes')).length >= 25);
});

test('the worker slug is in one place, and it is the Ewing profile', () => {
  const hits = [];
  for (const dir of ['js', 'css']) for (const f of readdirSync(join(root, dir))) {
    if (readFileSync(join(root, dir, f), 'utf8').includes('client=cruzgold-law')) hits.push(f);
  }
  assert.deepEqual(hits, ['cg-reviews.js']);
});

test('every JSON-LD block parses and every @id reference resolves on its page or on the entity\'s own page', () => {
  const defined = new Map(all.map((p) => [p.page, new Set()]));
  const refs = [];
  const walk = (o, p) => {
    if (Array.isArray(o)) return o.forEach((x) => walk(x, p));
    if (!o || typeof o !== 'object') return;
    const keys = Object.keys(o);
    if (keys.includes('@id')) {
      if (keys.every((k) => k === '@id' || k === 'name')) refs.push([p, o['@id']]);   // a reference
      else defined.get(p.page).add(o['@id']);
    }
    Object.values(o).forEach((v) => walk(v, p));
  };
  for (const p of all) walk(p.nodes, p);
  const dangling = refs.filter(([p, id]) => {
    if (defined.get(p.page).has(id)) return false;
    const own = id.replace(SITE, '').split('#')[0] || '/';
    return !(defined.get(own) && defined.get(own).has(id));
  }).map(([p, id]) => p.page + ' -> ' + id);
  assert.deepEqual([...new Set(dangling)], []);
});

test('the business lists Zachary Gold as employee, and has one Person entity', () => {
  const people = new Map();
  for (const p of all) {
    const org = p.nodes.find((n) => n['@id'] === SITE + '/#organization');
    if (!org) continue;
    assert.deepEqual(org.employee, { '@id': PERSON }, p.page);
    const person = p.nodes.find((n) => n['@id'] === PERSON);
    assert.ok(person, p.page + ' lacks the Person entity');
    people.set(JSON.stringify(person), p.page);
  }
  assert.equal(people.size, 1, 'one identical Person entity on every page');
  const person = JSON.parse([...people.keys()][0]);
  for (const k of ['name', 'jobTitle', 'image', 'url', 'worksFor', 'alumniOf', 'knowsAbout', 'memberOf', 'sameAs']) assert.ok(person[k], k);
  assert.equal('hasCredential' in person, false, 'add bar admissions through ATTORNEYS and update this test');
});

test('Written by box on pages whose byline credits Zachary Gold, with a link to his bio', () => {
  const bylined = all.filter((p) => p.html.includes('class="byline"'));
  assert.ok(bylined.length >= 20);
  for (const p of bylined) {
    assert.ok(p.html.includes('<p class="eyebrow">Written by</p><strong class="serif author-n"><a href="/about/#zachary-gold">Zachary Gold, Esq.</a>'), p.page);
    assert.ok(p.html.includes('/css/cg-trust.css'), p.page + ' lacks the box stylesheet');
  }
  const about = all.find((p) => p.page === '/about/');
  assert.ok(about.html.includes('id="zachary-gold"'));
});

test('Reviewed by and video boxes are written from the data files (empty today)', () => {
  const run = (...args) => spawnSync(process.execPath, ['.build-sources/trust-boxes.mjs', ...args], { cwd: root, encoding: 'utf8' });
  const result = run('--check');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const p of all) assert.equal(/cg-reviewed|cg-video|reviewedBy|VideoObject/.test(p.html), false, p.page + ' shows a box nobody signed off');
});

// ---- the browser script, run against a fake page --------------------------------------------------------------
function view({ answer, saved, fail }) {
  const ld = { textContent: JSON.stringify({ '@graph': [{ '@id': SITE + '/#organization', name: 'x' }, { '@id': PERSON }] }) };
  const spots = { yes: [{ hidden: true }], no: [{ hidden: false }], r: [{}], n: [{}], stars: [{ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }] };
  const sel = { '[data-cg-yes]': spots.yes, '[data-cg-no]': spots.no, '[data-cg-r]': spots.r, '[data-cg-n]': spots.n, '[data-cg-stars]': spots.stars,
    'script[type="application/ld+json"]': [ld] };
  const store = saved ? { cg_google_rating: JSON.stringify(saved) } : {};
  let fetched = 0;
  const win = {
    document: { querySelectorAll: (s) => sel[s] || [] },
    sessionStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    fetch: (url) => { fetched++; win.url = url; return fail ? Promise.reject(new Error('down')) : Promise.resolve({ ok: true, json: () => Promise.resolve(answer) }); },
    setTimeout, clearTimeout, JSON, Number, Date, Promise,
  };
  win.window = win;
  vm.runInNewContext(readFileSync(join(root, 'js/cg-reviews.js'), 'utf8'), win);
  return new Promise((resolve) => setTimeout(() => resolve({ spots, ld: JSON.parse(ld.textContent), fetched, store, url: win.url }), 20));
}
const org = (v) => v.ld['@graph'].find((n) => n['@id'] === SITE + '/#organization');

test('script: numbers from the worker fill the line and the schema together', async () => {
  const v = await view({ answer: { overall_rating: 5, total_reviews: 113, reviews: [] } });
  assert.match(v.url, /client=cruzgold-law&min_rating=6$/);
  assert.equal(v.spots.r[0].textContent, '5.0');
  assert.equal(v.spots.n[0].textContent, '113');
  assert.equal(v.spots.yes[0].hidden, false);
  assert.equal(v.spots.no[0].hidden, true);
  assert.equal(v.spots.stars[0].attrs['aria-label'], '5.0 out of 5 stars');
  assert.deepEqual(org(v).aggregateRating, { '@type': 'AggregateRating', ratingValue: 5, reviewCount: 113, bestRating: 5 });
  assert.ok(v.store.cg_google_rating, 'answer kept for the hour');
});

test('script: a fresh saved answer is used without asking again; an old one is not', async () => {
  const fresh = await view({ answer: { overall_rating: 1, total_reviews: 1 }, saved: { t: Date.now() - 60000, overall_rating: 4.9, total_reviews: 120 } });
  assert.equal(fresh.fetched, 0);
  assert.equal(fresh.spots.n[0].textContent, '120');
  assert.equal(org(fresh).aggregateRating.ratingValue, 4.9);
  const old = await view({ answer: { overall_rating: 4.8, total_reviews: 130 }, saved: { t: Date.now() - 2 * 3600000, overall_rating: 5, total_reviews: 113 } });
  assert.equal(old.fetched, 1);
  assert.equal(old.spots.n[0].textContent, '130');
});

test('script: unreachable, empty or invalid answers leave no number and no AggregateRating', async () => {
  const bad = [{ fail: true }, { answer: null }, { answer: { error: 'not configured' } }, { answer: { overall_rating: null, total_reviews: 0 } },
    { answer: { overall_rating: 7, total_reviews: 10 } }, { answer: { overall_rating: 5, total_reviews: 2.5 } }, { answer: { overall_rating: 5, total_reviews: 0 } }];
  for (const b of bad) {
    const v = await view(b);
    assert.equal(v.spots.yes[0].hidden, true, JSON.stringify(b));
    assert.equal(v.spots.no[0].hidden, false);
    assert.equal(v.spots.r[0].textContent, undefined);
    assert.equal('aggregateRating' in org(v), false);
    assert.equal(v.store.cg_google_rating, undefined);
  }
});
