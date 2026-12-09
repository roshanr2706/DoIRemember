import { savePastedDoc, titleFromTabTitle } from '../lib/docs/docCache';
import { loadCurrentDoc } from '../lib/docs/current';
import { parseDocUrl } from '../lib/docs/docId';
import { Overlay } from '../lib/overlay/overlay';
import { RecallSession } from '../lib/overlay/session';
import { loadSettings, SETTINGS_KEY, type Settings } from '../lib/storage/settings';
import { browserLocalStore, browserSyncStore } from '../lib/storage/store';

export default defineContentScript({
  matches: ['https://docs.google.com/document/*'],
  async main(ctx) {
    const ref = parseDocUrl(location.href);
    if (!ref) return;

    const store = browserLocalStore();
    let settings: Settings = await loadSettings(browserSyncStore());

    const session = new RecallSession({
      docKey: ref.docId,
      store,
      loadDoc: (refresh) => loadCurrentDoc(refresh),
      savePasted: async (text) => ({
        ...(await savePastedDoc(ref.docId, text, store, titleFromTabTitle(document.title))),
        fromCache: false,
      }),
      getSettings: () => settings,
    });
    const overlay = new Overlay(session, { getSettings: () => settings });
    overlay.mount();

    // Settings edited in the side panel apply right away.
    const onStorage = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== 'sync' || !changes[SETTINGS_KEY]) return;
      void loadSettings(browserSyncStore()).then((s) => {
        settings = s;
        overlay.applySettings();
      });
    };
    browser.storage.onChanged.addListener(onStorage);

    // Save the draft if the tab is closed or reloaded mid-recall.
    const onHide = () => void session.saveDraft();
    window.addEventListener('pagehide', onHide);

    ctx.onInvalidated(() => {
      browser.storage.onChanged.removeListener(onStorage);
      window.removeEventListener('pagehide', onHide);
      overlay.destroy();
    });

    // Messages from the background (shortcuts) and side panel are wired in M4.
  },
});
