// Every database query in one place. Values always go in as parameters ($1, $2, ...), never pasted into the SQL text,
// so customer or attacker input can not change what a query does.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => UUID.test(String(v));
const likeEscape = (s) => String(s).replace(/[\\%_]/g, '\\$&');
const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);
const camel = (r) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));

const bookingRow = (r) => r && ({
  bookingId: r.bookingId, createdAt: iso(r.createdAt), source: r.source, section: r.section || '', serviceName: r.serviceName || '',
  name: r.customerName || '', mobile: r.mobile || '', email: r.email || '', location: r.location || '', date: r.preferredDate || '', time: r.preferredTime || '',
  notes: r.notes || '', amount: r.amount, total: r.total, paymentMethod: r.paymentMethod || '', transactionId: r.transactionId || '', status: r.status || '',
  razorpayOrderId: r.razorpayOrderId || '', leadStatus: r.leadStatus || 'New', assignedTo: r.assignedTo || '',
});

export function createRepo(pool) {
  const q = (text, params) => pool.query(text, params);
  const many = async (text, params) => (await q(text, params)).rows.map(camel);
  const one = async (text, params) => camel((await q(text, params)).rows[0]) || null;
  const count = async (text, params) => (await one(text, params)).n;

  return {
    pool,

    // ---------- admin users ----------
    countUsers: () => count('select count(*)::int n from admin_users'),
    userByEmail: (email) => one('select * from admin_users where email = $1', [email]),
    userById: (id) => (isUuid(id) ? one('select * from admin_users where id = $1', [id]) : null),
    listUsers: () => many('select id, email, name, role, created_at, failed_logins, locked_until, disabled, last_login_at from admin_users order by created_at'),
    createUser: (u) => one('insert into admin_users (email, name, role, password_hash) values ($1, $2, $3, $4) returning *', [u.email, u.name, u.role, u.passwordHash]),
    setUserPassword: (id, hash) => q('update admin_users set password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = null where id = $1', [id, hash]),
    setUserDisabled: (id, disabled) => q('update admin_users set disabled = $2 where id = $1', [id, Boolean(disabled)]),
    unlockUser: (id) => q('update admin_users set failed_logins = 0, locked_until = null where id = $1', [id]),
    markLogin: (id) => q('update admin_users set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1', [id]),
    // Counts one more wrong password, atomically; the 5th one locks the account for 15 minutes.
    recordLoginFailure: (id) => one(`update admin_users set
        failed_logins = case when failed_logins + 1 >= 5 then 0 else failed_logins + 1 end,
        locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else locked_until end
      where id = $1 returning (locked_until is not null and locked_until > now()) as locked`, [id]),

    // ---------- sessions ----------
    createSession: (s) => q('insert into admin_sessions (token_hash, user_id, expires_at, absolute_expires_at, ip, ua) values ($1, $2, $3, $4, $5, $6)', [s.tokenHash, s.userId, s.expiresAt, s.absoluteExpiresAt, s.ip, s.ua]),
    sessionByHash: (h) => one('select * from admin_sessions where token_hash = $1', [h]),
    touchSession: (h, expiresAt) => q('update admin_sessions set last_active_at = now(), expires_at = $2 where token_hash = $1', [h, expiresAt]),
    deleteSession: (h) => q('delete from admin_sessions where token_hash = $1', [h]),
    deleteUserSessions: (userId, exceptHash = null) => q('delete from admin_sessions where user_id = $1 and ($2::text is null or token_hash <> $2)', [userId, exceptHash]),
    countUserSessions: (userId) => count('select count(*)::int n from admin_sessions where user_id = $1 and expires_at > now()', [userId]),

    // ---------- password reset links ----------
    recentResetCount: (userId) => count("select count(*)::int n from admin_reset_tokens where user_id = $1 and created_at > now() - interval '1 hour'", [userId]),
    createResetToken: (t) => q('insert into admin_reset_tokens (token_hash, user_id, expires_at) values ($1, $2, $3)', [t.tokenHash, t.userId, t.expiresAt]),
    validResetToken: (h) => one('select * from admin_reset_tokens where token_hash = $1 and used_at is null and expires_at > now()', [h]),
    useResetToken: async (h) => (await q('update admin_reset_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > now()', [h])).rowCount === 1,

    // ---------- audit trail ----------
    audit: (a) => q('insert into admin_audit (type, user_id, email, ip, ua, detail) values ($1, $2, $3, $4, $5, $6)', [a.type, a.userId, a.email, a.ip, a.ua, a.detail]).catch(() => {}),
    recentAudit: (n) => many('select * from admin_audit order by created_at desc, id desc limit $1', [n]),
    auditTypes: async () => (await many('select distinct type from admin_audit')).map((r) => r.type),

    // ---------- bookings, enquiries, leads ----------
    // Inserts or updates one booking. Lead status, assignment and notes are never overwritten here.
    upsertBooking: (f) => one(`with prev as (select status from bookings where booking_id = $1)
      insert into bookings (booking_id, created_at, updated_at, source, section, service_name, customer_name, mobile, email, location, preferred_date, preferred_time, notes, amount, total, payment_method, transaction_id, status)
      values ($1, $2, now(), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      on conflict (booking_id) do update set updated_at = now(), source = excluded.source, section = excluded.section, service_name = excluded.service_name,
        customer_name = excluded.customer_name, mobile = excluded.mobile, email = excluded.email, location = excluded.location, preferred_date = excluded.preferred_date,
        preferred_time = excluded.preferred_time, notes = excluded.notes, amount = excluded.amount, total = excluded.total, payment_method = excluded.payment_method,
        transaction_id = excluded.transaction_id, status = excluded.status
      returning (xmax = 0) as inserted, (select status from prev) as prev_status`,
    [f.bookingId, f.createdAt || new Date().toISOString(), f.source, f.section, f.serviceName, f.name, f.mobile, f.email, f.location, f.date, f.time, f.notes, f.amount, f.total, f.paymentMethod, f.transactionId, f.status]),
    listBookings: async () => (await many('select * from bookings order by created_at desc limit 10000')).map(bookingRow),
    getBooking: async (id) => {
      const b = bookingRow(await one('select * from bookings where booking_id = $1', [String(id)]));
      if (b) b.internalNotes = (await many('select at, by, text from booking_notes where booking_id = $1 order by at', [b.bookingId])).map((n) => ({ at: n.at, by: n.by, text: n.text }));
      return b;
    },
    findBooking: async (m) => {
      return one(`select booking_id, status, razorpay_order_id, total from bookings where ${m.bookingId ? 'booking_id' : 'razorpay_order_id'} = $1`, [String(m.bookingId || m.orderId)]);
    },
    // Changes status / payment fields. With protectConfirmed a Confirmed booking is left alone. Returns { prev, row } or null.
    updateBooking: async (m, fields, protectConfirmed = false) => {
      const cols = { status: 'status', paymentMethod: 'payment_method', transactionId: 'transaction_id', razorpayOrderId: 'razorpay_order_id' };
      const vals = [String(m.bookingId || m.orderId)], sets = ['updated_at = now()'];
      for (const [k, col] of Object.entries(cols)) if (fields[k] !== undefined) { vals.push(fields[k]); sets.push(`${col} = $${vals.length}`); }
      const r = await one(`with old as (select booking_id, status from bookings where ${m.bookingId ? 'booking_id' : 'razorpay_order_id'} = $1 ${protectConfirmed ? "and status <> 'Confirmed'" : ''} for update)
        update bookings b set ${sets.join(', ')} from old where b.booking_id = old.booking_id
        returning old.status as prev_status, b.booking_id, b.service_name, b.customer_name`, vals);
      return r ? { prev: r.prevStatus, bookingId: r.bookingId, serviceName: r.serviceName, name: r.customerName } : null;
    },
    setLead: async (id, { leadStatus, assignedTo }) => {
      const sets = ['updated_at = now()'], vals = [String(id)];
      if (leadStatus !== undefined) { vals.push(leadStatus); sets.push(`lead_status = $${vals.length}`); }
      if (assignedTo !== undefined) { vals.push(String(assignedTo).slice(0, 120)); sets.push(`assigned_to = $${vals.length}`); }
      return (await q(`update bookings set ${sets.join(', ')} where booking_id = $1`, vals)).rowCount;
    },
    addBookingNote: async (id, by, text) => (await q('insert into booking_notes (booking_id, by, text) select booking_id, $2, $3 from bookings where booking_id = $1', [String(id), by, text])).rowCount,
    leadCounts: () => many('select lead_status, count(*)::int n from bookings group by 1'),

    // ---------- notifications ----------
    addNotification: (n) => q('insert into notifications (type, title, body, link) values ($1, $2, $3, $4)', [n.type, n.title, n.body, n.link]).catch(() => {}),
    listNotifications: (limit) => many('select * from notifications order by created_at desc limit $1', [limit]),
    unreadNotifications: () => count('select count(*)::int n from notifications where not read'),
    markNotificationRead: (id) => (isUuid(id) ? q('update notifications set read = true, read_at = now() where id = $1', [id]) : null),
    markAllNotificationsRead: () => q('update notifications set read = true, read_at = now() where not read'),
    hasUnreadFor: async (link) => (await count('select count(*)::int n from notifications where link = $1 and not read', [link])) > 0,
    markReadByLink: (link) => q('update notifications set read = true, read_at = now() where link = $1 and not read', [link]),

    // ---------- WhatsApp ----------
    upsertConversation: (waId, name) => one('insert into wa_conversations (wa_id, name) values ($1, $2) on conflict (wa_id) do update set name = coalesce($2, wa_conversations.name) returning *', [waId, name || null]),
    insertIncoming: async (m) => (await q(`insert into wa_messages (conversation_id, wa_message_id, direction, type, text, media, timestamp, status) values ($1, $2, 'in', $3, $4, $5, $6, 'received') on conflict (wa_message_id) do nothing`, [m.conversationId, m.waMessageId, m.type, m.text, m.media ? JSON.stringify(m.media) : null, m.timestamp])).rowCount === 1,
    bumpConversation: (id, ts, text, unreadBy) => q("update wa_conversations set unread = unread + $4, last_message_at = $2, last_message_text = $3, last_direction = case when $4 > 0 then 'in' else 'out' end where id = $1", [id, ts, text, unreadBy]),
    updateMessageStatus: (waMessageId, status, error) => q("update wa_messages set status = $2, error = $3 where wa_message_id = $1 and direction = 'out'", [waMessageId, status, error]),
    insertOutgoing: (m) => q("insert into wa_messages (conversation_id, wa_message_id, direction, type, text, timestamp, status, sent_by) values ($1, $2, 'out', 'text', $3, now(), 'sent', $4)", [m.conversationId, m.waMessageId, m.text, m.sentBy]),
    listConversations: (term) => {
      if (!term) return many('select * from wa_conversations order by last_message_at desc nulls last limit 200');
      const like = `%${likeEscape(term)}%`, digits = term.replace(/\D/g, '');
      return many("select * from wa_conversations where name ilike $1 escape '\\' or ($2 <> '' and wa_id like $3 escape '\\') order by last_message_at desc nulls last limit 200", [like, digits, `%${likeEscape(digits)}%`]);
    },
    getConversation: (id) => (isUuid(id) ? one('select * from wa_conversations where id = $1', [id]) : null),
    listMessages: (convId) => many('select * from wa_messages where conversation_id = $1 order by timestamp, id limit 500', [convId]),
    getMessage: (id) => (isUuid(id) ? one('select * from wa_messages where id = $1', [id]) : null),
    markConversationRead: (id) => q('update wa_conversations set unread = 0 where id = $1', [id]),
    assignConversation: (id, email) => q('update wa_conversations set assigned_to = $2 where id = $1', [id, email]),
    waStats: async () => (await one('select (select count(*)::int from wa_conversations) conversations, (select coalesce(sum(unread), 0)::int from wa_conversations) unread, (select count(*)::int from wa_messages) messages')),

    // ---------- files ----------
    insertFile: (f) => one('insert into admin_files (name, category, mime, size, uploaded_by, storage) values ($1, $2, $3, $4, $5, $6) returning *', [f.name, f.category, f.mime, f.size, f.uploadedBy, f.storage]),
    listFiles: ({ q: term = '', category = '' } = {}) => many("select * from admin_files where ($1 = '' or name ilike $2 escape '\\') and ($3 = '' or category = $3) order by uploaded_at desc limit 500", [term, `%${likeEscape(term)}%`, category]),
    fileCategories: async () => (await many('select distinct category from admin_files order by 1')).map((r) => r.category),
    getFile: (id) => (isUuid(id) ? one('select * from admin_files where id = $1', [id]) : null),
    deleteFileRow: (id) => q('delete from admin_files where id = $1', [id]),
    fileStats: () => one('select count(*)::int count, coalesce(sum(size), 0)::bigint bytes from admin_files'),
    putBlob: (id, data) => q('insert into admin_file_blobs (file_id, data) values ($1, $2)', [id, data]),
    getBlob: async (id) => (await one('select data from admin_file_blobs where file_id = $1', [id]))?.data || null,

    // ---------- customers (website sign-up / log-in) ----------
    customerByEmail: (email) => one('select * from customers where email = $1', [email]),
    createCustomer: (c) => one('insert into customers (email, name, mobile, location, password_hash) values ($1, $2, $3, $4, $5) returning *', [c.email, c.name, c.mobile, c.location, c.passwordHash]),
    markCustomerLogin: (id) => q('update customers set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1', [id]),
    // Same lock-out rule as admins: the 5th wrong password locks the account for 15 minutes.
    recordCustomerLoginFailure: (id) => one(`update customers set
        failed_logins = case when failed_logins + 1 >= 5 then 0 else failed_logins + 1 end,
        locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else locked_until end
      where id = $1 returning (locked_until is not null and locked_until > now()) as locked`, [id]),
    createCustomerSession: (s) => q('insert into customer_sessions (token_hash, customer_id, expires_at, ip, ua) values ($1, $2, $3, $4, $5)', [s.tokenHash, s.customerId, s.expiresAt, s.ip, s.ua]),
    customerBySession: (hash) => one('select c.* from customer_sessions s join customers c on c.id = s.customer_id where s.token_hash = $1 and s.expires_at > now() and not c.disabled', [hash]),
    deleteCustomerSession: (hash) => q('delete from customer_sessions where token_hash = $1', [hash]),
    // Admin list of website customers (never includes the password hash).
    listCustomers: (term) => {
      const cols = 'id, email, name, mobile, location, created_at, last_login_at, disabled';
      if (!term) return many(`select ${cols} from customers order by created_at desc limit 2000`);
      const like = `%${likeEscape(term)}%`;
      return many(`select ${cols} from customers where name ilike $1 escape '\\' or email ilike $1 escape '\\' or mobile ilike $1 escape '\\' or location ilike $1 escape '\\' order by created_at desc limit 2000`, [like]);
    },
    countCustomers: () => count('select count(*)::int n from customers'),

    // ---------- housekeeping ----------
    purge: async () => {
      await q('delete from admin_sessions where expires_at < now() or absolute_expires_at < now()');
      await q('delete from customer_sessions where expires_at < now()');
      await q("delete from admin_reset_tokens where expires_at < now() - interval '1 day'");
      await q("delete from admin_audit where created_at < now() - interval '400 days'");
    },
    ping: async () => (await one('select 1 as ok')).ok === 1,
  };
}
