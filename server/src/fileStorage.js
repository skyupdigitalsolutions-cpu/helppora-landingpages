// Where uploaded file bytes live: Supabase Storage (a private bucket) or the database itself.
// File details (name, folder, size, who uploaded) always stay in the admin_files table.
const hdr = (cfg, extra = {}) => {
  const h = { apikey: cfg.supabaseKey, ...extra };
  if (cfg.supabaseKey.startsWith('eyJ')) h.Authorization = `Bearer ${cfg.supabaseKey}`; // JWT-style keys also go in Authorization
  return h;
};

export function createFileStorages(cfg, repo, log) {
  const database = {
    kind: 'database',
    put: (id, buffer) => repo.putBlob(id, buffer),
    get: async (id) => { const b = await repo.getBlob(id); if (!b) throw new Error('The stored file is missing.'); return b; },
    remove: async () => {}, // the bytes are removed together with the file row
  };
  const out = { database };
  const wantSupabase = cfg.fileStorage === 'supabase' || (cfg.fileStorage === 'auto' && cfg.supabaseUrl && cfg.supabaseKey);
  if (wantSupabase && cfg.supabaseUrl && cfg.supabaseKey) {
    const base = `${cfg.supabaseUrl}/storage/v1`, bucket = cfg.storageBucket;
    out.supabase = {
      kind: 'supabase',
      // Creates the private bucket if it is not there yet (a second try just answers "already exists").
      async ensureBucket() {
        const r = await fetch(`${base}/bucket`, { method: 'POST', headers: hdr(cfg, { 'Content-Type': 'application/json' }), body: JSON.stringify({ id: bucket, name: bucket, public: false }), signal: AbortSignal.timeout(15000) });
        if (!r.ok && ![400, 409].includes(r.status)) throw new Error(`Supabase Storage refused the bucket request (${r.status})`);
      },
      async put(id, buffer, mime) {
        const r = await fetch(`${base}/object/${bucket}/${id}`, { method: 'POST', headers: hdr(cfg, { 'Content-Type': mime, 'x-upsert': 'false' }), body: buffer, signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error(`Supabase Storage refused the upload (${r.status})`);
      },
      async get(id) {
        const r = await fetch(`${base}/object/authenticated/${bucket}/${id}`, { headers: hdr(cfg), signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error('The stored file could not be read.');
        return Buffer.from(await r.arrayBuffer());
      },
      async remove(id) {
        const r = await fetch(`${base}/object/${bucket}/${id}`, { method: 'DELETE', headers: hdr(cfg), signal: AbortSignal.timeout(15000) });
        if (!r.ok && r.status !== 404) log?.warn('could not delete a stored file', { status: r.status });
      },
    };
  }
  out.current = out.supabase || out.database;
  return out;
}
