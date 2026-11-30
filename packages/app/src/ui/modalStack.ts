/**
 * One stack for sheets and confirmation dialogs. Layers live directly under
 * body so a nested dialog is not clipped or made inert with its parent.
 */
interface ModalEntry {
  layer: HTMLElement;
  panel: HTMLElement;
  close: () => void;
  previous: HTMLElement | null;
}
interface SavedAttributes {
  inert: boolean;
  ariaHidden: string | null;
  blocked: string | null;
}

const stack: ModalEntry[] = [];
const saved = new Map<HTMLElement, SavedAttributes>();
const subscribers = new Set<() => void>();
const top = () => stack[stack.length - 1];

export function modalTarget(): HTMLElement | null { return top()?.panel ?? null; }
export function subscribeModals(listener: () => void): () => void {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function isTopModal(layer: HTMLElement | null): boolean { return !!layer && top()?.layer === layer; }

/** Back/Escape should cancel only the currently active layer, never confirm it. */
export function closeTopModal(): boolean {
  const active = top();
  if (!active) return false;
  active.close();
  return true;
}

function restore(node: HTMLElement, state: SavedAttributes): void {
  if (state.inert) node.setAttribute('inert', ''); else node.removeAttribute('inert');
  if (state.ariaHidden === null) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', state.ariaHidden);
  if (state.blocked === null) node.removeAttribute('data-wai-modal-blocked'); else node.setAttribute('data-wai-modal-blocked', state.blocked);
}

function syncLayers(): void {
  const active = top();
  if (!active) {
    for (const [node, state] of saved) restore(node, state);
    saved.clear();
    return;
  }
  stack.forEach((entry, index) => { entry.layer.style.zIndex = String(100 + index * 2); });
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement) || ['SCRIPT', 'STYLE', 'LINK'].includes(child.tagName)) continue;
    if (!saved.has(child)) saved.set(child, {
      inert: child.hasAttribute('inert'),
      ariaHidden: child.getAttribute('aria-hidden'),
      blocked: child.getAttribute('data-wai-modal-blocked'),
    });
    if (child === active.layer) {
      restore(child, saved.get(child)!);
    } else {
      child.setAttribute('inert', '');
      child.setAttribute('aria-hidden', 'true');
      child.setAttribute('data-wai-modal-blocked', '');
    }
  }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function focusable(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((node) => {
    const style = window.getComputedStyle(node);
    return node.getClientRects().length > 0 && style.visibility !== 'hidden' && !node.closest('[inert]');
  });
}
function focusPanel(entry: ModalEntry): void {
  const target = focusable(entry.panel)[0] ?? entry.panel;
  target.focus({ preventScroll: true });
}

function onKey(event: KeyboardEvent): void {
  const active = top();
  if (!active || event.defaultPrevented) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeTopModal();
    return;
  }
  if (event.key !== 'Tab') return;
  const nodes = focusable(active.panel);
  if (!nodes.length) {
    event.preventDefault();
    active.panel.focus({ preventScroll: true });
    return;
  }
  const focused = document.activeElement;
  if (!nodes.includes(focused as HTMLElement)) {
    event.preventDefault();
    (event.shiftKey ? nodes[nodes.length - 1] : nodes[0]).focus({ preventScroll: true });
  } else if (event.shiftKey && focused === nodes[0]) {
    event.preventDefault();
    nodes[nodes.length - 1].focus({ preventScroll: true });
  } else if (!event.shiftKey && focused === nodes[nodes.length - 1]) {
    event.preventDefault();
    nodes[0].focus({ preventScroll: true });
  }
}

function onFocus(event: FocusEvent): void {
  const active = top();
  if (active && event.target instanceof Node && !active.panel.contains(event.target)) focusPanel(active);
}

/** Register once on open; cleanup restores the prior top and its focus. */
export function registerModal(layer: HTMLElement, panel: HTMLElement, close: () => void): () => void {
  const entry: ModalEntry = {
    layer, panel, close,
    previous: document.activeElement instanceof HTMLElement ? document.activeElement : null,
  };
  if (stack.length === 0) {
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
  }
  stack.push(entry);
  // Move focus before hiding the old layer from assistive technology.
  panel.focus({ preventScroll: true });
  syncLayers();
  subscribers.forEach((listener) => listener());

  return () => {
    const index = stack.indexOf(entry);
    if (index < 0) return;
    const wasTop = index === stack.length - 1;
    stack.splice(index, 1);
    // If a parent disappears while a child is open (e.g. delete closes both),
    // return to the parent's opener rather than an element about to be removed.
    for (const child of stack.slice(index)) {
      if (child.previous && entry.panel.contains(child.previous)) child.previous = entry.previous;
    }
    syncLayers();
    if (!stack.length) {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    }
    subscribers.forEach((listener) => listener());
    if (!wasTop) return;
    const active = top();
    if (entry.previous?.isConnected && (!active || active.panel.contains(entry.previous)) && !entry.previous.closest('[inert]')) {
      entry.previous.focus({ preventScroll: true });
    } else if (active && !active.panel.contains(document.activeElement)) {
      focusPanel(active);
    }
    if (!active) {
      // The opener can be removed by the action that closed the dialog. Wait
      // for React's DOM commit, then provide a stable, logical fallback.
      window.setTimeout(() => {
        if (top()) return;
        const focused = document.activeElement;
        if (focused && focused !== document.body && focused.isConnected) return;
        document.querySelector<HTMLElement>('.tabbar [aria-current="page"]')?.focus({ preventScroll: true });
      }, 0);
    }
  };
}
