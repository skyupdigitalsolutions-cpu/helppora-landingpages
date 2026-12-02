// Starts the server: reads settings, connects to the database (Supabase), serves the website and the admin area.
import './loadEnv.js';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { connectDb, closeDb, explainDbError } from './db.js';
import { createRepo } from './repo.js';
import { createPgStore } from './pgStore.js';
import { createFileStorages } from './fileStorage.js';
import { getDataStore } from './dataStore.js';
import { createMailer } from './auth/mailer.js';
import { createApp } from './app.js';
import { countUsers, createUser, normEmail, validEmail, audit } from './auth/users.js';
import { passwordProblem } from './auth/password.js';

const { cfg, problems } = loadConfig(process.env);
const log = createLogger(cfg);
for (const p of problems) log.error('settings problem', { problem: p });
if (problems.length && cfg.prod) {
  log.error('Not starting: fix the settings above (see server/.env.example).');
  process.exit(1);
}

let repo = null, storages = null;
if (cfg.databaseProblem) {
  log.error(`DATABASE_URL problem: ${cfg.databaseProblem}`);
  process.exit(1);
}
if (cfg.databaseUrl) {
  try {
    repo = createRepo(await connectDb(cfg, log));
  } catch (error) {
    log.error(`Could not connect to the database. ${explainDbError(error, cfg.databaseUrl)}`, { code: error.code });
    process.exit(1);
  }
  storages = createFileStorages(cfg, repo, log);
  if (storages.supabase) {
    try { await storages.supabase.ensureBucket(); } catch (error) {
      log.warn('Supabase Storage is not usable, so uploaded files will be kept in the database instead.', { error });
      storages.current = storages.database;
    }
  }
  // First admin without a terminal (for hosts such as Railway): ADMIN_BOOTSTRAP_EMAIL + ADMIN_BOOTSTRAP_PASSWORD.
  // It only ever creates an admin when there are none, and it asks you to delete the variables afterwards.
  const { email: bEmail, password: bPassword } = cfg.bootstrap;
  if (bEmail || bPassword) {
    if ((await countUsers(repo)) > 0) {
      log.warn('ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD are still set. They are only for the very first admin: delete both variables now.');
    } else {
      const email = normEmail(bEmail);
      const problem = !validEmail(email) ? 'ADMIN_BOOTSTRAP_EMAIL is not a valid email address.' : passwordProblem(bPassword, email);
      if (problem) log.error('The first admin was NOT created.', { problem });
      else {
        try {
          const owner = await createUser(repo, { email, name: 'Owner', role: 'owner', password: bPassword });
          await audit(repo, 'owner_created_bootstrap', { user: owner });
          log.warn('First admin created. Delete ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD now, then redeploy.', { email });
        } catch (error) {
          if (error.code !== '23505') log.error('The first admin could not be created.', { error }); // 23505 = another copy of the server already did it
        }
      }
    }
  }
  const purge = () => repo.purge().catch((error) => log.warn('housekeeping failed', { error }));
  purge();
  setInterval(purge, 3600e3).unref(); // removes expired sessions and reset links
}
const store = repo ? createPgStore(repo) : getDataStore(process.env);
const app = createApp({ cfg, log, repo, store, mailer: createMailer(cfg, log), storages });

const server = app.listen(cfg.port, () => {
  log.info('server started', { port: cfg.port, env: cfg.prod ? 'production' : 'development', store: store.name, files: storages?.current.kind || 'n/a', admin: repo ? 'on' : 'off (no DATABASE_URL)' });
  if (!repo) log.warn('Admin area is closed because DATABASE_URL is not set. Bookings use: ' + store.name);
  if (cfg.prod && !cfg.trustProxy) log.warn('TRUST_PROXY is not set. Behind nginx or a host proxy, set TRUST_PROXY=1 so HTTPS and visitor addresses are read correctly.');
});

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log.info('shutting down', { signal });
  server.close(async () => { await closeDb().catch(() => {}); await log.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref(); // do not hang forever
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (error) => log.error('unhandled promise rejection', { error }));
process.on('uncaughtException', async (error) => { log.error('uncaught exception', { error }); await log.close(); process.exit(1); });
