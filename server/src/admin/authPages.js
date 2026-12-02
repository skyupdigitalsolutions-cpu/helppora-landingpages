// Pages shown before sign-in: login, forgot password, reset password, first-time setup.
import { shell, esc } from '../adminAuth.js';

const EXTRA = '<style>.okmsg{background:#e1f3e8;color:#2f7a4b;border-radius:10px;padding:10px 12px;margin:0 0 6px;font-size:.95rem}.small{font-size:.85rem;color:#7a6253;margin-top:14px}</style>';
const SHOW = `<script>[].forEach.call(document.querySelectorAll('.tg'),function(b){b.onclick=function(){var i=document.getElementById(b.getAttribute('data-for')),s=i.type==='password';i.type=s?'text':'password';b.textContent=s?'Hide':'Show';b.setAttribute('aria-label',s?'Hide password':'Show password')}})</script>`;
const pwField = (id, label, auto, extra = '') => `<label for="${id}">${label}</label><div class="pw"><input id="${id}" name="${id}" type="password" autocomplete="${auto}" required ${extra}><button type="button" class="tg" data-for="${id}" aria-label="Show password">Show</button></div>`;
const safeNext = (n) => (typeof n === 'string' && /^\/admin(\/[A-Za-z0-9._~%\/-]*)?$/.test(n) && !n.includes('//') && !n.includes('..') ? n : '');

export function loginPage({ error = '', info = '', next = '', hint = '' } = {}) {
  return shell('Helppora admin login', `${EXTRA}<h1>Helppora admin</h1><p>Sign in to open the dashboard.</p>
${info ? `<div class="okmsg" role="status">${esc(info)}</div>` : ''}${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}${hint ? `<div class="note">${esc(hint)}</div>` : ''}
<form method="post" action="/admin/login" autocomplete="on"><input type="hidden" name="next" value="${esc(safeNext(next))}">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required autofocus>
${pwField('password', 'Password', 'current-password')}
<button class="btn" type="submit">Sign in</button></form>
<div class="links"><a href="/admin/forgot">Forgot password?</a></div>${SHOW}`);
}

export function forgotPage({ configured }) {
  if (!configured) {
    return shell('Reset admin password', `${EXTRA}<h1>Forgot your password?</h1><p>Password reset emails are not set up on this server, so a person with access to the server resets it.</p>
<ol><li>Open a terminal on the server, in the <strong>server</strong> folder.</li><li>Run: <strong>npm run admin -- password you@example.com</strong></li><li>Type the new password when asked, then sign in.</li></ol>
<p class="note">Resetting a password also signs that admin out of every device.</p><div class="links"><a href="/admin/login">Back to sign in</a></div>`);
  }
  return shell('Reset admin password', `${EXTRA}<h1>Forgot your password?</h1><p>Enter your admin email. If it belongs to an admin, we will email a link that works once for 30 minutes.</p>
<form method="post" action="/admin/forgot"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required autofocus><button class="btn" type="submit">Email me a reset link</button></form>
<div class="links"><a href="/admin/login">Back to sign in</a></div>`);
}
export const forgotSentPage = () => shell('Check your email', `${EXTRA}<h1>Check your email</h1><div class="okmsg">If that email belongs to an admin, a reset link is on its way. It works once and expires in 30 minutes.</div><div class="links"><a href="/admin/login">Back to sign in</a></div>`);

export function resetPage({ token, error = '' }) {
  return shell('Choose a new password', `${EXTRA}<h1>Choose a new password</h1><p>At least 10 characters. You will be signed out everywhere and asked to sign in again.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/admin/reset"><input type="hidden" name="token" value="${esc(token)}">${pwField('password', 'New password', 'new-password', 'minlength="10"')}${pwField('confirm', 'Repeat the password', 'new-password', 'minlength="10"')}
<button class="btn" type="submit">Save new password</button></form>${SHOW}`);
}
export const resetInvalidPage = () => shell('Link not valid', `${EXTRA}<h1>This link is not valid</h1><p>It may have expired or already been used. Ask for a new one.</p><div class="links"><a href="/admin/forgot">Send a new link</a> · <a href="/admin/login">Sign in</a></div>`);

export function setupPage({ error = '' } = {}) {
  return shell('Create your admin login', `${EXTRA}<h1>Create your admin login</h1><p>First time here. This account will be the owner.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/admin/setup"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" maxlength="80"><label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="username" required autofocus>
${pwField('password', 'Password (at least 10 characters)', 'new-password', 'minlength="10"')}${pwField('confirm', 'Repeat the password', 'new-password', 'minlength="10"')}
<button class="btn" type="submit">Create login and open dashboard</button></form>
<p class="small">This page only works on your own computer, and only until the first account exists. On a server, create the first admin with <strong>npm run admin -- create</strong>.</p>${SHOW}`);
}

export const databaseMissingPage = () => shell('Database needed', `${EXTRA}<h1>Database needed</h1><p>The admin area stores accounts, sessions, leads, chats and files in your Supabase database.</p>
<ol><li>In Supabase, run <strong>supabase-setup.sql</strong> once (SQL Editor).</li><li>Copy the database connection string (Project Settings, Database) into <strong>server/.env</strong> as <strong>DATABASE_URL=...</strong></li><li>Restart the server.</li></ol><p class="note">Until then the admin pages stay closed. Nothing is exposed.</p>`);
export const errorPage = (text) => shell('Something went wrong', `<h1>Something went wrong</h1><p>${esc(text)}</p><div class="links"><a href="/admin">Back to the dashboard</a></div>`);
