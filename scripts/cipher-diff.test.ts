import assert from 'node:assert/strict';
import test from 'node:test';
import { cipherFieldValues, diffCipherFields } from '../webapp/src/lib/cipher-diff';

const labels = { name: 'Name', notes: 'Notes', websites: 'Websites' };

test('item history diff lists changed, added and removed fields and marks secrets', () => {
  const older: any = {
    decName: 'GitHub', decNotes: 'old note',
    login: { decUsername: 'me', decPassword: 'old-pass', uris: [{ decUri: 'https://github.com' }] },
    fields: [{ type: 1, decName: 'API_KEY', decValue: 'k1' }, { type: 0, decName: 'REGION', decValue: 'eu' }],
  };
  const newer: any = {
    decName: 'GitHub', decNotes: 'old note',
    login: { decUsername: 'me', decPassword: 'new-pass', uris: [{ decUri: 'https://github.com' }] },
    fields: [{ type: 1, decName: 'API_KEY', decValue: 'k2' }, { type: 0, decName: 'TIER', decValue: 'pro' }],
  };
  const changes = diffCipherFields(cipherFieldValues(older, labels), cipherFieldValues(newer, labels));
  assert.deepEqual(changes.map((c) => [c.label, c.before, c.after, c.secret]), [
    ['Password', 'old-pass', 'new-pass', true],
    ['API_KEY', 'k1', 'k2', true],
    ['REGION', 'eu', '', false],
    ['TIER', '', 'pro', false],
  ]);
  assert.deepEqual(diffCipherFields(cipherFieldValues(older, labels), cipherFieldValues(older, labels)), []);
  assert.equal(cipherFieldValues({ card: { decNumber: '4111' } } as any, labels).find((f) => f.key === 'card.decNumber')?.secret, true);
});
