/** Stable 31-bit ID used by the existing Android notification format. Hashes
 * are not unique; collisions must be detected before replacing/cancelling. */
export function parkingNotificationId(anchorId: string, slot: number): number {
  const key = `${anchorId}#${slot}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 1) % 2147483647;
}

export function parkingNotificationCollision(anchorId: string, otherIds: readonly string[]): boolean {
  const own = [parkingNotificationId(anchorId, 0), parkingNotificationId(anchorId, 1)];
  if (own[0] === own[1]) return true;
  return otherIds.some((other) => other !== anchorId &&
    [parkingNotificationId(other, 0), parkingNotificationId(other, 1)].some((id) => own.includes(id)));
}
