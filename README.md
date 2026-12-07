# Cruz Gold Law — Static Site

Production static site for **cruzgoldlaw.com**, deployed on Cloudflare Pages.

- **Repository:** https://github.com/Mbamin/cruzgoldlaw-static
- **Production:** https://cruzgoldlaw.com
- **Hosting:** Cloudflare Pages

---

## CSS and JS: a new `?v=` with every change

Every page links its stylesheets and scripts with a version, for example `/css/custom-overrides.css?v=20261003`,
and `_headers` lets browsers and the Cloudflare edge keep `/css/*` and `/js/*` for 7 days. **After changing any
file in `css/` or `js/`, give it a new `?v=` on every page that links it, in the same commit:**

```
node .build-sources/bump-asset-version.mjs css/custom-overrides.css
```

It sets today's date as the version on every page and partial that links the file. Without a new version,
visitors can see the old file for up to a week. A new page links the same `?v=` as the existing pages.

---

## Google rating, attorney schema, Written by, Reviewed by and video

Website Design SOP. The static HTML carries no typed-in rating or review count.

- **Rating.** `js/cg-reviews.js` asks the reviews worker for the Ewing office profile (client `cruzgold-law`, the only
  place the slug is written), keeps the answer for an hour per visitor (`sessionStorage`), writes the rating and count
  into every spot marked `data-cg-yes` / `data-cg-r` / `data-cg-n`, and only then adds `AggregateRating` (`ratingValue`,
  `reviewCount`, `bestRating` 5) to the business entity (`/#organization`) in the page's JSON-LD. No answer means no
  number and no `AggregateRating`; the line then reads without a number (`data-cg-no` text, or the plain label). A page
  that shows the rating links the script after `cg.js`; a page that does not, does not. The worker has counted the Ewing
  profile only, so every line says "Ewing office", never "four offices". Never type a number into these lines.
  The worker checks the `Origin` header: the site's domains are on its list for `cruzgold-law`.
- **Attorney.** One `Person` for Zachary Gold, `/about/#zachary-gold`, the same on every page; the business lists him as
  `employee`. When the firm sends bar admissions, add `hasCredential` to the entity on every
  page and the admission line to `ATTORNEYS` in `.build-sources/trust-boxes.mjs`.
- **Written by.** A blog post with the byline under the title ends with the "Written by" box (`.author`, styles in
  `css/cg-trust.css`). `build-page.mjs` writes it; copy it from an existing post for hand-made pages.
- **Reviewed by and video.** Both come from data files that start empty: `.build-sources/data/attorney-reviews.json` and
  `.build-sources/data/videos.json` (formats at the top of `.build-sources/trust-boxes.mjs`). Add an entry only after a
  real attorney sign-off or a real video exists, run `node .build-sources/trust-boxes.mjs`, commit the pages. Removing
  the entry and running it again takes the box out. `npm test` fails when the pages and the data files disagree.
- **A new rating spot** copies the markup of an existing one (for example the `p-trust` line); `npm test` checks that
  the pages that load the script are exactly the pages that have such a spot.
- **Not in the HTML at build time.** Cloudflare Pages has no build command here, so the numbers arrive in the browser.
  An always-in-the-HTML version needs a build command in the Pages settings that fetches the worker and writes the
  numbers into the pages before deploy.

---

## Repository Structure

```
/
├── index.html              # Homepage (root)
├── 404.html                # Custom 404 page
├── about/
│   └── index.html          # /about/
├── contact/
│   └── index.html          # /contact/
├── ... 67 more page directories ...
├── css/                    # Stylesheets (root-relative refs: /css/foo.css)
├── js/                     # Scripts
├── images/                 # Images, photos, logos
├── fonts/                  # Web fonts
├── videos/                 # Background videos
├── _headers                # Cloudflare Pages: HTTP response headers
├── _redirects              # Cloudflare Pages: URL redirect rules
├── robots.txt              # Search engine directives
├── sitemap.xml             # XML sitemap (69 URLs)
└── .build-sources/         # Build-time scripts and partials (not deployed publicly)
    ├── _partials/          # Header/footer/head HTML fragments
    ├── _content/           # Source files for new pages — VA edits these
    ├── build-page.mjs      # Page assembly script
    ├── generate-sitemap.mjs
    ├── SOP.md              # Internal SOP (private)
    └── VA-GUIDE.md         # VA workflow guide (private)
```

