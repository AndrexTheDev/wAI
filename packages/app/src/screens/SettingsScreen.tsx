import { useState } from 'react';
import {
  LEGAL_NAV,
  backupHasIdConflict,
  makeBackupCopies,
  newId,
  MAX_BACKUP_BYTES,
  parseAnchorFile,
  type ParsedAnchorFile,
  PRODUCT,
  WALLET_LIST,
  formatBytes,
  type AppSettings,
  type LegalSlug,
} from '@wai/shared';
import { useApp } from '../store/AppStore';
import { allParkingConsent } from '../store/parkingConsent';
import { useT } from '../i18n/useT';
import { useToast } from '../ui/Toast';
import {
  sensorAvailability,
  getPermissions,
  isDemo,
} from '../platform/native';
import { openExternal } from '../platform/links';
import { useTorch } from '../platform/useTorch';
import { LegalSheet } from './LegalSheet';
import { ConfirmDialog } from '../ui/Confirm';
import { BackupExportButton } from '../ui/BackupExportButton';
import {
  Check,
  Copy,
  Crown,
  Globe,
  Info,
  Mail,
  Moon,
  Shield,
  Sun,
  Torch,
  WALLET_ICONS,
  ChevronRight,
  Compass,
} from '../ui/icons';

const SITE = import.meta.env.VITE_WEBSITE_URL ?? PRODUCT.website;

