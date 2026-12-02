const BASE = import.meta.env.VITE_API_URL || '';

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    throw { message: 'Cannot reach the server. Check your connection and try again.' };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw { status: res.status, message: 'Something went wrong. Please try again.', ...(data || {}) };
  if (data === null) throw { message: 'The server sent an unexpected response. Please try again.' };
  return data;
}

export const api = {
  getServices: () => request('/api/services'),
  // Customer accounts. me() says whether accounts are on (enabled) and who is signed in (user, or null).
  me: () => request('/api/auth/me'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request('/api/auth/logout', { method: 'POST', body: '{}' }),
  // Keeps a copy of a Book Now request. Never blocks WhatsApp: gives up after 1.5 seconds or on any error.
  saveRequest: (payload) =>
    Promise.race([
      request('/api/requests', { method: 'POST', body: JSON.stringify(payload), keepalive: true }).catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]),
  createBooking: (payload) => request('/api/bookings', { method: 'POST', body: JSON.stringify(payload) }),
  // Razorpay: step 1 creates the order, step 2 sends back what Razorpay Checkout returned so the server can verify it.
  createRazorpayOrder: (bookingToken) => request('/api/payments/razorpay/order', { method: 'POST', body: JSON.stringify({ bookingToken }) }),
  verifyRazorpay: (payload) => request('/api/payments/razorpay/verify', { method: 'POST', body: JSON.stringify(payload) }),
  // Mock gateway: a 402 still carries the booking, so we treat it as a normal (failed) result.
  payMock: async (payload) => {
    try {
      return await request('/api/payments/mock', { method: 'POST', body: JSON.stringify(payload) });
    } catch (err) {
      if (err.status === 402) return err;
      throw err;
    }
  },
};

export const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
