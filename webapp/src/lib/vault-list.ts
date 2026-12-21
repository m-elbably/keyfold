import type { Cipher, Folder } from './types';
import { environmentSiblings } from './cipher-diff';

export interface VaultListItem {
  // The item itself, or the first environment when several are merged into one row.
  cipher: Cipher;
  environments: Array<{ cipher: Cipher; label: string }>;
}

export type VaultListRow =
  | { kind: 'heading'; key: string; label: string; top: number }
  | ({ kind: 'item'; key: string; index: number; top: number } & VaultListItem);

interface VaultListOptions {
  // 'favorites' splits favorites from the rest, 'folders' groups by the path below `scopePath`.
  grouping: 'none' | 'favorites' | 'folders';
  scopePath?: string;
  mergeEnvironments: boolean;
  labels: { favorites: string; others: string };
  itemHeight: number;
  headingHeight: number;
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

// Lays the sorted items out as list rows: environments of one secret become one row, rows are
// grouped under headings, and each row knows its offset so the list can be virtualized.
export function buildVaultList(ciphers: readonly Cipher[], folders: readonly Folder[], options: VaultListOptions) {
  const pathById = new Map(folders.map((folder) => [folder.id, folder.decName || folder.name || folder.id]));
  const pathOf = (cipher: Cipher) => (cipher.folderId && pathById.get(cipher.folderId)) || '';

  // Candidates share a name, type and parent folder; environmentSiblings has the final say.
  const candidates = new Map<string, Cipher[]>();
  const candidateKey = (cipher: Cipher) => {
    const parent = parentPath(pathOf(cipher));
    const name = (cipher.decName || '').trim();
    return options.mergeEnvironments && parent && name ? JSON.stringify([parent, cipher.type, name]) : '';
  };
  for (const cipher of ciphers) {
    const key = candidateKey(cipher);
    if (key) candidates.set(key, [...(candidates.get(key) || []), cipher]);
  }

  const merged = new Set<string>();
  const groups = new Map<string, VaultListItem[]>();
  for (const cipher of ciphers) {
    if (merged.has(cipher.id)) continue;
    const siblings = candidates.get(candidateKey(cipher)) || [];
    const environments = siblings.length > 1 ? environmentSiblings(cipher, siblings, folders) : [];
    for (const environment of environments) merged.add(environment.cipher.id);
    const item: VaultListItem = { cipher: environments[0]?.cipher || cipher, environments };

    let group = '';
    if (options.grouping === 'favorites') {
      const members = environments.length ? environments.map((environment) => environment.cipher) : [cipher];
      group = members.some((member) => member.favorite) ? options.labels.favorites : options.labels.others;
    } else if (options.grouping === 'folders') {
      const path = environments.length ? parentPath(pathOf(cipher)) : pathOf(cipher);
      group = path.slice((options.scopePath || '').length).replace(/^\//, '');
    }
    groups.set(group, [...(groups.get(group) || []), item]);
  }

  const order = [...groups.keys()].sort((a, b) => (options.grouping === 'favorites'
    ? Number(b === options.labels.favorites) - Number(a === options.labels.favorites)
    : collator.compare(a, b)));
  // A heading that covers the whole list says nothing, except when it names a subfolder.
  const showHeadings = order.length > 1 || (options.grouping === 'folders' && order[0] !== '');
  const rows: VaultListRow[] = [];
  const items: VaultListItem[] = [];
  let top = 0;
  for (const group of order) {
    if (showHeadings && group) {
      rows.push({ kind: 'heading', key: `h:${group}`, label: options.grouping === 'folders' ? group.split('/').join(' › ') : group, top });
      top += options.headingHeight;
    }
    for (const item of groups.get(group)!) {
      rows.push({ kind: 'item', key: item.cipher.id, index: items.length, top, ...item });
      items.push(item);
      top += options.itemHeight;
    }
  }
  return { rows, items, height: top };
}

// Items that share a signature. A group whose members
// all sit in an earlier group is left out, so identical copies are not listed again as
// "same login" when both signatures are asked for.
export function groupBySignature<T extends { id: string }>(items: readonly T[], signaturesOf: (item: T) => string[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const signature of new Set(signaturesOf(item))) groups.set(signature, [...(groups.get(signature) || []), item]);
  }
  const kept: Array<Set<string>> = [];
  return [...groups.values()].filter((group) => {
    if (group.length < 2 || kept.some((ids) => group.every((item) => ids.has(item.id)))) return false;
    kept.push(new Set(group.map((item) => item.id)));
    return true;
  });
}
