// Customer accounts for the website: sign up (collects name, email, mobile, location), log in, and a cookie session.
// Reuses the admin password hashing and lock-out rules. Customers and admins are separate tables and can never act as each other.
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, burnTime, passwordProblem } from './password.js';
import { normEmail, validEmail } from './users.js';

export const SESSION_DAYS = 30;
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

// What the browser may know about a customer (never the password hash).
export const publicCustomer = (c) => (c ? { name: c.name, email: c.email, mobile: c.mobile, location: c.location } : null);

export function validateSignup(body = {}) {
  const name = str(body.name, 100), email = normEmail(str(body.email, 120));
  const mobile = str(body.mobile, 20).replace(/[\s-]/g, ''), location = str(body.location, 300);
  const password = typeof body.password === 'string' ? body.password : '';
  const errors = {};
  if (name.length < 2) errors.name = 'Enter your full name.';
  if (!validEmail(email)) errors.email = 'Enter a valid email address.';
  if (!/^[6-9]\d{9}$/.test(mobile)) errors.mobile = 'Enter a valid 10-digit mobile number.';
  if (location.length < 3) errors.location = 'Enter your address or area.';
  const pw = passwordProblem(password, email);
  if (pw) errors.password = pw;
  return { errors, valid: !Object.keys(errors).length, data: { name, email, mobile, location, password } };
}

// Returns { customer } or { exists: true }.
export async function signUp(repo, data) {
  if (await repo.customerByEmail(data.email)) return { exists: true };
  try {
    const customer = await repo.createCustomer({ ...data, passwordHash: await hashPassword(data.password) });
    return { customer };
  } catch (error) {
    if (error.code === '23505') return { exists: true }; // two sign-ups with the same email at once
    throw error;
  }
}

// { customer } ONLY on success; otherwise { reason: 'invalid' | 'locked' } (same message for wrong email and wrong password).
export async function authenticateCustomer(repo, email, password) {
  const c = await repo.customerByEmail(normEmail(email));
  if (!c || c.disabled) { await burnTime(password); return { reason: 'invalid' }; }
  if (c.lockedUntil && c.lockedUntil > new Date()) { await burnTime(password); return { reason: 'locked' }; }
  if (!(await verifyPassword(password, c.passwordHash))) {
    const r = await repo.recordCustomerLoginFailure(c.id);
    return { reason: r?.locked ? 'locked' : 'invalid' };
  }
  await repo.markCustomerLogin(c.id);
  return { customer: c };
}

export async function createCustomerSession(repo, customer, { ip = '', ua = '' } = {}) {
  const id = crypto.randomBytes(32).toString('base64url');
  await repo.createCustomerSession({ tokenHash: sha256(id), customerId: customer.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86400e3), ip, ua: String(ua).slice(0, 200) });
  return id;
}

export async function readCustomerSession(repo, id) {
  if (typeof id !== 'string' || id.length < 40 || id.length > 100) return null;
  return repo.customerBySession(sha256(id));
}
export const destroyCustomerSession = (repo, id) => repo.deleteCustomerSession(sha256(String(id)));
