import { KEYS_URL } from '../ai/client';
import { getApiKey, setApiKey } from '../ai/keyStore';
import type { ContentMessage, KeyTestResult, PanelState } from '../messaging';
import { clearAttempts, listAttempts, type Attempt } from '../storage/history';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  SETTINGS_KEY,
  type Settings,
} from '../storage/settings';
import type { DocTab, PanelApi, Shortcuts } from './api';

export type PanelStatus = 'loading' | 'no-doc' | 'no-receiver' | 'ready';

export interface PanelModel {
  status: PanelStatus;
  tab: DocTab | null;
  doc: PanelState | null;
  settings: Settings;
  /** All attempts for this doc, newest first. */
  attempts: Attempt[];
  /** false = only attempts for the current scope. */
  showAllAttempts: boolean;
  pasteOpen: boolean;
  pasteText: string;
  shortcuts: Shortcuts;
  /** Last error from the Docs tab, shown under the controls. */
  error: string | null;
  /** DeepSeek key as typed (saved to storage.local on change). */
  aiKey: string;
  aiPermission: boolean;
  aiKeyTest: KeyTestResult | 'testing' | null;
  /** Shown under the AI toggle (e.g. permission refused). */
  aiNotice: string | null;
}

type Listener = (m: Readonly<PanelModel>) => void;

/**
 * The side panel's state and actions. The recall session itself lives in the Docs
 * tab's content script; the panel is a remote control plus settings and history.
 */
export class PanelController {
  private m: PanelModel = {
    status: 'loading',
    tab: null,
    doc: null,
    settings: DEFAULT_SETTINGS,
    attempts: [],
    showAllAttempts: false,
    pasteOpen: false,
    pasteText: '',
    shortcuts: { toggle: 'Alt+Shift+R', peek: 'Alt+Shift+P' },
    error: null,
    aiKey: '',
    aiPermission: false,
    aiKeyTest: null,
    aiNotice: null,
  };
  private listeners = new Set<Listener>();
  private cleanups: (() => void)[] = [];

  constructor(private readonly api: PanelApi) {}

  get model(): Readonly<PanelModel> {
    return this.m;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<PanelModel>): void {
    this.m = { ...this.m, ...patch };
    for (const fn of this.listeners) fn(this.m);
  }

  async init(): Promise<void> {
    this.cleanups.push(
      this.api.onBroadcast((state, tabId) => {
        if (this.m.tab && tabId === this.m.tab.tabId) this.applyDoc(state);
      }),
      this.api.onActiveTabChange(() => void this.refreshTab()),
      this.api.onStorageChange((area, keys) => {
        if (area === 'sync' && keys.includes(SETTINGS_KEY)) void this.loadSettings();
        if (area === 'local' && this.m.doc && keys.includes(`history:${this.m.doc.docKey}`)) {
          void this.loadAttempts();
        }
      }),
    );
    const [shortcuts, aiKey, aiPermission] = await Promise.all([
      this.api.shortcuts(),
      getApiKey(this.api.localStore),
      this.api.hasAiPermission(),
      this.loadSettings(),
    ]);
    this.set({ shortcuts, aiKey, aiPermission });
    await this.refreshTab();
  }

  dispose(): void {
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
  }

  private async loadSettings(): Promise<void> {
    this.set({ settings: await loadSettings(this.api.syncStore) });
  }

  private applyDoc(doc: PanelState): void {
    const docChanged = this.m.doc?.docKey !== doc.docKey;
    this.set({ doc, status: 'ready', error: doc.error });
    if (docChanged) void this.loadAttempts();
  }

  /** Re-read which tab is active and ask its content script for the session state. */
  async refreshTab(): Promise<void> {
    const tab = await this.api.activeDocTab();
    if (!tab) {
      this.set({ status: 'no-doc', tab: null, doc: null, attempts: [], error: null });
      return;
    }
    const sameDoc = this.m.tab?.url === tab.url;
    this.set({ tab, ...(sameDoc ? {} : { doc: null, attempts: [], pasteOpen: false }) });
    await this.send({ type: 'recall/getState' });
  }

