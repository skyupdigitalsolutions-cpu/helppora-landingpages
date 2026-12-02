-- Helppora database for Supabase (Postgres).
-- Run this once: Supabase dashboard > SQL Editor > New query > paste everything > Run.
-- It is safe to run again: it only adds what is missing.

-- ============ Bookings and enquiries (also used by the Cloudflare version) ============
create table if not exists public.bookings (
  booking_id         text primary key,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz,
  source             text not null default 'popup',   -- 'popup' (service popup) or 'form' (Book Now form)
  section            text,
  service_name       text,
  customer_name      text,
  mobile             text,
  email              text,
  location           text,
  preferred_date     text,
  preferred_time     text,
  notes              text,
  amount             integer,
  total              integer,
  payment_method     text,
  transaction_id     text,
  status             text,
  razorpay_order_id  text
);
alter table public.bookings add column if not exists razorpay_order_id text;
alter table public.bookings add column if not exists lead_status text not null default 'New';
alter table public.bookings add column if not exists assigned_to text not null default '';
create index if not exists bookings_created_at_idx on public.bookings (created_at desc);
create index if not exists bookings_razorpay_order_idx on public.bookings (razorpay_order_id);

create table if not exists public.booking_notes (
  id          uuid primary key default gen_random_uuid(),
  booking_id  text not null references public.bookings(booking_id) on delete cascade,
  at          timestamptz not null default now(),
  by          text not null,
  text        text not null
);
create index if not exists booking_notes_booking_idx on public.booking_notes (booking_id, at);

-- ============ Admin accounts, sessions, reset links, audit trail ============
create table if not exists public.admin_users (
  id                   uuid primary key default gen_random_uuid(),
  email                text not null unique,
  name                 text not null default '',
  role                 text not null default 'admin' check (role in ('owner', 'admin')),
  password_hash        text not null,                   -- scrypt hash, never the password
  created_at           timestamptz not null default now(),
  password_changed_at  timestamptz default now(),
  failed_logins        integer not null default 0,
  locked_until         timestamptz,
  disabled             boolean not null default false,
  last_login_at        timestamptz
);
create table if not exists public.admin_sessions (
  token_hash           text primary key,                -- hash of the cookie value, never the value itself
  user_id              uuid not null references public.admin_users(id) on delete cascade,
  created_at           timestamptz not null default now(),
  last_active_at       timestamptz not null default now(),
  expires_at           timestamptz not null,            -- idle expiry, moves forward with activity
  absolute_expires_at  timestamptz not null,            -- hard limit
  ip                   text,
  ua                   text
);
create index if not exists admin_sessions_user_idx on public.admin_sessions (user_id);
create index if not exists admin_sessions_expires_idx on public.admin_sessions (expires_at);
create table if not exists public.admin_reset_tokens (
  token_hash  text primary key,
  user_id     uuid not null references public.admin_users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create table if not exists public.admin_audit (
  id          bigint generated always as identity primary key,
  type        text not null,
  user_id     uuid,
  email       text,
  ip          text,
  ua          text,
  detail      text,
  created_at  timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on public.admin_audit (created_at desc);

-- ============ Notifications, WhatsApp chats, uploaded files ============
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  type        text not null,
  title       text not null,
  body        text,
  link        text,
  created_at  timestamptz not null default now(),
  read        boolean not null default false,
  read_at     timestamptz
);
create index if not exists notifications_created_idx on public.notifications (created_at desc);
create table if not exists public.wa_conversations (
  id                 uuid primary key default gen_random_uuid(),
  wa_id              text not null unique,
  name               text,
  created_at         timestamptz not null default now(),
  last_message_at    timestamptz,
  last_message_text  text,
  last_direction     text,
  unread             integer not null default 0,
  assigned_to        text not null default ''
);
create index if not exists wa_conversations_last_idx on public.wa_conversations (last_message_at desc);
create table if not exists public.wa_messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.wa_conversations(id) on delete cascade,
  wa_message_id    text unique,
  direction        text not null check (direction in ('in', 'out')),
  type             text,
  text             text,
  media            jsonb,
  timestamp        timestamptz not null,
  status           text,
  error            text,
  sent_by          text
);
create index if not exists wa_messages_conv_idx on public.wa_messages (conversation_id, timestamp);
create table if not exists public.admin_files (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  category     text not null default 'General',
  mime         text not null,
  size         bigint not null,
  uploaded_by  text not null,
  uploaded_at  timestamptz not null default now(),
  storage      text not null default 'database'        -- 'database' or 'supabase' (Supabase Storage)
);
create index if not exists admin_files_uploaded_idx on public.admin_files (uploaded_at desc);
create table if not exists public.admin_file_blobs (
  file_id  uuid primary key references public.admin_files(id) on delete cascade,
  data     bytea not null
);

-- ============ Customer accounts (website sign-up / log-in) ============
create table if not exists public.customers (
  id                uuid primary key default gen_random_uuid(),
  email             text not null unique,
  name              text not null,
  mobile            text not null,
  location          text not null,
  password_hash     text not null,                   -- scrypt hash, never the password
  created_at        timestamptz not null default now(),
  failed_logins     integer not null default 0,
  locked_until      timestamptz,
  disabled          boolean not null default false,
  last_login_at     timestamptz
);
create table if not exists public.customer_sessions (
  token_hash   text primary key,                     -- hash of the cookie value, never the value itself
  customer_id  uuid not null references public.customers(id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  ip           text,
  ua           text
);
create index if not exists customer_sessions_customer_idx on public.customer_sessions (customer_id);
create index if not exists customer_sessions_expires_idx on public.customer_sessions (expires_at);

-- ============ Privacy: nobody can read these tables with the public keys ============
-- Row Level Security on, and no policies: the public (anon) and logged-in-user keys see nothing.
-- Only your server (its database connection, or the secret service key) can read and write.
do $$
declare t text;
begin
  foreach t in array array['bookings','booking_notes','admin_users','admin_sessions','admin_reset_tokens','admin_audit','notifications','wa_conversations','wa_messages','admin_files','admin_file_blobs','customers','customer_sessions']
  loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
    end if;
  end loop;
end $$;
