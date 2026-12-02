// Stateless booking + mock-payment logic.
// Serverless platforms (Netlify) keep no memory between requests, so the booking travels with the
// client as a signed token. The signature stops anyone editing the amount or status.
import crypto from 'node:crypto';
import { managers, services, CONVENIENCE_FEE } from './services.js';
import { validateBooking } from './validate.js';

const PAYMENT_METHODS = ['UPI', 'CREDIT_CARD', 'DEBIT_CARD', 'NET_BANKING'];
const secret = () => process.env.BOOKING_SECRET || 'helppora-demo-secret';
const sign = (payload) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const makeId = (prefix, len = 6) => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (const byte of crypto.randomBytes(len)) out += chars[byte % chars.length];
  return `${prefix}-${out}`;
};

function withToken(booking) {
  const payload = Buffer.from(JSON.stringify(booking)).toString('base64url');
  return { ...booking, token: `${payload}.${sign(payload)}` };
}

function readToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch {
    return null;
  }
}

export const getCatalog = () => ({ managers, services, convenienceFee: CONVENIENCE_FEE });

// extra.email: the signed-in customer's email (the booking form itself does not ask for it).
export function createBooking(body = {}, extra = {}) {
  const service = services.find((s) => s.id === body.serviceId);
  if (!service) return { status: 404, data: { message: 'Service not found.' } };

  const { valid, errors, data } = validateBooking(body);
  if (!valid) return { status: 422, data: { message: 'Please fix the highlighted fields.', errors } };

  const booking = {
    bookingId: makeId('HLP'),
    serviceId: service.id,
    serviceName: service.name,
    source: 'popup',
    manager: service.manager,
    customer: { ...data, email: extra.email || '' },
    amount: service.amount,
    convenienceFee: CONVENIENCE_FEE,
    total: service.amount + CONVENIENCE_FEE,
    currency: 'INR',
    status: 'Awaiting Payment',
    payment: null,
    createdAt: new Date().toISOString(),
  };
  return { status: 201, data: withToken(booking) };
}

// MOCK gateway. body: { bookingToken, method, outcome: 'success' | 'failure' }. No real payment happens.
export async function pay(body = {}) {
  const booking = readToken(body.bookingToken);
  if (!booking) return { status: 404, data: { message: 'Booking not found. Please start again.' } };
  if (!PAYMENT_METHODS.includes(body.method)) return { status: 422, data: { message: 'Choose a payment method.' } };
  if (booking.status === 'Confirmed') return { status: 409, data: { message: 'This booking is already paid.', booking: withToken(booking) } };

  await wait(1500); // simulate gateway latency

  const success = body.outcome !== 'failure';
  booking.payment = {
    mock: true,
    method: body.method,
    transactionId: makeId('DEMO-TXN', 8),
    status: success ? 'SUCCESS' : 'FAILED',
    paidAt: success ? new Date().toISOString() : null,
    failureReason: success ? null : 'Payment declined by the demo gateway.',
  };
  booking.status = success ? 'Confirmed' : 'Payment Failed';
  return { status: success ? 200 : 402, data: { success, booking: withToken(booking) } };
}

// "Book Now" form (name, email, address, type of service). The customer then sends it on WhatsApp;
// this keeps a copy so the request is never lost.
export function createRequest(body = {}) {
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const name = str(body.name, 100), email = str(body.email, 120), address = str(body.address, 300), type = str(body.type, 120);
  const errors = {};
  if (name.length < 2) errors.name = 'Enter your name.';
  if (!/^\S+@\S+\.\S+$/.test(email)) errors.email = 'Enter a valid email address.';
  if (address.length < 5) errors.address = 'Enter your address.';
  const m = type.match(/^(Inside|Outside) – (.{2,80})$/);
  if (!m) errors.type = 'Select a service.';
  if (Object.keys(errors).length) return { status: 422, data: { message: 'Please fix the highlighted fields.', errors } };
  return {
    status: 201,
    data: {
      bookingId: makeId('REQ'),
      source: 'form',
      serviceName: m[2],
      manager: m[1] === 'Inside' ? 'inside' : 'outside',
      customer: { name, email, location: address, mobile: '', date: '', time: '', notes: '' },
      amount: null, convenienceFee: null, total: null, currency: 'INR',
      status: 'Request sent', payment: null, createdAt: new Date().toISOString(),
    },
  };
}

// ---- Razorpay helpers ----
// Binds a Razorpay order to one booking, so a payment made for one order cannot confirm another booking.
export function signOrderBinding(bookingId, orderId) {
  const payload = Buffer.from(JSON.stringify({ b: bookingId, o: orderId })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function readOrderBinding(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const a = Buffer.from(sig || ''), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const { b: bookingId, o: orderId } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return { bookingId, orderId };
  } catch {
    return null;
  }
}
export function confirmPaidBooking(booking, { orderId, paymentId }) {
  return withToken({
    ...booking,
    status: 'Confirmed',
    payment: { mock: false, provider: 'razorpay', method: 'Razorpay', orderId, transactionId: paymentId, status: 'SUCCESS', paidAt: new Date().toISOString() },
  });
}
export { readToken };
