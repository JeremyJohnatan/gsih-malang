-- Schema untuk Calendar Innovation Hub GSIH Malang (Supabase / PostgreSQL)
-- Jalankan file ini di Supabase Dashboard -> SQL Editor

create table if not exists public.bookings (
  id text primary key,
  booking_code text not null unique,
  organization_name text not null,
  event_name text not null,
  event_type text not null,
  event_description text not null,
  start_date text not null,
  end_date text not null,
  start_time text not null,
  end_time text not null,
  participant_count integer not null,
  pic_gsih text not null,
  room text not null,
  layout text,
  participant_type text not null,
  renter_name text not null,
  renter_phone text not null,
  renter_email text not null,
  document_url text not null,
  agreed_terms boolean not null default true,
  signature_data_url text not null,
  status text not null default 'Need Approval',
  admin_note text,
  spreadsheet_synced boolean not null default false,
  google_calendar_event_id text,
  google_calendar_html_link text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bookings_dates on public.bookings (start_date, end_date);
create index if not exists idx_bookings_status on public.bookings (status);
create index if not exists idx_bookings_created_at on public.bookings (created_at);

create table if not exists public.hub_config (
  id text primary key default 'default',
  passcode_hash text,
  passcode_salt text,
  session_secret text,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.login_attempts (
  ip_key text primary key,
  failures integer not null default 0,
  first_attempt_at bigint not null,
  locked_until bigint not null default 0
);

-- Aktifkan Row Level Security (RLS) agar tabel tidak bisa diakses langsung oleh client anon.
-- Backend server / Vercel API menggunakan SUPABASE_SERVICE_ROLE_KEY yang aman di server.
alter table public.bookings enable row level security;
alter table public.hub_config enable row level security;
alter table public.login_attempts enable row level security;
