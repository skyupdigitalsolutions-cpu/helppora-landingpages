// Pages for signed-in admins. Everything that comes from customers or the database goes through esc().
import { esc, frame, when, inr, sourceLabel, statusClass, contactLinks, phoneDigits } from '../adminView.js';
import { LEAD_STATUSES } from '../pgStore.js';

const CONFIRM = `<script>document.addEventListener('submit',function(e){var m=e.target.getAttribute('data-confirm');if(m&&!confirm(m))e.preventDefault()})</script>`;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const sel = (name, options, current, label) => `<div class="f"><label for="${name}">${label}</label><select id="${name}" name="${name}">${options.map(([v, t]) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
const page = (o, title, active, content) => frame({ title, active, user: o.user, content, storeName: 'Supabase', nav: o.nav, flash: o.flash, note: o.note });

// ---------- dashboard extras ----------
export function dashboardExtras({ leads, wa, files, unread, recent, waConfigured }) {
  const card = (cls, n, label, small = '', href = '') => `<${href ? `a href="${href}" style="text-decoration:none;color:inherit"` : 'div'} class="stat ${cls}"><div class="n">${n}</div><div class="l">${label}</div>${small ? `<small>${small}</small>` : ''}</${href ? 'a' : 'div'}>`;
  const lead = LEAD_STATUSES.map((s) => card(s === 'Converted' ? 'g' : s === 'Rejected' ? 'r' : s === 'New' ? 'o' : '', leads[s] || 0, `Leads: ${esc(s)}`, '', '/admin/bookings')).join('');
  return `<h2>Leads</h2><div class="cards">${lead}</div>
<h2>Messages, files and alerts</h2><div class="cards">
${card('o', wa.conversations, 'WhatsApp chats', waConfigured ? `${wa.messages} messages` : 'sending not set up yet', '/admin/whatsapp')}
${card(wa.unread ? 'r' : '', wa.unread, 'Unread WhatsApp messages', '', '/admin/whatsapp')}
${card('', files.count, 'Uploaded files', kb(files.bytes), '/admin/files')}
${card(unread ? 'r' : '', unread, 'Unread notifications', '', '/admin/notifications')}</div>
<div class="panel" style="margin-bottom:18px"><h2>Latest notifications</h2>${recent.length ? recent.map((n) => `<a class="noti${n.read ? '' : ' unread'}" href="${esc(n.link || '/admin/notifications')}" style="text-decoration:none;color:inherit"><span>${esc(n.title)}<br><small>${esc(n.body)}</small></span><small>${esc(when(n.createdAt))}</small></a>`).join('') : '<div class="empty">Nothing yet. New enquiries, payments and WhatsApp messages show up here.</div>'}</div>`;
}

// ---------- one booking / enquiry ----------
export function recordPage(o, rec, users) {
  const who = users.filter((u) => !u.disabled).map((u) => [u.email, `${u.name || u.email} (${u.role})`]);
  const dl = (rows) => `<dl class="kv">${rows.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const details = dl([
    ['From', esc(sourceLabel(rec.source))], ['Service', `${esc(rec.serviceName)} <small>(${esc(rec.section)})</small>`], ['Customer', esc(rec.name)], ['Mobile', esc(rec.mobile)], ['Email', esc(rec.email)],
    ['Address / location', esc(rec.location)], ['Preferred date', esc(rec.date)], ['Preferred time', esc(rec.time)], ['Customer notes', esc(rec.notes)],
    ['Total', esc(inr(rec.total))], ['Payment', esc(rec.paymentMethod)], ['Transaction', esc(rec.transactionId)], ['Created', esc(when(rec.createdAt))],
    ['Payment status', `<span class="st ${statusClass(rec.status)}">${esc(rec.status)}</span>`],
  ]);
  const notes = [...rec.internalNotes].reverse().map((n) => `<div class="noti"><span>${esc(n.text)}<br><small>${esc(n.by)}</small></span><small>${esc(when(n.at))}</small></div>`).join('');
  const content = `<h1>${esc(rec.bookingId)}</h1><p class="sub"><a href="/admin/bookings">&larr; All bookings &amp; enquiries</a></p>${contactLinks(rec) ? `<p>${contactLinks(rec)}</p>` : ''}
<div class="row2"><div class="panel"><h2>Details</h2>${details}</div>
<div class="panel"><h2>Lead</h2><form method="post" action="/admin/records/${encodeURIComponent(rec.bookingId)}/lead">
${sel('leadStatus', LEAD_STATUSES.map((s) => [s, s]), rec.leadStatus, 'Lead status')}${sel('assignedTo', [['', 'Nobody'], ...who], rec.assignedTo, 'Assigned to')}<button class="btn2" type="submit">Save</button></form>
<h2 style="margin-top:22px">Internal notes</h2><p class="sub" style="margin:0 0 10px">Only admins see these.</p>
<form method="post" action="/admin/records/${encodeURIComponent(rec.bookingId)}/note"><div class="f"><label for="text">Add a note</label><textarea id="text" name="text" rows="3" maxlength="2000" required></textarea></div><button class="btn2" type="submit">Add note</button></form>
<div style="margin-top:12px">${notes || '<div class="empty">No notes yet.</div>'}</div></div></div>`;
  return page(o, rec.bookingId, 'list', content);
}

