import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canAddNote,
  canAddPhoto,
  canAddVoice,
  tArray,
  type Anchor,
  type AnchorCategory,
} from '@wai/shared';
import { useApp, makePhotoRef, makeVoiceRef } from '../store/AppStore';
import { parkingConsent } from '../store/parkingConsent';
import { useT } from '../i18n/useT';
import { isKnownCategory } from './category';
import { Sheet } from '../ui/Sheet';
import { ConfirmDialog } from '../ui/Confirm';
import { useToast } from '../ui/Toast';
import { startVoiceRecording, vibrate, type Recording } from '../platform/native';
import { usePhotoCapture } from '../platform/usePhotoCapture';
import { useVoicePlayback } from '../platform/useVoicePlayback';
import { ReferencePhoto } from '../ui/ReferencePhoto';
import {
  CATEGORY_ICONS,
  Camera,
  Check,
  Crown,
  Cross,
  Mic,
  Play,
  StopMic,
  Trash,
  Copy,
  Share,
  Timer,
  ChevronRight,
} from '../ui/icons';

const CATEGORIES: AnchorCategory[] = ['car', 'tent', 'meeting', 'tool', 'entrance', 'nature', 'other'];

/** Car-park levels, cheapest possible input: one tap. */
const FLOOR_PRESETS = ['−3', '−2', '−1', 'EG', '1', '2', '3'];

interface DraftState {
  name: string;
  category: AnchorCategory;
  note: string;
  zone: string;
  floorLabel: string;
}

const emptyDraft = (): DraftState => ({
  name: '',
  category: 'other',
  note: '',
  zone: '',
  floorLabel: '',
});

/**
 * Combined create + edit sheet. Creating is intentionally frictionless: the
 * anchor already exists (created on tap), this sheet only enriches it – and it
 * can be dismissed at any time without losing the anchor.
 */
