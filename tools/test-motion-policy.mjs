import assert from 'node:assert/strict';
import test from 'node:test';
import { navigationScrollBehavior } from '../packages/landing/src/lib/motion.ts';

test('scroll preference is read on every action and safely falls back outside a browser', () => {
  assert.equal(navigationScrollBehavior(), 'smooth');
  let reduced = false;
  globalThis.window = { matchMedia: (query) => {
    assert.equal(query, '(prefers-reduced-motion: reduce)');
    return { matches: reduced };
  } };
  try {
    assert.equal(navigationScrollBehavior(), 'smooth');
    reduced = true;
    assert.equal(navigationScrollBehavior(), 'auto');
    globalThis.window = {};
    assert.equal(navigationScrollBehavior(), 'smooth');
  } finally { delete globalThis.window; }
});
