-- Limit — Supabase Postgres Schema & Row-Level Security
-- Paste and run this once in your Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- 1. User profiles & caller preferences (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone_number text not null default '',
  voice_accent text not null default 'yoruba',
  voice_gender text not null default 'female' check (voice_gender in ('female', 'male')),
  opening_template text not null default 'olodoooooo, shey poor man pikin sef dey go {place} . big back oshi',
  cooldown_minutes integer not null default 5 check (cooldown_minutes >= 1 and cooldown_minutes <= 1440),
  warning_buffer_meters integer not null default 150 check (warning_buffer_meters >= 0 and warning_buffer_meters <= 2000),
  strict_mode boolean not null default false,
  onboarding_completed boolean not null default false,
  buddy_name text not null default '',
  buddy_phone text not null default '',
  alert_buddy_on_relapse boolean not null default true,
  avg_spend_naira integer not null default 3500,
  clean_escapes integer not null default 0,
  relapses integer not null default 0,
  current_streak integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Auto-create profile row whenever a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, phone_number)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone_number', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Blocked places & personal rules
create table if not exists public.banned_zones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  address text,
  lat double precision not null,
  lng double precision not null,
  radius_meters integer not null default 200 check (radius_meters >= 25 and radius_meters <= 5000),
  reason text,
  custom_opening_line text,
  rule_type text not null default 'place' check (rule_type in ('place', 'category')),
  rule_query text,
  matched_places jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists banned_zones_user_created_idx
  on public.banned_zones (user_id, created_at desc);

alter table public.banned_zones enable row level security;

drop policy if exists "banned_zones_select_own" on public.banned_zones;
create policy "banned_zones_select_own"
  on public.banned_zones for select
  using (auth.uid() = user_id);

drop policy if exists "banned_zones_insert_own" on public.banned_zones;
create policy "banned_zones_insert_own"
  on public.banned_zones for insert
  with check (auth.uid() = user_id);

drop policy if exists "banned_zones_update_own" on public.banned_zones;
create policy "banned_zones_update_own"
  on public.banned_zones for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "banned_zones_delete_own" on public.banned_zones;
create policy "banned_zones_delete_own"
  on public.banned_zones for delete
  using (auth.uid() = user_id);

-- 3. Caught Log / Call history & transcripts
create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  zone_id uuid references public.banned_zones(id) on delete set null,
  zone_name text not null,
  distance_meters integer not null,
  channel text not null check (channel in ('browser', 'vapi', 'bimpe', 'twilio')),
  status text not null check (status in ('ringing', 'answered', 'declined', 'initiated', 'failed', 'completed')),
  opening_line text not null,
  provider_call_id text,
  transcript jsonb not null default '[]'::jsonb,
  excuse text,
  note text,
  outcome text not null default 'pending' check (outcome in ('pending', 'walked_away', 'ignored', 'relapse', 'buddy_alerted')),
  strike_level integer not null default 1,
  buddy_alerted boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists call_logs_user_created_idx
  on public.call_logs (user_id, created_at desc);

alter table public.call_logs enable row level security;

drop policy if exists "call_logs_select_own" on public.call_logs;
create policy "call_logs_select_own"
  on public.call_logs for select
  using (auth.uid() = user_id);

drop policy if exists "call_logs_insert_own" on public.call_logs;
create policy "call_logs_insert_own"
  on public.call_logs for insert
  with check (auth.uid() = user_id);

drop policy if exists "call_logs_update_own" on public.call_logs;
create policy "call_logs_update_own"
  on public.call_logs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Server-only transient call context table for Twilio/Vapi/Bimpe webhooks
create table if not exists public.call_contexts (
  id text primary key,
  provider text not null,
  provider_call_id text,
  phone_number text,
  place text not null,
  address text,
  distance_meters integer not null default 50,
  reason text,
  opening_line text not null,
  voice_accent text,
  voice_gender text,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.call_contexts enable row level security;
