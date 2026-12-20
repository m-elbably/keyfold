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

test('compare marks fields that match, differ or are missing across items', async () => {
  const { compareCipherFields } = await import('../webapp/src/lib/cipher-diff');
  const env = (fields: Array<[string, string]>): any => ({ decName: 'env', fields: fields.map(([n, v]) => ({ type: 1, decName: n, decValue: v })) });
  const rows = compareCipherFields([
    cipherFieldValues(env([['DB_URL', 'dev-db'], ['REGION', 'eu'], ['DEBUG', '1']]), labels),
    cipherFieldValues(env([['DB_URL', 'prod-db'], ['REGION', 'eu']]), labels),
  ]);
  assert.deepEqual(rows.map((r) => [r.label, r.status, r.values]), [
    ['DB_URL', 'differs', ['dev-db', 'prod-db']],
    ['REGION', 'same', ['eu', 'eu']],
    ['DEBUG', 'missing', ['1', null]],
  ]);
  assert.equal(rows[0].secret, true);
});

test('environment siblings are same-name items in folders that share a parent', async () => {
  const { environmentSiblings } = await import('../webapp/src/lib/cipher-diff');
  const folders = [
    { id: 'p', decName: 'acme' }, { id: 'd', decName: 'acme/dev' }, { id: 's', decName: 'acme/staging' },
    { id: 'x', decName: 'other/dev' }, { id: 'r', decName: 'root' }, { id: 'pr', decName: 'acme/prod' },
  ];
  const c = (id: string, folderId: string | null, decName = 'api env', extra = {}): any => ({ id, folderId, decName, type: 1, ...extra });
  const ciphers = [c('1', 's'), c('2', 'd'), c('3', 'x'), c('4', 'd', 'other'), c('5', 's', 'api env', { deletedDate: 'x' }), c('6', 'r'), c('7', 'pr')];
  assert.deepEqual(environmentSiblings(ciphers[0], ciphers, folders).map((e) => [e.cipher.id, e.label]), [['2', 'dev'], ['1', 'staging'], ['7', 'prod']]);
  assert.deepEqual(environmentSiblings(ciphers[2], ciphers, folders), []);
  assert.deepEqual(environmentSiblings(ciphers[5], ciphers, folders), []);
});
