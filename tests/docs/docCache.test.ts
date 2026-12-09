// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  DOC_CACHE_TTL_MS,
  loadDoc,
  savePastedDoc,
  titleFromTabTitle,
} from '../../src/lib/docs/docCache';
import type { FetchLike } from '../../src/lib/docs/exportFetch';
import { memoryStore } from '../../src/lib/storage/store';

const ref = { docId: 'd'.repeat(25), userPath: '' };
const page = (text: string) => `<html><body><h1>Topic</h1><p>${text}</p></body></html>`;
const fetchReturning = (text: string) =>
  vi.fn<FetchLike>(
    async () => new Response(page(text), { status: 200, headers: { 'content-type': 'text/html' } }),
  );

describe('loadDoc', () => {
  it('fetches, parses and caches; reuses the cache within the TTL', async () => {
    const store = memoryStore();
    const f = fetchReturning('First version.');
    const a = await loadDoc(ref, {
      store,
      fetchImpl: f,
      now: 1000,
      titleHint: 'Bio notes - Google Docs',
    });
    expect(a.fromCache).toBe(false);
    expect(a.model.title).toBe('Bio notes');
    expect(a.model.sections[0]!.blocks).toEqual(['First version.']);

    const b = await loadDoc(ref, { store, fetchImpl: f, now: 1000 + DOC_CACHE_TTL_MS - 1 });
    expect(b.fromCache).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('refetches after the TTL or when refresh is set', async () => {
    const store = memoryStore();
    const f = fetchReturning('Text.');
    await loadDoc(ref, { store, fetchImpl: f, now: 0 });
    await loadDoc(ref, { store, fetchImpl: f, now: DOC_CACHE_TTL_MS + 1 });
    await loadDoc(ref, { store, fetchImpl: f, now: DOC_CACHE_TTL_MS + 2, refresh: true });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('prefers pasted text until refresh', async () => {
    const store = memoryStore();
    await savePastedDoc(ref.docId, '# Pasted\nMy own copy.', store, 'Mine', 0);
    const f = fetchReturning('From export.');
    const a = await loadDoc(ref, { store, fetchImpl: f, now: 10 * DOC_CACHE_TTL_MS });
    expect(a.source).toBe('paste');
    expect(a.model.sections[0]!.blocks).toEqual(['My own copy.']);
    expect(f).not.toHaveBeenCalled();

    const b = await loadDoc(ref, { store, fetchImpl: f, refresh: true });
    expect(b.source).toBe('export');
  });

  it('prunes other docs older than a day', async () => {
    const store = memoryStore();
    await store.set('doc:old', {
      model: { title: '', sections: [] },
      fetchedAt: 0,
      source: 'export',
    });
    await store.set('settings', { keep: true });
    await loadDoc(ref, { store, fetchImpl: fetchReturning('x.'), now: 2 * 24 * 60 * 60 * 1000 });
    const keys = Object.keys(await store.getAll());
    expect(keys.sort()).toEqual([`doc:${ref.docId}`, 'settings']);
  });

  it('does not cache failures', async () => {
    const store = memoryStore();
    const f: FetchLike = async () =>
      new Response('', { status: 403, headers: { 'content-type': 'text/html' } });
    await expect(loadDoc(ref, { store, fetchImpl: f })).rejects.toMatchObject({
      reason: 'export-blocked',
    });
    expect(await store.getAll()).toEqual({});
  });
});

describe('titleFromTabTitle', () => {
  it('strips the Google Docs suffix', () => {
    expect(titleFromTabTitle('Chapter 3 - Google Docs')).toBe('Chapter 3');
    expect(titleFromTabTitle('Plain')).toBe('Plain');
  });
});
