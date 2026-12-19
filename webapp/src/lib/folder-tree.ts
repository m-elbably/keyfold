import type { Folder } from './types';

export interface FolderTreeNode {
  folder: Folder;
  label: string;
  children: FolderTreeNode[];
}

export interface FolderTreeRow extends FolderTreeNode {
  depth: number;
}

// The server stores encrypted full names. Nesting is a client-side convention:
// only an existing, exactly matching parent makes a slash-delimited name nest.
// Keep every folder ID, including duplicate names and paths with missing parents.
export function buildFolderTree(sortedFolders: readonly Folder[]): FolderTreeNode[] {
  const nodes = sortedFolders.map((folder): FolderTreeNode => ({
    folder,
    label: folder.decName || folder.name || folder.id,
    children: [],
  }));
  const byName = new Map<string, FolderTreeNode>();
  for (const node of nodes) {
    if (!byName.has(node.label)) byName.set(node.label, node);
  }

  const roots: FolderTreeNode[] = [];
  for (const node of nodes) {
    const separator = node.label.lastIndexOf('/');
    const parent = separator > 0 ? byName.get(node.label.slice(0, separator)) : undefined;
    if (parent && separator < node.label.length - 1) {
      parent.children.push(node);
      node.label = node.label.slice(separator + 1);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function flattenFolderTree(
  roots: readonly FolderTreeNode[],
  collapsedIds: ReadonlySet<string>
): FolderTreeRow[] {
  const rows: FolderTreeRow[] = [];
  const pending = roots.map((node) => ({ ...node, depth: 0 })).reverse();
  // Iterate rather than recurse so imported paths do not impose a depth limit.
  while (pending.length) {
    const row = pending.pop()!;
    rows.push(row);
    if (collapsedIds.has(row.folder.id)) continue;
    for (let i = row.children.length - 1; i >= 0; i--) {
      pending.push({ ...row.children[i], depth: row.depth + 1 });
    }
  }
  return rows;
}

function folderPath(folder: Folder): string {
  return folder.decName || folder.name || folder.id;
}

// Every folder nested under `parentPath`, at any depth.
export function folderDescendants(folders: readonly Folder[], parentPath: string): Folder[] {
  if (!parentPath) return [];
  const prefix = `${parentPath}/`;
  return folders.filter((folder) => folderPath(folder).startsWith(prefix));
}

export function renamedPath(path: string, oldPrefix: string, newPrefix: string): string {
  return path === oldPrefix ? newPrefix : `${newPrefix}${path.slice(oldPrefix.length)}`;
}

// Folders the way a picker should list them: tree order, with each label indented by its depth.
const pickerCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function folderPickerOptions(folders: readonly Folder[]): Array<{ id: string; label: string }> {
  const sorted = [...folders].sort((a, b) => pickerCollator.compare(folderPath(a), folderPath(b)) || a.id.localeCompare(b.id));
  return flattenFolderTree(buildFolderTree(sorted), new Set()).map((row) => ({
    id: row.folder.id,
    label: `${'\u00A0\u00A0\u00A0'.repeat(row.depth)}${row.label}`,
  }));
}

export type VaultTreeRow<T> =
  | { kind: 'folder'; key: string; folder: Folder; label: string; depth: number; count: number; expanded: boolean; parentKey: string | null }
  | { kind: 'item'; key: string; item: T; depth: number; parentKey: string | null };

// Explorer rows: folders (tree order) with their items as leaves, then items without a
// known folder at the root. `items` keep their given order. With `matchesOnly`
// (a search or filter is active) folders without matching items are hidden and every
// folder is expanded so matches are visible.
export function buildVaultRows<T extends { id: string; folderId?: string | null }>(
  sortedFolders: readonly Folder[],
  items: readonly T[],
  collapsedIds: ReadonlySet<string>,
  matchesOnly: boolean
): VaultTreeRow<T>[] {
  const roots = buildFolderTree(sortedFolders);
  const itemsByFolder = new Map<string, T[]>();
  const rootItems: T[] = [];
  const known = new Set(sortedFolders.map((folder) => folder.id));
  for (const item of items) {
    if (item.folderId && known.has(item.folderId)) {
      const list = itemsByFolder.get(item.folderId);
      if (list) list.push(item);
      else itemsByFolder.set(item.folderId, [item]);
    } else {
      rootItems.push(item);
    }
  }

  // Subtree item counts: parents precede children in pre-order, so a reverse pass accumulates.
  const preorder: FolderTreeNode[] = [];
  const stack = [...roots].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    preorder.push(node);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  const counts = new Map<FolderTreeNode, number>();
  for (let i = preorder.length - 1; i >= 0; i--) {
    const node = preorder[i];
    let total = itemsByFolder.get(node.folder.id)?.length || 0;
    for (const child of node.children) total += counts.get(child) || 0;
    counts.set(node, total);
  }

  // Work stack: a folder to expand, or a folder's items, which render after its subfolders.
  type Work = { node: FolderTreeNode; depth: number; parentKey: string | null } | { items: VaultTreeRow<T>[] };
  const rows: VaultTreeRow<T>[] = [];
  const pending: Work[] = roots.map((node): Work => ({ node, depth: 0, parentKey: null })).reverse();
  while (pending.length) {
    const work = pending.pop()!;
    if ('items' in work) {
      rows.push(...work.items);
      continue;
    }
    const { node, depth, parentKey } = work;
    const count = counts.get(node) || 0;
    if (matchesOnly && !count) continue;
    const key = `folder:${node.folder.id}`;
    const expanded = matchesOnly || !collapsedIds.has(node.folder.id);
    rows.push({ kind: 'folder', key, folder: node.folder, label: node.label, depth, count, expanded, parentKey });
    if (!expanded) continue;
    pending.push({
      items: (itemsByFolder.get(node.folder.id) || []).map((item) => ({ kind: 'item', key: `item:${item.id}`, item, depth: depth + 1, parentKey: key })),
    });
    for (let i = node.children.length - 1; i >= 0; i--) pending.push({ node: node.children[i], depth: depth + 1, parentKey: key });
  }
  for (const item of rootItems) rows.push({ kind: 'item', key: `item:${item.id}`, item, depth: 0, parentKey: null });
  return rows;
}
