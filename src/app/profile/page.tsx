'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LogOut, PhoneCall, Save, Volume2 } from 'lucide-react';
import AppNav from '@/components/AppNav';
import BlurText from '@/components/BlurText';
import IncomingCallModal from '@/components/IncomingCallModal';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { mapProfile, type ProfileRow } from '@/lib/mappers';
import {
  pollPhoneCallStatus,
  primeBrowserSpeech,
  SILENT_WAV_DATA_URI,
  speakBrowserFallback
} from '@/lib/ringtone';
import { DEFAULT_OPENING_TEMPLATE, type BannedZone, type UserProfile } from '@/types/location';

const TEST_SPOT: BannedZone = {
  id: 'profile-test-spot',
  name: 'Chicken Republic',
  lat: 6.4281,
  lng: 3.4219,
  radiusMeters: 45,
  ruleType: 'place',
  matchedPlaces: [],
  active: true,
  lastTriggeredAt: null,
  createdAt: 0
};

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [voiceAccent, setVoiceAccent] = useState('yoruba');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [openingTemplate, setOpeningTemplate] = useState(DEFAULT_OPENING_TEMPLATE);
  const [cooldownMinutes, setCooldownMinutes] = useState(5);
  const [warningBufferMeters, setWarningBufferMeters] = useState(150);
  const [strictMode, setStrictMode] = useState(false);
  const [buddyName, setBuddyName] = useState('');
  const [buddyPhone, setBuddyPhone] = useState('');
  const [alertBuddyOnRelapse, setAlertBuddyOnRelapse] = useState(true);
  const [avgSpendNaira, setAvgSpendNaira] = useState(3500);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [testingPhone, setTestingPhone] = useState(false);
  const [canDialPhone, setCanDialPhone] = useState<boolean | null>(null);
  const [showTestModal, setShowTestModal] = useState(false);
  const [modalPhoneNote, setModalPhoneNote] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/profile').then((res) => (res.ok ? res.json() : null)),
      fetch('/api/calls/config').then((res) => (res.ok ? res.json() : null))
    ])
      .then(
        ([data, cfg]: [
          { profile: ProfileRow } | null,
          { vapi?: boolean; bimpe?: boolean; twilio?: boolean } | null
        ]) => {
          if (data) {
            const mapped = mapProfile(data.profile);
            setProfile(mapped);
            setFullName(mapped.fullName);
            setPhoneNumber(mapped.phoneNumber);
            setVoiceAccent(mapped.voiceAccent);
            setVoiceGender(mapped.voiceGender);
            setOpeningTemplate(mapped.openingTemplate);
            setCooldownMinutes(mapped.cooldownMinutes);
            setWarningBufferMeters(mapped.warningBufferMeters);
            setStrictMode(mapped.strictMode);
            setBuddyName(mapped.buddyName);
            setBuddyPhone(mapped.buddyPhone);
            setAlertBuddyOnRelapse(mapped.alertBuddyOnRelapse);
            setAvgSpendNaira(mapped.avgSpendNaira);
          }
          if (cfg) {
            setCanDialPhone(Boolean(cfg.vapi || cfg.bimpe || cfg.twilio));
          }
        }
      )
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName,
          phone_number: phoneNumber,
          voice_accent: voiceAccent,
          voice_gender: voiceGender,
          opening_template: openingTemplate,
          cooldown_minutes: cooldownMinutes,
          warning_buffer_meters: warningBufferMeters,
          strict_mode: strictMode,
          buddy_name: buddyName,
          buddy_phone: buddyPhone,
          alert_buddy_on_relapse: alertBuddyOnRelapse,
          avg_spend_naira: avgSpendNaira
        })
      });
      const data = (await res.json()) as { profile?: ProfileRow; error?: string };
      if (!res.ok || !data.profile) {
        setNotice(data.error || 'Could not save settings.');
        return;
      }
      setProfile(mapProfile(data.profile));
      setNotice('Saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestVoice = async () => {
    const sample = openingTemplate.replaceAll('{place}', 'Chicken Republic');
    const el = audioRef.current ?? new Audio();
    audioRef.current = el;
    el.pause();
    el.onended = null;
    el.onerror = null;
    el.src = SILENT_WAV_DATA_URI;
    void el.play().catch(() => {});
    primeBrowserSpeech();

    setPreviewing(true);
    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sample, accent: voiceAccent, gender: voiceGender })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        el.src = url;
        el.onended = () => {
          URL.revokeObjectURL(url);
          setPreviewing(false);
        };
        el.onerror = () => {
          URL.revokeObjectURL(url);
          setPreviewing(false);
        };
        await el.play();
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await speakBrowserFallback(sample);
    } finally {
      setPreviewing(false);
    }
  };

  const handleCallMyPhone = async () => {
    setTestingPhone(true);
    setNotice('');

    if (canDialPhone === false) {
      setModalPhoneNote(
        'Phone carrier dialing needs Twilio, Vapi, or Bimpe keys. Testing live voice call in your browser instead.'
      );
      setShowTestModal(true);
      setTestingPhone(false);
      return;
    }

    try {
      const res = await fetch('/api/calls/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber,
          place: 'Chicken Republic',
          distanceMeters: 40,
          openingLine: openingTemplate.replaceAll('{place}', 'Chicken Republic')
        })
      });
      const data = (await res.json()) as {
        ok?: boolean;
        provider?: string;
        providerCallId?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        setNotice(`Dialed ${phoneNumber} — waiting for carrier ring…`);
        if (data.provider === 'twilio' && data.providerCallId) {
          void pollPhoneCallStatus(data.providerCallId, phoneNumber, (msg) => setNotice(msg));
        }
      } else {
        setModalPhoneNote(data.error || 'Starting live in-app call instead.');
        setShowTestModal(true);
      }
    } finally {
      setTestingPhone(false);
    }
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  return (
    <div className="min-h-dvh text-ink">
      <AppNav
        rightSlot={
          <button
            type="button"
            className="ui-btn min-h-9 px-3.5 text-xs"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        }
      />

      <main className="mx-auto max-w-2xl px-5 pb-28 pt-8">
        <div className="mb-7 border-b-2 border-ink pb-5">
          <h1 className="m-0" aria-label="Profile & Settings">
            <BlurText
              text="Profile & Settings"
              animateBy="words"
              direction="bottom"
              delay={45}
              blur={3}
              distance={14}
              trigger="load"
              className="text-3xl font-bold tracking-tight text-ink"
            />
          </h1>
          <p className="m-0 mt-1.5 text-sm font-medium text-muted">
            Manage your details, phone number, and how Limit talks when you get too close.
          </p>
        </div>

        {loading ? (
          <div className="retro-panel p-6 text-sm font-medium text-muted">Loading profile…</div>
        ) : (
          <form onSubmit={handleSave} className="flex flex-col gap-5">
            <section className="retro-panel">
              <RetroWindowHeader title="Your Details" />
              <div className="flex flex-col gap-4 p-6">

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="prof-name">
                    Name
                  </label>
                  <input
                    id="prof-name"
                    className="ui-input"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="prof-email">
                    Email
                  </label>
                  <input id="prof-email" className="ui-input" value={profile?.email || ''} disabled />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="prof-phone">
                    Phone number (where Limit calls you)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="prof-phone"
                      className="ui-input mono"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+2348012345678"
                    />
                    <button
                      type="button"
                      className="ui-btn shrink-0 px-4 text-xs"
                      disabled={testingPhone || (canDialPhone ? !phoneNumber.trim() : false)}
                      onClick={() => void handleCallMyPhone()}
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      {testingPhone ? 'Calling…' : canDialPhone ? 'Test phone' : 'Test call'}
                    </button>
                  </div>
                  {canDialPhone === false && (
                    <p className="m-0 text-xs font-medium text-muted">
                      Your Nigerian voice key is active for in-app calls. To ring a mobile number directly, add Twilio, Vapi, or Bimpe credentials.
                    </p>
                  )}
                </div>
              </div>
            </section>

            <section className="retro-panel">
              <RetroWindowHeader
                title="Caller & Voice"
                rightSlot={
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-ink"
                    disabled={previewing}
                    onClick={() => void handleTestVoice()}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    {previewing ? 'Playing…' : 'Preview voice'}
                  </button>
                }
              />
              <div className="flex flex-col gap-4 p-6">

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-accent">
                      Accent
                    </label>
                    <select
                      id="prof-accent"
                      className="ui-input"
                      value={voiceAccent}
                      onChange={(e) => setVoiceAccent(e.target.value)}
                    >
                      <option value="yoruba">Yoruba</option>
                      <option value="igbo">Igbo</option>
                      <option value="hausa">Hausa</option>
                      <option value="nigerian_pidgin">Nigerian Pidgin</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-gender">
                      Voice
                    </label>
                    <select
                      id="prof-gender"
                      className="ui-input"
                      value={voiceGender}
                      onChange={(e) => setVoiceGender(e.target.value as 'female' | 'male')}
                    >
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="prof-template">
                    Opening roast line ({'{place}'} inserts the blocked spot)
                  </label>
                  <textarea
                    id="prof-template"
                    className="ui-input min-h-20 resize-y"
                    value={openingTemplate}
                    onChange={(e) => setOpeningTemplate(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-cooldown">
                      Repeat wait (minutes)
                    </label>
                    <input
                      id="prof-cooldown"
                      type="number"
                      min={1}
                      max={1440}
                      className="ui-input mono"
                      value={cooldownMinutes}
                      onChange={(e) => setCooldownMinutes(Math.max(1, Number(e.target.value) || 5))}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-buffer">
                      Heads-up distance (m)
                    </label>
                    <input
                      id="prof-buffer"
                      type="number"
                      min={0}
                      max={2000}
                      step={25}
                      className="ui-input mono"
                      value={warningBufferMeters}
                      onChange={(e) =>
                        setWarningBufferMeters(Math.max(0, Number(e.target.value) || 0))
                      }
                    />
                  </div>
                </div>

                <label className="retro-well flex cursor-pointer items-center justify-between gap-4 p-4">
                  <div>
                    <strong className="block text-sm font-bold text-ink">Strict Mode</strong>
                    <span className="text-xs font-medium text-muted">
                      Requires writing an excuse (saved to Caught Log) before you can remove a rule.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={strictMode}
                      onChange={(e) => setStrictMode(e.target.checked)}
                      className="sr-only"
                    />
                    <span
                      className="inline-flex border-2 border-ink bg-ink text-[11px]"
                      aria-hidden="true"
                    >
                      <span
                        className={`pixel px-2 py-1 font-bold ${
                          !strictMode ? 'bg-tile text-ink' : 'text-[var(--color-crt-muted)]'
                        }`}
                      >
                        OFF
                      </span>
                      <span
                        className={`pixel px-2 py-1 font-bold ${
                          strictMode ? 'bg-[var(--rb-accent)] text-[var(--rb-accent-fg)]' : 'text-[var(--color-crt-muted)]'
                        }`}
                      >
                        ON
                      </span>
                    </span>
                  </div>
                </label>
              </div>
            </section>

            <section className="retro-panel">
              <RetroWindowHeader title="Accountability Buddy & Savings" />
              <div className="flex flex-col gap-4 p-6">
                {profile && (
                  <div className="crt-screen grid grid-cols-3 gap-2 border-2 border-ink p-3 text-center">
                    <div>
                      <span className="pixel crt-muted block text-[10px]">Streak</span>
                      <strong className="pixel crt-amber mt-1 block text-lg">
                        {profile.currentStreak}
                      </strong>
                    </div>
                    <div>
                      <span className="pixel crt-muted block text-[10px]">Escapes</span>
                      <strong className="pixel crt-green mt-1 block text-lg">
                        {profile.cleanEscapes}
                      </strong>
                    </div>
                    <div>
                      <span className="pixel crt-muted block text-[10px]">Relapses</span>
                      <strong className="pixel mt-1 block text-lg text-[var(--color-danger)]">
                        {profile.relapses}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-buddy-name">
                      Buddy name (friend / partner)
                    </label>
                    <input
                      id="prof-buddy-name"
                      className="ui-input"
                      value={buddyName}
                      onChange={(e) => setBuddyName(e.target.value)}
                      placeholder="e.g. Tunde"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="prof-buddy-phone">
                      Buddy phone (SMS alert on relapse)
                    </label>
                    <input
                      id="prof-buddy-phone"
                      className="ui-input mono"
                      value={buddyPhone}
                      onChange={(e) => setBuddyPhone(e.target.value)}
                      placeholder="+2348012345678"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="prof-spend">
                    Average spend avoided per escape (₦)
                  </label>
                  <input
                    id="prof-spend"
                    type="number"
                    min={0}
                    max={1000000}
                    step={500}
                    className="ui-input mono"
                    value={avgSpendNaira}
                    onChange={(e) => setAvgSpendNaira(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>

                <label className="retro-well flex cursor-pointer items-center justify-between gap-4 p-4">
                  <div>
                    <strong className="block text-sm font-bold text-ink">Text Buddy on Relapse</strong>
                    <span className="text-xs font-medium text-muted">
                      Sends an SMS alert if you ignore Strike 2 or break a perimeter lockdown.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={alertBuddyOnRelapse}
                      onChange={(e) => setAlertBuddyOnRelapse(e.target.checked)}
                      className="sr-only"
                    />
                    <span
                      className="inline-flex border-2 border-ink bg-ink text-[11px]"
                      aria-hidden="true"
                    >
                      <span
                        className={`pixel px-2 py-1 font-bold ${
                          !alertBuddyOnRelapse ? 'bg-tile text-ink' : 'text-[var(--color-crt-muted)]'
                        }`}
                      >
                        OFF
                      </span>
                      <span
                        className={`pixel px-2 py-1 font-bold ${
                          alertBuddyOnRelapse
                            ? 'bg-[var(--rb-accent)] text-[var(--rb-accent-fg)]'
                            : 'text-[var(--color-crt-muted)]'
                        }`}
                      >
                        ON
                      </span>
                    </span>
                  </div>
                </label>
              </div>
            </section>

            {notice && (
              <div className="crt-screen mono crt-amber px-4 py-3 text-xs font-semibold">
                {notice}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button type="button" className="ui-btn" onClick={() => void handleSignOut()}>
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
              <button type="submit" className="ui-btn ui-btn-primary px-6" disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save settings'}
              </button>
            </div>
          </form>
        )}
      </main>

      {showTestModal && (
        <IncomingCallModal
          zone={TEST_SPOT}
          distanceMeters={40}
          openingLine={openingTemplate.replaceAll('{place}', TEST_SPOT.name)}
          voiceAccent={voiceAccent}
          voiceGender={voiceGender}
          phoneStatusNote={modalPhoneNote}
          onAnswered={() => undefined}
          onDeclined={() => undefined}
          onClose={() => setShowTestModal(false)}
        />
      )}
    </div>
  );
}
