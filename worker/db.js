// Saves and reads bookings in Cloudflare D1 (the database bound as env.DB).
const SCHEMA = `CREATE TABLE IF NOT EXISTS bookings (
  booking_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  source TEXT NOT NULL,
  section TEXT,
  service_name TEXT,
  customer_name TEXT,
  mobile TEXT,
  email TEXT,
  location TEXT,
  preferred_date TEXT,
  preferred_time TEXT,
  notes TEXT,
  amount INTEGER,
  total INTEGER,
  payment_method TEXT,
  transaction_id TEXT,
  status TEXT,
  razorpay_order_id TEXT
)`;

let ready = false;
async function ensureTable(db) {
  if (ready) return;
  await db.prepare(SCHEMA).run(); // creates the table the first time; does nothing afterwards
  try { await db.prepare('ALTER TABLE bookings ADD COLUMN razorpay_order_id TEXT').run(); } catch { /* column already exists */ }
  ready = true;
}

// Inserts a new row, or updates status and payment details when the booking ID already exists.
export async function saveRow(db, r) {
  await ensureTable(db);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO bookings (booking_id, created_at, updated_at, source, section, service_name, customer_name, mobile, email, location, preferred_date, preferred_time, notes, amount, total, payment_method, transaction_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(booking_id) DO UPDATE SET updated_at = excluded.updated_at, status = excluded.status,
         payment_method = excluded.payment_method, transaction_id = excluded.transaction_id, amount = excluded.amount, total = excluded.total`
    )
    .bind(r.bookingId, r.createdAt || now, now, r.source, r.section, r.serviceName, r.name, r.mobile, r.email, r.location, r.date, r.time, r.notes, r.amount, r.total, r.paymentMethod, r.transactionId, r.status)
    .run();
}

export async function listRows(db) {
  await ensureTable(db);
  const { results } = await db.prepare('SELECT * FROM bookings ORDER BY created_at DESC LIMIT 2000').all();
  return results.map((x) => ({
    bookingId: x.booking_id, createdAt: x.created_at, source: x.source, section: x.section, serviceName: x.service_name,
    name: x.customer_name, mobile: x.mobile, email: x.email, location: x.location, date: x.preferred_date, time: x.preferred_time,
    notes: x.notes, amount: x.amount, total: x.total, paymentMethod: x.payment_method, transactionId: x.transaction_id, status: x.status,
  }));
}

// ---- used by the Razorpay flow ----
const COLUMNS = { status: 'status', paymentMethod: 'payment_method', transactionId: 'transaction_id', razorpayOrderId: 'razorpay_order_id' };

export async function findRow(db, match) {
  await ensureTable(db);
  const [col, val] = match.bookingId ? ['booking_id', match.bookingId] : ['razorpay_order_id', match.orderId];
  const x = await db.prepare(`SELECT * FROM bookings WHERE ${col} = ? LIMIT 1`).bind(val).first();
  return x ? { bookingId: x.booking_id, status: x.status, razorpayOrderId: x.razorpay_order_id, total: x.total } : null;
}

export async function updateRow(db, match, fields, { protectConfirmed = false } = {}) {
  await ensureTable(db);
  const [col, val] = match.bookingId ? ['booking_id', match.bookingId] : ['razorpay_order_id', match.orderId];
  const sets = ['updated_at = ?'], binds = [new Date().toISOString()];
  for (const [k, v] of Object.entries(fields)) if (COLUMNS[k] && v !== undefined) { sets.push(`${COLUMNS[k]} = ?`); binds.push(v); }
  const r = await db.prepare(`UPDATE bookings SET ${sets.join(', ')} WHERE ${col} = ?${protectConfirmed ? " AND status != 'Confirmed'" : ''}`).bind(...binds, val).run();
  return r.meta?.changes ?? 0;
}
