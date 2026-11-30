import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTorchController } from '../packages/app/src/platform/torchController.ts';

test('off interrupts immediately and runs after a pending native enable', async () => {
  const events = [];
  let resolve;
  const controller = createTorchController(async (on, current) => {
    events.push(on ? 'start-on' : 'off');
    if (on) { await new Promise(r => { resolve = r; }); events.push('end-on'); }
    return true;
  }, () => events.push('interrupt'));
  const on = controller(true);
  await Promise.resolve();
  const off = controller(false);
  assert.deepEqual(events, ['start-on', 'interrupt']);
  resolve();
  assert.equal(await on, 'superseded');
  assert.equal(await off, 'ok');
  assert.deepEqual(events, ['start-on', 'interrupt', 'end-on', 'off']);
});

test('obsolete queued operations are skipped; errors do not poison later operations', async () => {
  const seen = [];
  let resolve;
  const controller = createTorchController(async (on) => {
    seen.push(on);
    if (seen.length === 1) await new Promise(r => { resolve = r; });
    if (seen.length === 2) throw Error('unavailable');
    return true;
  }, () => {});
  const first = controller(true);
  await Promise.resolve();
  const obsolete = controller(false);
  const latest = controller(true);
  resolve();
  assert.equal(await first, 'superseded');
  assert.equal(await obsolete, 'superseded');
  assert.equal(await latest, 'failed');
  assert.equal(await controller(false), 'ok');
  assert.deepEqual(seen, [true, true, false]);
});
