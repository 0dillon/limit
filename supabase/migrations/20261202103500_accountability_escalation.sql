-- Add accountability buddy, streak counters, and call outcome tracking
alter table public.profiles
  add column if not exists buddy_name text not null default '',
  add column if not exists buddy_phone text not null default '',
  add column if not exists alert_buddy_on_relapse boolean not null default true,
  add column if not exists avg_spend_naira integer not null default 3500,
  add column if not exists clean_escapes integer not null default 0,
  add column if not exists relapses integer not null default 0,
  add column if not exists current_streak integer not null default 0;

alter table public.call_logs
  add column if not exists outcome text not null default 'pending',
  add column if not exists strike_level integer not null default 1,
  add column if not exists buddy_alerted boolean not null default false;

alter table public.call_logs drop constraint if exists call_logs_outcome_check;
alter table public.call_logs
  add constraint call_logs_outcome_check
  check (outcome in ('pending', 'walked_away', 'ignored', 'relapse', 'buddy_alerted'));
