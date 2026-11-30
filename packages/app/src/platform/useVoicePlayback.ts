import { useEffect, useRef, useState } from 'react';
import { mediaSource } from './mediaSource';

/** Only one voice per view; late errors from a stopped or replaced clip are inert. */
export function useVoicePlayback(scope: string | undefined, onFailure: () => void) {
  const active = useRef<HTMLAudioElement | null>(null);
  const failure = useRef(onFailure);
  failure.current = onFailure;
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    setPlaying(null);
    return () => {
      const audio = active.current;
      active.current = null;
      if (audio) { audio.onended = null; audio.onerror = null; audio.pause(); }
    };
  }, [scope]);

  const play = (file: string, id: string) => {
    const previous = active.current;
    active.current = null;
    if (previous) { previous.onended = null; previous.onerror = null; previous.pause(); }
    setPlaying(null);
    const source = mediaSource(file, 'audio');
    if (!source || !scope) { failure.current(); return; }
    try {
      const audio = new Audio(source);
      active.current = audio;
      setPlaying(id);
      const failed = () => {
        if (active.current !== audio) return;
        active.current = null;
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        setPlaying(null);
        failure.current();
      };
      audio.onended = () => {
        if (active.current !== audio) return;
        active.current = null;
        setPlaying(null);
      };
      audio.onerror = failed;
      try { void Promise.resolve(audio.play()).catch(failed); } catch { failed(); }
    } catch {
      active.current = null;
      setPlaying(null);
      failure.current();
    }
  };
  return { play, playing };
}
