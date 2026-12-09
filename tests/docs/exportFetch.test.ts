import { describe, expect, it, vi } from 'vitest';
import { DocLoadError, fetchExportHtml, type FetchLike } from '../../src/lib/docs/exportFetch';

const ref = { docId: 'x'.repeat(25), userPath: '/u/1' };
const html = (body = '<p>Hi</p>') => `<html><body>${body}</body></html>`;
const respond = (status: number, body = html(), type = 'text/html; charset=utf-8'): FetchLike =>
  vi.fn(
    async () =>
      new Response(status === 204 ? null : body, { status, headers: { 'content-type': type } }),
  );

async function reason(fetchImpl: FetchLike): Promise<string> {
  try {
    await fetchExportHtml(ref, fetchImpl);
    return 'ok';
  } catch (e) {
    expect(e).toBeInstanceOf(DocLoadError);
    return (e as DocLoadError).reason;
  }
}

describe('fetchExportHtml', () => {
  it('returns the html and calls the export url with cookies and no redirect following', async () => {
    const f = respond(200);
    await expect(fetchExportHtml(ref, f)).resolves.toContain('<p>Hi</p>');
    expect(f).toHaveBeenCalledWith(
      `https://docs.google.com/document/u/1/d/${ref.docId}/export?format=html`,
      expect.objectContaining({ credentials: 'include', redirect: 'manual' }),
    );
  });

  it.each([
    [302, 'signed-out'],
    [401, 'signed-out'],
    [403, 'export-blocked'],
    [404, 'no-access'],
    [429, 'rate-limited'],
    [500, 'unexpected'],
  ])('maps HTTP %i to %s', async (status, expected) => {
    expect(await reason(respond(status))).toBe(expected);
  });

  it('treats an opaque redirect (redirect: manual) as signed out', async () => {
    const f: FetchLike = async () => ({ type: 'opaqueredirect', status: 0, ok: false }) as Response;
    expect(await reason(f)).toBe('signed-out');
  });

  it('rejects non-HTML or bodiless responses', async () => {
    expect(await reason(respond(200, '{"a":1}', 'application/json'))).toBe('unexpected');
    expect(await reason(respond(200, 'nope'))).toBe('unexpected');
  });

  it('reports network failures', async () => {
    expect(await reason(async () => Promise.reject(new TypeError('Failed to fetch')))).toBe(
      'network',
    );
  });

  it('gives a user-facing message', async () => {
    await expect(fetchExportHtml(ref, respond(403))).rejects.toThrow(/Paste the text instead/);
  });
});
