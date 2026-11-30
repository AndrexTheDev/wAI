import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../packages/app/src/store/storage.ts';

function fakeStorage() {
  const data = new Map();
  const flags = { write: false, read: false, remove: false, enumerate: false };
  const storage = {
    get length() { if (flags.enumerate) throw Error('blocked'); return data.size; },
    key(i) { if (flags.enumerate) throw Error('blocked'); return [...data.keys()][i] ?? null; },
    getItem(key) { if (flags.read) throw Error('blocked'); return data.get(key) ?? null; },
    setItem(key, value) { if (flags.write) throw Error('quota'); data.set(key, value); },
    removeItem(key) { if (flags.remove) throw Error('blocked'); data.delete(key); },
    clear() { data.clear(); },
  };
  return { storage, data, flags };
}

test('quota failures preserve the old data and remain visible until the failed key is saved', () => {
  const { storage, data, flags } = fakeStorage();
  data.set('wai.v1.anchors', JSON.stringify([{ id: 'old' }]));
  flags.write = true;
  const store = createStore(storage);
  assert.deepEqual(store.get('anchors', []), [{ id: 'old' }]);
  const changes = [];
  store.subscribe(() => changes.push(store.hasProblem()));
  assert.equal(store.set('anchors', [{ id: 'new' }]), false);
  assert.equal(store.hasProblem(), true);
  assert.deepEqual(JSON.parse(data.get('wai.v1.anchors')), [{ id: 'old' }]);
  flags.write = false;
  assert.equal(store.set('settings', {}), true);
  assert.equal(store.hasProblem(), true, 'success for a different key must not hide failure');
  assert.equal(store.set('anchors', [{ id: 'new' }]), true);
  assert.equal(store.hasProblem(), false);
  assert.deepEqual(changes, [true, false]);
});

test('unreadable or malformed data is not replaced with an automatic empty fallback', () => {
  const { storage, data } = fakeStorage();
  data.set('wai.v1.anchors', '{broken');
  const store = createStore(storage);
  assert.deepEqual(store.get('anchors', []), []);
  assert.equal(store.hasProblem(), true);
  assert.equal(store.set('anchors', []), false);
  assert.equal(data.get('wai.v1.anchors'), '{broken');
  assert.equal(store.remove('anchors'), true);
  assert.equal(store.set('anchors', ['new']), true);
  assert.equal(store.hasProblem(), false);
});

test('invalid shapes and unavailable reads block writes as well', () => {
  const { storage, data, flags } = fakeStorage();
  data.set('wai.v1.anchors', '{}');
  const store = createStore(storage);
  assert.deepEqual(store.get('anchors', [], Array.isArray), []);
  assert.equal(store.set('anchors', []), false);
  assert.equal(data.get('wai.v1.anchors'), '{}');
  flags.read = true;
  assert.equal(store.get('license', null), null);
  flags.read = false;
  assert.equal(store.set('license', { plan: 'free' }), false);
});

test('clear reports partial failure and volatile fallback does not claim durability', () => {
  const { storage, data, flags } = fakeStorage();
  data.set('wai.v1.anchors', '[]');
  const store = createStore(storage);
  flags.remove = true;
  assert.equal(store.clearAll(), false);
  assert.equal(store.hasProblem(), true);
  assert.ok(data.has('wai.v1.anchors'));
  flags.remove = false;
  assert.equal(store.clearAll(), true);
  assert.equal(store.hasProblem(), false);
  const memory = createStore(null);
  assert.equal(memory.hasProblem(), true);
  assert.equal(memory.set('anchors', [1]), false);
  assert.deepEqual(memory.get('anchors', []), [1]);
  assert.equal(memory.clearAll(), false);
});

test('an enumeration failure is not reported as a successful deletion', () => {
  const { storage, flags } = fakeStorage();
  const store = createStore(storage);
  flags.enumerate = true;
  assert.equal(store.clearAll(), false);
  assert.equal(store.hasProblem(), true);
  flags.enumerate = false;
  assert.equal(store.clearAll(), true);
  assert.equal(store.hasProblem(), false);
});

