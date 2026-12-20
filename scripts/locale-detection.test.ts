import assert from 'node:assert/strict';
import test from 'node:test';
import { localeFromLanguages } from '../webapp/src/lib/i18n';

test('first supported browser language wins', () => {
  assert.equal(localeFromLanguages(['en-US', 'ar']), 'en');
  assert.equal(localeFromLanguages(['ar-EG', 'en-US']), 'ar');
  assert.equal(localeFromLanguages(['nl-NL', 'de']), 'de');
  assert.equal(localeFromLanguages(['zh-HK']), 'zh-TW');
  assert.equal(localeFromLanguages(['nl-NL']), 'en');
  assert.equal(localeFromLanguages([undefined]), 'en');
});
