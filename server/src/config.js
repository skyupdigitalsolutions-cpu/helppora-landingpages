// Reads and checks the server settings (environment variables / server/.env). Fails early with clear messages.
// Looks at DATABASE_URL and returns a plain-words explanation of what is wrong with it, or '' when it looks fine.
// It never repeats the value (it contains the password).
export function databaseUrlProblem(u) {
  if (!u) return '';
  if (/\[[^\]]*\]/.test(u)) return 'DATABASE_URL still has square brackets, such as [YOUR-PASSWORD]. Remove the [ ] and type your real database password there.';
  if (/YOUR-?PASSWORD|aws-0-region|xxxxxxxx|PROJECT-REF|\[?REGION\]?/i.test(u)) return 'DATABASE_URL still contains example text from .env.example. Copy your real string from Supabase: Connect (top of the page) > Session pooler.';
  if (/^["'\s]|["'\s]$/.test(u)) return 'DATABASE_URL has quotes or spaces around it. Write it as DATABASE_URL=postgresql://... with nothing else on the line.';
  if (!/^postgres(ql)?:\/\//.test(u)) return 'DATABASE_URL must start with postgresql:// . You probably pasted something else (for example the Project URL). In Supabase click Connect at the top, choose Session pooler, and copy the string that starts with postgresql://';
  let x;
  try { x = new URL(u); } catch { return 'DATABASE_URL could not be read. If your password has special characters, convert them: @ is %40, # is %23, / is %2F, : is %3A, ? is %3F (or reset the password in Supabase to letters and numbers only).'; }
  if (!x.hostname || (!x.hostname.includes('.') && !/^(localhost|\[::1\])$/.test(x.hostname))) return `The database address in DATABASE_URL ("${x.hostname || 'empty'}") does not look right. It should look like aws-0-xxxx.pooler.supabase.com`;
  if (!x.username) return 'DATABASE_URL has no user name. Copy the whole string from Supabase.';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname);
  if (!x.password && !local) return 'DATABASE_URL has no password. Put your database password between the : and the @ (not the Supabase login password).';
  return '';
}

export function loadConfig(env = process.env) {
  const prod = env.NODE_ENV === 'production';
  const int = (v, d, min, max) => {
    const n = Number.parseInt(v ?? '', 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  // On Railway the platform provides the public address and sits in front of the app as an HTTPS proxy.
  const onRailway = Object.keys(env).some((k) => k.startsWith('RAILWAY_'));
  const railwayDomain = String(env.RAILWAY_PUBLIC_DOMAIN || '').trim();
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cfg = {
    prod,
    port: int(env.PORT, 5000, 1, 65535),
    databaseUrl: String(env.DATABASE_URL || '').trim(), // Supabase: Connect (top of the page) > Session pooler
    databaseSsl: env.DATABASE_SSL || 'auto', // auto | require | verify | disable
    databaseCaFile: env.DATABASE_CA_FILE || '',
    supabaseUrl: String(env.SUPABASE_URL || '').replace(/\/+$/, ''),
    supabaseKey: env.SUPABASE_SERVICE_KEY || '',
    fileStorage: env.FILE_STORAGE || 'auto', // auto | supabase | database
    storageBucket: env.STORAGE_BUCKET || 'admin-files',
    publicBaseUrl: String(env.PUBLIC_BASE_URL || (railwayDomain ? `https://${railwayDomain}` : '')).replace(/\/+$/, ''),
    adminHost: String(env.ADMIN_HOST || '').trim().toLowerCase(), // optional: a dedicated admin address such as admin.example.com
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: env.TRUST_PROXY || (onRailway ? '1' : ''),
    bootstrap: { email: String(env.ADMIN_BOOTSTRAP_EMAIL || '').trim(), password: env.ADMIN_BOOTSTRAP_PASSWORD || '' }, // creates the very first admin when there is none (remove afterwards)
    sessionIdleMinutes: int(env.SESSION_IDLE_MINUTES, 30, 5, 1440), // signed out after this long without activity
    sessionMaxHours: int(env.SESSION_MAX_HOURS, 12, 1, 168), // and never stays signed in longer than this
    maxUploadMb: int(env.MAX_UPLOAD_MB, 25, 1, 200),
    loginRateMax: int(env.LOGIN_RATE_MAX, 30, 3, 100000), // sign-in attempts per visitor address per 10 minutes
    forgotRateMax: int(env.FORGOT_RATE_MAX, 10, 3, 100000), // password-reset requests per visitor address per hour
    smtp: { host: env.SMTP_HOST || '', port: int(env.SMTP_PORT, 587, 1, 65535), secure: env.SMTP_SECURE === 'true', user: env.SMTP_USER || '', pass: env.SMTP_PASS || '', from: env.SMTP_FROM || env.SMTP_USER || '' },
    whatsapp: {
      verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
      appSecret: env.WHATSAPP_APP_SECRET || '',
      accessToken: env.WHATSAPP_ACCESS_TOKEN || '',
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
      apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
      apiBase: String(env.WHATSAPP_API_BASE || 'https://graph.facebook.com').replace(/\/+$/, ''),
    },
    logLevel: env.LOG_LEVEL || 'info',
    logFile: env.LOG_FILE || '',
  };
  const problems = [];
  cfg.databaseProblem = databaseUrlProblem(cfg.databaseUrl);
  if (prod) {
    if (!cfg.databaseUrl) problems.push('DATABASE_URL is required in production (your Supabase database connection string).');
    if (!/^https:\/\/[^/\s]+$/.test(cfg.publicBaseUrl)) problems.push('PUBLIC_BASE_URL must be your https address, for example https://admin.example.com');
  }
  if (!['auto', 'supabase', 'database'].includes(cfg.fileStorage)) problems.push('FILE_STORAGE must be auto, supabase or database.');
  return { cfg, problems };
}
