import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFolderTree,
  buildVaultRows,
  flattenFolderTree,
  folderDescendants,
  folderPickerOptions,
  renamedPath,
} from '../webapp/src/lib/folder-tree';
import type { Folder } from '../webapp/src/lib/types';

const folder = (id: string, decName: string) => ({ id, decName, name: decName }) as Folder;
const folders = [folder('w', 'Work'), folder('d', 'Work/Dev'), folder('a', 'Work/Dev/API'), folder('w2', 'Work2/x'), folder('o', 'Ghost/Orphan')];

test('tree nests under existing parents and keeps orphans at the root', () => {
  const rows = flattenFolderTree(buildFolderTree(folders), new Set());
  assert.deepEqual(rows.map((r) => [r.folder.id, r.depth, r.label]), [
    ['w', 0, 'Work'], ['d', 1, 'Dev'], ['a', 2, 'API'], ['w2', 0, 'Work2/x'], ['o', 0, 'Ghost/Orphan'],
  ]);
  assert.deepEqual(flattenFolderTree(buildFolderTree(folders), new Set(['w'])).map((r) => r.folder.id), ['w', 'w2', 'o']);
});

test('descendants match the path prefix only', () => {
  assert.deepEqual(folderDescendants(folders, 'Work').map((f) => f.id), ['d', 'a']);
  assert.deepEqual(folderDescendants(folders, ''), []);
});

test('renamedPath swaps the prefix', () => {
  assert.equal(renamedPath('Work/Dev/API', 'Work', 'Job'), 'Job/Dev/API');
  assert.equal(renamedPath('Work', 'Work', 'Job'), 'Job');
});

test('picker options are sorted and indented by depth', () => {
  const labels = folderPickerOptions([folders[2], folders[0], folders[1]]).map((o) => o.label);
  assert.deepEqual(labels, ['Work', '\u00A0\u00A0\u00A0Dev', '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0API']);
});

test('vault rows nest items under folders and hide empty folders when filtering', () => {
  const items = [
    { id: '1', folderId: 'a' }, { id: '2', folderId: 'w' }, { id: '3', folderId: null }, { id: '4', folderId: 'gone' },
  ];
  const shape = (rows: ReturnType<typeof buildVaultRows<typeof items[number]>>) =>
    rows.map((r) => `${'.'.repeat(r.depth)}${r.kind === 'folder' ? `${r.label}(${r.count})` : r.item.id}`);
  const sorted = [folders[0], folders[1], folders[2], folders[3], folders[4]];
  assert.deepEqual(shape(buildVaultRows(sorted, items, new Set(), false)), [
    'Work(2)', '.Dev(1)', '..API(1)', '...1', '.2', 'Work2/x(0)', 'Ghost/Orphan(0)', '3', '4',
  ]);
  assert.deepEqual(shape(buildVaultRows(sorted, items, new Set(['d']), false)), ['Work(2)', '.Dev(1)', '.2', 'Work2/x(0)', 'Ghost/Orphan(0)', '3', '4']);
  assert.deepEqual(shape(buildVaultRows(sorted, items.slice(0, 1), new Set(['w']), true)), ['Work(1)', '.Dev(1)', '..API(1)', '...1']);
});
