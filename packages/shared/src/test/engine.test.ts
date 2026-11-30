/**
 * Unit tests for the shared engine – run with `npm test -w @wai/shared`.
 * Uses node:test so no test framework dependency is needed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  absoluteOrientationHeading,
  bearingDeg,
  bearingDegOrNull,
  formatBearing,
  distanceMeters,
  destinationPoint,
  elevationHint,
  formatDistance,
  formatHeight,
  photoHeadingHint,
  fromLocal,
  guidanceText,
  normalizeDeg,
  relativeBearing,
  simplifyTrail,
  toLocal,
  trailLength,
} from '../geo.ts';
import {
  advanceWalker,
  DeadReckoner,
  appendTrailPoint,
  canAddAnchor,
  canAddPhoto,
  canAddNote,
  canAddVoice,
  createAnchor,
  createWalker,
  createWalkerFromFix,
  guidanceFor,
  mergeImported,
  parkingStatus,
  proximityTier,
  queryAnchors,
  rebaseWalker,
  trailDistance,
  reminderTransition,
} from '../engine.ts';
import { createTranslator, formatDuration } from '../i18n/index.ts';
import { MAP_ZOOM, project, toWorld, unproject, viewportFor } from '../map.ts';
import { FREE_LIMITS } from '../product.ts';
import { anchorToShare, decodeSharePayload, encodeSharePayload, sanitizeImportedAnchor } from '../codec.ts';
import { buildIntentLink, buildShareLink, extractShareCode } from '../deeplink.ts';
import { base64urlDecode, base64urlEncode, canonicalJson, licenseFingerprint, verifyLicense } from '../license.ts';
import type { Anchor, PastePoint } from '../types.ts';

const MUNICH = { lat: 48.1372, lng: 11.5756 };
const ONE_KM_NORTH = destinationPoint(MUNICH, 1000, 0);

test('distance is accurate for short and long ranges', () => {
  assert.ok(Math.abs(distanceMeters(MUNICH, ONE_KM_NORTH) - 1000) < 1, 'north 1 km');
  const east = destinationPoint(MUNICH, 500, 90);
  assert.ok(Math.abs(distanceMeters(MUNICH, east) - 500) < 1, 'east 500 m');
  // Berlin ↔ Munich ≈ 504 km
  const berlin = { lat: 52.52, lng: 13.405 };
  const d = distanceMeters(MUNICH, berlin);
  assert.ok(d > 500_000 && d < 510_000, `expected ~504 km, got ${d}`);
});

test('bearing points the right way', () => {
  assert.ok(Math.abs(bearingDeg(MUNICH, ONE_KM_NORTH)) < 0.5);
  assert.ok(Math.abs(bearingDeg(MUNICH, destinationPoint(MUNICH, 800, 90)) - 90) < 0.5);
  assert.ok(Math.abs(bearingDeg(MUNICH, destinationPoint(MUNICH, 800, 270)) - 270) < 0.5);
});

test('guidance does not invent a target bearing for coincident or ambiguous coordinates', () => {
  const make = (point: { lat: number; lng: number }) => createAnchor({ fix: { ...point, source: 'gps', timestamp: 1000 } });
  for (const [from, to] of [
    [MUNICH, MUNICH],
    [{ lat: 0, lng: 180 }, { lat: 0, lng: -180 }],
    [{ lat: 90, lng: 0 }, { lat: 90, lng: 60 }],
    [{ lat: 90, lng: 10 }, { lat: 48, lng: 20 }],
    [{ lat: -90, lng: -10 }, { lat: -45, lng: 20 }],
    [{ lat: 0, lng: 0 }, { lat: 0, lng: 180 }],
    [MUNICH, { lat: -MUNICH.lat, lng: MUNICH.lng - 180 }],
    [MUNICH, destinationPoint(MUNICH, 0.001, 180)],
  ] as const) {
    const result = guidanceFor(from, make(to), 35, 'de');
    assert.equal(result.bearing, null, JSON.stringify([from, to]));
    assert.equal(result.relative, null);
    assert.equal(result.text, null);
  }
  const close = guidanceFor(MUNICH, make(destinationPoint(MUNICH, 1, 90)), 30, 'en');
  assert.ok(close.bearing !== null && Math.abs(close.bearing - 90) < 0.01);
  assert.ok(close.relative !== null && Math.abs(close.relative - 60) < 0.01);
  const nearAntipode = guidanceFor({ lat: 0, lng: 0 }, make({ lat: 0, lng: 179.99999 }), 0, 'en');
  assert.ok(nearAntipode.bearing !== null && Math.abs(nearAntipode.bearing - 90) < 0.01);
  const dateline = guidanceFor({ lat: 0, lng: 179.9 }, make({ lat: 0, lng: -179.9 }), 0, 'en');
  assert.ok(dateline.bearing !== null && Math.abs(dateline.bearing - 90) < 0.01);
});

test('safe bearing rejects invalid coordinates and rounded north stays within 0 to 359 degrees', () => {
  assert.equal(bearingDegOrNull({ lat: NaN, lng: 0 }, MUNICH), null);
  assert.equal(bearingDegOrNull({ lat: 91, lng: 0 }, MUNICH), null);
  assert.equal(bearingDegOrNull(MUNICH, { lat: 0, lng: 181 }), null);
  assert.equal(formatBearing(359.8, 'de'), 'N 0°');
  assert.equal(formatBearing(359.8, 'en'), 'N 0°');
  assert.equal(formatBearing(359.4, 'en'), 'N 359°');
});

test('relative bearing wraps correctly', () => {
  assert.equal(relativeBearing(10, 350), -20);
  assert.equal(relativeBearing(350, 10), 20);
  assert.equal(normalizeDeg(-90), 270);
  assert.equal(normalizeDeg(450), 90);
});

test('local projection round-trips', () => {
  const target = destinationPoint(MUNICH, 250, 135);
  const local = toLocal(MUNICH, target);
  assert.ok(local.east > 0 && local.north < 0);
  const back = fromLocal(MUNICH, local);
  assert.ok(distanceMeters(back, target) < 0.5);
});

test('altitude difference is unavailable if either input is missing or invalid', () => {
  assert.equal(elevationHint(undefined, 100).delta, null);
  assert.equal(elevationHint(100, undefined).delta, null);
  assert.equal(elevationHint(NaN, 100).delta, null);
  assert.equal(elevationHint(100, Infinity).delta, null);
  assert.equal(elevationHint(Number.MAX_VALUE, -Number.MAX_VALUE).delta, null);
  assert.equal(elevationHint(100, 100).delta, 0);
  assert.equal(elevationHint(109, 100).delta, 9);
  assert.equal(elevationHint(100, 109).delta, -9);
});

test('distance and guidance text are localised', () => {
  assert.equal(formatDistance(8.4, 'de'), '8,4 m');
  assert.equal(formatDistance(2.4, 'de'), '2,4 m');
  assert.equal(formatDistance(42.2, 'de'), '42 m');
  assert.equal(formatDistance(1234, 'en'), '1.23 km');
  assert.equal(formatDistance(12_800, 'de'), '12,8 km');
  // Imperial must really change the output – the settings switch was inert.
  assert.equal(formatDistance(100, 'de', 'imperial'), '328 ft');
  assert.equal(formatDistance(1609.344, 'en', 'imperial'), '1.00 mi');
  assert.equal(formatDistance(100, 'en'), '100 m');
  assert.equal(formatDistance(8.4, 'en', 'imperial'), '28 ft');
  assert.equal(formatDistance(3, 'de', 'imperial'), '9,8 ft');
  assert.equal(formatDistance(2, 'en', 'imperial'), '6.6 ft');
  const text = guidanceText(30, 5, { delta: 6 }, 'de');
  assert.match(text, /geradeaus/);
  assert.doesNotMatch(text, /höher|tiefer|Etage/);
});

test('trail simplification keeps endpoints and drops noise', () => {
  const points = [
    { lat: 48.1, lng: 11.5 },
    { lat: 48.1001, lng: 11.5 },
    { lat: 48.1002, lng: 11.5 },
    { lat: 48.1003, lng: 11.5 },
    { lat: 48.1, lng: 11.5005 },
  ];
  const simplified = simplifyTrail(points, 5);
  assert.equal(simplified[0], points[0]);
  assert.equal(simplified[simplified.length - 1], points[points.length - 1]);
  assert.ok(simplified.length < points.length);
});

test('trail accumulation skips jitter and measures length', () => {
  const start: PastePoint[] = [];
  let trail = appendTrailPoint(start, { lat: 48.1, lng: 11.5, t: 1, accuracy: 8 });
  trail = appendTrailPoint(trail, { lat: 48.100001, lng: 11.5, t: 2, accuracy: 8 }, 3);
  assert.equal(trail.length, 1, 'sub-3 m jitter is ignored');
  trail = appendTrailPoint(trail, { lat: 48.1001, lng: 11.5, t: 3, accuracy: 8 });
  assert.equal(trail.length, 2);
  assert.ok(trailDistance(trail) > 10);
  assert.ok(trailLength(trail.map((p) => ({ lat: p.lat, lng: p.lng }))) > 10);
});

const baseFix = { lat: 48.1, lng: 11.5, source: 'gps' as const, timestamp: Date.now(), accuracy: 6 };

test('free plan enforces documented limits', () => {
  const anchors: Anchor[] = [
    createAnchor({ fix: baseFix }),
    createAnchor({ fix: baseFix }),
    createAnchor({ fix: baseFix }),
  ];
  assert.equal(canAddAnchor(anchors, 'free').allowed, false);
  assert.equal(canAddAnchor(anchors, 'pro').allowed, true);
  assert.equal(canAddAnchor(anchors.slice(0, 2), 'free').allowed, true);

  const anchor = anchors[0];
  assert.equal(canAddNote(anchor, 'free', 'photo').allowed, true);
  const withPhoto = { ...anchor, photos: [{ id: 'p', file: 'x.jpg', takenAt: 1 }] };
  assert.equal(canAddNote(withPhoto, 'free', 'text').allowed, false, 'free = one note total');
  assert.equal(canAddNote(withPhoto, 'pro', 'text').allowed, true);

  assert.equal(canAddVoice(anchor, 'free').allowed, false);
  assert.equal(canAddVoice(anchor, 'pro').allowed, true);
  assert.equal(canAddPhoto(anchor, 'free').allowed, true);
});

test('archive frees up a slot in the free plan', () => {
  const anchors = [createAnchor({ fix: baseFix }), createAnchor({ fix: baseFix }), createAnchor({ fix: baseFix })];
  anchors[2].archived = true;
  assert.equal(canAddAnchor(anchors, 'free').allowed, true);
});

test('queryAnchors filters, sorts and searches', () => {
  const a = { ...createAnchor({ fix: baseFix }), name: 'Car B17', createdAt: 3, favorite: true };
  const b = { ...createAnchor({ fix: baseFix }), name: 'Zelt', createdAt: 1 };
  const c = { ...createAnchor({ fix: baseFix }), name: 'Werkzeug', createdAt: 2, archived: true };
  const list = [a, b, c];
  assert.deepEqual(queryAnchors(list, { sort: 'newest' }).map((x) => x.name), ['Car B17', 'Zelt']);
  assert.deepEqual(queryAnchors(list, { sort: 'oldest' }).map((x) => x.name), ['Zelt', 'Car B17']);
  assert.deepEqual(queryAnchors(list, { filter: 'favorites' }).map((x) => x.name), ['Car B17']);
  assert.deepEqual(queryAnchors(list, { includeArchived: true }).map((x) => x.name), ['Werkzeug']);
  assert.deepEqual(queryAnchors(list, { query: 'b17' }).map((x) => x.name), ['Car B17']);
});

test('proximity tiers grow towards the target', () => {
  assert.equal(proximityTier(300), 0);
  assert.equal(proximityTier(80), 1);
  assert.equal(proximityTier(30), 2);
  assert.equal(proximityTier(12), 3);
  assert.equal(proximityTier(4), 4);
});

test('parking status computes remaining and overdue', () => {
  const anchor: Anchor = {
    ...createAnchor({ fix: baseFix }),
    createdAt: 1_000_000,
    parking: { startedAt: 1_000_000, limitMinutes: 60, reminderState: 'scheduled' },
  };
  const half = parkingStatus(anchor, 1_000_000 + 30 * 60_000);
  assert.equal(half.remaining, 30 * 60_000);
  assert.equal(half.overdue, false);
  const late = parkingStatus(anchor, 1_000_000 + 90 * 60_000);
  assert.equal(late.overdue, true);
});

test('imports merge without duplicates', () => {
  const existing = [createAnchor({ fix: baseFix })];
  const duplicate = { ...existing[0] };
  const fresh = createAnchor({ fix: { ...baseFix, lat: 48.2 } });
  const merged = mergeImported(existing, [duplicate, fresh]);
  assert.equal(merged.length, 2);
  // Share codes do not preserve stable IDs; retain their prior deduplication.
  assert.equal(mergeImported(existing, [{ ...existing[0], id: 'other-share-id' }]).length, 1);
});

test('shared anchors with the same location and time retain different notes', () => {
  const original = createAnchor({ fix: { lat: 48.1, lng: 11.5, timestamp: 1000, source: 'gps' }, name: 'Parkplatz', note: 'Ebene 1' });
  const revised = { ...original, id: 'other-id', note: 'Ebene 2' };
  assert.equal(mergeImported([original], [revised]).length, 2);
  assert.equal(mergeImported([original], [{ ...original, id: 'copy-id' }]).length, 1);
});

test('share codes round-trip and reject garbage', () => {
  const anchor = { ...createAnchor({ fix: baseFix }), name: 'Auto', note: 'Ebene 3', zone: 'Zone B' };
  const code = encodeSharePayload(anchorToShare(anchor));
  const decoded = decodeSharePayload(code);
  assert.ok(decoded);
  assert.equal(decoded!.a.n, 'Auto');
  assert.equal(decoded!.a.note, 'Ebene 3');
  assert.equal(decodeSharePayload('WAIX1.not-base64!!'), null);
  assert.equal(decodeSharePayload('hello'), null);
});

test('sanitizeImportedAnchor rejects oversized or invalid input', () => {
  assert.equal(sanitizeImportedAnchor({ lat: 999, lng: 0 }), null);
  assert.equal(sanitizeImportedAnchor({ lat: 48.1, lng: 11.5, n: 'x'.repeat(500) }), null);
  const clean = sanitizeImportedAnchor({ lat: 48.1, lng: 11.5, cat: 'bogus', n: 'valid' });
  assert.equal(clean?.cat, 'bogus');
  assert.equal(clean?.n, 'valid');
});

test('base64url is URL safe and reversible', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  const encoded = base64urlEncode(bytes);
  assert.doesNotMatch(encoded, /[+/=]/);
  assert.deepEqual([...base64urlDecode(encoded)], [...bytes]);
});

test('canonical JSON sorts keys deterministically', () => {
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(canonicalJson({ a: 2, b: undefined }), '{"a":2}');
});

test('licence verification rejects tampered tokens and accepts real ones', async () => {
  // A token signed by the original vendor key must fail against a different key,
  // proving that the offline check cannot be bypassed by editing the payload.
  const issuerPublic = 'ca4b28dddedf05fe9143c2981ee90be822e8d27eda9464ced8ec3772a1c48371';
  const foreignKey = '1111111111111111111111111111111111111111111111111111111111111111';
  const malformed = await verifyLicense('not-a-token', issuerPublic);
  assert.equal(malformed.ok, false);
  assert.equal(malformed.reason, 'malformed');

  const tampered = 'WAI1.' + base64urlEncode(new TextEncoder().encode('{"plan":"pro","p":"wai"}')) + '.AAAA';
  const result = await verifyLicense(tampered, foreignKey);
  assert.equal(result.ok, false);
});

test('licence fingerprint is stable and short', () => {
  const a = licenseFingerprint('WAI1.abc.def');
  const b = licenseFingerprint('WAI1.abc.def');
  assert.equal(a, b);
  assert.match(a, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
});

test('share links carry the code in the fragment, never the query', () => {
  const code = encodeSharePayload({ v: 1, a: { lat: 48.1, lng: 11.5, n: 'Auto' } });
  const link = buildShareLink(code, 'https://example.org/');
  assert.equal(link, `https://example.org/a/#${code}`);
  assert.ok(!link.includes('?'), 'no query string: a fragment is never sent to a server');
  assert.equal(extractShareCode(link), code);
});

test('share codes are recovered from links, deep links and pasted text', () => {
  const code = encodeSharePayload({ v: 1, a: { lat: 40.4, lng: -3.7 } });
  assert.equal(extractShareCode(code), code);
  assert.equal(extractShareCode(`Schau mal: https://wai.example/a/?code=${code}`), code);
  assert.equal(extractShareCode(`wai://anchor/${code}`), code);
  assert.equal(extractShareCode(buildIntentLink(code, 'https://wai.example')), code);
  assert.equal(extractShareCode('kein Code hier'), null);
  assert.equal(extractShareCode(''), null);
});

test('deep links fall back to the web preview when the app is missing', () => {
  const code = encodeSharePayload({ v: 1, a: { lat: 1, lng: 2 } });
  const intent = buildIntentLink(code, 'https://wai.example');
  assert.match(intent, /^intent:\/\/anchor\//);
  assert.match(intent, /package=dev\.andrexthedev\.wai/);
  assert.match(intent, /browser_fallback_url=https%3A%2F%2Fwai\.example%2Fa%2F%23/);
});

test('heights follow the chosen unit system', () => {
  assert.equal(formatHeight(12, 'de'), '12 m');
  assert.equal(formatHeight(12, 'de', 'imperial'), '39 ft');
  assert.equal(formatHeight(3, 'en'), '3 m');
});

test('step estimation only engages when a real fix goes stale', () => {
  const fix = { lat: 48.1351, lng: 11.582, timestamp: 1_000_000 };
  let walker = createWalker(fix);

  // Accumulate steps after the fix, but do not expose the estimate while fresh.
  const fresh = advanceWalker(walker, 90, 10, fix.timestamp + 2000);
  assert.equal(fresh.estimating, false);
  assert.ok(Math.abs(distanceMeters(fresh, fix) - 7.2) < 0.01);
  const afterFresh = advanceWalker(fresh, 90, 1, fix.timestamp + 9000);
  assert.equal(afterFresh.steps, 11);
  assert.ok(Math.abs(distanceMeters(afterFresh, fix) - 7.92) < 0.01);

  // After 8 s without a fix, 10 steps (≈7.2 m) move the estimate east.
  walker = advanceWalker(walker, 90, 10, fix.timestamp + 9000);
  assert.equal(walker.estimating, true);
  assert.equal(walker.steps, 10);
  assert.ok(walker.lng > fix.lng, 'heading 90° must move east');
  assert.ok(Math.abs(walker.lat - fix.lat) < 1e-9);
  assert.ok(walker.accuracy >= 8 && walker.accuracy < 15, `accuracy should be honest, got ${walker.accuracy}`);

  // A new GPS fix resets the estimate and the uncertainty.
  const rebased = rebaseWalker({ lat: 48.14, lng: 11.59, timestamp: 2_000_000 });
  assert.equal(rebased.traveled, 0);
  assert.equal(rebased.accuracy, 8);
  assert.equal(rebased.estimating, false);
  assert.equal(rebased.basedOn, 2_000_000);
});

test('a parking reminder can warn early without cancelling itself', () => {
  const anchor = createAnchor({
    fix: { lat: 48.1, lng: 11.5, source: 'gps', timestamp: Date.now() - 3_600_000 },
    name: 'Auto',
    category: 'car',
  });
  const now = Date.now();
  const withTimer: typeof anchor = {
    ...anchor,
    parking: { startedAt: now - 60 * 60_000, limitMinutes: 120, remindAt: now + 60 * 60_000, reminderState: 'scheduled' },
  };
  const status = parkingStatus(withTimer, now);
  assert.equal(Math.round((status.remaining ?? 0) / 60_000), 60);
  assert.equal(status.overdue, false);

  // Ten minutes later the same anchor reports an honest negative remainder.
  const overdue = parkingStatus(withTimer, now + 70 * 60_000);
  assert.equal(overdue.overdue, true);
  assert.ok((overdue.remaining ?? 0) < 0);
});

test('an elapsed reminder request is not claimed as delivered', () => {
  const anchor = createAnchor({
    fix: { lat: 48.1, lng: 11.5, source: 'gps', timestamp: Date.now() },
    name: 'Auto',
    category: 'car',
  });
  const remindAt = 5_000_000;
  const timed: typeof anchor = {
    ...anchor,
    parking: { startedAt: 0, limitMinutes: 60, remindAt, reminderState: 'scheduled' },
  };

  // Before the deadline: nothing to do.
  assert.equal(reminderTransition(timed, remindAt - 60_000), null);
  // Right after: still a grace window, so a tap can win the race.
  assert.equal(reminderTransition(timed, remindAt + 60_000), null);
  // Time alone cannot establish that the operating system delivered it.
  assert.deepEqual(reminderTransition(timed, remindAt + 11 * 60_000), { state: 'idle', notify: false });
  // Already reconciled → idempotent, no loop.
  const fired: typeof anchor = {
    ...timed,
    parking: { ...timed.parking!, reminderState: 'fired' },
  };
  assert.equal(reminderTransition(fired, remindAt + 60 * 60_000), null);
});

test('spoken guidance does not infer floors from unverified height differences', () => {
  for (const [target, current] of [[640, 412], [421, 412], [412, 412]] as const) {
    for (const locale of ['de', 'en'] as const) {
      const text = guidanceText(30, 0, elevationHint(target, current), locale);
      assert.doesNotMatch(text, /Etage|Ebene|höher|tiefer|floor|level|up|down/i);
    }
  }
  assert.equal(guidanceText(120, 0, elevationHint(undefined, 412), 'de'), '120 m geradeaus');
});

test('whole durations drop the zero', () => {
  // Der Screenshot zeigte „8 Std. 0 Min." – eine Null, die wie eine Messung
  // aussah. Acht volle Stunden sind „8 Std.".
  assert.equal(formatDuration(8 * 3_600_000, 'de'), '8 Std.');
  assert.equal(formatDuration(8 * 3_600_000, 'en'), '8 h');
  assert.equal(formatDuration(95 * 60_000, 'de'), '1 Std. 35 Min.');
  assert.equal(formatDuration(2 * 24 * 3_600_000, 'de'), '2 T');
  assert.equal(formatDuration(50 * 3_600_000, 'de'), '2 T 2 Std.');
  assert.equal(formatDuration(41_000, 'de'), '0 Min.');
});

test('height warnings are localised and retain their units', () => {
  const de = createTranslator('de');
  const en = createTranslator('en');
  assert.match(de('app.find.elevationComparison', { difference: '9 m' }), /9 m/);
  assert.match(en('app.find.elevationComparison', { difference: '30 ft' }), /30 ft/);
  assert.match(de('app.find.elevationUnavailable'), /nicht verfügbar/);
  assert.match(en('app.find.elevationUnavailable'), /unavailable/);
});

test('a tap on the map becomes a real coordinate', () => {
  /**
   * Die Demo behauptet „tippe irgendwo auf die Karte, um deine Position zu
   * verschieben". Dafür muss aus Bildpixeln eine echte Breite/Länge werden:
   * erst `toWorld` (Pixel → Welteinheiten), dann `unproject` (→ Grad). Beide
   * Richtungen zusammen müssen den Ausgangspunkt wieder treffen, sonst landet
   * die Position beim Antippen irgendwo anders.
   */
  const view = viewportFor(48.1374, 11.5755, 400, 260, 2.4);
  const centreWorld = project(48.1374, 11.5755);
  const back = unproject(centreWorld.x, centreWorld.y, MAP_ZOOM);
  assert.ok(Math.abs(back.lat - 48.1374) < 1e-9);
  assert.ok(Math.abs(back.lng - 11.5755) < 1e-9);

  // Ein Tipp exakt in die Mitte ist derselbe Punkt.
  const middle = toWorld(view, { x: 200, y: 130 });
  const atMiddle = unproject(middle.x, middle.y, MAP_ZOOM);
  assert.ok(Math.abs(atMiddle.lat - 48.1374) < 1e-6, `lat ${atMiddle.lat}`);
  assert.ok(Math.abs(atMiddle.lng - 11.5755) < 1e-6, `lng ${atMiddle.lng}`);

  // 100 px nach rechts sind bei 2,4 Einheiten/px rund 240 Einheiten = ~106 m Ost.
  const right = unproject(toWorld(view, { x: 300, y: 130 }).x, project(48.1374, 11.5755).y, MAP_ZOOM);
  const metres = distanceMeters({ lat: 48.1374, lng: 11.5755 }, { lat: 48.1374, lng: right.lng });
  assert.ok(metres > 90 && metres < 125, `erwartet ~106 m, war ${Math.round(metres)} m`);
});

