import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parkingNotificationId, parkingNotificationCollision } from '../packages/app/src/platform/parkingIds.ts';

test('a real legacy 31-bit ID collision is blocked across different anchors', () => {
  const a = 'fixture-2e4a7933';
  const b = 'fixture-30a8cf5';
  assert.equal(parkingNotificationId(a, 0), 1061328053);
  assert.equal(parkingNotificationId(a, 0), parkingNotificationId(b, 0));
  assert.equal(parkingNotificationCollision(a, [a, b]), true);
  assert.equal(parkingNotificationCollision(b, [a, b]), true);
  assert.equal(parkingNotificationCollision(a, [a, 'ordinary']), false);
});
