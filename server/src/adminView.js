// Pure functions (no file or database access) that draw the admin pages and the CSV.
// Used by both the Express server and the Cloudflare Worker.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Turns a booking object into one flat row.
export function flattenBooking(b) {
  const c = b.customer || {}, p = b.payment || {};
  return {
    bookingId: b.bookingId, createdAt: b.createdAt, source: b.source || 'popup',
    section: b.manager === 'inside' ? 'Inside House Manager' : b.manager === 'outside' ? 'Outside House Manager' : '',
    serviceName: b.serviceName || '', name: c.name || '', mobile: c.mobile || '', email: c.email || '',
    location: c.location || '', date: c.date || '', time: c.time || '', notes: c.notes || '',
    amount: b.amount ?? null, total: b.total ?? null, paymentMethod: p.method || '', transactionId: p.transactionId || '',
    status: b.status || '',
  };
}

export const TZ = 'Asia/Kolkata';
export const when = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }) : ''; };
export const inr = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
export const sourceLabel = (s) => (s === 'form' ? 'Book Now form' : 'Service popup');
export const statusClass = (s) => (s === 'Confirmed' ? 'ok' : s === 'Payment Failed' ? 'bad' : 'wait');

// ---------- numbers shown on the dashboard (all computed from the real records) ----------
export function computeStats(rows, nowMs = Date.now(), days = 14) {
  const dayKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
  const today = dayKey(nowMs);
  const series = [];
  for (let i = days - 1; i >= 0; i--) series.push({ day: dayKey(nowMs - i * 864e5), bookings: 0, enquiries: 0 });
  const at = Object.fromEntries(series.map((s, i) => [s.day, i]));
  const st = { total: rows.length, today: 0, week: 0, bookings: 0, enquiries: 0, confirmed: 0, awaiting: 0, failed: 0, collected: 0, demoPayments: false, byStatus: {}, byService: {}, series };
  for (const r of rows) {
    const isForm = r.source === 'form';
    if (isForm) st.enquiries++; else st.bookings++;
    st.byStatus[r.status || 'Unknown'] = (st.byStatus[r.status || 'Unknown'] || 0) + 1;
    st.byService[r.serviceName || 'Unknown'] = (st.byService[r.serviceName || 'Unknown'] || 0) + 1;
    const t = Date.parse(r.createdAt);
    if (!isNaN(t)) {
      if (dayKey(t) === today) st.today++;
      if (nowMs - t < 7 * 864e5) st.week++;
      const k = dayKey(t);
      if (k in at) series[at[k]][isForm ? 'enquiries' : 'bookings']++;
    }
    if (r.status === 'Confirmed') {
      st.confirmed++;
      st.collected += Number(r.total) || 0;
      if (!String(r.paymentMethod || '').startsWith('Razorpay')) st.demoPayments = true;
    } else if (r.status === 'Payment Failed') st.failed++;
    else if (r.status === 'Awaiting Payment') st.awaiting++;
  }
  return st;
}

