// Guest registration form (/owners/guest-registration/). Posts to /api/guest. See lib/guest.js.
(function () {
  var form = document.querySelector('[data-guest-form]');
  if (!form) return;
  var $ = function (s, r) { return (r || form).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || form).querySelectorAll(s)); };
  var t0 = Date.now();
  var list = $('[data-guests]'), names = list.getAttribute('data-names') === '1';
  var MAX = parseInt(list.getAttribute('data-max'), 10) || 6; // most guests per stay (guest_max in sitedata.py)
  var clean = function (x) { return String(x).replace(/[&<>]/g, ''); };

  // One row per guest: age (and name, if names are on). Row 1 is the person who booked.
  function addRow(focus) {
    if ($$('.guest-row', list).length >= MAX) return;
    var row = document.createElement('div');
    row.className = 'guest-row';
    row.innerHTML = '<span class="g-num"></span>'
      + (names ? '<label class="field g-name"><span>Name</span><input type="text" data-g-name maxlength="100" placeholder="Full name"></label>' : '')
      + '<label class="field g-age"><span>Age</span><input type="number" min="0" max="110" inputmode="numeric" data-g-age placeholder="Age"></label>'
      + '<button type="button" class="g-del" aria-label="Take this guest off">Take off</button>';
    list.appendChild(row);
    number();
    if (focus) $(names ? '[data-g-name]' : '[data-g-age]', row).focus();
  }
  function number() {
    $$('.guest-row', list).forEach(function (r, i) {
      $('.g-num', r).textContent = i ? 'Guest ' + (i + 1) : 'Person who booked';
      $('.g-del', r).style.visibility = i === 0 ? 'hidden' : '';
    });
    update();
  }
  function update() {
    $('[data-platform-other]').hidden = form.platform.value !== 'Other';
    var a = $$('[data-g-age]', list).map(function (i) { return i.value === '' ? NaN : parseInt(i.value, 10); }).filter(function (x) { return !isNaN(x); });
    $('[data-guardian]').hidden = !a.some(function (x) { return x < 21; });
    var c21 = a.filter(function (x) { return x >= 21; }).length, c18 = a.filter(function (x) { return x >= 18 && x < 21; }).length;
    $('[data-sum]').textContent = a.length ? a.length + (a.length === 1 ? ' guest' : ' guests') + ': ' + c21 + ' age 21 or older, ' + c18 + ' age 18 to 20, ' + (a.length - c21 - c18) + ' under age 18' : '';
    var full = $$('.guest-row', list).length >= MAX;
    $('[data-add-guest]').hidden = full;
    $('[data-max-note]').hidden = !full;
  }
  list.addEventListener('click', function (e) {
    if (e.target.classList.contains('g-del')) { list.removeChild(e.target.parentNode); number(); }
  });
  $('[data-add-guest]').addEventListener('click', function () { addRow(true); });
  addRow(false);
  // Dates: no check in before today, and check out at least one day after check in.
  function iso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function dates() {
    form.checkin.min = iso(new Date(Date.now() - 86400000));
    if (form.checkin.value) {
      var next = new Date(form.checkin.value + 'T12:00:00'); next.setDate(next.getDate() + 1);
      form.checkout.min = iso(next);
      if (form.checkout.value && form.checkout.value <= form.checkin.value) form.checkout.value = '';
    }
  }
  form.checkin.addEventListener('change', dates); dates();
  // After a try to file, the list of what is missing updates as each item is fixed, and goes away when all are done.
  var tried = false;
  function showProblems() {
    $$('.bad').forEach(function (el) { el.classList.remove('bad'); });
    var bad = problems(), err = $('[data-error]');
    if (!bad.length) { err.hidden = true; return bad; }
    err.innerHTML = '<b>Still to fix (' + bad.length + '):</b><br>' + bad.map(function (b) { return b.msg; }).join('<br>');
    err.hidden = false;
    return bad;
  }
  function edited(e) { if (e.target.classList) e.target.classList.remove('bad'); update(); if (tried) showProblems(); }
  form.addEventListener('input', edited);
  form.addEventListener('change', edited);

  // Checks everything before sending and lists what is missing, in plain words.
  function problems() {
    var out = [];
    var mark = function (el, msg) { el.classList.add('bad'); out.push({ el: el, msg: msg }); };
    var box = function (n, msg) { if (!form[n].checked) mark(form[n], msg); };
    if (!form.unit.value) mark(form.unit, 'Pick the unit');
    if (!form.platform.value) mark(form.platform, 'Pick where it was booked');
    else if (form.platform.value === 'Other' && !form.platform_other.value.trim()) mark(form.platform_other, 'Say where it was booked');
    if (!form.checkin.value) mark(form.checkin, 'Add the check in date');
    if (!form.checkout.value) mark(form.checkout, 'Add the check out date');
    else if (form.checkin.value && form.checkout.value <= form.checkin.value) mark(form.checkout, 'Check out must be after check in');
    $$('.guest-row', list).forEach(function (r, i) {
      var who = i ? 'guest ' + (i + 1) : 'the person who booked';
      var nm = $('[data-g-name]', r), ag = $('[data-g-age]', r), v = parseInt(ag.value, 10);
      if (nm && !nm.value.trim()) mark(nm, 'Add the name of ' + who);
      if (ag.value === '' || isNaN(v) || v < 0 || v > 110) mark(ag, 'Add the age of ' + who);
    });
    box('names_kept', 'Confirm you have the names and ages of everyone staying');
    if (!$('[data-guardian]').hidden) box('guardian', 'Confirm everyone under 21 is with a parent or guardian');
    box('rules_posted', 'Confirm the house rules are in your listing and in the unit');
    box('no_pets', 'Confirm no pets');
    box('damage', 'Confirm you are responsible for damage, cleaning and fines');
    if (!form.owner_name.value.trim()) mark(form.owner_name, 'Add the owner or agent name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.owner_email.value.trim())) mark(form.owner_email, 'Add a valid owner or agent email');
    return out;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('[data-error]'), btn = $('[data-submit]');
    tried = true;
    var bad = showProblems();
    if (bad.length) { bad[0].el.scrollIntoView({ block: 'center' }); return; }
    err.hidden = true;
    var data = {};
    new FormData(form).forEach(function (v, k) { data[k] = v; });
    data.guests = $$('.guest-row', list).map(function (r) { var nm = $('[data-g-name]', r); return { name: nm ? nm.value : '', age: $('[data-g-age]', r).value }; });
    if (names) data.names_on = 1;
    data.js = 1; data.elapsed = Date.now() - t0;
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
    try { sessionStorage.setItem('ce_guest_form', JSON.stringify(data)); } catch (e3) {}
    fetch('/api/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) { var x = new Error(j.error || 'Sorry, that did not go through. Please try again.'); x.field = j.field; throw x; } return j; }); })
      .then(function (j) {
        // Passed the rules on the form: on to Stripe to pay for the ID check. The answers stay in this tab in case they come back.
        if (j.pay) { btn.textContent = 'Opening payment'; location.href = j.pay; return new Promise(function () {}); }
        try { sessionStorage.removeItem('ce_guest_form'); } catch (e3) {}
        $('[data-form-body]').hidden = true; $('[data-form-done]').hidden = false;
        $('[data-yes]').hidden = !j.approved; $('[data-no]').hidden = !!j.approved;
        $('[data-ref]').textContent = j.ref; $('[data-ref2]').textContent = j.ref;
        var rs = $('[data-reasons]'), fl = $('[data-flags]');
        rs.hidden = !(j.reasons && j.reasons.length); if (!rs.hidden) rs.innerHTML = '<b>Why:</b><br>' + j.reasons.map(clean).join('<br>');
        fl.hidden = !(j.flags && j.flags.length); if (!fl.hidden) fl.innerHTML = '<b>Noted for management:</b><br>' + j.flags.map(clean).join('<br>');
        window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 90 });
      })
      .catch(function (e2) {
        err.textContent = e2.message; err.hidden = false;
        var el = e2.field && (e2.field === 'guests' ? list : form[e2.field]);
        if (el && el.classList) { el.classList.add('bad'); el.scrollIntoView({ block: 'center' }); }
      })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });
  // Back from Stripe without paying: put the answers back.
  if (/[?&]paid=no/.test(location.search)) {
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('ce_guest_form') || 'null'); } catch (e4) {}
    if (saved) {
      Object.keys(saved).forEach(function (k) {
        var el = form.elements[k];
        if (!el || !el.tagName) return;
        if (el.type === 'checkbox') el.checked = !!saved[k]; else el.value = saved[k];
      });
      list.innerHTML = '';
      (saved.guests || []).forEach(function (g, i) {
        addRow(false);
        var r = $$('.guest-row', list)[i];
        $('[data-g-age]', r).value = g.age; var nm = $('[data-g-name]', r); if (nm) nm.value = g.name;
      });
      if (!$$('.guest-row', list).length) addRow(false);
      dates(); update();
    }
    $('[data-unpaid]').hidden = false;
  }
  // Preview and local copies only (never the live site): fill in made-up answers so testing is quick.
  if (/\.vercel\.app$|^localhost$|^127\.0\.0\.1$/.test(location.hostname) && !/[?&]paid=no/.test(location.search)) {
    var day = function (n) { var d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    form.unit.value = form.unit.options[1].value; form.platform.value = 'Airbnb';
    form.checkin.value = day(10); form.checkout.value = day(13);
    list.innerHTML = '';
    [34, 32, 9].forEach(function (age, i) { addRow(false); $('[data-g-age]', $$('.guest-row', list)[i]).value = age; });
    form.vehicles.value = 'Gray Honda Civic, NJ ABC123';
    ['names_kept', 'guardian', 'rules_posted', 'no_pets', 'damage'].forEach(function (n) { if (form[n]) form[n].checked = true; });
    form.owner_name.value = 'Test Owner'; form.owner_email.value = 'test@example.com'; form.owner_phone.value = '732-555-0100';
    form.notes.value = 'Test filing, please ignore.';
    dates(); update();
  }
  $('[data-again]').addEventListener('click', function () {
    // Keeps the owner details, clears the stay.
    ['checkin', 'checkout', 'vehicles', 'notes', 'platform_other'].forEach(function (n) { form[n].value = ''; });
    ['names_kept', 'guardian', 'rules_posted', 'no_pets', 'damage'].forEach(function (n) { form[n].checked = false; });
    list.innerHTML = ''; addRow(false); dates();
    $('[data-form-done]').hidden = true; $('[data-form-body]').hidden = false;
  });
})();
