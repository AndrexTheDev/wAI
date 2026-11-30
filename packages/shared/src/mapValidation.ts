import { MAP_PACK_VERSION, MAP_ZOOM, type MapPackIndex, type MapPackRegistry, type MapTile, type MapTileRef } from './map';

type Obj = Record<string, unknown>;
const record = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const slug = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 80;
function bounds(v: unknown): boolean {
  return record(v) && finite(v.south) && finite(v.north) && finite(v.west) && finite(v.east) &&
    v.south >= -90 && v.north <= 90 && v.west >= -180 && v.east <= 180 &&
    v.south <= v.north && v.west <= v.east;
}

/** Reject unreadable and unsupported bundled metadata rather than rendering a blank map. */
export function isMapPackRegistry(value: unknown): value is MapPackRegistry {
  if (!record(value) || value.version !== MAP_PACK_VERSION || !Array.isArray(value.packs) || value.packs.length > 1000) return false;
  const seen = new Set<string>();
  return value.packs.every((p: unknown) => {
    if (!record(p) || !slug(p.slug) || seen.has(p.slug) || typeof p.name !== 'string' || !p.name || p.name.length > 200 || !bounds(p.bounds)) return false;
    seen.add(p.slug);
    return true;
  });
}

export function isMapPackIndex(value: unknown, expectedSlug: string): value is MapPackIndex {
  if (!record(value) || value.version !== MAP_PACK_VERSION || value.zoom !== MAP_ZOOM ||
      (value.slug !== undefined && value.slug !== expectedSlug) || !slug(expectedSlug) ||
      typeof value.name !== 'string' || !value.name || value.name.length > 200 || !bounds(value.bounds) ||
      !Array.isArray(value.tiles) || value.tiles.length === 0 || value.tiles.length > 100000) return false;
  return value.tiles.every((tile: unknown) => record(tile) && Number.isSafeInteger(tile.x) && Number.isSafeInteger(tile.y) &&
    (tile.x as number) >= 0 && (tile.y as number) >= 0 && (tile.x as number) < 2 ** MAP_ZOOM && (tile.y as number) < 2 ** MAP_ZOOM) &&
    (value.source === undefined || typeof value.source === 'string') &&
    (value.attribution == null || typeof value.attribution === 'string') &&
    (value.synthetic === undefined || typeof value.synthetic === 'boolean');
}

function points(value: unknown): boolean {
  return Array.isArray(value) && value.every((p: unknown) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]));
}
function features(value: unknown): boolean {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && points(item.points));
}
function markers(value: unknown, labels: boolean): boolean {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && finite(item.x) && finite(item.y) &&
    typeof item.kind === 'string' && (!labels || typeof item.text === 'string'));
}
export function isMapTile(value: unknown, expected: MapTileRef): value is MapTile {
  return record(value) && value.z === expected.z && value.x === expected.x && value.y === expected.y &&
    features(value.roads) && features(value.buildings) && features(value.areas) &&
    markers(value.labels, true) && (value.pois === undefined || markers(value.pois, false));
}

/** Accuracy is a radius, not a diameter or guaranteed boundary. */
export function accuracyRadiusPixels(accuracy: number | null | undefined, metresPerPixel: number): number | null {
  if (!finite(accuracy) || accuracy <= 0 || !finite(metresPerPixel) || metresPerPixel <= 0) return null;
  const radius = accuracy / metresPerPixel;
  return Number.isFinite(radius) ? radius : null;
}