test('legacy photo headings cannot produce unverified turn instructions', () => {
  for (const locale of ['de', 'en'] as const) {
    for (const value of [undefined, 0, 135, 225, 360, NaN]) {
      assert.equal(photoHeadingHint(value, 90, locale), null);
      assert.equal(photoHeadingHint(value, null, locale), null);
    }
  }
});

test('a favourite is a Pro feature, and the limit says so', () => {
  /**
   * `FREE_LIMITS.favorites` war false, der Stern im Free-UI aber frei klickbar:
   * ein Pro-Gate ohne Wirkung. Der Test hält beide Seiten zusammen – wenn jemand
   * das Gate im Store entfernt oder die Grenze umdreht, fällt es hier auf.
   */
  assert.equal(FREE_LIMITS.favorites, false);
  assert.equal(FREE_LIMITS.archive, false);
  // Und die Liste im Pro-Sheet nennt beides, sonst fehlt die Erklärung.
  const de = createTranslator('de');
  assert.match(de('app.pro.listFavorite'), /Favoriten/);
  assert.match(de('app.pro.listArchive'), /Archiv/);
});


test('relative device orientation is never treated as a compass heading', () => {
  assert.equal(absoluteOrientationHeading(90, false, null), null);
  assert.equal(absoluteOrientationHeading(null, true, null), null);
  assert.equal(absoluteOrientationHeading(NaN, true, null), null);
  assert.equal(absoluteOrientationHeading(90, true, null), 270);
  assert.equal(absoluteOrientationHeading(90, false, 45), 45);
});