test('raw recovery exports readable blocked values without unlocking or modifying them', () => {
  const { storage, data, flags } = fakeStorage();
  data.set('wai.v1.anchors', '{damaged');
  data.set('wai.v1.license', 'not json');
  const store = createStore(storage);
  store.get('anchors', []);
  store.get('license', null);
  const first = store.recoverySnapshot();
  assert.deepEqual(first, { entries: [{ key: 'anchors', raw: '{damaged' }, { key: 'license', raw: 'not json' }], unavailable: 0 });
  assert.equal(store.set('anchors', []), false);
  assert.equal(data.get('wai.v1.anchors'), '{damaged');
  assert.equal(store.hasProblem(), true);
  flags.read = true;
  assert.deepEqual(store.recoverySnapshot(), { entries: [], unavailable: 2 });
  flags.read = false;
  data.delete('wai.v1.license');
  assert.deepEqual(store.recoverySnapshot(), { entries: [{ key: 'anchors', raw: '{damaged' }], unavailable: 1 });
});

test('a stale instance cannot overwrite a newer external value or clear the conflict by retrying', () => {
  const { storage, data } = fakeStorage();
  data.set('wai.v1.anchors', '["old"]');
  const a = createStore(storage);
  const b = createStore(storage);
  assert.deepEqual(a.get('anchors', []), ['old']);
  assert.deepEqual(b.get('anchors', []), ['old']);
  assert.equal(a.set('anchors', ['new-from-a']), true);
  b.observeExternalChange('wai.v1.anchors');
  assert.equal(b.hasConflict(), true);
  assert.equal(b.hasProblem(), true);
  assert.equal(b.set('anchors', ['new-from-b']), false);
  assert.equal(b.set('anchors', ['new-from-b']), false);
  assert.equal(data.get('wai.v1.anchors'), '["new-from-a"]');
  assert.deepEqual(b.recoverySnapshot(), { entries: [{ key: 'anchors', raw: '["new-from-a"]' }], unavailable: 0 });
});

test('external deletion and silent changes are caught; unrelated writes stay independent', () => {
  const { storage, data } = fakeStorage();
  data.set('wai.v1.anchors', '[1]');
  const store = createStore(storage);
  store.get('anchors', []);
  store.get('settings', {});
  data.delete('wai.v1.anchors');
  // No event delivered: the write-time check must still notice the deletion.
  assert.equal(store.set('anchors', [2]), false);
  assert.equal(store.hasConflict(), true);
  assert.equal(data.has('wai.v1.anchors'), false);
  assert.equal(store.set('settings', { locale: 'de' }), true);
  assert.equal(store.hasProblem(), true);
  assert.equal(store.recoverySnapshot().unavailable, 1);
});

test('a stale clear and remove do not erase a newer tracked value or other keys', () => {
  const { storage, data } = fakeStorage();
  data.set('wai.v1.anchors', '[1]');
  data.set('wai.v1.settings', '{}');
  const store = createStore(storage);
  store.get('anchors', []);
  store.get('settings', {});
  data.set('wai.v1.anchors', '[2]');
  assert.equal(store.clearAll(), false);
  assert.equal(store.remove('anchors'), false);
  assert.equal(data.get('wai.v1.anchors'), '[2]');
  assert.equal(data.get('wai.v1.settings'), '{}');
  assert.equal(store.hasConflict(), true);
});

test('a conflict notifies listeners even when another storage problem was already present', () => {
  const { storage, data, flags } = fakeStorage();
  data.set('wai.v1.anchors', '[1]');
  const store = createStore(storage);
  store.get('anchors', []);
  flags.write = true;
  store.set('settings', {});
  flags.write = false;
  const changes = [];
  store.subscribe(() => changes.push([store.hasProblem(), store.hasConflict()]));
  data.set('wai.v1.anchors', '[2]');
  store.observeExternalChange(null);
  assert.deepEqual(changes, [[true, true]]);
});

test('a missing tracked key is checked before clear even when no event arrived', () => {
  const { storage, data } = fakeStorage();
  data.set('wai.v1.anchors', '[1]');
  data.set('wai.v1.settings', '{}');
  const store = createStore(storage);
  store.get('anchors', []);
  store.get('settings', {});
  data.delete('wai.v1.anchors');
  assert.equal(store.clearAll(), false);
  assert.equal(store.hasConflict(), true);
  assert.equal(data.get('wai.v1.settings'), '{}');
});
