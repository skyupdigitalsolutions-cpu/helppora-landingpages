import { Check, X } from 'lucide-react';
import { MessageCircle } from 'lucide-react';
import { rupees } from '../api';
import { whatsappLink } from '../config.js';

// Ready-to-send WhatsApp message with the whole booking, so it reaches Helppora's phone.
function bookingText(b) {
  const c = b.customer;
  const day = new Date(`${c.date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return [
    'Hello Helppora, I have made a booking.',
    `Booking ID: ${b.bookingId}`,
    `Service: ${b.serviceName}`,
    `Customer name: ${c.name}`,
    `Mobile: ${c.mobile}`,
    `Location: ${c.location}`,
    `Preferred date: ${day}`,
    `Preferred time: ${c.time}`,
    c.notes ? `Additional requirements: ${c.notes}` : null,
    `Total: ${rupees(b.total)}${b.payment?.mock ? ' (demo payment)' : ' (paid via Razorpay)'}`,
    `Status: ${b.status}`,
  ].filter(Boolean).join('\n');
}

export default function ResultStep({ booking, success, onRetry, onClose }) {
  const p = booking.payment;
  return (
    <div className="result" aria-live="polite">
      <span className={`result-mark ${success ? 'ok' : 'fail'}`} aria-hidden="true">
        {success ? <Check size={34} strokeWidth={2.6} /> : <X size={34} strokeWidth={2.6} />}
      </span>
      <h2 id="modal-title">{success ? 'Booking confirmed' : 'Payment failed'}</h2>
      <p className="result-sub">
        {success
          ? `Thank you, ${booking.customer.name}. Your assistance request has been received.`
          : p?.failureReason || 'Your payment did not go through. No amount was charged.'}
      </p>

      {success && (
        <div className="booking-id">
          <span>Booking ID</span>
          <strong>{booking.bookingId}</strong>
        </div>
      )}

      <div className="summary">
        <div className="sum-row"><span>Service</span><span>{booking.serviceName}</span></div>
        <div className="sum-row"><span>Customer</span><span>{booking.customer.name}</span></div>
        <div className="sum-row">
          <span>Booking status</span>
          <span className={`status ${success ? 'ok' : 'fail'}`}>{booking.status}</span>
        </div>
        {success && (
          <>
            <div className="sum-row"><span>Amount paid</span><span>{rupees(booking.total)}</span></div>
            <div className="sum-row"><span>{p.mock ? 'Transaction ID' : 'Payment ID'}</span><span>{p.transactionId}</span></div>
          </>
        )}
      </div>
      {success && p.mock && <p className="demo-note">This is a demo booking created with a mock payment.</p>}
      {success && (
        <>
          <a className="btn btn-whatsapp btn-block" href={whatsappLink(bookingText(booking))} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={18} aria-hidden="true" /> Send booking details to Helppora on WhatsApp
          </a>
          <p className="demo-note">Press send in WhatsApp so our team receives your booking.</p>
        </>
      )}

      {success ? (
        <button className="btn btn-primary btn-block" onClick={onClose}>Back to services</button>
      ) : (
        <div className="btn-pair">
          <button className="btn btn-primary" onClick={onRetry}>Try payment again</button>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      )}
    </div>
  );
}
