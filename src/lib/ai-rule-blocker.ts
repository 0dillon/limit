import type { MatchedPlace } from '../types/location.ts';
import { haversineMeters } from './geo.ts';

export type ParsedAiRule = {
  ruleType: 'category' | 'place';
  name: string;
  ruleQuery: string;
  osmQueries: Array<{ key: string; value: string }>;
  brandTerms: string[];
  areaHint?: string;
  reason?: string;
  radiusMeters: number;
};

type CategoryPreset = {
  keywords: RegExp;
  label: string;
  ruleQuery: string;
  osmQueries: Array<{ key: string; value: string }>;
  defaultRadius: number;
};

const CATEGORY_PRESETS: CategoryPreset[] = [
  {
    keywords:
      /\b(fast\s*food|fastfood|fast-food|restu?rants?|junk\s*food|fried\s*chicken|burgers?|pizza|shawarma|takeaway|take\s*out|eateries|eatery)\b/i,
    label: 'Fast food restaurants',
    ruleQuery: 'fast food',
    osmQueries: [
      { key: 'amenity', value: 'fast_food' },
      { key: 'amenity', value: 'restaurant' }
    ],
    defaultRadius: 40
  },
  {
    keywords: /\b(bars?|pubs?|night\s*clubs?|clubs?|lounges?|beer|alcohol|liquor|drinks?|drinking)\b/i,
    label: 'Bars and clubs',
    ruleQuery: 'bar',
    osmQueries: [
      { key: 'amenity', value: 'bar' },
      { key: 'amenity', value: 'pub' },
      { key: 'amenity', value: 'nightclub' },
      { key: 'shop', value: 'alcohol' }
    ],
    defaultRadius: 40
  },
  {
    keywords: /\b(betting|bet|gambling|casinos?|sports\s*bet|slot|slots)\b/i,
    label: 'Betting shops and casinos',
    ruleQuery: 'betting',
    osmQueries: [
      { key: 'shop', value: 'bookmaker' },
      { key: 'amenity', value: 'gambling' },
      { key: 'amenity', value: 'casino' }
    ],
    defaultRadius: 40
  },
  {
    keywords: /\b(cafes?|coffee|tea\s*shops?|espresso)\b/i,
    label: 'Coffee shops and cafes',
    ruleQuery: 'cafe',
    osmQueries: [{ key: 'amenity', value: 'cafe' }],
    defaultRadius: 35
  },
  {
    keywords: /\b(bakeries|bakery|pastry|pastries|ice\s*cream|dessert|sweets?|cake|donuts?|doughnuts?)\b/i,
    label: 'Bakeries and dessert spots',
    ruleQuery: 'bakery',
    osmQueries: [
      { key: 'shop', value: 'bakery' },
      { key: 'amenity', value: 'ice_cream' },
      { key: 'shop', value: 'pastry' },
      { key: 'shop', value: 'confectionery' }
    ],
    defaultRadius: 35
  },
  {
    keywords: /\b(malls?|shopping\s*centers?|supermarkets?|grocer(?:y|ies)|stores?|plazas?)\b/i,
    label: 'Malls and supermarkets',
    ruleQuery: 'supermarket',
    osmQueries: [
      { key: 'shop', value: 'mall' },
      { key: 'shop', value: 'supermarket' },
      { key: 'shop', value: 'department_store' }
    ],
    defaultRadius: 55
  }
];

function extractReason(prompt: string): { core: string; reason?: string } {
  const match = prompt.match(/\b(?:because|since|so i|to stop|to avoid|for)\b\s+(.+)$/i);
  if (!match || typeof match.index !== 'number') {
    return { core: prompt.trim() };
  }
  const core = prompt.slice(0, match.index).trim();
  const reason = match[1].trim().replace(/[.!?]+$/, '');
  return {
    core: core || prompt.trim(),
    reason: reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : undefined
  };
}

