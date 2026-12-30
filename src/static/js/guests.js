// Guest registration form (/owners/guest-registration/). Posts to /api/guest.
(function () {
  var form = document.querySelector('[data-guest-form]');
  if (!form) return;
  var $ = function (s, r) { return (r || form).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || form).querySelectorAll(s)); };
  var t0 = Date.now();
  // The parent or guardian box shows only when someone under 21 is staying.
  function guardian() {
    var young = (parseInt(form.minors.value, 10) || 0) > 0 || (parseInt(form.adults_18.value, 10) || 0) > 0;
    $('[data-guardian]').hidden = !young;
  }
  form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); guardian(); });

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

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('[data-error]'), btn = $('[data-submit]'), bad = [];
    $$('[required]').forEach(function (i) {
      var miss = i.type === 'checkbox' ? !i.checked : !String(i.value).trim() || (i.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.value.trim()));
      i.classList.toggle('bad', miss); if (miss) bad.push(i);
    });
    var how = $('.id-check'), noHow = !$$('[name=id_method]:checked').length;
    how.classList.toggle('bad', noHow); if (noHow) bad.push(how);
    if (!(parseInt(form.adults_21.value, 10) || 0) && !(parseInt(form.adults_18.value, 10) || 0)) { form.adults_21.classList.add('bad'); bad.push(form.adults_21); }
    if (bad.length) {
      err.textContent = noHow && bad.length === 1 ? 'Please check how the IDs were checked.' : !form.id_checked.checked && bad.length === 1 ? 'Please confirm that a photo ID was checked for every adult.' : 'Please fill in the highlighted items.';
      err.hidden = false; bad[0].scrollIntoView({ block: 'center' }); return;
    }
    err.hidden = true;
    var data = {};
    new FormData(form).forEach(function (v, k) { if (k !== 'agreement' && k !== 'id_method') data[k] = v; });
    data.id_method = $$('[name=id_method]:checked').map(function (i) { return i.value; });
    data.js = 1; data.elapsed = Date.now() - t0;
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
    readFile($('[data-file]'))
      .then(function (file) { if (file) data.agreement = file; return fetch('/api/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'Sorry, that did not go through. Please try again.'); return j; }); })
      .then(function (j) {
        $('[data-form-body]').hidden = true; $('[data-form-done]').hidden = false;
        $('[data-ref]').textContent = j.ref;
        var rv = $('[data-review]');
        if (j.review && j.review.length) { rv.innerHTML = '<b>Management will review:</b><br>' + j.review.map(function (x) { return x.replace(/[&<>]/g, ''); }).join('<br>'); rv.hidden = false; }
        else rv.hidden = true;
        window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 90 });
      })
      .catch(function (e2) { err.textContent = e2.message; err.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });
  $('[data-again]').addEventListener('click', function () {
    // Keeps the owner details, clears the stay.
    ['checkin', 'checkout', 'booker_name', 'booker_age', 'vehicles', 'parking', 'notes', 'agreement'].forEach(function (n) { form[n].value = ''; });
    form.adults_21.value = 1; form.adults_18.value = 0; form.minors.value = 0;
    ['id_checked', 'rules_sent', 'no_pets', 'guardian'].forEach(function (n) { form[n].checked = false; });
    $$('[name=id_method]').forEach(function (i) { i.checked = false; });
    guardian();
    $('[data-form-done]').hidden = true; $('[data-form-body]').hidden = false;
  });
})();
