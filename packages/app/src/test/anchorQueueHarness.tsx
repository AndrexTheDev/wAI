/** Dev-server-only fixture for synchronous and concurrent store request ordering. */
import { StrictMode, Suspense, startTransition, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProvider, useApp } from '../store/AppStore';

let gate: { promise: Promise<void>; resolve: () => void } | null = null;
function Harness() {
  const app = useApp();
  useEffect(() => {
    const host = window as unknown as {
      storeHarness: typeof app;
      harnessTransition: typeof startTransition;
      blockImport: () => void;
      releaseImport: () => void;
    };
    host.storeHarness = app;
    host.harnessTransition = startTransition;
    host.blockImport = () => {
      let resolve = () => {};
      const promise = new Promise<void>((done) => { resolve = done; });
      gate = { promise, resolve };
    };
    host.releaseImport = () => { const previous = gate; gate = null; previous?.resolve(); };
    document.documentElement.dataset.harnessReady = app.fix ? 'yes' : 'waiting';
  }, [app]);
  if (gate && app.anchors.some((anchor) => anchor.id === 'blocked-import')) {
    // Test-only signal that this render was attempted but has not committed.
    document.documentElement.dataset.importSuspended = 'yes';
    throw gate.promise;
  }
  return <span id="count">{app.anchors.length}</span>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><Suspense fallback={<span>Suspended</span>}><Harness /></Suspense></AppProvider></StrictMode>);
