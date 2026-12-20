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
