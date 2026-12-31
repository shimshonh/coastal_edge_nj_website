// Management dashboard (/owners/guest-dashboard/). Reads /api/guest-admin with the password in a header.
(function () {
  var root = document.querySelector('[data-gd]');
  if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var key = sessionStorage.getItem('gd_key') || '';
  var rows = [], filter = 'upcoming';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var day = function (d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); };
  var today = new Date().toISOString().slice(0, 10);

  function api(method, body) {
    return fetch('/api/guest-admin/', { method: method, headers: { 'Content-Type': 'application/json', 'X-Guest-Key': key }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'Could not load.'); return j; }); });
  }
  function load() {
    return api('GET').then(function (j) {
      rows = j.rows; sessionStorage.setItem('gd_key', key);
      $('[data-gd-login]').hidden = true; $('[data-gd-body]').hidden = false;
      $('[data-gd-updated]').textContent = 'Updated ' + new Date(j.now).toLocaleString('en-US', { timeZone: 'America/New_York' }) + ' ET';
      draw();
    });
  }
  function draw() {
    var up = rows.filter(function (r) { return r.checkout >= today; });
    var n = function (s) { return up.filter(function (r) { return r.status === s; }).length; };
    var guests = up.filter(function (r) { return r.status === 'approved'; }).reduce(function (a, r) { return a + r.counts.a21 + r.counts.a18 + r.counts.kids; }, 0);
    var late = rows.filter(function (r) { return r.flags.some(function (f) { return /^Late/.test(f); }); }).length;
    $('[data-gd-stats]').innerHTML = [['Upcoming stays', up.length], ['Approved', n('approved')], ['Waiting for ID', n('waiting')], ['Needs review', n('review')], ['Not approved', n('rejected')], ['Guests approved', guests], ['Filed late (all)', late]]
      .map(function (s) { return '<div><b>' + s[1] + '</b><span>' + s[0] + '</span></div>'; }).join('');
    var show = rows.filter(function (r) {
      if (filter === 'all') return true;
      if (filter === 'upcoming') return r.checkout >= today;
      return r.status === filter;
    }).sort(function (a, b) { return a.checkin < b.checkin ? -1 : a.checkin > b.checkin ? 1 : 0; });
    $('[data-gd-rows]').innerHTML = show.length ? show.map(function (r) {
      var c = r.counts, notes = r.reasons.concat(r.flags.filter(function (f) { return r.reasons.indexOf(f) < 0; }));
      var act = r.status === 'approved' ? '<button type="button" data-a="reject" data-ref="' + esc(r.ref) + '">Reject</button>'
        : '<button type="button" data-a="approve" data-ref="' + esc(r.ref) + '">Approve</button>' + (r.status !== 'rejected' ? ' <button type="button" data-a="reject" data-ref="' + esc(r.ref) + '">Reject</button>' : '');
      return '<tr class="st-' + esc(r.status) + '"><td>' + day(r.checkin) + '</td><td>' + day(r.checkout) + '<small>' + r.nights + ' nights</small></td><td><b>' + esc(r.unit) + '</b></td>'
        + '<td>' + (c.a21 + c.a18 + c.kids) + '<small>' + c.a21 + ' 21+, ' + c.a18 + ' 18-20, ' + c.kids + ' kids</small></td>'
        + '<td><span class="pill">' + esc(r.statusText) + '</span><small>' + (r.id.verified ? 'ID verified' : 'No ID yet') + (r.idRef ? ', ref ' + esc(r.idRef.slice(-8)) : '') + '</small></td>'
        + '<td>' + (notes.length ? notes.map(esc).join('<br>') : '<span class="muted">None</span>') + '</td>'
        + '<td>' + esc(r.owner) + '<small>' + esc(r.manager || r.platform || '') + '</small></td><td class="gd-act">' + act + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="muted">Nothing here.</td></tr>';
  }
  $('[data-gd-tabs]').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    filter = b.getAttribute('data-f');
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
    draw();
  });
  $('[data-gd-rows]').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-a]'); if (!b) return;
    var a = b.getAttribute('data-a'), note = window.prompt(a === 'approve' ? 'Approve this stay. Note (optional):' : 'Reason for not approving:');
    if (note === null) return;
    b.disabled = true;
    api('POST', { ref: b.getAttribute('data-ref'), action: a, note: note }).then(load).catch(function (x) { b.disabled = false; window.alert(x.message); });
  });
  $('[data-gd-login]').addEventListener('submit', function (e) {
    e.preventDefault(); key = this.key.value;
    load().catch(function (x) { var er = $('[data-gd-error]'); er.textContent = x.message; er.hidden = false; });
  });
  if (key) load().catch(function () { sessionStorage.removeItem('gd_key'); });
})();