function cleanTargetPhrase(core: string): string {
  return core
    .replace(/^(please\s+)?(block|ban|stop me from going to|keep me out of|avoid|watch)\s+/i, '')
    .replace(/^(all|every|any|the\s+nearest|the\s+closest|nearest|closest)\s+(of\s+)?(the\s+)?/i, '')
    .replace(
      /\b(close to me|close by|next to me|near me|around me|closest to me|nearest to me|around here|near here|in my area|in this area|by me|nearby|everywhere)\b/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Deterministic natural-language parser used as fallback when Gemini/LLM keys are unavailable.
 */
export function parseRuleDeterministically(rawPrompt: string): ParsedAiRule {
  const { core, reason } = extractReason(rawPrompt);
  const isPluralOrAll = /\b(all|every|any|places|spots|joints|restaurants|resturants|bars|clubs|cafes|shops)\b/i.test(
    core
  );

  for (const preset of CATEGORY_PRESETS) {
    if (preset.keywords.test(core)) {
      const onlyFastFood =
        /\b(fast\s*food|fastfood|fast-food|junk\s*food|burgers?|pizza|fried\s*chicken|shawarma)\b/i.test(
          core
        );
      const osmQueries = onlyFastFood ? [{ key: 'amenity', value: 'fast_food' }] : preset.osmQueries;
      return {
        ruleType: 'category',
        name: preset.label,
        ruleQuery: preset.ruleQuery,
        osmQueries,
        brandTerms: [],
        reason,
        radiusMeters: preset.defaultRadius
      };
    }
  }

  const target = cleanTargetPhrase(core) || 'Blocked spot';
  if (isPluralOrAll) {
    return {
      ruleType: 'category',
      name: `All ${titleCase(target)}`,
      ruleQuery: target,
      osmQueries: [],
      brandTerms: [target],
      reason,
      radiusMeters: 45
    };
  }

  return {
    ruleType: 'place',
    name: titleCase(target),
    ruleQuery: target,
    osmQueries: [],
    brandTerms: [target],
    reason,
    radiusMeters: 45
  };
}

/**
 * Resolves a compact city/region label for a coordinate pair (used to give AI regional place/spelling context).
 */
export async function resolveCityHint(center: { lat: number; lng: number }): Promise<string> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${center.lat}&lon=${center.lng}&limit=1`,
      {
        signal: AbortSignal.timeout(2200),
        headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
      }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          properties?: { city?: string; state?: string; county?: string; country?: string };
        }>;
      };
      const p = json.features?.[0]?.properties;
      const hint = [p?.city || p?.county, p?.state, p?.country].filter(Boolean).join(', ');
      if (hint) return hint;
    }
  } catch {
    // Fallback to Nominatim below
  }

  try {
    const rev = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${center.lat}&lon=${center.lng}`,
      {
        signal: AbortSignal.timeout(2500),
        headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
      }
    );
    if (rev.ok) {
      const rJson = (await rev.json()) as {
        address?: { city?: string; state?: string; town?: string; county?: string; country?: string };
      };
      const a = rJson.address;
      return [a?.city || a?.town || a?.county, a?.state, a?.country].filter(Boolean).join(', ');
    }
  } catch {
    // Optional
  }

  return '';
}

/**
 * Parses a natural-language blocking request using Google Gemini (gemini-3.1-flash-lite),
 * repairing typos and phonetic misspellings using regional context when available.
 */
