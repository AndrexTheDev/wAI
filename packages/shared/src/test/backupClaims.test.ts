import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDictionary } from '../i18n/index.ts';

test('backup FAQ and settings state the unencrypted, partial restore scope in both languages', () => {
  const de = getDictionary('de');
  const en = getDictionary('en');
  const dePhone = de.landing.faq.items.find((item) => item.q === 'Was passiert bei einem neuen Handy?');
  const enPhone = en.landing.faq.items.find((item) => item.q === 'What happens when I get a new phone?');
  assert.match(dePhone?.a ?? '', /unverschlüsselte JSON-Datei/);
  assert.match(enPhone?.a ?? '', /unencrypted JSON file/);
  assert.match(de.app.settings.backupNote, /unverschlüsselte JSON-Export/);
  assert.match(en.app.settings.backupNote, /unencrypted JSON export/);
  assert.match(dePhone?.a ?? '', /nicht wiederhergestellt/);
  assert.match(enPhone?.a ?? '', /not restored/);
});

test('privacy draft describes Android backup exclusion and the limited manual export', async () => {
  const { privacy } = await import('../legal/privacy.ts');
  const de = JSON.stringify(privacy.de.sections);
  const en = JSON.stringify(privacy.en.sections);
  assert.match(de, /automatische App-Backups und Geräteübertragungen ausgeschlossen/);
  assert.match(en, /exclude automatic app backups and device transfers/);
  assert.match(de, /JSON-Exporte sind unverschlüsselt/);
  assert.match(en, /JSON exports are unencrypted/);
  assert.doesNotMatch(de, /Backups erfolgen nur, wenn du sie selbst über dein Android-System einrichtest/);
  assert.doesNotMatch(en, /Backups happen only if you set them up yourself through your Android system/);
});

test('deletion wording does not promise removal of native files or a complete backup', async () => {
  const { privacy } = await import('../legal/privacy.ts');
  const de = getDictionary('de');
  const en = getDictionary('en');
  assert.match(de.app.anchor.deleteConfirm, /Native Foto- und Audiodateien.*bleiben/);
  assert.match(en.app.anchor.deleteConfirm, /Native photo and audio files.*remain/);
  assert.match(de.app.settings.deleteAllConfirm, /nicht gelöscht/);
  assert.match(en.app.settings.deleteAllConfirm, /not deleted/);
  assert.match(JSON.stringify(privacy.de.sections), /App-Dateispeicher verbleiben/);
  assert.match(JSON.stringify(privacy.en.sections), /remain in app file storage/);
});


test('sharing notices disclose unencrypted data, query parameters and incomplete file export', async () => {
  const { privacy } = await import('../legal/privacy.ts');
  const de = getDictionary('de');
  const en = getDictionary('en');
  assert.match(de.app.share.subtitle, /nicht verschlüsselt/);
  assert.match(en.app.share.subtitle, /not encrypted/);
  assert.match(de.app.share.mediaProNote, /nicht in wAI importieren/);
  assert.match(en.app.share.mediaProNote, /cannot currently be imported/);
  assert.match(de.landing.sharePreview.privacy, /URL-Abfrageparameter/);
  assert.match(en.landing.sharePreview.privacy, /URL query parameter/);
  assert.match(JSON.stringify(privacy.de.sections), /Hosting-Server übertragen und dort protokolliert/);
  assert.match(JSON.stringify(privacy.en.sections), /hosting server and logged/);
});
