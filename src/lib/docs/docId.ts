export interface DocRef {
  docId: string;
  /** Multi-account prefix such as "/u/1", or "" for the default account. */
  userPath: string;
}

const DOC_PATH_RE = /^\/document(\/u\/\d+)?\/d\/([A-Za-z0-9_-]{20,})(?:\/|$)/;

/** Read the doc id from a Google Docs URL. Returns null for anything that isn't an editable/viewable doc. */
export function parseDocUrl(url: string): DocRef | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== 'docs.google.com') return null;
  const m = DOC_PATH_RE.exec(u.pathname);
  if (!m) return null;
  return { docId: m[2]!, userPath: m[1] ?? '' };
}

export function exportUrl(ref: DocRef): string {
  return `https://docs.google.com/document${ref.userPath}/d/${ref.docId}/export?format=html`;
}