export async function parseRuleWithAI(prompt: string, cityHint?: string): Promise<ParsedAiRule> {
  const deterministic = parseRuleDeterministically(prompt);
  const geminiKey = process.env.GEMINI_API_KEY;
  const regionLine = cityHint
    ? `- User approximate area for disambiguation ONLY (do NOT copy into areaHint): ${cityHint}`
    : '';
  const systemInstruction = [
    'Convert a user geofence/location-blocking request into ONE JSON object:',
    '{"ruleType":"category"|"place","name":string,"ruleQuery":string,"osmTags":[{"key":string,"value":string}],"brandTerms":string[],"areaHint":string|null,"reason":string|null,"radiusMeters":number}',
    'Guidelines:',
    regionLine,
    '- ALWAYS fix spelling mistakes, phone autocorrects, merged/split words, and phonetic misspellings to the real store, restaurant, or brand (e.g. near Lagos/Nigeria: "just right", "justryte", "justrit", "justriye" => name="Justrite", brandTerms=["Justrite","Just Rite","Justrite Superstore"]; "chickn republic" => "Chicken Republic"; "shprite" => "Shoprite").',
    '- "block all fast food restaurants", "avoid bars", "block every chicken republic", "stay away from betting shops" => ruleType "category" (ONE single rule watching all matching locations).',
    '- A specific store/brand WITHOUT "all"/"every" (e.g. "block justrite", "chicken republic close to me", "block kfc near me") => ruleType "place", strip "close to me"/"near me" from name and brandTerms, and include common spacing/brand variants in brandTerms.',
    '- Set areaHint ONLY if the user EXPLICITLY wrote a street, neighborhood, or city inside their request (e.g. "Ikeja", "Lekki", "Abule Egba"). Otherwise MUST be null.',
    '- Set osmTags appropriately (e.g. fast food => [{"key":"amenity","value":"fast_food"}]; bars => [{"key":"amenity","value":"bar"},{"key":"amenity","value":"pub"},{"key":"amenity","value":"nightclub"}]; supermarkets/Justrite/Shoprite => [{"key":"shop","value":"supermarket"}]).',
    '- Keep radiusMeters tight (35 to 60 meters, e.g. 40 for a restaurant/shop/bar, 55 for a mall/supermarket) unless the user specifies another distance.',
    '- reason: ONLY preserve the user\'s own stated reason word-for-word when they wrote one (never replace it with generic reasons, AI commentary, or examples). Otherwise null. Output valid JSON only.'
  ]
    .filter(Boolean)
    .join('\n');

  const userSpecifiedDistance = /\b\d+\s*(m|meters?|metres?|km|kilometers?|kilometres?)\b/i.test(prompt);

  if (geminiKey) {
    try {
      const rawText = await Promise.any(
        ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'].map(async (geminiModel) => {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              signal: AbortSignal.timeout(7000),
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  { role: 'user', parts: [{ text: `${systemInstruction}\n\nUser request: ${prompt}` }] }
                ],
                generationConfig: {
                  temperature: 0.1,
                  maxOutputTokens: 320,
                  responseMimeType: 'application/json'
                }
              })
            }
          );
          if (!res.ok) throw new Error(`Gemini ${geminiModel} ${res.status}`);
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!text) throw new Error('Empty Gemini response');
          return text;
        })
      );
      if (rawText) {
        return mergeAiJson(rawText, deterministic, userSpecifiedDistance, prompt);
      }
    } catch {
      // Fallback to OpenAI-compatible key or deterministic parser
    }
  }

  const apiKey = process.env.VOICE_LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
  if (!apiKey) return deterministic;

  const baseUrl = (
    process.env.VOICE_LLM_BASE_URL ||
    (process.env.GROQ_API_KEY && !process.env.VOICE_LLM_API_KEY
      ? 'https://api.groq.com/openai/v1'
      : 'https://api.deepseek.com')
  ).replace(/\/$/, '');
  const model =
    process.env.VOICE_LLM_MODEL ||
    (process.env.GROQ_API_KEY && !process.env.VOICE_LLM_API_KEY
      ? 'llama-3.1-8b-instant'
      : 'deepseek-chat');

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(5500),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 280,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt }
        ]
      })
    });

    if (!res.ok) return deterministic;
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return deterministic;
    return mergeAiJson(content, deterministic, userSpecifiedDistance, prompt);
  } catch {
    return deterministic;
  }
}

