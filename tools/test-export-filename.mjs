import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportFilename } from '../packages/app/src/platform/exportFilename.ts';

test('exports made at the same time get distinct filesystem-safe names, even with repeated random values', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-25T10:11:12.000Z') });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(bytes) { bytes.fill(0); return bytes; } } });
    const first = exportFilename('wai-export');
    const second = exportFilename('wai-export');
    assert.notEqual(first, second);
    assert.match(first, /^wai-export-2026-11-25T10-11-12-000Z-\d+-[0-9a-f]{32}\.json$/);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    t.mock.method(Math, 'random', () => 0);
    const fallback1 = exportFilename('wai-recovery');
    const fallback2 = exportFilename('wai-recovery');
    assert.notEqual(fallback1, fallback2);
    assert.match(fallback1, /^wai-recovery-[\w-]+\.json$/);
    assert.match(exportFilename('wai-anchor', 'waipack.json'), /\.waipack\.json$/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else delete globalThis.crypto;
  }
});
