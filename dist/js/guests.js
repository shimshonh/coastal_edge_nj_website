// Guest registration form (/owners/guest-registration/). Posts to /api/guest. See lib/guest.js.
(function () {
  var form = document.querySelector('[data-guest-form]');
  if (!form) return;
  var $ = function (s, r) { return (r || form).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || form).querySelectorAll(s)); };
  var t0 = Date.now();
  var list = $('[data-guests]'), names = list.getAttribute('data-names') === '1';
  var MAX = 20;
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
    var a = $$('[data-g-age]', list).map(function (i) { return i.value === '' ? NaN : parseInt(i.value, 10); }).filter(function (x) { return !isNaN(x); });
    $('[data-guardian]').hidden = !a.some(function (x) { return x < 21; });
    var c21 = a.filter(function (x) { return x >= 21; }).length, c18 = a.filter(function (x) { return x >= 18 && x < 21; }).length;
    $('[data-sum]').textContent = a.length ? a.length + ' staying: ' + c21 + ' age 21+, ' + c18 + ' age 18 to 20, ' + (a.length - c21 - c18) + ' under 18' : '';
    $('[data-add-guest]').hidden = $$('.guest-row', list).length >= MAX;
  }
  list.addEventListener('click', function (e) {
    if (e.target.classList.contains('g-del')) { list.removeChild(e.target.parentNode); number(); }
  });
  $('[data-add-guest]').addEventListener('click', function () { addRow(true); });
  addRow(false);
  // A manual ID check asks who, when and how in place of a reference number.
  function idMode() {
    var manual = /manually/.test(form.id_vendor.value);
    $$('[data-id-manual]').forEach(function (el) { el.hidden = !manual; });
    $('[data-id-service]').hidden = manual;
  }
  form.id_vendor.addEventListener('change', idMode);
  form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); update(); });
  form.addEventListener('change', function (e) { if (e.target.classList) e.target.classList.remove('bad'); });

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
    var box = function (n, msg) { if (!form[n].checked) mark(form[n], msg); };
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
    if (!form.id_vendor.value) mark(form.id_vendor, 'Pick how the ID was checked');
    else if (/manually/.test(form.id_vendor.value)) {
      if (!form.id_who.value.trim()) mark(form.id_who, 'Add who checked the ID');
      if (!form.id_date.value) mark(form.id_date, 'Add the date the ID was checked');
      if (!form.id_how.value) mark(form.id_how, 'Say if the ID was checked in person or by video');
    } else if (!form.id_ref.value.trim()) mark(form.id_ref, 'Add the reference number from the ID check');
    box('id_done', 'Confirm the ID check is completed and passed (you cannot file without it)');
    box('names_kept', 'Confirm you have the names and ages of everyone staying');
    if (!$('[data-guardian]').hidden) box('guardian', 'Confirm everyone under 21 is with a parent or guardian');
    box('rules_posted', 'Confirm the house rules are in your listing and in the unit');
    box('no_pets', 'Confirm no pets');
    box('damage', 'Confirm you are responsible for damage, cleaning and fines');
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
  $('[data-again]').addEventListener('click', function () {
    // Keeps the owner details, clears the stay.
    ['checkin', 'checkout', 'vehicles', 'parking', 'notes', 'agreement', 'id_ref', 'id_who', 'id_date', 'id_how', 'id_vendor'].forEach(function (n) { form[n].value = ''; });
    ['id_done', 'names_kept', 'guardian', 'rules_posted', 'no_pets', 'damage'].forEach(function (n) { form[n].checked = false; });
    list.innerHTML = ''; addRow(false); idMode();
    $('[data-form-done]').hidden = true; $('[data-form-body]').hidden = false;
  });
})();
