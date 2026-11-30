import { useEffect, useRef, useState } from 'react';
import { capturePhoto, type CapturedPhoto } from './native';

/** A result belongs only to the still-open sheet and anchor that requested it. */
export function usePhotoCapture(open: boolean, anchorId: string | undefined) {
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    generation.current++;
    setBusy(false);
    return () => {
      generation.current++;
      active.current?.abort();
      active.current = null;
    };
  }, [open, anchorId]);

  const take = async (source: 'camera' | 'gallery'): Promise<CapturedPhoto | null | undefined> => {
    if (!open || !anchorId || active.current) return undefined;
    const token = generation.current;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const result = await capturePhoto(source, controller.signal);
      if (controller.signal.aborted || generation.current !== token) return undefined;
      return result;
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  };
  return { busy, take };
}
