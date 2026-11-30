/** Local storage with explicit failure reporting and a volatile fallback. */
export interface RecoverySnapshot { entries: { key: string; raw: string }[]; unavailable: number }

export interface KVStore {
  get<T>(key: string, fallback: T, valid?: (value: unknown) => boolean): T;
  /** False means this value is not known to be stored durably. */
  set<T>(key: string, value: T): boolean;
  remove(key: string): boolean;
  keys(): string[];
  size(): number;
  clearAll(): boolean;
  /** True while storage is volatile, a write failed, or a value could not be read. */
  hasProblem(): boolean;
  /** A tracked value was changed by a different app instance. */
  hasConflict(): boolean;
  /** Recheck tracked values on cross-document storage events. */
  observeExternalChange(key: string | null): void;
  /** Read blocked values without parsing, changing or unlocking them. */
  recoverySnapshot(): RecoverySnapshot;
  subscribe(listener: () => void): () => void;
}

const PREFIX = 'wai.v1.';

class MemoryStore implements KVStore {
  private map = new Map<string, string>();
  get<T>(key: string, fallback: T): T {
    const raw = this.map.get(PREFIX + key);
    if (raw == null) return fallback;
    try { return JSON.parse(raw) as T; } catch { return fallback; }
  }
  set<T>(key: string, value: T): boolean {
    try { this.map.set(PREFIX + key, JSON.stringify(value)); } catch { /* remains volatile */ }
    return false;
  }
  remove(key: string): boolean { this.map.delete(PREFIX + key); return false; }
  keys(): string[] { return [...this.map.keys()].map((key) => key.slice(PREFIX.length)); }
  size(): number {
    let total = 0;
    for (const [key, value] of this.map) total += key.length + value.length;
    return total * 2;
  }
  clearAll(): boolean { return false; }
  hasProblem(): boolean { return true; }
  hasConflict(): boolean { return false; }
  observeExternalChange(): void {}
  recoverySnapshot(): RecoverySnapshot { return { entries: [], unavailable: 0 }; }
  subscribe(): () => void { return () => {}; }
}

class BrowserStore implements KVStore {
  private failed = new Set<string>();
  /** Failed reads are never overwritten by an automatic fallback write. */
  private blocked = new Set<string>();
  private listeners = new Set<() => void>();
  private expected = new Map<string, string | null>();
  private conflicts = new Set<string>();
  constructor(private storage: Storage) {}

  private update(key: string, failed: boolean): void {
    const previous = this.hasProblem();
    if (failed) this.failed.add(key); else this.failed.delete(key);
    if (previous !== this.hasProblem()) this.listeners.forEach((listener) => listener());
  }
  hasProblem(): boolean { return this.failed.size > 0; }
  hasConflict(): boolean { return this.conflicts.size > 0; }

  private blockConflict(key: string): void {
    const wasConflict = this.hasConflict();
    const wasProblem = this.hasProblem();
    this.blocked.add(key);
    this.conflicts.add(key);
    this.failed.add(key);
    if (!wasConflict || !wasProblem) this.listeners.forEach((listener) => listener());
  }

