import { BRAND } from '../../../shared/brand';

type KeyStore = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

// Moves `<legacy>.*` keys to `<slug>.*`. A key already present under the new name wins.
export function migrateStorageKeys(store: KeyStore): void {
  const legacyPrefixes = BRAND.legacySlugs.map((slug) => `${slug}.`);
  const keys: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (key && legacyPrefixes.some((prefix) => key.startsWith(prefix))) keys.push(key);
  }
  for (const key of keys) {
    const next = `${BRAND.slug}.${key.slice(key.indexOf('.') + 1)}`;
    const value = store.getItem(key);
    if (value !== null && store.getItem(next) === null) store.setItem(next, value);
    store.removeItem(key);
  }
}

// Runs on import: main.tsx imports this module first, before anything reads storage.
if (typeof window !== 'undefined') {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      migrateStorageKeys(window[name]);
    } catch {
      // Storage can be disabled (private mode, policy); the app copes with empty storage.
    }
  }
}
