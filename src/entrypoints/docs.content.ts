import { savePastedDoc, titleFromTabTitle } from '../lib/docs/docCache';
import { loadCurrentDoc } from '../lib/docs/current';
import { parseDocUrl } from '../lib/docs/docId';
import {
  isContentMessage,
  type AiCheckReply,
  type BackgroundMessage,
  type ContentReply,
  type StateBroadcast,
} from '../lib/messaging';
import { handleContentMessage, panelState } from '../lib/overlay/contentMessages';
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
      // The background holds the API key and makes the call; this page never sees the key.
      runAi: (input) => {
        const msg: BackgroundMessage = { type: 'ai/check', input };
        return browser.runtime.sendMessage(msg) as Promise<AiCheckReply>;
      },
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

    // Shortcuts (via background) and side panel controls.
    const onMessage = (
      msg: unknown,
      sender: { id?: string },
      sendResponse: (reply: ContentReply) => void,
    ) => {
      if (sender.id !== browser.runtime.id || !isContentMessage(msg)) return false;
      void handleContentMessage(session, msg).then(sendResponse);
      return true; // reply asynchronously
    };
    browser.runtime.onMessage.addListener(onMessage);

    // Tell the side panel (if open) about changes; typing is throttled to ~3 per second.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const broadcast = () => {
      pending = null;
      const message: StateBroadcast = { type: 'recall/state', state: panelState(session) };
      browser.runtime.sendMessage(message).catch(() => {
        /* no side panel open */
      });
    };
    const unsubscribe = session.subscribe(() => {
      if (!pending) pending = setTimeout(broadcast, 300);
    });

    ctx.onInvalidated(() => {
      browser.storage.onChanged.removeListener(onStorage);
      browser.runtime.onMessage.removeListener(onMessage);
      window.removeEventListener('pagehide', onHide);
      unsubscribe();
      if (pending) clearTimeout(pending);
      overlay.destroy();
    });
  },
});
