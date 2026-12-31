(function () {
  'use strict';
  var d = document, CE = window.CE || { units: [], plans: [] };
  var $ = function (s, r) { return (r || d).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  // A lead that scored 5 or more: lead_medium (5 to 7) or lead_high (8 to 10), counted apart in Google Ads.
  function qualified(kind, q) { if (q === 'high' || q === 'medium') track('lead_' + q, { lead_kind: kind }); }
  function track(event, data) {
    try { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: event }, data || {})); } catch (e) {}
    try { if (window.gtag) window.gtag('event', event, data || {}); } catch (e) {} // straight to our own GA4 property
  }
  function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  d.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('[data-text]'); if (a) track('text_click', { page: location.pathname }); });
  var t0 = Date.now(); // forms report how long the page was open, which helps sort people from bots

  /* visit: where this visitor came from and what they looked at. Sent only with a lead, for the sales team. */
  var visit = (function () {
    var now = Date.now(), v = {}, ss = {};
    try { v = JSON.parse(localStorage.getItem('ce_visit') || '{}') || {}; } catch (e) {}
    try { ss = JSON.parse(sessionStorage.getItem('ce_sess') || '{}') || {}; } catch (e) {}
    var q = new URLSearchParams(location.search);
    var ref = d.referrer && d.referrer.indexOf(location.host) < 0 ? d.referrer.slice(0, 200) : '';
    var src = { ref: ref, land: location.pathname, at: now };
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid'].forEach(function (k) { var x = q.get(k); if (x) src[k] = x.slice(0, 100); });
    if (!v.first || now - v.first > 90 * 864e5) v = { first: now, visits: 0, src: src };
    if (!ss.start) { ss = { start: now, pages: [] }; v.visits = (v.visits || 0) + 1; v.last = src; }
    else if (ref || src.utm_source || src.gclid) v.last = src;
    ss.pages.push([location.pathname, now]); if (ss.pages.length > 40) ss.pages = ss.pages.slice(-40);
    function save() { try { localStorage.setItem('ce_visit', JSON.stringify(v)); sessionStorage.setItem('ce_sess', JSON.stringify(ss)); } catch (e) {} }
    save();
    return {
      note: function (label) { ss.pages.push([label, Date.now()]); if (ss.pages.length > 40) ss.pages = ss.pages.slice(-40); save(); },
      data: function () { return { first: v.first, visits: v.visits, src: v.src, last: v.last, start: ss.start, now: Date.now(), pages: ss.pages }; }
    };
  })();

  /* header */
  var header = $('[data-header]');
  function onScroll() { if (header) header.classList.toggle('solid', window.scrollY > 40); d.body.classList.toggle('scrolled', window.scrollY > 380); }
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
  var toggle = $('[data-menu-toggle]'), menu = $('#mobile-menu');
  if (toggle && menu) toggle.addEventListener('click', function () {
    var open = menu.hidden; menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open));
    d.body.classList.toggle('menu-open', open); d.body.style.overflow = open ? 'hidden' : '';
  });

  /* reveal on scroll */
  if (!reduce && 'IntersectionObserver' in window) {
    d.documentElement.classList.add('js-reveal');
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach(function (el) { io.observe(el); });
  }

  /* hero slideshow */
  var hero = $('[data-hero]');
  if (hero && !reduce) {
    var slides = $$('img', hero), cur = 0;
    slides.forEach(function (s) { s.loading = 'eager'; });
    setInterval(function () {
      var out = slides[cur]; out.classList.add('off'); out.classList.remove('on');
      setTimeout(function () { out.classList.remove('off'); }, 1300); // reset only once it is invisible
      cur = (cur + 1) % slides.length; slides[cur].classList.add('on');
    }, 5500);
  }

  /* dialogs */
  function openDialog(dlg) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  function closeDialog(dlg) { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); }
  $$('dialog').forEach(function (dlg) {
    dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('[data-close]')) closeDialog(dlg); });
  });

  /* lead forms */
  var COPY = {
    pricing: { eyebrow: 'Pricing', title: 'Request pricing', sub: 'Tell us where to reach you and the sales team will reply with current pricing.', button: 'Send request' },
    tour: { eyebrow: 'Private tour', title: 'Schedule a tour', sub: 'Leave your details and the sales team will confirm a time with you.', button: 'Request my tour' },
    plan: { eyebrow: 'Floor plan', title: 'Get the plan PDF', sub: 'Tell us where to reach you and the download opens right away.', button: 'Download the PDF' },
    brochure: { eyebrow: 'Brochure', title: 'Get the brochure', sub: 'Tell us where to reach you and the download opens right away.', button: 'Download the brochure' },
    retail: { eyebrow: 'Retail space', title: 'Ask about retail space', sub: 'Three ground floor retail spaces are offered. Leave your details and we will follow up.', button: 'Send request' }
  };
  var modal = $('#lead-modal');
  function openLead(o) {
    if (!modal) return;
    var form = $('form', modal), c = COPY[o.kind] || COPY.pricing, title = c.title;
    if (o.unit) title = (o.kind === 'tour' ? 'Tour residence ' : 'Pricing for residence ') + o.unit;
    else if (o.plan && o.kind === 'plan') title = o.plan + ' PDF';
    else if (o.plan && o.kind === 'tour') title = 'Tour ' + o.plan;
    $('[data-lead-eyebrow]', form).textContent = c.eyebrow;
    $('[data-lead-title]', form).textContent = title;
    $('[data-lead-sub]', form).textContent = c.sub;
    $('[data-submit]', form).textContent = c.button;
    form.kind.value = o.kind || 'pricing'; form.unit.value = o.unit || ''; form.plan.value = o.plan || '';
    form.dataset.download = o.download || '';
    $('[data-form-body]', form).hidden = false; $('[data-form-done]', form).hidden = true;
    // returning visitors who already shared their details go straight to the file
    if (o.download && store('ce_lead')) { showDone(form, true); }
    openDialog(modal);
    track('lead_open', { lead_kind: form.kind.value, unit: o.unit || '', plan: o.plan || '' });
  }
  d.addEventListener('click', function (e) {
    var t = e.target.closest('[data-inquire]');
    if (t) { e.preventDefault(); var u = $('#unit-modal'); if (u && u.open) closeDialog(u); openLead({ kind: t.dataset.kind, unit: t.dataset.unit, plan: t.dataset.plan, download: t.dataset.download }); }
  });
  function showDone(form, returning) {
    var dl = form.dataset.download || (form.closest('[data-download]') || {}).dataset && form.closest('[data-download]').dataset.download;
    $('[data-form-body]', form).hidden = true;
    var done = $('[data-form-done]', form); done.hidden = false;
    var link = $('[data-download-link]', done), txt = $('[data-done-text]', done);
    if (dl) { link.href = dl; link.hidden = false; txt.textContent = returning ? 'Welcome back. Your download is ready.' : 'Your download is ready. The sales team will also follow up with you.'; }
    else {
      link.hidden = true;
      var k = form.kind ? form.kind.value : '';
      txt.textContent = k === 'tour' ? 'We got your tour request. The sales team will reach out shortly to confirm a time.'
        : k === 'pricing' ? 'We got your request. The sales team will send pricing shortly.'
        : 'The sales team will be in touch shortly.';
    }
  }
  $$('[data-lead-form]').forEach(function (form) {
    form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('[data-error]', form), btn = $('[data-submit]', form), ok = true;
      $$('input[required]', form).forEach(function (i) {
        var bad = !i.value.trim() || (i.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.value.trim()));
        i.classList.toggle('bad', bad); if (bad) ok = false;
      });
      if (!ok) { err.textContent = 'Please add your name and a valid email.'; err.hidden = false; return; }
      err.hidden = true;
      var data = {}; new FormData(form).forEach(function (v, k) { data[k] = v; });
      data.url = location.href; data.referrer = d.referrer || ''; data.js = 1; data.elapsed = Date.now() - t0; data.visit = visit.data();
      var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
      fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error('bad'); e.say = r.status === 400 && j.error; throw e; } return j; }); })
        .then(function (j) { store('ce_lead', '1'); track('lead_submit', { lead_kind: data.kind, unit: data.unit || '', plan: data.plan || '' }); if (j) qualified(data.kind, j.q); showDone(form, false); })
        .catch(function (e) { err.textContent = e.say || 'Sorry, that did not go through. Please try again or call ' + CE.phone + '.'; err.hidden = false; })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    });
  });

  /* 3D tour */
  d.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tour]'); if (!t) return;
    var dlg = $('#tour-modal'); if (!dlg || window.innerWidth < 700) { t.target = '_blank'; t.rel = 'noopener'; return; }
    e.preventDefault();
    $('[data-tour-frame]', dlg).innerHTML = '<iframe src="' + CE.tour + '" allow="xr-spatial-tracking; gyroscope; accelerometer; fullscreen" allowfullscreen title="Coastal Edge 3D tour"></iframe>';
    openDialog(dlg); track('tour_open');
    dlg.addEventListener('close', function () { $('[data-tour-frame]', dlg).innerHTML = ''; }, { once: true });
  });

  /* lightbox */
  var lb = $('#lightbox'), lbItems = [], lbIdx = 0;
  function lbShow(i) { lbIdx = (i + lbItems.length) % lbItems.length; var a = lbItems[lbIdx]; $('[data-lb-img]', lb).src = a.href; $('[data-lb-img]', lb).alt = a.dataset.caption || ''; $('[data-lb-cap]', lb).textContent = a.dataset.caption || ''; }
  d.addEventListener('click', function (e) {
    var a = e.target.closest('[data-gallery] a'); if (!a || !lb) return;
    e.preventDefault();
    lbItems = $$('a', a.closest('[data-gallery]')).filter(function (x) { return !x.hidden; });
    lbShow(lbItems.indexOf(a)); openDialog(lb);
  });
  if (lb) {
    $('[data-lb-prev]', lb).addEventListener('click', function () { lbShow(lbIdx - 1); });
    $('[data-lb-next]', lb).addEventListener('click', function () { lbShow(lbIdx + 1); });
    lb.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') lbShow(lbIdx - 1); if (e.key === 'ArrowRight') lbShow(lbIdx + 1); });
  }

  /* chip filters */
  function chipGroup(root, attr, cb) {
    $$('[' + attr + ']', root).forEach(function (b) {
      b.addEventListener('click', function () { $$('[' + attr + ']', root).forEach(function (x) { x.classList.toggle('on', x === b); }); cb(b.getAttribute(attr)); });
    });
  }
  var gf = $('[data-gallery-filters]');
  if (gf) chipGroup(gf, 'data-g', function (v) { $$('.masonry a').forEach(function (a) { a.hidden = v !== 'all' && a.dataset.cat !== v; }); });
  var pf = $('[data-plan-filters]');
  if (pf) chipGroup(pf, 'data-p-beds', function (v) { $$('[data-plan-grid] .plan-card').forEach(function (c) { c.hidden = v !== 'all' && c.dataset.group !== v; }); });

  /* availability */
  var list = $('[data-unit-list]');
  if (list) {
    var f = { beds: 'all', floor: 'all', sold: false }, fr = $('[data-filters]');
    var apply = function () {
      var shown = 0;
      $$('.unit-row[data-status]', list).forEach(function (r) {
        var ok = (f.beds === 'all' || r.dataset.beds === f.beds) && (f.floor === 'all' || r.dataset.floor === f.floor) && (f.sold || r.dataset.status !== 'S' || r.dataset.tag === 'sold');
        r.hidden = !ok; if (ok) shown++;
      });
      $('[data-empty]', list).hidden = shown > 0;
    };
    chipGroup(fr, 'data-f-beds', function (v) { f.beds = v; apply(); });
    chipGroup(fr, 'data-f-floor', function (v) { f.floor = v; apply(); });
    $('[data-f-sold]', fr).addEventListener('change', function (e) { f.sold = e.target.checked; apply(); });
    apply();
  }
  var um = $('#unit-modal');
  if (um) d.addEventListener('click', function (e) {
    var t = e.target.closest('[data-unit-open]'), row = !t && !e.target.closest('a, button') && e.target.closest('[data-row-unit]');
    if (!t && !row) return;
    var want = t ? t.dataset.unitOpen : row.dataset.rowUnit;
    var u = CE.units.filter(function (x) { return String(x.num) === want; })[0]; if (!u) return;
    var p = CE.plans.filter(function (x) { return x.n === u.plan; })[0];
    var label = { A: 'Available', U: 'Under contract', S: 'Sold' }[u.status];
    $('[data-u-img]', um).src = '/img/plans/plan-' + p.n + '-900.webp'; $('[data-u-img]', um).alt = 'Floor plan for residence ' + u.num;
    $('[data-u-eyebrow]', um).textContent = 'Floor ' + u.floor + ' | ' + p.name;
    $('[data-u-title]', um).textContent = 'Residence ' + u.num;
    $('[data-u-pill]', um).innerHTML = '<span class="pill pill-' + u.status + '">' + label + '</span>' + (u.tag ? '<em class="flag flag-' + u.tag + '">' + (u.tag === 'new' ? 'Just listed' : 'Recently sold') + '</em>' : '');
    $('[data-u-layout]', um).textContent = p.beds_label + ', ' + p.baths_label;
    $('[data-u-sf]', um).textContent = num(p.sf) + ' sf'; $('[data-u-deck]', um).textContent = num(p.deck) + ' sf';
    $('[data-u-exp]', um).textContent = p.exposure_label;
    $('[data-u-price]', um).textContent = u.status !== 'A' ? label : (u.price ? money(u.price) : 'On request');
    var b = $('[data-u-primary]', um); b.setAttribute('data-inquire', ''); b.dataset.plan = p.name;
    if (u.status === 'A') { b.dataset.unit = u.num; b.dataset.kind = u.price ? 'tour' : 'pricing'; b.textContent = u.price ? 'Tour this home' : 'Request pricing'; }
    else { delete b.dataset.unit; b.dataset.kind = 'pricing'; b.textContent = 'Ask about similar homes'; }
    $('[data-u-planlink]', um).href = '/floor-plans/' + p.slug + '/';
    openDialog(um); track('unit_view', { unit: u.num }); visit.note('Residence ' + u.num + ' (details)');
  });

  /* chat assistant */
  var chat = $('[data-chat]');
  if (chat) {
    var panel = $('.chat-panel', chat), log = $('[data-chat-log]', chat), cform = $('[data-chat-form]', chat), chips = $('[data-chat-chips]', chat);
    var history = [], busy = false, greeted = false, asked = 0;
    try { asked = Number(sessionStorage.getItem('ce_chat_n')) || 0; } catch (e) {}
    var sid = (function () { try { var v = sessionStorage.getItem('ce_chat'); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('ce_chat', v); } return v; } catch (e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); } })();
    var esc = function (s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var rich = function (s) { // only site paths, the sales email and the sales phone become links
      return esc(s).replace(/(^|[\s(])(\/(?:availability|floor-plans|amenities|gallery|neighborhood|faq|contact|brochure)\/[a-z0-9\-\/]*)/g, '$1<a href="$2">$2</a>')
        .split(CE.email).join('<a href="mailto:' + CE.email + '">' + CE.email + '</a>')
        .split(CE.phone).join('<a href="tel:' + CE.tel + '">' + CE.phone + '</a>');
    };
    var add = function (role, text, cls) { var m = d.createElement('div'); m.className = 'msg ' + (role === 'user' ? 'me' : 'bot') + (cls ? ' ' + cls : ''); m.innerHTML = role === 'user' ? esc(text) : rich(text); log.appendChild(m); log.scrollTop = log.scrollHeight; return m; };
    var setOpen = function (open) {
      panel.hidden = !open; chat.classList.toggle('open', open);
      $$('[data-chat-toggle]', chat).forEach(function (b) { b.setAttribute('aria-expanded', String(open)); });
      if (open && !greeted) { greeted = true; add('assistant', 'Hi, I am the Coastal Edge assistant. Ask me about floor plans, availability, amenities or booking a tour.'); track('chat_open'); }
      if (open && window.innerWidth > 900) cform.q.focus();
    };
    $$('[data-chat-toggle]', chat).forEach(function (b) { b.addEventListener('click', function () { setOpen(panel.hidden); }); });
    d.addEventListener('click', function (e) { if (e.target.closest('[data-chat-open]')) { e.preventDefault(); setOpen(true); } });
    var send = function (text) {
      text = (text || '').trim(); if (!text || busy) return;
      busy = true; asked++; try { sessionStorage.setItem('ce_chat_n', asked); } catch (e) {} chips.hidden = true; add('user', text); history.push({ role: 'user', content: text });
      var wait = add('assistant', 'Typing', 'typing');
      fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-12), page: location.pathname, session: sid, n: asked, visit: visit.data(), js: 1, elapsed: Date.now() - t0 }) })
        .then(function (r) { if (!r.ok) throw new Error('bad'); return r.json(); })
        .then(function (j) { wait.remove(); add('assistant', j.reply); history.push({ role: 'assistant', content: j.reply }); if (j.lead_saved) { store('ce_lead', '1'); track('lead_submit', { lead_kind: 'chat' }); qualified('chat', j.q); } })
        .catch(function () { wait.remove(); history.pop(); add('assistant', 'Sorry, I cannot answer right now. Please call ' + CE.phone + ' or use the form at /contact/ and the sales team will help you.'); })
        .then(function () { busy = false; });
    };
    cform.addEventListener('submit', function (e) { e.preventDefault(); var v = cform.q.value; cform.q.value = ''; send(v); });
    $$('button', chips).forEach(function (b) { b.addEventListener('click', function () { send(b.textContent); }); });
    if (/[?&]chat=1/.test(location.search)) setOpen(true);
  }
  /* home page video: load only when someone taps play */
  $$('[data-video]').forEach(function (box) {
    var btn = box.querySelector('.video-poster');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var v = document.createElement('video');
      v.src = '/video/coastal-edge.mp4'; v.controls = true; v.autoplay = true; v.playsInline = true;
      v.setAttribute('playsinline', '');
      box.innerHTML = ''; box.appendChild(v);
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      track('video_play', { video: 'coastal-edge' });
      v.addEventListener('ended', function () { track('video_complete', { video: 'coastal-edge' }); });
    });
  });
})();
