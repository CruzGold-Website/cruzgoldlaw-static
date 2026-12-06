#!/usr/bin/env node
/**
 * Put question 1 of the booking quiz on every page: in the hero (in place of the hero photo)
 * and in each booking section (in place of the Calendly calendar). An answer links to
 * /free-consultation/, where js/calendly-init.v2.js asks the other questions and shows the
 * calendar.
 *
 * The question, answers, photos and "as seen in" logos are read from js/calendly-init.v2.js,
 * so that file stays the one place they are written.
 *
 * Usage, from the repo root:
 *   node .build-sources/quiz-embed.mjs          rewrite the pages
 *   node .build-sources/quiz-embed.mjs --check  change nothing; exit 1 if a page is out of date
 *
 * Safe to run again: a card already on a page is rewritten in place (same spot, same source
 * tag), so after changing question 1 in the script, run this and commit the pages.
 * Left alone: the ad landing pages (they load Calendly's widget.js themselves), the quiz page,
 * and any calendar marked data-quiz="off".
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const check = process.argv.includes('--check');
const FUNNEL = '/free-consultation/';

const script = readFileSync(join(root, 'js/calendly-init.v2.js'), 'utf8');
function literal(name) {
  const found = script.match(new RegExp('var ' + name + ' = (\\[[\\s\\S]*?\\n {2}\\]);'));
  if (!found) throw new Error(name + ' not found in js/calendly-init.v2.js');
  return new Function('return ' + found[1])();
}
const QUIZ = literal('QUIZ');
const PRESS = literal('PRESS');
const first = QUIZ[0];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function pressStrip() {
  let items = '';
  for (const half of [0, 1]) {
    for (const [name, file, width, height] of PRESS) {
      items += `<li${half ? ' aria-hidden="true"' : ''}><img src="/images/quiz/logos/${file}" alt="${half ? '' : esc(name)}" width="${width}" height="${height}" loading="lazy" decoding="async"></li>`;
    }
  }
  return `<div class="cgq-press"><p class="cgq-press-l">As seen in</p><div class="cgq-marq"><ul>${items}</ul></div></div>`;
}

// place: "hero" or "section". source: the page's Calendly source tag (website, ewing, ...).
function card(place, source) {
  const hero = place === 'hero';
  const heading = hero ? 'h2' : 'h3';
  const tiles = first.options.map((option, i) =>
    `<a class="cgq-opt" href="${FUNNEL}?a=${i}" data-option="${i}" rel="nofollow">` +
    `<img src="${first.images[i]}" alt="" width="600" height="400"${hero ? '' : ' loading="lazy"'} decoding="async">` +
    `<span class="cgq-lab">${esc(option)}</span></a>`).join('\n');
  return `<!--cgq-entry--><div class="cgq${hero ? '' : ' cgq-sect'}" data-cgq-entry data-place="${place}" data-source="${esc(source)}" role="group" aria-label="Free Immigration Consultation, question 1 of ${QUIZ.length}">
<div class="cgq-top"><p class="cgq-eye">Free Immigration Consultation</p><span class="cgq-count">Question 1 of ${QUIZ.length}</span></div>
<div class="cgq-bar" aria-hidden="true"><i style="width:12%"></i></div>
<${heading} class="cgq-q">${esc(first.q)}</${heading}>
<div class="cgq-opts">
${tiles}
</div>
<p class="cgq-with"><img src="/images/quiz/zachary.webp" alt="" width="32" height="32" loading="lazy" decoding="async">Your consultation is with attorney Zachary Gold.</p>
${pressStrip()}
</div><!--/cgq-entry-->`;
}

// The whole <div ...>...</div> that opens at `start`, nested divs included.
function divBlock(html, start) {
  const tag = /<div\b|<\/div>/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let m; (m = tag.exec(html));) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + 6);
  }
  return null;
}

const HERO_BOXES = ['h-media', 'p-hero-m', 'l-hero-m'];   // a div that holds the hero photo
const HERO_PHOTOS = ['g-head-img', 'a-hero-img'];          // the hero photo itself

function patch(html) {
  const notes = [];
  if (html.includes('assets.calendly.com/assets/external/widget.js')) return { html, notes: ['ad landing page: left alone'] };

  // 1. Cards already on the page: rewrite in place.
  html = html.replace(/<!--cgq-entry-->[\s\S]*?<!--\/cgq-entry-->/g, (old) => {
    const place = (old.match(/data-place="([^"]+)"/) || [])[1] || 'section';
    const source = (old.match(/data-source="([^"]+)"/) || [])[1] || 'website';
    return card(place, source);
  });

  // 2. Calendars: question 1 takes their place.
  html = html.replace(/<div class="calendly-inline-widget"[^>]*><\/div>/g, (embed) => {
    if (/data-quiz="off"/.test(embed)) return embed;
    notes.push('calendar -> card');
    return card('section', (embed.match(/data-source="([^"]+)"/) || [])[1] || 'website');
  });

  const source = (html.match(/data-cgq-entry data-place="[^"]+" data-source="([^"]+)"/) || [])[1];
  if (!source) return { html, notes };

  // 3. Hero: question 1 takes the photo's place (once per page).
  if (!html.includes('data-place="hero"')) {
    for (const cls of HERO_BOXES) {
      const start = html.indexOf(`<div class="${cls}">`);
      if (start === -1) continue;
      const block = divBlock(html, start);
      if (!block) continue;
      // A location page keeps its office card (address, phone) under the quiz.
      const officeAt = block.indexOf('<div class="l-office"');
      const office = officeAt === -1 ? '' : '\n' + divBlock(block, officeAt);
      html = html.slice(0, start) + `<div class="${cls} cgq-slot">${card('hero', source)}${office}\n</div>` + html.slice(start + block.length);
      notes.push('hero ' + cls);
      break;
    }
  }
  if (!html.includes('data-place="hero"')) {
    const photo = html.match(new RegExp(`<img\\b[^>]*class="[^"]*\\b(?:${HERO_PHOTOS.join('|')})\\b[^"]*"[^>]*>`));
    if (photo) {
      html = html.replace(photo[0], `<div class="cgq-slot">${card('hero', source)}</div>`);
      notes.push('hero photo');
    }
  }

  // 4. The card's stylesheet.
  if (!html.includes('/css/cg-quiz.css')) {
    const sheets = [...html.matchAll(/<link rel="stylesheet" href="\/css\/cg[^"]*"[^>]*>/g)];
    const last = sheets[sheets.length - 1];
    if (last) {
      const at = last.index + last[0].length;
      html = html.slice(0, at) + '\n<link rel="stylesheet" href="/css/cg-quiz.css">' + html.slice(at);
    } else {
      html = html.replace('</head>', '<link rel="stylesheet" href="/css/cg-quiz.css">\n</head>');
    }
    notes.push('stylesheet');
  }
  return { html, notes };
}

function pages(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if ('/' + relative(root, p) + '/' !== FUNNEL) out.push(...pages(p));
    } else if (entry.name.endsWith('.html')) {
      out.push(p);
    }
  }
  return out;
}

let changed = 0;
for (const file of pages(root)) {
  const before = readFileSync(file, 'utf8');
  const { html, notes } = patch(before);
  if (html === before) continue;
  changed++;
  console.log(relative(root, file) + ': ' + notes.join(', '));
  if (!check) writeFileSync(file, html);
}
console.log(check ? `${changed} page(s) out of date` : `${changed} page(s) rewritten`);
if (check && changed) process.exit(1);