### URL structure

All pages use trailing-slash URLs: `https://cruzgoldlaw.com/about/`. This matches the original WordPress URL structure and preserves SEO equity (981+ existing internal references and Google's indexed URLs).

Asset paths are root-relative (`/css/foo.css`, `/images/logo.webp`) so they work from any directory depth.

Canonical and og:url tags use absolute production URLs (`https://cruzgoldlaw.com/...`).

---

## Adding new pages

1. `cp .build-sources/_content/example-blog-post.html .build-sources/_content/your-slug.html`
2. Fill in the metadata block at the top (TITLE, DESCRIPTION, CANONICAL, CSS).
3. Write page content below the metadata comment.
4. Run: `npm run build:page .build-sources/_content/your-slug.html`
5. The assembled page appears at `your-slug/index.html` — commit and push.
6. Add the URL to `sitemap.xml`.

> **Heads up:** the `build-page.mjs` script may need updating to output `your-slug/index.html` instead of `your-slug.html` (legacy behavior). Verify before relying on it.

---

## Deployment

Cloudflare Pages auto-deploys every push to `master`:

- **Build command:** *(none — static files)*
- **Build output directory:** `/` (repo root)
- **Production branch:** `master`

Custom domains:
- `cruzgoldlaw.com` (apex, canonical)
- `www.cruzgoldlaw.com` (auto-redirects to apex via Cloudflare Pages)

### First-time deployment checklist

1. Push this branch to GitHub.
2. In Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**.
3. Select repo `Mbamin/cruzgoldlaw-static`, branch `master` (or `feature/cloudflare-pages-migration` for staging).
4. Build command: leave blank. Build output directory: leave blank (defaults to root).
5. Deploy. You'll get a `*.pages.dev` URL — verify the site loads correctly.
6. Add custom domain `cruzgoldlaw.com` in Pages **Custom domains** tab.
7. Add custom domain `www.cruzgoldlaw.com` (Pages auto-301s www → apex).
8. Verify at `https://cruzgoldlaw.com/`.

---

## Forms

`js/form-handler.js` routes form submissions to a Cloudflare Worker (`cg-lead-proxy`) which forwards leads to the CRM. Source detection is path-based (Houston, Philadelphia, Hackensack, Ewing, `-lp` for Google Ads landing pages).

---

## Visit attribution

Every page loads `js/calendly-init.v2.js`, which also records how a visitor arrived and what they viewed, so the
CRM can show the marketing channel and page trail behind each booking.

- **In the browser.** First arrival (landing URL, outside referrer, UTMs, ad click IDs, plus how the page was opened:
  navigation type and whether the tab was fresh, which the CRM uses to read arrivals with no referrer), a later tagged arrival, the
  pages viewed (up to 50) and phone/email link clicks are kept in `localStorage` under `cg_visit_v1` for 30 days.
  Nothing is sent while the visitor only reads.
- **When they use the booking widget.** The record is POSTed to `/api/visit` (a click inside the widget, a time
  picked, and again when the booking completes). The visit id is also added to every Calendly embed URL as
  `salesforce_uuid`, which Calendly echoes in its booking webhook; that id is how the CRM joins visit to lead.
- **Booking quiz (since 2026-12-06).** Four one-tap questions come before the booking calendar: kind of case, who it
  is for, inside or outside the U.S., and how soon. Each answer is a picture tile, with an "as seen in" logo strip
  under them. Question 1 is a static card on every page, in the hero (in place of the hero photo) and in each
  booking section (in place of the calendar). An answer links to `/free-consultation/` (noindex), the one page that
  still holds the calendar: the script asks the other three questions there and then shows it. The booking is
  credited to the page where question 1 was answered (`bookingPage`, and that page's source tag as `utm_source`),
  as when the calendar sat on that page. A finished quiz is remembered for 24 hours. A visitor who answers the last question
  "More than 60 days from now" gets `/free-consultation/later/` (thanks, free guides, come back within 60 days, a
  link back to change the answer) instead of the calendar; their answers still go to the CRM (`reason: quiz_later`)
  and GA4 gets `quiz_disqualified`. The answers ride on the visit
  record (`answers`) and show on the CRM lead and in Slack. The questions, photos and logos live in `QUIZ` and
  `PRESS` in `js/calendly-init.v2.js`; the collector keeps the same answer list in `QUIZ_ANSWERS`. After changing
  question 1, run `node .build-sources/quiz-embed.mjs` to rewrite the cards on the pages (`npm test` fails when
  the lists differ or a page is out of date). Styles are in `css/cg-quiz.css`. GA4 gets `funnel_view`,
  `quiz_start`, `funnel_answer`, `quiz_complete` and `booking_opened`, each with `funnel: organic_quiz` (the first
  three also carry `placement: hero|section` on question 1). The two ad landing pages (`*-lp`), which load
  Calendly's script themselves, keep their calendars and have no quiz; `data-quiz="off"` on an embed keeps it too.
- **Casing style.** `Free Consultation` is capitalised wherever it appears, and buttons, menu links and footer links are
  in Title Case; headings and body text stay in sentence case. After adding a page or a button run
  `node .build-sources/fix-casing.mjs` (`npm test` fails when a page is out of style).
- **Office that stays with the visitor.** A visitor who arrives on a link tagged `utm_source=ewing|hackensack|houston|philadelphia`
  (the Google Business Profile links), or who views the Houston, Philadelphia or Hackensack page, books under that
  office on whatever page they book: the embed's `utm_source` is replaced and the record carries `office`
  (`{ s, via: utm|page, p }`), which the CRM checks before using. The first office wins for the 30 days.
- **`functions/api/visit.js`** (Cloudflare Pages Function) accepts same-site requests only, validates the record,
  adds city-level location from Cloudflare (`request.cf`; no IP address is read or stored) and forwards it to the
  CRM's `/api/funnel-sessions`.

The Pages project needs two settings (Settings → Variables and Secrets, for Production and Preview):

| Name | Value |
|---|---|
| `CRM_API_URL` | Base URL of the CRM backend, no path |
| `LEAD_WEBHOOK_KEY` | Secret. The same key the CRM checks on `/api/funnel-sessions` |

Until both exist the function answers 204 and forwards nothing; pages and booking are unaffected.

`_routes.json` limits Functions to `/api/*`, so ordinary page views never invoke a Function.

```
npm test        # collector unit tests (node --test)
npm run dev     # wrangler pages dev on :8788; put the two settings in .dev.vars
```

---

## Configuration files

| File | Purpose |
|---|---|
| `_headers` | Cache-Control, security headers, content types |
| `_redirects` | Legacy `.html` URL redirects, WP path blocks |
| `robots.txt` | Allow indexing, point to sitemap |
| `sitemap.xml` | XML sitemap (apex + trailing slash form) |

---

## Migration from WordPress

This repo replaced the legacy WordPress site (Hostinger, IP `89.116.192.66`) on **2026-04-28**. The migration:

- Converted 69 flat HTML files into directory/index.html structure
- Rewrote 2,719 relative asset references to root-relative paths
- Updated canonical/og:url tags to absolute production URLs
- Added `_redirects` for legacy `.html` and WordPress URLs
- See `.build-sources/migrate-to-pages.mjs` for the migration script (kept for reference).

Email infrastructure (Microsoft 365, Resend, Amazon SES) is unaffected — DNS records were preserved during the Cloudflare migration.

---

## Video assets

Large video files are versioned for reproducible deployments. Total ~19 MB. If repo size becomes a concern, move to R2 and update `src` references.