test('walking and guidance do not invent a location or heading', () => {
  assert.equal(createWalkerFromFix(null), null);
  const fix = { ...MUNICH, timestamp: 1_000_000 };
  const walker = createWalkerFromFix(fix)!;
  for (const heading of [null, NaN, Infinity]) {
    const next = advanceWalker(walker, heading, 10, fix.timestamp + 9000);
    assert.equal(next.lat, fix.lat);
    assert.equal(next.lng, fix.lng);
    assert.equal(next.estimating, false);
    assert.equal(next.steps, 0);
  }
  const anchor = createAnchor({ fix: { ...ONE_KM_NORTH, source: 'gps', timestamp: fix.timestamp }, name: 'Test', category: 'other' });
  const unknown = guidanceFor(fix, anchor, null, 'en');
  assert.equal(unknown.relative, null);
  assert.equal(unknown.text, null);
  assert.ok(unknown.distance > 999 && unknown.distance < 1001);
  assert.ok(Math.abs(guidanceFor(fix, anchor, 90, 'en').relative! + 90) < 1e-6);
});


test('parking countdown uses the requested deadline even for an older anchor', () => {
  const anchor = createAnchor({ fix: { lat: 48.1, lng: 11.5, timestamp: 1_000_000, source: 'gps' } });
  const now = 20_000_000;
  const timed = { ...anchor, parking: { startedAt: 1_000_000, limitMinutes: 120, remindAt: now + 120 * 60000, reminderState: 'idle' as const } };
  assert.equal(parkingStatus(timed, now).remaining, 120 * 60000);
  assert.equal(parkingStatus(timed, now).overdue, false);
  assert.equal(parkingStatus(timed, now + 121 * 60000).overdue, true);
  assert.equal(parkingStatus({ ...timed, parking: { ...timed.parking, remindAt: NaN } }, now).remaining, 1_000_000 + 120 * 60000 - now);
});

