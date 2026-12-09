export interface DocRef {
  docId: string;
  /** Multi-account prefix such as "/u/1", or "" for the default account. */
  userPath: string;
  /**
   * The doc tab being shown ("t.0", "t.abc123"), from `?tab=`. Docs' plain export joins
   * every tab with no marker between them, so we always export just this tab.
   */
  tabId?: string | null;
}

const DOC_PATH_RE = /^\/document(\/u\/\d+)?\/d\/([A-Za-z0-9_-]{20,})(?:\/|$)/;
const TAB_RE = /^t\.[A-Za-z0-9_-]+$/;
/** Docs' first tab. A doc without tabs is shown as this tab too. */
export const FIRST_TAB = 't.0';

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
  const tab = u.searchParams.get('tab');
  return { docId: m[2]!, userPath: m[1] ?? '', tabId: tab && TAB_RE.test(tab) ? tab : null };
}

export function exportUrl(ref: DocRef): string {
  const tab = ref.tabId ? `&tab=${ref.tabId}` : '';
  return `https://docs.google.com/document${ref.userPath}/d/${ref.docId}/export?format=html${tab}`;
}

/**
 * Key for drafts, history and the cache: one per doc tab. The first tab keeps the plain
 * doc id, so docs without tabs (and data saved before tabs were handled) are unchanged.
 */
export function docKeyOf(ref: DocRef): string {
  return ref.tabId && ref.tabId !== FIRST_TAB ? `${ref.docId}~${ref.tabId}` : ref.docId;
}
