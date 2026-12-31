// Guest registration form (/owners/guest-registration/). Posts to /api/guest. See lib/guest.js.
(function () {
  var form = document.querySelector('[data-guest-form]');
  if (!form) return;
  var $ = function (s, r) { return (r || form).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || form).querySelectorAll(s)); };
  var t0 = Date.now();
  var list = $('[data-guests]'), names = list.getAttribute('data-names') === '1';
  var MAX = 20;

  // One row per guest: age (and name, if names are on). Row 1 is the person who booked.
  function addRow(focus) {
    var n = $$('.guest-row', list).length;
    if (n >= MAX) return;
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
  function ages() { return $$('[data-g-age]', list).map(function (i) { return i.value === '' ? NaN : parseInt(i.value, 10); }); }
  function update() {
    var a = ages().filter(function (x) { return !isNaN(x); });
    var young = a.filter(function (x) { return x < 21; }).length;
    $('[data-guardian]').hidden = !young;
    var c21 = a.filter(function (x) { return x >= 21; }).length, c18 = a.filter(function (x) { return x >= 18 && x < 21; }).length, kids = a.length - c21 - c18;
    $('[data-sum]').textContent = a.length ? a.length + ' staying: ' + c21 + ' age 21+, ' + c18 + ' age 18 to 20, ' + kids + ' under 18' : '';
    $('[data-add-guest]').hidden = $$('.guest-row', list).length >= MAX;
  }
  list.addEventListener('click', function (e) {
    if (e.target.classList.contains('g-del')) { list.removeChild(e.target.parentNode); number(); }
  });
  $('[data-add-guest]').addEventListener('click', function () { addRow(true); });
  addRow(false);
  form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); update(); });

  function readFile(input) {
    return new Promise(function (ok, fail) {
      var f = input.files && input.files[0];
      if (!f) return ok(null);
      if (f.size > 3 * 1024 * 1024) return fail(new Error('The agreement file is too big. Please keep it under 3 MB.'));
      var rd = new FileReader();
      rd.onload = function () { ok({ name: f.name, data: String(rd.result) }); };
      rd.onerror = function () { fail(new Error('Could not read the agreement file.')); };
      rd.readAsDataURL(f);
    });
  }

  // Checks everything before sending and lists what is missing, in plain words.
  function problems() {
    var out = [];
    var mark = function (el, msg) { el.classList.add('bad'); out.push({ el: el, msg: msg }); };
    if (!form.unit.value) mark(form.unit, 'Pick the unit');
    if (!form.checkin.value) mark(form.checkin, 'Add the check in date');
    if (!form.checkout.value) mark(form.checkout, 'Add the check out date');
    else if (form.checkin.value && form.checkout.value <= form.checkin.value) mark(form.checkout, 'Check out must be after check in');
    $$('.guest-row', list).forEach(function (r, i) {
      var who = i ? 'guest ' + (i + 1) : 'the person who booked';
      var nm = $('[data-g-name]', r), ag = $('[data-g-age]', r), v = parseInt(ag.value, 10);
      if (nm && !nm.value.trim()) mark(nm, 'Add the name of ' + who);
      if (ag.value === '' || isNaN(v) || v < 0 || v > 110) mark(ag, 'Add the age of ' + who);
    });
    if (!$('[data-guardian]').hidden && !form.guardian.checked) mark(form.guardian, 'Confirm everyone under 21 is with a parent or guardian');
    if (!form.rules_sent.checked) mark(form.rules_sent, 'Confirm the guests got the building rules');
    if (!form.no_pets.checked) mark(form.no_pets, 'Confirm no pets');
    if (!form.owner_name.value.trim()) mark(form.owner_name, 'Add your name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.owner_email.value.trim())) mark(form.owner_email, 'Add a valid email for yourself');
    return out;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('[data-error]'), btn = $('[data-submit]');
    var bad = problems();
    if (bad.length) {
      err.innerHTML = '<b>Please fix ' + (bad.length === 1 ? 'this' : 'these ' + bad.length) + ':</b><br>' + bad.map(function (b) { return b.msg; }).join('<br>');
      err.hidden = false; bad[0].el.scrollIntoView({ block: 'center' }); return;
    }
    err.hidden = true;
    var data = {};
    new FormData(form).forEach(function (v, k) { if (k !== 'agreement') data[k] = v; });
    data.guests = $$('.guest-row', list).map(function (r) { var nm = $('[data-g-name]', r); return { name: nm ? nm.value : '', age: $('[data-g-age]', r).value }; });
    if (names) data.names_on = 1;
    data.js = 1; data.elapsed = Date.now() - t0;
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
    readFile($('[data-file]'))
      .then(function (file) { if (file) data.agreement = file; return fetch('/api/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) { var x = new Error(j.error || 'Sorry, that did not go through. Please try again.'); x.field = j.field; throw x; } return j; }); })
      .then(function (j) {
        $('[data-form-body]').hidden = true; $('[data-form-done]').hidden = false;
        $('[data-ref]').textContent = j.ref;
        $('[data-id-link]').value = j.idLink || '';
        var msg = 'Before your stay at Coastal Edge, the building asks the person who booked to confirm their ID. It takes about two minutes: ' + (j.idLink || '');
        $('[data-share]').href = 'sms:?&body=' + encodeURIComponent(msg);
        var rv = $('[data-review]');
        if (j.review && j.review.length) { rv.innerHTML = '<b>Management will note:</b><br>' + j.review.map(function (x) { return x.replace(/[&<>]/g, ''); }).join('<br>'); rv.hidden = false; }
        else rv.hidden = true;
        window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 90 });
      })
      .catch(function (e2) {
        err.textContent = e2.message; err.hidden = false;
        var el = e2.field && (e2.field === 'guests' ? list : form[e2.field]);
        if (el && el.classList) { el.classList.add('bad'); el.scrollIntoView({ block: 'center' }); }
      })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });
  $('[data-copy]').addEventListener('click', function () {
    var i = $('[data-id-link]'); i.select();
    (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).catch(function () { document.execCommand('copy'); });
    this.textContent = 'Copied';
  });
  $('[data-again]').addEventListener('click', function () {
    // Keeps the owner details, clears the stay.
    ['checkin', 'checkout', 'vehicles', 'parking', 'notes', 'agreement'].forEach(function (n) { form[n].value = ''; });
    ['rules_sent', 'no_pets', 'guardian'].forEach(function (n) { form[n].checked = false; });
    list.innerHTML = ''; addRow(false);
    $('[data-copy]').textContent = 'Copy';
    $('[data-form-done]').hidden = true; $('[data-form-body]').hidden = false;
  });
})();
