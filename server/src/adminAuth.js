// Admin login for the Cloudflare Worker: login page, secure session cookie, logout and lockout.
// Settings (Cloudflare Secrets): ADMIN_EMAIL and ADMIN_PASSWORD. (An older ADMIN_KEY still works as the password.)
import crypto from 'node:crypto';

const COOKIE = 'hp_admin';
const SESSION_SECONDS = 8 * 3600; // stay signed in for 8 hours
const MAX_FAILS = 5, WINDOW_MS = 10 * 60 * 1000, LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // ip -> { times: [...], lockedUntil }

export const credentials = (env) => ({ email: (env.ADMIN_EMAIL || '').trim().toLowerCase(), password: env.ADMIN_PASSWORD || env.ADMIN_KEY || '' });
export const authEnabled = (env) => Boolean(credentials(env).password);

const hmac = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest();
// Compares two strings in constant time, whatever their length.
function safeEqual(a, b) {
  const k = crypto.randomBytes(16);
  return crypto.timingSafeEqual(hmac(k, String(a)), hmac(k, String(b)));
}
// The session is signed with a key made from the password, so changing the password signs everyone out.
const sessionKey = (env) => hmac(credentials(env).password, 'helppora-admin-session-v1');
const sign = (env, payload) => crypto.createHmac('sha256', sessionKey(env)).update(payload).digest('base64url');

export function makeSession(env, email, nowMs = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ e: email, exp: Math.floor(nowMs / 1000) + SESSION_SECONDS })).toString('base64url');
  return `${payload}.${sign(env, payload)}`;
}

