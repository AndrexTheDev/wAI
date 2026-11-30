/** Issuer-side checks before touching a private key or writing a token file. */
export function validateIssuedPayload(payload) {
  const stamp = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!payload || payload.p !== 'wai' || !['pro', 'pro-plus'].includes(payload.plan)) return 'Invalid product or plan.';
  // IDs are also used as filenames; reject path separators and special names.
  if (typeof payload.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(payload.id)) return 'ID must contain 1–64 letters, digits, hyphens or underscores.';
  if (!stamp(payload.iat)) return 'Invalid issue timestamp.';
  if (payload.exp !== undefined && (!stamp(payload.exp) || payload.exp <= payload.iat || payload.exp > 8_640_000_000_000)) return 'Expiry must be a valid date after issue time.';
  if (payload.seats !== undefined && (!Number.isSafeInteger(payload.seats) || payload.seats < 1)) return 'Seats must be a positive whole number.';
  if (['sub', 'via'].some(key => payload[key] !== undefined && typeof payload[key] !== 'string')) return 'Invalid buyer or channel.';
  return null;
}
