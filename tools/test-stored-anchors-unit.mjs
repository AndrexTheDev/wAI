import test from 'node:test';
import assert from 'node:assert/strict';
import { isStoredAnchors } from '../packages/app/src/store/storedAnchors.ts';
const original = { id: 'one', name: '', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const check = (patch) => isStoredAnchors([{ ...original, ...patch }]);
test('valid records retain native media, old optional omissions, unknown extensions, and date edges', () => {
  assert.equal(check({ trail: [{ lat: 0, lng: 0, t: 1, accuracy: 2, breakBefore: true }] }), true);
  assert.equal(check({ source: undefined, favorite: undefined, archived: undefined, trail: undefined, createdAt: -1, category: 'future-category', extra: { untouched: true } }), true);
  assert.equal(check({ createdAt: 8.64e15, updatedAt: -8.64e15, photos: [{ id: 'p', file: 'file:///private/a.jpg', takenAt: 1 }], voices: [{ id: 'v', file: 'data:audio/webm;base64,AAAA', recordedAt: 1, durationMs: 0, mime: 'audio/webm' }], parking: { startedAt: 1, reminderState: 'scheduled' }, trail: [{ lat: 1, lng: 2, t: 1, accuracy: 0 }] }), true);
});
test('invalid fields and duplicate identities fail closed', () => {
  for (const patch of [
    { id: '' }, { createdAt: 8.64e15 + 1 }, { updatedAt: 1e100 }, { floorLabel: {} },
    { altitude: '12' }, { accuracy: -1 }, { favorite: 'false' }, { source: {} },
    { trail: [{ lat: 0, lng: 0, t: 1, accuracy: 2, breakBefore: 'false' }] },
    { trail: {} }, { trail: [null] }, { trail: [{ lat: 91, lng: 0, t: 1, accuracy: 1 }] },
    { parking: {} }, { parking: { startedAt: 0, reminderState: 'bad' } },
    { parking: { startedAt: 0, reminderState: 'scheduled', remindAt: 1e100 } },
    { photos: [{ file: 'file:///x', takenAt: 1 }] },
    { photos: [{ id: 'p', file: 'file:///x', takenAt: 1 }, { id: 'p', file: 'file:///y', takenAt: 1 }] },
    { voices: [{ id: 'v', file: 'file:///x', recordedAt: 1, durationMs: {}, mime: 'audio/webm' }] },
  ]) assert.equal(check(patch), false, JSON.stringify(patch));
  assert.equal(isStoredAnchors([original, { ...original }]), false);
});

test('accepted backup and recovery outputs are valid stored anchors', async () => {
  const { parseBackup, parseAnchorFile } = await import('../packages/shared/src/backup.ts');
  const photo = { id: 'p', file: 'data:image/png;base64,YWJj', takenAt: 1 };
  const voice = { id: 'v', file: 'data:audio/webm;base64,YWJj', durationMs: 1, recordedAt: 1, mime: 'audio/webm' };
  const item = { ...original, photos: [photo], voices: [voice], parking: { startedAt: 1, limitMinutes: 1, remindAt: 2, reminderState: 'scheduled' }, trail: [{ lat: 1, lng: 2, t: 1, accuracy: 0, breakBefore: true }] };
  const samples = [original, item, { ...item, photos: [{ ...photo, file: 'file:///private/x' }] }];
  for (const sample of samples) {
    const normal = JSON.stringify({ anchors: [sample] });
    const recovery = JSON.stringify({ format: 'wAI-raw-recovery', version: 1, unavailable: 0, entries: [{ key: 'anchors', raw: JSON.stringify([sample]) }] });
    assert.equal(isStoredAnchors(parseBackup(normal).anchors), true);
    assert.equal(isStoredAnchors(parseAnchorFile(recovery).anchors), true);
  }
  for (const bad of [{ ...item, photos: [photo, photo] }, { ...item, voices: [voice, voice] }]) {
    const raw = JSON.stringify({ anchors: [bad] });
    // The validator must reject before a value that hydration cannot read is written.
    assert.throws(() => parseBackup(raw));
  }
});
