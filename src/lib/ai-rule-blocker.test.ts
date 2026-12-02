import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesBrandTerms, parseRuleDeterministically } from './ai-rule-blocker.ts';

test('parseRuleDeterministically turns "block all fast food resturants" into one category rule', () => {
  const parsed = parseRuleDeterministically('block all fast food resturants');
  assert.equal(parsed.ruleType, 'category');
  assert.equal(parsed.name, 'Fast food restaurants');
  assert.deepEqual(parsed.osmQueries, [{ key: 'amenity', value: 'fast_food' }]);
  assert.ok(parsed.radiusMeters >= 25 && parsed.radiusMeters <= 60);
});

test('parseRuleDeterministically extracts reason after because', () => {
  const parsed = parseRuleDeterministically(
    'block all bars near me because I am staying sober this month'
  );
  assert.equal(parsed.ruleType, 'category');
  assert.equal(parsed.name, 'Bars and clubs');
  assert.equal(parsed.reason, 'I am staying sober this month');
});

test('parseRuleDeterministically strips "close to me" and keeps brand clean', () => {
  const parsed = parseRuleDeterministically('Chicken Republic Close To Me');
  assert.equal(parsed.ruleType, 'place');
  assert.equal(parsed.name, 'Chicken Republic');
  assert.deepEqual(parsed.brandTerms, ['Chicken Republic']);
});

test('parseRuleDeterministically keeps a single specific place as a place rule', () => {
  const parsed = parseRuleDeterministically('block Chicken Republic Adeola Odeku');
  assert.equal(parsed.ruleType, 'place');
  assert.equal(parsed.name, 'Chicken Republic Adeola Odeku');
});

test('matchesBrandTerms matches spaced and slightly misspelled brand names without false positives', () => {
  assert.equal(matchesBrandTerms('Just Rite', 'Ikorodu Road, Lagos', ['Justrite']), true);
  assert.equal(
    matchesBrandTerms('Justrite Superstore', 'Surulere Road, Ikeja, Lagos', ['justirte']),
    true
  );
  assert.equal(
    matchesBrandTerms('Justrite Superstore', 'Surulere Road, Ikeja, Lagos', ['just right']),
    true
  );
  assert.equal(matchesBrandTerms('High Court of Justice', 'Offa Road', ['Justrite']), false);
});
