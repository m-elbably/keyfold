import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVaultList, groupBySignature } from '../webapp/src/lib/vault-list';
import { envColumn, envRows, invalidEnvLabel, setEnvSecret, setEnvValue } from '../webapp/src/lib/env-table';
import type { Cipher, Folder, VaultDraftField } from '../webapp/src/lib/types';

const folder = (id: string, name: string) => ({ id, decName: name, name }) as Folder;
const cipher = (id: string, decName: string, folderId: string | null = null, favorite = false) => ({ id, decName, folderId, favorite, type: 2 }) as Cipher;
const folders = [folder('a', 'Acme'), folder('d', 'Acme/dev'), folder('p', 'Acme/prod'), folder('x', 'Acme/ops/x')];
const options = { grouping: 'none', mergeEnvironments: true, labels: { favorites: 'Fav', others: 'Rest' }, itemHeight: 50, headingHeight: 30 } as const;
const shape = (list: ReturnType<typeof buildVaultList>) => list.rows.map((row) => (row.kind === 'heading' ? `# ${row.label}` : row.key));

test('environments merge into one row and favorites come first', () => {
  const items = [cipher('1', 'env', 'p'), cipher('2', 'Zed'), cipher('3', 'env', 'd'), cipher('4', 'Star', null, true)];
  const list = buildVaultList(items, folders, { ...options, grouping: 'favorites' });
  assert.deepEqual(shape(list), ['# Fav', '4', '# Rest', '3', '2']);
  assert.deepEqual(list.items[1].environments.map((env) => env.label), ['dev', 'prod']);
  assert.deepEqual(list.rows.map((row) => row.top), [0, 30, 80, 110, 160]);
  assert.equal(list.height, 210);
  assert.deepEqual(shape(buildVaultList(items, folders, { ...options, mergeEnvironments: false })), ['1', '2', '3', '4']);
});

test('a folder scope groups by the path beneath it', () => {
  const items = [cipher('1', 'one', 'x'), cipher('2', 'two', 'a'), cipher('3', 'env', 'd'), cipher('4', 'env', 'p')];
  assert.deepEqual(shape(buildVaultList(items, folders, { ...options, grouping: 'folders', scopePath: 'Acme' })), ['2', '3', '# ops › x', '1']);
  assert.deepEqual(shape(buildVaultList([items[2]], folders, { ...options, grouping: 'folders', scopePath: 'Acme/dev' })), ['3']);
});

const f = (type: number, label: string, value: string) => ({ type, label, value }) as VaultDraftField;
const dev = [f(1, 'DB', 'dev-db'), f(3, 'linked', ''), f(0, 'DEBUG', 'true'), f(0, 'EMPTY', '')];
const prod = [f(0, 'DB', 'prod-db')];

test('an untouched table gives each item its own fields back', () => {
  const rows = envRows([dev, prod]);
  assert.deepEqual(rows.map((row) => [row.label, row.secret]), [['DB', true], ['DEBUG', false], ['EMPTY', false]]);
  assert.deepEqual(envColumn(rows, 0, dev), dev);
  assert.deepEqual(envColumn(rows, 1, prod), prod);
});

test('edits set, clear, rename and hide values', () => {
  let [db, debug, empty] = envRows([dev, prod]);
  db = setEnvSecret({ ...db, label: 'DB_URL' }, true);
  debug = setEnvValue(setEnvValue(debug, 1, 'false'), 0, '');
  assert.deepEqual(envColumn([db, debug, empty], 0, dev), [f(1, 'DB_URL', 'dev-db'), dev[1], dev[3]]);
  assert.deepEqual(envColumn([db, debug, empty], 1, prod), [f(1, 'DB_URL', 'prod-db'), f(0, 'DEBUG', 'false')]);
});

test('missing and newly duplicated names are refused', () => {
  const rows = envRows([dev, prod]);
  const added = { id: 'n', label: '', secret: true, cells: [null, null] };
  assert.equal(invalidEnvLabel([...rows, added]), null);
  assert.equal(invalidEnvLabel([...rows, setEnvValue(added, 0, 'x')]), '');
  assert.equal(invalidEnvLabel([...rows, setEnvValue({ ...added, label: 'DB' }, 0, 'x')]), 'DB');
  assert.equal(invalidEnvLabel(envRows([[f(0, 'A', '1'), f(0, 'A', '2')]])), null);
});

test('items group by shared signature without repeating a group', () => {
  const items = [{ id: 'a', s: ['x', 'site'] }, { id: 'b', s: ['x', 'site'] }, { id: 'c', s: ['y', 'site'] }, { id: 'd', s: ['z'] }];
  const ids = (key: number) => groupBySignature(items, (item) => item.s.slice(key)).map((group) => group.map((item) => item.id));
  assert.deepEqual(ids(0), [['a', 'b'], ['a', 'b', 'c']]);
  assert.deepEqual(groupBySignature(items.slice(0, 2), (item) => item.s).length, 1);
});
