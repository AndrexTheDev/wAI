import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MAP_ZOOM,
  accuracyRadiusPixels,
  isMapPackRegistry,
  isMapPackIndex,
  isMapTile,
  describePacks,
  fitToInclude,
  metresPerUnit,
  packContains,
  pickPack,
  placeLabels,
  project,
  splitTrail,
  toScreen,
  toWorld,
  unproject,
  viewportFor,
  visibleTiles,
  type MapPackIndex,
  type MapPackRegistry,
  type MapTile,
} from '@wai/shared';
import { useT } from '../i18n/useT';
import { TRAIL_DISPLAY_LIMIT } from './trailLimits';

/**
 * Offline map.
 *
 * Loads one of the city packs that ship with the app (`/map/<slug>/index.json` plus
 * one JSON file per tile, listed in `/map/packs.json`) and draws it as SVG: buildings, roads, water, green, labels, then the
 * user, the anchor and the trail on top. No tile server, no network, no API key –
 * which is the only way this app can keep its "works offline" promise.
 *
 * The drawing is deliberately plain: a handful of `<path>` elements per visible
 * tile, culled to the viewport, redrawn only when the viewport changes. On a phone
 * that is 60 fps while walking; a canvas would be faster but would lose the crisp
 * text and the free accessibility.
 */

export interface MapAnchor {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
}

interface Props {
  /** Where the user stands, from GPS or dead reckoning. */
  position: { lat: number; lng: number; accuracy?: number | null } | null;
  /** Where the user is heading. */
  target: MapAnchor | null;
  /** Everything else worth showing. */
  anchors?: MapAnchor[];
  /** Breadcrumb points already recorded. */
  trail?: Array<{ lat: number; lng: number; breakBefore?: boolean }>;
  height?: number;
  onSelectAnchor?: (id: string) => void;
  /**
   * Nur in der Demo: ein Tipp auf die Karte setzt die simulierte Position dorthin.
   * Im Browser gibt es kein GPS, und der Hinweis „tippe irgendwo auf die Karte, um
   * deine Position zu verschieben" stand dort ohne Funktion – ein Versprechen ohne
   * Deckung, direkt auf dem ersten Bildschirm.
   */
  onPickPosition?: (point: { lat: number; lng: number }) => void;
}

const TILE_CACHE_LIMIT = 120;

