#!/usr/bin/env node
/**
 * "We are here, and we serve clients worldwide."
 *
 * Wherever the site names a city or state, it also says the firm serves clients across the
 * U.S. and worldwide:
 *
 *   1. the footer blurb on every page (and the footer partial);
 *   2. the offices block on the home page;
 *
 * The pages built around a place (Houston, Philadelphia, New Jersey ...) say it inside their
 * own hero paragraph; that copy is written by hand on each page.
 *
 * Titles, H1s and meta descriptions are left alone.
 *
 * Usage, from the repo root:
 *   node .build-sources/reach-line.mjs          rewrite the pages
 *   node .build-sources/reach-line.mjs --check  change nothing; exit 1 if a page is missing its line
 *
 * Safe to run again.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const check = process.argv.includes('--check');

const FOOT_OLD = 'in New Jersey, Philadelphia and Houston. Since 1995.</p>';
const FOOT_NEW = 'in New Jersey, Philadelphia and Houston. Serving clients across the U.S. and worldwide. Since 1995.</p>';
const OFF_OLD = 'Every office books the same Free Consultation with attorney Zachary Gold. ¡Hablamos español!</p>';
const OFF_NEW = 'Every office books the same Free Consultation with attorney Zachary Gold. We serve clients across the U.S. and worldwide. ¡Hablamos español!</p>';

function fix(html) {
  return html.split(FOOT_OLD).join(FOOT_NEW).split(OFF_OLD).join(OFF_NEW);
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
  const after = fix(before);
  if (after === before) continue;
  changed++;
  if (check) console.log(relative(root, file));
  else writeFileSync(file, after);
}
console.log(check ? `${changed} page(s) missing the line` : `${changed} page(s) rewritten`);
if (check && changed) process.exit(1);
