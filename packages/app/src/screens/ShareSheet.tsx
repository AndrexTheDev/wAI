import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  anchorToShare,
  buildShareLink,
  encodeSharePayload,
  decodeSharePayload,
  PRODUCT,
  type Anchor,
} from '@wai/shared';
import { useApp } from '../store/AppStore';
import { anchorFromShareCode } from '../store/shareImport';
import { isKnownCategory } from './category';
import { useT } from '../i18n/useT';
import { useToast } from '../ui/Toast';
import { Sheet } from '../ui/Sheet';
import { saveExportFile, shareText } from '../platform/native';
import { exportFilename } from '../platform/exportFilename';
import { Camera, Check, Copy, Crown, Download, QrIcon, Share } from '../ui/icons';

/**
 * Sharing a compact code, a QR link, or a separate Pro JSON export. The file
 * can contain embedded media but does not include native files or support import.
 */
const SITE = import.meta.env.VITE_WEBSITE_URL ?? PRODUCT.website;

export function ShareSheet({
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
  const { t } = useT();
  const { plan, importSharedAnchor } = useApp();
  const toast = useToast();
  const [includeNote, setIncludeNote] = useState(true);
  const [importCode, setImportCode] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [qrState, setQrState] = useState<'loading' | 'ready' | 'error'>('loading');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const code = useMemo(() => (anchor ? encodeSharePayload(anchorToShare(anchor, includeNote)) : ''), [anchor, includeNote]);
  // Reject an unusable or silently truncated export instead of showing a code
  // that the recipient cannot import unchanged.
  const validCode = useMemo(() => {
    if (!anchor || !isKnownCategory(anchor.category) || decodeSharePayload(code)?.a.cat !== anchor.category) return false;
    return anchor.name.length <= 120 && (!includeNote || ((anchor.note?.length ?? 0) <= 2000 && (anchor.zone?.length ?? 0) <= 200));
  }, [anchor, code, includeNote]);
  /**
   * A share link is a normal https URL with the code in the fragment — the
   * fragment is not sent in the HTTP request. Recipients, messengers and
   * browser extensions can still read it; it is not encrypted.
   */
  const shareLink = useMemo(() => (code ? buildShareLink(code, SITE) : ''), [code]);

  useEffect(() => {
    if (!showQr || !canvasRef.current || !code || !validCode) return;
    let cancelled = false;
    const canvas = canvasRef.current;
    const temporary = document.createElement('canvas');
    setQrState('loading');
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    void QRCode.toCanvas(temporary, shareLink || code, {
      width: 340,
      margin: 1,
      errorCorrectionLevel: 'L',
      color: { dark: '#07101c', light: '#ffffff' },
    }).then(() => {
      if (cancelled) return;
      canvas.width = temporary.width;
      canvas.height = temporary.height;
      canvas.getContext('2d')?.drawImage(temporary, 0, 0);
      setQrState('ready');
    }).catch(() => { if (!cancelled) setQrState('error'); });
    return () => { cancelled = true; };
  }, [showQr, shareLink, code, validCode]);

  if (!anchor) return null;


  const shareAsFile = async () => {
    if (plan !== 'pro') {
      onUpgrade(t('app.anchor.mediaPackUnavailable'));
      return;
    }
    const pack = {
      app: 'wAI',
      format: 'waipack',
      version: 1,
      exportedAt: new Date().toISOString(),
      code,
      anchor: {
        ...anchor,
        note: includeNote ? anchor.note : undefined,
        zone: includeNote ? anchor.zone : undefined,
        // File paths are private to the originating device and are not media.
        photos: anchor.photos.filter((photo) => photo.file.startsWith('data:')),
        voices: anchor.voices.filter((voice) => voice.file.startsWith('data:')),
      },
    };
    const prefix = `wai-${(anchor.name || 'anchor').replace(/[^\w-]+/g, '_').slice(0, 30)}`;
    const filename = exportFilename(prefix, 'waipack.json');
    const path = await saveExportFile(filename, JSON.stringify(pack, null, 2));
    toast.show(path ? t('app.share.fileSaved', { path }) : t('app.errors.generic'), path ? 'ok' : 'err');
  };

  const doImport = () => {
    const anchor = anchorFromShareCode(importCode);
    if (!anchor) {
      toast.show(t('app.share.invalid'), 'err');
      return;
    }
    if (!importSharedAnchor(anchor)) {
      toast.show(t('app.share.idUnavailable'), 'err');
      return;
    }
    setImportCode('');
    toast.show(t('app.share.imported'), 'ok');
    onClose();
  };

  /**
   * A share link is a normal https URL with the code in the fragment — the
   * fragment is not sent in the HTTP request; the recipient and intermediaries
   * that receive the full link can still read the data.
   */
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      toast.show(t('common.copiedToClipboard'), 'ok');
    } catch {
      toast.show(t('app.errors.generic'), 'err');
    }
  };

  const shareAsLink = async () => {
    const title = anchor.name || t('app.anchor.untitled');
    const coords = `${anchor.lat.toFixed(5)}, ${anchor.lng.toFixed(5)}`;
    const text = `${title} · ${coords}\n${shareLink}`;
    const result = await shareText(text, title);
    if (result === 'copied') toast.show(t('common.copiedToClipboard'), 'ok');
    if (result === 'failed') toast.show(t('app.errors.share'), 'err');
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('app.share.title')}
      closeLabel={t('common.ctaClose')}
      footer={
        <>
          <button type="button" className="btn btn--ghost" disabled={!validCode} onClick={() => setShowQr((value) => !value)}>
            <QrIcon size={15} /> {t('app.share.asQr')}
          </button>
          <button type="button" className="btn btn--primary" disabled={!validCode} onClick={() => void shareAsLink()}>
            <Share size={15} /> {t('app.share.asLink')}
          </button>
        </>
      }
    >
      <p className="muted">{t('app.share.subtitle')}</p>
      <p className="muted">{t('app.share.codeContents')}</p>
      {!validCode && <p role="alert" className="banner banner--warn">{t(isKnownCategory(anchor.category) ? 'app.share.codeTooLong' : 'app.share.unknownCategory')}</p>}

      <div className="card">
        <div className="row row--between">
          <span className="field__label">{t('app.share.asText')}</span>
          {/**
            * Der Schalter stand ohne sichtbare Beschriftung neben der
            * Überschrift „Als Text" – man musste raten, was er schaltet, und die
            * Erklärung erschien erst unter dem Code. Jetzt steht sie daneben,
            * der Zustand ist ablesbar, und die Zeile darunter wiederholt ihn
            * nicht mehr.
            */}
          <button
            type="button"
            className="share__toggle"
            role="switch"
            aria-checked={includeNote}
            onClick={() => setIncludeNote((value) => !value)}
          >
            <span className="switch" aria-hidden="true" data-on={includeNote ? '1' : '0'} />
            <span>
              {includeNote ? t('app.anchor.shareFull') : t('app.anchor.sharePositionOnly')}
            </span>
          </button>
        </div>
        {/*
          Der Code ist ein Schlüssel, kein Lesetext: er stand als vierzeiliger
          Zeichensalat mitten im Bild (Store-Screenshot 05) und drängte die
          eigentliche Aussage – „Kein Server beteiligt" – an den Rand. Deshalb:
          gekürzt, in einer Zeile, mit Kopierknopf. Der vollständige Code bleibt
          über „Kopieren" und den Link zugänglich.
        */}
        <code className="share__code mono" title={validCode ? code : undefined}>
          {validCode ? `${code.slice(0, 18)}…${code.slice(-6)}` : '—'}
        </code>
        <div className="row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn--xs"
            disabled={!validCode}
            onClick={() => {
              void (async () => {
                try {
                  if (!navigator.clipboard) throw new Error('clipboard unavailable');
                  await navigator.clipboard.writeText(code);
                  toast.show(t('common.copiedToClipboard'), 'ok');
                } catch { toast.show(t('app.errors.generic'), 'err'); }
              })();
            }}
          >
            <Copy size={12} /> {t('common.ctaCopy')}
          </button>
          <span className="muted">{t('app.share.codeHint')}</span>
        </div>
      </div>

      <div className="card">
        <div className="row row--between">
          <span className="field__label">{t('app.share.asLink')}</span>
        </div>
        <code className="share__code mono" title={validCode ? shareLink : undefined}>
          {validCode ? `${shareLink.slice(0, 34)}…${shareLink.slice(-8)}` : '—'}
        </code>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn btn--xs" disabled={!validCode} onClick={() => void copyLink()}>
            <Copy size={12} /> {t('app.share.copyLink')}
          </button>
          <span className="muted">{t('app.share.linkHint')}</span>
        </div>
      </div>

      {showQr && validCode && (
        <div className="card" style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
          <div className="qr-frame" style={{ display: qrState === 'ready' ? undefined : 'none' }}>
            <canvas key={code} ref={canvasRef} />
          </div>
          {qrState === 'error' ? <p role="alert">{t('app.share.qrError')}</p> : <p className="muted">{t('app.share.qrHint')}</p>}
        </div>
      )}

      <button type="button" className="btn btn--block" disabled={!validCode} onClick={() => void shareAsFile()}>
        <Download size={15} /> {t('app.share.asFile')} {plan === 'pro' ? '' : <Crown size={12} />}
      </button>
      <p className="muted">{t('app.share.mediaProNote')}</p>

      <hr className="divider" />

      <label className="field">
        <span className="field__label">{t('app.share.importTitle')}</span>
        <textarea
          className="field__textarea mono"
          value={importCode}
          onChange={(event) => setImportCode(event.target.value)}
          placeholder="WAIX1.…"
          spellCheck={false}
        />
        <span className="field__help">{t('app.share.importBody')}</span>
      </label>
      <button type="button" className="btn btn--sm" disabled={!importCode.trim()} onClick={doImport}>
        <Check size={14} /> {t('app.share.importCta')}
      </button>
    </Sheet>
  );
}
