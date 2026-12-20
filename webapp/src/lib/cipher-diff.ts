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
