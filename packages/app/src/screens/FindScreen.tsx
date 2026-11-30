import { useEffect, useMemo, useRef, useState } from 'react';
import {
  distanceMeters,
  bearingDegOrNull,
  directionAccuracy,
  elevationHint,
  formatBearing,
  formatDistance,
  formatDuration,
  guidanceFor,
  parkingStatus,
  proximityInterval,
  proximityForFix,
  proximityEligible,
  trailDistance,
  TRAIL_RECORDING_LIMIT,
  splitTrail,
  type Anchor,
} from '@wai/shared';
import { useApp, startTrailRecording, stopTrailRecording } from '../store/AppStore';
import { useT } from '../i18n/useT';
import { MapView } from './MapView';
import { TRAIL_DISPLAY_LIMIT } from './trailLimits';
import { useUnits } from '../i18n/useUnits';
import { useToast } from '../ui/Toast';
import { beep, isDemo, vibrate } from '../platform/native';
import { useTorch } from '../platform/useTorch';
import { useVoicePlayback } from '../platform/useVoicePlayback';
import { ReferencePhoto } from '../ui/ReferencePhoto';
import {
  Camera,
  Torch,
  ChevronLeft,
  Compass,
  Crown,
  Elevation,
  Info,
  Layers,
  Mic,
  Play,
  Timer,
  Trail,
  Vibrate,
  ArrowUpRight,
  Anchor as AnchorIcon,
  Map as MapIcon,
} from '../ui/icons';
import { EmptyState } from './EmptyState';
import { categoryLabel } from './category';

/**
 * Guidance screen: compass, altitude readings, breadcrumb trail, photo reference
 * and proximity feedback. Multi-view (all at once) is a Pro-only layout; the
 * free plan shows a single view at a time.
 */
