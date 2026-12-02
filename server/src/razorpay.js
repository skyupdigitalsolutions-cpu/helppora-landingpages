// Razorpay helpers (Orders API, payment signature, webhook signature). `env` holds the settings:
// RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET (and optionally RAZORPAY_API_BASE for tests).
import crypto from 'node:crypto';

const apiBase = (env) => (env.RAZORPAY_API_BASE || 'https://api.razorpay.com').replace(/\/+$/, '');

// 'razorpay' once both keys are set, otherwise the demo (mock) payment is used.
export const paymentMode = (env) => (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : 'mock');

const hmacHex = (secret, message) => crypto.createHmac('sha256', secret).update(message).digest('hex');
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Creates a Razorpay order. The amount is in paise (rupees x 100) and is always worked out on the server.
export async function createOrder(env, { amountPaise, bookingId, notes = {} }) {
  const res = await fetch(`${apiBase(env)}/v1/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: bookingId, notes }),
  });
  if (!res.ok) throw new Error(`Razorpay order failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// After the customer pays, Razorpay Checkout returns order id, payment id and a signature.
export function checkoutSignatureValid(env, orderId, paymentId, signature) {
  if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string') return false;
  return safeEqual(hmacHex(env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`), signature);
}

// Checks a webhook really came from Razorpay (HMAC-SHA256 of the RAW body with the webhook secret),
// then says what to do: { action: 'paid' | 'failed' | 'ignore', ... } or { error, status }.
export function readWebhook(env, rawBody, signature) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return { status: 503, error: 'Webhook is not set up.' };
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return { status: 400, error: 'Missing or malformed signature.' };
  if (!safeEqual(hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature.toLowerCase())) return { status: 400, error: 'Invalid signature.' };

  let event;
  try {
    event = JSON.parse(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8'));
  } catch {
    return { status: 400, error: 'Body is not JSON.' };
  }
  const order = event.payload?.order?.entity;
  const payment = event.payload?.payment?.entity;

  if (event.event === 'order.paid' && order) {
    return {
      action: order.amount > 0 && order.amount_paid >= order.amount ? 'paid' : 'ignore',
      event: event.event, orderId: order.id, bookingId: order.receipt || order.notes?.bookingId,
      paymentId: payment?.id, method: payment?.method,
    };
  }
  if (event.event === 'payment.captured' && payment?.order_id) {
    return { action: 'paid', event: event.event, orderId: payment.order_id, bookingId: payment.notes?.bookingId, paymentId: payment.id, method: payment.method };
  }
  if (event.event === 'payment.failed' && payment?.order_id) {
    return { action: 'failed', event: event.event, orderId: payment.order_id, paymentId: payment.id };
  }
  return { action: 'ignore', event: event.event };
}
