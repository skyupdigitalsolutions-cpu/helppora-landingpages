import { useState } from 'react';
import { Lock } from 'lucide-react';
import { api, rupees } from '../api';
import { BookingSummary } from './PaymentStep.jsx';

// Loads Razorpay's payment window (Checkout) once.
function loadCheckout() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => reject({ message: 'Could not load the payment window. Check your connection and try again.' });
    document.head.appendChild(s);
  });
}

export default function RazorpayStep({ booking, onResult, setBusy }) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const c = booking.customer;

  const stop = () => {
    setPaying(false);
    setBusy(false);
  };

  const pay = async () => {
    setError('');
    setPaying(true);
    setBusy(true);
    try {
      await loadCheckout();
      const order = await api.createRazorpayOrder(booking.token);
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: 'Helppora',
        description: booking.serviceName,
        prefill: { name: c.name, contact: c.mobile },
        notes: { bookingId: booking.bookingId },
        theme: { color: '#bd4607' },
        // Success in the browser: the server checks the signature before the booking is confirmed.
        handler: async (response) => {
          try {
            const res = await api.verifyRazorpay({ bookingToken: booking.token, orderToken: order.orderToken, ...response });
            onResult(res.booking, true);
          } catch {
            setError(`We could not confirm your payment yet. If money was deducted, please do not pay again. It is usually confirmed within a few minutes, or contact Helppora with booking ID ${booking.bookingId}.`);
            stop();
          }
        },
        modal: { ondismiss: stop },
      });
      rzp.on('payment.failed', (r) => {
        setError(r?.error?.description || 'The payment did not go through. You can try again.');
        stop();
      });
      rzp.open();
    } catch (err) {
      setError(err.message || 'Payment could not be started. Please try again.');
      stop();
    }
  };

  return (
    <div>
      <h2 id="modal-title" className="step-title">Complete your payment</h2>
      <BookingSummary booking={booking} />
      <p className="secure-note">
        <Lock size={16} aria-hidden="true" /> You will pay securely with Razorpay using UPI, card, net banking or wallet. Helppora never sees your card or bank details.
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary btn-block" onClick={pay} disabled={paying}>
        {paying ? (<><span className="spinner" aria-hidden="true" /> Opening secure payment…</>) : `Pay ${rupees(booking.total)} securely`}
      </button>
    </div>
  );
}