function isAiCommentaryReason(reason: string): boolean {
  return /\b(user(?:'s|s)?\s+(?:phrase|input|query|request)|phonetic|autocorrect|misspell(?:ed|ing)|typo|corrected\s+spelling|intended\s+to|likely\s+resulted)\b/i.test(
    reason
  );
}

function mergeAiJson(
  rawJson: string,
  fallback: ParsedAiRule,
  allowWideRadius = false,
  rawPrompt = ''
): ParsedAiRule {
  try {
    const parsed = JSON.parse(rawJson) as {
      ruleType?: 'category' | 'place';
      name?: string;
      ruleQuery?: string;
      osmTags?: Array<{ key?: string; value?: string }>;
      brandTerms?: string[];
      areaHint?: string | null;
      reason?: string | null;
      radiusMeters?: number;
    };

    const osmQueries = Array.isArray(parsed.osmTags)
      ? parsed.osmTags
          .filter((t): t is { key: string; value: string } => Boolean(t?.key && t?.value))
          .slice(0, 6)
      : fallback.osmQueries;

    const brandTerms = (
      Array.isArray(parsed.brandTerms)
        ? parsed.brandTerms
            .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
            .map((b) => cleanTargetPhrase(b) || b.trim())
            .filter(Boolean)
            .slice(0, 6)
        : fallback.brandTerms
    );

    const cleanedName = cleanTargetPhrase(parsed.name || fallback.name) || parsed.name || fallback.name;
    const cleanedQuery = cleanTargetPhrase(parsed.ruleQuery || fallback.ruleQuery) || parsed.ruleQuery || fallback.ruleQuery;

    const rawHint =
      typeof parsed.areaHint === 'string' && parsed.areaHint.trim()
        ? parsed.areaHint.trim().slice(0, 120)
        : undefined;
    const promptLower = rawPrompt.toLowerCase();
    const areaHint =
      rawHint &&
      (!rawPrompt ||
        rawHint
          .toLowerCase()
          .split(/[\s,]+/)
          .some((tok) => tok.length >= 3 && promptLower.includes(tok)))
        ? rawHint
        : undefined;

    const candidateReason =
      typeof parsed.reason === 'string' && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 280)
        : undefined;
    const cleanReason =
      fallback.reason ||
      (candidateReason && !isAiCommentaryReason(candidateReason) ? candidateReason : undefined);

    return {
      ruleType: parsed.ruleType === 'category' ? 'category' : 'place',
      name: cleanedName.trim().slice(0, 120),
      ruleQuery: cleanedQuery.trim().slice(0, 120),
      osmQueries: osmQueries.length > 0 ? osmQueries : fallback.osmQueries,
      brandTerms: brandTerms.length > 0 ? brandTerms : fallback.brandTerms,
      areaHint,
      reason: cleanReason,
      radiusMeters:
        typeof parsed.radiusMeters === 'number' && Number.isFinite(parsed.radiusMeters)
          ? allowWideRadius
            ? Math.min(2000, Math.max(25, Math.round(parsed.radiusMeters)))
            : Math.min(75, Math.max(25, Math.round(parsed.radiusMeters)))
          : fallback.radiusMeters
    };
  } catch {
    return fallback;
  }
}

type OverpassElement = {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

async function queryOverpass(clauses: string[], outLimit: number): Promise<OverpassElement[]> {
  if (clauses.length === 0) return [];
  const overpassQuery = `[out:json][timeout:4];(${clauses.join('')});out center ${outLimit};`;
  const body = `data=${encodeURIComponent(overpassQuery)}`;

  try {
    return await Promise.any(
      OVERPASS_ENDPOINTS.map(async (endpoint) => {
        const res = await fetch(endpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(4000),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
            'User-Agent': 'LimitAccountabilityApp/1.0'
          },
          body
        });
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('json')) throw new Error('Overpass non-JSON');
        const json = (await res.json()) as { elements?: OverpassElement[] };
        if (!Array.isArray(json.elements)) throw new Error('Overpass invalid JSON');
        return json.elements;
      })
    );
  } catch {
    return [];
  }
}

