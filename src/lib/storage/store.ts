/** Minimal async key-value store, so storage logic can be tested without chrome APIs. */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  getAll(): Promise<Record<string, unknown>>;
  remove(keys: string[]): Promise<void>;
}

export function memoryStore(): KeyValueStore {
  const data = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(data.get(key)) as T | undefined,
    set: async (key, value) => void data.set(key, structuredClone(value)),
    getAll: async () => Object.fromEntries([...data].map(([k, v]) => [k, structuredClone(v)])),
    remove: async (keys) => keys.forEach((k) => data.delete(k)),
  };
}

/** chrome.storage.local (via WXT's `browser`). Never synced: safe for the API key and doc text. */
export function browserLocalStore(): KeyValueStore {
  const area = browser.storage.local;
  return {
    get: async <T>(key: string) => (await area.get(key))[key] as T | undefined,
    set: (key, value) => area.set({ [key]: value }),
    getAll: () => area.get(null),
    remove: (keys) => area.remove(keys),
  };
}

/** chrome.storage.sync: small, non-secret data (settings) that follows the user's Chrome profile. */
export function browserSyncStore(): KeyValueStore {
  const area = browser.storage.sync;
  return {
    get: async <T>(key: string) => (await area.get(key))[key] as T | undefined,
    set: (key, value) => area.set({ [key]: value }),
    getAll: () => area.get(null),
    remove: (keys) => area.remove(keys),
  };
}