// ---------- page frame ----------
export const CSS = `
:root{--bg:#fdeee0;--card:#fff;--text:#3a2417;--soft:#7a6253;--line:#ecd9c6;--head:#fbf4e9;--orange:#bd4607;--green:#176b40;--okbg:#e1f3e8;--ok:#2f7a4b;--badbg:#fdecea;--bad:#b3321f;--waitbg:#fff4d6;--wait:#6b4e08;--side:#3a2417}
@media (prefers-color-scheme:dark){:root{--bg:#1d130d;--card:#2a1c14;--text:#f6e9dc;--soft:#c7ad98;--line:#44301f;--head:#34241a;--orange:#ff8a4c;--green:#5ccf93;--okbg:#17382a;--ok:#7fe0aa;--badbg:#401c17;--bad:#ff9b8c;--waitbg:#40330f;--wait:#f3d27a;--side:#120b07}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--orange)}.badge{float:right;background:#ff6b3d;color:#fff;border-radius:999px;font-size:.72rem;padding:1px 8px;margin-top:2px}.flash{padding:10px 14px;border-radius:10px;margin:0 0 16px;font-weight:600}.flash.ok{background:var(--okbg);color:var(--ok)}.flash.bad{background:var(--badbg);color:var(--bad)}.app{display:grid;grid-template-columns:230px 1fr;min-height:100vh}
.side{background:var(--side);color:#f6e9dc;padding:22px 16px;display:flex;flex-direction:column;gap:4px;position:sticky;top:0;height:100vh}
.brand{font-weight:800;font-size:1.25rem;letter-spacing:-.5px;margin:0 8px 18px}.brand span{color:#8bd45a}
.side a.nav{display:block;color:#f6e9dc;text-decoration:none;padding:10px 12px;border-radius:10px;font-weight:600}.side a.nav:hover{background:#ffffff1a}.side a.nav.on{background:var(--orange);color:#fff}
.who{margin-top:auto;font-size:.85rem;color:#d9c3b0;padding:8px}.who form{margin-top:8px}.who button,.top button.out{background:none;border:1.5px solid #ffffff55;color:#fff;border-radius:10px;padding:7px 14px;font-weight:600;cursor:pointer;width:100%}.who button:hover{background:#ffffff1a}
main{padding:26px;min-width:0}h1{margin:0}h2{margin:0 0 12px;font-size:1.1rem}.sub{color:var(--soft);margin:2px 0 20px}
.note{background:var(--waitbg);color:var(--wait);border:1px solid #f0d78a55;padding:10px 14px;border-radius:10px;margin:0 0 16px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:14px;margin-bottom:18px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px}.stat .n{font-size:1.9rem;font-weight:800;line-height:1.1}.stat .l{color:var(--soft);font-size:.9rem;margin-top:2px}.stat small{color:var(--soft);display:block;margin-top:4px;font-size:.78rem}
.stat.o .n{color:var(--orange)}.stat.g .n{color:var(--green)}.stat.r .n{color:var(--bad)}
.grid2{display:grid;grid-template-columns:2fr 1fr;gap:14px;margin-bottom:18px}.panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;min-width:0}
.legend{display:flex;gap:16px;font-size:.85rem;color:var(--soft);margin-top:8px}.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.bars{display:grid;gap:10px}.bar .t{display:flex;justify-content:space-between;font-size:.9rem;margin-bottom:3px}.bar .tr{height:9px;background:var(--head);border-radius:99px;overflow:hidden}.bar .tr b{display:block;height:100%;border-radius:99px;background:var(--orange)}
svg text{fill:var(--soft);font-size:11px}svg .grid{stroke:var(--line)}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:16px}table{border-collapse:collapse;width:100%;min-width:900px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{background:var(--head);font-size:13px;white-space:nowrap}tr:last-child td{border-bottom:0}
small{color:var(--soft)}.st{padding:2px 10px;border-radius:999px;font-size:13px;font-weight:600;white-space:nowrap}.ok{background:var(--okbg);color:var(--ok)}.bad{background:var(--badbg);color:var(--bad)}.wait{background:var(--waitbg);color:var(--wait)}
.act{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.act a{font-size:.78rem;border:1px solid var(--line);border-radius:8px;padding:2px 8px;text-decoration:none;font-weight:600}
.tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}.tools input{flex:1;min-width:200px;padding:10px 14px;border:1.5px solid var(--line);border-radius:12px;font:inherit;background:var(--card);color:var(--text)}
.chip{border:1.5px solid var(--line);background:var(--card);color:var(--text);border-radius:999px;padding:6px 14px;font:inherit;font-size:.88rem;cursor:pointer}.chip.on{background:var(--orange);border-color:var(--orange);color:#fff}
.btn{background:var(--orange);color:#fff;padding:9px 16px;border-radius:10px;text-decoration:none;font-weight:600}.empty{padding:34px;text-align:center;color:var(--soft)}
form.inline{display:inline}.f{display:grid;gap:6px;margin-bottom:12px}.f label{font-weight:600;font-size:.9rem}.f input,.f select,.f textarea{width:100%;padding:10px 12px;border:1.5px solid var(--line);border-radius:10px;font:inherit;background:var(--card);color:var(--text)}.btn2{background:var(--orange);color:#fff;border:0;border-radius:10px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}.btn2.ghost{background:none;color:var(--orange);border:1.5px solid var(--orange)}.btn2.danger{background:var(--bad);color:#fff}.kv{display:grid;grid-template-columns:150px 1fr;gap:6px 14px}.kv dt{color:var(--soft)}.kv dd{margin:0;overflow-wrap:anywhere}.thread{display:flex;flex-direction:column;gap:8px;max-height:60vh;overflow-y:auto;padding:6px}.msg{max-width:78%;padding:9px 13px;border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere}.msg.in{background:var(--head);align-self:flex-start}.msg.out{background:var(--orange);color:#fff;align-self:flex-end}.msg small{display:block;opacity:.75;margin-top:3px}.msg.out small{color:#fff}.row2{display:grid;grid-template-columns:1fr 1fr;gap:14px}.noti{display:flex;gap:10px;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--line)}.noti.unread{background:var(--head);font-weight:600}.lead{padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;background:var(--head);white-space:nowrap}.lead.l-converted{background:var(--okbg);color:var(--ok)}.lead.l-rejected{background:var(--badbg);color:var(--bad)}.lead.l-new{background:var(--waitbg);color:var(--wait)}
@media (max-width:900px){.row2{grid-template-columns:1fr}.app{grid-template-columns:1fr}.side{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;padding:12px}.brand{margin:0 12px 0 4px}.who{margin:0 0 0 auto;padding:0}.who form{margin:0}.grid2{grid-template-columns:1fr}main{padding:16px}}
`;