async function queryPhoton(
  searchText: string,
  center: { lat: number; lng: number },
  limit = 15
): Promise<Array<{ name: string; address: string; lat: number; lng: number }>> {
  try {
    const params = new URLSearchParams({
      q: searchText,
      lat: String(center.lat),
      lon: String(center.lng),
      limit: String(limit)
    });
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          name?: string;
          street?: string;
          city?: string;
          state?: string;
          country?: string;
        };
      }>;
    };

    const results: Array<{ name: string; address: string; lat: number; lng: number }> = [];
    for (const f of json.features ?? []) {
      const coords = f.geometry?.coordinates;
      const name = f.properties?.name?.trim();
      if (!coords || coords.length < 2 || !name) continue;
      const [lng, lat] = coords;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const address = [f.properties?.street, f.properties?.city, f.properties?.state, f.properties?.country]
        .filter(Boolean)
        .join(', ');
      results.push({ name, address: address || name, lat, lng });
    }
    return results;
  } catch {
    return [];
  }
}

async function queryNominatim(
  searchText: string,
  center: { lat: number; lng: number },
  boundedRadiusDeg: number | null,
  limit = 20
): Promise<Array<{ name: string; address: string; lat: number; lng: number }>> {
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      limit: String(limit),
      addressdetails: '1',
      q: searchText
    });
    if (boundedRadiusDeg !== null) {
      params.set(
        'viewbox',
        `${center.lng - boundedRadiusDeg},${center.lat + boundedRadiusDeg},${center.lng + boundedRadiusDeg},${center.lat - boundedRadiusDeg}`
      );
      params.set('bounded', '1');
    } else {
      params.set(
        'viewbox',
        `${center.lng - 0.35},${center.lat + 0.35},${center.lng + 0.35},${center.lat - 0.35}`
      );
    }

    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
    });
    if (!res.ok) return [];

    const rows = (await res.json()) as Array<{
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
    }>;

    return rows
      .map((row) => {
        const lat = Number(row.lat);
        const lng = Number(row.lon);
        const shortName = row.name?.trim() || row.display_name.split(',')[0].trim();
        return { name: shortName, address: row.display_name, lat, lng };
      })
      .filter((r) => Boolean(r.name && Number.isFinite(r.lat) && Number.isFinite(r.lng)));
  } catch {
    return [];
  }
}

