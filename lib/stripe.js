// Small Stripe API helper (form encoded). Used for the guest ID check payment and the Stripe Identity provider.
module.exports = async function stripe(method, path, form, idem) {
  const body = form ? new URLSearchParams(form).toString() : undefined;
  const headers = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idem) headers['Idempotency-Key'] = idem;
  const r = await fetch('https://api.stripe.com/v1/' + path, { method, headers, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Stripe error: ' + ((j.error && j.error.message) || r.status));
  const replayed = !!(r.headers && typeof r.headers.get === 'function' && r.headers.get('idempotent-replayed') === 'true');
  return Object.defineProperty(j, '_replayed', { value: replayed, configurable: true });
};
