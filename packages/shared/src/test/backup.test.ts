import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessBackupExport, backupHasIdConflict, makeBackupCopies, MAX_BACKUP_BYTES, mergeBackupAnchors, parseAnchorFile, parseBackup } from '../backup.ts';
import { createAnchor, mergeImported } from '../engine.ts';

const anchor = createAnchor({
  fix: { lat: 48.1, lng: 11.5, timestamp: 1000, source: 'gps', accuracy: 12 },
  name: 'Auto', category: 'car', note: 'Säule 2',
});
const backup = (anchors: unknown[]) => JSON.stringify({ app: 'wAI', format: 1, anchors });

test('format 1 and legacy anchor-only backups round-trip without replacing existing anchors', () => {
  const imported = parseBackup(backup([anchor]));
  assert.equal(imported.anchors.length, 1);
  assert.equal(imported.anchors[0].note, 'Säule 2');
  assert.equal(imported.omittedMedia, 0);
  assert.equal(mergeImported([anchor], imported.anchors).length, 1);
  assert.equal(parseBackup(JSON.stringify({ anchors: [anchor] })).anchors.length, 1);
  assert.throws(() => parseBackup(JSON.stringify({ app: 'other', anchors: [] })));
  assert.throws(() => parseBackup(JSON.stringify({ format: 2, anchors: [] })));
});

test('all data is validated before accepting any anchor', () => {
  for (const invalid of [null, {}, { ...anchor, lat: '48' }, { ...anchor, lng: 181 },
    { ...anchor, photos: {} }, { ...anchor, name: {} }, { ...anchor, archived: 'false' },
    { ...anchor, trail: [{ lat: 91, lng: 0, t: 1, accuracy: 1 }] }]) {
    assert.throws(() => parseBackup(backup([anchor, invalid])));
  }
  assert.throws(() => parseBackup(backup([anchor, anchor])), /duplicate/);
  assert.throws(() => parseBackup('{'));
  assert.throws(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1)), /large/);
});

test('only safe inline media is restored; native file references are counted and omitted', () => {
  const photos = [
    { id: 'p1', file: 'data:image/png;base64,YWJj', takenAt: 12 },
    { id: 'p2', file: 'file:///data/user/0/app/photos/example.jpg', takenAt: 12 },
  ];
  const voices = [
    { id: 'v1', file: 'data:audio/webm;codecs=opus;base64,YWJj', durationMs: 12, recordedAt: 13, mime: 'audio/webm' },
    { id: 'v2', file: 'file:///data/user/0/app/voice/a.webm', durationMs: 1, recordedAt: 13, mime: 'audio/webm' },
  ];
  const parsed = parseBackup(backup([{ ...anchor, photos, voices }]));
  assert.equal(parsed.omittedMedia, 2);
  assert.equal(parsed.anchors[0].photos.length, 1);
  assert.equal(parsed.anchors[0].voices.length, 1);
  for (const file of ['https://example.org/track.png', '../secrets', 'data:image/svg+xml;base64,YWJj', 'javascript:alert(1)']) {
    assert.throws(() => parseBackup(backup([{ ...anchor, photos: [{ id: 'p', file, takenAt: 1 }] }])));
  }
});

test('restored reminder does not claim an OS notification was scheduled', () => {
  const parsed = parseBackup(backup([{ ...anchor, parking: { startedAt: 1000, remindAt: 2000, reminderState: 'scheduled' } }]));
  assert.equal(parsed.anchors[0].parking?.reminderState, 'idle');
});

test('import IDs cannot silently alias a different existing anchor', () => {
  assert.equal(backupHasIdConflict([anchor], [anchor]), false);
  assert.equal(backupHasIdConflict([{ ...anchor, lat: 10 }], [anchor]), true);
  assert.equal(backupHasIdConflict([{ ...anchor, createdAt: anchor.createdAt + 1 }], [anchor]), true);
  assert.equal(backupHasIdConflict([{ ...anchor, id: 'different' }], [anchor]), false);
});


test('a raw recovery snapshot restores only validated anchors, not other keys', () => {
  const snapshot = JSON.stringify({
    format: 'wAI-raw-recovery', version: 1, unavailable: 2,
    entries: [
      { key: 'anchors', raw: JSON.stringify([anchor]) },
      { key: 'settings', raw: '{invalid but intentionally ignored}' },
      { key: 'license', raw: 'sensitive-value-not-restored' },
    ],
  });
  const result = parseAnchorFile(snapshot);
  assert.equal(result.kind, 'recovery');
  assert.equal(result.anchors[0].id, anchor.id);
  assert.equal(result.unavailable, 2);
  assert.equal(result.ignoredEntries, 2);
  assert.equal(parseAnchorFile(backup([anchor])).kind, 'backup');
});