function buildBrandClauses(
  brandTerms: string[],
  radiusMeters: number,
  center: { lat: number; lng: number }
): string[] {
  const clauses: string[] = [];
  for (const brand of brandTerms.slice(0, 3)) {
    const cleanBrand = brand.replace(/["\\]/g, '').trim();
    if (cleanBrand.length >= 2) {
      const pattern = cleanBrand.replace(/\s+/g, '.?');
      clauses.push(`node["name"~"${pattern}",i](around:${radiusMeters},${center.lat},${center.lng});`);
      clauses.push(`way["name"~"${pattern}",i](around:${radiusMeters},${center.lat},${center.lng});`);
      clauses.push(`node["brand"~"${pattern}",i](around:${radiusMeters},${center.lat},${center.lng});`);
    }
  }
  return clauses;
}

export type ResolvedGeoHit = { name: string; address: string; lat: number; lng: number };

/**
 * Queries ArcGIS World Geocoder for named commercial POIs and retail chains.
 */
export async function queryArcGis(
  searchText: string,
  center?: { lat: number; lng: number },
  limit = 10
): Promise<ResolvedGeoHit[]> {
  try {
    const params = new URLSearchParams({
      f: 'json',
      outFields: 'PlaceName,Place_addr,Type',
      maxLocations: String(limit),
      SingleLine: searchText
    });
    if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
      params.set('location', `${center.lng},${center.lat}`);
    }

    const res = await fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${params.toString()}`,
      {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      candidates?: Array<{
        address?: string;
        score?: number;
        location?: { x?: number; y?: number };
        attributes?: { PlaceName?: string; Place_addr?: string; Type?: string };
      }>;
    };

    const hits: ResolvedGeoHit[] = [];
    for (const c of json.candidates ?? []) {
      const lat = c.location?.y;
      const lng = c.location?.x;
      if (typeof lat !== 'number' || typeof lng !== 'number') continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const placeName = (c.attributes?.PlaceName || c.address || '').trim();
      const placeAddr = (c.attributes?.Place_addr || c.address || placeName).trim();
      if (!placeName) continue;
      hits.push({
        name: placeName,
        address: placeAddr || placeName,
        lat,
        lng
      });
    }
    return hits;
  } catch {
    return [];
  }
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

function phoneticSkeleton(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/igh/g, 'i')
    .replace(/gh/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/([a-z0-9])\1+/g, '$1');
  if (cleaned.length <= 2) return cleaned;
  return cleaned[0] + cleaned.slice(1).replace(/[aeiouy]/g, '');
}

export function matchesBrandTerms(
  name: string,
  address: string,
  brandTerms: string[]
): boolean {
  if (brandTerms.length === 0) return true;
  const normFull = `${name} ${address}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normName = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameSkeleton = phoneticSkeleton(name);
  const firstWordSkeleton = phoneticSkeleton(name.split(/\s+/)[0] || name);
  const nameWords = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

  for (const term of brandTerms) {
    const cleanTerm = term.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!cleanTerm) continue;
    if (normFull.includes(cleanTerm)) return true;

    const termSkeleton = phoneticSkeleton(term);
    if (
      termSkeleton.length >= 4 &&
      (nameSkeleton === termSkeleton ||
        firstWordSkeleton === termSkeleton ||
        nameSkeleton.startsWith(termSkeleton))
    ) {
      return true;
    }

    if (cleanTerm.length >= 5 && normName.length >= 4) {
      const maxLen = Math.max(cleanTerm.length, normName.length);
      if (1 - editDistance(cleanTerm, normName) / maxLen >= 0.75) return true;
    }

    const termWords = term.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    if (
      termWords.length > 0 &&
      termWords.every((tw) =>
        nameWords.some((nw) => 1 - editDistance(tw, nw) / Math.max(tw.length, nw.length) >= 0.78)
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves real nearby Overpass, Photon, ArcGIS, and Nominatim places matching a category or brand/place,
 * strictly enforcing proximity (max 80km unless user specified an explicit area) and sorting closest-first.
 */
export async function resolveMatchingPlaces(
  parsed: ParsedAiRule,
  center: { lat: number; lng: number },
  limit = 20
): Promise<MatchedPlace[]> {
  const candidates: Array<MatchedPlace & { dist: number }> = [];
  const seen = new Set<string>();
  const maxDistanceMeters = parsed.areaHint ? 200_000 : 80_000;

  const pushCandidate = (place: MatchedPlace) => {
    const dist = haversineMeters(center, { lat: place.lat, lng: place.lng });
    if (dist > maxDistanceMeters) return;
    const key = `${place.name.toLowerCase()}@${place.lat.toFixed(3)},${place.lng.toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ ...place, dist });
  };

  if (parsed.areaHint) {
    const primaryTerm = parsed.brandTerms[0] || parsed.ruleQuery;
    const fullQ = [primaryTerm, parsed.areaHint].filter(Boolean).join(' ');
    const [areaNom, areaPhoton, areaArc] = await Promise.all([
      queryNominatim(fullQ, center, null, 12),
      queryPhoton(fullQ, center, 12),
      queryArcGis(fullQ, center, 12)
    ]);
    for (const hit of [...areaNom, ...areaPhoton, ...areaArc]) {
      if (parsed.brandTerms.length > 0 && !matchesBrandTerms(hit.name, hit.address, parsed.brandTerms)) {
        continue;
      }
      pushCandidate({ name: hit.name, address: hit.address, lat: hit.lat, lng: hit.lng });
    }
  } else {
    const searchTerms = Array.from(
      new Set(
        (parsed.brandTerms.length > 0 ? parsed.brandTerms : [parsed.ruleQuery || parsed.name])
          .map((t) => t.trim())
          .filter(Boolean)
      )
    ).slice(0, 4);

    const clauses: string[] = [];
    const radius = parsed.ruleType === 'category' ? 10000 : 35000;
    if (parsed.brandTerms.length > 0) {
      clauses.push(...buildBrandClauses(parsed.brandTerms, radius, center));
    }
    if (parsed.ruleType === 'category' || clauses.length === 0) {
      for (const tag of parsed.osmQueries.slice(0, 4)) {
        const safeKey = tag.key.replace(/[^a-zA-Z0-9_:]/g, '');
        const safeVal = tag.value.replace(/[^a-zA-Z0-9_:-]/g, '');
        if (safeKey && safeVal) {
          clauses.push(`node["${safeKey}"="${safeVal}"](around:${radius},${center.lat},${center.lng});`);
          clauses.push(`way["${safeKey}"="${safeVal}"](around:${radius},${center.lat},${center.lng});`);
        }
      }
    }

    // Query Overpass, Photon, ArcGIS, and bounded Nominatim across brand variants in parallel
    const [elements, photonHitsList, arcHitsList, nomHitsList] = await Promise.all([
      queryOverpass(clauses, 40),
      Promise.all(searchTerms.map((term) => queryPhoton(term, center, 15))),
      Promise.all(searchTerms.map((term) => queryArcGis(term, center, 12))),
      Promise.all(searchTerms.slice(0, 2).map((term) => queryNominatim(term, center, 0.35, 15)))
    ]);

    for (const el of elements) {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      const label = el.tags?.name || el.tags?.brand || parsed.name;
      if (typeof lat === 'number' && typeof lng === 'number') {
        const addrParts = [
          el.tags?.['addr:housenumber'],
          el.tags?.['addr:street'],
          el.tags?.['addr:suburb'] || el.tags?.['addr:city']
        ].filter(Boolean);
        pushCandidate({
          name: label,
          address: addrParts.length > 0 ? addrParts.join(', ') : undefined,
          lat,
          lng
        });
      }
    }

    for (const hits of [...arcHitsList, ...photonHitsList, ...nomHitsList]) {
      for (const hit of hits) {
        if (
          parsed.brandTerms.length > 0 &&
          !matchesBrandTerms(hit.name, hit.address, parsed.brandTerms)
        ) {
          continue;
        }
        pushCandidate(hit);
      }
    }

    // Supplement/fallback via wider Nominatim + city-scoped + phonetic query (still strictly <= 80km)
    if (candidates.length === 0) {
      const cityHint = await resolveCityHint(center);
      const shortCity = cityHint.split(',')[0]?.trim() || '';
      const phoneticFallbackTerms = searchTerms.flatMap((t) => {
        const collapsed = t.replace(/\s+/g, '');
        const iteVariant = collapsed.replace(/ight$/i, 'ite');
        return [t, collapsed, iteVariant].filter((v) => v.length >= 3);
      });
      const wideQueries = Array.from(
        new Set(
          shortCity
            ? phoneticFallbackTerms.flatMap((t) => [`${t} ${shortCity}`, t])
            : phoneticFallbackTerms
        )
      ).slice(0, 4);
      const [nomWideList, arcWideList] = await Promise.all([
        Promise.all(wideQueries.map((t) => queryNominatim(t, center, null, 15))),
        Promise.all(wideQueries.slice(0, 2).map((t) => queryArcGis(t, center, 10)))
      ]);
      for (const hits of [...arcWideList, ...nomWideList]) {
        for (const hit of hits) {
          if (
            parsed.brandTerms.length > 0 &&
            !matchesBrandTerms(hit.name, hit.address, parsed.brandTerms)
          ) {
            continue;
          }
          pushCandidate(hit);
        }
      }
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  return candidates.slice(0, limit).map(({ name, address, lat, lng }) => ({ name, address, lat, lng }));
}
