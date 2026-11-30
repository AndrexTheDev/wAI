import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { modalTarget, subscribeModals } from './modalStack';
import { Check, Cross, Info } from './icons';

type ToastKind = 'ok' | 'warn' | 'err' | 'info';

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  expiresAt: number;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  show: (message: string, kind?: ToastKind, action?: ToastItem['action']) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS: Record<ToastKind, typeof Check> = { ok: Check, warn: Info, err: Cross, info: Info };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const target = useSyncExternalStore(subscribeModals, modalTarget, () => null);
  const counter = useRef(0);

  const show = useCallback((message: string, kind: ToastKind = 'ok', action?: ToastItem['action']) => {
    const id = ++counter.current;
    const expiresAt = Date.now() + (action ? 5200 : 2800);
    setItems((prev) => [...prev.slice(-2), { id, message, kind, action, expiresAt }]);
  }, []);

  // Effects may be mounted, cleaned up and mounted again in StrictMode.
  // Re-create timers from each item's deadline so cleanup cannot strand a toast.
  useEffect(() => {
    const timers = items.map((item) => window.setTimeout(
      () => setItems((prev) => prev.filter((entry) => entry.id !== item.id)),
      Math.max(0, item.expiresAt - Date.now()),
    ));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [items]);

  // Keep notifications and any undo action inside the active modal so they
  // remain reachable while the page and lower dialogs are inert.
  const toasts = (
    <div className="toast-wrap" role="status" aria-live="polite">
        {items.map((item) => {
          const Icon = ICONS[item.kind];
          return (
            <div key={item.id} className={`toast-item toast-item--${item.kind}`}>
              <Icon size={15} />
              <span style={{ flex: 1 }}>{item.message}</span>
              {item.action && (
                <button
                  type="button"
                  className="btn btn--xs"
                  onClick={() => {
                    item.action?.onClick();
                    setItems((prev) => prev.filter((x) => x.id !== item.id));
                  }}
                >
                  {item.action.label}
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {target ? createPortal(toasts, target) : toasts}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