export const DEFAULT_NAV = [{ href: '/admin', label: 'Dashboard', key: 'dash' }, { href: '/admin/bookings', label: 'Bookings &amp; enquiries', key: 'list' }, { href: '/admin/bookings.csv', label: 'Download CSV', key: 'csv' }];
export function frame({ title, active, user, note, content, storeName, nav: items = DEFAULT_NAV, flash = null }) {
  const link = (i) => `<a class="nav${active === i.key ? ' on' : ''}" href="${i.href}">${i.label}${i.badge ? `<span class="badge">${i.badge > 99 ? '99+' : i.badge}</span>` : ''}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} | Helppora admin</title><style>${CSS}</style></head><body><div class="app">
<aside class="side"><div class="brand">Help<span>pora</span> admin</div>
${items.map(link).join('')}
<div class="who">${user ? `Signed in as<br><strong>${esc(user)}</strong><form method="post" action="/admin/logout"><button type="submit">Sign out</button></form>` : ''}<div style="margin-top:10px;font-size:.78rem">Data: ${esc(storeName || '')}</div></div></aside>
<main>${flash ? `<p class="flash ${flash.type === 'ok' ? 'ok' : 'bad'}" role="status">${esc(flash.text)}</p>` : ''}${note ? `<p class="note">${esc(note)}</p>` : ''}${content}</main></div></body></html>`;
}

