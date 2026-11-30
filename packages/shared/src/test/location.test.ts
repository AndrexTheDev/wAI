import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEADING_STALE_MS, MAX_ESTIMATE_BASE_AGE_MS, POSITION_STALE_MS, estimatedPosition, isHeadingFresh, isNewUsableFix, positionStatus, proximityForFix, directionAccuracy } from '../location.ts';
import { createAnchor } from '../engine.ts';
import type { GeoFix } from '../types.ts';

const now = 1_000_000;
const fix: GeoFix = { lat: 48.1, lng: 11.5, accuracy: 5, timestamp: now, source: 'device' };

test('fixes expire without steps or further location callbacks', () => {
  assert.equal(positionStatus(null, now), 'missing');
  assert.equal(positionStatus(fix, now + POSITION_STALE_MS), 'fresh');
  assert.equal(positionStatus(fix, now + POSITION_STALE_MS + 1), 'stale');
  assert.equal(isNewUsableFix(fix, now + POSITION_STALE_MS + 1, 0), false);
});

test('invalid, future, duplicated and out-of-order measurements do not rebase', () => {
  for (const invalid of [
    { ...fix, timestamp: 0 }, { ...fix, timestamp: now + 2001 },
    { ...fix, lat: NaN }, { ...fix, lat: 91 }, { ...fix, lng: 181 },
    { ...fix, accuracy: -1 }, { ...fix, accuracy: Infinity },
  ]) assert.equal(isNewUsableFix(invalid, now, 0), false);
  assert.equal(isNewUsableFix(fix, now, now), false);
  assert.equal(isNewUsableFix(fix, now, now + 1), false);
  assert.equal(isNewUsableFix(fix, now, now - 1), true);
  assert.equal(isNewUsableFix(fix, now, now, true), true);
  assert.equal(isNewUsableFix({ ...fix, source: 'dead-reckoning' }, now, 0), false);
});

test('step estimates require a recent valid base and themselves expire when updates stop', () => {
  const estimate: GeoFix = { ...fix, source: 'dead-reckoning', accuracy: undefined };
  assert.equal(positionStatus(estimate, now), 'invalid');
  assert.equal(positionStatus(estimate, now, now - 1), 'estimated');
  assert.equal(positionStatus(estimate, now + POSITION_STALE_MS + 1, now), 'stale');
  const late = { ...estimate, timestamp: now + MAX_ESTIMATE_BASE_AGE_MS + 1 };
  assert.equal(positionStatus(late, late.timestamp, now), 'stale');
  assert.equal(positionStatus(estimate, now, now + 2001), 'invalid');
});

test('all proximity tiers are paused for large, absent, zero or estimated accuracy', () => {
  const anchor = createAnchor({ fix, category: 'car' });
  assert.equal(proximityForFix(2, fix, anchor), 4);
  assert.equal(proximityForFix(30, fix, anchor), 2);
  assert.equal(proximityForFix(80, fix, anchor), 1);
  for (const distance of [0, 2, 12, 30, 80, 500, NaN, Infinity, -1]) {
    for (const badFix of [{ ...fix, accuracy: 20 }, { ...fix, accuracy: 0 }, { ...fix, accuracy: undefined }, { ...fix, source: 'dead-reckoning' as const }]) {
      assert.equal(proximityForFix(distance, badFix, anchor), 0);
    }
    for (const badAnchor of [{ ...anchor, accuracy: undefined }, { ...anchor, accuracy: 50 }, { ...anchor, accuracy: 0 }, { ...anchor, source: 'dead-reckoning' as const }]) {
      assert.equal(proximityForFix(distance, fix, badAnchor), 0);
    }
  }
  for (const distance of [NaN, Infinity, -1]) assert.equal(proximityForFix(distance, fix, anchor), 0);
  assert.equal(proximityForFix(8, { ...fix, accuracy: 8 }, { ...anchor, accuracy: 8 }), 4);
  assert.equal(proximityForFix(8, { ...fix, accuracy: 8.01 }, anchor), 0);
});


