import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { extractShareCode, type Anchor } from '@wai/shared';
import { useApp } from '../store/AppStore';
import { anchorFromShareCode } from '../store/shareImport';
import { useT } from '../i18n/useT';
import { useToast } from '../ui/Toast';
import { BackupExportButton } from '../ui/BackupExportButton';
import { closeTopModal } from '../ui/modalStack';
import { ConfirmDialog } from '../ui/Confirm';
import { exportFilename } from '../platform/exportFilename';
import { AnchorEditor } from './AnchorEditor';
import { ArchiveScreen } from './ArchiveScreen';
import { FindScreen } from './FindScreen';
import { HomeScreen } from './HomeScreen';
import { ProScreen } from './ProScreen';
import { SettingsScreen } from './SettingsScreen';
import { ShareSheet } from './ShareSheet';
import { HelpSheet } from './HelpSheet';
import { ParkingTimerSheet } from './ParkingTimerSheet';
import { Onboarding } from './Onboarding';
import { DeviceTestWizard } from '../deviceTest/DeviceTestWizard';
import { logTestEvent } from '../deviceTest/log';
import {
  Brand as BrandIcon,
  Anchor as AnchorIcon,
  Archive,
  Compass,
  Crown,
  Globe,
  Info,
  Settings as SettingsIcon,

  Timer,
  Cross,
  Check,
} from '../ui/icons';
import { isNative, platformName, onParkingNotificationTap, saveExportFile, vibrate } from '../platform/native';

type Tab = 'anchors' | 'find' | 'archive' | 'settings';

