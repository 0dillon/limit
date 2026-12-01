-- Server-only transient call context table so Twilio/Vapi/Bimpe webhooks stay stateless across serverless instances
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
