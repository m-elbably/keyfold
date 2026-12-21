import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFolderTree,
  flattenFolderTree,
  folderDescendants,
  folderPickerOptions,
  renamedPath,
  rolledUpCounts,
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

test('a missing middle folder nests under the nearest ancestor', () => {
  const rows = flattenFolderTree(buildFolderTree([folder('a', 'A'), folder('c', 'A/B/C')]), new Set());
  assert.deepEqual(rows.map((r) => [r.folder.id, r.depth, r.label]), [['a', 0, 'A'], ['c', 1, 'B/C']]);
});

test('counts roll up from subfolders', () => {
  const counts = rolledUpCounts(folders, new Map([['w', 1], ['a', 2], ['w2', 5]]));
  assert.deepEqual([...counts], [['w', 3], ['d', 2], ['a', 2], ['w2', 5], ['o', 0]]);
});
