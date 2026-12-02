// Saves and reads bookings in Supabase (Postgres) through its REST API. No driver needed.
// SUPABASE_URL and SUPABASE_SERVICE_KEY are secrets set in Cloudflare. The service key is for servers only.
const headers = (env, extra = {}) => {
  const key = env.SUPABASE_SERVICE_KEY;
  const h = { apikey: key, 'Content-Type': 'application/json', ...extra };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`; // legacy JWT-style keys also go in Authorization
  return h;
};
const base = (env) => `${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/bookings`;

export async function saveRow(env, r) {
  const now = new Date().toISOString();
  const res = await fetch(`${base(env)}?on_conflict=booking_id`, {
    method: 'POST',
    headers: headers(env, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({
      booking_id: r.bookingId, created_at: r.createdAt || now, updated_at: now, source: r.source, section: r.section,
      service_name: r.serviceName, customer_name: r.name, mobile: r.mobile, email: r.email, location: r.location,
      preferred_date: r.date, preferred_time: r.time, notes: r.notes, amount: r.amount, total: r.total,
      payment_method: r.paymentMethod, transaction_id: r.transactionId, status: r.status,
    }),
  });
  if (!res.ok) throw new Error(`Supabase save failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

export async function listRows(env) {
  const res = await fetch(`${base(env)}?select=*&order=created_at.desc&limit=2000`, { headers: headers(env) });
  if (!res.ok) throw new Error(`Supabase read failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).map((x) => ({
    bookingId: x.booking_id, createdAt: x.created_at, source: x.source, section: x.section, serviceName: x.service_name,
    name: x.customer_name, mobile: x.mobile, email: x.email, location: x.location, date: x.preferred_date, time: x.preferred_time,
    notes: x.notes, amount: x.amount, total: x.total, paymentMethod: x.payment_method, transactionId: x.transaction_id, status: x.status,
  }));
}

// ---- used by the Razorpay flow ----
const COLUMNS = { status: 'status', paymentMethod: 'payment_method', transactionId: 'transaction_id', razorpayOrderId: 'razorpay_order_id' };
const matchQuery = (m) => {
  const q = new URLSearchParams();
  if (m.bookingId) q.set('booking_id', `eq.${m.bookingId}`);
  else if (m.orderId) q.set('razorpay_order_id', `eq.${m.orderId}`);
  else throw new Error('No booking to match');
  return q;
};

export async function findRow(env, match) {
  const q = matchQuery(match);
  q.set('select', '*');
  q.set('limit', '1');
  const res = await fetch(`${base(env)}?${q}`, { headers: headers(env) });
  if (!res.ok) throw new Error(`Supabase find failed: ${res.status}`);
  const [x] = await res.json();
  return x ? { bookingId: x.booking_id, status: x.status, razorpayOrderId: x.razorpay_order_id, total: x.total } : null;
}

// Updates the matching booking. With protectConfirmed, a booking that is already Confirmed is left alone.
// Returns how many rows changed.
export async function updateRow(env, match, fields, { protectConfirmed = false } = {}) {
  const q = matchQuery(match);
  if (protectConfirmed) q.set('status', 'neq.Confirmed');
  const body = { updated_at: new Date().toISOString() };
  for (const [k, v] of Object.entries(fields)) if (COLUMNS[k] && v !== undefined) body[COLUMNS[k]] = v;
  const res = await fetch(`${base(env)}?${q}`, { method: 'PATCH', headers: headers(env, { Prefer: 'return=representation' }), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Supabase update failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).length;
}
