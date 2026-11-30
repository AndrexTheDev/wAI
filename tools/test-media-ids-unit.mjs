import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveMediaId } from '../packages/app/src/store/mediaIds.ts';

test('media ID reservation checks existing and queued IDs without editing originals', () => {
  const reserved = new Set(['queued']);
  const existing = ['existing'];
  const candidates = ['existing', 'queued', '', 'fresh'];
  assert.equal(reserveMediaId(existing, reserved, () => candidates.shift()), 'fresh');
  assert.deepEqual(existing, ['existing']);
  assert.deepEqual([...reserved], ['queued', 'fresh']);
  const next = ['fresh', 'new'];
  assert.equal(reserveMediaId(existing, reserved, () => next.shift()), 'new');
});

test('a broken random source is bounded and cannot reserve an invalid ID', () => {
  const reserved = new Set();
  let calls = 0;
  assert.equal(reserveMediaId(['collision'], reserved, () => { calls++; return 'collision'; }), null);
  assert.equal(calls, 32);
  assert.equal(reserveMediaId([], reserved, () => 'x'.repeat(257)), null);
  assert.equal(reserveMediaId([], reserved, () => { throw Error('random unavailable'); }), null);
  assert.equal(reserved.size, 0);
});
