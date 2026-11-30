import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { accuracyRadiusPixels, isMapPackIndex, isMapPackRegistry, isMapTile } from '../mapValidation.ts';

const pack = { slug: 'test', name: 'Test', bounds: { south: 48, north: 49, west: 11, east: 12 }, buildings: 1 };
const index = { ...pack, version: 1, zoom: 18, tiles: [{ x: 2, y: 3 }], source: 'Test', generatedAt: '' };
const tile = { z: 18, x: 2, y: 3, roads: [], buildings: [], areas: [], labels: [], pois: [] };

test('map metadata rejects failures, unsupported versions, invalid bounds and unsafe slugs', () => {
  assert.equal(isMapPackRegistry({ version: 1, packs: [pack] }), true);
  assert.equal(isMapPackRegistry({ version: 1, packs: [] }), true);
  for (const value of [null, {}, { version: 2, packs: [pack] }, { version: 1, packs: [{ ...pack, slug: '../secret' }] },
    { version: 1, packs: [pack, pack] }, { version: 1, packs: [{ ...pack, bounds: { ...pack.bounds, south: 50 } }] }]) {
    assert.equal(isMapPackRegistry(value), false);
  }
  assert.equal(isMapPackIndex(index, 'test'), true);
  assert.equal(isMapPackIndex({ ...index, slug: undefined }, 'test'), true);
  for (const value of [{ ...index, version: 2 }, { ...index, zoom: 17 }, { ...index, slug: 'wrong' },
    { ...index, tiles: [] }, { ...index, tiles: [{ x: -1, y: 3 }] }, { ...index, tiles: {} }]) {
    assert.equal(isMapPackIndex(value, 'test'), false);
  }
});

test('map tile validation catches missing, malformed or mismatched geometry', () => {
  const expected = { z: 18, x: 2, y: 3 };
  assert.equal(isMapTile(tile, expected), true);
  for (const bad of [null, { ...tile, x: 4 }, { ...tile, roads: null }, { ...tile, labels: [{}] },
    { ...tile, areas: [{ points: [[0, 'bad']] }] }, { ...tile, buildings: [{ points: [[NaN, 1]] }] }]) {
    assert.equal(isMapTile(bad, expected), false);
  }
});

test('accuracy circle is the reported radius, never half or a visually clamped value', () => {
  assert.equal(accuracyRadiusPixels(20, 2), 10);
  assert.equal(accuracyRadiusPixels(1000, 1), 1000);
  assert.equal(accuracyRadiusPixels(1, 10), 0.1);
  for (const value of [undefined, null, NaN, Infinity, 0, -1]) assert.equal(accuracyRadiusPixels(value, 1), null);
  assert.equal(accuracyRadiusPixels(10, 0), null);
});

test('all shipped Munich map assets pass the same runtime structural checks', () => {
  const base = fileURLToPath(new URL('../../../app/public/map/', import.meta.url));
  const registry: unknown = JSON.parse(readFileSync(`${base}packs.json`, 'utf8'));
  assert.equal(isMapPackRegistry(registry), true);
  const mapIndex: unknown = JSON.parse(readFileSync(`${base}muenchen-mitte/index.json`, 'utf8'));
  assert.ok(isMapPackIndex(mapIndex, 'muenchen-mitte'));
  let count = 0;
  for (const dir of readdirSync(`${base}muenchen-mitte/18`)) {
    for (const file of readdirSync(`${base}muenchen-mitte/18/${dir}`)) {
      if (!file.endsWith('.json')) continue;
      const x = Number(dir), y = Number(file.slice(0, -5));
      const contents: unknown = JSON.parse(readFileSync(`${base}muenchen-mitte/18/${dir}/${file}`, 'utf8'));
      assert.equal(isMapTile(contents, { z: 18, x, y }), true, `tile ${x}/${y}`);
      count++;
    }
  }
  assert.ok(count > 0);
  assert.equal(count, mapIndex.tiles.length);
});
