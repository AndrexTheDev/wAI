/** Dev-server-only fixture: the actual shell with direct access to queued actions. */
import { StrictMode, startTransition, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProvider, useApp } from '../store/AppStore';
import { AppShell } from '../screens/AppShell';
import { ToastProvider } from '../ui/Toast';
import '../styles/app.css';
function Harness() {
  const app = useApp();
  useEffect(() => {
    (window as unknown as { storeHarness: typeof app }).storeHarness = app;
    (window as unknown as { harnessTransition: typeof startTransition }).harnessTransition = startTransition;
    document.documentElement.dataset.harnessReady = app.fix ? 'yes' : 'waiting';
  }, [app]);
  return <AppShell />;
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><ToastProvider><Harness /></ToastProvider></AppProvider></StrictMode>);