  /** Send a message to the Docs tab and apply the state it replies with. */
  async send(msg: ContentMessage): Promise<void> {
    const tab = this.m.tab;
    if (!tab) return;
    try {
      const reply = await this.api.send(tab.tabId, msg);
      if (reply.ok) this.applyDoc(reply.state);
      else this.set({ error: reply.error });
    } catch {
      this.set({ status: 'no-receiver', doc: null });
    }
  }

  async loadAttempts(): Promise<void> {
    const key = this.m.doc?.docKey;
    this.set({ attempts: key ? await listAttempts(this.api.localStore, key) : [] });
  }

  /** Attempts shown in the list (current scope unless "all sections" is on). */
  visibleAttempts(): Attempt[] {
    const scopeId = this.m.doc?.scopeId ?? null;
    return this.m.showAllAttempts
      ? this.m.attempts
      : this.m.attempts.filter((a) => a.scopeId === scopeId);
  }

  setShowAll(showAllAttempts: boolean): void {
    this.set({ showAllAttempts });
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    this.set({ settings: { ...this.m.settings, ...patch } });
    await saveSettings(this.api.syncStore, patch);
  }

  setPasteOpen(pasteOpen: boolean): void {
    this.set({ pasteOpen });
  }

  /** Typing in the paste box: kept without notifying, so the box isn't re-rendered. */
  setPasteText(text: string): void {
    this.m = { ...this.m, pasteText: text };
  }

  async usePaste(): Promise<void> {
    const text = this.m.pasteText.trim();
    if (!text) return;
    await this.send({ type: 'recall/paste', text });
    if (this.m.status === 'ready' && !this.m.error) this.set({ pasteOpen: false, pasteText: '' });
  }

  async viewAttempt(a: Attempt): Promise<void> {
    await this.send({
      type: 'recall/showAttempt',
      attempt: {
        recall: a.recall,
        scopeId: a.scopeId,
        peeks: a.peeks,
        elapsedMs: a.elapsedMs,
        strictness: a.strictness,
      },
    });
  }

  async clearHistory(): Promise<void> {
    const key = this.m.doc?.docKey;
    if (!key) return;
    await clearAttempts(this.api.localStore, key);
    this.set({ attempts: [] });
  }

  /**
   * Turn the AI check on or off. Turning it on asks for the api.deepseek.com permission
   * first; this must run directly from the click, before any other await.
   */
  async setAiEnabled(on: boolean): Promise<void> {
    if (!on) {
      this.set({ aiNotice: null });
      await this.updateSettings({ aiEnabled: false });
      return;
    }
    let granted: boolean;
    try {
      granted = await this.api.requestAiPermission();
    } catch {
      granted = false;
    }
    this.set({
      aiPermission: granted,
      aiNotice: granted
        ? null
        : 'DoIRemember needs permission to reach api.deepseek.com for the AI check.',
    });
    if (granted) await this.updateSettings({ aiEnabled: true });
  }

  /** Typing in the key field: kept without re-rendering. */
  setAiKeyDraft(key: string): void {
    this.m = { ...this.m, aiKey: key };
  }

  async saveAiKey(): Promise<void> {
    await setApiKey(this.api.localStore, this.m.aiKey);
    this.set({ aiKey: this.m.aiKey.trim(), aiKeyTest: null });
  }

  async testAiKey(): Promise<void> {
    await this.saveAiKey();
    this.set({ aiKeyTest: 'testing' });
    let result: KeyTestResult;
    try {
      result = (await this.api.sendBackground({ type: 'ai/testKey' })) as KeyTestResult;
    } catch {
      result = { ok: false, message: 'Could not reach the extension background. Try again.' };
    }
    this.set({ aiKeyTest: result });
  }

  openKeysPage(): void {
    this.api.openUrl(KEYS_URL);
  }

  openShortcutsPage(): void {
    this.api.openShortcutsPage();
  }

  reloadTab(): void {
    if (this.m.tab) this.api.reloadTab(this.m.tab.tabId);
  }
}