// ---------- website customers (sign-ups) ----------
export function customersPage(o, customers, q) {
  const rows = customers.map((c) => `<tr><td><strong>${esc(c.name)}</strong>${c.disabled ? ' <span class="st bad">disabled</span>' : ''}<br><small>${esc(c.email)}</small></td><td>${esc(c.mobile)}${contactLinks(c) ? `<br>${contactLinks({ mobile: c.mobile, email: '' })}` : ''}</td><td>${esc(c.location)}</td><td>${esc(when(c.createdAt))}</td><td>${esc(c.lastLoginAt ? when(c.lastLoginAt) : 'Never')}</td></tr>`).join('');
  const content = `<h1>Customers</h1><p class="sub">People who signed up on the website. Their saved details pre-fill every booking. Passwords are never shown or stored in readable form.</p>
<form class="tools" method="get" action="/admin/customers"><input name="q" value="${esc(q)}" placeholder="Search name, email, mobile or address" aria-label="Search"><button class="btn2" type="submit">Search</button></form>
<p class="sub">${customers.length} shown</p>
<div class="wrap">${customers.length ? `<table style="min-width:720px"><thead><tr><th>Customer</th><th>Mobile</th><th>Address / location</th><th>Signed up</th><th>Last login</th></tr></thead><tbody>${rows}</tbody></table>` : `<div class="empty">${q ? 'No customers match your search.' : 'No sign-ups yet. They appear here after someone creates an account on the website.'}</div>`}</div>`;
  return page(o, 'Customers', 'cust', content);
}

// ---------- WhatsApp ----------
export function whatsappListPage(o, convs, q) {
  const rows = convs.map((c) => `<tr><td><a href="/admin/whatsapp/${c.id}"><strong>${esc(c.name || '+' + c.waId)}</strong></a><br><small>+${esc(c.waId)}</small></td><td>${esc(c.lastDirection === 'out' ? 'You: ' : '')}${esc(c.lastMessageText || '')}</td><td>${esc(when(c.lastMessageAt))}</td><td>${c.unread ? `<span class="st bad">${c.unread} unread</span>` : ''}</td><td>${esc(c.assignedTo || '')}</td></tr>`).join('');
  const content = `<h1>WhatsApp inbox</h1><p class="sub">Customer conversations received on your WhatsApp Business number.</p>
${o.waConfigured ? '' : '<p class="note">Replying from here needs the WhatsApp keys on the server (see Settings). Incoming messages appear once the webhook is connected.</p>'}
<form class="tools" method="get" action="/admin/whatsapp"><input name="q" value="${esc(q)}" placeholder="Search by name or number" aria-label="Search"><button class="btn2" type="submit">Search</button></form>
<div class="wrap">${convs.length ? `<table style="min-width:640px"><thead><tr><th>Customer</th><th>Last message</th><th>When</th><th></th><th>Assigned</th></tr></thead><tbody>${rows}</tbody></table>` : `<div class="empty">${q ? 'No chats match your search.' : 'No conversations yet.'}</div>`}</div>`;
  return page(o, 'WhatsApp inbox', 'wa', content);
}

