// Owner gift form (/owners/gift/). Posts to /api/gift.
(function () {
  var form = document.querySelector('[data-gift-form]');
  if (!form) return;
  var $ = function (s) { return form.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(form.querySelectorAll(s)); };
  var t0 = Date.now();
  // Personal link: ?i=<token>. It fixes the unit and shows the last day to answer (the server checks the signature).
  var inv = new URLSearchParams(location.search).get('i') || '';
  if (inv) {
    try {
      var d = JSON.parse(atob(inv.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
      var sel = form.unit; sel.value = d.u; sel.disabled = true; sel.removeAttribute('required');
      var note = document.querySelector('[data-deadline]');
      if (note && d.x) { note.textContent = 'Please send your pick by ' + new Date(d.x + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }) + '. One gift per unit. Changed your mind? Use this link again and we will go with your latest pick.'; note.hidden = false; }
    } catch (e) { /* the server will say if the link is bad */ }
  }
  form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); if (e.target.name === 'gift') $('[data-gifts]').classList.remove('bad'); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('[data-error]'), btn = $('[data-submit]'), bad = [];
    var noGift = !$('[name=gift]:checked');
    $('[data-gifts]').classList.toggle('bad', noGift); if (noGift) bad.push($('[data-gifts]'));
    $$('[required]').forEach(function (i) {
      if (i.type === 'radio') return;
      var miss = i.type === 'checkbox' ? !i.checked : !String(i.value).trim() || (i.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.value.trim()));
      i.classList.toggle('bad', miss); if (miss) bad.push(i);
    });
    if (bad.length) { err.textContent = noGift && bad.length === 1 ? 'Please pick a gift.' : 'Please fill in the highlighted items.'; err.hidden = false; bad[0].scrollIntoView({ block: 'center' }); return; }
    err.hidden = true;
    var data = {}; new FormData(form).forEach(function (v, k) { data[k] = v; });
    data.unit = form.unit.value; if (inv) data.i = inv;
    data.js = 1; data.elapsed = Date.now() - t0;
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
    fetch('/api/gift', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'Sorry, that did not go through. Please try again.'); return j; }); })
      .then(function () { $('[data-form-body]').hidden = true; $('[data-form-done]').hidden = false; window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 90 }); })
      .catch(function (e2) { err.textContent = e2.message; err.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });
})();