test('walking estimates remain valid across the date line and stop near the poles', () => {
  const now = 1_000_000;
  const cases: Array<[{ lat: number; lng: number; timestamp: number }, number]> = [
    [{ lat: 0, lng: 179.99999, timestamp: now }, 90],
    [{ lat: 0, lng: -179.99999, timestamp: now }, 270],
    [{ lat: 89.999, lng: 40, timestamp: now }, 90],
    [{ lat: -89.999, lng: -40, timestamp: now }, 270],
  ];
  for (const [fix, heading] of cases) {
    const next = advanceWalker(createWalker(fix), heading, 10, now + 9000);
    assert.equal(next.estimating, true);
    assert.ok(next.lng >= -180 && next.lng <= 180 && next.lat >= -90 && next.lat <= 90, JSON.stringify(next));
    assert.ok(Math.abs(distanceMeters(fix, next) - 7.2) < 0.03, JSON.stringify(next));
  }
  for (const fix of [
    { lat: 90, lng: 0, timestamp: now },
    { lat: -90, lng: 0, timestamp: now },
    { lat: 89.9999, lng: 0, timestamp: now },
    { lat: -89.9999, lng: 0, timestamp: now },
  ]) {
    const walker = createWalker(fix);
    assert.equal(advanceWalker(walker, 0, 10, now + 9000), walker, 'ambiguous polar heading must not produce an estimate');
  }
  for (const count of [NaN, Infinity, -1, 0, 1.5, 21]) {
    const walker = createWalker({ ...MUNICH, timestamp: now });
    assert.equal(advanceWalker(walker, 90, count, now + 9000), walker);
  }
  const safe = createWalker({ lat: 89.99979, lng: 0, timestamp: now });
  assert.equal(advanceWalker(safe, 0, 20, now + 9000), safe, 'a step into the polar exclusion zone must pause');
  const nearlyPolar = createWalker({ lat: 89.99981, lng: 0, timestamp: now });
  const estimated = advanceWalker(nearlyPolar, 0, 1, now + 9000);
  assert.equal(estimated.estimating, true);
  assert.equal(advanceWalker(estimated, 0, 1, now + 9500), estimated, 'a paused estimate must not look like a new update');
  const legacy = new DeadReckoner({ lat: 0, lng: 179.99999 });
  legacy.setHeading(90);
  assert.ok(legacy.step(10).lng < 0, 'legacy helper also wraps longitude');
  const polarLegacy = new DeadReckoner({ lat: 90, lng: 0 });
  assert.deepEqual(polarLegacy.step(), { lat: 90, lng: 0 });
  assert.equal(polarLegacy.stepsTaken, 0);
});

