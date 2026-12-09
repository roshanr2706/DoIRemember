import { savePastedDoc, titleFromTabTitle } from '../lib/docs/docCache';
import { loadCurrentDoc } from '../lib/docs/current';
import { docKeyOf, parseDocUrl, type DocRef } from '../lib/docs/docId';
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
    const firstRef = parseDocUrl(location.href);
    if (!firstRef) return;

    const store = browserLocalStore();
    let settings: Settings = await loadSettings(browserSyncStore());

    // Tell the side panel (if open) about changes; typing is throttled to ~3 per second.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const broadcast = () => {
      pending = null;
      const message: StateBroadcast = { type: 'recall/state', state: panelState(current.session) };
      browser.runtime.sendMessage(message).catch(() => {
        /* no side panel open */
      });
    };

    /** One session per doc tab: Docs keeps the same page when switching tabs. */
    const mount = (ref: DocRef) => {
      const key = docKeyOf(ref);
      const session = new RecallSession({
        docKey: key,
        store,
        loadDoc: (refresh) => loadCurrentDoc(refresh, ref),
        savePasted: async (text) => ({
          ...(await savePastedDoc(key, text, store, titleFromTabTitle(document.title))),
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
      const unsubscribe = session.subscribe(() => {
        if (!pending) pending = setTimeout(broadcast, 300);
      });
      return { key, session, overlay, unsubscribe };
    };

    const unmount = async (m: ReturnType<typeof mount>) => {
      await m.session.close(); // saves the draft
      m.unsubscribe();
      m.overlay.destroy();
    };

    let current = mount(firstRef);

    // Switching doc tabs changes `?tab=` without reloading the page.
    ctx.addEventListener(window, 'wxt:locationchange', ({ newUrl }) => {
      const ref = parseDocUrl(newUrl.href);
      if (!ref || docKeyOf(ref) === current.key) return;
      const old = current;
      current = mount(ref);
      void unmount(old);
      // Let an open side panel show the new tab's title and parts.
      void current.session.prepare();
    });

    // Settings edited in the side panel apply right away.
    const onStorage = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== 'sync' || !changes[SETTINGS_KEY]) return;
      void loadSettings(browserSyncStore()).then((s) => {
        settings = s;
        current.overlay.applySettings();
      });
    };
    browser.storage.onChanged.addListener(onStorage);

    // Save the draft if the tab is closed or reloaded mid-recall.
    const onHide = () => void current.session.saveDraft();
    window.addEventListener('pagehide', onHide);

    // Shortcuts (via background) and side panel controls.
    const onMessage = (
      msg: unknown,
      sender: { id?: string },
      sendResponse: (reply: ContentReply) => void,
    ) => {
      if (sender.id !== browser.runtime.id || !isContentMessage(msg)) return false;
      void handleContentMessage(current.session, msg).then(sendResponse);
      return true; // reply asynchronously
    };
    browser.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      browser.storage.onChanged.removeListener(onStorage);
      browser.runtime.onMessage.removeListener(onMessage);
      window.removeEventListener('pagehide', onHide);
      if (pending) clearTimeout(pending);
      current.unsubscribe();
      current.overlay.destroy();
    });
  },
});