export function AnchorEditor({
  anchor,
  mode,
  open,
  onClose,
  onUpgrade,
  onShare,
  onTimer,
}: {
  anchor: Anchor | null;
  mode: 'create' | 'edit';
  open: boolean;
  onClose: () => void;
  onUpgrade: (reason: string) => void;
  onShare: (anchor: Anchor) => void;
  onTimer: (anchor: Anchor) => void;
}) {
  const { t, locale } = useT();
  const {
    plan,
    updateAnchor,
    deleteAnchor,
    addPhoto,
    removePhoto,
    addVoice,
    removeVoice,
    fix,
    toggleFavorite,
    archiveAnchor,
  } = useApp();
  const toast = useToast();
  const [draft, setDraft] = useState<DraftState>(emptyDraft);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [recordBusy, setRecordBusy] = useState(false);
  const recordingRef = useRef<Recording | null>(null);
  const busyRef = useRef(false);
  const recordingGeneration = useRef(0);
  const [recordMs, setRecordMs] = useState(0);
  const voicePlayback = useVoicePlayback(open ? anchor?.id : undefined, () => toast.show(t('app.anchor.voiceUnavailable'), 'warn'));
  const photoCapture = usePhotoCapture(open, anchor?.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [allowTimerDelete, setAllowTimerDelete] = useState<string | undefined>();

  useEffect(() => { setConfirmDelete(false); setAllowTimerDelete(undefined); }, [anchor?.id, open]);

  useEffect(() => {
    if (!anchor) return;
    setDraft({
      name: anchor.name,
      category: anchor.category,
      note: anchor.note ?? '',
      zone: anchor.zone ?? '',
      floorLabel: anchor.floorLabel ?? '',
    });
  }, [anchor?.id, open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing, deleting, switching anchors or unmounting must release an active
  // microphone and invalidate a permission prompt/stop result that resolves late.
  useEffect(() => {
    if (!open || !anchor?.id) return;
    recordingGeneration.current++;
    setRecording(null);
    setRecordMs(0);
    setRecordBusy(false);
    busyRef.current = false;
    return () => {
      recordingGeneration.current++;
      recordingRef.current?.cancel();
      recordingRef.current = null;
      busyRef.current = false;
    };
  }, [open, anchor?.id]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordMs((value) => value + 200), 200);
    return () => window.clearInterval(timer);
  }, [recording]);

  const createdLabel = useMemo(() => {
    if (!anchor) return '';
    return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(anchor.createdAt));
  }, [anchor, locale]);

  if (!anchor) return null;

  const persist = (patch: Partial<Anchor>): Anchor | null => updateAnchor(anchor.id, patch);

  /**
   * Writes the current draft to the store. Returns the anchor that *is* stored
   * afterwards (the committed one, or the fallback we just created) so callers
   * can chain an action such as share or timer without reopening a sheet.
   */
  const commit = (close = true): Anchor | null => {
    const saved = persist({
      name: draft.name.trim(),
      category: draft.category,
      note: draft.note.trim() || undefined,
      zone: draft.zone.trim() || undefined,
      floorLabel: draft.floorLabel.trim() || undefined,
    });
    if (close) {
      void vibrate('tap');
      onClose();
    }
    return saved ?? anchor;
  };

  const onAddPhoto = async (source: 'camera' | 'gallery') => {
    const check = canAddPhoto(anchor, plan);
    const noteCheck = canAddNote(anchor, plan, 'photo');
    if (!noteCheck.allowed) {
      onUpgrade(t('app.pro.mediaBanner'));
      return;
    }
    if (!check.allowed) {
      onUpgrade(t('app.pro.mediaBanner'));
      return;
    }
    const captured = await photoCapture.take(source);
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
  };

  const onToggleRecording = async () => {
    if (busyRef.current) return;
    const current = recordingRef.current;
    if (!current) {
      const check = canAddVoice(anchor, plan);
      if (!check.allowed) {
        onUpgrade(t('app.pro.voiceBanner'));
        return;
      }
    }
    const generation = recordingGeneration.current;
    busyRef.current = true;
    setRecordBusy(true);
    try {
      if (current) {
        const result = await current.stop();
        if (generation !== recordingGeneration.current) return;
        recordingRef.current = null;
        setRecording(null);
        setRecordMs(0);
        if (result) {
          if (!addVoice(anchor.id, makeVoiceRef(result.stored, result.durationMs, result.mime))) {
            toast.show(t('app.anchor.mediaAttachFailed'), 'warn');
          } else {
            toast.show(t('app.anchor.mediaAttachRequested'), 'info');
          }
        } else {
          toast.show(t('app.errors.mic'), 'err');
        }
      } else {
        const started = await startVoiceRecording();
        if (generation !== recordingGeneration.current) {
          started?.cancel();
          return;
        }
        if (!started) {
          toast.show(t('app.errors.mic'), 'err');
          return;
        }
        recordingRef.current = started;
        setRecordMs(0);
        setRecording(started);
      }
    } catch {
      if (generation === recordingGeneration.current) {
        recordingRef.current?.cancel();
        recordingRef.current = null;
        setRecording(null);
        toast.show(t('app.errors.mic'), 'err');
      }
    } finally {
      if (generation === recordingGeneration.current) {
        busyRef.current = false;
        setRecordBusy(false);
      }
    }
  };


  return (
    <Sheet
      open={open}
      onClose={() => commit(true)}
      title={mode === 'create' ? t('app.anchor.newAnchor') : t('app.anchor.edit')}
      closeLabel={t('common.ctaClose')}
      footer={
        <>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              const target = commit(true);
              if (target) onShare(target);
            }}
            aria-label={t('app.anchor.share')}
          >
            <Share size={15} /> {t('app.anchor.share')}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              const target = commit(true);
              if (target) onTimer(target);
            }}
            aria-label={t('app.timer.title')}
          >
            <Timer size={15} /> {t('app.timer.title')}
          </button>
          <button type="button" className="btn btn--primary" onClick={() => commit(true)}>
            <Check size={16} /> {mode === 'create' ? t('app.anchor.save') : t('common.ctaSave')}
          </button>
        </>
      }
    >
      <p className="muted">
        {t('app.anchor.parkedAt')}: {createdLabel}
        {typeof anchor.altitude === 'number' && ` · ${t('app.anchor.altitude')} ${Math.round(anchor.altitude)} m`}
        {typeof anchor.accuracy === 'number' && ` · ±${Math.round(anchor.accuracy)} m`}
      </p>

      {anchor.source === 'device-coarse' && <p className="muted">{t('app.permissions.coarseAnchor')}</p>}
      {anchor.source === 'import' && anchor.accuracy === undefined && <p className="muted">{t('app.permissions.sharedAccuracyUnknown')}</p>}

      <label className="field">
        <span className="field__label">{t('app.anchor.name')}</span>
        <input
          className="field__input"
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          placeholder={t('app.anchor.namePlaceholder')}
          maxLength={80}
        />
      </label>

      <div className="field">
        <span className="field__label">{t('app.anchor.category')}</span>
        {!isKnownCategory(draft.category) && <p className="muted">{t('app.anchor.unknownCategoryEditor')}</p>}
        <div className="category-grid">
          {CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICONS[category];
            return (
              <button
                key={category}
                type="button"
                className={`category-btn ${draft.category === category ? 'is-active' : ''}`}
                onClick={() => setDraft({ ...draft, category })}
                aria-pressed={draft.category === category}
              >
                <Icon size={17} />
                {t(`app.anchor.categories.${category}`)}
              </button>
            );
          })}
        </div>
      </div>

      <label className="field">
        <span className="field__label">
          {t('app.anchor.note')}
          {plan === 'free' && <span className="muted"> · {t('common.free')}</span>}
        </span>
        <textarea
          className="field__textarea"
          /**
           * `rows` statt einer Mindesthöhe: das Feld war 76 px hoch, also Platz für
           * drei Zeilen, und ein einzeiliger Satz stand darin wie in einem leeren
           * Kasten. Zwei Zeilen reichen, wachsen kann es beim Tippen.
           */
          rows={2}
          value={draft.note}
          onChange={(event) => setDraft({ ...draft, note: event.target.value })}
          placeholder={t('app.anchor.notePlaceholder')}
          maxLength={2000}
        />
      </label>

      {/* Level note: users can record a level explicitly; in a car
          park "Ebene 3" is the one fact people actually remember. Presets make
          it one tap instead of typing a minus sign on a phone keyboard. */}
      <div className="field">
        <span className="field__label">{t('app.anchor.floorLabel')}</span>
        <div className="chips chips--wrap">
          {FLOOR_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`chip ${draft.floorLabel === preset ? 'is-active' : ''}`}
              onClick={() => setDraft({ ...draft, floorLabel: draft.floorLabel === preset ? '' : preset })}
              aria-pressed={draft.floorLabel === preset}
            >
              {preset}
            </button>
          ))}
        </div>
        <input
          className="field__input"
          value={draft.floorLabel}
          onChange={(event) => setDraft({ ...draft, floorLabel: event.target.value })}
          placeholder={t('app.anchor.floorPlaceholder')}
          maxLength={24}
        />
        <span className="field__help">{t('app.anchor.floorHelp')}</span>
      </div>

      <div className="field">
        <span className="field__label">
          {t('app.anchor.zone')}
        </span>
        <input
          className="field__input"
          value={draft.zone}
          onChange={(event) => setDraft({ ...draft, zone: event.target.value })}
          placeholder={t('app.anchor.zonePlaceholder')}
          maxLength={200}
        />
      </div>

      <div className="field">
        <span className="field__label">{t('app.anchor.photo')}</span>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn--sm" disabled={photoCapture.busy} onClick={() => void onAddPhoto('camera')}>
            <Camera size={15} /> {t('app.anchor.takePhoto')}
          </button>
          <button type="button" className="btn btn--sm" disabled={photoCapture.busy} onClick={() => void onAddPhoto('gallery')}>
            {t('app.anchor.pickPhoto')}
          </button>
          {plan === 'free' && <span className="mini-badge mini-badge--pro">PRO ∞</span>}
        </div>
        {photoCapture.busy && <p role="status" className="muted">{t('app.anchor.photoPending')}</p>}
        {anchor.photos.length > 0 && (
          <div className="photo-strip" style={{ marginTop: 8 }}>
            {anchor.photos.map((photo) => (
              <div key={photo.id} style={{ position: 'relative', flex: 'none' }}>
                <ReferencePhoto file={photo.file} alt={t('app.find.photoRef')} />
                <button
                  type="button"
                  className="icon-btn"
                  style={{ position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 8 }}
                  onClick={() => removePhoto(anchor.id, photo.id)}
                  aria-label={t('app.anchor.removePhoto')}
                >
                  <Cross size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <span className="field__label">
          {t('app.anchor.voice')} {plan === 'free' && <span className="mini-badge mini-badge--pro">PRO</span>}
        </span>
        <div className="row">
          <button
            type="button"
            className={`btn btn--sm ${recording ? 'btn--danger' : ''}`}
            disabled={recordBusy}
            onClick={() => void onToggleRecording()}
          >
            {recording ? <StopMic size={15} /> : <Mic size={15} />}
            {recordBusy ? t('common.loading') : recording ? t('app.anchor.stopVoice') : t('app.anchor.recordVoice')}
          </button>
          {recording && (
            <span className="mono" style={{ color: 'var(--danger)' }}>
              {t('app.anchor.voiceSeconds', { seconds: Math.round(recordMs / 1000) })}
            </span>
          )}
        </div>
        <p className="muted">{t('app.anchor.voiceCloseNote')}</p>
        {(anchor.photos.length > 0 || anchor.voices.length > 0) && <p className="muted">{t('app.anchor.mediaRemovalNote')}</p>}
        {anchor.voices.length > 0 && (
          <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            {anchor.voices.map((voice) => (
              <div key={voice.id} className="row" style={{ justifyContent: 'space-between' }}>
                <button type="button" className="btn btn--xs" onClick={() => voicePlayback.play(voice.file, voice.id)}>
                  <Play size={12} /> {voicePlayback.playing === voice.id ? t('app.anchor.playing') : `${Math.round(voice.durationMs / 1000)}s`}
                </button>
                <button type="button" className="icon-btn" onClick={() => removeVoice(anchor.id, voice.id)} aria-label={t('app.anchor.removeVoice')}>
                  <Trash size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {mode === 'edit' && (
        <>
          <hr className="divider" />
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              className={`btn btn--sm ${anchor.favorite ? 'btn--primary' : ''}`}
              aria-pressed={anchor.favorite}
              onClick={() => {
                // Pro-Funktion: der Stern ist kein toter Knopf, sondern öffnet Pro.
                if (!toggleFavorite(anchor.id).ok) {
                  onUpgrade(t('app.pro.listFavorite'));
                  return;
                }
                void vibrate('tap');
              }}
            >
              ★ {t('app.anchor.favorite')}
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                /**
                 * Archivieren ist ebenfalls Pro. Vorher stand daneben ein Knopf,
                 * der im Free-Tarif wirkungslos blieb – jetzt erklärt er sich.
                 */
                if (plan !== 'pro') {
                  onUpgrade(t('app.pro.listArchive'));
                  return;
                }
                archiveAnchor(anchor.id, !anchor.archived);
                onClose();
              }}
            >
              {t('app.anchor.archive')}
            </button>
            <button type="button" className="btn btn--sm btn--danger" onClick={() => { setAllowTimerDelete(undefined); setConfirmDelete(true); }}>
              <Trash size={14} /> {t('app.anchor.delete')}
            </button>
          </div>
          {typeof fix?.lat === 'number' && (
            <button
              type="button"
              className="btn btn--xs"
              onClick={() => {
                const text = `${anchor.name || t('app.anchor.untitled')}: ${anchor.lat.toFixed(6)}, ${anchor.lng.toFixed(6)}`;
                void navigator.clipboard?.writeText(text);
                toast.show(t('common.copiedToClipboard'), 'ok');
              }}
            >
              <Copy size={12} /> {anchor.lat.toFixed(5)}, {anchor.lng.toFixed(5)}
            </button>
          )}
        </>
      )}

      {plan === 'free' && (
        <div className="banner banner--info">
          <Crown size={15} />
          <div className="banner__body">
            <span>{t('app.pro.mediaBanner')}</span>
            <button type="button" className="btn btn--xs" style={{ justifySelf: 'start' }} onClick={() => onUpgrade(t('app.pro.mediaBanner'))}>
              {/**
                * Hier stand „Wallets & Anleitung" – ein Knopf, der nach einer
                * Anleitung für Krypto klingt, aber das Pro-Sheet öffnet. Im
                * Anker-Editor will man wissen, was Pro hier freischaltet, nicht
                * wie man in SOL zahlt. Der Knopf heißt jetzt, was er tut.
                */}
              {t('app.pro.what')} <ChevronRight size={12} />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={t('app.anchor.delete')}
        body={<>
          <p>{t('app.anchor.deleteConfirm')}</p>
          {anchor.parking && <>
            <p>{t('app.timer.deleteWarning')}</p>
            <button type="button" className="btn btn--sm" onClick={() => {
              setConfirmDelete(false);
              setAllowTimerDelete(undefined);
              const target = commit(true);
              if (target) onTimer(target);
            }}>{t('app.timer.openForStop')}</button>
            <label className="confirm__check">
              <input type="checkbox" checked={parkingConsent(anchor) !== undefined && allowTimerDelete === parkingConsent(anchor)} onChange={(event) => setAllowTimerDelete(event.target.checked ? parkingConsent(anchor) : undefined)} />
              <span>{t('app.timer.deleteAnyway')}</span>
            </label>
          </>}
        </>}
        confirmDisabled={Boolean(anchor.parking) && allowTimerDelete !== parkingConsent(anchor)}
        confirmLabel={t('app.anchor.delete')}
        cancelLabel={t('common.ctaCancel')}
        danger
        onCancel={() => { setConfirmDelete(false); setAllowTimerDelete(undefined); }}
        onConfirm={() => {
          const result = deleteAnchor(anchor.id, allowTimerDelete);
          if (result === 'parking') { setAllowTimerDelete(undefined); toast.show(t('app.timer.deleteWarning'), 'warn'); return; }
          setConfirmDelete(false);
          setAllowTimerDelete(undefined);
          if (result === 'deleted') onClose();
        }}
      />
    </Sheet>
  );
}
