import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBitwardenCsv } from '../webapp/src/lib/import-formats-browser';

// CSV exports made before the rename tag non-login types with `nodewardenType`.
for (const field of ['keyfoldType', 'nodewardenType']) {
  test(`Bitwarden CSV restores a card tagged with ${field}`, () => {
    const csv = [
      'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
      `,,note,Visa,,"${field}: card\ncard.cardholderName: Ada\ncard.number: 4111111111111111",0,,,,`,
    ].join('\n');
    const [cipher] = parseBitwardenCsv(csv).ciphers as Array<Record<string, any>>;
    assert.equal(cipher.type, 3);
    assert.equal(cipher.card?.cardholderName, 'Ada');
    assert.equal(cipher.card?.number, '4111111111111111');
    assert.ok(!(cipher.fields || []).some((f: { name?: string }) => f.name === field));
  });
}
