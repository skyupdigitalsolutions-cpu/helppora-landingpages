// Admin accounts in the database: create, look up, lock out after repeated failures, reset passwords.
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, burnTime } from './password.js';

export const ROLES = ['owner', 'admin'];
export const normEmail = (e) => String(e || '').trim().toLowerCase();
export const validEmail = (e) => /^[^\s"'<>@]+@[^\s"'<>@]+\.[^\s"'<>@]+$/.test(e) && e.length <= 120;
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

export const countUsers = (repo) => repo.countUsers();
export const findUserByEmail = (repo, email) => repo.userByEmail(normEmail(email));
export const findUserById = (repo, id) => repo.userById(id);
export const listUsers = (repo) => repo.listUsers();

export async function createUser(repo, { email, name, role = 'admin', password }) {
  return repo.createUser({ email: normEmail(email), name: String(name || '').trim().slice(0, 80), role: ROLES.includes(role) ? role : 'admin', passwordHash: await hashPassword(password) });
}

// Checks email + password. Returns { user } ONLY on success. On any failure it returns { reason } ('invalid' | 'locked')
// and never a user, so a failure can not be mistaken for a sign-in.
export async function authenticate(repo, email, password) {
  const user = await findUserByEmail(repo, email);
  if (!user || user.disabled) {
    await burnTime(password);
    return { reason: 'invalid' };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await burnTime(password);
    return { reason: 'locked' };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const r = await repo.recordLoginFailure(user.id);
    return { reason: r?.locked ? 'locked' : 'invalid' };
  }
  await repo.markLogin(user.id);
  return { user };
}

export const setPassword = async (repo, userId, password) => repo.setUserPassword(userId, await hashPassword(password));
export const setDisabled = (repo, userId, disabled) => repo.setUserDisabled(userId, disabled);
export const unlock = (repo, userId) => repo.unlockUser(userId);

// ---- password reset links (single use, 30 minutes) ----
export async function createResetToken(repo, user) {
  if ((await repo.recentResetCount(user.id)) >= 3) return null; // at most 3 links per hour per account
  const token = crypto.randomBytes(32).toString('base64url');
  await repo.createResetToken({ tokenHash: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + 30 * 60e3) });
  return token;
}
export async function findResetToken(repo, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  return repo.validResetToken(sha256(token));
}
export const useResetToken = (repo, token) => repo.useResetToken(sha256(token)); // false if it was already used

export const audit = (repo, type, { user = null, email = '', ip = '', ua = '', detail = '' } = {}) =>
  repo.audit({ type, userId: user?.id ?? null, email: email || user?.email || '', ip, ua: String(ua).slice(0, 200), detail: String(detail).slice(0, 300) });
