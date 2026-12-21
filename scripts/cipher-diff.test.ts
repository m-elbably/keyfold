import assert from 'node:assert/strict';
import test from 'node:test';
import { cipherFieldValues, diffCipherFields, itemHistoryStates, lineDiff } from '../webapp/src/lib/cipher-diff';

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

// --- Compare view ---------------------------------------------------------------

import { addFieldToDraft, compareCipherFields, environmentSiblings, missingFieldFillOptions } from '../webapp/src/lib/cipher-diff';

const envItem = (fields: Array<[string, string, number?]>, extra: Record<string, unknown> = {}): any => ({
  decName: 'env',
  fields: fields.map(([name, value, type = 1]) => ({ type, decName: name, decValue: value })),
  ...extra,
});
const columnsOf = (...items: any[]) => items.map((item) => cipherFieldValues(item, labels));

test('compare: identical items are all "same", and the shared name is not a row', () => {
  const rows = compareCipherFields(columnsOf(envItem([['A', '1']]), envItem([['A', '1']])));
  assert.deepEqual(rows.map((r) => [r.key, r.status]), [['field:A', 'same']]);
});

test('compare: an empty custom field is a placeholder, present but differing from a value', () => {
  assert.deepEqual(compareCipherFields(columnsOf(envItem([['A', '']]), envItem([]))).map((r) => [r.status, r.values]), [['missing', ['', null]]]);
  assert.deepEqual(compareCipherFields(columnsOf(envItem([['A', '']]), envItem([['A', 'x']]))).map((r) => r.status), ['differs']);
  assert.deepEqual(compareCipherFields(columnsOf(envItem([['A', '']]), envItem([['A', '']]))).map((r) => r.status), ['same']);
});

test('compare: empty built-in fields and empty unnamed fields count as absent', () => {
  const blankLogin: any = { decName: 'x', decNotes: '', login: { decUsername: '', decPassword: 'p', uris: [] } };
  assert.deepEqual(compareCipherFields(columnsOf(blankLogin, { decName: 'x' })).map((r) => r.label), ['Password']);
  const unnamed: any = { decName: 'x', fields: [{ type: 0, decValue: '' }] };
  assert.deepEqual(compareCipherFields(columnsOf(unnamed, unnamed)), []);
});

test('compare: rows keep first-seen order across columns', () => {
  const rows = compareCipherFields(columnsOf(envItem([['B', '1'], ['A', '1']]), envItem([['C', '1'], ['A', '2']])));
  assert.deepEqual(rows.map((r) => r.label), ['B', 'A', 'C']);
});

test('compare: a field is secret if any item keeps it hidden', () => {
  const rows = compareCipherFields(columnsOf(envItem([['TOKEN', 'a', 0]]), envItem([['TOKEN', 'b', 1]])));
  assert.equal(rows[0].secret, true);
});

test('compare: built-in fields compare too, and three-way differences are flagged once', () => {
  const login = (password: string): any => ({ decName: 'x', login: { decUsername: 'me', decPassword: password, uris: [] } });
  const rows = compareCipherFields(columnsOf(login('p1'), login('p1'), login('p2')));
  assert.deepEqual(rows.map((r) => [r.label, r.status]), [['Username', 'same'], ['Password', 'differs']]);
});

test('compare: a field missing in one column wins over differing values elsewhere', () => {
  const rows = compareCipherFields(columnsOf(envItem([['A', '1']]), envItem([['A', '2']]), envItem([])));
  assert.equal(rows[0].status, 'missing');
});

test('compare: one or zero columns still work', () => {
  assert.deepEqual(compareCipherFields([]), []);
  assert.deepEqual(compareCipherFields(columnsOf(envItem([['A', '1']]))).map((r) => r.status), ['same']);
});

// --- Environment detection ----------------------------------------------------

const folder = (id: string, decName: string) => ({ id, decName });
const item = (id: string, folderId: string | null, extra: Record<string, unknown> = {}): any =>
  ({ id, folderId, decName: 'api env', type: 2, ...extra });

