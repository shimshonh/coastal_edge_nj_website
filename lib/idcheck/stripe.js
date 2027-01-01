// ID check provider: Stripe Identity (photo ID plus live selfie, hosted screens, no app or account for the guest).
// Every provider file gives lib/guest.js the same small set of calls, so the provider can be swapped by setting
// GUEST_ID_PROVIDER and adding a file next to this one. A check always comes back in this shape:
//   { id, status: 'open' | 'processing' | 'verified' | 'canceled', url, meta, dob: {year, month, day}, errorCode, handled }
//   open = waiting for the guest (or a try failed and they can try again; errorCode says why), handled = ID data already deleted.
// Error codes are Stripe's names (see the list in lib/guest.js); another provider maps its own codes to these.
const api = require('../stripe');

const meta = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [`metadata[${k}]`, String(v)]));
const STATUS = { requires_input: 'open', processing: 'processing', verified: 'verified', canceled: 'canceled' };
const shape = (s) => ({
  id: s.id, status: STATUS[s.status] || 'open', url: s.url || null, meta: s.metadata || {},
  dob: (s.verified_outputs && s.verified_outputs.dob) || null, errorCode: (s.last_error && s.last_error.code) || null,
  handled: !!(s.redaction && s.redaction.status), replayed: !!s._replayed,
});
const path = (id, more = '') => `identity/verification_sessions/${encodeURIComponent(id)}${more}`;

module.exports = {
  name: 'Stripe Identity',
  // idem: the same key gives back the same check (so the owner's page and the webhook never start two).
  create: async (m, idem, returnUrl) => shape(await api('POST', 'identity/verification_sessions', {
    type: 'document', client_reference_id: m.ref, ...meta(m),
    'options[document][require_matching_selfie]': 'true', 'options[document][require_live_capture]': 'true',
    'options[document][allowed_types][0]': 'driving_license', 'options[document][allowed_types][1]': 'passport', 'options[document][allowed_types][2]': 'id_card',
    return_url: returnUrl,
  }, idem)),
  // The latest check for a registration reference (used when the guest comes back from Stripe).
  findByRef: async (ref) => { const l = await api('GET', `identity/verification_sessions?client_reference_id=${encodeURIComponent(ref)}&limit=1&expand[]=data.verified_outputs&expand[]=data.verified_outputs.dob`); return l.data && l.data[0] ? shape(l.data[0]) : null; },
  get: async (id) => shape(await api('GET', path(id, '?expand[]=verified_outputs&expand[]=verified_outputs.dob'))),
  erase: (id) => api('POST', path(id, '/redact')).catch((e) => console.error('ID data delete failed', id, e.message)),
  cancel: (id) => api('POST', path(id, '/cancel')).catch(() => {}),
  listOpen: async (sinceSec) => ((await api('GET', `identity/verification_sessions?status=requires_input&limit=100&created[gte]=${sinceSec}`)).data || []).map(shape),
  // A Stripe webhook event about a check: { kind: 'verified' | 'failed', id } or null.
  event: (ev) => (ev.type === 'identity.verification_session.verified' ? { kind: 'verified', id: ev.data.object.id }
    : ev.type === 'identity.verification_session.requires_input' ? { kind: 'failed', id: ev.data.object.id } : null),
};
