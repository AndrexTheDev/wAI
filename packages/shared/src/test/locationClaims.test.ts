import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { de } from '../i18n/de.ts';
import { en } from '../i18n/en.ts';

const listing = JSON.parse(readFileSync(new URL('../../../../store/listing.json', import.meta.url), 'utf8')) as {
  locales: Record<string, { shortDescription: string; fullDescription: string }>;
};

test('location fallback claims disclose the prerequisites and limits in both languages', () => {
  const deFaq = de.landing.faq.items[1].a;
  const enFaq = en.landing.faq.items[1].a;
  for (const [text, rules] of [
    [deFaq, [/Standort/i, /60 Sekunden/i, /Kompass/i, /Schritt/i, /keine verlässliche Fehlermarge/i]],
    [enFaq, [/position/i, /60 seconds/i, /heading/i, /step/i, /no reliable error margin/i]],
    [de.app.help.sensorsBody, [/Standort/i, /60 Sekunden/i, /Schritt/i, /keine verlässliche Fehlermarge/i]],
    [en.app.help.sensorsBody, [/position/i, /60 seconds/i, /step/i, /no reliable error margin/i]],
    [listing.locales['de-DE'].fullDescription, [/Standort/i, /60 Sekunden/i, /Kompass/i, /keine verlässliche Fehlermarge/i]],
    [listing.locales['en-US'].fullDescription, [/position/i, /60 seconds/i, /heading/i, /no reliable error margin/i]],
  ] as const) for (const rule of rules) assert.match(text, rule);
});

test('critical copy does not promise sensor-only positioning or guaranteed GPS-free guidance', () => {
  const german = [de.meta.tagline, de.landing.hero.titleAccent, de.landing.how.steps[0].detail,
    de.landing.download.requirements[2], de.landing.features.lead, listing.locales['de-DE'].fullDescription].join('\n');
  const english = [en.meta.tagline, en.landing.hero.titleAccent, en.landing.how.steps[0].detail,
    en.landing.download.requirements[2], en.landing.hero.lead, en.landing.features.lead,
    listing.locales['en-US'].shortDescription, listing.locales['en-US'].fullDescription].join('\n');
  const metadata = [readFileSync(new URL('../../../landing/index.html', import.meta.url), 'utf8'),
    readFileSync(new URL('../../../landing/public/og-image.svg', import.meta.url), 'utf8')].join('\n');
  assert.doesNotMatch(metadata, /wo GPS aufgibt|where GPS gives up/i);
  assert.doesNotMatch(german, /rein über Bewegungssensoren|Sensoren reichen auch|auch ohne GPS|wo GPS aufgibt|Fällt eines aus, tragen die anderen/i);
  assert.doesNotMatch(english, /purely from motion sensors|sensors alone also work|even without GPS|no GPS, no signal|where GPS gives up|getting back works without a signal|when one fails, the others carry/i);
});
