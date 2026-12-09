import { exportUrl, type DocRef } from './docId';

export type DocErrorReason =
  | 'not-a-doc'
  | 'signed-out'
  | 'no-access'
  | 'export-blocked'
  | 'rate-limited'
  | 'network'
  | 'unexpected';

/** User-facing messages (shown in the side panel / overlay). */
export const DOC_ERROR_MESSAGES: Record<DocErrorReason, string> = {
  'not-a-doc': 'Open a Google Doc to start.',
  'signed-out':
    "Couldn't read this doc. Make sure you're signed in to the Google account that can open it, then try again. You can also paste the text instead.",
  'no-access':
    "This doc couldn't be found, or your account can't open it. You can paste the text instead.",
  'export-blocked':
    "This doc can't be read automatically. The owner may have turned off downloading and copying. Paste the text instead.",
  'rate-limited': 'Google is limiting requests right now. Wait a minute and try again.',
  network: "Couldn't reach Google Docs. Check your connection and try again.",
  unexpected: 'Something went wrong reading this doc. Try again, or paste the text instead.',
};

export class DocLoadError extends Error {
  constructor(
    readonly reason: DocErrorReason,
    readonly status?: number,
  ) {
    super(DOC_ERROR_MESSAGES[reason]);
    this.name = 'DocLoadError';
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Fetch the doc as HTML via the export endpoint. Must run on docs.google.com
 * (the content script) so the user's Google cookies are sent. Redirects are not
 * followed: a redirect means Google wants a sign-in, and following it would hit
 * accounts.google.com and fail CORS anyway.
 */
export async function fetchExportHtml(
  ref: DocRef,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
  timeoutMs = 20_000,
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(exportUrl(ref), {
      credentials: 'include',
      redirect: 'manual',
      signal: ctrl.signal,
    });
  } catch {
    throw new DocLoadError('network');
  } finally {
    clearTimeout(timer);
  }

  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    throw new DocLoadError('signed-out', res.status);
  }
  if (res.status === 401) throw new DocLoadError('signed-out', 401);
  if (res.status === 403) throw new DocLoadError('export-blocked', 403);
  if (res.status === 404) throw new DocLoadError('no-access', 404);
  if (res.status === 429) throw new DocLoadError('rate-limited', 429);
  if (!res.ok) throw new DocLoadError('unexpected', res.status);

  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('text/html')) throw new DocLoadError('unexpected', res.status);
  const html = await res.text();
  if (!/<body[\s>]/i.test(html)) throw new DocLoadError('unexpected', res.status);
  return html;
}
