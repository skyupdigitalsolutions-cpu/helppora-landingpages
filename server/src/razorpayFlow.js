// The Razorpay payment flow. Used by both the Cloudflare Worker and the Express server.
// `store` is optional: { find, update } (see worker/store.js and server/src/store.js).
import { readToken, readOrderBinding, signOrderBinding, confirmPaidBooking } from './core.js';
import { paymentMode, createOrder, checkoutSignatureValid, readWebhook } from './razorpay.js';

const off = { status: 404, data: { message: 'Online payment is not switched on.' } };

// Step 1: the customer pressed Pay. Create a Razorpay order for this booking's total.
export async function startOrder(env, store, body = {}) {
  if (paymentMode(env) !== 'razorpay') return off;
  const booking = readToken(body.bookingToken);
  if (!booking || !Number.isInteger(booking.total) || booking.total <= 0) return { status: 404, data: { message: 'Booking not found. Please start again.' } };

  if (store) {
    const row = await store.find({ bookingId: booking.bookingId }).catch(() => null);
    if (row?.status === 'Confirmed') return { status: 409, data: { message: 'This booking is already paid.' } };
  }
  let order;
  try {
    order = await createOrder(env, {
      amountPaise: booking.total * 100,
      bookingId: booking.bookingId,
      notes: { bookingId: booking.bookingId, service: booking.serviceName, customer: booking.customer?.name || '' },
    });
    if (order.amount !== booking.total * 100) throw new Error('Razorpay returned a different amount');
  } catch (err) {
    console.error(err);
    return { status: 502, data: { message: 'Could not start the payment. Please try again.' } };
  }
  if (store) await store.update({ bookingId: booking.bookingId }, { razorpayOrderId: order.id }).catch((e) => console.error(e));
  return {
    status: 201,
    data: { orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, orderToken: signOrderBinding(booking.bookingId, order.id) },
  };
}

// Step 2: Razorpay Checkout reports success in the browser. Check the signature before trusting it.
export async function verifyPayment(env, store, body = {}) {
  if (paymentMode(env) !== 'razorpay') return off;
  const booking = readToken(body.bookingToken);
  const binding = readOrderBinding(body.orderToken);
  const orderId = body.razorpay_order_id, paymentId = body.razorpay_payment_id;
  if (!booking || !binding || binding.bookingId !== booking.bookingId || binding.orderId !== orderId) {
    return { status: 400, data: { message: 'Payment details do not match this booking.' } };
  }
  if (!checkoutSignatureValid(env, orderId, paymentId, body.razorpay_signature)) {
    return { status: 400, data: { message: 'The payment could not be verified.' } };
  }
  if (store) {
    await store.update({ bookingId: booking.bookingId }, { status: 'Confirmed', paymentMethod: 'Razorpay', transactionId: paymentId, razorpayOrderId: orderId }).catch((e) => console.error(e));
  }
  return { status: 200, data: { success: true, booking: confirmPaidBooking(booking, { orderId, paymentId }) } };
}

// Step 3: Razorpay's own server tells us the real result (works even if the customer closed the page).
export async function handleWebhook(env, store, rawBody, signature) {
  const ev = readWebhook(env, rawBody, signature);
  if (ev.error) return { status: ev.status, data: { message: ev.error } };
  if (ev.action === 'ignore' || !store) return { status: 200, data: { ok: true, handled: false } };
  try {
    if (ev.action === 'paid') {
      await store.update(
        ev.bookingId ? { bookingId: ev.bookingId } : { orderId: ev.orderId },
        { status: 'Confirmed', paymentMethod: ev.method ? `Razorpay (${ev.method})` : 'Razorpay', transactionId: ev.paymentId, razorpayOrderId: ev.orderId },
      );
    } else if (ev.action === 'failed') {
      // Never move a paid booking back to failed (events can arrive late or twice).
      await store.update({ orderId: ev.orderId }, { status: 'Payment Failed' }, { protectConfirmed: true });
    }
  } catch (err) {
    console.error(err);
    return { status: 500, data: { message: 'Could not record the payment. Razorpay will try again.' } }; // non-2xx makes Razorpay retry
  }
  return { status: 200, data: { ok: true, handled: true } };
}