export function SettingsScreen({ onOpenPro }: { onOpenPro: (reason: string) => void }) {
  // Legal documents render inside the app from the bundled texts, so they are
  // readable offline. The website link stays available as a secondary option.
  const [legalSlug, setLegalSlug] = useState<LegalSlug | null>(null);
  const { t, locale } = useT();
  const {
    settings,
    updateSettings,
    plan,
    license,
    licenseStatus,
    clearAllData,
    storageBytes,
    storageProblem,
    importAnchors,
    anchors,
    activeAnchors,
    setLocale,
  } = useApp();
  const toast = useToast();
  const [showSensors, setShowSensors] = useState(false);
  const torch = useTorch();
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [allowTimerWipe, setAllowTimerWipe] = useState<string | undefined>();
  const currentTimers = allParkingConsent(anchors);
  const timersToWipe = anchors.filter((anchor) => anchor.parking).length;
  const [pendingImport, setPendingImport] = useState<ParsedAnchorFile | null>(null);
  const [copyExisting, setCopyExisting] = useState(false);

  const incomingExistingIds = new Set(anchors.map((anchor) => anchor.id));
  const alreadyPresent = pendingImport?.anchors.filter((anchor) => incomingExistingIds.has(anchor.id)).length ?? 0;
  const newAnchors = (pendingImport?.anchors.length ?? 0) - alreadyPresent;
  const importConflict = pendingImport ? backupHasIdConflict(pendingImport.anchors, anchors) : false;
  const copyMode = copyExisting && alreadyPresent > 0;

  const sensors = sensorAvailability();

  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    updateSettings({ [key]: value } as Partial<AppSettings>);

  const doImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        if (file.size > MAX_BACKUP_BYTES) {
          toast.show(t('app.settings.backupTooLarge'), 'err');
          return;
        }
        const parsed = parseAnchorFile(await file.text());
        setCopyExisting(false);
        setPendingImport(parsed);
      } catch {
        toast.show(t('app.settings.backupInvalid'), 'err');
      }
    };
    input.click();
  };

  return (
    <>
      <div className="topbar" style={{ paddingTop: 8 }}>
        <div className="topbar__titles">
          <span className="topbar__name">{t('app.settings.title')}</span>
          <span className="topbar__sub">
            wAI {PRODUCT.version} · {plan === 'pro' ? t('app.settings.licenseStatusPro') : t('app.settings.licenseStatusFree')}
          </span>
        </div>
        <button
          type="button"
          className={`icon-btn ${torch.on ? 'is-active' : ''}`}
          disabled={torch.busy}
          aria-busy={torch.busy}
          onClick={() => void torch.toggle()}
          aria-label={t('app.find.torch')}
          title={t('app.find.torch')}
          aria-pressed={torch.on}
        >
          <Torch size={18} />
        </button>
      </div>

      {/* Language */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Globe size={14} /> {t('app.settings.language')}
          </span>
        </div>
        <div className="segmented">
          <button type="button" className={settings.locale === 'auto' ? 'is-active' : ''} onClick={() => set('locale', 'auto')}>
            {t('app.settings.languageAuto')}
          </button>
          <button
            type="button"
            className={settings.locale === 'de' ? 'is-active' : ''}
            onClick={() => {
              set('locale', 'de');
              setLocale('de');
            }}
          >
            Deutsch
          </button>
          <button
            type="button"
            className={settings.locale === 'en' ? 'is-active' : ''}
            onClick={() => {
              set('locale', 'en');
              setLocale('en');
            }}
          >
            English
          </button>
        </div>
      </div>

      {/*
        Die Aussage, um die es in diesem Bild geht („ohne Konto, ohne Cloud"),
        stand bisher ganz unten im Bildschirm – unter Sprache, Darstellung,
        Rückmeldung und Sensoren, also außerhalb jedes Store-Screenshots. Hier
        steht sie als Zustand des Geräts, mit dem Speicherverbrauch daneben: drei
        Zeilen, die man auf einem Bild lesen kann.
      */}
      <div className="card card--offline">
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <Shield size={16} style={{ marginTop: 2, flex: 'none' }} />
          <div style={{ display: 'grid', gap: 3 }}>
            <span className="card__title">{t('app.settings.offlineTitle')}</span>
            <span className="muted" style={{ fontSize: 12 }}>
              {/*
                Aktive Anker, nicht alle: der Reiter unten zeigt dieselbe Zahl.
                Mit `anchors.length` stand hier „6 Anker" über einem Zähler mit 3 –
                die drei archivierten sind keine Anker mehr, die man sucht.
              */}
              {t('app.settings.offlineBody', {
                count: activeAnchors.length,
                bytes: formatBytes(storageBytes, locale),
              })}
            </span>
            <span className="muted" style={{ fontSize: 12 }}>
              {t('app.settings.privacyBody')}
            </span>
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Moon size={14} /> {t('app.settings.theme')}
          </span>
        </div>
        <div className="segmented">
          {(['system', 'light', 'dark', 'night'] as const).map((theme) => (
            <button
              key={theme}
              type="button"
              className={settings.theme === theme ? 'is-active' : ''}
              onClick={() => set('theme', theme)}
            >
              {theme === 'system'
                ? t('app.settings.themeSystem')
                : theme === 'light'
                  ? t('app.settings.themeLight')
                  : theme === 'dark'
                    ? t('app.settings.themeDark')
                    : t('app.settings.themeNight')}
            </button>
          ))}
        </div>
      </div>

      {/*
        „Näher-dran-Signal" stand hier zweimal: einmal als Kartenkopf, einmal als
        Zeilenlabel direkt darunter. Auf dem Store-Screenshot liest sich das wie
        ein Renderfehler. Der Kartenkopf trägt jetzt den Gruppennamen (wie
        „Sprache" und „Darstellung" oben), die Zeile die Einstellung.
      */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">{t('app.settings.feedback')}</span>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-row__label">{t('app.find.proximity')}</div>
            {/**
              * Der Untertitel las sich wie eine Produktbeschreibung („ist in Pro
              * enthalten"), auch wenn man längst Pro hatte. Jetzt sagt er, was
              * der Schalter in welchem Tarif tut.
              */}
            <div className="setting-row__sub">
              {plan === 'pro' ? t('app.settings.feedbackSubPro') : t('app.pro.proximityBanner')}
            </div>
          </div>
          <button
            type="button"
            className={`switch setting-row__control ${plan === 'pro' && settings.proximityFeedback ? 'is-on' : ''}`}
            role="switch"
            aria-checked={plan === 'pro' && settings.proximityFeedback}
            aria-disabled={plan !== 'pro'}
            onClick={() => {
              if (plan !== 'pro') {
                onOpenPro(t('app.pro.proximityBanner'));
                return;
              }
              set('proximityFeedback', !settings.proximityFeedback);
            }}
            aria-label={t('app.find.proximity')}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-row__label">{t('app.settings.proximitySound')}</div>
            <div className="setting-row__sub">{t('app.settings.proximitySoundNote')}</div>
          </div>
          <button
            type="button"
            className={`switch setting-row__control ${plan === 'pro' && !settings.hapticsOnly ? 'is-on' : ''}`}
            role="switch"
            aria-label={t('app.settings.proximitySound')}
            aria-checked={plan === 'pro' && !settings.hapticsOnly}
            aria-disabled={plan !== 'pro'}
            onClick={() => {
              if (plan !== 'pro') { onOpenPro(t('app.pro.proximityBanner')); return; }
              set('hapticsOnly', !settings.hapticsOnly);
            }}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-row__label">{t('app.settings.units')}</div>
            <div className="setting-row__sub">{settings.units === 'metric' ? t('app.settings.unitsMetric') : t('app.settings.unitsImperial')}</div>
          </div>
          <div className="segmented setting-row__control" style={{ width: 130 }}>
            <button type="button" className={settings.units === 'metric' ? 'is-active' : ''} onClick={() => set('units', 'metric')}>
              m
            </button>
            <button type="button" className={settings.units === 'imperial' ? 'is-active' : ''} onClick={() => set('units', 'imperial')}>
              ft
            </button>
          </div>
        </div>
      </div>

      {/* Sensors */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Compass size={14} /> {t('app.settings.sensorsTitle')}
          </span>
          <button type="button" className="btn btn--xs" onClick={() => setShowSensors((value) => !value)}>
            {showSensors ? t('common.ctaClose') : t('app.settings.sensorsCheck')}
          </button>
        </div>
        {showSensors && (
          <div style={{ display: 'grid', gap: 6 }}>
            {sensors.map((sensor) => (
              <div key={sensor.kind} className="row row--between">
                <span className="muted">{t(`app.settings.${sensor.kind === 'gps' ? 'gpsStatus' : sensor.kind === 'magnetometer' ? 'magStatus' : sensor.kind === 'accelerometer' ? 'accelStatus' : sensor.kind === 'gyroscope' ? 'gyroStatus' : 'baroStatus'}`)}</span>
                <span className={`mini-badge ${sensor.available ? 'mini-badge--pro' : ''}`}>
                  {sensor.available ? t('app.settings.available') : t('app.settings.unavailable')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Licence */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Crown size={14} /> {t('app.settings.licenseTitle')}
          </span>
          <span className={`mini-badge ${plan === 'pro' ? 'mini-badge--pro' : ''}`}>
            {plan === 'pro' ? t('app.settings.licenseStatusPro') : t('app.settings.licenseStatusFree')}
          </span>
        </div>
        {licenseStatus !== 'free' && licenseStatus !== 'active' && (
          <div className="banner banner--warn" role="status" style={{ marginBottom: 10 }}>
            <div className="banner__body">
              <strong>{licenseStatus === 'missing' ? t('app.pro.savedLicenseMissing') : licenseStatus === 'expired' ? t('app.pro.savedLicenseExpired') : t('app.pro.savedLicenseInvalid')}</strong>
              <span>{t('app.pro.savedLicenseRecovery')}</span>
              {license.token && <details>
                <summary>{t('app.pro.savedLicenseShow')}</summary>
                <p>{t('app.pro.savedLicenseSecret')}</p>
                <textarea className="field__textarea mono" readOnly value={license.token} aria-label={t('app.pro.savedLicenseShow')} />
              </details>}
            </div>
          </div>
        )}
        {plan === 'pro' ? (
          <div className="row row--between">
            <span className="muted">{license.fingerprint}</span>
            <button type="button" className="btn btn--xs" onClick={() => onOpenPro('')}>
              {t('app.settings.licenseTitle')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn--primary btn--block" onClick={() => onOpenPro('')}>
            {t('app.settings.licenseActivate')}
          </button>
        )}
      </div>

      {/* Privacy / data */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Shield size={14} /> {t('app.settings.privacy')}
          </span>
          <span className="mono">{t('app.settings.storageBody', { bytes: formatBytes(storageBytes, locale) })}</span>
        </div>
        <p className="muted">{t('app.settings.privacyBody')}</p>
        <p className="muted">{t('app.settings.backupNote')}</p>
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <BackupExportButton className="btn btn--xs" label={t('app.settings.exportData')} />
          <button type="button" className="btn btn--xs" onClick={doImport}>
            {t('app.settings.importData')}
          </button>
          <button type="button" className="btn btn--xs btn--danger" onClick={() => { setAllowTimerWipe(undefined); setConfirmWipe(true); }}>
            {t('app.settings.deleteAll')}
          </button>
        </div>
        {/* Anzahl und Größe stehen jetzt oben im Offline-Block; hier wären sie doppelt. */}
      </div>

      {/* Support */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">{t('app.settings.supportTitle')}</span>
        </div>
        <p className="muted">{t('app.settings.supportBody')}</p>
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          {WALLET_LIST.map((wallet) => {
            const Icon = WALLET_ICONS[wallet.asset];
            return (
              <div key={wallet.asset} className="row row--between">
                <span className="row" style={{ gap: 6, color: wallet.accent }}>
                  <Icon size={14} />
                  <span className="mono" style={{ color: 'var(--text-2)', fontSize: 10 }}>
                    {wallet.address.slice(0, 10)}…{wallet.address.slice(-4)}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn--xs"
                  onClick={() => {
                    void navigator.clipboard?.writeText(wallet.address);
                    toast.show(t('common.copiedToClipboard'), 'ok');
                  }}
                >
                  <Copy size={11} /> {wallet.asset}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Legal */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Info size={14} /> {t('app.settings.legalTitle')}
          </span>
        </div>
        <div style={{ display: 'grid', gap: 2 }}>
          {LEGAL_NAV.map((item) => (
            <button
              key={item.slug}
              type="button"
              className="setting-row"
              onClick={() => setLegalSlug(item.slug)}
              style={{ textAlign: 'left', width: '100%' }}
            >
              <span className="setting-row__label" style={{ fontWeight: 500 }}>
                {locale === 'de' ? item.de : item.en}
              </span>
              <ChevronRight size={15} style={{ marginLeft: 'auto', color: 'var(--text-3)' }} />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn--quiet btn--xs"
          style={{ justifySelf: 'start', marginTop: 4 }}
          onClick={() => openExternal(`${SITE}/legal/imprint`)}
        >
          <Globe size={11} /> {locale === 'de' ? 'Impressum auf der Website' : 'Imprint on the website'}
        </button>
        <p className="muted" style={{ marginTop: 8 }}>
          {t('app.settings.aboutBody', { version: PRODUCT.version, developer: PRODUCT.legalBrand, email: PRODUCT.contactEmail })}
        </p>
        <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <a className="btn btn--xs" href={`mailto:${PRODUCT.contactEmail}`}>
            <Mail size={12} /> {PRODUCT.contactEmail}
          </a>
          <button type="button" className="btn btn--xs" onClick={() => set('onboardingDone', false)}>
            {t('app.settings.resetOnboarding')}
          </button>
        </div>
      </div>

      <LegalSheet slug={legalSlug} open={Boolean(legalSlug)} onClose={() => setLegalSlug(null)} />

      {isDemo && <p className="muted" style={{ textAlign: 'center' }}>{t('app.demo.body')}</p>}
      <ConfirmDialog
        open={pendingImport !== null}
        title={t('app.settings.importPreviewTitle')}
        body={pendingImport && (
          <>
            <p>{t('app.settings.importPreviewCount', { count: pendingImport.anchors.length })}</p>
            <p>{t(copyMode ? 'app.settings.importPreviewCopyBreakdown' : 'app.settings.importPreviewBreakdown', { added: newAnchors, existing: alreadyPresent })}</p>
            {alreadyPresent > 0 && <>
              <label className="confirm__check">
                <input type="checkbox" checked={copyExisting} onChange={(event) => setCopyExisting(event.target.checked)} />
                <span>{t('app.settings.importPreviewCopyOption')}</span>
              </label>
              {copyMode && <p>{t('app.settings.importPreviewCopyDetail')}</p>}
            </>}
            {importConflict && <p>{t(copyMode ? 'app.settings.importPreviewConflictCopies' : 'app.settings.importPreviewConflict')}</p>}
            <p>{t('app.settings.importPreviewScope')}</p>
            <p>{t('app.settings.importPreviewReminders')}</p>
            {pendingImport.kind === 'recovery' && <p>{t('app.settings.importPreviewRecovery', { count: pendingImport.unavailable })}</p>}
            {pendingImport.omittedMedia > 0 && <p>{t('app.settings.importPreviewMedia', { count: pendingImport.omittedMedia })}</p>}
            {storageProblem && <p>{t('app.settings.importPreviewStorage')}</p>}
          </>
        )}
        confirmLabel={t('app.settings.importPreviewConfirm')}
        confirmDisabled={importConflict && !copyMode}
        cancelLabel={t('common.ctaCancel')}
        onCancel={() => { setPendingImport(null); setCopyExisting(false); }}
        onConfirm={() => {
          const parsed = pendingImport;
          if (!parsed) return;
          let toImport = parsed.anchors;
          let copies = 0;
          if (copyMode) {
            try {
              const planned = makeBackupCopies(parsed.anchors, anchors, newId);
              toImport = planned.anchors;
              copies = planned.copied;
            } catch {
              toast.show(t('app.settings.importCopyFailed'), 'err');
              return;
            }
          }
          if (!importAnchors(toImport, 'backup', copyMode)) {
            toast.show(t(copyMode ? 'app.settings.importCopyFailed' : 'app.settings.importPreviewConflict'), 'err');
            return;
          }
          setPendingImport(null);
          setCopyExisting(false);
          const message = copyMode
            ? t('app.settings.backupImportedCopyCounts', { added: newAnchors, copies })
            : t('app.settings.backupImportedCounts', { added: newAnchors, existing: alreadyPresent });
          const omitted = parsed.omittedMedia ? ` ${t('app.settings.backupOmittedCount', { count: parsed.omittedMedia })}` : '';
          toast.show(message + omitted, parsed.omittedMedia || storageProblem ? 'warn' : 'ok');
        }}
      />

      <ConfirmDialog
        open={confirmWipe}
        title={t('app.settings.deleteAll')}
        body={<>
          <p>{t('app.settings.deleteAllConfirm')}</p>
          {timersToWipe > 0 && <>
            <p>{t('app.timer.resetWarning', { count: timersToWipe })}</p>
            <label className="confirm__check">
              <input type="checkbox" checked={currentTimers !== undefined && allowTimerWipe === currentTimers} onChange={(event) => setAllowTimerWipe(event.target.checked ? currentTimers : undefined)} />
              <span>{t('app.timer.resetAnyway')}</span>
            </label>
          </>}
        </>}
        confirmDisabled={timersToWipe > 0 && allowTimerWipe !== currentTimers}
        confirmLabel={t('app.settings.deleteAll')}
        cancelLabel={t('common.ctaCancel')}
        danger
        onCancel={() => { setConfirmWipe(false); setAllowTimerWipe(undefined); }}
        onConfirm={() => {
          const result = clearAllData(allowTimerWipe);
          if (result === 'parking') { setAllowTimerWipe(undefined); toast.show(t('app.timer.resetChanged'), 'warn'); return; }
          setConfirmWipe(false);
          setAllowTimerWipe(undefined);
          // A persistent storage warning describes a possibly partial reset.
        }}
      />
    </>
  );
}
