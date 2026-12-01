# Limit

Stop sneaking back to places you banned. Limit watches your banned temptation spots on a live map, parses plain-English blocking rules with Gemini, and rings your phone with an Intron Sahara Nigerian voice when you get too close.

## Features

- **Single-Rule AI Blocking (`/api/rules/ai`)**: Type `"Block all fast food restaurants"` or `"Chicken Republic close to me"`—Gemini parses intent and creates one rule watching nearby matches sorted closest-first.
- **Tight Arrival Geofencing (`src/lib/geo.ts`)**: Triggers within 25–75 m (`40 m` default for restaurants/bars, `45 m` for individual spots) and tracks cooldowns.
- **Real Phone + In-App Calling**:
  - Outbound carrier calling via **Twilio** (with two-way Intron Sahara `<Play>` + Gemini `<Gather>` webhooks on HTTPS), **Vapi**, or **Bimpe**.
  - Interactive in-app ringing call screen with slide-to-answer, mic transcription, and live transcript saving.
- **Accountability Friction**: Hold-to-remove zones, optional Strict Mode confession requirement, and a persistent **Caught Log** backed by Supabase Postgres + RLS.

## Environment Variables

Copy `.env.example` into `.env.local` (locally) or **Vercel → Project Settings → Environment Variables**:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`
- `SAHARA_API_KEY`
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` *(and/or Vapi / Bimpe keys)*
- `LIMIT_PUBLIC_URL` *(optional on Vercel—automatically resolves from `VERCEL_PROJECT_PRODUCTION_URL`)*

## Local Development

```bash
npm install
npm test
npm run dev
```
