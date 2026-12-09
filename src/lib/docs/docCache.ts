import type { DocRef } from './docId';
import { fetchExportHtml, type FetchLike } from './exportFetch';
import { docModelFromText, parseExportHtml } from './parseExport';
import type { KeyValueStore } from '../storage/store';
import type { DocModel } from './types';

/** Exported text is reused for this long before refetching (the "Refresh" button skips it). */
export const DOC_CACHE_TTL_MS = 10 * 60 * 1000;
/** Fetched entries for other docs are pruned after a day; pasted text after 30 days. */
const MAX_AGE_EXPORT_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_PASTE_MS = 30 * 24 * 60 * 60 * 1000;
const KEY_PREFIX = 'doc:';

export interface CachedDoc {
  model: DocModel;
  fetchedAt: number;
  source: 'export' | 'paste';
}

export interface LoadedDoc extends CachedDoc {
  fromCache: boolean;
}

export interface LoadDocOptions {
  store: KeyValueStore;
  fetchImpl?: FetchLike;
  /** Skip the cache and refetch (also replaces pasted text). */
  refresh?: boolean;
  /** Title from the Docs tab, used when the export has none. */
  titleHint?: string;
  now?: number;
}

const keyFor = (docId: string) => `${KEY_PREFIX}${docId}`;

/** "My notes - Google Docs" -> "My notes" */
export function titleFromTabTitle(tabTitle: string): string {
  return tabTitle.replace(/\s+-\s+Google Docs\s*$/, '').trim();
}

async function prune(store: KeyValueStore, now: number, keep: string): Promise<void> {
  const all = await store.getAll();
  const stale = Object.entries(all)
    .filter(([k]) => k.startsWith(KEY_PREFIX) && k !== keep)
    .filter(([, v]) => {
      const c = v as Partial<CachedDoc>;
      const maxAge = c.source === 'paste' ? MAX_AGE_PASTE_MS : MAX_AGE_EXPORT_MS;
      return typeof c.fetchedAt !== 'number' || now - c.fetchedAt > maxAge;
    })
    .map(([k]) => k);
  if (stale.length) await store.remove(stale);
}

/**
 * Get the doc's text model: pasted text if the user supplied it, a fresh-enough
 * cached export, or a new export fetch. Throws DocLoadError on fetch failure.
 */
export async function loadDoc(ref: DocRef, opts: LoadDocOptions): Promise<LoadedDoc> {
  const { store, refresh = false, now = Date.now() } = opts;
  const key = keyFor(ref.docId);

  if (!refresh) {
    const cached = await store.get<CachedDoc>(key);
    if (cached && (cached.source === 'paste' || now - cached.fetchedAt < DOC_CACHE_TTL_MS)) {
      return { ...cached, fromCache: true };
    }
  }

  const html = await fetchExportHtml(ref, opts.fetchImpl);
  const model = parseExportHtml(html);
  if (model.title === 'Untitled document' && opts.titleHint) {
    model.title = titleFromTabTitle(opts.titleHint) || model.title;
  }
  const entry: CachedDoc = { model, fetchedAt: now, source: 'export' };
  await store.set(key, entry);
  await prune(store, now, key);
  return { ...entry, fromCache: false };
}

/** Fallback: use pasted text for this doc (or any page) instead of the export. */
export async function savePastedDoc(
  docId: string,
  text: string,
  store: KeyValueStore,
  title?: string,
  now = Date.now(),
): Promise<CachedDoc> {
  const entry: CachedDoc = {
    model: docModelFromText(text, title),
    fetchedAt: now,
    source: 'paste',
  };
  await store.set(keyFor(docId), entry);
  return entry;
}

export async function clearCachedDoc(docId: string, store: KeyValueStore): Promise<void> {
  await store.remove([keyFor(docId)]);
}
