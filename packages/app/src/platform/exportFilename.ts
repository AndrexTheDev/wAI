/**
 * Keep separate exports separate, including multiple saves on the same day.
 * Random suffixes make collisions unlikely across views and app restarts;
 * they are not an atomic create-if-absent guarantee or a security feature.
 */
let sequence = 0;
export function exportFilename(prefix: string, extension = 'json'): string {
  sequence += 1;
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  let random: string;
  try {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    random = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    random = Math.random().toString(36).slice(2) || '0';
  }
  return `${prefix}-${time}-${sequence}-${random}.${extension}`;
}
