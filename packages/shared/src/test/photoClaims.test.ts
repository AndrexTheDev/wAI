import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { de } from '../i18n/de.ts';
import { en } from '../i18n/en.ts';

test('photo-direction copy does not imply that a legacy heading proves capture direction', () => {
  const listing = JSON.parse(readFileSync(new URL('../../../../store/listing.json', import.meta.url), 'utf8')) as {
    locales: Record<string, { fullDescription: string }>;
  };
  assert.match(de.app.find.photoDirectionUnknown, /nicht verlässlich bekannt/);
  assert.match(de.app.find.photoDirectionUnknown, /nicht für Drehanweisungen/);
  assert.match(en.app.find.photoDirectionUnknown, /not reliably known/);
  assert.match(en.app.find.photoDirectionUnknown, /not used for turn instructions/);
  assert.match(listing.locales['de-DE'].fullDescription, /Aufnahmerichtung ist nicht verlässlich bekannt/);
  assert.match(listing.locales['en-US'].fullDescription, /photo direction is not reliably known/i);
  assert.doesNotMatch(listing.locales['de-DE'].fullDescription, /Foto-Abgleich mit Blickrichtung/i);
  assert.doesNotMatch(listing.locales['en-US'].fullDescription, /photo matching with view direction/i);
});