test('raw recovery refuses corrupted, ambiguous, unsafe and unsupported content', () => {
  const make = (entries: unknown, version: unknown = 1, unavailable: unknown = 0) =>
    JSON.stringify({ format: 'wAI-raw-recovery', version, unavailable, entries });
  const valid = { key: 'anchors', raw: JSON.stringify([anchor]) };
  for (const input of [
    make([valid], 2), make([valid], 1, -1), make([valid], 1, 0.5),
    make([{ key: 'settings', raw: '{}' }]), make([{ key: 'anchors', raw: '[null]' }]),
    make([{ key: 'anchors', raw: '[broken' }]), make([valid, valid]),
    make([{ key: 'anchors', raw: 1 }]),
    make([{ key: 'anchors', raw: JSON.stringify([{ ...anchor, lat: 91 }]) }]),
    make([{ key: 'anchors', raw: JSON.stringify([{ ...anchor, photos: [{ id: 'p', file: 'https://example.org/a', takenAt: 1 }] }]) }]),
  ]) assert.throws(() => parseAnchorFile(input));
});

test('recovery reports native media that cannot be restored', () => {
  const rawAnchor = { ...anchor, photos: [{ id: 'p', file: 'file:///private/photo.jpg', takenAt: 1 }] };
  const result = parseAnchorFile(JSON.stringify({
    format: 'wAI-raw-recovery', version: 1, unavailable: 0,
    entries: [{ key: 'anchors', raw: JSON.stringify([rawAnchor]) }],
  }));
  assert.equal(result.omittedMedia, 1);
  assert.deepEqual(result.anchors[0].photos, []);
});


test('export preflight uses the actual import validator without changing the snapshot', () => {
  const eligible = backup([{ ...anchor, photos: [{ id: 'p', file: 'file:///private/photo.jpg', takenAt: 12 }] }]);
  assert.equal(assessBackupExport(eligible), 'eligible');
  assert.equal(parseBackup(eligible).omittedMedia, 1);
  assert.equal(assessBackupExport(backup([{ ...anchor, lat: 181 }])), 'invalid');
  assert.equal(assessBackupExport(backup([anchor, anchor])), 'invalid');
  assert.equal(assessBackupExport('{'), 'invalid');
});

test('export preflight uses UTF-8 byte count, not UTF-16 length', () => {
  const make = (padding: string) => JSON.stringify({ app: 'wAI', format: 1, anchors: [], padding });
  const empty = make('');
  const ascii = make('a'.repeat(MAX_BACKUP_BYTES - Buffer.byteLength(empty)));
  assert.equal(Buffer.byteLength(ascii), MAX_BACKUP_BYTES);
  assert.equal(assessBackupExport(ascii), 'eligible');
  assert.equal(assessBackupExport(ascii + ' '), 'too-large');
  const multibyte = make('é'.repeat(Math.floor((MAX_BACKUP_BYTES - Buffer.byteLength(empty)) / 2) + 1));
  assert.ok(multibyte.length < MAX_BACKUP_BYTES);
  assert.ok(Buffer.byteLength(multibyte) > MAX_BACKUP_BYTES);
  assert.equal(assessBackupExport(multibyte), 'too-large');
});

test('distinct backup IDs survive even when position and creation time coincide', () => {
  const samePlace = { ...anchor, id: 'other-id', name: 'Second anchor', note: 'Different note' };
  const fromFile = parseBackup(backup([samePlace])).anchors;
  const merged = mergeBackupAnchors([anchor], fromFile);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((a) => a.id === 'other-id')?.note, 'Different note');
  assert.equal(mergeBackupAnchors(merged, fromFile).length, 2);
  assert.equal(mergeBackupAnchors([anchor], [{ ...anchor, note: 'newer backup' }])[0].note, anchor.note);
});

test('backup retains native device and approximate-permission provenance', () => {
  for (const source of ['device', 'device-coarse'] as const) {
    const parsed = parseBackup(backup([{ ...anchor, source }]));
    assert.equal(parsed.anchors[0].source, source);
    assert.equal(parsed.anchors[0].accuracy, anchor.accuracy);
  }
});

test('trail boundaries survive backup import and invalid marker types are rejected', () => {
  const trail = [{ lat: 0, lng: 0, t: 1, accuracy: 4 }, { lat: 0, lng: 1, t: 2, accuracy: 4, breakBefore: true }];
  const saved = backup([{ ...anchor, trail }]);
  assert.deepEqual(parseBackup(saved).anchors[0].trail, trail);
  assert.deepEqual(parseAnchorFile(saved).anchors[0].trail, trail);
  const recovery = JSON.stringify({ format: 'wAI-raw-recovery', version: 1, unavailable: 0,
    entries: [{ key: 'anchors', raw: JSON.stringify([{ ...anchor, trail }]) }] });
  assert.deepEqual(parseAnchorFile(recovery).anchors[0].trail, trail);
  assert.equal(parseBackup(backup([{ ...anchor, trail: [{ ...trail[0], breakBefore: false }] }])).anchors[0].trail?.[0].breakBefore, false);
  assert.throws(() => parseBackup(backup([{ ...anchor, trail: [{ ...trail[0], breakBefore: 'false' }] }])));
});