export function AppShell() {
  const { t, locale } = useT();
  const {
    ready,
    resetEpoch,
    settings,
    plan,
    licenseStatus,
    anchors,
    activeAnchors,
    fix,
    estimated,
    sensors,
    locationError,
    storageProblem,
    resetIncomplete,
    storageConflict,
    retryStorage,
    recoverySnapshot,
    demo,
    setAnchor,
    anchorCreationResults,
    acknowledgeAnchorCreations,
    deleteAnchor,
    archiveAnchor,
    setLocale,
    updateSettings,
    importSharedAnchor,
  } = useApp();
  const toast = useToast();

  useEffect(() => {
    if (storageProblem) toast.show(t('app.errors.storageToast'), 'err');
  }, [storageProblem, t, toast.show]);

  const [tab, setTab] = useState<Tab>('anchors');
  const [deviceTestOpen, setDeviceTestOpen] = useState(false);
  useEffect(() => {
    if (import.meta.env.VITE_WAI_TEST_BUILD === '1') logTestEvent('screen', { data: { screen: tab } });
  }, [tab]);
  const accuracyClass = !fix?.accuracy ? 'missing' : fix.accuracy <= 8 ? 'at-most-8m' : 'over-8m';
  const headingAvailable = sensors.heading !== null;
  useEffect(() => {
    if (import.meta.env.VITE_WAI_TEST_BUILD === '1') logTestEvent('app-state', { data: {
      fixAvailable: Boolean(fix), source: fix?.source ?? null, accuracyClass, headingAvailable,
      storageProblem, storageConflict, plan, demo,
    } });
  }, [Boolean(fix), fix?.source, accuracyClass, headingAvailable, storageProblem, storageConflict, plan, demo]);
  const [selected, setSelected] = useState<Anchor | null>(null);
  const [editing, setEditing] = useState<{ anchor: Anchor | null; mode: 'create' | 'edit' }>({
    anchor: null,
    mode: 'create',
  });
  // Keep the open editor attached to live store data, not the snapshot from
  // the moment it was opened (media can be added/removed while it is open).
  const editingAnchor = editing.anchor ? anchors.find((item) => item.id === editing.anchor?.id) ?? null : null;
  const [proOpen, setProOpen] = useState(false);
  const [proReason, setProReason] = useState<string | undefined>();
  const [shareAnchor, setShareAnchor] = useState<Anchor | null>(null);
  const [timerAnchor, setTimerAnchor] = useState<Anchor | null>(null);
  const currentTimerAnchor = timerAnchor ? anchors.find((item) => item.id === timerAnchor.id) ?? null : null;
  const [helpOpen, setHelpOpen] = useState(false);
  const onboardingBackRef = useRef<(() => boolean) | null>(null);
  const [backgroundConfirmation, setBackgroundConfirmation] = useState(false);
  const previousResetEpoch = useRef(resetEpoch);
  useEffect(() => {
    if (previousResetEpoch.current === resetEpoch) return;
    previousResetEpoch.current = resetEpoch;
    // Do not retain a deleted destination or hidden modal across onboarding.
    setTab('anchors');
    setSelected(null);
    setEditing({ anchor: null, mode: 'create' });
    setShareAnchor(null);
    setTimerAnchor(null);
    setProOpen(false);
    setProReason(undefined);
    setHelpOpen(false);
    setBackgroundConfirmation(false);
  }, [resetEpoch]);
  const pendingBackground = useRef<(() => void) | null>(null);
  const handleAndroidBack = useRef<(minimize: () => void) => void>(() => {});
  handleAndroidBack.current = (minimize) => {
    if (closeTopModal()) return;
    if (!ready) return;
    if (!settings.onboardingDone && onboardingBackRef.current?.()) return;
    if (settings.onboardingDone && tab !== 'anchors') {
      setSelected(null);
      setTab('anchors');
      return;
    }
    // A backgrounded process can still be killed. Give volatile changes a
    // chance to be exported before leaving, without forcing an exit.
    if (storageProblem || resetIncomplete) {
      pendingBackground.current = minimize;
      setBackgroundConfirmation(true);
    } else minimize();
  };
  const backFailure = useRef((registration: boolean) => {});
  backFailure.current = (registration) => toast.show(t(registration ? 'app.errors.backListenerUnavailable' : 'app.errors.backUnavailable'), 'err');

  // Capacitor disables its default Back behaviour when a listener is present.
  // Keep one live listener and use refs for current UI state; StrictMode cleanup
  // also removes a listener whose registration completes late.
  useEffect(() => {
    if (!isNative || platformName !== 'android') return;
    let disposed = false;
    let remove: (() => void) | undefined;
    let minimizing = false;
    void (async () => {
      try {
        const { App } = await import('@capacitor/app');
        if (disposed) return;
        const minimize = () => {
          if (minimizing || disposed) return;
          minimizing = true;
          void App.minimizeApp().catch(() => {
            if (!disposed) backFailure.current(false);
          }).finally(() => { minimizing = false; });
        };
        const listener = await App.addListener('backButton', () => {
          if (!disposed) handleAndroidBack.current(minimize);
        });
        const dispose = () => { void listener.remove().catch(() => {}); };
        if (disposed) { dispose(); return; }
        remove = dispose;
      } catch {
        if (!disposed) backFailure.current(true);
      }
    })();
    return () => { disposed = true; remove?.(); };
  }, []);

  useEffect(() => {
    setSelected((current) => {
      if (!current) return current;
      return activeAnchors.find((anchor) => anchor.id === current.id) ?? null;
    });
  }, [activeAnchors]);

  /** Receive URL shares once, even under StrictMode or native launch/event duplication. */
  const lastIncoming = useRef<{ code: string; at: number } | null>(null);
  const handleIncomingShare = useCallback(
    (raw: string) => {
      const code = extractShareCode(raw);
      const anchor = code ? anchorFromShareCode(code) : null;
      if (!anchor || !code) {
        toast.show(t('app.share.invalid'), 'err');
        return;
      }
      const now = Date.now();
      if (lastIncoming.current?.code === code && now - lastIncoming.current.at >= 0 && now - lastIncoming.current.at < 2000) return;
      if (!importSharedAnchor(anchor)) {
        toast.show(t('app.share.idUnavailable'), 'err');
        return;
      }
      lastIncoming.current = { code, at: now };
      toast.show(t('app.share.imported'), 'ok');
      setTab('anchors');
      // Consume only this share, preserving other query parameters and fragments.
      // A fragment never reaches the server; query shares are accepted for
      // compatibility but may already have been sent to the hosting server.
      try {
        const url = new URL(window.location.href);
        if (extractShareCode(url.hash) === code) url.hash = '';
        if (extractShareCode(url.search) === code) url.searchParams.delete('code');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
      } catch { /* intake is still guarded against immediate duplicate events */ }
    },
    [importSharedAnchor, t, toast],
  );
  // Subscription effects are not recreated on sensor/store renders; callbacks
  // still see the current store and locale without repeatedly reading launch URL.
  const handleIncomingShareRef = useRef(handleIncomingShare);
  handleIncomingShareRef.current = handleIncomingShare;

  useEffect(() => {
    if (!ready) return;
    const read = () => {
      const incoming = extractShareCode(window.location.hash) ?? extractShareCode(window.location.search);
      if (incoming) handleIncomingShareRef.current(incoming);
    };
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => { window.removeEventListener('hashchange', read); window.removeEventListener('popstate', read); };
  }, [ready]);

  /* Subscribe once per lifecycle; event handlers must use current anchors. */
  const notificationAnchors = useRef(anchors);
  notificationAnchors.current = anchors;
  useEffect(() => {
    if (!isNative || !ready) return;
    let disposed = false;
    let remove: (() => void) | undefined;
    void onParkingNotificationTap((anchorId) => {
      if (disposed) return;
      const anchor = notificationAnchors.current.find((item) => item.id === anchorId);
      if (!anchor) return;
      setTimerAnchor(anchor);
      // An archived anchor remains available for stopping its timer, but must
      // not silently become a guidance destination or switch to another one.
      if (!anchor.archived) {
        setSelected(anchor);
        setTab('find');
      }
      void vibrate('tap');
    }).then((dispose) => {
      if (disposed) dispose();
      else remove = dispose;
    });
    return () => { disposed = true; remove?.(); };
  }, [ready]);

  useEffect(() => {
    if (!isNative || !ready) return;
    let disposed = false;
    let remove: (() => void) | undefined;
    let launchPending = true;
    const eventsBeforeLaunch = new Set<string>();
    void (async () => {
      try {
        const { App } = await import('@capacitor/app');
        if (disposed) return;
        const listener = await App.addListener('appUrlOpen', (event) => {
          if (disposed) return;
          const code = extractShareCode(event.url);
          if (launchPending && code && eventsBeforeLaunch.size < 32) eventsBeforeLaunch.add(code);
          handleIncomingShareRef.current(event.url);
        });
        const dispose = () => { void listener.remove().catch(() => {}); };
        if (disposed) { dispose(); return; }
        remove = dispose;
        const launch = await App.getLaunchUrl();
        launchPending = false;
        const launchCode = launch?.url ? extractShareCode(launch.url) : null;
        if (!disposed && launch?.url && (!launchCode || !eventsBeforeLaunch.has(launchCode))) {
          handleIncomingShareRef.current(launch.url);
        }
        eventsBeforeLaunch.clear();
      } catch {
        launchPending = false;
        eventsBeforeLaunch.clear();
        /* the plugin is absent in a plain web build — links then stay in the browser */
      }
    })();
    return () => { disposed = true; remove?.(); };
  }, [ready]);

  /**
   * Jeder Tab ist ein eigener Bildschirm mit eigenem Scrollstand. Vorher behielt
   * der Scrollbereich seine Position beim Wechsel: wer in den Einstellungen weit
   * unten war und dann auf „Anker" tippte, landete mitten in der Ankerliste –
   * ohne den Kopf, der sagt, wo man ist. Beim Wechsel geht es deshalb nach oben.
   */
  const bodyRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  const openPro = (reason = '') => {
    setProReason(reason || undefined);
    setProOpen(true);
  };

  const pendingCreations = useRef<Array<{ requestId: number; anchorId: string; resetEpoch: number }>>([]);
  useEffect(() => {
    const completed = pendingCreations.current.filter(({ requestId }) => anchorCreationResults[requestId] !== undefined);
    if (!completed.length) return;
    const ids = new Set(completed.map(({ requestId }) => requestId));
    // Clear before effects or callbacks so StrictMode cannot process a result twice.
    pendingCreations.current = pendingCreations.current.filter(({ requestId }) => !ids.has(requestId));
    acknowledgeAnchorCreations([...ids]);
    for (const pending of completed) {
      // A reset wins over an older request, including its toast and editor.
      if (pending.resetEpoch !== resetEpoch) continue;
      const created = anchorCreationResults[pending.requestId]
        ? anchors.find((anchor) => anchor.id === pending.anchorId)
        : undefined;
      if (!created) {
        toast.show(t('app.home.creationRejected'), 'warn');
        continue;
      }
      if (tab === 'anchors' && settings.onboardingDone) setEditing({ anchor: created, mode: 'create' });
      void vibrate('strong');
      toast.show(t('app.home.saved'), 'ok', {
        label: t('app.home.undo'),
        onClick: () => {
          const result = deleteAnchor(created.id);
          if (result !== 'deleted') {
            if (result === 'parking') toast.show(t('app.timer.undoBlocked'), 'warn');
            return;
          }
          setEditing((current) => (current.anchor?.id === created.id ? { anchor: null, mode: 'create' } : current));
          void vibrate('tap');
        },
      });
    }
  }, [anchorCreationResults, acknowledgeAnchorCreations, anchors, resetEpoch, tab, settings.onboardingDone, deleteAnchor, t, toast]);

  const createAnchorNow = () => {
    /**
     * Ohne Position lässt sich kein Anker setzen – aber der Knopf darf nicht
     * stumm bleiben („Standort derzeit nicht verfügbar" ohne nächsten Schritt).
     * Er nennt jetzt den Grund und führt dorthin, wo es weitergeht: Suche mit
     * Sensoren, oder Einstellungen für die Berechtigung.
     */
    if (!fix) {
      toast.show(t('app.permissions.noFixToFind'), 'warn');
      setTab('find');
      return;
    }
    const result = setAnchor({ fix });
    if (!result.ok || !result.anchor || result.requestId === undefined) {
      if (result.reason === 'no-fix') {
        toast.show(t('app.permissions.noFixToFind'), 'warn');
        return;
      }
      if (result.reason === 'id-unavailable') {
        toast.show(t('app.home.idUnavailable'), 'warn');
        return;
      }
      openPro(t('app.home.limitBody', { limit: 3 }));
      return;
    }
    pendingCreations.current.push({ requestId: result.requestId, anchorId: result.anchor.id, resetEpoch });
  };

  const startFind = (anchor: Anchor) => {
    setSelected(anchor);
    setTab('find');
    void vibrate('tap');
  };

  const tabs = useMemo(
    () =>
      [
        { id: 'anchors' as const, label: t('app.tabs.anchors'), icon: AnchorIcon, badge: activeAnchors.length },
        { id: 'find' as const, label: t('app.tabs.find'), icon: Compass },
        { id: 'archive' as const, label: t('app.tabs.archive'), icon: Archive },
        { id: 'settings' as const, label: t('app.tabs.settings'), icon: SettingsIcon },
      ],
    [t, activeAnchors.length],
  );

  if (!ready) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100dvh' }}>
        <span className="muted">{t('common.loading')}</span>
      </div>
    );
  }

  const storageWarning = storageProblem || resetIncomplete ? (
    <div className="banner banner--warn storage-warning">
      <Info size={16} />
      <div className="banner__body">
        <span role="alert">{storageProblem && t('app.errors.storage')}{storageConflict && <> {t('app.errors.storageConflict')}</>}{resetIncomplete && <> {t('app.settings.resetIncomplete')}</>}</span>
        <button type="button" className="btn btn--xs" onClick={retryStorage}>{t('app.errors.storageRetry')}</button>
        <BackupExportButton className="btn btn--xs" label={t('app.errors.storageExportSession')} />
        <details>
          <summary>{t(storageConflict ? 'app.errors.recoveryConflictOptions' : 'app.errors.recoveryOptions')}</summary>
          <p>{t(storageConflict ? 'app.errors.recoveryConflictNote' : 'app.errors.recoveryNote')}</p>
          <button type="button" className="btn btn--xs" onClick={async () => {
            const snapshot = recoverySnapshot();
            if (!snapshot.entries.length) {
              toast.show(t('app.errors.recoveryNone'), 'warn');
              return;
            }
            const contents = JSON.stringify({
              format: 'wAI-raw-recovery', version: 1, exportedAt: new Date().toISOString(), ...snapshot,
            }, null, 2);
            const path = await saveExportFile(exportFilename('wai-recovery'), contents);
            const message = path
              ? snapshot.unavailable ? t('app.errors.recoveryPartial', { path }) : t('app.errors.recoverySaved', { path })
              : t('app.errors.generic');
            toast.show(message, path ? 'warn' : 'err');
          }}>{t('app.errors.recoveryExport')}</button>
        </details>
      </div>
    </div>
  ) : null;

  const backgroundDialog = (
    <ConfirmDialog
      open={backgroundConfirmation}
      title={t('app.errors.backUnsavedTitle')}
      body={t('app.errors.backUnsavedBody')}
      cancelLabel={t('common.ctaCancel')}
      confirmLabel={t('app.errors.backBackground')}
      onCancel={() => { pendingBackground.current = null; setBackgroundConfirmation(false); }}
      onConfirm={() => {
        const minimize = pendingBackground.current;
        pendingBackground.current = null;
        setBackgroundConfirmation(false);
        minimize?.();
      }}
    />
  );

  if (!settings.onboardingDone) {
    return storageProblem || resetIncomplete ? (
      <div className="onboarding-with-warning">
        {storageWarning}
        <div className="onboarding-with-warning__content"><Onboarding backRef={onboardingBackRef} onDone={() => updateSettings({ onboardingDone: true })} /></div>
        {backgroundDialog}
      </div>
    ) : <><Onboarding backRef={onboardingBackRef} onDone={() => updateSettings({ onboardingDone: true })} />{backgroundDialog}</>;
  }

  return (
    <div className={`app ${tab === 'find' && selected ? 'app--full' : ''} ${storageProblem || resetIncomplete ? 'app--storage-warning' : ''}`}>
      {storageWarning}
      {backgroundDialog}
      {/* Header (hidden on the find tab, which brings its own) */}
      {tab !== 'find' && (
        <header className="topbar">
          <div className="topbar__brand">
            <span className="topbar__mark">
              <BrandIcon size={17} />
            </span>
            <div className="topbar__titles">
              <span className="topbar__name">wAI</span>
              <span className="topbar__sub">{t('meta.productSub')}</span>
            </div>
          </div>
          <div className="topbar__actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setLocale(locale === 'de' ? 'en' : 'de')}
              aria-label={t('common.language')}
            >
              <Globe size={17} />
            </button>
            {plan === 'pro' ? (
              <span className="mini-badge mini-badge--pro" style={{ padding: '4px 7px' }}>
                PRO
              </span>
            ) : (
              <button type="button" className="icon-btn" onClick={() => openPro()} aria-label={t('common.ctaPro')}>
                <Crown size={17} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => setHelpOpen(true)}
              aria-label={t('landing.how.eyebrow')}
            >
              <Info size={17} />
            </button>
          </div>
        </header>
      )}

      {/* Status strip */}
      {tab !== 'find' && (
        <div className="status-strip">
          <span
            className={`status-chip ${estimated ? 'status-chip--warn' : fix ? 'status-chip--ok' : 'status-chip--warn'}`}
          >
            <span className="dot" />
            {estimated ? t('app.home.estimated') : fix ? t('app.home.gpsOk') : t('app.home.noGps')}
          </span>
          {fix?.accuracy !== undefined && (
            <span className="status-chip">{t('app.home.accuracy', { meters: Math.round(fix.accuracy) })}</span>
          )}
          {sensors.heading !== null && (
            <span className="status-chip">
              <Compass size={10} /> {Math.round(sensors.heading)}°
            </span>
          )}
          {demo && <span className="status-chip status-chip--demo">{t('common.demo')}</span>}
          {locationError && <span className="status-chip status-chip--warn">{t('app.permissions.noLocation')}</span>}
        </div>
      )}

      <main className="app__body" ref={bodyRef}>
        {tab === 'anchors' && licenseStatus !== 'free' && licenseStatus !== 'active' && (
          <div className="banner banner--warn" role="status">
            <Info size={16} />
            <div className="banner__body">
              <span>{t('app.pro.savedLicenseNotice')}</span>
              <button type="button" className="btn btn--xs" onClick={() => setTab('settings')}>{t('app.pro.savedLicenseDetails')}</button>
            </div>
          </div>
        )}
        {tab === 'anchors' && (
          <HomeScreen
            onOpenAnchor={(anchor) => setEditing({ anchor, mode: 'edit' })}
            onNewAnchor={createAnchorNow}
            onOpenPro={() => openPro()}
            onFind={startFind}
            onHelp={() => setHelpOpen(true)}
            onTimer={(anchor) => setTimerAnchor(anchor)}
          />
        )}

        {tab === 'find' && (
          <FindScreen
            anchor={selected}
            onBack={() => setTab('anchors')}
            onChooseAnother={() => {
              /**
               * „Wähle einen Anker" (Knopf oben rechts in der Rückführung) führte
               * zurück in die Ankerliste – dort ist aber gar nicht die Auswahl,
               * sondern die Verwaltung. Jetzt bleibt der Reiter „Finden" aktiv
               * und zeigt seine eigene Auswahl. Ein Ziel wechseln kostet damit
               * einen Tipp statt zwei und einen Tabwechsel.
               */
              setSelected(null);
            }}
            onChoose={(anchor) => {
              /* Auswahl aus der Liste im Reiter „Finden": dort bleiben, nur das
                 Ziel wechseln. Vorher führte jeder dieser Knöpfe zurück zur
                 Ankerliste – zwei Tipps für einen. */
              setSelected(anchor);
              void vibrate('tap');
            }}
            onOpenPro={openPro}
            onArchive={(anchor) => {
              archiveAnchor(anchor.id, true);
              setSelected(null);
              setTab('anchors');
              toast.show(t('app.anchor.archive'), 'ok', {
                label: t('app.home.undo'),
                onClick: () => archiveAnchor(anchor.id, false),
              });
            }}
            onStopParking={(anchor) => setTimerAnchor(anchor)}
          />
        )}

        {tab === 'archive' && (
          <ArchiveScreen onOpenAnchor={(anchor) => setEditing({ anchor, mode: 'edit' })} onOpenPro={openPro} />
        )}

        {tab === 'settings' && <SettingsScreen onOpenPro={openPro} />}
      </main>

      <nav className="tabbar" aria-label={t('app.tabs.anchors')}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab ${tab === item.id ? 'is-active' : ''}`}
            onClick={() => {
              /**
               * Tippt jemand unten auf „Finden", während eine Rückführung läuft,
               * gilt jetzt seine Wahl: der Reiter zeigt seine Auswahl statt
               * weiter ein Ziel, das er vorhin von der Startseite aus geöffnet
               * hat. Vorher blieb das alte Ziel stehen, und „Wähle einen Anker"
               * im selben Bildschirm wirkte, als sei der Tipp verschluckt worden.
               */
              if (item.id === 'find' && tab !== 'find') setSelected(null);
              setTab(item.id);
              void vibrate('tap');
            }}
            aria-current={tab === item.id ? 'page' : undefined}
          >
            <span className="tab__icon">
              <item.icon size={20} />
              {item.badge ? <span className="tab__badge">{item.badge}</span> : null}
            </span>
            {/* Eigener Span, damit die Beschriftung umbrechen darf: ein loser
                Textknoten im Grid wird so breit wie sein längstes Wort und
                schiebt die Leiste sonst seitlich aus dem Bild. */}
            <span className="tab__label">{item.label}</span>
          </button>
        ))}
        {import.meta.env.VITE_WAI_TEST_BUILD === '1' && (
          <button type="button" className="tab" onClick={() => setDeviceTestOpen(true)}>
            <span className="tab__icon"><Check size={20} /></span><span className="tab__label">{t('app.deviceTest.open')}</span>
          </button>
        )}
      </nav>
      {import.meta.env.VITE_WAI_TEST_BUILD === '1' && <DeviceTestWizard open={deviceTestOpen} onClose={() => setDeviceTestOpen(false)} />}

      <AnchorEditor
        anchor={editingAnchor}
        mode={editing.mode}
        open={Boolean(editingAnchor)}
        onClose={() => setEditing({ anchor: null, mode: 'edit' })}
        onUpgrade={openPro}
        onShare={(anchor) => {
          setEditing({ anchor: null, mode: 'edit' });
          setShareAnchor(anchor);
        }}
        onTimer={(anchor) => {
          setEditing({ anchor: null, mode: 'edit' });
          setTimerAnchor(anchor);
        }}
      />

      <ProScreen open={proOpen} onClose={() => setProOpen(false)} reason={proReason} />

      <ShareSheet
        anchor={shareAnchor}
        open={Boolean(shareAnchor)}
        onClose={() => setShareAnchor(null)}
        onUpgrade={openPro}
      />

      <ParkingTimerSheet
        anchor={currentTimerAnchor}
        open={Boolean(currentTimerAnchor)}
        onClose={() => setTimerAnchor(null)}
        onUpgrade={openPro}
      />

      {helpOpen && (
        <HelpSheet
          onClose={() => setHelpOpen(false)}
          onOpenPro={() => {
            setHelpOpen(false);
            openPro();
          }}
        />
      )}
    </div>
  );
}
