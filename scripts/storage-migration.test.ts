import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateStorageKeys } from '../webapp/src/lib/storage-migration';

function memoryStore(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    get length() { return map.size; },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

test('legacy keys move to the new prefix; existing new keys win; others untouched', () => {
  const store = memoryStore({
    'nodewarden.theme.preference.v1': 'dark',
    'nodewarden.locale': 'de',
    'keyfold.locale': 'fr',
    'other.key': 'x',
  });
  migrateStorageKeys(store);
  assert.deepEqual(Object.fromEntries(store.map), {
    'keyfold.theme.preference.v1': 'dark',
    'keyfold.locale': 'fr',
    'other.key': 'x',
  });
});
