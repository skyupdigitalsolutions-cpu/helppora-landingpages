// Postgres connection (Supabase or any Postgres). All admin data lives here.
import fs from 'node:fs';
import pg from 'pg';

pg.types.setTypeParser(20, (v) => Number(v)); // bigint (file sizes, counts) as normal numbers

let pool = null;

function sslOption(cfg) {
  const mode = String(cfg.databaseSsl || 'auto').toLowerCase();
  const local = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(cfg.databaseUrl);
  if (mode === 'disable' || (mode === 'auto' && local)) return false;
  if (mode === 'verify') return { rejectUnauthorized: true, ca: cfg.databaseCaFile ? fs.readFileSync(cfg.databaseCaFile, 'utf8') : undefined };
  return { rejectUnauthorized: false }; // encrypted; the server's certificate is not checked (use DATABASE_SSL=verify + DATABASE_CA_FILE to check it)
}
// Our own ssl setting decides; a "sslmode=" in the URL would override it.
const cleanUrl = (u) => u.replace(/([?&])sslmode=[^&]*&?/i, '$1').replace(/[?&]$/, '');

export async function connectDb(cfg, log) {
  pool = new pg.Pool({ connectionString: cleanUrl(cfg.databaseUrl), ssl: sslOption(cfg), max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, application_name: 'helppora' });
  pool.on('error', (error) => log?.error('database connection error', { error }));
  await pool.query('select 1');
  const t = (await pool.query("select to_regclass('public.admin_users') a, to_regclass('public.bookings') b, to_regclass('public.admin_sessions') c, to_regclass('public.wa_messages') d, to_regclass('public.admin_files') e, to_regclass('public.customers') f, to_regclass('public.customer_sessions') g")).rows[0];
  if (Object.values(t).some((v) => !v)) throw new Error('The database tables are missing. Run supabase-setup.sql once in the Supabase SQL Editor, then start the server again.');
  log?.info('database connected');
  return pool;
}
export const pingDb = async (db) => (await db.query('select 1 as ok')).rows[0].ok === 1;
export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
}

// Turns a connection error into a plain sentence (the database address is shown, the password never is).
export function explainDbError(error, databaseUrl = '') {
  let host = '';
  try { host = new URL(cleanUrl(databaseUrl)).hostname; } catch { /* unreadable address */ }
  const code = error?.code, msg = String(error?.message || '');
  if (code === 'ENOTFOUND') return `The database address "${host || 'unknown'}" does not exist. Copy the string again from Supabase (Connect > Session pooler) and check it is the real one, not the example.`;
  if (code === '28P01' || /password authentication failed/i.test(msg)) return 'The database refused the user name or password. Use your DATABASE password (reset it in Supabase: Project Settings > Database), and convert special characters (@ is %40, # is %23).';
  if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH') return `The database at "${host || 'unknown'}" could not be reached (${code}). Use the Session pooler string from Supabase (the direct one often fails on home internet), and check your internet connection.`;
  if (code === '3D000') return 'That database name does not exist. Use the string exactly as Supabase shows it (it ends with /postgres).';
  if (/tables are missing/i.test(msg)) return msg;
  if (/SSL|certificate/i.test(msg)) return `The secure connection failed (${msg.slice(0, 80)}). Try adding DATABASE_SSL=require to server/.env.`;
  return `Could not connect to the database: ${msg.slice(0, 160)}`;
}