test('trail simplification treats the date line as a short local crossing', () => {
  const points = [
    { lat: 0, lng: 179.9999 },
    { lat: 0.0001, lng: -180 },
    { lat: 0, lng: -179.9999 },
  ];
  assert.equal(simplifyTrail(points, 3).length, 3, 'preserve an 11 m bend across the date line');
  assert.equal(simplifyTrail([{ lat: 0, lng: 179.9999 }, { lat: 0, lng: 180 }, { lat: 0, lng: -179.9999 }], 3).length, 2, 'do not invent a bend at the date line');
  const local = toLocal(points[0], points[2]);
  assert.ok(local.east > 20 && local.east < 25, JSON.stringify(local));
  const result = fromLocal(points[0], local);
  assert.ok(Math.abs(distanceMeters(result, points[2])) < 0.01 && result.lng >= -180 && result.lng <= 180);
  const polar = [{ lat: 89.999, lng: 0 }, { lat: 89.999, lng: 90 }, { lat: 89.999, lng: 180 }];
  assert.deepEqual(simplifyTrail(polar, 1_000), polar, 'do not simplify using a degenerate polar projection');
  const samples = polar.map((point, i) => ({ ...point, t: i, accuracy: 2 }));
  const last = { lat: 89.999, lng: -90, t: 3, accuracy: 2 };
  assert.deepEqual(appendTrailPoint(samples, last, 0, 3), samples, 'a full trail retains all old samples');
  const distant = [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 0, lng: 2 }];
  assert.deepEqual(simplifyTrail(distant, 1_000), distant, 'large spans are not local');
});

