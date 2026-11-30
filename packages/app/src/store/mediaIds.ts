/** Allocate an ID without reusing existing or already-queued media IDs.
 * A bounded number of attempts avoids hanging if the random source is broken. */
export function reserveMediaId(existing: readonly string[], reserved: Set<string>, createId: () => string): string | null {
  const unavailable = new Set(existing);
  try {
    for (let attempt = 0; attempt < 32; attempt++) {
      const id = createId();
      if (typeof id !== 'string' || !id.length || id.length > 256 || unavailable.has(id) || reserved.has(id)) continue;
      reserved.add(id);
      return id;
    }
  } catch {
    // A failed random source must not turn the whole app or media store invalid.
  }
  return null;
}
