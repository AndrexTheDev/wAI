import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeSharePayload, encodeSharePayload, MAX_SHARE_CODE_CHARS, MAX_SHARE_INPUT_CHARS, sanitizeImportedAnchor } from '../codec.ts';
import { extractShareCode } from '../deeplink.ts';
import { base64urlEncode } from '../license.ts';

const raw = (s: string) => `WAIX1.${base64urlEncode(new TextEncoder().encode(s))}`;

test('malformed URL escapes and oversized pasted input are rejected without throwing', () => {
  assert.equal(extractShareCode('?code=%'), null);
  assert.equal(extractShareCode('?code=%E0%A4%A'), null);
  assert.equal(extractShareCode('x'.repeat(MAX_SHARE_INPUT_CHARS + 1)), null);
  assert.equal(extractShareCode('WAIX1.' + 'A'.repeat(MAX_SHARE_CODE_CHARS)), null);
  assert.equal(decodeSharePayload('WAIX1.' + 'A'.repeat(MAX_SHARE_CODE_CHARS)), null);
});

test('share decoder requires well-formed UTF-8, canonical base64url and a valid anchor', () => {
  for (const value of [
    'null', '[]', '1', '{"v":1,"a":true}', '{"v":1,"a":[]}',
    '{"v":1,"a":{"lat":91,"lng":1}}', '{"v":1,"a":{"lat":"1","lng":1}}',
    '{"v":1,"a":{"lat":1,"lng":2,"t":1e100}}',
    '{"v":1,"a":{"lat":1,"lng":2,"t":-1}}',
    '{"v":1,"a":{"lat":1,"lng":2,"alt":1e100}}',
  ]) assert.equal(decodeSharePayload(raw(value)), null, value);
  assert.equal(decodeSharePayload('WAIX1._w'), null); // invalid UTF-8
  assert.equal(decodeSharePayload('WAIX1.A'), null); // impossible base64 length
  assert.equal(decodeSharePayload('WAIX1.e30='), null); // not base64url as produced by the app
  assert.equal(sanitizeImportedAnchor(null), null);
  assert.equal(sanitizeImportedAnchor([]), null);
  assert.equal(sanitizeImportedAnchor({ lat: 1, lng: 2, note: 'x'.repeat(2001) }), null);
  assert.equal(sanitizeImportedAnchor({ lat: 1, lng: 2, zone: 123 }), null);
});

test('valid legacy and Unicode share codes still round-trip and normalize text', () => {
  const code = encodeSharePayload({ v: 1, a: { lat: -90, lng: 180, t: 0, alt: -30, n: '🚗 München', note: 'Ebene 3' } });
  const decoded = decodeSharePayload(code);
  assert.equal(decoded?.a.n, '🚗 München');
  assert.equal(decoded?.a.note, 'Ebene 3');
  assert.equal(decoded?.a.cat, 'other');
  assert.equal(extractShareCode(`https://example.invalid/a/?code=${encodeURIComponent(code)}`), code);
});

test('unknown share categories are retained, not silently changed; malformed categories are rejected', () => {
  for (const cat of ['__proto__', 'constructor', 'toString', 'future.category', '', 'x'.repeat(10000)]) {
    const code = encodeSharePayload({ v: 1, a: { lat: 1, lng: 2, cat } });
    assert.equal(decodeSharePayload(code)?.a.cat, cat);
  }
  for (const cat of [123, false, {}, ['car'], 'x'.repeat(10001)]) {
    const code = raw(JSON.stringify({ v: 1, a: { lat: 1, lng: 2, cat } }));
    assert.equal(decodeSharePayload(code), null);
  }
  assert.equal(sanitizeImportedAnchor({ lat: 1, lng: 2, cat: null })?.cat, 'other');
});
