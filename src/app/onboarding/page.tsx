'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Search, Volume2 } from 'lucide-react';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import Stepper, { Step } from '@/components/Stepper';
import { getBestBrowserLocation } from '@/lib/browser-location';
import { speakBrowserFallback } from '@/lib/ringtone';
import { DEFAULT_OPENING_TEMPLATE } from '@/types/location';

type SearchResult = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
};

export default function OnboardingPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  const [aiPrompt, setAiPrompt] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [placeAddress, setPlaceAddress] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [reason, setReason] = useState('');
  const [radiusMeters, setRadiusMeters] = useState(200);

  const [voiceAccent, setVoiceAccent] = useState('yoruba');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [openingTemplate, setOpeningTemplate] = useState(DEFAULT_OPENING_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError('');
    try {
      const res = await fetch(`/api/places/search?q=${encodeURIComponent(query.trim())}`);
      if (!res.ok) throw new Error('Search failed');
      const data = (await res.json()) as {
        results?: Array<{ name: string; address: string; lat: number; lng: number }>;
      };
      setResults(
        (data.results ?? []).map((item, idx) => ({
          place_id: idx + 1,
          display_name: item.address && item.address !== item.name ? `${item.name}, ${item.address}` : item.name,
          lat: String(item.lat),
          lon: String(item.lng)
        }))
      );
    } catch {
      setError('Could not search places right now. You can add one on the map next.');
    } finally {
      setSearching(false);
    }
  };

  const useCurrentGpsAsSpot = async () => {
    setError('');
    try {
      const res = await getBestBrowserLocation();
      setCoords(res.point);
      if (!placeName.trim()) setPlaceName('My Temptation Spot');
    } catch (err) {
      setError(
        (err as { message?: string })?.message ||
          'Allow location access or search for an address above.'
      );
    }
  };

  const previewVoice = async () => {
    const sample = openingTemplate.replaceAll('{place}', placeName.trim() || 'Chicken Republic');
    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sample, accent: voiceAccent, gender: voiceGender })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    } catch {
      // Fallback
    }
    await speakBrowserFallback(sample);
  };

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice_accent: voiceAccent,
          voice_gender: voiceGender,
          opening_template: openingTemplate,
          onboarding_completed: true
        })
      });

      if (aiPrompt.trim() && !coords) {
        let center = { lat: 6.4281, lng: 3.4219 };
        try {
          center = (await getBestBrowserLocation()).point;
        } catch {
          try {
            const locRes = await fetch('/api/places/locate');
            if (locRes.ok) {
              const locData = (await locRes.json()) as { ok?: boolean; lat?: number; lng?: number };
              if (locData.ok && typeof locData.lat === 'number' && typeof locData.lng === 'number') {
                center = { lat: locData.lat, lng: locData.lng };
              }
            }
          } catch {
            // Keep default fallback
          }
        }
        await fetch('/api/rules/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: aiPrompt.trim(),
            lat: center.lat,
            lng: center.lng,
            radiusMeters,
            reason: reason.trim() || undefined
          })
        });
      } else if (placeName.trim() && coords) {
        await fetch('/api/zones', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: placeName.trim(),
            address: placeAddress || undefined,
            lat: coords.lat,
            lng: coords.lng,
            radius_meters: radiusMeters,
            reason: reason.trim() || undefined
          })
        });
      }

      router.push('/app');
      router.refresh();
    } catch {
      setError('Could not save your setup. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-3 flex w-full max-w-xl items-center justify-between">
        <span className="retro-tag retro-tag-amber">Quick setup</span>
        <button
          type="button"
          className="ui-btn min-h-8 px-3 text-xs"
          onClick={() => void handleFinish()}
          disabled={saving}
        >
          Skip for now
        </button>
      </div>

      <div className="retro-panel w-full max-w-xl">
        <RetroWindowHeader title="Account setup" />
        <div className="p-2">
          <Stepper
            width="100%"
            theme="light"
            frame={false}
            radius={0}
            accentColor="#b83214"
            backButtonText="Back"
            nextButtonText="Continue"
            completeButtonText={saving ? 'Saving…' : 'Open Guard'}
            onFinalStepCompleted={() => void handleFinish()}
          >
            <Step>
              <div className="flex flex-col gap-4 py-2">
                <div>
                  <h1 className="m-0 mb-1 text-xl font-bold text-ink">
                    Block your first spot
                  </h1>
                  <p className="m-0 text-sm text-muted">
                    Describe what to avoid in plain English or search for a specific place.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="ob-ai">
                    Describe a rule with AI
                  </label>
                  <input
                    id="ob-ai"
                    className="ui-input"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder='e.g. "Block all fast food restaurants"'
                  />
                </div>

                <form onSubmit={handleSearch} className="flex gap-2">
                  <input
                    className="ui-input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search e.g. Chicken Republic Ikeja"
                  />
                  <button
                    type="submit"
                    className="ui-btn h-10 w-10 shrink-0 p-0"
                    disabled={searching}
                    aria-label="Search"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                </form>

                {results.length > 0 && (
                  <div className="retro-well flex flex-col">
                    {results.map((item) => {
                      const shortName = item.display_name.split(',')[0].trim();
                      return (
                        <button
                          key={item.place_id}
                          type="button"
                          className="border-b border-ink bg-tile px-3 py-2.5 text-left last:border-b-0 hover:bg-well"
                          onClick={() => {
                            setPlaceName(shortName);
                            setPlaceAddress(item.display_name);
                            setCoords({ lat: Number(item.lat), lng: Number(item.lon) });
                            setResults([]);
                          }}
                        >
                          <p className="m-0 text-sm font-bold text-ink">{shortName}</p>
                          <p className="m-0 truncate text-xs text-muted">{item.display_name}</p>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="ob-name">
                    Place name
                  </label>
                  <input
                    id="ob-name"
                    className="ui-input"
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="e.g. Chicken Republic"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="ob-reason">
                    Why are you blocking it?
                  </label>
                  <input
                    id="ob-reason"
                    className="ui-input"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Saving money and cutting late-night fast food"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-ink" htmlFor="ob-radius">
                    Call me within <span className="mono">{radiusMeters} m</span>
                  </label>
                  <input
                    id="ob-radius"
                    type="range"
                    min={100}
                    max={1000}
                    step={50}
                    value={radiusMeters}
                    onChange={(e) => setRadiusMeters(Number(e.target.value))}
                    className="accent-mint"
                  />
                </div>

                {!coords && (
                  <button
                    type="button"
                    className="ui-btn min-h-9 whitespace-nowrap text-xs"
                    onClick={useCurrentGpsAsSpot}
                  >
                    Use my current location
                  </button>
                )}

                {error && <p className="m-0 text-xs font-semibold text-[var(--color-danger)]">{error}</p>}
              </div>
            </Step>

            <Step>
              <div className="flex flex-col gap-4 py-2">
                <div>
                  <h2 className="m-0 mb-1 text-xl font-bold text-ink">
                    Pick your caller voice
                  </h2>
                  <p className="m-0 text-sm text-muted">
                    Choose who rings you and customize what they say first.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-ink" htmlFor="ob-accent">
                      Accent
                    </label>
                    <select
                      id="ob-accent"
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
                    <label className="text-xs font-semibold text-ink" htmlFor="ob-gender">
                      Voice
                    </label>
                    <select
                      id="ob-gender"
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
                  <label className="text-xs font-semibold text-ink" htmlFor="ob-line">
                    Opening roast line ({'{place}'} inserts the spot name)
                  </label>
                  <textarea
                    id="ob-line"
                    className="ui-input min-h-20 resize-y"
                    value={openingTemplate}
                    onChange={(e) => setOpeningTemplate(e.target.value)}
                  />
                </div>

                <button type="button" className="ui-btn min-h-10 text-xs" onClick={() => void previewVoice()}>
                  <Volume2 className="h-4 w-4" />
                  Play voice preview
                </button>
              </div>
            </Step>
          </Stepper>
        </div>
      </div>
    </div>
  );
}