test('environments follow pipeline order, then other names alphabetically', () => {
  const names = ['zeta', 'live', 'uat', 'qa', 'local', 'alpha'];
  const folders = [folder('p', 'svc'), ...names.map((n) => folder(n, `svc/${n}`))];
  const ciphers = names.map((n) => item(n, n));
  assert.deepEqual(environmentSiblings(ciphers[0], ciphers, folders).map((e) => e.label), ['local', 'qa', 'uat', 'live', 'alpha', 'zeta']);
});

test('environment names are matched case-insensitively for ordering', () => {
  const folders = [folder('a', 'svc/PROD'), folder('b', 'svc/Dev')];
  const ciphers = [item('1', 'a'), item('2', 'b')];
  assert.deepEqual(environmentSiblings(ciphers[0], ciphers, folders).map((e) => e.label), ['Dev', 'PROD']);
});

test('environments need the same type and trimmed name, a parent folder, and a live item', () => {
  const folders = [folder('d', 'svc/dev'), folder('p', 'svc/prod'), folder('top', 'top')];
  const base = item('1', 'd');
  assert.deepEqual(environmentSiblings(base, [base, item('2', 'p', { type: 1 })], folders), [], 'other item type');
  assert.equal(environmentSiblings(base, [base, item('2', 'p', { decName: '  api env ' })], folders).length, 2, 'surrounding spaces ignored');
  assert.deepEqual(environmentSiblings(base, [base, item('2', 'p', { decName: 'API env' })], folders), [], 'names are case-sensitive');
  assert.deepEqual(environmentSiblings(base, [base, item('2', 'p', { deletedDate: '2026-01-01' })], folders), [], 'trash excluded');
  assert.deepEqual(environmentSiblings(item('t', 'top'), [item('t', 'top'), item('u', 'top')], folders), [], 'top-level folders have no siblings');
  assert.deepEqual(environmentSiblings(item('n', null), [item('n', null)], folders), [], 'no folder');
  assert.deepEqual(environmentSiblings(item('x', 'd', { decName: '' }), [item('x', 'd', { decName: '' }), item('y', 'p', { decName: '' })], folders), [], 'unnamed items');
});

test('environments ignore items whose folder is unknown, and use the legacy name field', () => {
  const folders = [{ id: 'd', name: 'svc/dev' }, folder('p', 'svc/prod')];
  const ciphers = [item('1', 'd'), item('2', 'p'), item('3', 'gone')];
  assert.deepEqual(environmentSiblings(ciphers[1], ciphers, folders).map((e) => e.cipher.id), ['1', '2']);
});

test('two items in the same folder are both listed, in a stable order', () => {
  const folders = [folder('d', 'svc/dev'), folder('p', 'svc/prod')];
  const ciphers = [item('b', 'd'), item('a', 'd'), item('c', 'p')];
  assert.deepEqual(environmentSiblings(ciphers[0], ciphers, folders).map((e) => e.cipher.id), ['a', 'b', 'c']);
});

// --- Filling in missing fields ------------------------------------------------

test('fill options offer each distinct present value with its field type, then empty', () => {
  const items = [envItem([['KEY', 'v1', 1]]), envItem([]), envItem([['KEY', 'v1', 1]]), envItem([['KEY', 'v2', 1]])];
  const [row] = compareCipherFields(columnsOf(...items));
  assert.deepEqual(missingFieldFillOptions(row, items), [
    { from: 0, value: 'v1', type: 1 },
    { from: 3, value: 'v2', type: 1 },
    { from: null, value: '', type: 1 },
  ]);
});

test('an empty source field is offered once, as "add empty", keeping its type', () => {
  const items = [envItem([['KEY', '', 0]]), envItem([]), envItem([['KEY', 'v', 0]])];
  const [row] = compareCipherFields(columnsOf(...items));
  assert.deepEqual(missingFieldFillOptions(row, items), [
    { from: 2, value: 'v', type: 0 },
    { from: null, value: '', type: 0 },
  ]);
  const onlyEmpty = [envItem([['KEY', '', 1]]), envItem([])];
  const [emptyRow] = compareCipherFields(columnsOf(...onlyEmpty));
  assert.deepEqual(missingFieldFillOptions(emptyRow, onlyEmpty), [{ from: null, value: '', type: 1 }]);
});

