import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isTopModal, registerModal } from './modalStack';
import { Cross } from './icons';

/**
 * In-app confirmation instead of `window.confirm`.
 *
 * The native dialog was the only English text in a German app (the WebView
 * renders the system wording), it ignores the theme, and on Android it looks
 * like a crash prompt. This one is bilingual, focus-trapped and cancel-first.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const titleId = `confirm-${useId()}`;
  // Live sensor updates re-render parents frequently; keep the focus trap
  // mounted while using the latest callback instead of refocusing on each tick.
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open || !layerRef.current || !panelRef.current) return;
    const layer = layerRef.current;
    const panel = panelRef.current;
    const unregister = registerModal(layer, panel, () => onCancelRef.current());
    // Focus the cancel action, but never steal focus from a newer dialog.
    const timer = window.setTimeout(() => {
      if (isTopModal(layer)) panel.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, 40);
    return () => { window.clearTimeout(timer); unregister(); };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal-layer" ref={layerRef}>
      <div className="sheet-backdrop sheet-backdrop--solid" onClick={() => { if (isTopModal(layerRef.current)) onCancelRef.current(); }} aria-hidden="true" />
      <div className="confirm" role="alertdialog" aria-modal="true" ref={panelRef} aria-labelledby={titleId} tabIndex={-1}>
        <div className="confirm__head">
          <h2 id={titleId} className="confirm__title">
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label={cancelLabel} data-autofocus>
            <Cross size={16} />
          </button>
        </div>
        {body && <div className="confirm__body" tabIndex={0}>{body}</div>}
        <div className="confirm__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel} data-autofocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
            disabled={confirmDisabled}
            onClick={() => { if (isTopModal(layerRef.current)) onConfirm(); }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
