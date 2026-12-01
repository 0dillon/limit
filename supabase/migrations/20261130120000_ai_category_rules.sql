-- Add AI category rule support while keeping each AI block as a single rule
alter table public.banned_zones
  add column if not exists rule_type text not null default 'place' check (rule_type in ('place', 'category')),
  add column if not exists rule_query text,
  add column if not exists matched_places jsonb not null default '[]'::jsonb;