export function whatsappThreadPage(o, conv, msgs, users) {
  const media = (m) => (m.media?.id ? `<div><a href="/admin/whatsapp/media/${m.id}">📎 ${esc(m.media.filename || m.type)}${m.media.mime ? ` (${esc(m.media.mime)})` : ''}</a></div>` : '');
  const thread = msgs.map((m) => `<div class="msg ${m.direction === 'out' ? 'out' : 'in'}">${media(m)}${esc(m.text)}<small>${esc(when(m.timestamp))}${m.direction === 'out' ? ` · ${esc(m.status || '')}${m.error ? ' · ' + esc(m.error) : ''}${m.sentBy ? ' · ' + esc(m.sentBy) : ''}` : ''}</small></div>`).join('');
  const who = users.filter((u) => !u.disabled).map((u) => [u.email, `${u.name || u.email}`]);
  const content = `<h1>${esc(conv.name || '+' + conv.waId)}</h1><p class="sub"><a href="/admin/whatsapp">&larr; All chats</a> · +${esc(conv.waId)} · <a href="https://wa.me/${esc(phoneDigits(conv.waId) || conv.waId)}" target="_blank" rel="noopener noreferrer">Open in WhatsApp</a></p>
<div class="row2" style="grid-template-columns:2fr 1fr"><div class="panel"><div class="thread" id="thread">${thread || '<div class="empty">No messages yet.</div>'}</div>
${o.waConfigured ? `<form method="post" action="/admin/whatsapp/${conv.id}/reply" style="margin-top:12px"><div class="f"><label for="text">Reply</label><textarea id="text" name="text" rows="3" maxlength="4000" required></textarea></div><button class="btn2" type="submit">Send on WhatsApp</button></form><p class="sub" style="margin-top:8px">WhatsApp only allows free-form replies within 24 hours of the customer's last message.</p>` : '<p class="note" style="margin-top:12px">Sending is not set up on the server yet. Add the WhatsApp keys (see Settings).</p>'}</div>
<div class="panel"><h2>Assign</h2><form method="post" action="/admin/whatsapp/${conv.id}/assign">${sel('assignedTo', [['', 'Nobody'], ...who], conv.assignedTo || '', 'Assigned to')}<button class="btn2" type="submit">Save</button></form></div></div>
<script>var t=document.getElementById('thread');if(t)t.scrollTop=t.scrollHeight</script>`;
  return page(o, conv.name || conv.waId, 'wa', content);
}

// ---------- files ----------
export function filesPage(o, files, categories, { q, category, maxMb, allowed }) {
  const rows = files.map((f) => `<tr><td>${esc(f.name)}</td><td>${esc(f.category)}</td><td>${esc(f.mime)}</td><td>${kb(f.size)}</td><td>${esc(when(f.uploadedAt))}</td><td>${esc(f.uploadedBy)}</td><td><a class="btn2 ghost" href="/admin/files/${f.id}/download">Download</a> ${o.canDelete(f) ? `<form class="inline" method="post" action="/admin/files/${f.id}/delete" data-confirm="Delete this file permanently?"><button class="btn2 danger" type="submit">Delete</button></form>` : ''}</td></tr>`).join('');
  const content = `<h1>Files</h1><p class="sub">Documents stored securely. Up to ${maxMb} MB each.</p>
<div class="panel" style="margin-bottom:18px"><h2>Upload</h2><form method="post" action="/admin/files" enctype="multipart/form-data">
<div class="f"><label for="files">Choose files</label><input id="files" type="file" name="files" multiple required></div>
<div class="f"><label for="category">Folder / category</label><input id="category" name="category" list="cats" maxlength="40" placeholder="General"><datalist id="cats">${categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
<button class="btn2" type="submit">Upload</button><p class="sub" style="margin:8px 0 0">Allowed: ${esc(allowed.join(', '))}</p></form></div>
<form class="tools" method="get" action="/admin/files"><input name="q" value="${esc(q)}" placeholder="Search file names" aria-label="Search files"><select name="category" aria-label="Category" class="chip"><option value="">All folders</option>${categories.map((c) => `<option value="${esc(c)}"${c === category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select><button class="btn2" type="submit">Filter</button></form>
<div class="wrap">${files.length ? `<table style="min-width:760px"><thead><tr><th>Name</th><th>Folder</th><th>Type</th><th>Size</th><th>Uploaded</th><th>By</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">No files yet.</div>'}</div>${CONFIRM}`;
  return page(o, 'Files', 'files', content);
}

// ---------- notifications ----------
export function notificationsPage(o, items) {
  const list = items.map((n) => `<div class="noti${n.read ? '' : ' unread'}"><span><a href="${esc(n.link || '/admin/notifications')}">${esc(n.title)}</a><br><small>${esc(n.body)}</small></span><span style="text-align:right"><small>${esc(when(n.createdAt))}</small>${n.read ? '' : `<form class="inline" method="post" action="/admin/notifications/read"><input type="hidden" name="id" value="${n.id}"> <button class="btn2 ghost" type="submit">Mark read</button></form>`}</span></div>`).join('');
  const content = `<h1>Notifications</h1><p class="sub">New enquiries and bookings, payments and WhatsApp messages.</p>
${items.some((n) => !n.read) ? '<form method="post" action="/admin/notifications/read"><input type="hidden" name="all" value="1"><button class="btn2" type="submit">Mark all as read</button></form><br>' : ''}
<div class="panel" style="padding:0">${list || '<div class="empty">No notifications yet.</div>'}</div>`;
  return page(o, 'Notifications', 'noti', content);
}

// ---------- settings ----------
export function settingsPage(o, { me, users, sessions, cfg, audit, baseUrl, integrations }) {
  const isOwner = me.role === 'owner';
  const userRows = users.map((u) => `<tr><td>${esc(u.name || '')}<br><small>${esc(u.email)}</small></td><td>${esc(u.role)}</td><td>${u.disabled ? '<span class="st bad">disabled</span>' : u.lockedUntil && u.lockedUntil > new Date() ? '<span class="st wait">locked</span>' : '<span class="st ok">active</span>'}</td><td>${esc(u.lastLoginAt ? when(u.lastLoginAt) : 'never')}</td><td>${String(u.id) === String(me.id) ? '<small>you</small>' : `<form class="inline" method="post" action="/admin/settings/users/${u.id}/${u.disabled ? 'enable' : 'disable'}" data-confirm="${u.disabled ? 'Enable' : 'Disable'} this admin?"><button class="btn2 ghost" type="submit">${u.disabled ? 'Enable' : 'Disable'}</button></form> <form class="inline" method="post" action="/admin/settings/users/${u.id}/unlock"><button class="btn2 ghost" type="submit">Unlock</button></form>`}</td></tr>`).join('');
  const userAdmin = isOwner ? `<div class="panel" style="margin-bottom:18px"><h2>Admin users</h2><div class="wrap" style="margin-bottom:14px"><table style="min-width:560px"><thead><tr><th>Admin</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>${userRows}</tbody></table></div>
<h2>Add an admin</h2><form method="post" action="/admin/settings/users"><div class="row2"><div class="f"><label for="uname">Name</label><input id="uname" name="name" maxlength="80"></div><div class="f"><label for="uemail">Email</label><input id="uemail" name="email" type="email" required></div></div>
<div class="row2"><div class="f"><label for="upass">Starting password (at least 10 characters)</label><input id="upass" name="password" type="password" minlength="10" autocomplete="new-password" required></div>${sel('role', [['admin', 'Admin'], ['owner', 'Owner (can manage admins)']], 'admin', 'Role')}</div><button class="btn2" type="submit">Create admin</button></form>
<p class="sub" style="margin-top:12px">To reset someone's password run <strong>npm run admin -- password their@email</strong> on the server.</p></div>
<div class="panel" style="margin-bottom:18px"><h2>Recent security events</h2><div class="wrap"><table style="min-width:520px"><thead><tr><th>When</th><th>Event</th><th>Who</th><th>From</th></tr></thead><tbody>${audit.map((a) => `<tr><td>${esc(when(a.createdAt))}</td><td>${esc(a.type)}${a.detail ? `<br><small>${esc(a.detail)}</small>` : ''}</td><td>${esc(a.email)}</td><td><small>${esc(a.ip)}</small></td></tr>`).join('') || '<tr><td colspan="4">Nothing yet.</td></tr>'}</tbody></table></div></div>` : '';
  const yes = (b) => (b ? '<span class="st ok">connected</span>' : '<span class="st wait">not set up</span>');
  const content = `<h1>Settings</h1><p class="sub">Signed in as ${esc(me.name || me.email)} · ${esc(me.email)} · ${esc(me.role)}</p>
<div class="row2" style="margin-bottom:18px"><div class="panel"><h2>Change password</h2><form method="post" action="/admin/settings/password">
<div class="f"><label for="cur">Current password</label><input id="cur" name="current" type="password" autocomplete="current-password" required></div>
<div class="f"><label for="new">New password (at least 10 characters)</label><input id="new" name="password" type="password" minlength="10" autocomplete="new-password" required></div>
<div class="f"><label for="con">Repeat the new password</label><input id="con" name="confirm" type="password" minlength="10" autocomplete="new-password" required></div><button class="btn2" type="submit">Change password</button></form></div>
<div class="panel"><h2>Sessions</h2><p>You are signed in on <strong>${sessions}</strong> device${sessions === 1 ? '' : 's'}. You are signed out automatically after ${cfg.sessionIdleMinutes} minutes without activity, and after ${cfg.sessionMaxHours} hours at most.</p>
<form method="post" action="/admin/settings/signout-all" data-confirm="Sign out everywhere else?"><button class="btn2 ghost" type="submit">Sign out of all other devices</button></form></div></div>
${userAdmin}
<div class="panel"><h2>Connections</h2><dl class="kv"><dt>Database</dt><dd>${yes(true)} Supabase (Postgres)</dd><dt>WhatsApp receiving</dt><dd>${yes(integrations.waWebhook)} webhook address: <strong>${esc(baseUrl)}/api/whatsapp/webhook</strong></dd><dt>WhatsApp sending</dt><dd>${yes(integrations.waSend)}</dd><dt>Reset emails</dt><dd>${yes(integrations.smtp)}</dd><dt>File uploads</dt><dd>Stored in your database / Supabase Storage, up to ${cfg.maxUploadMb} MB each</dd></dl>
<p class="sub" style="margin-top:10px">Secret keys are set on the server and are never shown here.</p></div>${CONFIRM}`;
  return page(o, 'Settings', 'settings', content);
}
