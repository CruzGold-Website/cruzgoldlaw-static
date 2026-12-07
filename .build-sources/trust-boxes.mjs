#!/usr/bin/env node
/**
 * Writes the "Reviewed by" box and the click-to-play video into the pages from two data files, and takes them out
 * again when an entry is removed. Both files start empty, so nothing shows until a real entry is added.
 *
 *   .build-sources/data/attorney-reviews.json   [{ "page": "/o1-visa-requirements/", "attorney": "zachary-gold", "date": "2026-12-10" }]
 *       Add an entry only after the attorney has really reviewed that page. The box shows "Last reviewed <date>" and the
 *       page's JSON-LD gets reviewedBy and lastReviewed.
 *   .build-sources/data/videos.json   [{ "page": "/", "name": "...", "description": "...", "poster": "/images/x.webp",
 *       "src": "/videos/x.mp4", "duration": "PT30S", "uploadDate": "2026-12-10" }]
 *       Poster first, the video file loads after the click (js/cg-video.js). The page's JSON-LD gets a VideoObject.
 *
 * Usage, from the repo root:   node .build-sources/trust-boxes.mjs          rewrite the pages
 *                              node .build-sources/trust-boxes.mjs --check  list pages that differ (npm test runs this)
 * Everything it writes sits between <!--cg-reviewed--> / <!--cg-video--> markers or in JSON-LD nodes it names, so it
 * can be run again at any time. After changing css/cg-trust.css or js/cg-video.js use bump-asset-version.mjs (README.md).
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const check = process.argv.includes('--check');
const SITE = 'https://cruzgoldlaw.com';
const V = '20261207';
const data = (f) => JSON.parse(readFileSync(join(root, '.build-sources/data', f), 'utf8'));
const reviews = data('attorney-reviews.json');
const videos = data('videos.json');

// Only facts the firm's own pages state. admissions: one line per bar admission, with state and year, as sent by
// the firm.
const ATTORNEYS = {
  'zachary-gold': { name: 'Zachary Gold, Esq.', id: SITE + '/about/#zachary-gold', url: '/about/#zachary-gold',
    role: 'Owner and lead attorney', img: '/images/redesign/zachary.webp', admissions: [] },
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const long = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const abs = (u) => (u.startsWith('/') ? SITE + u : u);

for (const r of reviews) if (!ATTORNEYS[r.attorney] || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error('bad review entry: ' + JSON.stringify(r));

function reviewedBox(r) {
  const a = ATTORNEYS[r.attorney];
  const adm = a.admissions.map((x) => `<p class="rv-by-r">${esc(x)}</p>`).join('');
  return `<!--cg-reviewed--><div class="rv-by"><img src="${a.img}" alt="" width="942" height="1008" loading="lazy"><div><p class="eyebrow">Reviewed by</p>` +
    `<p class="rv-by-n"><a href="${a.url}">${esc(a.name)}</a></p><p class="rv-by-r">${esc(a.role)}</p>${adm}` +
    `<p class="rv-by-d">Last reviewed <time datetime="${r.date}">${long(r.date)}</time></p></div></div><!--/cg-reviewed-->`;
}
function videoBox(v) {
  return `<!--cg-video--><div class="cg-video"><button type="button" class="cg-video-play" data-src="${esc(v.src)}" aria-label="Play video: ${esc(v.name)}">` +
    `<img src="${esc(v.poster)}" alt="" loading="lazy"><span aria-hidden="true">&#9654;</span></button></div>` +
    `<script src="/js/cg-video.js?v=${V}" defer></script><!--/cg-video-->`;
}

// JSON written in the page's own style: compact, or with a space after "," and ":" (the pages built by build-page.mjs).
const dump = (v, s) => Array.isArray(v) ? '[' + v.map((x) => dump(x, s)).join(s[0]) + ']'
  : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + s[1] + dump(x, s)).join(s[0]) + '}' : JSON.stringify(v);
function ldNodes(html, fn) {
  return html.replace(/(<script type="application\/ld\+json"[^>]*>)(.*?)(<\/script>)/s, (all, open, raw, close) => {
    const json = JSON.parse(raw);
    fn(json['@graph'] || [json]);
    return open + dump(json, raw.includes('", "') ? [', ', ': '] : [',', ':']) + close;
  });
}

function patch(html, page) {
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  const mine = reviews.filter((r) => r.page === page);
  const vids = videos.filter((v) => v.page === page);
  // 1. Take out what an earlier run wrote.
  html = html.replace(/<!--cg-reviewed-->.*?<!--\/cg-reviewed-->(\r?\n)?/gs, '').replace(/<!--cg-video-->.*?<!--\/cg-video-->(\r?\n)?/gs, '');
  html = ldNodes(html, (nodes) => {
    for (let i = nodes.length - 1; i >= 0; i--) if (/#video$/.test(nodes[i]['@id'] || '')) nodes.splice(i, 1);
    for (const n of nodes) { delete n.reviewedBy; delete n.lastReviewed; }
  });
  if (!mine.length && !vids.length) return html;
  // 2. Write the boxes: after the byline when the page has one, else before the author box, else at the end of the article.
  const put = (box) => {
    const byline = html.match(/<div class="byline">.*?<\/div>(\r?\n)?/s);
    if (byline) { html = html.slice(0, byline.index + byline[0].length) + box + nl + html.slice(byline.index + byline[0].length); return; }
    const at = html.indexOf('<div class="author">') > -1 ? html.indexOf('<div class="author">') : html.lastIndexOf('</article>');
    html = html.slice(0, at) + box + nl + html.slice(at);
  };
  const linked = html.includes('/css/cg-trust.css');
  const sheet = linked ? '' : `<link rel="stylesheet" href="/css/cg-trust.css?v=${V}">`;
  // the stylesheet link goes inside the first marker pair, so removing the box removes the link too
  const withSheet = (box, s) => box.replace(/^(<!--cg-\w+-->)/, '$1' + s);
  if (vids.length) put(withSheet(videoBox(vids[0]), sheet));
  if (mine.length) put(withSheet(reviewedBox(mine[0]), vids.length ? '' : sheet));
  // 3. Schema.
  html = ldNodes(html, (nodes) => {
    const web = nodes.find((n) => /#webpage$/.test(n['@id'] || ''));
    if (mine.length && web) { web.reviewedBy = { '@id': ATTORNEYS[mine[0].attorney].id }; web.lastReviewed = mine[0].date; }
    if (vids.length) {
      const v = vids[0];
      nodes.push({ '@type': 'VideoObject', '@id': SITE + page + '#video', name: v.name, description: v.description,
        thumbnailUrl: abs(v.poster), contentUrl: abs(v.src), uploadDate: v.uploadDate, duration: v.duration });
    }
  });
  return html;
}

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

let changed = 0;
for (const file of pages(root)) {
  const page = '/' + relative(root, file).replace(/\\/g, '/').replace(/index\.html$/, '');
  const before = readFileSync(file, 'utf8');
  const after = patch(before, page);
  if (after === before) continue;
  changed++;
  console.log(page);
  if (!check) writeFileSync(file, after);
}
const known = new Set(pages(root).map((f) => '/' + relative(root, f).replace(/\\/g, '/').replace(/index\.html$/, '')));
for (const e of [...reviews, ...videos]) if (!known.has(e.page)) { console.error('No such page: ' + e.page); process.exit(1); }
console.log(check ? `${changed} page(s) out of date` : `${changed} page(s) rewritten`);
if (check && changed) process.exit(1);