test('optional backup copies preserve incoming contents and cannot collide with any planned IDs', () => {
  const existing = { ...anchor, id: 'existing', note: 'local' };
  const backupVersion = { ...existing, note: 'backup', trail: [{ lat: 0, lng: 0, t: 1, accuracy: 2, breakBefore: true }] };
  const newAnchor = { ...anchor, id: 'new-id', note: 'new' };
  const candidates = ['existing', 'new-id', 'copy-id'];
  const result = makeBackupCopies([backupVersion, newAnchor], [existing], () => candidates.shift()!);
  assert.equal(result.copied, 1);
  assert.equal(result.anchors[0].id, 'copy-id');
  assert.equal(result.anchors[0].note, 'backup');
  assert.deepEqual(result.anchors[0].trail, backupVersion.trail);
  assert.equal(result.anchors[1].id, 'new-id');
  assert.equal(existing.note, 'local');
  assert.equal(backupVersion.id, 'existing');
  assert.equal(mergeBackupAnchors([existing], result.anchors).length, 3);
  assert.throws(() => makeBackupCopies([backupVersion], [existing], () => 'existing'), /ID/);
  assert.throws(() => makeBackupCopies([backupVersion, backupVersion], [existing], () => 'unique'), /ID/);
});

test('retained media identities must be unique within each anchor and media type', () => {
  const photo = { id: 'media', file: 'data:image/png;base64,YWJj', takenAt: 1 };
  const voice = { id: 'media', file: 'data:audio/webm;base64,YWJj', durationMs: 1, recordedAt: 1, mime: 'audio/webm' };
  for (const invalid of [{ ...anchor, photos: [photo, photo] }, { ...anchor, voices: [voice, voice] }]) {
    const raw = backup([anchor, { ...invalid, id: 'second' }]);
    assert.throws(() => parseBackup(raw), /duplicate/);
    assert.throws(() => parseAnchorFile(raw), /duplicate/);
    assert.equal(assessBackupExport(raw), 'invalid');
    const recovery = JSON.stringify({ format: 'wAI-raw-recovery', version: 1, unavailable: 0, entries: [{ key: 'anchors', raw: JSON.stringify([invalid]) }] });
    assert.throws(() => parseAnchorFile(recovery), /duplicate/);
  }
  // IDs are scoped by type and anchor. Dropped native files cannot collide
  // with retained references; no valid portable data needs to be discarded.
  const mixed = { ...anchor, photos: [photo, { ...photo, file: 'file:///private/photo' }], voices: [voice] };
  const parsed = parseBackup(backup([mixed, { ...mixed, id: 'second' }]));
  assert.equal(parsed.omittedMedia, 2);
  assert.equal(parsed.anchors[0].photos.length, 1);
  assert.equal(parsed.anchors[0].voices.length, 1);
});

test('legacy photo direction metadata is retained without asserting its accuracy', () => {
  const photo = { id: 'old', file: 'data:image/png;base64,YWJj', takenAt: 1, heading: 225 };
  const raw = backup([{ ...anchor, photos: [photo] }]);
  assert.equal(parseBackup(raw).anchors[0].photos[0].heading, 225);
  assert.equal(parseAnchorFile(raw).anchors[0].photos[0].heading, 225);
  const recovery = JSON.stringify({ format: 'wAI-raw-recovery', version: 1, unavailable: 0, entries: [{ key: 'anchors', raw: JSON.stringify([{ ...anchor, photos: [photo] }]) }] });
  assert.equal(parseAnchorFile(recovery).anchors[0].photos[0].heading, 225);
});

test('backup and recovery preserve unknown category strings without weakening other validation', () => {
  for (const category of ['__proto__', 'constructor', 'toString', 'future.category', '']) {
    const item = { ...anchor, category };
    const raw = backup([item]);
    assert.equal(assessBackupExport(raw), 'eligible');
    assert.equal(parseBackup(raw).anchors[0].category, category);
    const recovery = JSON.stringify({ format: 'wAI-raw-recovery', version: 1, unavailable: 0,
      entries: [{ key: 'anchors', raw: JSON.stringify([item]) }] });
    assert.equal(parseAnchorFile(recovery).anchors[0].category, category);
  }
  for (const category of [false, 1, {}, 'x'.repeat(10001)]) {
    assert.throws(() => parseBackup(backup([{ ...anchor, category }])));
  }
  assert.equal(parseBackup(backup([{ ...anchor, category: undefined }])).anchors[0].category, 'other');
});
