/** Serialize hardware changes while allowing an off request to invalidate an
 * unfinished on request. Cancellation cannot force an OS/plugin promise to
 * settle; the adapter must release any late-arriving browser stream itself. */
export type TorchResult = 'ok' | 'failed' | 'superseded';
export function createTorchController(
  apply: (on: boolean, current: () => boolean) => Promise<boolean>,
  interrupt: () => void,
): (on: boolean) => Promise<TorchResult> {
  let revision = 0;
  let queue: Promise<void> = Promise.resolve();
  return (on) => {
    const requested = ++revision;
    const current = () => requested === revision;
    if (!on) {
      try { interrupt(); } catch { /* queued off will still be attempted */ }
    }
    const operation: Promise<TorchResult> = queue.then(async () => {
      if (!current()) return 'superseded';
      try {
        const ok = await apply(on, current);
        if (!current()) return 'superseded';
        return ok ? 'ok' : 'failed';
      } catch {
        return current() ? 'failed' : 'superseded';
      }
    });
    queue = operation.then(() => undefined);
    return operation;
  };
}
