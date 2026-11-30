import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMediaSource } from '../packages/app/src/platform/mediaSource.ts';
const base = 'https://localhost/';
const convert = path => `${base}_capacitor_file_${path.slice('file://'.length)}`;
test('media conversion only exposes native file and inline sources without altering them', () => {
  const file = 'file:///data/user/0/dev.andrexthedev.wai/files/photos/one.jpg';
  assert.equal(resolveMediaSource(file, 'image', true, base, convert), 'https://localhost/_capacitor_file_/data/user/0/dev.andrexthedev.wai/files/photos/one.jpg');
  assert.equal(resolveMediaSource(file, 'image', false, base, convert), null);
  for (const [kind, data] of [['image', 'data:image/png;base64,YWJj'], ['audio', 'data:audio/webm;codecs=opus;base64,YWJj']]) {
    assert.equal(resolveMediaSource(data, kind, false, base, () => { throw Error('must not convert'); }), data);
  }
  assert.equal(resolveMediaSource('data:image/png;base64,YWJj', 'audio', true, base, convert), null);
});
test('unsafe origins, paths and failed converters do not create loadable URLs', () => {
  const file = 'file:///data/user/0/app/files/voice/one.webm';
  for (const bad of ['https://outside.example/a.png', '/photos/a.png', '//outside.example/a', 'javascript:alert(1)', 'content://provider/file', 'file://remote/path', 'file:///path?tracking=1', 'file:///path#fragment', 'file:///path\\evil', 'file:///path\n']) {
    assert.equal(resolveMediaSource(bad, 'image', true, base, convert), null, bad);
  }
  for (const result of ['https://outside.example/_capacitor_file_/x', 'https://localhost/other/x', 'https://localhost/_capacitor_file_/x?track=1', 'file:///data/x', 'javascript:alert(1)']) {
    assert.equal(resolveMediaSource(file, 'audio', true, base, () => result), null, result);
  }
  assert.equal(resolveMediaSource(file, 'audio', true, base, () => { throw Error('not available'); }), null);
});
