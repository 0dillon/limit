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
 * Parses a natural-language blocking request using Google Gemini (gemini-3.1-flash-lite),
 * falling back to OpenAI-compatible VOICE_LLM_API_KEY or deterministic intent parsing.
 */
export async function parseRuleWithAI(prompt: string): Promise<ParsedAiRule> {
  const deterministic = parseRuleDeterministically(prompt);
  const geminiKey = process.env.GEMINI_API_KEY;
  const systemInstruction = [
    'Convert a user geofence/location-blocking request into ONE JSON object:',
    '{"ruleType":"category"|"place","name":string,"ruleQuery":string,"osmTags":[{"key":string,"value":string}],"brandTerms":string[],"areaHint":string|null,"reason":string|null,"radiusMeters":number}',
    'Guidelines:',
    '- "block all fast food restaurants", "avoid bars", "block every chicken republic", "stay away from betting shops" => ruleType "category" (ONE single rule watching all matching locations).',
    '- A specific store/brand WITHOUT "all"/"every" (e.g. "block justrite", "chicken republic close to me", "block kfc near me") => ruleType "place", strip "close to me"/"near me" from name and brandTerms (so name="Chicken Republic", brandTerms=["Chicken Republic"]), and set areaHint=null so the app selects the closest branch.',
    '- Set areaHint ONLY if the user explicitly wrote a street, neighborhood, or city (e.g. "Ikeja", "Lekki", "Victoria Island", "Abule Egba"). Otherwise null.',
    '- Set osmTags appropriately (e.g. fast food => [{"key":"amenity","value":"fast_food"}]; bars => [{"key":"amenity","value":"bar"},{"key":"amenity","value":"pub"},{"key":"amenity","value":"nightclub"}]; supermarkets/Justrite/Shoprite => [{"key":"shop","value":"supermarket"}]).',
    '- Keep radiusMeters tight (35 to 60 meters, e.g. 40 for a restaurant/shop/bar, 55 for a mall/supermarket) so it only fires when the user is actually arriving right outside or inside, unless the user specifies another distance.',
    '- Extract personal reason if stated, else null. Output valid JSON only.'
  ].join('\n');

  const userSpecifiedDistance = /\b\d+\s*(m|meters?|metres?|km|kilometers?|kilometres?)\b/i.test(prompt);

  if (geminiKey) {
    for (const geminiModel of ['gemini-3.1-flash-lite', 'gemini-flash-latest']) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            signal: AbortSignal.timeout(7500),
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

        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawText) {
            return mergeAiJson(rawText, deterministic, userSpecifiedDistance);
          }
        }
      } catch {
        // Try next model or fallback
      }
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
    return mergeAiJson(content, deterministic, userSpecifiedDistance);
  } catch {
    return deterministic;
  }
}

function mergeAiJson(
  rawJson: string,
  fallback: ParsedAiRule,
  allowWideRadius = false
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
            .slice(0, 5)
        : fallback.brandTerms
    );

    const cleanedName = cleanTargetPhrase(parsed.name || fallback.name) || parsed.name || fallback.name;
    const cleanedQuery = cleanTargetPhrase(parsed.ruleQuery || fallback.ruleQuery) || parsed.ruleQuery || fallback.ruleQuery;

    return {
      ruleType: parsed.ruleType === 'category' ? 'category' : 'place',
      name: cleanedName.trim().slice(0, 120),
      ruleQuery: cleanedQuery.trim().slice(0, 120),
      osmQueries: osmQueries.length > 0 ? osmQueries : fallback.osmQueries,
      brandTerms: brandTerms.length > 0 ? brandTerms : fallback.brandTerms,
      areaHint:
        typeof parsed.areaHint === 'string' && parsed.areaHint.trim()
          ? parsed.areaHint.trim().slice(0, 120)
          : undefined,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 280)
          : fallback.reason,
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
  const overpassQuery = `[out:json][timeout:6];(${clauses.join('')});out center ${outLimit};`;
  const body = `data=${encodeURIComponent(overpassQuery)}`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(6500),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'LimitAccountabilityApp/1.0'
        },
        body
      });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('json')) continue;
      const json = (await res.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(json.elements)) return json.elements;
    } catch {
      // Try mirror
    }
  }
  return [];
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

/**
 * Resolves real nearby OpenStreetMap / Photon places matching a category or specific brand/place,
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
    const fullQ = [parsed.brandTerms[0] || parsed.ruleQuery, parsed.areaHint].filter(Boolean).join(' ');
    const [areaNom, areaPhoton] = await Promise.all([
      queryNominatim(fullQ, center, null, 12),
      queryPhoton(fullQ, center, 12)
    ]);
    for (const hit of [...areaNom, ...areaPhoton]) {
      pushCandidate({ name: hit.name, address: hit.address, lat: hit.lat, lng: hit.lng });
    }
  } else {
    const searchTerms =
      parsed.brandTerms.length > 0
        ? parsed.brandTerms.slice(0, 3)
        : [parsed.ruleQuery || parsed.name];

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

    // Query Overpass, Photon across brand/query variants, and bounded Nominatim in parallel!
    const [elements, photonHitsList, nomBounded] = await Promise.all([
      queryOverpass(clauses, 40),
      Promise.all(searchTerms.map((term) => queryPhoton(term, center, 15))),
      queryNominatim(searchTerms[0], center, 0.3, 15)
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

    const brandMatchers = parsed.brandTerms.map((t) => t.toLowerCase().replace(/\s+/g, ''));
    for (const hits of [...photonHitsList, nomBounded]) {
      for (const hit of hits) {
        if (brandMatchers.length > 0) {
          const normalized = `${hit.name} ${hit.address}`.toLowerCase().replace(/[^a-z0-9]/g, '');
          const matched = brandMatchers.some((b) => normalized.includes(b.replace(/[^a-z0-9]/g, '')));
          if (!matched) continue;
        }
        pushCandidate(hit);
      }
    }

    // Supplement/fallback via wider Nominatim + city-scoped query (still strictly <= 80km!)
    if (candidates.length === 0) {
      let cityName = '';
      try {
        const rev = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${center.lat}&lon=${center.lng}`,
          {
            signal: AbortSignal.timeout(3500),
            headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
          }
        );
        if (rev.ok) {
          const rJson = (await rev.json()) as {
            address?: { city?: string; state?: string; town?: string; county?: string };
          };
          cityName =
            rJson.address?.city ||
            rJson.address?.state ||
            rJson.address?.town ||
            rJson.address?.county ||
            '';
        }
      } catch {
        // Optional
      }

      const wideQueries = cityName
        ? searchTerms.flatMap((t) => [`${t} ${cityName}`, t])
        : searchTerms;
      const nomWideList = await Promise.all(
        wideQueries.slice(0, 4).map((t) => queryNominatim(t, center, null, 15))
      );
      for (const hits of nomWideList) {
        for (const hit of hits) {
          if (brandMatchers.length > 0) {
            const normalized = `${hit.name} ${hit.address}`.toLowerCase().replace(/[^a-z0-9]/g, '');
            const matched = brandMatchers.some((b) => normalized.includes(b.replace(/[^a-z0-9]/g, '')));
            if (!matched) continue;
          }
          pushCandidate(hit);
        }
      }
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  return candidates.slice(0, limit).map(({ name, address, lat, lng }) => ({ name, address, lat, lng }));
}
