import { useEffect, useRef, useState, type RefObject } from 'react';
import { tArray } from '@wai/shared';
import { useApp } from '../store/AppStore';
import { useT } from '../i18n/useT';
import { getLocationPermission } from '../platform/native';
import { Anchor, Camera, Compass, ChevronRight, Shield } from '../ui/icons';

const SLIDE_ICONS = [Anchor, Camera, Compass];

export function Onboarding({ onDone, backRef }: { onDone: () => void; backRef: RefObject<(() => boolean) | null> }) {
  const { t, locale } = useT();
  const { updateSettings, setLocale, requestPermissions } = useApp();
  const [step, setStep] = useState(0);
  const [asking, setAsking] = useState(false);
  const [locationStatus, setLocationStatus] = useState<Awaited<ReturnType<typeof getLocationPermission>> | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);
  const slides = tArray<{ title: string; body: string }>(locale, 'app.onboarding.slides');

  useEffect(() => {
    const back = () => {
      // Do not navigate away while permission requests are in flight.
      if (asking) return true;
      if (step === 0) return false;
      setStep((current) => Math.max(0, current - 1));
      return true;
    };
    backRef.current = back;
    return () => { if (backRef.current === back) backRef.current = null; };
  }, [asking, step, backRef]);

  const finish = () => {
    request.current?.abort();
    request.current = null;
    updateSettings({ onboardingDone: true });
    onDone();
  };

  const grantPermissions = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLocationStatus(null);
    setAsking(true);
    try {
      await requestPermissions(controller.signal);
      if (controller.signal.aborted) return;
      const state = await getLocationPermission();
      if (!controller.signal.aborted) setLocationStatus(state);
    } catch {
      if (!controller.signal.aborted) setLocationStatus('unavailable');
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setAsking(false);
      }
    }
  };

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: 'minmax(min-content, 1fr) auto',
        height: '100dvh',
        overflowY: 'auto',
        maxWidth: 560,
        marginInline: 'auto',
        padding: 'calc(18px + env(safe-area-inset-top, 0px)) 20px calc(20px + env(safe-area-inset-bottom, 0px))',
        gap: 18,
      }}
    >
      <div style={{ display: 'grid', alignContent: 'center', gap: 18 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="topbar__mark">
            <Anchor size={17} />
          </span>
          <div>
            <div style={{ fontWeight: 800, letterSpacing: '-0.02em' }}>{t('app.onboarding.welcome')}</div>
            <div className="muted">{t('app.onboarding.subtitle')}</div>
          </div>
          <div className="segmented" style={{ marginLeft: 'auto', width: 122 }}>
            <button type="button" className={locale === 'de' ? 'is-active' : ''} onClick={() => setLocale('de')}>
              DE
            </button>
            <button type="button" className={locale === 'en' ? 'is-active' : ''} onClick={() => setLocale('en')}>
              EN
            </button>
          </div>
        </div>

        {step < slides.length ? (
          <div style={{ display: 'grid', gap: 14 }}>
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 64,
                height: 64,
                borderRadius: 20,
                background: 'var(--grad-soft)',
                border: '1px solid rgba(110,231,183,0.3)',
                color: 'var(--mint)',
              }}
            >
              {(() => {
                const Icon = SLIDE_ICONS[step] ?? Anchor;
                return <Icon size={30} />;
              })()}
            </span>
            <h1 style={{ fontSize: 26 }}>{slides[step].title}</h1>
            <p style={{ color: 'var(--text-2)', fontSize: 14.5, lineHeight: 1.6 }}>{slides[step].body}</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 64,
                height: 64,
                borderRadius: 20,
                background: 'var(--grad-soft)',
                border: '1px solid rgba(110,231,183,0.3)',
                color: 'var(--mint)',
              }}
            >
              <Shield size={30} />
            </span>
            <h1 style={{ fontSize: 24 }}>{t('app.onboarding.permissionTitle')}</h1>
            <p style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: 1.6 }}>{t('app.onboarding.permissionBody')}</p>
            <div className="card" aria-live="polite" style={{ display: 'grid', gap: 6 }}>
              <strong>{t('app.onboarding.locationStatusTitle')}</strong>
              <span className="muted">
                {asking ? t('app.onboarding.locationChecking')
                  : locationStatus === null ? t('app.onboarding.locationUnchecked')
                  : locationStatus === 'precise' ? t('app.onboarding.locationPrecise')
                  : locationStatus === 'approximate' ? t('app.onboarding.locationApproximate')
                  : locationStatus === 'denied' ? t('app.onboarding.locationDenied')
                  : locationStatus === 'prompt' ? t('app.onboarding.locationPrompt')
                  : locationStatus === 'demo' ? t('app.onboarding.locationDemo')
                  : t('app.onboarding.locationUnavailable')}
              </span>
              <span className="muted">{t('app.onboarding.locationCaveat')}</span>
            </div>
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
          {[...slides, { title: 'perm' }].map((_, index) => (
            <span
              key={index}
              style={{
                width: index === step ? 20 : 6,
                height: 6,
                borderRadius: 3,
                background: index === step ? 'var(--mint)' : 'var(--surface-2)',
                transition: 'width 200ms',
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className="btn btn--primary btn--block"
          onClick={() => {
            if (step < slides.length) setStep(step + 1);
            else void grantPermissions();
          }}
          disabled={asking}
        >
          {step < slides.length ? t('common.ctaNext') : asking ? t('common.loading') : t('app.onboarding.permissionAllow')}
          <ChevronRight size={15} />
        </button>
        <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
          {step < slides.length && (
            <button type="button" className="btn btn--xs" onClick={() => void finish()}>
              {t('app.onboarding.skip')}
            </button>
          )}
          {step === slides.length && (
            <button type="button" className="btn btn--xs" onClick={() => void finish()}>
              {locationStatus === null ? t('app.onboarding.permissionLater') : t('app.onboarding.permissionContinue')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
