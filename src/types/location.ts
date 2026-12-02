export type GeoPoint = {
  lat: number;
  lng: number;
};

export type MatchedPlace = {
  name: string;
  address?: string;
  lat: number;
  lng: number;
};

export type BannedZone = {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  reason?: string;
  customOpeningLine?: string;
  ruleType: 'place' | 'category';
  ruleQuery?: string;
  matchedPlaces: MatchedPlace[];
  active: boolean;
  lastTriggeredAt: number | null;
  createdAt: number;
};

export type ProximityStatus = 'safe' | 'approaching' | 'breached';

export type ProximityResult = {
  zone: BannedZone;
  distanceMeters: number;
  status: ProximityStatus;
  inCooldown: boolean;
  cooldownRemainingMs: number;
  matchedPlaceName?: string;
  matchedPoint?: GeoPoint;
};

export type UserProfile = {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  voiceAccent: string;
  voiceGender: 'female' | 'male';
  openingTemplate: string;
  cooldownMinutes: number;
  warningBufferMeters: number;
  strictMode: boolean;
  onboardingCompleted: boolean;
  buddyName: string;
  buddyPhone: string;
  alertBuddyOnRelapse: boolean;
  avgSpendNaira: number;
  cleanEscapes: number;
  relapses: number;
  currentStreak: number;
};

export type TranscriptTurn = {
  role: 'guard' | 'user';
  text: string;
};

export type CallOutcome = 'pending' | 'walked_away' | 'ignored' | 'relapse' | 'buddy_alerted';

export type CallLogEntry = {
  id: string;
  zoneId: string | null;
  zoneName: string;
  distanceMeters: number;
  channel: 'browser' | 'vapi' | 'bimpe' | 'twilio';
  status: 'ringing' | 'answered' | 'declined' | 'initiated' | 'failed' | 'completed';
  outcome: CallOutcome;
  strikeLevel: number;
  buddyAlerted: boolean;
  openingLine: string;
  providerCallId?: string;
  transcript: TranscriptTurn[];
  excuse?: string;
  note?: string;
  timestamp: number;
};

export const DEFAULT_OPENING_TEMPLATE =
  'olodoooooo, shey poor man pikin sef dey go {place} . big back oshi';
