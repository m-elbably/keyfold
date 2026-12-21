import type { Cipher, CustomFieldType, VaultDraft } from './types';

// One readable field of a decrypted item, as item history compares it.
export interface CipherFieldValue {
  key: string;
  label: string;
  value: string;
  secret: boolean;
}

export interface CipherFieldChange {
  key: string;
  label: string;
  before: string;
  after: string;
  secret: boolean;
}

const SECTIONS = ['login', 'card', 'identity', 'sshKey', 'bankAccount', 'driversLicense', 'passport'] as const;
const SECRET_KEY_RE = /password|totp|code|cvv|pin|number|privatekey|ssn|iban/i;

// decAccountNumber -> "Account number"
// ponytail: type-specific labels are humanized English; map them to i18n keys if translators ask.
function humanize(decKey: string): string {
  const words = decKey.replace(/^dec/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function cipherFieldValues(cipher: Cipher, labels: { name: string; notes: string; websites: string }): CipherFieldValue[] {
  const out: CipherFieldValue[] = [];
  const add = (key: string, label: string, value: unknown, secret: boolean) => {
    out.push({ key, label, value: typeof value === 'string' ? value : '', secret });
  };
  add('name', labels.name, cipher.decName, false);
  for (const section of SECTIONS) {
    const obj = cipher[section] as Record<string, unknown> | null | undefined;
    if (!obj) continue;
    for (const key of Object.keys(obj)) {
      if (!/^dec[A-Z]/.test(key)) continue;
      add(`${section}.${key}`, humanize(key), obj[key], SECRET_KEY_RE.test(key));
    }
  }
  const uris = (cipher.login?.uris || []).map((uri) => uri.decUri || '').filter(Boolean);
  if (cipher.login) add('login.uris', labels.websites, uris.join('\n'), false);
  add('notes', labels.notes, cipher.decNotes, false);
  (cipher.fields || []).forEach((field, index) => {
    const name = field.decName || `#${index + 1}`;
    add(`field:${name}`, name, field.decValue, Number(field.type) === 1);
  });
  return out;
}

// Fields whose value differs between an older and a newer copy, in display order.
export function diffCipherFields(older: CipherFieldValue[], newer: CipherFieldValue[]): CipherFieldChange[] {
  const before = new Map(older.map((field) => [field.key, field]));
  const after = new Map(newer.map((field) => [field.key, field]));
  const keys = [...new Set([...older.map((f) => f.key), ...newer.map((f) => f.key)])];
  const changes: CipherFieldChange[] = [];
  for (const key of keys) {
    const a = before.get(key);
    const b = after.get(key);
    if ((a?.value || '') === (b?.value || '')) continue;
    changes.push({
      key,
      label: (a || b)!.label,
      before: a?.value || '',
      after: b?.value || '',
      secret: !!(a?.secret || b?.secret),
    });
  }
  return changes;
}

export interface HistoryState {
  // The version id, or '' for the item as it is now.
  id: string;
  savedAt: string | null | undefined;
  fields: CipherFieldValue[];
}

// An item's kept states, newest first, each with what its save changed from the state
// before it; the oldest has nothing to compare with. Saves that changed no field (a move,
// a favorite) are folded into the state they left as it was.
export function itemHistoryStates<T extends HistoryState>(states: T[]): Array<T & { changes: CipherFieldChange[] | null }> {
  const kept: T[] = [];
  for (const state of states) {
    const newer = kept[kept.length - 1];
    if (newer && !diffCipherFields(state.fields, newer.fields).length) {
      // The current item always stays; otherwise keep the time the content was first saved.
      if (kept.length > 1) kept[kept.length - 1] = state;
      continue;
    }
    kept.push(state);
  }
  return kept.map((state, index) => ({
    ...state,
    changes: kept[index + 1] ? diffCipherFields(kept[index + 1].fields, state.fields) : null,
  }));
}

export interface DiffLine {
  kind: 'same' | 'removed' | 'added' | 'gap';
  text: string;
}

// Line by line difference of two values, keeping two unchanged lines around each change.
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const left = a.slice(head, a.length - tail);
  const right = b.slice(head, b.length - tail);

  const lines: DiffLine[] = a.slice(0, head).map((text) => ({ kind: 'same', text }));
  // ponytail: plain LCS table; past 1M cells the changed block is shown as replaced whole.
  if (left.length * right.length > 1_000_000) {
    lines.push(...left.map((text): DiffLine => ({ kind: 'removed', text })), ...right.map((text): DiffLine => ({ kind: 'added', text })));
  } else {
    const lengths = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
    for (let i = left.length - 1; i >= 0; i -= 1) {
      for (let j = right.length - 1; j >= 0; j -= 1) {
        lengths[i][j] = left[i] === right[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) {
        lines.push({ kind: 'same', text: left[i] });
        i += 1;
        j += 1;
      } else if (i < left.length && (j === right.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
        lines.push({ kind: 'removed', text: left[i] });
        i += 1;
      } else {
        lines.push({ kind: 'added', text: right[j] });
        j += 1;
      }
    }
  }
  lines.push(...a.slice(a.length - tail).map((text): DiffLine => ({ kind: 'same', text })));

  const near = (index: number) => lines.slice(Math.max(0, index - 2), index + 3).some((line) => line.kind !== 'same');
  const out: DiffLine[] = [];
  lines.forEach((line, index) => {
    if (near(index)) out.push(line);
    else if (out[out.length - 1]?.kind !== 'gap') out.push({ kind: 'gap', text: '' });
  });
  return out;
}

export type CompareStatus = 'same' | 'differs' | 'missing';

export interface CompareRow {
  key: string;
  label: string;
  secret: boolean;
  // One entry per compared item, in column order; null when the item lacks the field.
  values: Array<string | null>;
  status: CompareStatus;
}

// A named custom field exists even when empty (a placeholder to fill in later); built-in
// fields exist only with a value, since every item of a type has them all.
function presentForCompare(field: CipherFieldValue): boolean {
  if (field.key === 'name') return false;
  if (field.value) return true;
  // Unnamed fields are labelled "#n"; an empty one has nothing to compare.
  return field.key.startsWith('field:') && !/^#\d+$/.test(field.label);
}

// Several items side by side, one row per field any of them has. The item name is
// left out: environments of one secret share it, and the column header shows it.
export function compareCipherFields(columns: CipherFieldValue[][]): CompareRow[] {
  const maps = columns.map((fields) => new Map(fields.filter(presentForCompare).map((f) => [f.key, f])));
  const order: CipherFieldValue[] = [];
  const seen = new Set<string>();
  for (const map of maps) {
    for (const field of map.values()) {
      if (!seen.has(field.key)) { seen.add(field.key); order.push(field); }
    }
  }
  return order.map((field) => {
    const values = maps.map((map) => map.get(field.key)?.value ?? null);
    const present = values.filter((v): v is string => v !== null);
    const status: CompareStatus = present.length < values.length ? 'missing' : new Set(present).size > 1 ? 'differs' : 'same';
    return {
      key: field.key,
      label: field.label,
      secret: maps.some((map) => map.get(field.key)?.secret),
      values,
      status,
    };
  });
}

// Common environment names in pipeline order; anything else sorts after them by name.
const ENV_ORDER = [/^(local|dev|develop|development)$/i, /^(test|testing|qa|ci)$/i, /^(stage|staging|uat|preprod|pre-prod)$/i, /^(prod|production|live)$/i];
function envRank(path: string): number {
  const leaf = parentAndLeaf(path)[1].trim();
  const index = ENV_ORDER.findIndex((re) => re.test(leaf));
  return index === -1 ? ENV_ORDER.length : index;
}

interface EnvFolder { id: string; decName?: string | null; name?: string | null }

function parentAndLeaf(path: string): [string, string] {
  const cut = path.lastIndexOf('/');
  return cut > 0 ? [path.slice(0, cut), path.slice(cut + 1)] : ['', path];
}

// Environments of one secret: items with the same name in sibling folders, such as
// "acme-api/dev" and "acme-api/prod". Returns them in folder order with the folder's
// last segment as the environment label, or an empty list when there is only one.
// ponytail: matched by name and folder convention, no stored link; add a field if users want explicit groups.
export function environmentSiblings<T extends Cipher>(
  cipher: T,
  ciphers: readonly T[],
  folders: readonly EnvFolder[]
): Array<{ cipher: T; label: string }> {
  const pathById = new Map(folders.map((folder) => [folder.id, folder.decName || folder.name || folder.id]));
  const ownPath = cipher.folderId ? pathById.get(cipher.folderId) : undefined;
  const name = (cipher.decName || '').trim();
  if (!ownPath || !name) return [];
  const [parent] = parentAndLeaf(ownPath);
  if (!parent) return [];
  const matches = ciphers
    .filter((item) => !item.deletedDate && item.type === cipher.type && (item.decName || '').trim() === name && item.folderId)
    .map((item) => ({ item, path: pathById.get(item.folderId!) }))
    .filter((entry): entry is { item: T; path: string } => !!entry.path && parentAndLeaf(entry.path)[0] === parent)
    .sort((a, b) => envRank(a.path) - envRank(b.path) || a.path.localeCompare(b.path, undefined, { numeric: true }) || a.item.id.localeCompare(b.item.id));
  // Copies inside one folder are duplicates, not environments.
  if (new Set(matches.map(({ item }) => item.folderId)).size < 2) return [];
  return matches.map(({ item, path }) => ({ cipher: item, label: parentAndLeaf(path)[1] }));
}

export interface FillOption {
  // Column the value comes from, or null to add the field empty.
  from: number | null;
  value: string;
  type: CustomFieldType;
}

// Ways to add a custom field that some compared items lack: each distinct value an item
// has (keeping that item's field type, so a hidden field stays hidden), then empty.
// Only custom fields qualify; login, card and other built-in fields belong to the item type.
// `values` may hold undefined for locked columns, which never act as a source.
export function missingFieldFillOptions(
  row: { key: string; status: CompareStatus; values: Array<string | null | undefined> },
  ciphers: readonly Cipher[]
): FillOption[] {
  if (row.status !== 'missing' || !row.key.startsWith('field:')) return [];
  const name = row.key.slice('field:'.length);
  const out: FillOption[] = [];
  const seen = new Set<string>();
  let emptyType: CustomFieldType | null = null;
  row.values.forEach((value, index) => {
    if (value === null || value === undefined) return;
    const field = (ciphers[index]?.fields || []).find((item) => item.decName === name);
    const type = Number(field?.type);
    // Unnamed fields cannot be matched by name; linked fields point at the item's own data.
    if (!field || ![0, 1, 2].includes(type)) return;
    emptyType ??= type as CustomFieldType;
    // An empty source is the same as "add empty", offered once at the end.
    if (!value || seen.has(value)) return;
    seen.add(value);
    out.push({ from: index, value, type: type as CustomFieldType });
  });
  if (emptyType !== null) out.push({ from: null, value: '', type: emptyType });
  return out;
}

// The draft with one more custom field, or unchanged when a field of that name already exists
// (another device may have added it since the comparison was drawn).
export function addFieldToDraft(draft: VaultDraft, field: { label: string; value: string; type: CustomFieldType }): VaultDraft {
  if (draft.customFields.some((item) => item.label === field.label)) return draft;
  return { ...draft, customFields: [...draft.customFields, { type: field.type, label: field.label, value: field.value }] };
}
