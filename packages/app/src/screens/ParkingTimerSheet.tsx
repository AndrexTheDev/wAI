import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDuration, formatTime, parkingStatus, type Anchor } from '@wai/shared';
import { useApp, makePhotoRef } from '../store/AppStore';
import { useT } from '../i18n/useT';
import { useToast } from '../ui/Toast';
import { Sheet } from '../ui/Sheet';
import { cancelParkingReminder, scheduleParkingReminder, vibrate } from '../platform/native';
import { parkingNotificationCollision } from '../platform/parkingIds';
import { usePhotoCapture } from '../platform/usePhotoCapture';
import { ReferencePhoto } from '../ui/ReferencePhoto';
import { Camera, Check, Crown, Timer, Trash } from '../ui/icons';

const PRESETS = [30, 60, 90, 120, 180, 240];

/**
 * Parking timer: counts the standing time of an anchor and schedules a local
 * (offline) notification. Pro-only per the pricing table.
 */
export function ParkingTimerSheet({
  anchor,
  open,
  onClose,
  onUpgrade,
}: {
  anchor: Anchor | null;
  open: boolean;
  onClose: () => void;
  onUpgrade: (reason: string) => void;
}) {
  const { t, locale } = useT();
  const { plan, setParking, addPhoto, anchors } = useApp();
  const toast = useToast();
  const photoCapture = usePhotoCapture(open, anchor?.id);
  const [minutes, setMinutes] = useState(120);
  const [now, setNow] = useState(Date.now());
  /** Second, earlier reminder – the one that actually saves you from a ticket. */
  const [earlyReminder, setEarlyReminder] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!open || !anchor?.id) return;
    generation.current++;
    return () => { generation.current++; };
  }, [open, anchor?.id]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  const status = useMemo(() => (anchor ? parkingStatus(anchor, now) : null), [anchor, now]);

  if (!anchor) return null;

  const start = async () => {
    if (busyRef.current) return;
    if (plan !== 'pro') {
      onUpgrade(t('app.timer.proOnly'));
      return;
    }
    if (parkingNotificationCollision(anchor.id, anchors.map((item) => item.id))) {
      toast.show(t('app.timer.idConflict'), 'warn');
      return;
    }
    const run = generation.current;
    const current = () => mounted.current && generation.current === run;
    const id = anchor.id;
    const remindAt = Date.now() + minutes * 60000;
    const parking = {
      startedAt: anchor.parking?.startedAt ?? anchor.createdAt,
      limitMinutes: minutes,
      remindAt,
      reminderState: 'idle' as const,
    };
    busyRef.current = true;
    setBusy(true);
    try {
      // A previous attempt can leave one or both notifications behind.
      if (!await cancelParkingReminder(id, [0, 1])) {
        toast.show(t('app.timer.cancelUnconfirmed'), 'warn');
        return;
      }
      if (!current()) return;
      // Keep the visible countdown even if notification permission is denied.
      setParking(id, parking);
      const name = anchor.name || t('app.anchor.untitled');
      const scheduled = await scheduleParkingReminder(
        id,
        t('app.timer.notificationTitle'),
        t('app.timer.notificationBody', { name, time: formatTime(remindAt, locale) }),
        new Date(remindAt),
      );
      if (!current()) {
        // A system request might finish after the sheet is closed. Cancel again
        // after it finishes, not just while the request is in flight.
        if (!await cancelParkingReminder(id, [0, 1])) toast.show(t('app.timer.cancelUnconfirmed'), 'warn');
        return;
      }
      if (!scheduled) {
        const cancelled = await cancelParkingReminder(id, [0, 1]);
        toast.show(t(cancelled ? 'app.errors.notification' : 'app.timer.cancelUnconfirmed'), 'warn');
        if (current()) onClose();
        return;
      }
      let earlyOk = true;
      let earlyCancelOk = true;
      if (earlyReminder && minutes > 12) {
        earlyOk = await scheduleParkingReminder(
          id, t('app.timer.earlyTitle'), t('app.timer.earlyBody', { name, time: formatTime(remindAt, locale) }), new Date(remindAt - 10 * 60000), 1,
        );
        if (!earlyOk) earlyCancelOk = await cancelParkingReminder(id, [1]);
      }
      if (!current()) {
        if (!await cancelParkingReminder(id, [0, 1])) toast.show(t('app.timer.cancelUnconfirmed'), 'warn');
        return;
      }
      setParking(id, { ...parking, reminderState: 'scheduled' });
      toast.show(
        !earlyCancelOk ? t('app.timer.cancelUnconfirmed')
          : !earlyOk ? t('app.timer.earlyUnconfirmed')
            : t('app.timer.requestAccepted', { time: formatTime(remindAt, locale) }),
        !earlyCancelOk || !earlyOk ? 'warn' : 'info',
      );
      onClose();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const stop = async () => {
    if (busyRef.current) return;
    if (parkingNotificationCollision(anchor.id, anchors.map((item) => item.id))) {
      toast.show(t('app.timer.idConflict'), 'warn');
      return;
    }
    const run = generation.current;
    busyRef.current = true;
    setBusy(true);
    try {
      const cancelled = await cancelParkingReminder(anchor.id, [0, 1]);
      if (!cancelled) {
        toast.show(t('app.timer.cancelUnconfirmed'), 'warn');
        return;
      }
      setParking(anchor.id, undefined);
      toast.show(t('app.timer.stoppedNotice'), 'info');
      if (mounted.current && generation.current === run) onClose();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('app.timer.title')}
      closeLabel={t('common.ctaClose')}
      footer={
        <>
          {anchor.parking && (
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void stop()}>
              <Trash size={15} /> {t('app.timer.stop')}
            </button>
          )}
          {plan === 'pro' ? (
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void start()}>
              <Check size={15} /> {t('app.timer.start')}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={() => onUpgrade(t('app.timer.proOnly'))}>
              <Crown size={15} /> {t('common.ctaPro')}
            </button>
          )}
        </>
      }
    >
      {busy && <p className="muted" role="status">{t('app.timer.requestPending')}</p>}
      <p className="muted">{t('app.timer.deliveryNote')}</p>
      {anchor.parking?.reminderState === 'idle' && <p className="muted">{t('app.timer.noConfirmedReminder')}</p>}
      <div className="tiles">
        <div className="tile">
          <span className="tile__label">
            <Timer size={11} /> {t('app.anchor.parkedFor', { duration: '' }).replace('{duration}', '').trim()}
          </span>
          <span className="tile__value tile__value--mint">
            {status ? formatDuration(status.elapsed, locale) : '—'}
          </span>
        </div>
        <div className="tile">
          <span className="tile__label">{t('app.timer.remaining')}</span>
          <span className={`tile__value ${status?.overdue ? 'tile__value--amber' : ''}`}>
            {status?.remaining !== undefined
              ? status.overdue
                ? `+${formatDuration(Math.abs(status.remaining), locale)}`
                : formatDuration(status.remaining, locale)
              : '—'}
          </span>
        </div>
      </div>

      <div className="field">
        <span className="field__label">{t('app.timer.minutes')}</span>
        <div className="chips">
          {PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`chip ${minutes === preset ? 'is-active' : ''}`}
              disabled={busy}
              onClick={() => setMinutes(preset)}
            >
              {preset >= 60 ? `${preset / 60} h` : `${preset} min`}
            </button>
          ))}
        </div>
        <input
          className="field__input"
          type="number"
          disabled={busy}
          min={5}
          max={1440}
          value={minutes}
          onChange={(event) => setMinutes(Math.max(5, Math.min(1440, Number(event.target.value) || 5)))}
          aria-label={t('app.timer.minutes')}
        />
        <span className="field__help">
          {t('app.timer.reminderAt', { time: formatTime(Date.now() + minutes * 60000, locale) })}
        </span>
        <div className="row row--between" style={{ marginTop: 10 }}>
          <div>
            <div className="setting-row__label">{t('app.timer.remind10')}</div>
            <div className="setting-row__sub">
              {minutes > 12
                ? t('app.timer.earlyAt', { time: formatTime(Date.now() + (minutes - 10) * 60000, locale) })
                : t('app.timer.earlyTooShort')}
            </div>
          </div>
          <button
            type="button"
            className={`switch setting-row__control ${earlyReminder ? 'is-on' : ''}`}
            role="switch"
            disabled={busy}
            aria-checked={earlyReminder}
            onClick={() => setEarlyReminder((value) => !value)}
            aria-label={t('app.timer.remind10')}
            data-skip-autofocus
          />
        </div>
      </div>

      {/* The ticket: the thing you never find when a warden is standing there. */}
      <div className="card">
        <div className="card__head">
          <span className="card__title">
            <Camera size={14} /> {t('app.timer.ticketTitle')}
          </span>
        </div>
        <p className="muted">{t('app.timer.ticketHint')}</p>
        {anchor.photos.length > 0 && (
          <div className="photo-strip" style={{ marginTop: 8 }}>
            {anchor.photos.map((photo) => (
              <ReferencePhoto key={photo.id} file={photo.file} alt={t('app.timer.ticketTitle')} />
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn--sm btn--block"
          style={{ marginTop: 8 }}
          disabled={photoCapture.busy}
          onClick={async () => {
            const captured = await photoCapture.take('camera');
            if (captured === undefined) return;
            if (!captured) {
              toast.show(t('app.errors.camera'), 'err');
              return;
            }
            if (!addPhoto(anchor.id, makePhotoRef(captured.stored))) {
              toast.show(t('app.anchor.mediaAttachFailed'), 'warn');
              return;
            }
            void vibrate('tap');
            toast.show(t('app.timer.ticketSaved'), 'ok');
          }}
        >
          <Camera size={14} /> {t('app.anchor.takePhoto')}
        </button>
        {photoCapture.busy && <p role="status" className="muted">{t('app.anchor.photoPending')}</p>}
      </div>

      {plan !== 'pro' && (
        <div className="banner">
          <Crown size={15} />
          <div className="banner__body">{t('app.timer.proOnly')}</div>
        </div>
      )}
    </Sheet>
  );
}