  observeExternalChange(fullKey: string | null): void {
    const keys = fullKey === null
      ? [...this.expected.keys()]
      : fullKey.startsWith(PREFIX) ? [fullKey.slice(PREFIX.length)] : [];
    for (const key of keys) {
      if (!this.expected.has(key) || this.blocked.has(key)) continue;
      try {
        // Read the current value, not the event payload: queued events may be stale.
        if (this.storage.getItem(PREFIX + key) !== this.expected.get(key)) this.blockConflict(key);
      } catch {
        this.blocked.add(key);
        this.update(key, true);
      }
    }
  }
  recoverySnapshot(): RecoverySnapshot {
    const entries: RecoverySnapshot['entries'] = [];
    let unavailable = 0;
    for (const key of this.blocked) {
      try {
        const raw = this.storage.getItem(PREFIX + key);
        if (raw === null) unavailable++; else entries.push({ key, raw });
      } catch { unavailable++; }
    }
    return { entries, unavailable };
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  get<T>(key: string, fallback: T, valid?: (value: unknown) => boolean): T {
    try {
      const raw = this.storage.getItem(PREFIX + key);
      if (this.expected.has(key) && raw !== this.expected.get(key)) this.blockConflict(key);
      else if (!this.expected.has(key)) this.expected.set(key, raw);
      if (raw == null) return fallback;
      const value: unknown = JSON.parse(raw);
      if (valid && !valid(value)) throw new Error('invalid stored value');
      return value as T;
    } catch {
      this.blocked.add(key);
      this.update(key, true);
      return fallback;
    }
  }
  set<T>(key: string, value: T): boolean {
    if (this.blocked.has(key)) return false;
    let actual: string | null;
    try {
      actual = this.storage.getItem(PREFIX + key);
    } catch {
      // If we cannot compare, writing would risk destroying an unknown value.
      this.blocked.add(key);
      this.update(key, true);
      return false;
    }
    try {
      const next = JSON.stringify(value);
      if (!this.expected.has(key)) {
        // Do not overwrite a value that this instance never read.
        if (actual !== null && actual !== next) { this.blockConflict(key); return false; }
        this.expected.set(key, actual);
      }
      if (actual !== this.expected.get(key)) { this.blockConflict(key); return false; }
      this.storage.setItem(PREFIX + key, next);
      this.expected.set(key, next);
      this.update(key, false);
      return true;
    } catch {
      this.update(key, true);
      return false;
    }
  }
  private mayRemove(key: string): boolean {
    if (this.conflicts.has(key)) return false;
    try {
      const actual = this.storage.getItem(PREFIX + key);
      if (this.expected.has(key) && actual !== this.expected.get(key)) {
        this.blockConflict(key);
        return false;
      }
      return true;
    } catch {
      this.blocked.add(key);
      this.update(key, true);
      return false;
    }
  }
  remove(key: string): boolean {
    if (!this.mayRemove(key)) return false;
    try {
      this.storage.removeItem(PREFIX + key);
      const wasConflict = this.hasConflict();
      this.blocked.delete(key);
      this.conflicts.delete(key);
      this.expected.set(key, null);
      this.update(key, false);
      if (wasConflict && !this.hasConflict() && this.hasProblem()) this.listeners.forEach((listener) => listener());
      return true;
    } catch {
      this.update(key, true);
      return false;
    }
  }
  keys(): string[] {
    try {
      const out: string[] = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key?.startsWith(PREFIX)) out.push(key.slice(PREFIX.length));
      }
      this.update('$enumeration', false);
      return out;
    } catch {
      this.update('$enumeration', true);
      return [];
    }
  }
  size(): number {
    try {
      let total = 0;
      for (const key of this.keys()) {
        const raw = this.storage.getItem(PREFIX + key) ?? '';
        total += (PREFIX.length + key.length + raw.length) * 2;
      }
      this.update('$size', false);
      return total;
    } catch {
      this.update('$size', true);
      return 0;
    }
  }
  clearAll(): boolean {
    const keys = this.keys();
    if (this.failed.has('$enumeration')) return false;
    // Try every key, but report partial deletion rather than claiming success.
    let ok = true;
    const knownKeys = new Set([...keys, ...this.expected.keys(), ...[...this.failed].filter((key) => !key.startsWith('$'))]);
    // First check every tracked value so a known conflict never causes a partial wipe.
    for (const key of knownKeys) if (!this.mayRemove(key)) ok = false;
    if (!ok || this.hasConflict()) return false;
    for (const key of knownKeys) if (!this.remove(key)) ok = false;
    return ok;
  }
}

/** Avoid a write probe: a full store can still contain readable user data. */
export function createStore(storage: Storage | null): KVStore {
  return storage ? new BrowserStore(storage) : new MemoryStore();
}

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

const localStorageInstance = browserStorage();
export const storage = createStore(localStorageInstance);
if (localStorageInstance && typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.storageArea === localStorageInstance) storage.observeExternalChange(event.key);
  });
}

export const STORAGE_KEYS = {
  anchors: 'anchors',
  settings: 'settings',
  license: 'license',
  onboarding: 'onboarding',
} as const;
