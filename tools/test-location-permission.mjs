import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLocationPermission } from '../packages/app/src/platform/locationPermission.ts';

test('combined and coarse permission aliases are classified independently', () => {
  for (const [location, coarseLocation, expected] of [
    ['granted', 'granted', 'precise'], ['granted', 'denied', 'precise'],
    ['denied', 'granted', 'approximate'], ['prompt', 'granted', 'approximate'],
    ['prompt-with-rationale', 'granted', 'approximate'],
    ['denied', 'denied', 'denied'], ['denied', undefined, 'denied'],
    ['prompt', 'prompt', 'prompt'], ['prompt-with-rationale', 'prompt', 'prompt'],
    ['denied', 'prompt', 'prompt'], ['prompt', 'denied', 'prompt'],
  ]) assert.equal(classifyLocationPermission({ location, coarseLocation }), expected, `${location}/${coarseLocation}`);
});