test('a heading must be refreshed and cannot silently survive long gaps or clock jumps', () => {
  assert.equal(isHeadingFresh(now, now + HEADING_STALE_MS), true);
  assert.equal(isHeadingFresh(now, now + HEADING_STALE_MS + 1), false);
  assert.equal(isHeadingFresh(0, now), false);
  assert.equal(isHeadingFresh(now + 2001, now), false);
  assert.equal(isHeadingFresh(NaN, now), false);
});


test('a step estimate does not reuse stale height or claim measured accuracy', () => {
  const previous = { ...fix, altitude: 411 };
  const estimate = estimatedPosition(previous, now + 9000);
  assert.equal(estimate.altitude, undefined);
  assert.equal(estimate.accuracy, undefined);
  assert.equal(estimate.source, 'dead-reckoning');
  assert.equal(estimate.timestamp, now + 9000);
  assert.equal(createAnchor({ fix: estimate }).altitude, undefined);
});

test('approximate permission disables all proximity tiers for current or saved positions', () => {
  const anchor = createAnchor({ fix, category: 'car' });
  const coarse: GeoFix = { ...fix, source: 'device-coarse', accuracy: 1 };
  for (const distance of [0, 8, 15, 40, 100, 1000]) {
    assert.equal(proximityForFix(distance, coarse, anchor), 0);
    assert.equal(proximityForFix(distance, fix, { ...anchor, source: 'device-coarse', accuracy: 1 }), 0);
  }
  assert.equal(proximityForFix(2, { ...fix, source: 'device' }, { ...anchor, source: 'device' }), 4);
});


test('overlapping accuracy circles block direction but absence of accuracy is not treated as zero', () => {
  const anchor = createAnchor({ fix });
  assert.equal(directionAccuracy(9, fix, anchor), 'overlap');
  assert.equal(directionAccuracy(10, fix, anchor), 'overlap');
  assert.equal(directionAccuracy(10.01, fix, anchor), 'separated');
  assert.equal(directionAccuracy(50, { ...fix, accuracy: undefined }, anchor), 'unknown');
  assert.equal(directionAccuracy(50, fix, { ...anchor, accuracy: 0 }), 'unknown');
  assert.equal(directionAccuracy(50, { ...fix, source: 'dead-reckoning' }, anchor), 'unknown');
  assert.equal(directionAccuracy(50, fix, { ...anchor, source: 'dead-reckoning' }), 'unknown');
  assert.equal(directionAccuracy(NaN, fix, anchor), 'unknown');
});

test('unverified or synthetic source provenance cannot create real-world proximity claims', () => {
  const anchor = createAnchor({ fix, category: 'car' });
  for (const source of [undefined, null, '', 'future-source', 'gps', 'network', 'manual', 'import', 'demo']) {
    const unverifiedAnchor = { ...anchor, source } as unknown as typeof anchor;
    assert.equal(proximityForFix(2, fix, unverifiedAnchor), 0, `anchor source ${String(source)}`);
    assert.equal(directionAccuracy(50, fix, unverifiedAnchor), 'unknown');
    const unverifiedFix = { ...fix, source } as unknown as GeoFix;
    assert.equal(proximityForFix(2, unverifiedFix, anchor), 0, `fix source ${String(source)}`);
    assert.equal(directionAccuracy(50, unverifiedFix, anchor), 'unknown');
  }
  for (const source of ['device'] as const) {
    assert.equal(proximityForFix(2, { ...fix, source }, { ...anchor, source }), 4);
    assert.equal(directionAccuracy(50, { ...fix, source }, { ...anchor, source }), 'separated');
  }
  assert.equal(proximityForFix(2, { ...fix, source: 'demo' }, { ...anchor, source: 'demo' }), 4);
  assert.equal(directionAccuracy(50, { ...fix, source: 'demo' }, { ...anchor, source: 'demo' }), 'separated');
  assert.equal(directionAccuracy(50, { ...fix, source: 'device-coarse' }, anchor), 'separated');
});
