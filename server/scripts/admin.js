#!/usr/bin/env node
// Manage admin accounts from the server's terminal (the safe way: no passwords travel over the web).
//   npm run admin -- create you@example.com --name "Your Name" [--role owner|admin]
//   npm run admin -- password you@example.com
//   npm run admin -- list
//   npm run admin -- disable|enable|unlock you@example.com
// Add --password-stdin to read the password from standard input instead of asking.
import '../src/loadEnv.js';
import readline from 'node:readline';
import { loadConfig } from '../src/config.js';
import { connectDb, closeDb, explainDbError } from '../src/db.js';
import { createRepo } from '../src/repo.js';
import { createUser, findUserByEmail, listUsers, setPassword, setDisabled, unlock, normEmail, validEmail, ROLES, audit } from '../src/auth/users.js';
import { destroyUserSessions } from '../src/auth/sessions.js';
import { passwordProblem } from '../src/auth/password.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(`--${name}`);
const positional = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--') || (a === args[0]));
const [command, emailArg] = positional;

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    if (hidden && process.stdin.isTTY) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, (a) => { rl.close(); if (hidden && process.stdin.isTTY) process.stdout.write('\n'); resolve(a); });
  });
}
async function readPassword(email) {
  if (has('password-stdin')) {
    const chunks = []; for await (const c of process.stdin) chunks.push(c);
    return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  }
  const a = await ask('New password (at least 10 characters): ', true);
  const problem = passwordProblem(a, email);
  if (problem) { console.error(problem); process.exit(1); }
  if (a !== (await ask('Repeat the password: ', true))) { console.error('The two passwords do not match.'); process.exit(1); }
  return a;
}
const fail = (msg) => { console.error(msg); process.exit(1); };

const { cfg } = loadConfig(process.env);
if (!cfg.databaseUrl) fail('DATABASE_URL is not set. Put your Supabase connection string in server/.env first.');
if (cfg.databaseProblem) fail(`DATABASE_URL problem: ${cfg.databaseProblem}`);
const db = createRepo(await connectDb(cfg).catch((e) => fail(`Could not connect to the database. ${explainDbError(e, cfg.databaseUrl)}`)));
try {
  const email = normEmail(emailArg);
  if (command === 'list') {
    for (const u of await listUsers(db)) console.log(`${u.email.padEnd(36)} ${u.role.padEnd(6)} ${u.disabled ? 'DISABLED' : u.lockedUntil && u.lockedUntil > new Date() ? 'LOCKED  ' : 'active  '} last sign-in: ${u.lastLoginAt ? u.lastLoginAt.toISOString() : 'never'}`);
  } else if (command === 'create') {
    if (!validEmail(email)) fail('Usage: npm run admin -- create you@example.com --name "Your Name" [--role owner|admin]');
    if (await findUserByEmail(db, email)) fail('An admin with that email already exists. Use: password');
    const role = flag('role') || 'owner';
    if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(', ')}`);
    const password = await readPassword(email);
    const problem = passwordProblem(password, email); if (problem) fail(problem);
    const u = await createUser(db, { email, name: flag('name') || '', role, password });
    await audit(db, 'user_created_cli', { user: u, detail: role });
    console.log(`Created ${role} ${email}. You can sign in at /admin now.`);
  } else if (command === 'password') {
    const u = validEmail(email) ? await findUserByEmail(db, email) : null;
    if (!u) fail('No admin with that email. Usage: npm run admin -- password you@example.com');
    const password = await readPassword(email);
    const problem = passwordProblem(password, email); if (problem) fail(problem);
    await setPassword(db, u.id, password);
    await destroyUserSessions(db, u.id);
    await audit(db, 'password_set_cli', { user: u });
    console.log(`Password changed for ${email}. They were signed out everywhere.`);
  } else if (['disable', 'enable', 'unlock'].includes(command)) {
    const u = validEmail(email) ? await findUserByEmail(db, email) : null;
    if (!u) fail(`Usage: npm run admin -- ${command} you@example.com`);
    if (command === 'unlock') await unlock(db, u.id); else await setDisabled(db, u.id, command === 'disable');
    if (command === 'disable') await destroyUserSessions(db, u.id);
    await audit(db, `${command}_cli`, { user: u });
    console.log(`Done: ${command} ${email}.`);
  } else {
    console.log('Commands: create <email> [--name "..."] [--role owner|admin] | password <email> | list | disable|enable|unlock <email>\nAdd --password-stdin to read the password from standard input.');
  }
} finally {
  await closeDb();
}
