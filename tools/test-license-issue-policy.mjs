import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateIssuedPayload } from './license-issue-policy.mjs';
const payload = { p: 'wai', plan: 'pro', id: 'WAI-TEST', iat: 1700000000, seats: 1, via: 'manual' };
test('normal lifetime and time-limited issuance pass without accessing private keys', () => {
  assert.equal(validateIssuedPayload(payload), null);
  assert.equal(validateIssuedPayload({ ...payload, plan: 'pro-plus', exp: payload.iat + 1 }), null);
});
test('invalid options cannot result in unusable tokens or unsafe filenames', () => {
  for (const patch of [{ id: '../escape' }, { id: '' }, { id: 'x'.repeat(65) }, { seats: 0 }, { seats: NaN },
    { seats: 1.5 }, { exp: NaN }, { exp: payload.iat }, { exp: 1.5 }, { exp: 8_640_000_000_001 }, { sub: true }, { via: 0 }, { iat: Infinity }, { plan: 'free' }]) {
    assert.ok(validateIssuedPayload({ ...payload, ...patch }), JSON.stringify(patch));
  }
});