test('fill options keep a text or boolean field as that type', () => {
  const items = [envItem([['FLAG', 'true', 2]]), envItem([])];
  const [row] = compareCipherFields(columnsOf(...items));
  assert.deepEqual(missingFieldFillOptions(row, items).map((o) => o.type), [2, 2]);
});

test('fill options exist only for missing custom fields', () => {
  const items = [envItem([['A', '1']]), envItem([['A', '2']])];
  const [differs] = compareCipherFields(columnsOf(...items));
  assert.deepEqual(missingFieldFillOptions(differs, items), [], 'differs is not missing');

  const notes = [{ decName: 'x', decNotes: 'n' }, { decName: 'x' }] as any[];
  const [notesRow] = compareCipherFields(columnsOf(...notes));
  assert.equal(notesRow.status, 'missing');
  assert.deepEqual(missingFieldFillOptions(notesRow, notes), [], 'built-in fields belong to the item type');
});

test('fill options skip locked columns, linked fields and unnamed fields', () => {
  const items = [envItem([['A', 'secret']]), envItem([])];
  const [row] = compareCipherFields(columnsOf(...items));
  assert.deepEqual(missingFieldFillOptions({ ...row, values: [undefined, null] }, items), [], 'a locked column is never a source');

  const linked = [envItem([['L', 'x', 3]]), envItem([])];
  const [linkedRow] = compareCipherFields(columnsOf(...linked));
  assert.deepEqual(missingFieldFillOptions(linkedRow, linked), []);

  const unnamed = [{ decName: 'x', fields: [{ type: 0, decValue: 'v' }] }, envItem([])] as any[];
  const [unnamedRow] = compareCipherFields(columnsOf(...unnamed));
  assert.deepEqual(missingFieldFillOptions(unnamedRow, unnamed), []);
});

test('adding a field appends it without touching the original draft', () => {
  const draft: any = { name: 'env', customFields: [{ type: 0, label: 'A', value: '1' }] };
  const next = addFieldToDraft(draft, { label: 'B', value: '2', type: 1 });
  assert.deepEqual(next.customFields, [{ type: 0, label: 'A', value: '1' }, { type: 1, label: 'B', value: '2' }]);
  assert.equal(draft.customFields.length, 1);
  assert.equal(next.name, 'env');
});

test('adding a field that already exists leaves the draft as it is', () => {
  const draft: any = { customFields: [{ type: 1, label: 'B', value: 'kept' }] };
  assert.equal(addFieldToDraft(draft, { label: 'B', value: 'new', type: 1 }), draft);
});

test('item history lists what each save changed and folds saves that changed no field', () => {
  const state = (id: string, value: string) => ({ id, savedAt: id, fields: [{ key: 'a', label: 'A', value, secret: false }] });
  const states = itemHistoryStates([state('', '3'), state('v4', '3'), state('v3', '2'), state('v2', '2'), state('v1', '1')]);
  assert.deepEqual(states.map((s) => [s.id, s.changes?.map((c) => [c.before, c.after]) ?? null]), [
    ['', [['2', '3']]],
    ['v2', [['1', '2']]],
    ['v1', null],
  ]);
});

test('line diff marks added and removed lines and skips far unchanged ones', () => {
  const show = (a: string, b: string) => lineDiff(a, b).map((l) => ({ same: ' ', removed: '-', added: '+', gap: '~' })[l.kind] + l.text);
  assert.deepEqual(show('A=1\nB=2\nC=3', 'A=1\nB=5\nC=3\nD=4'), [' A=1', '-B=2', '+B=5', ' C=3', '+D=4']);
  assert.deepEqual(show('1\n2\n3\n4\n5', '1\n2\n3\n4\nx'), ['~', ' 3', ' 4', '-5', '+x']);
  assert.deepEqual(show('', 'new'), ['+new']);
  assert.deepEqual(show('old', ''), ['-old']);
});
