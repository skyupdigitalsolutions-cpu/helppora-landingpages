# Helppora: website, bookings and admin dashboard

React website + Node server + Supabase (Postgres) database.

- **Website:** services, booking popup, Book Now form, chatbot, WhatsApp / call buttons, Razorpay payments.
- **Admin dashboard** (`/admin`): sign-in first, then live numbers from the database: enquiries, leads (status, notes, assignment),
  bookings and payments, WhatsApp chats and replies, uploaded files, notifications, admin users and security events.
- **Everything is stored in Supabase.** No demo data, no hard-coded numbers, no admin password in the code.

## 1. Run it on your computer
1. Create a free project at supabase.com. Open **SQL Editor**, paste all of `supabase-setup.sql`, press **Run** (safe to run again).
2. Supabase > **Project Settings > Database > Connection string**: copy the **Session pooler** string and put your database password in it.
3. Copy `server/.env.example` to `server/.env` and set `DATABASE_URL=` to that string.
4. In the project folder: `npm run install:all`
5. Create the first admin (it asks for a password; nothing is typed into a web page):
   `cd server` then `npm run admin -- create you@example.com --name "Your Name"`
6. Start: `npm run dev:server` (one terminal) and `npm run dev:client` (another). Open **http://localhost:5173/admin**.
   Needs **Node.js 20 or newer** (`node -v`).

## 2. Put it on your own Linux server
1. A Linux server with Node.js 20+, and a domain name pointing at it (for example `admin.example.com`).
2. Copy the project to `/opt/helppora`, then: `npm run install:all` and `npm run build` (builds the website).
3. Run `supabase-setup.sql` in Supabase (as above). Create `server/.env` (`chmod 600 server/.env`) with at least:
   ```
   DATABASE_URL=...            (your Supabase connection string)
   NODE_ENV=production
   PUBLIC_BASE_URL=https://admin.example.com
   TRUST_PROXY=1
   ```
   In production the server **refuses to start** if `DATABASE_URL` or an `https://` `PUBLIC_BASE_URL` is missing.
4. HTTPS: use **Caddy** (`deploy/Caddyfile.example`, automatic certificates) or **nginx** (`deploy/nginx.conf.example` + certbot).
5. Keep it running: **systemd** (`deploy/helppora.service`) or **pm2** (`ecosystem.config.cjs`). Both restart it after a crash or a reboot.
6. Create the first admin on the server: `cd /opt/helppora/server && npm run admin -- create you@example.com --name "You"`
7. Check: `https://admin.example.com/healthz` shows `{"ok":true,"database":"up"}`, and `https://admin.example.com/admin` shows the sign-in page.
   Optional: set `ADMIN_HOST=admin.example.com` so opening that address (even `/`) goes straight to the admin sign-in.

The first-time setup web page does not exist in production: admins are created only from the server's command line.

## 2b. Deploy on Railway (no server to manage)
Railway builds and runs the project for you, gives it an HTTPS address, and restarts it if it stops. Its disk is temporary, which is fine here: everything is stored in Supabase.

1. **GitHub:** put the project in a GitHub repository with `client`, `server` and `package.json` at the top level, then `git add .`, `git commit`, `git push`.
2. **Supabase:** run `supabase-setup.sql` (SQL Editor). Copy the **Session pooler** connection string (Project Settings > Database) and put your database password in it.
   Use the pooler one: Supabase's direct address needs IPv6, which not every host can reach.
3. **Railway:** railway.com > **New Project > Deploy from GitHub repo** > choose your repository. Railway detects Node.js by itself (version 20+, from `package.json`).
4. Open the service > **Variables** and add:
   - `DATABASE_URL` = the Supabase pooler string
   - `NODE_ENV` = `production`
   - `ADMIN_BOOTSTRAP_EMAIL` = your email, and `ADMIN_BOOTSTRAP_PASSWORD` = a long, unique password (**first deploy only**, see step 8)
5. **Settings > Networking > Generate Domain.** You get an address like `something.up.railway.app` with HTTPS. The app picks it up from Railway automatically
   (`PUBLIC_BASE_URL` and `TRUST_PROXY` are filled in for you).
