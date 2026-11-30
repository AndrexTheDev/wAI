import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isTopModal, registerModal } from './modalStack';
import { Cross } from './icons';

/**
 * Bottom sheet used for every modal flow (new anchor, edit, share, Pro, …).
 * Handles Escape, backdrop click, body scroll lock and focus restore.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  labelledBy,
  closeLabel = 'Schließen',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  labelledBy?: string;
  /** Screenreader-Label des Schließen-Knopfs – war fest auf Englisch. */
  closeLabel?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const generatedTitleId = useId();
  const titleId = labelledBy ?? `sheet-${generatedTitleId}`;
  // The parent may create a new callback on every render. Keep the latest
  // callback without reopening the focus trap or resetting the user's focus.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /**
   * Markiert den Körper, solange ein Sheet offen ist.
   *
   * Der Toast sitzt fest über der Tab-Leiste – im offenen Editor liegt dort
   * aber die Fußzeile des Sheets. Die Meldung „Anker gesetzt · Rückgängig"
   * verdeckte damit genau die Knöpfe, die sie betrifft: „Rückgängig" war nicht
   * antippbar. Mit dieser Markierung wandert der Toast über den Sheet-Fuß
   * (Regel `body[data-sheet-open] .toast-wrap`). Zähler statt Flag, weil zwei Sheets
   * gleichzeitig offen sein können (Editor + Bestätigung).
   */
  useEffect(() => {
    if (!open) return;
    const root = document.body;
    const count = Number(root.dataset.sheetOpen ?? '0') + 1;
    root.dataset.sheetOpen = String(count);
    /**
     * Die Fußzeile ist unterschiedlich hoch: 69 px, sobald alle Knöpfe in eine
     * Zeile passen, 113 px wenn die Hauptaktion umbricht (schmale Telefone).
     * Deshalb wird sie gemessen statt geraten.
     */
    const panel = panelRef.current;
    const footer = panel?.querySelector<HTMLElement>('.sheet__foot');
    const observer = footer ? new ResizeObserver(() => panel?.style.setProperty('--sheet-foot-h', `${Math.round(footer.getBoundingClientRect().height)}px`)) : null;
    if (footer && observer) {
      panel?.style.setProperty('--sheet-foot-h', `${Math.round(footer.getBoundingClientRect().height)}px`);
      observer.observe(footer);
    }
    return () => {
      observer?.disconnect();
      panel?.style.removeProperty('--sheet-foot-h');
      const left = Number(root.dataset.sheetOpen ?? '1') - 1;
      if (left <= 0) delete root.dataset.sheetOpen;
      else root.dataset.sheetOpen = String(left);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !layerRef.current || !panelRef.current) return;
    const layer = layerRef.current;
    const panel = panelRef.current;
    const unregister = registerModal(layer, panel, () => onCloseRef.current());
    // Start at the top of long content, rather than scrolling to a control.
    panel.scrollTo?.({ top: 0 });
    const body = panel.querySelector<HTMLElement>('.sheet__body');
    if (body) {
      body.scrollTop = 0;
      body.setAttribute('tabindex', '-1');
      body.focus({ preventScroll: true });
    }
    const timer = window.setTimeout(() => {
      if (!isTopModal(layer) || (body && document.activeElement === body)) return;
      panel.querySelector<HTMLElement>('input, textarea, select, button:not([data-skip-autofocus]):not(.chip)')?.focus({ preventScroll: true });
    }, 60);
    return () => {
      window.clearTimeout(timer);
      unregister();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="modal-layer" ref={layerRef}>
      <div className="sheet-backdrop" onClick={() => { if (isTopModal(layerRef.current)) onCloseRef.current(); }} aria-hidden="true" />
      <div
        ref={panelRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="sheet__grab" />
        <header className="sheet__head">
          <h2 className="sheet__title" id={titleId}>
            {title}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => { if (isTopModal(layerRef.current)) onCloseRef.current(); }}
            aria-label={closeLabel}
            data-skip-autofocus
            style={{ marginLeft: 'auto' }}
          >
            <Cross size={17} />
          </button>
        </header>
        <div className="sheet__body">{children}</div>
        {footer && <footer className="sheet__foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
