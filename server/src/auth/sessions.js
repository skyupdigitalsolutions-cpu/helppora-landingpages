// Server-side sessions in the database. The browser only holds a random id (in an HttpOnly cookie);
// the database holds its hash. Sessions end after an idle period and after a maximum age, and survive server restarts.
import crypto from 'node:crypto';

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const TOUCH_EVERY_MS = 60 * 1000;

export async function createSession(repo, cfg, user, { ip = '', ua = '' } = {}) {
  const id = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const absolute = new Date(now + cfg.sessionMaxHours * 3600e3);
  await repo.createSession({ tokenHash: sha256(id), userId: user.id, expiresAt: new Date(Math.min(now + cfg.sessionIdleMinutes * 60e3, absolute.getTime())), absoluteExpiresAt: absolute, ip, ua: String(ua).slice(0, 200) });
  return id;
}

// Returns the session when it is valid (and extends the idle timer), otherwise null.
export async function readSession(repo, cfg, id) {
  if (typeof id !== 'string' || id.length < 40 || id.length > 100) return null;
  const hash = sha256(id);
  const s = await repo.sessionByHash(hash);
  const now = Date.now();
  if (!s || s.expiresAt.getTime() <= now || s.absoluteExpiresAt.getTime() <= now) {
    if (s) await repo.deleteSession(hash);
    return null;
  }
  if (now - s.lastActiveAt.getTime() > TOUCH_EVERY_MS) {
    const expiresAt = new Date(Math.min(now + cfg.sessionIdleMinutes * 60e3, s.absoluteExpiresAt.getTime()));
    await repo.touchSession(hash, expiresAt);
    s.expiresAt = expiresAt;
  }
  return s;
}

export const destroySession = (repo, id) => repo.deleteSession(sha256(String(id)));
// Signs a user out everywhere (optionally keeping the session they are using right now).
export const destroyUserSessions = (repo, userId, keepId = null) => repo.deleteUserSessions(userId, keepId ? sha256(keepId) : null);
export const countUserSessions = (repo, userId) => repo.countUserSessions(userId);