export function FindScreen({
  anchor,
  onBack,
  onChooseAnother,
  onChoose,
  onOpenPro,
  onArchive,
  onStopParking,
}: {
  anchor: Anchor | null;
  onBack: () => void;
  onChooseAnother: () => void;
  /** Starts guidance for the anchor the user just tapped in the pick list. */
  onChoose: (anchor: Anchor) => void;
  onOpenPro: (reason: string) => void;
  /** Arrival actions: park the anchor away, or stop the running timer. */
  onArchive?: (anchor: Anchor) => void;
  onStopParking?: (anchor: Anchor) => void;
}) {
  const { t, locale } = useT();
  const { distance: fmtDistance, height: fmtHeight } = useUnits();
  const {
    fix,
    sensors,
    plan,
    activeAnchors,
    anchors,
    estimated,
    estimatedSteps,
    demo,
    moveDemoPosition,
    requestPermissions,
    settings,
    updateSettings,
  } = useApp();
  const toast = useToast();
  const [view, setView] = useState<'compass' | 'map' | 'trail' | 'media'>('compass');
  /**
   * Das Näher-dran-Signal stand als Schalter in den Einstellungen und als
   * zweiter Schalter auf diesem Bildschirm – der eine schrieb `settings`,
   * der andere einen lokalen State. Wer es in den Einstellungen ausschaltete,
   * bekam trotzdem Vibration, und umgekehrt. Jetzt gibt es eine Quelle:
   * `settings.proximityFeedback`. Im Free-Tarif bleibt der Zustand aus und der
   * Knopf erklärt, warum.
   */
  const proximityOn = plan === 'pro' && settings.proximityFeedback;
  const setProximityOn = (value: boolean) => updateSettings({ proximityFeedback: value });
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const lastTier = useRef(0);
  const lastPulse = useRef(0);

  /**
   * Ziel der Rückführung. Vorher fiel die Auswahl stillschweigend auf
   * `activeAnchors[0]` zurück – der Reiter „Finden" führte also beim ersten
   * Tippen direkt zum *ältesten* Anker, ohne dass jemand ihn gewählt hatte, und
   * der Auswahlbildschirm darunter („Wähle einen Anker") war unerreichbar, weil
   * `current` nie leer war.
   *
   * Jetzt gilt: gewählt ist gewählt. Ohne Wahl zeigt der Reiter die Liste –
   * außer es gibt genau einen Anker, dann wäre die Frage sinnlos.
   */
  const current = anchor ?? (activeAnchors.length === 1 ? activeAnchors[0] : null);
  const voicePlayback = useVoicePlayback(fix && (plan === 'pro' || view === 'media') ? current?.id : undefined, () => toast.show(t('app.anchor.voiceUnavailable'), 'warn'));
  const trailAtCapacity = (current?.trail?.length ?? 0) >= TRAIL_RECORDING_LIMIT;
  const recording = current !== null && recordingTarget === current.id && !trailAtCapacity;
  const torch = useTorch(Boolean(current && fix));

  /**
   * Stabil über Renders – ein neues Literal hier hätte die Karte dauerhaft neu
   * geladen. Der Hook steht bewusst *vor* den frühen Ausstiegen darunter:
   * zuvor lag er hinter `if (!current)` und `if (!fix)`, und seit der Reiter
   * „Finden" ohne Auswahl die Liste zeigt, traf ein Render mal mit und mal ohne
   * diesen Hook ein – „Rendered more hooks than during the previous render",
   * die App stürzte ab. Hooks gehören immer über jeden `return`.
   */
  const mapTarget = useMemo(
    () => ({
      id: current?.id ?? '',
      name: current?.name ?? '',
      lat: current?.lat ?? 0,
      lng: current?.lng ?? 0,
      category: current?.category ?? 'other',
    }),
    [current?.id, current?.name, current?.lat, current?.lng, current?.category],
  );

  const guidance = useMemo(() => {
    if (!current || !fix) return null;
    return guidanceFor(fix, current, sensors.heading, locale, fix.altitude, 8);
  }, [current, fix, sensors.heading, locale]);

  /* Proximity feedback: vibration/tone intensity grows as you approach. */
  useEffect(() => {
    if (!guidance || !fix || !current || !proximityOn || plan !== 'pro') return;
    const tier = proximityForFix(guidance.distance, fix, current);
    if (tier !== lastTier.current) {
      lastTier.current = tier;
      if (tier >= 2) {
        void vibrate(tier >= 4 ? 'arrived' : tier === 3 ? 'strong' : 'medium');
        if (!settings.hapticsOnly) beep(600 + tier * 90, tier >= 4 ? 180 : 80);
      }
    }
    const now = Date.now();
    if (tier >= 2 && now - lastPulse.current > proximityInterval(tier)) {
      lastPulse.current = now;
      void vibrate('soft');
      if (!settings.hapticsOnly) beep(500 + tier * 100, 60, 0.04);
    }
  }, [guidance, proximityOn, plan, fix, current, settings.hapticsOnly]);

  /* Trail recording while walking back (stops when leaving the screen). */
  useEffect(() => {
    if (!current?.id || !recording || plan !== 'pro') return;
    startTrailRecording(current.id);
    return () => stopTrailRecording();
  }, [current?.id, recording, plan]);
  useEffect(() => {
    if (recordingTarget && (plan !== 'pro' || recordingTarget !== current?.id || trailAtCapacity)) setRecordingTarget(null);
  }, [plan, current?.id, recordingTarget, trailAtCapacity]);

  if (!current) {
    return (
      <>
        <div className="topbar" style={{ paddingTop: 6 }}>
          <h1 className="topbar__name">{t('app.find.title')}</h1>
        </div>
        <EmptyState
          icon={<Compass size={26} />}
          title={t('app.find.choose')}
          body={t('app.find.chooseBody')}
        />
        {activeAnchors.length > 0 && (
          <div className="anchor-list" style={{ marginTop: 12 }}>
            {/**
              * Hier stand auf jedem Knopf `onChooseAnother` – der Sprung zurück
              * in die Ankerliste. Wer im Reiter „Finden" auf „Mein Auto" tippte,
              * landete also wieder in der Liste und musste ein zweites Mal
              * tippen. Genau das Gegenteil dessen, was der Knopf verspricht.
              *
              * Die Entfernung steht jetzt daneben: bei mehreren Ankern ist
              * „welcher ist der richtige" oft die Frage nach der Nähe.
              */}
            {activeAnchors.map((item) => (
              <button key={item.id} type="button" className="btn btn--block" onClick={() => onChoose(item)}>
                <AnchorIcon size={14} /> {item.name || t('app.anchor.untitled')}
                <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>
                  {categoryLabel(item.category, t)}
                </span>
              </button>
            ))}
          </div>
        )}
      </>
    );
  }

  if (!fix) {
    return (
      <EmptyState
        icon={<Info size={26} />}
        /*
          Ohne Position ist „Standort derzeit nicht verfügbar. Anker wird mit
          Sensordaten gesetzt" der falsche Satz: hier will niemand einen Anker
          setzen, sondern zurückfinden. Der Text nennt jetzt den nächsten Schritt.
        */
        title={t('app.permissions.noFixTitle')}
        body={t('app.permissions.noFixBody')}
        action={
          <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <button type="button" className="btn btn--sm btn--ghost" onClick={onBack}>
              {t('common.back')}
            </button>
            {/*
              Kein „Einstellungen öffnen"-Knopf: den gibt es hier nicht (kein
              Plugin dafür installiert, Android braucht `AppSettings`). Ein Knopf,
              der nur den Berechtigungsdialog erneut aufruft, während der Text
              „Einstellungen" verspricht, wäre genau der Fehler, den diese Runde
              behebt. Stattdessen ein echter zweiter Versuch.
            */}
            <button type="button" className="btn btn--sm" onClick={() => void requestPermissions()}>
              {t('app.permissions.retry')}
            </button>
          </div>
        }
      />
    );
  }

  const trailTooLarge = (current.trail?.length ?? 0) > TRAIL_DISPLAY_LIMIT;
  const trailLength = trailTooLarge ? null : trailDistance(current.trail);
  const elevation = elevationHint(current.altitude, fix.altitude);
  const parking = parkingStatus(current);
  const tier = proximityForFix(guidance?.distance ?? Infinity, fix, current);
  const accuracyState = directionAccuracy(guidance?.distance ?? NaN, fix, current);
  const showBearing = guidance?.bearing != null && accuracyState !== 'overlap';
  const arrived = tier === 4;
  const distanceText = fmtDistance(guidance?.distance ?? 0);
  const multiView = plan === 'pro';

  const elevationText = elevation.delta === null
    ? t('app.find.elevationUnavailable')
    : t('app.find.elevationComparison', { difference: fmtHeight(Math.abs(elevation.delta)) });

  return (
    <>
      <div className="topbar" style={{ paddingTop: 4 }}>
        <button type="button" className="icon-btn" onClick={onBack} aria-label={t('common.back')}>
          <ChevronLeft size={18} />
        </button>
        <div className="topbar__titles" style={{ flex: 1 }}>
          <span className="topbar__name" style={{ fontSize: 15 }}>
            {current.name || t('app.anchor.untitled')}
          </span>
          <span className="topbar__sub">
            {categoryLabel(current.category, t)}{showBearing && guidance?.bearing != null && <> · {formatBearing(guidance.bearing, locale)}</>}
          </span>
        </div>
        {/* The torch belongs here and not only in settings: you need it while
            walking, in a dark car park, without leaving the guidance screen. */}
        <button
          type="button"
          className={`icon-btn ${torch.on ? 'is-active' : ''}`}
          disabled={torch.busy}
          aria-busy={torch.busy}
          onClick={() => void torch.toggle()}
          aria-pressed={torch.on}
          aria-label={t('app.find.torch')}
          title={t('app.find.torch')}
        >
          <Torch size={17} />
        </button>
        {activeAnchors.length > 1 && (
          <button type="button" className="icon-btn" onClick={() => { setRecordingTarget(null); onChooseAnother(); }} aria-label={t('app.find.choose')}>
            <Layers size={17} />
          </button>
        )}
      </div>

      <div className="guide">
        {!proximityEligible(fix, current) && (
          <div className="banner banner--warn" role="status">
            <Info size={16} />
            <div className="banner__body"><span>{t('app.find.proximityPaused')}</span></div>
          </div>
        )}
        {(fix.source === 'device-coarse' || current.source === 'device-coarse' || (current.source === 'import' && current.accuracy === undefined)) && (
          <div className="banner banner--warn" role="status">
            <Info size={16} />
            <div className="banner__body">
              {fix.source === 'device-coarse' && <span>{t('app.permissions.coarseCurrent')}</span>}
              {current.source === 'device-coarse' && <span>{t('app.permissions.coarseAnchor')}</span>}
              {current.source === 'import' && current.accuracy === undefined && <span>{t('app.permissions.sharedAccuracyUnknown')}</span>}
            </div>
          </div>
        )}
        {isDemo && (
          /**
           * Der Demo-Hinweis erklärt den Zustand, in dem der ganze Bildschirm
           * steht – simulierte Sensoren, keine echte Position. Als Fließtext am
           * Ende lag er unter allem anderen und war auf einem 732-px-Viewport
           * schlicht außerhalb des Bildes; als Zustandsangabe gehört er nach oben,
           * direkt unter die Kopfzeile. Das violette Feld hebt ihn von echten
           * Messwerten ab.
           */
          <div className="demo-hint">
            <span className="demo-hint__tag">{t('app.demo.simulated')}</span>
            {/*
              Der Hinweis darf nur eine Karte versprechen, wo eine ist: über dem
              Kompass stand „tippe irgendwo auf die Karte" ohne Karte im Bild.
            */}
            <span className="demo-hint__text">
              {view === 'map' ? t('app.demo.hint') : t('app.demo.hintElsewhere')}
            </span>
          </div>
        )}
        {arrived && (
          <div className="arrived-card">
            <div className="arrived-card__head">
              <span className="arrived-card__icon">
                <AnchorIcon size={18} />
              </span>
              <div>
                <span className="arrived-card__title">{t('app.find.arrived')}</span>
                <p className="arrived-card__body">{current.note ?? t('app.find.arriving')}</p>
              </div>
            </div>
            {/* Standing in front of the thing is the only moment where "done"
                makes sense – offer the follow-up right here, not in a menu. */}
            <div className="arrived-card__actions">
              {current.parking && onStopParking && (
                <button type="button" className="btn btn--sm" onClick={() => onStopParking(current)}>
                  <Timer size={13} /> {t('app.timer.stop')}
                </button>
              )}
              {onArchive && (
                <button type="button" className="btn btn--sm btn--ghost" onClick={() => onArchive(current)}>
                  {t('app.find.markArrived')}
                </button>
              )}
              <button type="button" className="btn btn--sm btn--quiet" onClick={onBack}>
                {t('app.find.toList')}
              </button>
            </div>
          </div>
        )}

        {/*
          A distant anchor can be intentional. Warn about the limitations of
          a straight-line bearing without asserting that the record is wrong.
        */}
        {(guidance?.distance ?? 0) > 50_000 && (
          <div className="banner banner--warn">
            <Info size={16} />
            <div className="banner__body">
              <span className="banner__title">
                {t('app.find.farTitle', { distance: fmtDistance(guidance?.distance ?? 0) })}
              </span>
              <span>{t('app.find.farBody')}</span>
            </div>
          </div>
        )}

        {estimated && (
          <div className="banner banner--warn">
            <Info size={16} />
            <div className="banner__body">
              <span className="banner__title">{t('app.find.estimatedTitle')}</span>
              <span>{t('app.find.estimatedBody', { steps: estimatedSteps, meters: Math.round(guidance?.distance ?? 0) })}</span>
            </div>
          </div>
        )}

        {/*
          Der Umschalter steht direkt unter dem Kompass, nicht unter den Kacheln.
          Vorher lag er bei 523 von 732 CSS-Pixeln Höhe – also genau auf der Falz,
          wo der Store-Screenshot ihn halb abschnitt. Er steuert die Hauptansicht
          dieses Bildschirms und gehört deshalb zu ihr.
        */}
        {!multiView && (
          <div className="segmented" role="tablist">
            <button type="button" role="tab" aria-selected={view === 'compass'} className={view === 'compass' ? 'is-active' : ''} onClick={() => setView('compass')}>
              <Compass size={13} /> {locale === 'de' ? 'Kompass' : 'Compass'}
            </button>
            <button type="button" role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')}>
              <MapIcon size={13} /> {t('app.map.tab')}
            </button>
            <button type="button" role="tab" aria-selected={view === 'trail'} className={view === 'trail' ? 'is-active' : ''} onClick={() => setView('trail')}>
              <Trail size={13} /> {locale === 'de' ? 'Spur' : 'Trail'}
            </button>
            <button type="button" role="tab" aria-selected={view === 'media'} className={view === 'media' ? 'is-active' : ''} onClick={() => setView('media')}>
              <Camera size={13} /> {locale === 'de' ? 'Foto' : 'Photo'}
            </button>
          </div>
        )}

        {(multiView || view === 'compass') && (
          <div
            className={`guide__compass guide__compass--tier${tier} ${arrived ? 'is-arrived' : ''} ${
              (guidance?.distance ?? 0) > 50_000 ? 'is-far' : ''
            }`}
          >
            <div className="guide__rings" aria-hidden="true" />
            <div className="guide__pulse" aria-hidden="true" />
            <div className="guide__sweep" aria-hidden="true" />
            {showBearing && guidance?.relative != null && (
              <div
                className="guide__needle"
                style={{ rotate: `${guidance.relative}deg` }}
                aria-hidden="true"
              >
                <span className="guide__needle-arrow" />
                <span className="guide__needle-tail" />
              </div>
            )}
            <div className="guide__center">
              <div className="guide__distance">
                <strong key={distanceText} className="guide__distance-value">
                  {distanceText}
                </strong>
                <span>{arrived ? t('app.find.arrived') : t('app.find.distance')}</span>
              </div>
            </div>
            {sensors.magneticAccuracy === 'low' && (
              <span
                className="status-chip status-chip--warn"
                style={{ position: 'absolute', bottom: 8, left: '50%', translate: '-50% 0' }}
              >
                <Info size={11} /> {t('app.find.headingLow')}
              </span>
            )}
          </div>
        )}

        {(multiView || view === 'compass') && (guidance?.relative == null || !showBearing) && (
          <p className="muted" role="status">{t(guidance?.bearing == null ? 'app.find.bearingUndefined' : accuracyState === 'overlap' ? 'app.find.bearingOverlap' : 'app.find.unsupported')}</p>
        )}
        {(multiView || view === 'compass') && accuracyState === 'unknown' && guidance?.bearing != null && (
          <p className="muted">{t('app.find.bearingAccuracyUnknown')}</p>
        )}

        {multiView && (
          <div className="row" style={{ gap: 8 }}>
            <div className="tile" style={{ flex: 1 }}>
              <span className="tile__label">
                <Elevation size={11} /> {t('app.find.elevation')}
              </span>
              <span className="tile__value tile__value--none">
                {elevation.delta === null ? '—' : `≈ ${fmtHeight(Math.abs(elevation.delta))}`}
              </span>
              <span className="tile__sub">{elevation.delta === null ? t('app.find.noElevation') : t('app.find.elevationUnverifiedShort')}</span>
            </div>
            <div className="tile" style={{ flex: 1 }}>
              <span className="tile__label">
                <Trail size={11} /> {t('app.find.trail')}
              </span>
              <span className="tile__value tile__value--mint">
                {trailLength ? fmtDistance(trailLength) : '—'}
              </span>
              <span className="tile__sub">{t('app.find.trailDistanceShort')}</span>
            </div>
          </div>
        )}

        {trailAtCapacity && (
          <p id="trail-capacity-hint" className="muted" role="status">{t('app.find.trailCapacity', { count: TRAIL_RECORDING_LIMIT })}</p>
        )}
        {multiView && trailTooLarge && <p className="muted" role="status">{t('app.find.trailTooLarge')}</p>}

        {(current.trail?.length ?? 0) > 0 && (multiView || view === 'map' || view === 'trail') && (
          <p className="muted">{t('app.find.trailGaps')}</p>
        )}

        {!multiView && view === 'map' && (
          <MapView
            position={
              fix
                ? { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy ?? null }
                : estimated
                  ? null
                  : null
            }
            target={mapTarget}
            anchors={anchors
              .filter((anchor) => anchor.id !== current.id && !anchor.archived)
              .slice(0, 40)
              .map((anchor) => ({
                id: anchor.id,
                name: anchor.name,
                lat: anchor.lat,
                lng: anchor.lng,
                category: anchor.category,
              }))}
            trail={current.trail ?? []}
            /* Nur im Browser: ohne GPS gibt es keine Position, die man verschieben
               könnte – dort ist der Hinweis oben die einzige Interaktion. */
            onPickPosition={demo ? moveDemoPosition : undefined}
            /**
             * 330 px ließen unter der Höhenkarte nur noch 45 px Platz, sodass der
             * Store-Screenshot sie mitten in der Überschrift abschnitt. 260 px
             * zeigen denselben Kartenausschnitt – die Karte ist Kontext, die
             * Zahlen sind die Aussage – und der Bildschirm endet sauber.
             */
            height={260}
          />
        )}

        {!multiView && view === 'trail' && (
          <div className="card">
            <div className="card__head">
              <span className="card__title">
                <Trail size={14} /> {t('app.find.trail')}
              </span>
              <span className="muted">{trailLength === null ? '—' : fmtDistance(trailLength)}</span>
            </div>
            <TrailCanvas anchor={current} currentLat={fix.lat} currentLng={fix.lng} />
            <p className="muted" style={{ marginTop: 6 }}>{t('app.find.trailDiagramHint')}</p>
            {trailLength !== null && <p className="muted" style={{ marginTop: 6 }}>
              {current.trail && current.trail.length > 1 ? t('app.find.trailLength', { distance: fmtDistance(trailLength) }) : t('app.find.trailPro')}
            </p>}
          </div>
        )}

        {!multiView && view === 'media' && (
          <div className="card">
            <div className="card__head">
              <span className="card__title">
                <Camera size={14} /> {t('app.find.photoRef')}
              </span>
            </div>
            {current.photos.length ? (
              <div className="photo-strip">
                {current.photos.map((photo) => (
                  <figure key={photo.id} className="photo-ref">
                    <ReferencePhoto file={photo.file} alt={t('app.find.photoRef')} />
                  </figure>
                ))}
              </div>
            ) : (
              <p className="muted">{t('app.find.noPhoto')}</p>
            )}
            {current.photos.length > 0 && <p className="muted">{t('app.find.photoDirectionUnknown')}</p>}
            {current.note && <p style={{ marginTop: 10, fontSize: 13 }}>{current.note}</p>}
            {current.voices.length > 0 && (
              <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                {current.voices.map((voice) => (
                  <button
                    key={voice.id}
                    type="button"
                    className="btn btn--sm"
                    onClick={() => voicePlayback.play(voice.file, voice.id)}
                  >
                    <Play size={13} /> {t('app.anchor.voiceSeconds', { seconds: Math.round(voice.durationMs / 1000) })}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {multiView && current.photos.length > 0 && (
          <>
            <div className="photo-strip">
              {current.photos.map((photo) => (
                <ReferencePhoto key={photo.id} file={photo.file} alt={t('app.find.photoRef')} />
              ))}
            </div>
            <p className="muted">{t('app.find.photoDirectionUnknown')}</p>
          </>
        )}
        {multiView && current.voices.length > 0 && (
          <div className="card">
            <div className="card__head"><span className="card__title"><Mic size={14} /> {t('app.anchor.voice')}</span></div>
            <div style={{ display: 'grid', gap: 6 }}>
              {current.voices.map((voice) => (
                <button key={voice.id} type="button" className="btn btn--sm" onClick={() => voicePlayback.play(voice.file, voice.id)}>
                  <Play size={13} /> {t('app.anchor.voiceSeconds', { seconds: Math.round(voice.durationMs / 1000) })}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="tiles">
          <div className="tile">
            <span className="tile__label">
              <Vibrate size={11} /> {t('app.find.proximity')}
            </span>
            <div className="row" style={{ gap: 8 }}>
              <div className="proximity-bar" aria-hidden="true">
                {[0, 1, 2, 3].map((index) => (
                  <span key={index} className={index < tier ? 'is-on' : ''} />
                ))}
              </div>
              <span className="tile__value" style={{ fontSize: 12 }}>
                {tier === 0 ? '—' : `${tier}/4`}
              </span>
            </div>
            <button
              type="button"
              className={`btn btn--xs ${proximityOn ? 'btn--primary' : ''}`}
              role="switch"
              aria-label={t('app.find.proximity')}
              aria-checked={proximityOn}
              aria-disabled={plan !== 'pro'}
              style={{ justifySelf: 'start' }}
              onClick={() => {
                if (plan !== 'pro') {
                  onOpenPro(t('app.pro.proximityBanner'));
                  return;
                }
                setProximityOn(!proximityOn);
                void vibrate('tap');
              }}
            >
              {plan === 'pro' ? (proximityOn ? 'ON' : 'OFF') : 'PRO'}
            </button>
          </div>

          <div className="tile">
            <span className="tile__label">
              <Timer size={11} /> {current.parking ? t('app.timer.title') : t('app.timer.trackTitle')}
            </span>
            {current.parking ? (
              <>
                <span className={`tile__value ${parking.overdue ? 'tile__value--amber' : ''}`}>
                  {formatDuration(parking.elapsed, locale)}
                </span>
                <span className="tile__sub">
                  {parking.overdue
                    ? t('app.timer.expired')
                    : current.parking.limitMinutes
                      ? t('app.timer.remaining')
                      : t('app.timer.noLimit')}
                </span>
              </>
            ) : (
              /**
               * Ohne laufenden Parkvorgang stand hier die Zeit seit dem Anlegen des
               * Ankers („8 Std.") mit einem Strich darunter – auf dem Screenshot
               * sah das wie eine laufende Parkzeit aus, war aber nur das Alter
               * eines Ankers. Jetzt: keine Zahl, ein Satz.
               */
              <>
                <span className="tile__value tile__value--none">—</span>
                <span className="tile__sub">{t('app.timer.notStarted')}</span>
              </>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card__head">
            <span className="card__title">
              <Elevation size={14} /> {t('app.find.elevation')}
            </span>
            <span className="muted">
              {typeof current.altitude === 'number' && Number.isFinite(current.altitude) ? t('app.find.savedAltitude', { height: fmtHeight(current.altitude) }) : t('app.find.noElevation')}
            </span>
          </div>
          <p style={{ fontSize: 13 }}>{elevationText}</p>
          {/* Ohne Beschriftung war „−3" unter der Höhenzeile nur eine Zahl, die
              man raten musste. */}
          {current.floorLabel && (
            <p className="muted">
              {t('app.find.floorLabelManual')}: <strong>{current.floorLabel}</strong>
            </p>
          )}
        </div>

        {multiView && (
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn--sm ${recording ? 'btn--danger' : ''}`}
              disabled={trailAtCapacity || (fix.source === 'device-coarse' && !recording)}
              aria-describedby={trailAtCapacity ? 'trail-capacity-hint' : undefined}
              style={{ flex: 1 }}
              onClick={() => {
                setRecordingTarget(recording ? null : current.id);
                toast.show(recording ? t('app.find.trail') : t('app.home.recordingTrail'), 'info');
              }}
            >
              <Trail size={14} /> {recording ? t('app.home.recordingTrail') : t('app.home.recordTrail')}
            </button>
            <a
              className="btn btn--sm"
              href={`geo:${current.lat},${current.lng}?q=${current.lat},${current.lng}(${encodeURIComponent(current.name || 'wAI')})`}
            >
              <ArrowUpRight size={14} /> {t('app.find.openMap')}
            </a>
          </div>
        )}

        {/* Kein Pro-Banner mehr an dieser Stelle.
             *
             * Er stand als letzter Block unter der Höhenkarte und schob den
             * Bildschirm über die Displayhöhe – im Store-Screenshot war er halb
             * abgeschnitten, also ausgerechnet die Werbung. Das Pro-Angebot steht
             * ohnehin zweimal sichtbar auf diesem Bildschirm: als PRO-Knopf in der
             * Näher-dran-Kachel und als Reiter in der Leiste.
             */}
      </div>
    </>
  );
}

/** Simple canvas-free SVG trail renderer normalised to the bounding box. */
function TrailCanvas({ anchor, currentLat, currentLng }: { anchor: Anchor; currentLat: number; currentLng: number }) {
  const { t } = useT();
  const tooLarge = (anchor.trail?.length ?? 0) > TRAIL_DISPLAY_LIMIT;
  const points = useMemo(() => {
    const trail = anchor.trail ?? [];
    if (tooLarge) return null;
    const all = [
      ...trail.map((p) => ({ lat: p.lat, lng: p.lng })),
      { lat: currentLat, lng: currentLng },
      { lat: anchor.lat, lng: anchor.lng },
    ];
    // Azimuthal distances from the anchor keep nearby date-line and polar
    // points in their correct local directions. A large or ambiguous span is
    // not a meaningful local sketch, so show a warning instead of a false line.
    if (Math.abs(anchor.lat) === 90) return null;
    const projected: Array<{ x: number; y: number }> = [];
    for (const point of all) {
      const distance = distanceMeters(anchor, point);
      if (!Number.isFinite(distance) || distance > 50_000) return null;
      if (distance <= 0.01) { projected.push({ x: 0, y: 0 }); continue; }
      const bearing = bearingDegOrNull(anchor, point);
      if (bearing === null) return null;
      const radians = bearing * Math.PI / 180;
      projected.push({ x: distance * Math.sin(radians), y: -distance * Math.cos(radians) });
    }
    const xs = projected.map((p) => p.x);
    const ys = projected.map((p) => p.y);
    const minX = Math.min(...xs, -10);
    const maxX = Math.max(...xs, 10);
    const minY = Math.min(...ys, -10);
    const maxY = Math.max(...ys, 10);
    const width = Math.max(maxX - minX, 20);
    const height = Math.max(maxY - minY, 20);
    const pad = 14;
    const viewW = 320;
    const viewH = 200;
    const scale = Math.min((viewW - pad * 2) / width, (viewH - pad * 2) / height);
    return {
      trail: splitTrail(trail.map((point, i) => ({
        breakBefore: point.breakBefore,
        x: pad + (projected[i].x - minX) * scale,
        y: pad + (projected[i].y - minY) * scale,
      }))),
      you: { x: pad + (projected[projected.length - 2].x - minX) * scale, y: pad + (projected[projected.length - 2].y - minY) * scale },
      target: { x: pad + (projected[projected.length - 1].x - minX) * scale, y: pad + (projected[projected.length - 1].y - minY) * scale },
    };
  }, [anchor, currentLat, currentLng, tooLarge]);

  if (tooLarge) return <p className="muted" role="status">{t('app.find.trailTooLarge')}</p>;
  if (!points) return <p className="muted" role="status">{t('app.find.trailDiagramUnavailable')}</p>;

  return (
    <div className="trail-map">
      <svg viewBox="0 0 320 200" role="img" aria-label={t('app.find.trailDiagramLabel', { name: anchor.name })}>
        {points.trail.map((segment, i) => segment.length > 1 ? (
          <polyline key={i} points={segment.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none" stroke="var(--violet)" strokeWidth="2.2" strokeDasharray="5 4" />
        ) : (
          <circle key={i} cx={segment[0].x} cy={segment[0].y} r="2.5" fill="var(--violet)" />
        ))}
        <circle cx={points.target.x} cy={points.target.y} r="5" fill="var(--mint)" />
        <circle cx={points.target.x} cy={points.target.y} r="11" fill="none" stroke="var(--mint)" strokeOpacity="0.4" />
        <circle cx={points.you.x} cy={points.you.y} r="4.5" fill="#fff" stroke="var(--sky)" strokeWidth="2.5" />
      </svg>
    </div>
  );
}
