import {
  DEFAULT_OPENING_TEMPLATE,
  type BannedZone,
  type CallLogEntry,
  type CallOutcome,
  type MatchedPlace,
  type TranscriptTurn,
  type UserProfile
} from '@/types/location';

export type ProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone_number: string | null;
  voice_accent: string | null;
  voice_gender: 'female' | 'male' | null;
  opening_template: string | null;
  cooldown_minutes: number | null;
  warning_buffer_meters: number | null;
  strict_mode: boolean | null;
  onboarding_completed: boolean | null;
  buddy_name?: string | null;
  buddy_phone?: string | null;
  alert_buddy_on_relapse?: boolean | null;
  avg_spend_naira?: number | null;
  clean_escapes?: number | null;
  relapses?: number | null;
  current_streak?: number | null;
};

export type ZoneRow = {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  radius_meters: number;
  reason: string | null;
  custom_opening_line: string | null;
  rule_type?: 'place' | 'category' | null;
  rule_query?: string | null;
  matched_places?: unknown;
  active: boolean;
  last_triggered_at: string | null;
  created_at: string;
};

export type CallLogRow = {
  id: string;
  zone_id: string | null;
  zone_name: string;
  distance_meters: number;
  channel: 'browser' | 'vapi' | 'bimpe' | 'twilio';
  status: 'ringing' | 'answered' | 'declined' | 'initiated' | 'failed' | 'completed';
  opening_line: string;
  provider_call_id: string | null;
  transcript: unknown;
  excuse: string | null;
  note: string | null;
  outcome?: CallOutcome | null;
  strike_level?: number | null;
  buddy_alerted?: boolean | null;
  created_at: string;
};

export function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    fullName: row.full_name || '',
    email: row.email || '',
    phoneNumber: row.phone_number || '',
    voiceAccent: row.voice_accent || 'yoruba',
    voiceGender: row.voice_gender === 'male' ? 'male' : 'female',
    openingTemplate: row.opening_template || DEFAULT_OPENING_TEMPLATE,
    cooldownMinutes: row.cooldown_minutes ?? 5,
    warningBufferMeters: row.warning_buffer_meters ?? 150,
    strictMode: Boolean(row.strict_mode),
    onboardingCompleted: Boolean(row.onboarding_completed),
    buddyName: row.buddy_name || '',
    buddyPhone: row.buddy_phone || '',
    alertBuddyOnRelapse: row.alert_buddy_on_relapse ?? true,
    avgSpendNaira: row.avg_spend_naira ?? 3500,
    cleanEscapes: row.clean_escapes ?? 0,
    relapses: row.relapses ?? 0,
    currentStreak: row.current_streak ?? 0
  };
}

export function mapZone(row: ZoneRow): BannedZone {
  const matchedPlaces = Array.isArray(row.matched_places)
    ? row.matched_places.filter(
        (item): item is MatchedPlace =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as MatchedPlace).name === 'string' &&
              typeof (item as MatchedPlace).lat === 'number' &&
              typeof (item as MatchedPlace).lng === 'number'
          )
      )
    : [];

  return {
    id: row.id,
    name: row.name,
    address: row.address || undefined,
    lat: row.lat,
    lng: row.lng,
    radiusMeters: row.radius_meters,
    reason: row.reason || undefined,
    customOpeningLine: row.custom_opening_line || undefined,
    ruleType: row.rule_type === 'category' ? 'category' : 'place',
    ruleQuery: row.rule_query || undefined,
    matchedPlaces,
    active: row.active,
    lastTriggeredAt: row.last_triggered_at ? Date.parse(row.last_triggered_at) : null,
    createdAt: Date.parse(row.created_at)
  };
}

export function mapCallLog(row: CallLogRow): CallLogEntry {
  const transcript = Array.isArray(row.transcript)
    ? row.transcript.filter(
        (t): t is TranscriptTurn =>
          Boolean(t && (t.role === 'guard' || t.role === 'user') && typeof t.text === 'string')
      )
    : [];

  return {
    id: row.id,
    zoneId: row.zone_id,
    zoneName: row.zone_name,
    distanceMeters: row.distance_meters,
    channel: row.channel,
    status: row.status,
    outcome: row.outcome || 'pending',
    strikeLevel: row.strike_level ?? 1,
    buddyAlerted: Boolean(row.buddy_alerted),
    openingLine: row.opening_line,
    providerCallId: row.provider_call_id || undefined,
    transcript,
    excuse: row.excuse || undefined,
    note: row.note || undefined,
    timestamp: Date.parse(row.created_at)
  };
}
