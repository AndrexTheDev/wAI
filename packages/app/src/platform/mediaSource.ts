import { Capacitor } from '@capacitor/core';

type MediaKind = 'image' | 'audio';

/**
 * Stored values remain untouched. Only inline media and native file URIs are
 * displayed; never turn an arbitrary saved URL into a browser network request.
 * Native file paths must be converted to Capacitor's same-origin file server.
 */
export function resolveMediaSource(file: string, kind: MediaKind, native: boolean, baseUrl: string, convert: (file: string) => string): string | null {
  if (new RegExp(`^data:${kind}/[a-z0-9.+-]+(?:;[^,\\s]*)?,`, 'i').test(file)) return file;
  if (!native || !file.startsWith('file:///') || /[\u0000-\u001f\\]/.test(file)) return null;
  try {
    const input = new URL(file);
    if (input.protocol !== 'file:' || input.hostname || input.search || input.hash) return null;
    const base = new URL(baseUrl);
    const converted = new URL(convert(file), base);
    if (converted.origin !== base.origin || !converted.pathname.startsWith('/_capacitor_file_/') || converted.search || converted.hash) return null;
    return converted.href;
  } catch {
    return null;
  }
}

export function mediaSource(file: string, kind: MediaKind): string | null {
  const native = Capacitor.isNativePlatform();
  // Inline data does not need a window during server rendering.
  const base = typeof window === 'undefined' ? 'https://localhost/' : window.location.href;
  return resolveMediaSource(file, kind, native, base, (value) => Capacitor.convertFileSrc(value));
}
