// Small structured logger: one JSON line per event on the console and, optionally, in a file (LOG_FILE).
// Secrets are never logged: values under keys that look secret are replaced.
import fs from 'node:fs';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET = /pass|secret|token|key|authorization|cookie|uri/i;

function clean(value, depth = 0) {
  if (value instanceof Error) return { name: value.name, message: value.message, code: value.code, stack: value.stack?.split('\n').slice(0, 6).join('\n') };
  if (depth > 3 || value === null || typeof value !== 'object') return typeof value === 'string' ? value.slice(0, 500) : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => clean(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? '[hidden]' : clean(v, depth + 1)]));
}

export function createLogger({ logLevel = 'info', logFile = '' } = {}) {
  const min = LEVELS[logLevel] ?? LEVELS.info;
  let stream = null;
  if (logFile) {
    try { stream = fs.createWriteStream(logFile, { flags: 'a', mode: 0o600 }); stream.on('error', () => { stream = null; }); } catch { stream = null; }
  }
  const write = (level, msg, fields) => {
    if (LEVELS[level] < min) return;
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...clean(fields || {}) });
    (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line + '\n');
    stream?.write(line + '\n');
  };
  return {
    debug: (m, f) => write('debug', m, f), info: (m, f) => write('info', m, f),
    warn: (m, f) => write('warn', m, f), error: (m, f) => write('error', m, f),
    close: () => new Promise((resolve) => (stream ? stream.end(resolve) : resolve())),
  };
}
