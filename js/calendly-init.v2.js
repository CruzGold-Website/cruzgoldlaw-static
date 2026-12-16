/* Cached for 7 days. After any change to this file run: node .build-sources/bump-asset-version.mjs js/calendly-init.v2.js
   (gives it a new ?v= on every page that links it; see README.md). */
/**
 * Calendly inline-embed helper for cruzgoldlaw.com
 *
 * Loading (since 2026-10-03, speed PR): pages no longer put Calendly's widget.js and
 * widget.css in <head>. This script requests them after the window `load` event, once an
 * embed is within 600px of the screen. The booking iframe pulls several MB (Calendly app,
 * Stripe, reCAPTCHA, analytics) that used to compete with the page's own first render.
 * widget.js then auto-initialises every `.calendly-inline-widget[data-url]` as before, so
 * data-url (utm_source) and data-source are read exactly as they were.
 * A page that still loads widget.js in its own <head> (the ad landing pages) keeps the old
 * behaviour: nothing is injected, only the fallback timers are armed.
 *
 * What this script also handles:
 *
 *   1. GA4 `book_consultation` event: fires when Calendly emits a
 *      `calendly.event_scheduled` postMessage from inside the booking iframe.
 *
 *   2. Soft fallback CTA: if the widget hasn't rendered an <iframe> within
 *      15s of widget.js being requested (e.g. corporate firewall blocks
 *      assets.calendly.com, or the client lost connectivity mid-load), replace
 *      the empty embed shell with a phone/email/new-tab fallback so visitors
 *      can still convert.
 *
 *   3. Booking quiz (since 2026-12-06): four one-tap questions (kind of case,
 *      who it is for, inside or outside the U.S., how soon) come before the
 *      calendar. Question 1 is a static card in each page's hero and booking
 *      section (written by .build-sources/quiz-embed.mjs); an answer links to
 *      /free-consultation/, the only page that still holds a calendar, where
 *      this script asks the other three and then shows it. The booking is
 *      credited to the page where question 1 was answered. The answers travel
 *      to the CRM with the visit record; Calendly still collects name, email
 *      and phone. A finished quiz is remembered for 24 hours. Pages that load
 *      widget.js in their own <head> (the ad landing pages) keep their
 *      calendars and have no quiz; neither has an embed marked
 *      data-quiz="off". See "Booking quiz" below.
 *
 *   4. Office that stays with the visitor (since 2026-12-06): a visitor who
 *      arrived from an office's Google Business Profile link (utm_source=houston
 *      etc.) or who viewed the Houston, Philadelphia or Hackensack page books
 *      under that office on whatever page they book. See noteOffice().
 *
 * Loaded with `defer` so it runs after the DOM is parsed but doesn't block.
 */
