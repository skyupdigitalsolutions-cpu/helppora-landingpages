// Cloudflare Worker: the booking and payment API (/api/*) and the owner's bookings page (/admin).
// Everything else (the React page, logo, etc.) is served from client/dist by Cloudflare's static assets.
import { getCatalog, createBooking, pay, createRequest } from '../server/src/core.js';
import { flattenBooking, renderDashboard, renderBookingsPage, renderCsv } from '../server/src/adminView.js';
import { getStore } from './store.js';
import { authEnabled, readSession, loginPage, forgotPage, disabledPage, login, logout, securityHeaders } from '../server/src/adminAuth.js';
import { paymentMode } from '../server/src/razorpay.js';
import { startOrder, verifyPayment, handleWebhook } from '../server/src/razorpayFlow.js';

const json = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(request, env, ctx) {
    try {
      if (env.BOOKING_SECRET && globalThis.process?.env) process.env.BOOKING_SECRET = env.BOOKING_SECRET;
    } catch { /* the built-in demo secret is used instead */ }

    // Save a booking in the database without slowing down or breaking the customer's request.
    const store = getStore(env);
    const save = (booking) => {
      if (!store || !booking) return;
      ctx.waitUntil(store.save(flattenBooking(booking)).catch((e) => console.error('Could not save booking', e)));
    };

    const { pathname } = new URL(request.url);
    try {
      if (request.method === 'GET' && pathname === '/api/services') return json(200, { ...getCatalog(), paymentMode: paymentMode(env) });
      if (request.method === 'POST' && pathname === '/api/bookings') {
        const r = createBooking(await request.json().catch(() => ({})));
        if (r.status === 201) save(r.data);
        return json(r.status, r.data);
      }
      if (request.method === 'POST' && pathname === '/api/payments/mock') {
        // The demo payment must never confirm bookings once real payments are on.
        if (paymentMode(env) === 'razorpay') return json(403, { message: 'Demo payment is switched off.' });
        const r = await pay(await request.json().catch(() => ({})));
        if (r.data.booking) save(r.data.booking);
        return json(r.status, r.data);
      }
      if (request.method === 'POST' && pathname === '/api/payments/razorpay/order') {
        const r = await startOrder(env, store, await request.json().catch(() => ({})));
        return json(r.status, r.data);
      }
      if (request.method === 'POST' && pathname === '/api/payments/razorpay/verify') {
        const r = await verifyPayment(env, store, await request.json().catch(() => ({})));
        return json(r.status, r.data);
      }
      if (request.method === 'POST' && pathname === '/api/razorpay/webhook') {
        // The signature is checked against the exact text Razorpay sent, so read it as plain text first.
        const raw = await request.text();
        const r = await handleWebhook(env, store, raw, request.headers.get('X-Razorpay-Signature'));
        return json(r.status, r.data);
      }
      if (request.method === 'POST' && pathname === '/api/requests') {
        const r = createRequest(await request.json().catch(() => ({})));
        if (r.status === 201) {
          save(r.data);
          return json(201, { id: r.data.bookingId, saved: Boolean(store) });
        }
        return json(r.status, r.data);
      }
      // ---- admin: login page, sign out, and the bookings pages (signed-in only) ----
      if (pathname === '/admin/login') {
        if (request.method === 'POST') return login(request, env);
        if (request.method === 'GET') return authEnabled(env) ? loginPage() : disabledPage();
      }
      if (request.method === 'GET' && pathname === '/admin/forgot') return forgotPage();
      if (request.method === 'POST' && pathname === '/admin/logout') return logout(request);
      if (request.method === 'GET' && (pathname === '/admin' || pathname === '/admin/bookings' || pathname === '/admin/bookings.csv')) {
        if (!authEnabled(env)) return disabledPage();
        const session = readSession(env, request);
        if (!session) {
          if (pathname.endsWith('.csv')) return new Response('Please sign in.', { status: 401, headers: securityHeaders });
          return new Response(null, { status: 302, headers: { Location: '/admin/login', ...securityHeaders } });
        }
        let rows = [], note = '';
        if (!store) note = 'No database is connected yet, so nothing is being saved. Add the Supabase secrets (or a D1 database) in Cloudflare.';
        else {
          try { rows = await store.list(); } catch (e) { console.error(e); note = `Could not read bookings from ${store.name}. Check the table and the keys.`; }
        }
        if (pathname === '/admin/bookings.csv')
          return new Response(renderCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="helppora-bookings.csv"', ...securityHeaders } });
        const opts = { note, user: session.e, storeName: store ? store.name : 'not connected' };
        const page = pathname === '/admin/bookings' ? renderBookingsPage(rows, opts) : renderDashboard(rows, opts);
        return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...securityHeaders } });
      }
      if (pathname.startsWith('/api/')) return json(404, { message: 'Not found.' });
    } catch (err) {
      console.error(err);
      return json(500, { message: 'Something went wrong. Please try again.' });
    }
    return env.ASSETS.fetch(request);
  },
};
