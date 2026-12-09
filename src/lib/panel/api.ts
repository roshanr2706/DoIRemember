import { API_ORIGIN_PATTERN } from '../ai/client';
import { parseDocUrl } from '../docs/docId';
import {
  COMMANDS,
  type BackgroundMessage,
  isStateBroadcast,
  type ContentMessage,
  type ContentReply,
  type PanelState,
} from '../messaging';
import { browserLocalStore, browserSyncStore, type KeyValueStore } from '../storage/store';

export interface DocTab {
  tabId: number;
  url: string;
}

export interface Shortcuts {
  toggle: string;
  peek: string;
}

/**
 * Everything the side panel needs from Chrome, behind one interface so the
 * controller can be tested (and run in the playground) without extension APIs.
 */
export interface PanelApi {
  /** The active tab in this window, if it is a Google Doc. */
  activeDocTab(): Promise<DocTab | null>;
  /** Rejects when no content script answers (tab open since before install/update). */
  send(tabId: number, msg: ContentMessage): Promise<ContentReply>;
  /** State pushed by content scripts. `tabId` is the sending tab. */
  onBroadcast(fn: (state: PanelState, tabId: number | undefined) => void): () => void;
  /** Active tab switched, or its URL changed. */
  onActiveTabChange(fn: () => void): () => void;
  /** Keys changed in storage.local / storage.sync. */
  onStorageChange(fn: (area: 'local' | 'sync', keys: string[]) => void): () => void;
  syncStore: KeyValueStore;
  localStore: KeyValueStore;
  shortcuts(): Promise<Shortcuts>;
  openShortcutsPage(): void;
  reloadTab(tabId: number): void;
  /** Ask for the optional api.deepseek.com permission. Call straight from a click. */
  requestAiPermission(): Promise<boolean>;
  hasAiPermission(): Promise<boolean>;
  /** Message the background (AI calls; it alone reads the API key). */
  sendBackground(msg: BackgroundMessage): Promise<unknown>;
  openUrl(url: string): void;
}

export function browserPanelApi(): PanelApi {
  return {
    async activeDocTab() {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined || !tab.url || !parseDocUrl(tab.url)) return null;
      return { tabId: tab.id, url: tab.url };
    },
    send: (tabId, msg) => browser.tabs.sendMessage(tabId, msg) as Promise<ContentReply>,
    onBroadcast(fn) {
      const listener = (msg: unknown, sender: { id?: string; tab?: { id?: number } }) => {
        if (sender.id === browser.runtime.id && isStateBroadcast(msg))
          fn(msg.state, sender.tab?.id);
      };
      browser.runtime.onMessage.addListener(listener);
      return () => browser.runtime.onMessage.removeListener(listener);
    },
    onActiveTabChange(fn) {
      const onActivated = () => fn();
      const onUpdated = (
        _id: number,
        info: { url?: string; status?: string },
        tab: { active?: boolean },
      ) => {
        if (tab.active && (info.url || info.status === 'complete')) fn();
      };
      browser.tabs.onActivated.addListener(onActivated);
      browser.tabs.onUpdated.addListener(onUpdated);
      browser.windows.onFocusChanged.addListener(onActivated);
      return () => {
        browser.tabs.onActivated.removeListener(onActivated);
        browser.tabs.onUpdated.removeListener(onUpdated);
        browser.windows.onFocusChanged.removeListener(onActivated);
      };
    },
    onStorageChange(fn) {
      const listener = (changes: Record<string, unknown>, area: string) => {
        if (area === 'local' || area === 'sync') fn(area, Object.keys(changes));
      };
      browser.storage.onChanged.addListener(listener);
      return () => browser.storage.onChanged.removeListener(listener);
    },
    syncStore: browserSyncStore(),
    localStore: browserLocalStore(),
    async shortcuts() {
      const all = await browser.commands.getAll();
      const find = (name: string) => all.find((c) => c.name === name)?.shortcut || 'not set';
      return { toggle: find(COMMANDS.toggleRecall), peek: find(COMMANDS.peek) };
    },
    openShortcutsPage: () => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' }),
    reloadTab: (tabId) => void browser.tabs.reload(tabId),
    requestAiPermission: () => browser.permissions.request({ origins: [API_ORIGIN_PATTERN] }),
    hasAiPermission: () => browser.permissions.contains({ origins: [API_ORIGIN_PATTERN] }),
    sendBackground: (msg) => browser.runtime.sendMessage(msg),
    openUrl: (url) => void browser.tabs.create({ url }),
  };
}
