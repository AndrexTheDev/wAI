import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import { useToast } from '../ui/Toast';
import { setTorch } from './native';

/** Own the flashlight only while its control is visible and foregrounded. */
export function useTorch(enabled = true) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const onRef = useRef(false);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const { t } = useT();
  const toast = useToast();
  // Avoid restarting the ownership effect on language or parent rerenders.
  const reportRef = useRef((off: boolean) => {});
  reportRef.current = (off) => toast.show(t(off ? 'app.errors.torchOff' : 'app.errors.torch'), 'warn');

  useEffect(() => {
    if (!enabled) {
      onRef.current = false;
      busyRef.current = false;
      setOn(false);
      setBusy(false);
      return;
    }
    let disposed = false;
    const turnOff = () => {
      if (!onRef.current && !busyRef.current) return;
      const request = ++generation.current;
      busyRef.current = true;
      if (!disposed) setBusy(true);
      void setTorch(false).then((result) => {
        if (result === 'failed') reportRef.current(true);
        if (disposed || request !== generation.current) return;
        busyRef.current = false;
        setBusy(false);
        if (result === 'ok') {
          onRef.current = false;
          setOn(false);
        }
      });
    };
    const visibility = () => { if (document.hidden) turnOff(); };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', visibility);
      turnOff();
    };
  }, [enabled]);

  const toggle = async () => {
    if (!enabled || busyRef.current || document.hidden) return;
    const next = !onRef.current;
    const request = ++generation.current;
    busyRef.current = true;
    setBusy(true);
    const result = await setTorch(next);
    if (request !== generation.current) return;
    busyRef.current = false;
    setBusy(false);
    if (result === 'failed') {
      reportRef.current(!next);
    } else if (result === 'ok') {
      onRef.current = next;
      setOn(next);
    }
  };
  return { on, busy, toggle };
}
