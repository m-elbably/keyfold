import assert from 'node:assert/strict';
import test from 'node:test';
import { clearPasswordSecurityCache, getPasswordSecurityState, startPasswordSecurityScan } from '../webapp/src/lib/password-security-cache';
import type { Cipher } from '../webapp/src/lib/types';

test('a report outlives a vault change and is dropped on lock', async () => {
  globalThis.fetch = async () => new Response('');
  const ciphers = [{ id: 'a', type: 1, login: { decPassword: 'short' } }] as unknown as Cipher[];
  startPasswordSecurityScan('before', ciphers);
  while (getPasswordSecurityState('before').scanning) await new Promise((resolve) => setTimeout(resolve, 5));

  const after = getPasswordSecurityState('after');
  assert.equal(after.report?.items[0].password, 'short');
  // The page tells from this that the breach lookup is out of date.
  assert.equal(after.reportFingerprint, 'before');

  clearPasswordSecurityCache();
  assert.equal(getPasswordSecurityState('after').report, null);
});