6. **Settings > Deploy:** Start Command `node server/src/index.js`, Healthcheck Path `/healthz`, Restart Policy **On Failure**. Leave the build settings on their defaults.
   (Use this direct command, not `npm start`: npm does not pass Railway's stop signal on, so the app could not finish its work cleanly when Railway redeploys.)
   Do not add a `railway.json`: Railway has deprecated that file.
7. Open `https://something.up.railway.app/admin` and sign in with the email and password from step 4. If the deploy fails, open **Deployments > View logs**: the app prints a plain explanation.
8. **Right away, delete `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD`** from Variables (Railway redeploys). They only ever create an admin when none exists,
   and the app logs a reminder while they are still set. After that, add more admins in Settings.
9. **Your own domain:** Settings > Networking > Custom Domain, follow Railway's DNS instructions, then set `PUBLIC_BASE_URL=https://your-domain` (and optionally `ADMIN_HOST`).
10. Other features are just more Variables (see section 4): `SMTP_*` for reset emails, `WHATSAPP_*`, `RAZORPAY_*`, `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` for file storage.
    Webhook addresses: WhatsApp `https://YOUR-DOMAIN/api/whatsapp/webhook`, Razorpay `https://YOUR-DOMAIN/api/razorpay/webhook`.

Notes: Railway is a paid service after its trial: check its current plans. Logs are JSON lines in Railway's log viewer. Railway has no built-in scheduler for the backup script,
so run `deploy/backup.sh` from your own computer (needs `pg_dump` and your `DATABASE_URL`) or rely on the backups your Supabase plan includes.

## 3. How sign-in works
- Every `/admin` page and action needs a valid session; unsigned requests are redirected to sign-in (or get 401).
- Passwords are stored as salted **scrypt** hashes. Wrong email, wrong password and locked account all show the same message.
- 5 wrong passwords lock the account for 15 minutes (stored in the database, so it survives restarts); sign-in attempts are also rate limited per address.
- The browser holds only a random id in an HttpOnly, SameSite=Strict cookie (`__Host-` + Secure in production); the database holds its hash.
- A session ends after **30 minutes without activity** (`SESSION_IDLE_MINUTES`) and after **12 hours at most** (`SESSION_MAX_HOURS`). Sessions survive restarts.
- Changing or resetting a password signs that admin out everywhere. "Sign out of all other devices" is in Settings.
- Forgot password: set the `SMTP_*` settings and the page emails a single-use link (30 minutes, 3 per hour). Without SMTP, a person on the server runs
  `npm run admin -- password you@example.com`.
- Other commands: `npm run admin -- list | create | password | disable | enable | unlock`.
- Roles: **owner** (manages admins, sees security events, can delete any file) and **admin**.
- Pages use a strict Content-Security-Policy, forms are protected against requests from other websites, and the database tables are locked down with
  Row Level Security so the public Supabase keys can read nothing.

## 3b. Customer accounts (sign up / log in on the website)
- Clicking **Select Service** (or opening a service from the chatbot) while signed out opens a **Sign up** form: name, email, mobile, address and a password (10+ characters).
  Returning customers use **Log in** (link at the bottom of the form, or **Log in** at the top of the page).
- After signing up or logging in, the customer goes straight to the service they picked, and the booking form is **pre-filled** with their saved name, mobile and address (still editable per booking).
  Their email is saved on every booking. The **Book Now** form at the bottom is pre-filled too.
- **Admin > Customers:** a new **Customers** page in the admin sidebar lists everyone who signed up (name, email, mobile with Call/WhatsApp links, address, sign-up date, last login) with search. Passwords are never shown.
- **Use my current location:** every address box (sign-up, booking popup, Book Now form) has this button. The browser asks permission, then the address is looked up with OpenStreetMap (Nominatim) and filled in; the customer can still edit it. It needs **https** (or localhost). The server header `Permissions-Policy` now allows location for your own site (`geolocation=(self)`).
- Customers are stored in the `customers` table (scrypt-hashed passwords) with cookie sessions of 30 days (`customer_sessions`). 5 wrong passwords lock that account for 15 minutes.
- **Run `supabase-setup.sql` again** to create the two new tables; the server will not start until they exist.
- Without `DATABASE_URL` accounts are switched off and the website lets visitors book as guests, as before. The Netlify and Cloudflare versions do not have accounts.
- The website and the API must be on the same address (the default). Cross-site use via `VITE_API_URL` would need credentialed CORS, which is not enabled.

## 4. Settings (server/.env)
See `server/.env.example`: every setting is listed there with an explanation. The important ones:

| Setting | Meaning |
|---|---|
| `DATABASE_URL` | Supabase Postgres connection string (required) |
| `PUBLIC_BASE_URL` | your https address (required in production) |
| `TRUST_PROXY=1` | set when behind nginx / Caddy / a host proxy |
| `CORS_ORIGINS` | other websites allowed to call the public API (empty = only this server) |
| `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | session lifetime |
| `SMTP_*` | password-reset emails |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Supabase Storage for uploaded files (server only, never in the website) |
| `WHATSAPP_*` | WhatsApp Business Cloud API |
| `RAZORPAY_*` | real payments |

If the website is served from a different address than the server, set `VITE_API_URL` when building (`client/.env.production.example`).

## 5. WhatsApp
1. Meta for Developers: create an app with WhatsApp, note the **Phone number ID**, a permanent **access token** and the **app secret**.
2. In `server/.env` set `WHATSAPP_VERIFY_TOKEN` (any long random text), `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`; restart.
3. In Meta's webhook settings use `https://YOUR-DOMAIN/api/whatsapp/webhook` and the same verify token; subscribe to **messages**.
4. Incoming messages (and attachments) appear in **WhatsApp**; replies are sent from there. Every incoming message is checked against Meta's signature.
Limits: WhatsApp allows free-form replies only within 24 hours of the customer's last message; sending attachments from the dashboard is not built yet.

## 6. Files
Uploads (PDF, images, Word, Excel, PowerPoint, CSV, text, MP4/MOV; up to `MAX_UPLOAD_MB`) are checked by type and content, stored privately, and
downloaded only by signed-in admins as forced downloads. With `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` set they go to a private Supabase Storage bucket
(`admin-files`, created automatically); otherwise they are stored in the database.

## 7. Backups
- `deploy/backup.sh` saves the whole database (bookings, leads, admin accounts, chats, notes, file details, files kept in the database) as a verified file in
  `~/helppora-backups`, keeps 14 days, and never overwrites older backups. Needs `pg_dump` (`sudo apt install postgresql-client`).
- Daily at 3am: `crontab -e`, then add `0 3 * * * /opt/helppora/deploy/backup.sh >> /var/log/helppora-backup.log 2>&1`
- Restore: `deploy/restore.sh /path/to/backup.dump` (replaces current data; type `yes`), then restart the server.
- **Practise a restore** on a test database before you need it. Copy backups off the server too.
- Not in the backup: files kept in Supabase Storage. Supabase also makes its own backups depending on your plan; check what yours includes.

## 8. Running it
- Logs: JSON lines on the console (`journalctl -u helppora -f`) and, if `LOG_FILE` is set, in that file. Passwords, cookies, keys and the connection string are never logged.
- Restart after changing `server/.env`: `sudo systemctl restart helppora`. Update: copy the new files, `npm run install:all`, `npm run build`, restart.
- Health check for uptime monitors: `/healthz`.
- Shuts down cleanly on SIGTERM (finishes requests, closes the database).

## 9. Honest limits
- Tested against real PostgreSQL and imitations of Supabase Storage, Meta WhatsApp and SMTP. Run your own first real test on your Supabase project.
- The dashboard totals are worked out from the newest 10,000 records.
- Rate limits are kept in memory per server (fine for one server).
- Supabase's free tier has size limits (database and Storage) and may pause idle projects: check your plan.
- `worker/` and `wrangler.jsonc` are an older, separate Cloudflare option for the public site only. It does not include this admin dashboard.