export function MapView({
  position,
  target,
  anchors = [],
  trail = [],
  height = 320,
  onSelectAnchor,
  onPickPosition,
}: Props) {
  const { t, locale } = useT();
  const [loaded, setLoaded] = useState<{ slug: string; index: MapPackIndex } | null>(null);
  const [registryState, setRegistryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [failedTiles, setFailedTiles] = useState<Set<string>>(new Set());
  const [packs, setPacks] = useState<MapPackRegistry['packs']>([]);
  const [packError, setPackError] = useState<string | null>(null);
  const [tiles, setTiles] = useState<Map<string, MapTile>>(new Map());
  const [size, setSize] = useState({ width: 340, height });
  const [zoom, setZoom] = useState(2.4);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const cache = useRef(new Map<string, MapTile>());
  const failed = useRef(new Set<string>());
  const generation = useRef(0);

  /* ---------------- pack index ---------------- */

  // Registry and index are bundled files. A failed, empty or unsupported file
  // is not evidence of an empty map and must not fail silently.
  useEffect(() => {
    let cancelled = false;
    setRegistryState('loading');
    fetch('./map/packs.json')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('registry unavailable')))
      .then((json: unknown) => {
        if (!isMapPackRegistry(json)) throw new Error('invalid registry');
        if (!cancelled) { setPacks(json.packs); setRegistryState('ready'); }
      })
      .catch(() => { if (!cancelled) { setPacks([]); setRegistryState('error'); } });
    return () => { cancelled = true; };
  }, [attempt]);

  // If location is unavailable, select by the target instead of inventing one.
  const reference = position ?? target;
  const chosenPack = useMemo(() => reference ? pickPack(packs, reference) : (packs[0] ?? null),
    [packs, reference?.lat, reference?.lng]);
  const insideAnyPack = useMemo(() => reference !== null && packs.some((pack) => packContains(pack, reference)),
    [packs, reference?.lat, reference?.lng]);
  const index = loaded && loaded.slug === chosenPack?.slug && registryState === 'ready' ? loaded.index : null;

  useEffect(() => {
    const epoch = ++generation.current;
    setLoaded(null);
    setPackError(null);
    cache.current.clear();
    failed.current.clear();
    setTiles(new Map());
    setFailedTiles(new Set());
    if (!chosenPack || registryState !== 'ready') return () => { generation.current++; };
    const selected = chosenPack.slug;
    fetch(`./map/${selected}/index.json`)
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('index unavailable')))
      .then((json: unknown) => {
        if (!isMapPackIndex(json, selected)) throw new Error('invalid map index');
        if (generation.current === epoch) setLoaded({ slug: selected, index: json });
      })
      .catch(() => { if (generation.current === epoch) setPackError('missing'); });
    return () => { generation.current++; };
  }, [chosenPack?.slug, registryState, attempt]);

  /* ---------------- element size ---------------- */

  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0) setSize({ width: Math.round(rect.width), height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [height]);

  /* ---------------- viewport ---------------- */

  // A fallback centre is only a camera location, never a user marker.
  const here = reference ?? (chosenPack
    ? { lat: (chosenPack.bounds.south + chosenPack.bounds.north) / 2, lng: (chosenPack.bounds.west + chosenPack.bounds.east) / 2 }
    : { lat: 0, lng: 0 });
  /**
   * Die Kamera liegt zwischen dir und dem Ziel, nicht auf dir.
   *
   * Erste Fassung zentrierte auf die eigene Position und ließ `fitToInclude` nur
   * herauszoomen – bei einem Anker 1 400 km entfernt (Demo-Daten) landete die
   * Karte damit auf Zoomstufe „ganz Europa" und zeigte nichts.
   */
  const camera = useMemo(() => {
    if (!target) return here;
    return { lat: (here.lat + target.lat) / 2, lng: (here.lng + target.lng) / 2 };
  }, [here.lat, here.lng, target?.lat, target?.lng]);

  const viewport = useMemo(() => {
    const base = viewportFor(camera.lat, camera.lng, size.width, size.height, zoom);
    if (!target) return base;
    // Beide Punkte müssen sichtbar sein; bei extremer Entfernung begrenzt
    // `fitToInclude` selbst (MAX_UNITS_PER_PIXEL), die Karte bleibt also lesbar.
    return fitToInclude(fitToInclude(base, project(target.lat, target.lng)), project(here.lat, here.lng));
  }, [camera.lat, camera.lng, size.width, size.height, zoom, target, here.lat, here.lng]);

  /** Liegt überhaupt Pack-Gelände im Bild? Sonst ist die Karte leer und sagt das. */
  const coversArea = useMemo(() => {
    // Maßgeblich ist das geladene Paket, nicht die Registry: eine Kachel, die es
    // nicht gibt, ist auch dann nicht da, wenn das Gebiet in der Liste steht.
    if (!index) return false;
    return packContains(index, here);
  }, [index, here.lat, here.lng]);

  /* ---------------- tile loading ---------------- */

  /** Kacheln, deren Anfrage läuft – sonst feuert jeder Render dieselbe Anfrage. */
  const inFlight = useRef(new Set<string>());
  const available = useMemo(() => index?.tiles ?? [], [index]);
  const visible = useMemo(() => visibleTiles(viewport), [viewport]);

  // Requests are isolated by generation: a late result from an old pack must
  // never be inserted into the new pack's cache. Failures are retried only by
  // an explicit user action, not on every sensor-driven render.
  useEffect(() => {
    if (!index) return;
    const epoch = generation.current;
    for (const { tile } of visible) {
      const known = available.some((entry) => entry.x === tile.x && entry.y === tile.y);
      const key = `${tile.x}/${tile.y}`;
      const flightKey = `${epoch}:${key}`;
      if (!known || cache.current.has(key) || failed.current.has(key) || inFlight.current.has(flightKey)) continue;
      inFlight.current.add(flightKey);
      fetch(`./map/${chosenPack!.slug}/${MAP_ZOOM}/${key}.json`)
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('tile unavailable')))
        .then((json: unknown) => {
          if (!isMapTile(json, tile)) throw new Error('invalid tile');
          if (generation.current !== epoch) return;
          cache.current.set(key, json);
          if (cache.current.size > TILE_CACHE_LIMIT) {
            const oldest = cache.current.keys().next().value;
            if (oldest) cache.current.delete(oldest);
          }
          setTiles(new Map(cache.current));
        })
        .catch(() => {
          if (generation.current !== epoch) return;
          failed.current.add(key);
          setFailedTiles(new Set(failed.current));
        })
        .finally(() => { inFlight.current.delete(flightKey); });
    }
  }, [index, chosenPack?.slug, available, visible]);

  const visibleFailure = visible.some(({ tile }) => failedTiles.has(`${tile.x}/${tile.y}`));
  const visibleKnown = visible.some(({ tile }) => available.some((entry) => entry.x === tile.x && entry.y === tile.y));
  const visibleLoading = visible.some(({ tile }) => available.some((entry) => entry.x === tile.x && entry.y === tile.y) &&
    !tiles.has(`${tile.x}/${tile.y}`) && !failedTiles.has(`${tile.x}/${tile.y}`));
  const retry = () => setAttempt((n) => n + 1);

  /* ---------------- geometry ---------------- */

  const drawn = useMemo(() => {
    const paths: Array<{ d: string; className: string; layer: number }> = [];
    const labels: Array<{ text: string; x: number; y: number; priority: number }> = [];
    const pois: Array<{ x: number; y: number; kind: string }> = [];

    if (!coversArea) return { paths, labels, pois };
    /**
     * `dx`/`dy` kommen in Welteinheiten. Der Ursprung der Kachel auf dem Schirm ist
     * die Bildmitte plus dieser Versatz – erst dividiert, dann addiert, sonst
     * verschiebt sich jede Kachel um den Zoomfaktor.
     */
    const halfWidth = viewport.width / 2;
    const halfHeight = viewport.height / 2;
    for (const { tile, dx, dy } of visible) {
      const data = tiles.get(`${tile.x}/${tile.y}`);
      if (!data) continue;
      /**
       * Reihenfolge ist Kartografie, nicht Geschmack: ein Gebäude ist ein massiver
       * Block, eine Straße führt daran vorbei. Wird das Haus zuletzt gemalt, liegen
       * seine Flächen über dem Straßenzug und die Karte wirkt wie ein Knäuel aus
       * Linien, die einander durchkreuzen. Die erste echte Karte hatte genau das.
       */
      for (const road of data.roads) {
        // Fußwege sind bei ~1 m/px ein Fadengewirr ohne Orientierungswert; sie
        // erscheinen erst, wenn man wirklich hineinzoomt.
        if (road.class === 'footway' && viewport.unitsPerPixel > 1.6) continue;
        paths.push({
          d: polygonPath(road.points, dx, dy, viewport.unitsPerPixel, halfWidth, halfHeight, false),
          layer: ROAD_LAYER[road.class] ?? 3,
          className: `map__road map__road--${road.class}`,
        });
      }
      for (const area of data.areas) {
        paths.push({
          d: polygonPath(area.points, dx, dy, viewport.unitsPerPixel, halfWidth, halfHeight, true),
          layer: 1,
          className: `map__area map__area--${area.kind}`,
        });
      }
      for (const building of data.buildings) {
        paths.push({
          d: polygonPath(building.points, dx, dy, viewport.unitsPerPixel, halfWidth, halfHeight, true),
          layer: 2,
          className: `map__building ${building.kind === 'parking' ? 'is-parking' : ''}`,
        });
      }
      for (const poi of data.pois ?? []) {
        // poi.x/y sind schon kachel-lokal, dx/dy der Kachelversatz in Welteinheiten.
        const point = toScreen(viewport, { x: poi.x + tile.x * 256, y: poi.y + tile.y * 256 });
        if (poi.kind === 'parking' || poi.kind === 'shop') {
          pois.push({ x: point.x, y: point.y, kind: poi.kind });
        }
      }
      for (const label of data.labels) {
        // Straßennamen sind die Orientierung; Ortsnamen (Läden, Häuser) nur, wenn
        // Platz bleibt. Ohne diese Unterscheidung standen 15 Ladennamen über einem
        // Fleck und verdeckten genau die Straßen, die man braucht.
        labels.push({
          text: label.text,
          x: (label.x + dx) / viewport.unitsPerPixel + halfWidth,
          y: (label.y + dy) / viewport.unitsPerPixel + halfHeight,
          priority: label.kind === 'street' ? 0 : 1,
        });
      }
    }

    // Straßen zuerst platzieren: sie tragen die Orientierung.
    labels.sort((a, b) => a.priority - b.priority);
    // Maßstab und Wiederholdistanz in Bildschirmpixeln: 5,2 px je Zeichen ist die
    // Breite der 9-px-Schrift, 90 px Abstand sorgen dafür, dass ein Name nur dort
    // wiederholt wird, wo er wirklich weiterhilft.
    const placed = placeLabels(
      labels,
      (text) => ({ width: text.length * 5.2, height: 10 }),
      { repeatDistance: 90 / viewport.unitsPerPixel, bounds: { width: size.width, height: size.height } },
    );
    return { paths, labels: placed, pois };
  }, [tiles, visible, viewport.unitsPerPixel, coversArea]);

  const metersPerPixel = metresPerUnit(here.lat) * viewport.unitsPerPixel;
  const scaleBar = scaleFor(metersPerPixel, locale);
  const accuracyRadius = accuracyRadiusPixels(position?.accuracy, metersPerPixel);
  const userPoint = position ? toScreen(viewport, project(position.lat, position.lng)) : null;
  /**
   * Bildpixel → Weltkoordinate → Grad. `toWorld` rechnet in metrische Welteinheiten
   * (0,4 m bei Zoom 18), `unproject` macht daraus wieder Breite/Länge. Ohne die
   * Rückrechnung hätte ein Tipp eine Meterzahl gesetzt, die wie ein Koordinatenpaar
   * aussieht – und die Demo-Position wäre um Faktoren daneben gelandet.
   */
  const pickAt = (event: React.MouseEvent<SVGRectElement>) => {
    if (!onPickPosition) return;
    const box = event.currentTarget.getBoundingClientRect();
    const world = toWorld(viewport, { x: event.clientX - box.left, y: event.clientY - box.top });
    onPickPosition(unproject(world.x, world.y, MAP_ZOOM));
  };

  const targetPoint = target ? toScreen(viewport, project(target.lat, target.lng)) : null;
  const trailTooLarge = trail.length > TRAIL_DISPLAY_LIMIT;
  const trailSegments = trailTooLarge ? [] : splitTrail(trail).map((segment) => segment.map((point) => toScreen(viewport, project(point.lat, point.lng))));

  /* ---------------- render ---------------- */

  return (
    <>
    {trailTooLarge && <p className="muted" role="status">{t('app.find.trailTooLarge')}</p>}
    <div className="map" ref={boxRef} style={{ height }}>
      {(registryState === 'error' || (registryState === 'ready' && (packs.length === 0 || packError))) && (
        <div className="map__message" role="status">
          <strong>{t('app.map.loadError')}</strong>
          <span>{t('app.map.loadErrorBody')}</span>
          <button type="button" className="btn btn--xs" onClick={retry}>{t('app.map.retry')}</button>
        </div>
      )}
      {registryState === 'ready' && index && !coversArea && (
        <div className="map__message" role="status">
          <strong>{!insideAnyPack ? t('app.map.outsideAll') : t('app.map.outsidePack', { name: index.name })}</strong>
          <span>{t('app.map.outsideAllBody', { names: describePacks(packs) })}</span>
        </div>
      )}
      {registryState === 'ready' && index && coversArea && visibleFailure && (
        <div className="map__message" role="status">
          <strong>{t('app.map.tilesError')}</strong>
          <span>{t('app.map.tilesErrorBody')}</span>
          <button type="button" className="btn btn--xs" onClick={retry}>{t('app.map.retry')}</button>
        </div>
      )}
      {registryState === 'ready' && index && coversArea && !visibleKnown && (
        <div className="map__message" role="status">{t('app.map.noTiles')}</div>
      )}
      {registryState === 'ready' && index && coversArea && visibleLoading && !visibleFailure && (
        <div className="map__message map__message--loading" role="status">{t('app.map.loading')}</div>
      )}
      {registryState === 'ready' && index && coversArea && visibleKnown && !visibleLoading && !visibleFailure && !position && (
        <div className="map__message" role="status">{t('app.map.noPosition')}</div>
      )}
      {(registryState === 'loading' || (registryState === 'ready' && chosenPack && !index && !packError)) && (
        <div className="map__message map__message--loading" role="status">{t('app.map.loading')}</div>
      )}

      <svg
        className="map__svg"
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="img"
        aria-label={t('app.map.title')}
      >
        <rect
          className={`map__ground ${onPickPosition ? 'is-pickable' : ''}`}
          x={0}
          y={0}
          width={size.width}
          height={size.height}
          onClick={pickAt}
          role={onPickPosition ? 'button' : undefined}
          aria-label={onPickPosition ? t('app.demo.hint') : undefined}
        />

        {[...drawn.paths]
          .sort((a, b) => a.layer - b.layer)
          .map((path, i) => (path.d ? <path key={i} d={path.d} className={path.className} /> : null))}

        {trailSegments.map((segment, i) => segment.length > 1 ? (
          <polyline key={i} className="map__trail" points={segment.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" />
        ) : (
          <circle key={i} className="map__trail-point" cx={segment[0].x} cy={segment[0].y} r="2.5" fill="var(--violet)" />
        ))}

        {anchors
          .filter((anchor) => anchor.id !== target?.id)
          .map((anchor) => {
            const point = toScreen(viewport, project(anchor.lat, anchor.lng));
            if (point.x < -20 || point.y < -20 || point.x > size.width + 20 || point.y > size.height + 20) return null;
            return (
              <circle
                key={anchor.id}
                className="map__other"
                cx={point.x}
                cy={point.y}
                r={4}
                onClick={() => onSelectAnchor?.(anchor.id)}
              />
            );
          })}

        {targetPoint && (
          /**
           * Das Ziel ist ein **Pin**, kein Punkt: der Pin markiert genau die Stelle,
           * seine Spitze sitzt auf der Koordinate. Ein Kreis sagt „irgendwo hier",
           * ein Pin sagt „genau hier" – und genau das ist die Frage der App.
           */
          <g className="map__target" transform={`translate(${targetPoint.x} ${targetPoint.y})`}>
            <circle cx={0} cy={0} r={13} className="map__target-halo" />
            <path
              className="map__target-pin"
              d="M0 9C0 9 -8.5 1.1 -8.5 -4.6a8.5 8.5 0 1 1 17 0C8.5 1.1 0 9 0 9Z"
            />
            <circle cx={0} cy={-4.6} r={2.8} className="map__target-hole" />
          </g>
        )}

        {userPoint && (
          <g className="map__user">
            {accuracyRadius !== null && (
              <circle
                cx={userPoint.x}
                cy={userPoint.y}
                r={accuracyRadius}
                className="map__accuracy"
              />
            )}
            <circle cx={userPoint.x} cy={userPoint.y} r={6} className="map__user-dot" />
            <circle cx={userPoint.x} cy={userPoint.y} r={11} className="map__user-ring" />
          </g>
        )}

        {drawn.pois.map((poi, i) => (
          <circle
            key={`poi${i}`}
            className={`map__poi map__poi--${poi.kind}`}
            cx={poi.x}
            cy={poi.y}
            r={poi.kind === 'parking' ? 3 : 1.6}
          />
        ))}

        {drawn.labels.map((label) => (
          <text key={`${label.text}${label.x}`} className="map__label" x={label.x} y={label.y}>
            {label.text}
          </text>
        ))}
      </svg>

      {/* Zoom: two buttons, because pinching in a WebView competes with page zoom. */}
      <div className="map__controls">
        <button
          type="button"
          className="map__zoom"
          onClick={() => setZoom((value) => Math.max(0.5, value / 1.6))}
          aria-label={t('app.map.zoomIn')}
        >
          +
        </button>
        <button
          type="button"
          className="map__zoom"
          // 4 Einheiten/px ≈ 1,6 m/px: darüber hinaus ist der Block, in dem man
          // steht, nur noch ein Punkt zwischen hunderten Häusern – mehr Paths als Bild.
          onClick={() => setZoom((value) => Math.min(4, value * 1.6))}
          aria-label={t('app.map.zoomOut')}
        >
          −
        </button>
      </div>

      <div className="map__scale" aria-hidden="true">
        <span className="map__scale-bar" style={{ width: scaleBar.width }} />
        <span className="map__scale-text">{scaleBar.label}</span>
      </div>

      {index && <p className="map__attribution">
        {index.synthetic ? t('app.map.demoPack') : index.attribution ?? index.source ?? t('app.map.attribution')}
      </p>}
    </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Zeichenreihenfolge: Flächen unten, dann Häuser, dann das Straßennetz obenauf. */
const ROAD_LAYER: Record<string, number> = { service: 3, footway: 3, residential: 4, primary: 5, motorway: 6 };

function polygonPath(
  points: ReadonlyArray<readonly [number, number]>,
  dx: number,
  dy: number,
  scale: number,
  halfWidth: number,
  halfHeight: number,
  close: boolean,
): string {
  let d = '';
  let previous: { x: number; y: number } | null = null;
  for (const [px, py] of points) {
    // Kachel-lokale Einheiten → Welteinheiten (dx/dy) → Bildpixel. Der Versatz
    // gehört **vor** die Division, die Bildmitte danach.
    const x = (px + dx) / scale + halfWidth;
    const y = (py + dy) / scale + halfHeight;
    // Doppelte Punkte erzeugen Null-Linien, die SVG je nach Renderer als
    // Kringel zeichnet – auf dem Handy sieht das wie ein Knoten aus.
    if (previous && Math.abs(previous.x - x) < 0.05 && Math.abs(previous.y - y) < 0.05) continue;
    d += `${d === '' ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    previous = { x, y };
  }
  // Weniger als zwei Punkte sind kein Pfad.
  if (d === '' || !d.includes('L')) return '';
  return close ? `${d}Z` : d;
}

/** A scale bar is the cheapest honesty device on a map. */
function scaleFor(metersPerPixel: number, locale: 'de' | 'en'): { width: number; label: string } {
  // Choose a nice distance near 72 px. Never independently clamp the width:
  // that would make the labelled distance disagree with the drawn bar.
  const target = Math.max(Number.MIN_VALUE, metersPerPixel * 72);
  const magnitude = Math.pow(10, Math.floor(Math.log10(target)));
  const options = [1, 2, 5, 10].map((step) => step * magnitude);
  const best = options.reduce((a, b) => Math.abs(a - target) < Math.abs(b - target) ? a : b);
  const number = Number((best >= 1000 ? best / 1000 : best).toPrecision(5));
  const text = String(number).replace('.', locale === 'de' ? ',' : '.');
  return { width: best / metersPerPixel, label: `${text} ${best >= 1000 ? 'km' : 'm'}` };
}
