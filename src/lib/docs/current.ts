import { browserLocalStore } from '../storage/store';
import { loadDoc, type LoadedDoc } from './docCache';
import { parseDocUrl } from './docId';
import { DocLoadError } from './exportFetch';

/**
 * Content-script entry point: load the doc open in this tab.
 * Throws DocLoadError('not-a-doc') when the page isn't a Google Doc.
 */
export async function loadCurrentDoc(refresh = false): Promise<LoadedDoc> {
  const ref = parseDocUrl(location.href);
  if (!ref) throw new DocLoadError('not-a-doc');
  return loadDoc(ref, { store: browserLocalStore(), refresh, titleHint: document.title });
}
