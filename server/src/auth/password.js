// Password hashing with scrypt (built into Node): a different random salt per password, slow on purpose.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const N = 32768, R = 8, P = 1, KEYLEN = 64, MAXMEM = 128 * 1024 * 1024;
const derive = (password, salt, n, r, p, len) => scrypt(String(password).normalize('NFKC'), salt, len, { N: n, r, p, maxmem: MAXMEM });

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, N, R, P, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, key] = parts;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// Used when the email is unknown, so a wrong email takes as long to answer as a wrong password.
let dummy;
export async function burnTime(password) {
  dummy ??= await hashPassword(crypto.randomBytes(8).toString('hex'));
  await verifyPassword(password, dummy);
}

const COMMON = new Set(['password', 'password1', 'password123', '1234567890', 'qwertyuiop', 'iloveyou12', 'admin12345', 'welcome123', 'letmein123', 'helppora123']);
// Returns a message when the password is too weak, otherwise null.
export function passwordProblem(password, email = '') {
  const pw = String(password ?? '');
  if (pw.length < 10) return 'The password must be at least 10 characters.';
  if (pw.length > 200) return 'The password is too long (200 characters at most).';
  if (/[\r\n]/.test(pw)) return 'The password cannot contain a line break.';
  if (new Set(pw).size < 5) return 'Use a password with more variety than that.';
  if (COMMON.has(pw.toLowerCase())) return 'That password is too common. Choose another.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return 'The password should not contain your email name.';
  return null;
}
