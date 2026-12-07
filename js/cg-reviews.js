/*
 * Google rating of the Ewing office (Cruz Gold & Associates).
 *
 * The pages carry no typed-in rating or review count. Spots that can show one are marked in the HTML:
 *   [data-cg-yes]   hidden until there is a number          [data-cg-no]  shown until there is a number
 *   [data-cg-r]     gets the rating, "5.0"                  [data-cg-n]   gets the review count, "113"
 *   [data-cg-stars] gets aria-label "5.0 out of 5 stars"
 * This script asks the reviews worker once (answer kept for an hour per visitor, sessionStorage), fills those spots,
 * and only then adds AggregateRating to the business entity in the page's JSON-LD, with the same two numbers.
 * No answer, a bad answer or a slow answer: nothing changes, so there is no number and no AggregateRating.
 *
 * The worker's client slug (cruzgold-law) is in the URL below and nowhere else. min_rating=6 returns the profile's
 * rating and total without any review texts. After changing this file run
 * node .build-sources/bump-asset-version.mjs js/cg-reviews.js (README.md).
 */
(function () {
  var WORKER = 'https://google-reviews-worker.bilal-17f.workers.dev/reviews?client=cruzgold-law&min_rating=6';
  var KEY = 'cg_google_rating', HOUR = 3600000;
  var yes = document.querySelectorAll('[data-cg-yes]');
  if (!yes.length || !window.fetch) return;

  function each(sel, fn) {
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }

  function show(d) {
    var rating = Number(d && d.overall_rating), count = Number(d && d.total_reviews);
    if (!(rating >= 1 && rating <= 5) || !(count >= 1) || count % 1 !== 0) return false;
    var r = rating.toFixed(1);
    each('[data-cg-r]', function (el) { el.textContent = r; });
    each('[data-cg-n]', function (el) { el.textContent = count.toLocaleString('en-US'); });
    each('[data-cg-stars]', function (el) { el.setAttribute('aria-label', r + ' out of 5 stars'); });
    each('[data-cg-no]', function (el) { el.hidden = true; });
    each('[data-cg-yes]', function (el) { el.hidden = false; });
    each('script[type="application/ld+json"]', function (script) {
      try {
        var json = JSON.parse(script.textContent), done = false;
        var nodes = json['@graph'] || [json];
        for (var i = 0; i < nodes.length; i++) {
          if (/\/#organization$/.test(nodes[i]['@id'] || '')) {
            nodes[i].aggregateRating = { '@type': 'AggregateRating', ratingValue: Number(r), reviewCount: count, bestRating: 5 };
            done = true;
          }
        }
        if (done) script.textContent = JSON.stringify(json);
      } catch (e) {}
    });
    return true;
  }

  try {
    var saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && Date.now() - saved.t < HOUR && show(saved)) return;
  } catch (e) {}

  var ctl = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 6000);
  fetch(WORKER, { credentials: 'omit', signal: ctl ? ctl.signal : undefined })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (d) {
      clearTimeout(timer);
      if (!show(d)) return;
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), overall_rating: d.overall_rating, total_reviews: d.total_reviews }));
      } catch (e) {}
    })
    .catch(function () {});
})();
