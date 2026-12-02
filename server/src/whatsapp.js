// WhatsApp Business Cloud API: receiving messages (webhook), storing conversations, replying, and fetching attachments.
import crypto from 'node:crypto';

const MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker'];
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export const configured = (cfg) => Boolean(cfg.whatsapp.accessToken && cfg.whatsapp.phoneNumberId);

// Meta checks your webhook address once: it must echo the challenge when the verify token matches.
export function verifyChallenge(cfg, q) {
  if (q['hub.mode'] === 'subscribe' && cfg.whatsapp.verifyToken && safeEqual(q['hub.verify_token'] ?? '', cfg.whatsapp.verifyToken)) return String(q['hub.challenge'] ?? '');
  return null;
}

// Every message Meta sends is signed with your app secret (X-Hub-Signature-256).
export function signatureValid(rawBody, header, appSecret) {
  if (!appSecret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || ''));
  if (!m) return false;
  return safeEqual(crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex'), m[1].toLowerCase());
}

// Stores incoming messages and delivery receipts. Safe to run twice on the same payload.
export async function ingest(repo, payload) {
  const out = { messages: 0, statuses: 0 };
  if (payload?.object !== 'whatsapp_business_account') return out;
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages || []) {
        const from = String(m.from || '').replace(/\D/g, '');
        if (!from || !m.id) continue;
        const media = MEDIA_TYPES.includes(m.type) ? m[m.type] : null;
        const text = String(m.text?.body ?? media?.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '').slice(0, 4000);
        const ts = new Date((Number(m.timestamp) || Date.now() / 1000) * 1000);
        const conv = await repo.upsertConversation(from, names[from] ? String(names[from]).slice(0, 80) : null);
        const inserted = await repo.insertIncoming({ conversationId: conv.id, waMessageId: String(m.id), type: m.type || 'text', text, media: media ? { id: media.id, mime: media.mime_type, filename: media.filename, caption: media.caption } : null, timestamp: ts });
        if (!inserted) continue; // already stored: Meta sent it again
        await repo.bumpConversation(conv.id, ts, text || `[${m.type}]`, 1);
        const link = `/admin/whatsapp/${conv.id}`;
        if (!(await repo.hasUnreadFor(link))) await repo.addNotification({ type: 'whatsapp_new', title: `New WhatsApp message from ${conv.name || names[from] || '+' + from}`, body: text || `[${m.type}]`, link });
        out.messages++;
      }
      for (const s of v.statuses || []) {
        if (!s.id) continue;
        const err = s.errors?.[0];
        await repo.updateMessageStatus(String(s.id), String(s.status || ''), err ? `${err.title || err.message || 'error'}`.slice(0, 200) : null);
        out.statuses++;
      }
    }
  }
  return out;
}

export const listConversations = (repo, q = '') => repo.listConversations(q);
export const getConversation = (repo, id) => repo.getConversation(id);
export const getMessages = (repo, conv) => repo.listMessages(conv.id);
export async function markRead(repo, conv) {
  await repo.markConversationRead(conv.id);
  await repo.markReadByLink(`/admin/whatsapp/${conv.id}`);
}
export const assignConversation = (repo, conv, email) => repo.assignConversation(conv.id, String(email || '').slice(0, 120));
export const waStats = (repo) => repo.waStats();

// Sends a text reply. Throws an Error with a message that is safe to show the admin.
export async function sendText(cfg, repo, conv, text, by) {
  const w = cfg.whatsapp;
  if (!configured(cfg)) throw new Error('WhatsApp sending is not set up on the server yet (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).');
  const body = String(text || '').trim();
  if (!body) throw new Error('Write a message first.');
  if (body.length > 4000) throw new Error('The message is too long (4000 characters at most).');
  let res, data;
  try {
    res = await fetch(`${w.apiBase}/${w.apiVersion}/${w.phoneNumberId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${w.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: conv.waId, type: 'text', text: { preview_url: false, body } }),
      signal: AbortSignal.timeout(15000),
    });
    data = await res.json().catch(() => ({}));
  } catch {
    throw new Error('Could not reach WhatsApp. Please try again.');
  }
  if (!res.ok || !data.messages?.[0]?.id) {
    // WhatsApp only allows free-form replies within 24 hours of the customer's last message.
    throw new Error(`WhatsApp refused the message: ${String(data?.error?.message || res.status).slice(0, 200)}`);
  }
  await repo.insertOutgoing({ conversationId: conv.id, waMessageId: String(data.messages[0].id), text: body, sentBy: String(by).slice(0, 120) });
  await repo.bumpConversation(conv.id, new Date(), body.slice(0, 120), 0);
}

// Downloads an attachment the customer sent (two calls: ask for the address, then fetch it).
export async function fetchMedia(cfg, mediaId) {
  const w = cfg.whatsapp;
  if (!configured(cfg) || !/^[A-Za-z0-9_-]{5,80}$/.test(String(mediaId))) throw new Error('Attachment is not available.');
  const meta = await (await fetch(`${w.apiBase}/${w.apiVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${w.accessToken}` }, signal: AbortSignal.timeout(15000) })).json().catch(() => ({}));
  if (!meta.url || !/^https?:\/\//.test(meta.url)) throw new Error('Attachment is not available.');
  const r = await fetch(meta.url, { headers: { Authorization: `Bearer ${w.accessToken}` }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('Attachment could not be downloaded.');
  const buffer = Buffer.from(await r.arrayBuffer());
  if (buffer.length > 100 * 1024 * 1024) throw new Error('Attachment is too large.');
  return { buffer, mime: String(meta.mime_type || 'application/octet-stream') };
}