function parseCookies(header) {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// Returns { e: email } when the request carries a valid, unexpired session cookie, otherwise null.
export function readSession(env, request) {
  if (!authEnabled(env)) return null;
  const token = parseCookies(request.headers.get('Cookie') || '')[COOKIE];
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const a = Buffer.from(sig), b = Buffer.from(sign(env, payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return s.exp * 1000 > Date.now() ? s : null;
  } catch {
    return null;
  }
}

const cookieHeader = (value, maxAge, secure) => `${COOKIE}=${value}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin', // never leaks the admin address to other sites, and still lets the browser send a proper Origin with forms
};
const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...securityHeaders, ...extra } });

export const shell = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fdeee0;color:#3a2417;font:16px/1.5 system-ui,sans-serif;padding:20px}.card{background:#fff;border:1px solid #ecd9c6;border-radius:22px;padding:32px;width:min(420px,100%);box-shadow:0 20px 50px -25px rgba(92,52,20,.45)}h1{margin:0 0 4px;font-size:1.5rem}p{margin:0 0 18px;color:#7a6253}label{display:block;font-weight:600;margin:14px 0 6px}input{width:100%;padding:12px 14px;border:1.5px solid #e6cdb9;border-radius:12px;font:inherit}input:focus{outline:none;border-color:#bd4607;box-shadow:0 0 0 3px rgba(189,70,7,.15)}.pw{position:relative}.pw button{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:#a24d11;font-weight:600;cursor:pointer;padding:6px 8px}.btn{width:100%;margin-top:20px;background:#bd4607;color:#fff;border:0;border-radius:12px;padding:13px;font:650 1rem system-ui;cursor:pointer}.btn:hover{background:#a63d08}.err{background:#fdecea;color:#b3321f;border-radius:10px;padding:10px 12px;margin:0 0 6px;font-size:.95rem}.links{margin-top:16px;text-align:center;font-size:.95rem}a{color:#a24d11}ol{padding-left:20px;color:#3a2417}li{margin-bottom:6px}.note{background:#fff4d6;border:1px solid #f0d78a;border-radius:10px;padding:10px 12px;font-size:.92rem;color:#6b4e08}</style></head><body><main class="card">${inner}</main></body></html>`;

export function loginPage(error = '') {
  return html(shell('Helppora admin login', `<h1>Helppora admin</h1><p>Sign in to see bookings and enquiries.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/admin/login" autocomplete="on">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required autofocus>
<label for="password">Password</label>
<div class="pw"><input id="password" name="password" type="password" autocomplete="current-password" required><button type="button" id="toggle" aria-label="Show password" aria-pressed="false">Show</button></div>
<button class="btn" type="submit">Sign in</button></form>
<div class="links"><a href="/admin/forgot">Forgot password?</a></div>
<script>var t=document.getElementById('toggle'),p=document.getElementById('password');t.onclick=function(){var s=p.type==='password';p.type=s?'text':'password';t.textContent=s?'Hide':'Show';t.setAttribute('aria-pressed',String(s));t.setAttribute('aria-label',s?'Hide password':'Show password')}</script>`));
}

export function forgotPage() {
  return html(shell('Reset admin password', `<h1>Forgot your password?</h1><p>The password is stored safely in Cloudflare, so it is reset there.</p>
<ol><li>Sign in to Cloudflare and open your Worker.</li><li>Go to <strong>Settings → Variables and Secrets</strong>.</li><li>Edit the secret <strong>ADMIN_PASSWORD</strong> and save a new one.</li><li>Come back here and sign in with the new password.</li></ol>
<p class="note">Changing the password also signs out everyone who was logged in.</p><div class="links"><a href="/admin/login">Back to sign in</a></div>`));
}

export const disabledPage = () => html(shell('Admin is off', '<h1>Admin is switched off</h1><p>Add the secrets <strong>ADMIN_EMAIL</strong> and <strong>ADMIN_PASSWORD</strong> in Cloudflare (Settings → Variables and Secrets) to turn it on.</p>'), 503);

// Signs the visitor in: sets the session cookie and sends them to the dashboard.
export function startSession(request, env, email, location = '/admin') {
  const secure = new URL(request.url).protocol === 'https:';
  return new Response(null, { status: 303, headers: { Location: location, 'Set-Cookie': cookieHeader(makeSession(env, email), SESSION_SECONDS, secure), ...securityHeaders } });
}

// Rejects form posts that come from another website.
export function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  let host;
  try { host = new URL(origin).host; } catch { return false; }
  // The page and the form must be on the same site (same host as the address the visitor used).
  return [new URL(request.url).host, request.headers.get('Host')].filter(Boolean).includes(host);
}
const clientIp = (request) => request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local';

export async function login(request, env) {
  if (!authEnabled(env)) return disabledPage();
  if (!sameOrigin(request)) return new Response('Blocked.', { status: 403 });

  const ip = clientIp(request), now = Date.now();
  const rec = fails.get(ip) || { times: [], lockedUntil: 0 };
  if (rec.lockedUntil > now) return loginPage('Too many wrong attempts. Please try again in about 15 minutes.');

  const form = await request.formData().catch(() => null);
  const email = String(form?.get('email') || '').trim().toLowerCase();
  const password = String(form?.get('password') || '');
  const want = credentials(env);
  const emailOk = safeEqual(email, want.email) || !want.email; // no ADMIN_EMAIL set: only the password is checked
  const passwordOk = safeEqual(password, want.password);

  if (emailOk && passwordOk) {
    fails.delete(ip);
    return startSession(request, env, email || 'admin');
  }
  rec.times = rec.times.filter((t) => now - t < WINDOW_MS);
  rec.times.push(now);
  if (rec.times.length >= MAX_FAILS) { rec.lockedUntil = now + LOCK_MS; rec.times = []; }
  fails.set(ip, rec);
  await sleep(500); // slows down guessing
  return loginPage('Incorrect email or password.');
}

export function logout(request) {
  if (!sameOrigin(request)) return new Response('Blocked.', { status: 403 });
  const secure = new URL(request.url).protocol === 'https:';
  return new Response(null, { status: 303, headers: { Location: '/admin/login', 'Set-Cookie': cookieHeader('', 0, secure), ...securityHeaders } });
}

// ---- First-time setup (only offered by the local server, see server/src/index.js) ----
export function setupPage(error = '') {
  const field = (id, label, auto) => `<label for="${id}">${label}</label><div class="pw"><input id="${id}" name="${id}" type="password" autocomplete="${auto}" minlength="10" required><button type="button" class="tg" data-for="${id}" aria-label="Show password">Show</button></div>`;
  return html(shell('Create your admin login', `<h1>Create your admin login</h1><p>First time here. Choose the email and password you will use to open the dashboard.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/admin/setup" autocomplete="on">
<label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="username" required autofocus>
${field('password', 'Password (at least 10 characters)', 'new-password')}
${field('confirm', 'Repeat the password', 'new-password')}
<button class="btn" type="submit">Create login and open dashboard</button></form>
<p class="note" style="margin-top:16px">Saved only on this computer, in the private file server/.env. Anyone with the password can see your customers' details, so use a long, unique one.</p>
<script>[].forEach.call(document.querySelectorAll('.tg'),function(b){b.onclick=function(){var i=document.getElementById(b.getAttribute('data-for')),s=i.type==='password';i.type=s?'text':'password';b.textContent=s?'Hide':'Show';b.setAttribute('aria-label',s?'Hide password':'Show password')}})</script>`));
}

// Checks the form. Returns { email, password } or { error }.
export function readSetupForm(form) {
  const email = String(form?.get('email') || '').trim();
  const password = String(form?.get('password') || '');
  const confirm = String(form?.get('confirm') || '');
  if (!/^[^\s"'<>]+@[^\s"'<>]+\.[^\s"'<>]+$/.test(email) || email.length > 120) return { error: 'Enter a valid email address.' };
  if (password.length < 10) return { error: 'The password must be at least 10 characters.' };
  if (password.length > 200 || /[\r\n]/.test(password) || password !== password.trim()) return { error: 'The password cannot start or end with a space, or contain a line break.' };
  if (password !== confirm) return { error: 'The two passwords do not match.' };
  return { email, password };
}