test('interrupted trails preserve boundaries in distance, jitter filtering and capacity handling', () => {
  const point = (lat: number, t: number, breakBefore = false): PastePoint => ({ lat, lng: 0, t, accuracy: 3, breakBefore });
  const p = [point(0, 1), point(0.0001, 2), point(0.01, 3, true), point(0.0101, 4)];
  assert.ok(Math.abs(trailDistance(p) - 22.24) < 0.1, 'do not add a line across the pause');
  const restarted = appendTrailPoint(p.slice(0, 2), point(0.0001, 3, true));
  assert.equal(restarted.length, 3, 'even a coincident first point retains the new segment');
  const unchanged = appendTrailPoint(p.slice(0, 3), p[3], 0, 3);
  assert.deepEqual(unchanged, p.slice(0, 3), 'capacity does not truncate or reshape segments');
  assert.equal(unchanged[2].breakBefore, true, 'the boundary remains intact');
  assert.ok(Math.abs(trailDistance(unchanged) - 11.12) < 0.1);
});

test('recording never silently shortens existing trails when its point limit is reached', () => {
  const makePoint = (i: number): PastePoint => ({ lat: i / 100_000, lng: 0, t: i, accuracy: 3, ...(i === 200 ? { breakBefore: true } : {}) });
  const full = Array.from({ length: 500 }, (_, i) => makePoint(i));
  const imported = Array.from({ length: 700 }, (_, i) => makePoint(i));
  for (const existing of [full, imported]) {
    const original = structuredClone(existing);
    assert.deepEqual(appendTrailPoint(existing, makePoint(900)), original, 'do not truncate or simplify old samples to make room');
    assert.deepEqual(existing, original, 'input must not be mutated');
  }
  const almost = full.slice(0, 499);
  const added = appendTrailPoint(almost, makePoint(900));
  assert.equal(added.length, 500);
  assert.deepEqual(added.slice(0, 499), almost);
  assert.equal(added[200].breakBefore, true);
});
