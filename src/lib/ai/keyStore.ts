import type { KeyValueStore } from '../storage/store';

/**
 * The DeepSeek key lives in storage.local only (never sync), is read only by the
 * background and the side panel, and is never logged or sent to the Docs page.
 */
export const API_KEY_STORAGE_KEY = 'deepseekApiKey';

export async function getApiKey(store: KeyValueStore): Promise<string> {
  return (await store.get<string>(API_KEY_STORAGE_KEY)) ?? '';
}

export async function setApiKey(store: KeyValueStore, key: string): Promise<void> {
  const trimmed = key.trim();
  if (trimmed) await store.set(API_KEY_STORAGE_KEY, trimmed);
  else await store.remove([API_KEY_STORAGE_KEY]);
}
