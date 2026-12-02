// Security building blocks: response headers, HTTPS redirect, CORS allow-list, rate limits,
// cross-site request protection and a Content-Security-Policy for the admin pages.
import crypto from 'node:crypto';
import cors from 'cors';

export const securityHeaders = (cfg) => (req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (cfg.prod && req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
};

// In production behind your HTTPS proxy (TRUST_PROXY set), plain http requests are sent to https.
export const httpsRedirect = (cfg) => (req, res, next) => {
  if (!cfg.prod || !cfg.trustProxy || req.secure || req.path === '/healthz') return next();
  const host = cfg.publicBaseUrl ? new URL(cfg.publicBaseUrl).host : req.get('host');
  res.redirect(308, `https://${host}${req.originalUrl}`);
};

// Only the addresses in CORS_ORIGINS may call the public API from a browser. Same-site use needs nothing.
export const corsFor = (cfg) =>
  cors({
    origin(origin, cb) {
      const allowed = !origin || cfg.corsOrigins.includes(origin) || (!cfg.prod && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
      cb(null, allowed);
    },
    credentials: false,
    methods: ['GET', 'POST'],
    maxAge: 600,
  });

// Simple per-visitor limiter (kept in memory). Good enough to stop spam and guessing on one server.
export function rateLimit({ windowMs, max, message = 'Too many requests. Please wait a little and try again.' }) {
  const hits = new Map();
  setInterval(() => { const cut = Date.now() - windowMs; for (const [k, v] of hits) if (v[v.length - 1] < cut) hits.delete(k); }, Math.max(windowMs, 60000)).unref();
  return (req, res, next) => {
    const now = Date.now(), key = req.ip || 'unknown';
    const list = (hits.get(key) || []).filter((t) => t > now - windowMs);
    if (list.length >= max) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ message });
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}

// Blocks state-changing requests that were started by another website.
export function originGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const site = req.get('sec-fetch-site');
  const origin = req.get('origin');
  let ok = !site || site === 'same-origin' || site === 'none';
  if (ok && origin) {
    try { ok = new URL(origin).host === req.get('host'); } catch { ok = false; }
  }
  if (!ok) return res.status(403).type('text').send('Blocked: this request did not come from this website.');
  next();
}

// Sends an admin page with a strict Content-Security-Policy: only our own inline scripts and styles (marked with a nonce) run.
export function sendHtml(res, html, status = 200) {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.status(status).set({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self'`,
  }).send(html.replace(/<(script|style)(\s|>)/g, `<$1 nonce="${nonce}"$2`));
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Safe download header (the file name can contain any characters).
export const attachment = (name) => {
  const ascii = String(name).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};
