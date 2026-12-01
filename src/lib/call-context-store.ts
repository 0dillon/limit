import 'server-only';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

export type ActiveCallContext = {
  id: string;
  provider: 'vapi' | 'bimpe' | 'twilio' | 'browser';
  providerCallId?: string;
  phoneNumber?: string;
  place: string;
  address?: string;
  distanceMeters: number;
  reason?: string;
  openingLine: string;
  voiceAccent?: string;
  voiceGender?: 'female' | 'male';
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  createdAt: number;
};

const DATA_DIR = join(process.cwd(), '.data');
const STORE_PATH = join(DATA_DIR, 'call-contexts.json');
const MAX_RECORDS = 50;

let memoryStore: ActiveCallContext[] | null = null;

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

type CallContextRow = {
  id: string;
  provider: ActiveCallContext['provider'];
  provider_call_id: string | null;
  phone_number: string | null;
  place: string;
  address: string | null;
  distance_meters: number;
  reason: string | null;
  opening_line: string;
  voice_accent: string | null;
  voice_gender: string | null;
  history: unknown;
  created_at: string;
};

function mapRow(row: CallContextRow): ActiveCallContext {
  return {
    id: row.id,
    provider: row.provider,
    providerCallId: row.provider_call_id || undefined,
    phoneNumber: row.phone_number || undefined,
    place: row.place,
    address: row.address || undefined,
    distanceMeters: row.distance_meters,
    reason: row.reason || undefined,
    openingLine: row.opening_line,
    voiceAccent: row.voice_accent || undefined,
    voiceGender: row.voice_gender === 'male' ? 'male' : row.voice_gender === 'female' ? 'female' : undefined,
    history: Array.isArray(row.history)
      ? (row.history as Array<{ role: 'user' | 'assistant'; content: string }>)
      : undefined,
    createdAt: Date.parse(row.created_at) || Date.now()
  };
}

function loadStore(): ActiveCallContext[] {
  if (memoryStore) return memoryStore;
  try {
    if (existsSync(STORE_PATH)) {
      const parsed = JSON.parse(readFileSync(STORE_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        memoryStore = parsed;
        return memoryStore;
      }
    }
  } catch {
    // Ignore unreadable cache
  }
  memoryStore = [];
  return memoryStore;
}

function persistStore(items: ActiveCallContext[]): void {
  memoryStore = items.slice(0, MAX_RECORDS);
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_PATH, JSON.stringify(memoryStore, null, 2), 'utf8');
  } catch {
    // Read-only filesystems (Vercel) still rely on Supabase + memory cache
  }
}

export async function saveCallContext(
  entry: Omit<ActiveCallContext, 'id' | 'createdAt'>
): Promise<ActiveCallContext> {
  const current = loadStore();
  const record: ActiveCallContext = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now()
  };
  persistStore([record, ...current]);

  const admin = getAdminClient();
  if (admin) {
    try {
      await admin.from('call_contexts').insert({
        id: record.id,
        provider: record.provider,
        provider_call_id: record.providerCallId || null,
        phone_number: record.phoneNumber || null,
        place: record.place,
        address: record.address || null,
        distance_meters: Math.round(record.distanceMeters),
        reason: record.reason || null,
        opening_line: record.openingLine,
        voice_accent: record.voiceAccent || null,
        voice_gender: record.voiceGender || null,
        history: record.history || []
      });
    } catch {
      // Fallback to memory/file store
    }
  }

  return record;
}

export async function getCallContextById(id: string): Promise<ActiveCallContext | null> {
  const admin = getAdminClient();
  if (admin) {
    try {
      const { data } = await admin.from('call_contexts').select('*').eq('id', id).single();
      if (data) return mapRow(data as CallContextRow);
    } catch {
      // Fallback
    }
  }
  return loadStore().find((item) => item.id === id) ?? null;
}

export async function updateCallContextHistory(
  id: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<void> {
  const current = loadStore();
  persistStore(current.map((item) => (item.id === id ? { ...item, history } : item)));

  const admin = getAdminClient();
  if (admin) {
    try {
      await admin.from('call_contexts').update({ history }).eq('id', id);
    } catch {
      // Fallback
    }
  }
}

export async function getLatestCallContext(maxAgeMs = 30 * 60_000): Promise<ActiveCallContext | null> {
  const admin = getAdminClient();
  if (admin) {
    try {
      const { data } = await admin
        .from('call_contexts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) return mapRow(data as CallContextRow);
    } catch {
      // Fallback
    }
  }
  const current = loadStore();
  const cutoff = Date.now() - maxAgeMs;
  return current.find((item) => item.createdAt >= cutoff) ?? current[0] ?? null;
}