(function () {
  'use strict';

  var WIDGET_JS = 'https://assets.calendly.com/assets/external/widget.js';
  var WIDGET_CSS = 'https://assets.calendly.com/assets/external/widget.css';
  var LAZY_MARGIN = '600px 0px';
  var LOAD_EVENT_MAX_WAIT_MS = 5000;
  var FALLBACK_PHONE = '(609) 924-8500';
  var FALLBACK_PHONE_HREF = 'tel:+16099248500';
  var FALLBACK_EMAIL = 'info@cruzgoldlaw.com';
  var FALLBACK_EMAIL_HREF = 'mailto:info@cruzgoldlaw.com';
  // Generic landing if data-url is missing for any reason — should never
  // happen with a build-time transformer but keeps the fallback link safe.
  var FALLBACK_BASE_URL = 'https://calendly.com/zgold-cruzgoldlaw/free-immigration-consult-organic';
  var FALLBACK_TIMEOUT_MS = 15000;

  // ── Visit attribution (first-party, since 2026-11-24) ─────────────────────
  // Every page records, in this browser's localStorage only: how the visitor
  // first arrived (landing URL, outside referrer, UTMs, ad click IDs) and the
  // pages they viewed. Nothing leaves the browser until the visitor engages
  // with the booking widget; then the record is POSTed to /api/visit (the
  // Pages Function in functions/api/visit.js), which adds city-level location
  // and forwards it to the CRM. The same visit id rides on the Calendly embed
  // URL as `salesforce_uuid`, which Calendly echoes in its booking webhook, so
  // the CRM can attach the visit to the lead. See README.md "Visit attribution".
  var VISIT_KEY = 'cg_visit_v1';
  var VISIT_ENDPOINT = '/api/visit';
  var VISIT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // a new first touch after 30 days
  var VISIT_MAX_PAGES = 50;
  var VISIT_MAX_EVENTS = 20;
  var VISIT_RESEND_MS = 5000;
  var UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  var CLICK_ID_PARAMS = ['gclid', 'gbraid', 'wbraid', 'dclid', 'gclsrc', 'fbclid', 'msclkid'];

  var OFFICE_SOURCES = ['ewing', 'hackensack', 'houston', 'philadelphia'];

  // ── Booking quiz ──────────────────────────────────────────────────────────
  // `key` is the field name the CRM stores (functions/api/visit.js keeps the
  // same list). The option text is what staff read on the lead, so a change
  // here changes what they see from then on.
  var QUIZ_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  var QUIZ = [
    { key: 'caseType', q: 'What kind of immigration help are you looking for?',
      options: ['Family or marriage visa', 'Work visa', 'Green card or citizenship', 'Something else'],
      images: ['/images/quiz/family.webp', '/images/quiz/work.webp', '/images/quiz/citizenship.webp', '/images/quiz/other.webp'] },
    { key: 'applicant', q: 'Who is the case for?',
      options: ['Me', 'My spouse or fiancé(e)', 'Another family member', 'An employee or my business'],
      images: ['/images/quiz/me.webp', '/images/quiz/spouse.webp', '/images/quiz/relative.webp', '/images/quiz/employer.webp'] },
    { key: 'country', q: 'Where is that person living right now?', qSelf: 'Where are you living right now?',
      options: ['Inside the United States', 'Outside the United States'],
      images: ['/images/quiz/inside-us.webp', '/images/quiz/outside-us.webp'] },
    { key: 'hireTimeline', q: 'How soon do you want to get started?',
      options: ['As soon as possible', 'Within 30 days', 'Within 60 days', 'More than 60 days from now'],
      icons: ['bolt', 'month', 'months', 'search'] }
  ];
  // Bar width per question, then the calendar. Starts above zero on purpose.
  var QUIZ_PROGRESS = [12, 34, 56, 78];
  // Line icons for the answers that have no photo (24px grid, drawn in the tile's gold).
  var QUIZ_ICONS = {
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    month: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M9 16l2 2 4-4"/>',
    months: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>'
  };
  // "As seen in" strip under the answers: [name, file, width, height].
  var PRESS = [
    ['AP News', 'ap-news.svg', 25, 30],
    ['Yahoo', 'yahoo.svg', 72, 20],
    ['Benzinga', 'benzinga.svg', 110, 15],
    ['MSN', 'msn.svg', 56, 22],
    ['The Globe and Mail', 'globe-and-mail.svg', 140, 16],
    ['Barchart', 'barchart.svg', 94, 18]
  ];
  // Question 1 sits on every page (hero and booking section) as a static card;
  // an answer there carries the visitor to this page for the other questions
  // and the calendar. The card markup is written by .build-sources/quiz-embed.mjs.
  var FUNNEL_PATH = '/free-consultation/';
  // Consultations are for people ready to start within 60 days. This answer to the last
  // question shows the "come back later" page instead of the calendar.
  var LATER_ANSWER = 'More than 60 days from now';
  var LATER_PATH = '/free-consultation/later/';
  var PAGE_SOURCES = ['website', 'ewing', 'hackensack', 'houston', 'philadelphia'];

  var visit = null;
  var visitLastSent = 0;
  var embeds = [];   // { el, card, gated, inited }
  var quizMemory = { a: {}, done: null }; // used only when the visit record is unavailable

  function newVisitId() {
    var c = window.crypto;
    if (c && typeof c.randomUUID === 'function') return 'web_' + c.randomUUID();
    var hex = '';
    for (var i = 0; i < 32; i++) {
      var n = c && c.getRandomValues ? c.getRandomValues(new Uint8Array(1))[0] & 15 : Math.floor(Math.random() * 16);
      hex += n.toString(16);
      if (i === 7 || i === 11 || i === 15 || i === 19) hex += '-';
    }
    return 'web_' + hex;
  }

  // How this page view arrived: URL, outside referrer, UTMs and ad click IDs.
  function readTouch() {
    var touch = {
      url: (window.location.pathname + window.location.search).slice(0, 500),
      referrer: '',
      at: new Date().toISOString(),
      utm: {},
      ids: {},
      tagged: false
    };
    try {
      if (document.referrer && new URL(document.referrer).hostname !== window.location.hostname) {
        touch.referrer = document.referrer.slice(0, 500);
      }
    } catch (e) { /* malformed referrer */ }
    try {
      var params = new URLSearchParams(window.location.search);
      var i, value;
      for (i = 0; i < UTM_PARAMS.length; i++) {
        value = params.get(UTM_PARAMS[i]);
        if (value) { touch.utm[UTM_PARAMS[i]] = value.slice(0, 200); touch.tagged = true; }
      }
      for (i = 0; i < CLICK_ID_PARAMS.length; i++) {
        value = params.get(CLICK_ID_PARAMS[i]);
        if (value) { touch.ids[CLICK_ID_PARAMS[i]] = value.slice(0, 300); touch.tagged = true; }
      }
    } catch (e) { /* no URLSearchParams */ }
    // Two hints for arrivals with no referrer: how the page was opened
    // (navigate / reload / back_forward) and whether the tab had any history
    // (1 = a fresh tab, as when a link is opened from another app).
    try {
      var entries = window.performance && window.performance.getEntriesByType
        ? window.performance.getEntriesByType('navigation') : [];
      if (entries.length && entries[0].type) touch.nav = String(entries[0].type).slice(0, 20);
      if (window.history && window.history.length) touch.hist = Math.min(window.history.length, 99);
    } catch (e) { /* older browser */ }
    return touch;
  }

  function saveVisit() {
    try { window.localStorage.setItem(VISIT_KEY, JSON.stringify(visit)); } catch (e) { /* private mode */ }
  }

  function startVisit() {
    var touch = readTouch();
    var stored = null;
    try { stored = JSON.parse(window.localStorage.getItem(VISIT_KEY) || 'null'); } catch (e) { stored = null; }
    var fresh = stored && stored.id && stored.first && stored.first.at &&
      Date.now() - Date.parse(stored.first.at) < VISIT_MAX_AGE_MS;
    if (fresh) {
      visit = stored;
      if (!visit.pages) visit.pages = [];
      if (!visit.events) visit.events = [];
      // A later arrival from an ad, a tagged link or another site is kept as
      // the last touch; the first touch is never replaced.
      if (touch.tagged || touch.referrer) visit.last = touch;
    } else {
      visit = { id: newVisitId(), first: touch, last: null, pages: [], events: [], views: 0 };
    }
    var path = window.location.pathname;
    var previous = visit.pages[visit.pages.length - 1];
    if (!previous || previous.p !== path) {
      visit.pages.push({ p: path.slice(0, 200), t: Date.now() });
      visit.views = (visit.views || 0) + 1;
      // Keep the landing page plus the most recent pages.
      if (visit.pages.length > VISIT_MAX_PAGES) visit.pages.splice(1, visit.pages.length - VISIT_MAX_PAGES);
    }
    noteOffice(touch);
    saveVisit();
  }

  // Pages that belong to one office only. The New Jersey pages are left out:
  // they do not say whether the visitor is nearer Ewing or Hackensack, and the
  // CRM settles that from the visitor's location.
  function officeOfPath(path) {
    var p = String(path || '').toLowerCase();
    if (p.indexOf('houston') !== -1) return 'houston';
    if (p.indexOf('philadelphia') !== -1) return 'philadelphia';
    if (p.indexOf('hackensack') !== -1) return 'hackensack';
    return null;
  }

  var GBP_SOURCE = /^(gbp|gmb|google[-_ ]?(my[-_ ]?)?business|google[-_ ]?maps|business[-_ ]?profile)$/;

  function officeOfTouch(touch) {
    var utm = touch && touch.utm;
    if (!utm) return null;
    var source = utm.utm_source ? String(utm.utm_source).toLowerCase() : '';
    if (OFFICE_SOURCES.indexOf(source) !== -1) return source;
    // Google Business Profile links carry utm_source=gbp & utm_campaign=<office> (or utm_content=<office>).
    if (GBP_SOURCE.test(source)) {
      var campaign = utm.utm_campaign ? String(utm.utm_campaign).toLowerCase() : '';
      if (OFFICE_SOURCES.indexOf(campaign) !== -1) return campaign;
      var content = utm.utm_content ? String(utm.utm_content).toLowerCase() : '';
      if (OFFICE_SOURCES.indexOf(content) !== -1) return content;
      for (var i = 0; i < OFFICE_SOURCES.length; i++) {
        if (campaign.indexOf(OFFICE_SOURCES[i]) !== -1 || content.indexOf(OFFICE_SOURCES[i]) !== -1) {
          return OFFICE_SOURCES[i];
        }
      }
    }
    return null;
  }

  // The first office this visitor showed an interest in stays with them for
  // the life of the visit record (30 days): an office named in the link they
  // arrived on (the Google Business Profile links carry utm_source=<office>),
  // otherwise the first office page they viewed. A booking made later on any
  // other page is then tagged with that office, not with the page's default.
  function noteOffice(touch) {
    if (!visit || visit.office) return;
    var source = officeOfTouch(visit.first) || officeOfTouch(touch);
    if (source) { visit.office = { s: source, via: 'utm' }; return; }
    for (var i = 0; i < visit.pages.length; i++) {
      source = officeOfPath(visit.pages[i].p);
      if (source) { visit.office = { s: source, via: 'page', p: visit.pages[i].p }; return; }
    }
  }

  // The source tag a booking on this embed carries: the visitor's office when
  // they have one, otherwise the page's own tag.
  function sourceFor(el) {
    if (visit && visit.office && OFFICE_SOURCES.indexOf(visit.office.s) !== -1) return visit.office.s;
    var entry = quizEntry();
    if (entry) return entry.s;
    return el ? el.getAttribute('data-source') : null;
  }

  function onFunnelPage() {
    return window.location.pathname.indexOf(FUNNEL_PATH) === 0;
  }

  // On the quiz page: the page where the visitor answered question 1, and
  // that page's source tag. The booking is credited to that page, exactly as
  // when the calendar sat on it. Null on every other page.
  function quizEntry() {
    if (!onFunnelPage() || !visit || !visit.quiz) return null;
    var entry = visit.quiz.entry;
    if (!entry || typeof entry.p !== 'string' || entry.p.charAt(0) !== '/' || entry.p.charAt(1) === '/') return null;
    if (PAGE_SOURCES.indexOf(entry.s) === -1) return null;
    // Sanitize pre-Dec-16 30-day cached localStorage where generic service pages carried data-source="ewing"
    if (entry.s === 'ewing' && entry.p.toLowerCase().indexOf('ewing') === -1) {
      entry.s = 'website';
    }
    return entry;
  }

  function bookingPagePath() {
    var entry = quizEntry();
    return entry ? entry.p : window.location.pathname;
  }

  // The element that carries this page's source tag: its calendar, or its
  // question-1 card.
  function sourceEl() {
    return embeds.length ? embeds[0].el : document.querySelector('[data-cgq-entry]');
  }

  // Put the visit id and the visitor's office on each embed's Calendly URL
  // before widget.js reads it.
  function tagWidgets() {
    if (!visit) return;
    for (var i = 0; i < embeds.length; i++) {
      var el = embeds[i].el;
      var url = el.getAttribute('data-url');
      if (!url) continue;
      var source = sourceFor(el);
      if (source && PAGE_SOURCES.indexOf(source) !== -1) {
        url = /[?&]utm_source=/.test(url)
          ? url.replace(/([?&]utm_source=)[^&]*/, '$1' + encodeURIComponent(source))
          : url + (url.indexOf('?') === -1 ? '?' : '&') + 'utm_source=' + encodeURIComponent(source);
      }
      if (url.indexOf('salesforce_uuid=') === -1) {
        url += (url.indexOf('?') === -1 ? '?' : '&') + 'salesforce_uuid=' + encodeURIComponent(visit.id);
      }
      el.setAttribute('data-url', url);
    }
  }

  // Send the visit record to our own domain. `reason` says what the visitor did.
  function sendVisit(reason) {
    if (!visit) return;
    try {
      var now = Date.now();
      if (reason !== 'booked' && now - visitLastSent < VISIT_RESEND_MS) return;
      visitLastSent = now;
      var body = JSON.stringify({
        sessionId: visit.id,
        reason: reason,
        bookingPage: bookingPagePath(),
        pageSource: sourceFor(sourceEl()),
        office: visit.office || null,
        answers: quizState().a,
        first: visit.first,
        last: visit.last || null,
        pages: visit.pages,
        events: visit.events,
        views: visit.views || visit.pages.length
      });
      if (navigator.sendBeacon &&
          navigator.sendBeacon(VISIT_ENDPOINT, new Blob([body], { type: 'application/json' }))) return;
      if (window.fetch) {
        window.fetch(VISIT_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          keepalive: true,
          credentials: 'omit'
        }).catch(function () { /* tracking must never surface an error */ });
      }
    } catch (e) { /* tracking must never break booking */ }
  }

  function trackContactClicks(e) {
    if (!visit || !e.target || !e.target.closest) return;
    var link = e.target.closest('a[href]');
    if (!link) return;
    var href = link.getAttribute('href') || '';
    var kind = href.indexOf('tel:') === 0 ? 'call_click' : href.indexOf('mailto:') === 0 ? 'email_click' : null;
    if (kind) {
      visit.events.push({ e: kind, v: href.slice(0, 60), p: window.location.pathname.slice(0, 200), t: Date.now() });
      if (visit.events.length > VISIT_MAX_EVENTS) visit.events.shift();
      saveVisit();
    } else if (href.indexOf('calendly.com/') !== -1) {
      sendVisit('scheduler_link'); // fallback "open the scheduler in a new tab" link
    }
  }

  // A click inside the booking iframe moves focus into it: the earliest sign
  // the visitor is booking. Sending now gets the record to the CRM well before
  // Calendly's webhook.
  function trackWidgetFocus() {
    var active = document.activeElement;
    if (active && active.tagName === 'IFRAME' && (active.src || '').indexOf('calendly.com') !== -1) {
      sendVisit('widget_focus');
    }
  }

  function showFallbackFor(el) {
    // Don't replace if widget.js managed to inject its iframe in the meantime.
    if (el.querySelector('iframe')) return;
    var dataUrl = el.getAttribute('data-url') || FALLBACK_BASE_URL;
    el.innerHTML =
      '<div style="padding:2rem;text-align:center;background:#f5f5f5;border-radius:8px;">' +
      '<h3 style="margin-top:0;">Schedule Your Free Consultation</h3>' +
      '<p>Our online scheduler is taking a moment to load. You can also reach us directly:</p>' +
      '<p style="margin:1rem 0;"><strong>Call:</strong> <a href="' + FALLBACK_PHONE_HREF + '">' + FALLBACK_PHONE + '</a></p>' +
      '<p style="margin:1rem 0;"><strong>Email:</strong> <a href="' + FALLBACK_EMAIL_HREF + '">' + FALLBACK_EMAIL + '</a></p>' +
      '<p style="margin-top:1rem;"><a href="' + dataUrl + '" target="_blank" rel="noopener">Or open the scheduler in a new tab →</a></p>' +
      '</div>';
  }

  // The fallback clock for one embed starts when its calendar is asked for,
  // never while the embed is still behind the quiz.
  function armFallback(embed) {
    if (embed.armed) return;
    embed.armed = true;
    setTimeout(function () { showFallbackFor(embed.el); }, FALLBACK_TIMEOUT_MS);
  }

  // Ask for Calendly's script and stylesheet. On load, widget.js fills every
  // element that carries the class `calendly-inline-widget` at that moment.
  var requested = false;
  function requestCalendly() {
    if (requested) return;
    requested = true;
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = WIDGET_CSS;
    document.head.appendChild(css);
    var js = document.createElement('script');
    js.src = WIDGET_JS;
    js.async = true;
    js.onload = function () {
      var waiting = onCalendly;
      onCalendly = [];
      for (var i = 0; i < waiting.length; i++) { try { waiting[i](); } catch (e) { /* booking still works on the last answer */ } }
    };
    document.head.appendChild(js);
  }

  // Load the calendar into an embed that is still behind the quiz, out of sight, so it is
  // ready the moment the last answer is in. Calendly's page takes a few seconds to load;
  // this spends those seconds while the visitor is answering instead of after.
  var onCalendly = [];
  function warmEmbed(embed) {
    if (embed.warm || embed.inited || !embed.gated) return;
    embed.warm = true;
    function fill() {
      var el = embed.el;
      var calendly = window.Calendly;
      if (!embed.gated || el.querySelector('iframe') || !calendly || typeof calendly.initInlineWidget !== 'function') return;
      el.className = embed.elClass.replace(/(^|\s)calendly-inline-widget(?=\s|$)/, ' ') + ' cgq-warm';
      el.setAttribute('aria-hidden', 'true');
      el.style.display = '';
      calendly.initInlineWidget({ url: el.getAttribute('data-url'), parentElement: el, resize: el.getAttribute('data-resize') === 'true' });
    }
    if (window.Calendly && typeof window.Calendly.initInlineWidget === 'function') { fill(); return; }
    onCalendly.push(fill);
    requestCalendly();
  }

  // Put the calendar into one embed that is not behind the quiz (any more).
  function openEmbed(embed) {
    if (embed.inited) return;
    embed.inited = true;
    var el = embed.el;
    var calendly = window.Calendly;
    if (calendly && typeof calendly.initInlineWidget === 'function') {
      // widget.js already ran (it was fetched during the quiz): fill this one by hand.
      if (!el.querySelector('iframe')) {
        calendly.initInlineWidget({
          url: el.getAttribute('data-url'),
          parentElement: el,
          resize: el.getAttribute('data-resize') === 'true'
        });
      }
    } else {
      requestCalendly();
    }
    armFallback(embed);
  }

  function openUngated() {
    for (var i = 0; i < embeds.length; i++) if (!embeds[i].gated) openEmbed(embeds[i]);
  }

  function loadWhenNear() {
    var targets = [];
    for (var i = 0; i < embeds.length; i++) if (!embeds[i].gated) targets.push(embeds[i].card || embeds[i].el);
    if (!targets.length) return;
    if (!('IntersectionObserver' in window)) { openUngated(); return; }
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) { io.disconnect(); openUngated(); return; }
      }
    }, { rootMargin: LAZY_MARGIN });
    for (var j = 0; j < targets.length; j++) io.observe(targets[j]);
  }

  // ── Booking quiz ──────────────────────────────────────────────────────────
  // The quiz is drawn in place of the calendar, in the same block of the page.
  // While an embed is behind the quiz it loses the class
  // `calendly-inline-widget`, so widget.js (fetched ahead of time, see warmEmbed)
  // leaves it alone; warmEmbed fills it out of sight until the last answer is in.

  // The card styles live in /css/cg-quiz.css, linked by every page that carries
  // a card. A page that somehow lacks the link gets it here.
  function injectQuizCss() {
    if (document.querySelector('link[href*="/css/cg-quiz.css"]')) return;
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/css/cg-quiz.css';
    document.head.appendChild(css);
  }

  function quizState() {
    if (!visit) return quizMemory;
    if (!visit.quiz || typeof visit.quiz !== 'object' || !visit.quiz.a) visit.quiz = { a: {}, done: null };
    return visit.quiz;
  }

  function quizDone() {
    var state = quizState();
    if (!state.done || !(Date.now() - Date.parse(state.done) < QUIZ_MAX_AGE_MS)) return false;
    for (var i = 0; i < QUIZ.length; i++) {
      if (QUIZ[i].options.indexOf(state.a[QUIZ[i].key]) === -1) return false;
    }
    return true;
  }

  // GA4 events, named as in the ad funnel: funnel_view, funnel_answer,
  // booking_opened. `funnel: organic_quiz` tells the two apart in reports.
  function track(name, params) {
    try {
      if (typeof window.gtag !== 'function') return;
      var data = { funnel: 'organic_quiz', page_path: window.location.pathname };
      for (var key in params) if (Object.prototype.hasOwnProperty.call(params, key)) data[key] = params[key];
      window.gtag('event', name, data);
    } catch (e) { /* tracking must never break booking */ }
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // The picture on an answer tile: a photo, or a line icon on navy.
  function tilePicture(step, i) {
    if (step.images) {
      return '<img src="' + step.images[i] + '" alt="" width="600" height="400" decoding="async">';
    }
    return '<span class="cgq-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + QUIZ_ICONS[step.icons[i]] + '</svg></span>';
  }

  // The scrolling "as seen in" logos. The list is doubled so the loop has no
  // seam; the second half is hidden from screen readers.
  function pressStrip() {
    var items = '';
    for (var half = 0; half < 2; half++) {
      for (var i = 0; i < PRESS.length; i++) {
        items += '<li' + (half ? ' aria-hidden="true"' : '') + '><img src="/images/quiz/logos/' + PRESS[i][1] +
          '" alt="' + (half ? '' : PRESS[i][0]) + '" width="' + PRESS[i][2] + '" height="' + PRESS[i][3] +
          '" loading="lazy" decoding="async"></li>';
      }
    }
    return '<div class="cgq-press"><p class="cgq-press-l">As seen in</p><div class="cgq-marq"><ul>' + items + '</ul></div></div>';
  }

  function renderStep(embed, index, focus) {
    var step = QUIZ[index];
    var state = quizState();
    var question = step.qSelf && state.a.applicant === 'Me' ? step.qSelf : step.q;
    var options = '';
    for (var i = 0; i < step.options.length; i++) {
      var pressed = state.a[step.key] === step.options[i] ? 'true' : 'false';
      options += '<button type="button" class="cgq-opt" data-option="' + i + '" aria-pressed="' + pressed + '">' +
        tilePicture(step, i) + '<span class="cgq-lab">' + step.options[i] + '</span></button>';
    }
    embed.step = index;
    embed.card.className = 'cgq';
    embed.card.innerHTML =
      '<div class="cgq-top"><span class="cgq-eye">Free Immigration Consultation</span>' +
      '<span class="cgq-count">Question ' + (index + 1) + ' of ' + QUIZ.length + '</span></div>' +
      '<div class="cgq-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
      QUIZ_PROGRESS[index] + '"><i style="width:' + QUIZ_PROGRESS[index] + '%"></i></div>' +
      '<h3 class="cgq-q" tabindex="-1">' + question + '</h3>' +
      '<div class="cgq-opts">' + options + '</div>' +
      (index > 0 ? '<div class="cgq-foot"><button type="button" class="cgq-link" data-quiz="back">&larr; Back</button></div>' : '') +
      '<p class="cgq-with"><img src="/images/quiz/zachary.webp" alt="" width="32" height="32" loading="lazy" decoding="async">Your consultation is with attorney Zachary Gold.</p>' +
      pressStrip();
    if (focus) {
      var heading = embed.card.querySelector('.cgq-q');
      if (heading) { try { heading.focus({ preventScroll: true }); } catch (e) { heading.focus(); } }
    }
  }

  // The quiz is finished (now, or earlier in this visit): show the calendar.
  function showBooking(embed, byUser) {
    embed.gated = false;
    embed.card.className = 'cgq cgq-done';
    embed.card.innerHTML =
      '<p class="cgq-last"><strong>Last step:</strong> pick a time that works for you.</p>' +
      '<button type="button" class="cgq-link" data-quiz="redo">Change my answers</button>';
    embed.el.className = embed.elClass;
    embed.el.removeAttribute('aria-hidden');
    embed.el.style.display = '';
    stageBooking(embed, true);
    if (byUser) {
      openEmbed(embed);
      try {
        embed.card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      } catch (e) { embed.card.scrollIntoView(); }
    }
  }

  // The quiz page gives the calendar more room than the questions.
  function stageBooking(embed, on) {
    var stage = embed.el.parentNode;
    if (!stage || !stage.classList || !stage.classList.contains('cgq-stage')) return;
    if (on) stage.classList.add('cgq-booking'); else stage.classList.remove('cgq-booking');
  }

  function hideBooking(embed) {
    embed.gated = true;
    stageBooking(embed, false);
    embed.el.className = embed.elClass.replace(/(^|\s)calendly-inline-widget(?=\s|$)/, ' ').replace(/^\s+|\s+$/g, '');
    embed.el.style.display = 'none';
  }

  function answerQuiz(embed, value) {
    var step = QUIZ[embed.step];
    var state = quizState();
    if (!state.started) { state.started = new Date().toISOString(); track('quiz_start', {}); }
    state.a[step.key] = value;
    state.done = null;
    track('funnel_answer', { question: step.key, answer: value, step_index: embed.step + 1 });
    if (embed.step < QUIZ.length - 1) {
      saveVisit();
      renderStep(embed, embed.step + 1, true);
      return;
    }
    if (value === LATER_ANSWER) {
      // Not booking yet: record the answers for the CRM, then show the "come back later" page.
      state.later = new Date().toISOString();
      saveVisit();
      track('quiz_disqualified', { reason: 'timeline', case_type: state.a.caseType, applicant: state.a.applicant, location: state.a.country });
      sendVisit('quiz_later');
      window.location.assign(LATER_PATH);
      return;
    }
    state.later = null;
    state.done = new Date().toISOString();
    saveVisit();
    track('quiz_complete', {
      case_type: state.a.caseType, applicant: state.a.applicant,
      location: state.a.country, timeline: state.a.hireTimeline
    });
    track('booking_opened', {});
    sendVisit('quiz_complete');
    for (var i = 0; i < embeds.length; i++) {
      if (embeds[i].card) showBooking(embeds[i], embeds[i] === embed);
    }
    for (var j = 0; j < embeds.length; j++) if (embeds[j].card) openEmbed(embeds[j]);
  }

  function onQuizClick(embed, e) {
    var target = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!target || !embed.card.contains(target)) return;
    var action = target.getAttribute('data-quiz');
    if (action === 'back') {
      if (embed.step > 0) renderStep(embed, embed.step - 1, true);
    } else if (action === 'redo') {
      var redo = quizState();
      redo.a = {};
      redo.done = null;
      saveVisit();
      track('quiz_restart', {});
      hideBooking(embed);
      renderStep(embed, 0, true);
    } else if (target.hasAttribute('data-option') && embed.gated) {
      var value = QUIZ[embed.step].options[Number(target.getAttribute('data-option'))];
      if (value) answerQuiz(embed, value);
    }
  }

  // Count one view of the quiz per page load, when half the card is on screen.
  function watchQuizView(embed) {
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          io.disconnect();
          track('funnel_view', { step: 'quiz', step_index: embed.step + 1 });
          return;
        }
      }
    }, { threshold: 0.5 });
    io.observe(embed.card);
  }

  function gateEmbed(embed) {
    if (embed.el.getAttribute('data-quiz') === 'off' || !embed.el.parentNode) return;
    injectQuizCss();
    var card = document.createElement('div');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Free Immigration Consultation: four quick questions before you pick a time');
    embed.card = card;
    embed.el.parentNode.insertBefore(card, embed.el);
    card.addEventListener('click', function (e) { onQuizClick(embed, e); });
    if (quizDone()) {
      showBooking(embed, false);
      return;
    }
    hideBooking(embed);
    // A visitor who left part-way comes back to the question they were on.
    var state = quizState();
    if (state.done) { state.a = {}; state.done = null; } // finished more than a day ago: ask again
    // Question 1 answered on another page whose record did not reach this one
    // (storage blocked): the link carries the answer as ?a=<option number>.
    if (QUIZ[0].options.indexOf(state.a[QUIZ[0].key]) === -1) {
      var carried = /[?&]a=(\d)(?:&|$)/.exec(window.location.search);
      if (carried && QUIZ[0].options[Number(carried[1])]) state.a[QUIZ[0].key] = QUIZ[0].options[Number(carried[1])];
    }
    var index = 0;
    while (index < QUIZ.length - 1 && QUIZ[index].options.indexOf(state.a[QUIZ[index].key]) !== -1) index++;
    renderStep(embed, index, false);
    watchQuizView(embed);
  }

  // ── Question 1 on every page ──────────────────────────────────────────────
  // The cards are plain links to the quiz page, so they work before this
  // script runs. A tap records the answer and the page it was given on, then
  // the link carries the visitor to the quiz page.
  function onEntryClick(card, e) {
    var link = e.target && e.target.closest ? e.target.closest('[data-option]') : null;
    if (!link || !card.contains(link)) return;
    var value = QUIZ[0].options[Number(link.getAttribute('data-option'))];
    if (!value) return;
    var source = card.getAttribute('data-source');
    var state = quizState();
    state.a = {};
    state.a[QUIZ[0].key] = value;
    state.done = null;
    state.started = new Date().toISOString();
    state.entry = {
      p: window.location.pathname.slice(0, 200),
      s: PAGE_SOURCES.indexOf(source) !== -1 ? source : 'website'
    };
    saveVisit();
    var placement = card.getAttribute('data-place') || 'section';
    track('quiz_start', { placement: placement });
    track('funnel_answer', { question: QUIZ[0].key, answer: value, step_index: 1, placement: placement });
  }

  function initEntries() {
    var cards = document.querySelectorAll('[data-cgq-entry]');
    if (!cards.length) return;
    injectQuizCss();
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('click', function (e) { onEntryClick(card, e); });
      })(cards[i]);
    }
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          io.disconnect();
          track('funnel_view', { step: 'entry', step_index: 1, placement: entries[i].target.getAttribute('data-place') || 'section' });
          return;
        }
      }
    }, { threshold: 0.5 });
    for (var j = 0; j < cards.length; j++) io.observe(cards[j]);
  }

  function init() {
    var widgets = document.querySelectorAll('.calendly-inline-widget');
    for (var i = 0; i < widgets.length; i++) {
      embeds.push({ el: widgets[i], elClass: widgets[i].className, card: null, gated: false, inited: false, armed: false, step: 0 });
    }
    try {
      startVisit();
      tagWidgets();
      document.addEventListener('click', trackContactClicks, true);
      window.addEventListener('blur', trackWidgetFocus);
    } catch (e) { visit = null; /* tracking must never break booking */ }
    try { initEntries(); } catch (e) { /* the cards are plain links and still work */ }
    if (!embeds.length) return;
    if (document.querySelector('script[src*="assets.calendly.com/assets/external/widget.js"]')) {
      // The page loads widget.js itself (ad landing pages): no quiz, old behaviour.
      for (var j = 0; j < embeds.length; j++) { embeds[j].inited = true; armFallback(embeds[j]); }
      return;
    }
    for (var k = 0; k < embeds.length; k++) {
      try {
        gateEmbed(embeds[k]);
      } catch (e) {
        // The quiz must never cost a booking: on any error show the calendar as before.
        embeds[k].gated = false;
        embeds[k].el.className = embeds[k].elClass;
        embeds[k].el.style.display = '';
        if (embeds[k].card && embeds[k].card.parentNode) embeds[k].card.parentNode.removeChild(embeds[k].card);
        embeds[k].card = null;
      }
    }
    var started = false;
    function start() {
      if (started) return;
      started = true;
      loadWhenNear();
      for (var w = 0; w < embeds.length; w++) if (embeds[w].card && embeds[w].gated) warmEmbed(embeds[w]);
    }
    if (document.readyState === 'complete') { start(); return; }
    window.addEventListener('load', start);
    setTimeout(start, LOAD_EVENT_MAX_WAIT_MS); // a slow image must not hold the booking form back
  }

  // GA4 booking event — fires once when Calendly emits a booking-completed message
  function trackBookingComplete(e) {
    if (!e || !e.data) return;
    var d = e.data;
    var isCalendly = d && typeof d === 'object' && d.event && typeof d.event === 'string' && d.event.indexOf('calendly') === 0;
    if (!isCalendly) return;
    if (d.event === 'calendly.date_and_time_selected') sendVisit('time_selected');
    if (d.event === 'calendly.event_scheduled') {
      sendVisit('booked');
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'book_consultation', {
          event_category: 'engagement',
          event_label: 'calendly_organic',
          page_path: window.location.pathname
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  window.addEventListener('message', trackBookingComplete);
})();
