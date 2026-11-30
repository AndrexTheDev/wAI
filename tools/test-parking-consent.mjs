import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allParkingConsent, parkingConsent } from '../packages/app/src/store/parkingConsent.ts';

const a = { id: 'a', parking: { startedAt: 1, remindAt: 2, limitMinutes: 5, reminderState: 'scheduled' } };
const b = { id: 'b', parking: { startedAt: 2, remindAt: 3, limitMinutes: 5, reminderState: 'idle' } };
test('consent covers the timers shown, independent of anchor order', () => {
  assert.equal(parkingConsent({ id: 'x' }), undefined);
  assert.equal(allParkingConsent([]), undefined);
  assert.equal(allParkingConsent([a, b]), allParkingConsent([b, a]));
  assert.notEqual(parkingConsent(a), parkingConsent({ ...a, parking: { ...a.parking, remindAt: 4 } }));
  assert.notEqual(allParkingConsent([a]), allParkingConsent([a, b]));
  assert.notEqual(allParkingConsent([a, b]), allParkingConsent([a, { ...b, parking: { ...b.parking, reminderState: 'scheduled' } }]));
});
