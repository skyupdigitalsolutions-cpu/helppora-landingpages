// Bookings, enquiries, leads and notifications in the database. Same save/list/find/update shape as the other stores,
// plus lead handling (status, internal notes, assignment).
import { flattenBooking } from './adminView.js';

export const LEAD_STATUSES = ['New', 'Contacted', 'In Progress', 'Converted', 'Rejected'];
const NOTIFY_ON = { Confirmed: 'payment_confirmed', 'Payment Failed': 'payment_failed' };

export function createPgStore(repo) {
  const statusNotification = (info, status) => {
    const type = NOTIFY_ON[status];
    if (!type) return null;
    return repo.addNotification({ type, title: `${status === 'Confirmed' ? 'Payment received' : 'Payment failed'}: ${info.serviceName || info.bookingId}`, body: `${info.name || 'Customer'} · ${info.bookingId}`, link: `/admin/records/${info.bookingId}` });
  };
  return {
    name: 'Supabase',

    async save(booking) {
      const flat = flattenBooking(booking);
      const r = await repo.upsertBooking(flat);
      if (r.inserted) {
        const isForm = flat.source === 'form';
        await repo.addNotification({ type: isForm ? 'enquiry_new' : 'booking_new', title: `New ${isForm ? 'enquiry' : 'booking'}: ${flat.serviceName}`, body: `${flat.name || 'Customer'}${flat.mobile ? ' · ' + flat.mobile : ''}`, link: `/admin/records/${flat.bookingId}` });
      } else if (r.prevStatus !== flat.status) {
        await statusNotification(flat, flat.status);
      }
    },
    list: () => repo.listBookings(),
    get: (id) => repo.getBooking(id),
    find: (m) => repo.findBooking(m),

    // Used by the payment flow. With protectConfirmed a Confirmed booking is never changed. Returns how many changed.
    async update(match, fields, { protectConfirmed = false } = {}) {
      const r = await repo.updateBooking(match, fields, protectConfirmed);
      if (r && fields.status && r.prev !== fields.status) await statusNotification(r, fields.status);
      return r ? 1 : 0;
    },
    async setLead(id, { leadStatus, assignedTo }) {
      if (leadStatus !== undefined && !LEAD_STATUSES.includes(leadStatus)) throw new Error('Unknown lead status');
      return repo.setLead(id, { leadStatus, assignedTo });
    },
    async addNote(id, { by, text }) {
      const t = String(text || '').trim().slice(0, 2000);
      if (!t) throw new Error('Write a note first');
      return repo.addBookingNote(id, String(by).slice(0, 120), t);
    },
    async leadCounts() {
      const out = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
      for (const r of await repo.leadCounts()) out[r.leadStatus] = r.n;
      return out;
    },
  };
}