// ---------- dashboard charts (plain SVG, no outside libraries) ----------
function dailyChart(series) {
  const W = 620, H = 230, L = 34, B = 30, T = 12, innerW = W - L - 8, innerH = H - T - B;
  const max = Math.max(4, ...series.map((s) => s.bookings + s.enquiries));
  const step = Math.ceil(max / 4), top = step * 4, bw = innerW / series.length;
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = T + innerH - (innerH * i) / 4; g += `<line class="grid" x1="${L}" x2="${W - 8}" y1="${y}" y2="${y}"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${step * i}</text>`; }
  series.forEach((s, i) => {
    const x = L + i * bw + bw * 0.18, w = bw * 0.64, hB = (innerH * s.bookings) / top, hE = (innerH * s.enquiries) / top;
    const label = new Date(`${s.day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    g += `<g><title>${esc(label)}: ${s.bookings} booking(s), ${s.enquiries} enquiry(ies)</title>`;
    if (hB) g += `<rect x="${x}" y="${T + innerH - hB}" width="${w}" height="${hB}" rx="3" fill="var(--orange)"/>`;
    if (hE) g += `<rect x="${x}" y="${T + innerH - hB - hE}" width="${w}" height="${hE}" rx="3" fill="var(--green)"/>`;
    g += `</g>`;
    if (i % 2 === series.length % 2 || series.length < 8) g += `<text x="${x + w / 2}" y="${H - 10}" text-anchor="middle">${esc(label)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Bookings and enquiries in the last ${series.length} days">${g}</svg>`;
}
const bars = (entries, total, color) => entries.length
  ? `<div class="bars">${entries.map(([k, v]) => `<div class="bar"><div class="t"><span>${esc(k)}</span><strong>${v}</strong></div><div class="tr"><b style="width:${Math.max(3, Math.round((v / total) * 100))}%;${color ? `background:${color[k] || 'var(--orange)'}` : ''}"></b></div></div>`).join('')}</div>`
  : '<div class="empty">No data yet.</div>';

// ---------- customer contact links ----------
export const phoneDigits = (m) => { const d = String(m || '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d.length >= 11 && d.length <= 13 ? d : ''; };
export function contactLinks(r) {
  const d = phoneDigits(r.mobile), out = [];
  if (d) out.push(`<a href="tel:+${d}">Call</a>`, `<a href="https://wa.me/${d}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`);
  if (r.email && /^[^\s"'<>]+@[^\s"'<>]+\.[^\s"'<>]+$/.test(r.email)) out.push(`<a href="mailto:${esc(r.email)}">Email</a>`);
  return out.length ? `<div class="act">${out.join('')}</div>` : '';
}

const statusTag = (s) => (s === 'Confirmed' ? 'confirmed' : s === 'Payment Failed' ? 'failed' : s === 'Awaiting Payment' ? 'awaiting' : 'request');
const leadSlug = (b) => String(b.leadStatus || 'New').toLowerCase().replace(/\s+/g, '-');
const leadCell = (b) => `<td><span class="lead l-${leadSlug(b)}">${esc(b.leadStatus || 'New')}</span>${b.assignedTo ? `<br><small>${esc(b.assignedTo)}</small>` : ''}</td>`;
const idCell = (b, links) => (links ? `<a href="/admin/records/${encodeURIComponent(b.bookingId)}"><strong>${esc(b.bookingId)}</strong></a>` : `<strong>${esc(b.bookingId)}</strong>`);
const row = (b, o = {}) => `<tr data-f="${b.source === 'form' ? 'form' : 'popup'} ${statusTag(b.status)}${o.leads ? ' lead-' + leadSlug(b) : ''}" data-s="${esc([b.bookingId, b.name, b.mobile, b.email, b.serviceName, b.location, b.status, b.notes].join(' ').toLowerCase())}">
<td>${idCell(b, o.detailLinks)}<br><small>${esc(when(b.createdAt))}</small></td>
<td>${esc(sourceLabel(b.source))}</td>
<td>${esc(b.serviceName)}<br><small>${esc(b.section)}</small></td>
<td>${esc(b.name)}${b.mobile ? `<br>${esc(b.mobile)}` : ''}${b.email ? `<br><small>${esc(b.email)}</small>` : ''}${contactLinks(b)}</td>
<td>${esc(b.location)}</td>
<td>${esc(b.date)}${b.time ? `<br>${esc(b.time)}` : ''}</td>
<td>${esc(b.notes)}</td>
<td>${esc(inr(b.total))}${b.paymentMethod ? `<br><small>${esc(b.paymentMethod)}</small>` : ''}</td>
<td><span class="st ${statusClass(b.status)}">${esc(b.status)}</span></td>${o.leads ? leadCell(b) : ''}</tr>`;
// A shorter table for "Recent activity" on the dashboard (the full table is on the Bookings page).
const recentRow = (b, o = {}) => `<tr>
<td>${idCell(b, o.detailLinks)}<br><small>${esc(when(b.createdAt))}</small></td>
<td>${esc(b.name)}${contactLinks(b)}</td>
<td>${esc(b.serviceName)}<br><small>${esc(sourceLabel(b.source))}</small></td>
<td>${esc(inr(b.total))}</td>
<td><span class="st ${statusClass(b.status)}">${esc(b.status)}</span></td></tr>`;
const RECENT_HEAD = '<thead><tr><th>ID</th><th>Customer</th><th>Service</th><th>Total</th><th>Status</th></tr></thead>';
const theadFor = (o = {}) => (o.leads ? THEAD.replace('<th>Status</th></tr>', '<th>Status</th><th>Lead</th></tr>') : THEAD);
const THEAD = '<thead><tr><th>ID</th><th>From</th><th>Service</th><th>Customer</th><th>Address / location</th><th>Preferred slot</th><th>Notes</th><th>Total</th><th>Status</th></tr></thead>';

// ---------- the two pages ----------
export function renderDashboard(rows, { user = '', note = '', storeName = '', nowMs = Date.now(), nav, flash, extraHtml = '', detailLinks = false } = {}) {
  const s = computeStats(rows, nowMs);
  const card = (cls, n, label, small = '') => `<div class="stat ${cls}"><div class="n">${n}</div><div class="l">${label}</div>${small ? `<small>${small}</small>` : ''}</div>`;
  const statusColors = { Confirmed: 'var(--green)', 'Payment Failed': 'var(--bad)', 'Awaiting Payment': '#d9a21b', 'Request sent': 'var(--orange)' };
  const services = Object.entries(s.byService).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const statuses = Object.entries(s.byStatus).sort((a, b) => b[1] - a[1]);
  const recent = rows.slice(0, 8);
  const content = `<h1>Dashboard</h1><p class="sub">Live numbers from your ${s.total ? 'real ' : ''}records. Nothing on this page is sample data.</p>
<div class="cards">
${card('o', s.total, 'Total records', `${s.today} new today · ${s.week} in 7 days`)}
${card('', s.bookings, 'Bookings (service popup)')}
${card('', s.enquiries, 'Enquiries (Book Now form)')}
${card('g', s.confirmed, 'Confirmed &amp; paid')}
${card('', s.awaiting, 'Awaiting payment')}
${card('r', s.failed, 'Payment failed')}
${card('g', esc(inr(s.collected) || '₹0'), 'Collected (confirmed)', s.demoPayments ? 'includes demo payments' : '')}
</div>
${extraHtml}
<div class="grid2"><div class="panel"><h2>Last 14 days</h2>${dailyChart(s.series)}<div class="legend"><span><i style="background:var(--orange)"></i>Bookings</span><span><i style="background:var(--green)"></i>Enquiries</span></div></div>
<div class="panel"><h2>Status</h2>${bars(statuses, s.total || 1, statusColors)}</div></div>
<div class="grid2"><div class="panel" style="grid-column:1/-1"><h2>Most requested services</h2>${bars(services, s.total || 1)}</div></div>
<h2>Recent activity</h2>
<div class="wrap">${recent.length ? `<table style="min-width:620px">${RECENT_HEAD}<tbody>${recent.map((r) => recentRow(r, { detailLinks })).join('')}</tbody></table>` : '<div class="empty">No bookings or enquiries yet. They appear here as soon as a customer uses your website.</div>'}</div>
${rows.length > recent.length ? '<p><a class="btn" href="/admin/bookings">See all records</a></p>' : ''}`;
  return frame({ title: 'Dashboard', active: 'dash', user, note, content, storeName, nav, flash });
}

export function renderBookingsPage(rows, { user = '', note = '', storeName = '', nav, flash, leads = false, detailLinks = false } = {}) {
  const chips = [['all', 'All'], ['popup', 'Bookings'], ['form', 'Enquiries'], ['confirmed', 'Confirmed'], ['awaiting', 'Awaiting payment'], ['failed', 'Payment failed'], ...(leads ? [['lead-new', 'Lead: New'], ['lead-contacted', 'Contacted'], ['lead-in-progress', 'In progress'], ['lead-converted', 'Converted'], ['lead-rejected', 'Rejected']] : [])];
  const content = `<h1>Bookings &amp; enquiries</h1><p class="sub">Search, filter, call or message a customer. <a href="/admin/bookings.csv">Download CSV (Excel)</a></p>
<div class="tools"><input id="q" type="search" placeholder="Search name, phone, email, service, booking ID…" aria-label="Search">${chips.map(([k, l], i) => `<button type="button" class="chip${i ? '' : ' on'}" data-k="${k}">${l}</button>`).join('')}<small id="count">${rows.length} shown</small></div>
<div class="wrap">${rows.length ? `<table>${theadFor({ leads })}<tbody>${rows.map((r) => row(r, { leads, detailLinks })).join('')}</tbody></table>` : '<div class="empty">No records yet.</div>'}</div>
<script>(function(){var q=document.getElementById('q'),c=document.getElementById('count'),rs=[].slice.call(document.querySelectorAll('tbody tr[data-s]')),cur='all';function go(){var t=q.value.trim().toLowerCase(),n=0;rs.forEach(function(r){var f=cur==='all'||r.getAttribute('data-f').split(' ').indexOf(cur)>-1,s=!t||r.getAttribute('data-s').indexOf(t)>-1;r.style.display=f&&s?'':'none';if(f&&s)n++});c.textContent=n+' shown'}q.addEventListener('input',go);[].slice.call(document.querySelectorAll('.chip')).forEach(function(b){b.addEventListener('click',function(){cur=b.getAttribute('data-k');[].slice.call(document.querySelectorAll('.chip')).forEach(function(x){x.classList.toggle('on',x===b)});go()})})})();</script>`;
  return frame({ title: 'Bookings & enquiries', active: 'list', user, note, content, storeName, nav, flash });
}

// CSV with protection against spreadsheet formula injection.
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export function renderCsv(rows) {
  const head = ['ID', 'Created', 'From', 'Section', 'Service', 'Customer name', 'Mobile', 'Email', 'Address / location', 'Preferred date', 'Preferred time', 'Notes', 'Total', 'Payment method', 'Transaction ID', 'Status'];
  const lines = rows.map((b) => [b.bookingId, b.createdAt, sourceLabel(b.source), b.section, b.serviceName, b.name, b.mobile, b.email, b.location, b.date, b.time, b.notes, b.total, b.paymentMethod, b.transactionId, b.status].map(cell).join(','));
  return '\uFEFF' + [head.map(cell).join(','), ...lines].join('\r\n');
}
