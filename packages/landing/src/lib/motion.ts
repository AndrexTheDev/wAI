/** Read at the time of each action: OS preferences may change while open. */
export function navigationScrollBehavior(): ScrollBehavior {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
