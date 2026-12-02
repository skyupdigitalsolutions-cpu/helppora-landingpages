// Saves every booking to server/data/bookings.json (created automatically).
// This file contains customer details: keep it private. It is excluded from Git by .gitignore.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');
const file = path.join(dir, 'bookings.json');

function readAll() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

// Insert a new booking, or update it when the same booking ID already exists (for example after payment).
export function saveBooking(booking) {
  const { token, ...record } = booking; // the signed token is not stored
  fs.mkdirSync(dir, { recursive: true });
  const all = readAll();
  const i = all.findIndex((b) => b.bookingId === record.bookingId);
  if (i >= 0) all[i] = { ...all[i], ...record, updatedAt: new Date().toISOString() };
  else all.push(record);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

// Newest first.
export const listBookings = () => readAll().reverse();

// Same find/update shape as the cloud stores, used by the Razorpay flow on your own computer.
const matchRecord = (r, m) => (m.bookingId ? r.bookingId === m.bookingId : r.razorpayOrderId === m.orderId);
export const fileStore = {
  async find(match) {
    const r = readAll().find((x) => matchRecord(x, match));
    return r ? { bookingId: r.bookingId, status: r.status, razorpayOrderId: r.razorpayOrderId } : null;
  },
  async update(match, fields, { protectConfirmed = false } = {}) {
    const all = readAll();
    const r = all.find((x) => matchRecord(x, match));
    if (!r || (protectConfirmed && r.status === 'Confirmed')) return 0;
    if (fields.status) r.status = fields.status;
    if (fields.razorpayOrderId) r.razorpayOrderId = fields.razorpayOrderId;
    if (fields.paymentMethod || fields.transactionId) {
      r.payment = { ...(r.payment || {}), ...(fields.paymentMethod ? { method: fields.paymentMethod } : {}), ...(fields.transactionId ? { transactionId: fields.transactionId } : {}) };
    }
    r.updatedAt = new Date().toISOString();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 2));
    fs.renameSync(`${file}.tmp`, file);
    return 1;
  },
};
