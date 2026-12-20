import type { Cipher } from './types';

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

export type CompareStatus = 'same' | 'differs' | 'missing';

export interface CompareRow {
  key: string;
  label: string;
  secret: boolean;
  // One entry per compared item, in column order; null when the item lacks the field.
  values: Array<string | null>;
  status: CompareStatus;
}

// Several items side by side, one row per field any of them has. The item name is
// left out: environments of one secret share it, and the column header shows it.
export function compareCipherFields(columns: CipherFieldValue[][]): CompareRow[] {
  const maps = columns.map((fields) => new Map(fields.filter((f) => f.key !== 'name' && f.value).map((f) => [f.key, f])));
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
  if (matches.length < 2) return [];
  return matches.map(({ item, path }) => ({ cipher: item, label: parentAndLeaf(path)[1] }));
}
