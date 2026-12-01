import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpeningLine,
  evaluateZones,
  findTriggerCandidate,
  formatDistance,
  haversineMeters,
  stepToward
} from './geo.ts';
import type { BannedZone } from '../types/location.ts';

function makeZone(overrides: Partial<BannedZone> = {}): BannedZone {
  return {
    id: 'z-1',
    name: 'Chicken Republic Ikeja',
    lat: 6.6018,
    lng: 3.3515,
    radiusMeters: 200,
    ruleType: 'place',
    matchedPlaces: [],
    active: true,
    lastTriggeredAt: null,
    createdAt: 1_700_000_000_000,
    ...overrides
  };
}

test('haversineMeters measures short and zero distances accurately', () => {
  const origin = { lat: 6.6018, lng: 3.3515 };
  assert.equal(haversineMeters(origin, origin), 0);
  const north = { lat: 6.6028, lng: 3.3515 };
  const dist = haversineMeters(origin, north);
  assert.ok(dist > 105 && dist < 118, `expected ~111m, got ${dist}`);
});

test('evaluateZones classifies breached, approaching, and safe states and respects cooldown', () => {
  const now = 1_700_000_500_000;
  const zone = makeZone({ radiusMeters: 150, lastTriggeredAt: null });

  const inside = evaluateZones({ lat: 6.6023, lng: 3.3515 }, [zone], {
    cooldownMinutes: 5,
    warningBufferMeters: 150,
    nowMs: now
  });
  assert.equal(inside[0].status, 'breached');
  assert.equal(inside[0].inCooldown, false);
  assert.ok(findTriggerCandidate(inside));

  const cooled = evaluateZones({ lat: 6.6023, lng: 3.3515 }, [makeZone({ radiusMeters: 150, lastTriggeredAt: now - 60_000 })], {
    cooldownMinutes: 5,
    warningBufferMeters: 150,
    nowMs: now
  });
  assert.equal(cooled[0].status, 'breached');
  assert.equal(cooled[0].inCooldown, true);
  assert.equal(findTriggerCandidate(cooled), null);

  const approaching = evaluateZones({ lat: 6.6038, lng: 3.3515 }, [zone], {
    cooldownMinutes: 5,
    warningBufferMeters: 150,
    nowMs: now
  });
  assert.equal(approaching[0].status, 'approaching');

  const safe = evaluateZones({ lat: 6.61, lng: 3.3515 }, [zone], {
    cooldownMinutes: 5,
    warningBufferMeters: 150,
    nowMs: now
  });
  assert.equal(safe[0].status, 'safe');
});

test('evaluateZones watches all matchedPlaces inside one category rule', () => {
  const categoryRule = makeZone({
    id: 'cat-1',
    name: 'Fast food restaurants',
    ruleType: 'category',
    ruleQuery: 'fast food restaurants',
    radiusMeters: 150,
    lat: 6.4281,
    lng: 3.4219,
    matchedPlaces: [
      { name: 'KFC Lekki', lat: 6.44, lng: 3.46 },
      { name: 'Chicken Republic VI', lat: 6.4301, lng: 3.425 }
    ]
  });

  const results = evaluateZones({ lat: 6.4303, lng: 3.425 }, [categoryRule]);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'breached');
  assert.equal(results[0].matchedPlaceName, 'Chicken Republic VI');
  assert.equal(
    buildOpeningLine(results[0].zone, undefined, results[0].matchedPlaceName),
    'olodoooooo, shey poor man pikin sef dey go Chicken Republic VI . big back oshi'
  );
});

test('buildOpeningLine substitutes {place} with the banned location name', () => {
  const zone = makeZone({ name: 'Kilimanjaro Festac' });
  assert.equal(
    buildOpeningLine(zone),
    'olodoooooo, shey poor man pikin sef dey go Kilimanjaro Festac . big back oshi'
  );
});

test('stepToward moves closer to target without overshooting', () => {
  const start = { lat: 6.6018, lng: 3.3515 };
  const target = { lat: 6.6058, lng: 3.3515 };
  const initialDist = haversineMeters(start, target);
  const next = stepToward(start, target, 100);
  const nextDist = haversineMeters(next, target);
  assert.ok(nextDist < initialDist);
  assert.ok(Math.abs(initialDist - nextDist - 100) < 2);
});

test('formatDistance formats meters and kilometers cleanly', () => {
  assert.equal(formatDistance(85), '85 m');
  assert.equal(formatDistance(1450), '1.45 km');
});
