#!/usr/bin/env node
/**
 * One casing style for the site's labels.
 *
 *   1. "Free Consultation" is written with a capital F and C wherever it appears.
 *   2. Buttons, the menu (desktop and phone) and the footer links are in Title Case:
 *      "Book a Free Consultation", "Family-Based Immigration", "Privacy Policy".
 *      Short joining words (a, the, of, to, with ...) stay lower case inside a label;
 *      words that already carry capitals or digits (EB-1A, USCIS, N-400) are left as they are.
 *
 * Headings, body text and the grey description under each menu link keep sentence case.
 *
 * Usage, from the repo root:
 *   node .build-sources/fix-casing.mjs          rewrite the pages
 *   node .build-sources/fix-casing.mjs --check  change nothing; exit 1 if a page is out of style
 *
 * Safe to run again. Run it after adding a page or a button.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const check = process.argv.includes('--check');

const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'nor', 'of', 'to', 'in', 'on', 'at', 'by', 'for',
  'with', 'from', 'as', 'vs', 'per', 'de']);

function capWord(word) {
  // Already has a capital after the first letter, or a digit: an acronym or a form number.
  if (/\d/.test(word) || /[A-Za-zÀ-ÿ].*[A-Z]/.test(word) || /[a-z]\.[a-z]/i.test(word)) return word;
  return word.split('-').map((part) => part.replace(/[A-Za-zÀ-ÿ]/, (c) => c.toUpperCase())).join('-');
}

export function titleCase(text) {
  if (/@|^\s*\(?\d[\d\s().-]*$/.test(text) || /^\s*¡/.test(text)) return text; // e-mail, phone, Spanish line
  const words = text.split(/(\s+)/);
  const real = words.map((w, i) => (/\S/.test(w) ? i : -1)).filter((i) => i !== -1);
  return words.map((word, i) => {
    if (!/\S/.test(word) || word.charAt(0) === '&') return word;
    const bare = word.toLowerCase().replace(/[^a-zà-ÿ]/g, '');
    const edge = i === real[0] || i === real[real.length - 1];
    if (!edge && SMALL.has(bare) && word === word.toLowerCase()) return word;
    return capWord(word);
  }).join('');
}

// Title-case the text between tags, leaving the tags (icons, spans) alone.
const caseTextNodes = (inner) => inner.replace(/(^|>)([^<>]+)(?=<|$)/g, (m, open, text) => open + titleCase(text));

function fix(html) {
  // 1. The phrase, everywhere.
  html = html.replace(/\bfree consultation(s?)\b/gi, (m, s) => 'Free Consultation' + s);

  // 2a. Buttons and button-style links.
  html = html.replace(/(<(a|button)\b[^>]*\bclass="(?:[^"]*\s)?btn(?:\s[^"]*)?"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (m, open, tag, inner, close) => open + inner.replace(/(<svg[\s\S]*?<\/svg>)|([^<>]+)/g, (n, svg, text) => svg || (text ? titleCase(text) : n)) + close);

  // 2b. Desktop menu: the bold title of each link.
  html = html.replace(/(<a href="[^"]*"><strong>)([^<]+)(<\/strong><span>)/g, (m, a, text, b) => a + titleCase(text) + b);

  // 2c. Phone menu links.
  html = html.replace(/(<div class="mnav-p"[^>]*>)([\s\S]*?)(<\/div>)/g,
    (m, open, inner, close) => open + inner.replace(/(<a\b[^>]*>)([^<]+)(<\/a>)/g, (n, a, text, b) => a + titleCase(text) + b) + close);

  // 2d. Footer links.
  html = html.replace(/(<footer\b[^>]*>)([\s\S]*?)(<\/footer>)/g,
    (m, open, inner, close) => open + inner.replace(/(<a\b[^>]*>)([^<]+)(<\/a>)/g, (n, a, text, b) => a + titleCase(text) + b) + close);

  return html;
}

function pages(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.')) {
        const partials = join(p, '_partials');
        if (entry.name === '.build-sources' && existsSync(partials)) out.push(...pages(partials));
        continue;
      }
      out.push(...pages(p));
    } else if (entry.name.endsWith('.html')) {
      out.push(p);
    }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('fix-casing.mjs')) {
  let changed = 0;
  for (const file of pages(root)) {
    const before = readFileSync(file, 'utf8');
    const after = fix(before);
    if (after === before) continue;
    changed++;
    if (check) console.log(relative(root, file));
    else writeFileSync(file, after);
  }
  console.log(check ? `${changed} page(s) out of style` : `${changed} page(s) rewritten`);
  if (check && changed) process.exit(1);
}
