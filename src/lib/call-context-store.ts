import 'server-only';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  createdAt: number;
};

const DATA_DIR = join(process.cwd(), '.data');
const STORE_PATH = join(DATA_DIR, 'call-contexts.json');
const MAX_RECORDS = 50;

let memoryStore: ActiveCallContext[] | null = null;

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
    // Start fresh if local state file is unreadable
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
    // Serverless environments with read-only filesystems still keep in-memory store
  }
}

export function saveCallContext(
  entry: Omit<ActiveCallContext, 'id' | 'createdAt'>
): ActiveCallContext {
  const current = loadStore();
  const record: ActiveCallContext = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now()
  };
  persistStore([record, ...current]);
  return record;
}

export function getCallContextById(id: string): ActiveCallContext | null {
  return loadStore().find((item) => item.id === id) ?? null;
}

export function updateCallContextHistory(
  id: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): void {
  const current = loadStore();
  const updated = current.map((item) => (item.id === id ? { ...item, history } : item));
  persistStore(updated);
}

export function getLatestCallContext(maxAgeMs = 30 * 60_000): ActiveCallContext | null {
  const current = loadStore();
  const cutoff = Date.now() - maxAgeMs;
  return current.find((item) => item.createdAt >= cutoff) ?? current[0] ?? null;
}

export function listCallContexts(): ActiveCallContext[] {
  return loadStore();
}
