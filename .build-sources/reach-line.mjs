#!/usr/bin/env node
/**
 * "We are here, and we serve clients worldwide."
 *
 * Wherever the site names a city or state, it also says the firm serves clients across the
 * U.S. and worldwide:
 *
 *   1. the footer blurb on every page (and the footer partial);
 *   2. the offices block on the home page;
 *   3. one line under the hero heading of the pages built around a place (PAGES below).
 *      The home page is not in the list: its opening paragraph already says "across the globe".
 *
 * Titles, H1s and meta descriptions are left alone.
 *
 * Usage, from the repo root:
 *   node .build-sources/reach-line.mjs          rewrite the pages
 *   node .build-sources/reach-line.mjs --check  change nothing; exit 1 if a page is missing its line
 *
 * Safe to run again. To add a page, add it to PAGES and run the script.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const check = process.argv.includes('--check');

const REACH = 'serving clients across the U.S. and worldwide';
const ALL = 'Offices in New Jersey, Philadelphia and Houston, ' + REACH + '.';
const NJ = 'Based in New Jersey, ' + REACH + '.';

// Page (folder, '' for the home page) -> the line under its hero heading.
export const PAGES = {
  'about': ALL,
  'contact': ALL,
  'asylum-lawyer': ALL,
  'criminal-immigration-lawyer': ALL,
  'deportation-defense-lawyer': ALL,
  'green-card-lawyer': ALL,
  'immigration-attorneys-near-me': ALL,
  'immigration-lawyer-houston': 'Based in Houston, ' + REACH + '.',
  'immigration-lawyer-philadelphia': 'Based in Philadelphia, ' + REACH + '.',
  'immigration-lawyer-new-jersey': NJ,
  'cruz-gold-law-trusted-immigration-lawyers-in-new-jersey': NJ,
  'new-jersey-us-immigration-laws': NJ,
  'student-visa-lawyer-new-jersey': NJ,
  'work-visa-lawyer-new-jersey': NJ,
  // No office in these three cities: say where the firm is, then the reach.
  'immigration-lawyer-newark-nj': 'Serving Newark from our New Jersey offices, and clients across the U.S. and worldwide.',
  'dedicated-immigration-lawyer-in-jersey-city': 'Serving Jersey City from our New Jersey offices, and clients across the U.S. and worldwide.',
  'compassionate-immigration-lawyer-elizabeth-nj': 'Serving Elizabeth from our New Jersey offices, and clients across the U.S. and worldwide.',
};

const FOOT_OLD = 'in New Jersey, Philadelphia and Houston. Since 1995.</p>';
const FOOT_NEW = 'in New Jersey, Philadelphia and Houston. Serving clients across the U.S. and worldwide. Since 1995.</p>';
const OFF_OLD = 'Every office books the same Free Consultation with attorney Zachary Gold. ¡Hablamos español!</p>';
const OFF_NEW = 'Every office books the same Free Consultation with attorney Zachary Gold. We serve clients across the U.S. and worldwide. ¡Hablamos español!</p>';

function heroLine(html, line) {
  const tag = '<!--cg-reach--><p class="cg-reach">' + line + '</p><!--/cg-reach-->';
  const had = /<!--cg-reach-->[\s\S]*?<!--\/cg-reach-->/;
  if (had.test(html)) return html.replace(had, tag);
  // After the first paragraph that follows the H1 (the hero heading or the opening paragraph).
  const h1 = html.indexOf('</h1>');
  if (h1 === -1) throw new Error('no <h1>');
  const end = html.indexOf('</p>', h1);
  if (end === -1) throw new Error('no paragraph after <h1>');
  return html.slice(0, end + 4) + '\n' + tag + html.slice(end + 4);
}

function fix(html, folder) {
  html = html.split(FOOT_OLD).join(FOOT_NEW).split(OFF_OLD).join(OFF_NEW);
  if (Object.prototype.hasOwnProperty.call(PAGES, folder)) html = heroLine(html, PAGES[folder]);
  else html = html.replace(/\n?<!--cg-reach-->[\s\S]*?<!--\/cg-reach-->/, ''); // taken off the list
  return html;
}

function pages(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...pages(p));
    else if (entry.name === 'index.html') out.push(p);
  }
  return out;
}

const files = pages(root);
const partial = join(root, '.build-sources', '_partials', 'footer.html');
if (existsSync(partial)) files.push(partial);

let changed = 0;
for (const file of files) {
  const before = readFileSync(file, 'utf8');
  const folder = relative(root, file).replace(/\/?index\.html$/, '');
  const after = fix(before, folder);
  if (after === before) continue;
  changed++;
  if (check) console.log(relative(root, file));
  else writeFileSync(file, after);
}
console.log(check ? `${changed} page(s) missing the line` : `${changed} page(s) rewritten`);
if (check && changed) process.exit(1);
