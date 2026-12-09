import { describe, expect, it, vi } from 'vitest';
import type { ContentMessage, ContentReply, PanelState } from '../../src/lib/messaging';
import type { PanelApi } from '../../src/lib/panel/api';
import { PanelController } from '../../src/lib/panel/controller';
import { addAttempt, type Attempt } from '../../src/lib/storage/history';
import { memoryStore } from '../../src/lib/storage/store';

const URL1 = 'https://docs.google.com/document/d/doc1/edit';

function state(patch: Partial<PanelState> = {}): PanelState {
  return {
    docKey: 'doc1',
    docTitle: 'Bio',
    mode: 'off',
    scopeId: null,
    scopeLabel: 'Whole doc',
    sections: [],
    source: 'export',
    error: null,
    peeks: 0,
    draftWords: 0,
    lastScore: null,
    ai: null,
    ...patch,
  };
}

function attempt(patch: Partial<Attempt> = {}): Attempt {
  return {
    at: 1,
    scopeId: null,
    scopeLabel: 'Whole doc',
    overall: 80,
    coverage: 0.8,
    accuracy: 1,
    band: 'getting-there',
    elapsedMs: 1000,
    peeks: 0,
    strictness: 'normal',
    recall: 'text',
    ...patch,
  };
}

function fakeApi(
  opts: {
    tab?: boolean;
    fail?: boolean;
    reply?: (m: ContentMessage) => ContentReply;
    grant?: boolean;
  } = {},
) {
  let broadcast: (s: PanelState, tabId: number | undefined) => void = () => {};
  let tabChange: () => void = () => {};
  let storageChange: (area: 'local' | 'sync', keys: string[]) => void = () => {};
  let hasTab = opts.tab ?? true;
  const send = vi.fn(async (_tabId: number, msg: ContentMessage): Promise<ContentReply> => {
    if (opts.fail) throw new Error('Receiving end does not exist.');
    return opts.reply ? opts.reply(msg) : { ok: true, state: state() };
  });
  const api: PanelApi = {
    activeDocTab: async () => (hasTab ? { tabId: 5, url: URL1 } : null),
    send,
    onBroadcast: (fn) => ((broadcast = fn), () => {}),
    onActiveTabChange: (fn) => ((tabChange = fn), () => {}),
    onStorageChange: (fn) => ((storageChange = fn), () => {}),
    syncStore: memoryStore(),
    localStore: memoryStore(),
    shortcuts: async () => ({ toggle: 'Alt+Shift+R', peek: 'not set' }),
    openShortcutsPage: vi.fn(),
    reloadTab: vi.fn(),
    requestAiPermission: vi.fn(async () => opts.grant ?? true),
    hasAiPermission: async () => false,
    sendBackground: vi.fn(async () => ({ ok: true, message: 'The key works.' })),
    openUrl: vi.fn(),
  };
  return {
    api,
    send,
    broadcast: (s: PanelState, tabId?: number) => broadcast(s, tabId),
    tabChange: () => tabChange(),
    storageChange: (a: 'local' | 'sync', k: string[]) => storageChange(a, k),
    setHasTab: (v: boolean) => (hasTab = v),
  };
}

describe('PanelController', () => {
  it('asks the Docs tab for its state on start', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    expect(f.send).toHaveBeenCalledWith(5, { type: 'recall/getState' });
    expect(c.model).toMatchObject({ status: 'ready', doc: { docTitle: 'Bio' } });
    expect(c.model.shortcuts.peek).toBe('not set');
  });

  it('shows no-doc when the active tab is not a Google Doc', async () => {
    const f = fakeApi({ tab: false });
    const c = new PanelController(f.api);
    await c.init();
    expect(c.model.status).toBe('no-doc');
    expect(f.send).not.toHaveBeenCalled();
  });

  it('shows no-receiver when the content script does not answer', async () => {
    const f = fakeApi({ fail: true });
    const c = new PanelController(f.api);
    await c.init();
    expect(c.model.status).toBe('no-receiver');
    c.reloadTab();
    expect(f.api.reloadTab).toHaveBeenCalledWith(5);
  });

  it('follows tab switches', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    f.setHasTab(false);
    f.tabChange();
    await vi.waitFor(() => expect(c.model.status).toBe('no-doc'));
  });

  it('applies broadcasts from the tab it is showing only', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    f.broadcast(state({ mode: 'recall', draftWords: 12 }), 99);
    expect(c.model.doc?.mode).toBe('off');
    f.broadcast(state({ mode: 'recall', draftWords: 12 }), 5);
    expect(c.model.doc).toMatchObject({ mode: 'recall', draftWords: 12 });
  });

  it('loads history and filters it to the current scope', async () => {
    const f = fakeApi();
    await addAttempt(f.api.localStore, 'doc1', attempt({ at: 1, scopeId: null }));
    await addAttempt(f.api.localStore, 'doc1', attempt({ at: 2, scopeId: 'cells' }));
    const c = new PanelController(f.api);
    await c.init();
    await vi.waitFor(() => expect(c.model.attempts).toHaveLength(2));
    expect(c.visibleAttempts().map((a) => a.at)).toEqual([1]);
    c.setShowAll(true);
    expect(c.visibleAttempts()).toHaveLength(2);
  });

  it('reloads history when a new attempt is stored', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    await addAttempt(f.api.localStore, 'doc1', attempt());
    f.storageChange('local', ['history:doc1']);
    await vi.waitFor(() => expect(c.model.attempts).toHaveLength(1));
    await c.clearHistory();
    expect(c.model.attempts).toEqual([]);
  });

  it('saves settings to sync storage', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    await c.updateSettings({ strictness: 'strict', coverStyle: 'blur' });
    expect(c.model.settings.strictness).toBe('strict');
    expect(await f.api.syncStore.get('settings')).toMatchObject({
      strictness: 'strict',
      coverStyle: 'blur',
    });
  });

  it('sends a past attempt without extra fields', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    await c.viewAttempt(attempt({ scopeId: 'cells', recall: 'abc' }));
    expect(f.send).toHaveBeenLastCalledWith(5, {
      type: 'recall/showAttempt',
      attempt: { recall: 'abc', scopeId: 'cells', peeks: 0, elapsedMs: 1000, strictness: 'normal' },
    });
  });

  it('paste closes the box on success and keeps it on error', async () => {
    let ok = false;
    const f = fakeApi({
      reply: (m) =>
        m.type === 'recall/paste' && !ok
          ? { ok: false, error: 'bad' }
          : { ok: true, state: state() },
    });
    const c = new PanelController(f.api);
    await c.init();
    c.setPasteOpen(true);
    c.setPasteText('  ');
    await c.usePaste();
    expect(f.send).toHaveBeenCalledTimes(1); // blank text is not sent
    c.setPasteText('Some text.');
    await c.usePaste();
    expect(c.model).toMatchObject({ pasteOpen: true, error: 'bad' });
    ok = true;
    await c.usePaste();
    expect(c.model).toMatchObject({ pasteOpen: false, pasteText: '', error: null });
  });

  it('turning the AI check on asks for the DeepSeek permission first', async () => {
    const f = fakeApi({ grant: false });
    const c = new PanelController(f.api);
    await c.init();
    await c.setAiEnabled(true);
    expect(f.api.requestAiPermission).toHaveBeenCalled();
    expect(c.model.settings.aiEnabled).toBe(false);
    expect(c.model.aiNotice).toMatch(/permission/);

    const g = fakeApi({ grant: true });
    const d = new PanelController(g.api);
    await d.init();
    await d.setAiEnabled(true);
    expect(d.model).toMatchObject({ aiPermission: true, aiNotice: null });
    expect(await g.api.syncStore.get('settings')).toMatchObject({ aiEnabled: true });
    await d.setAiEnabled(false);
    expect(d.model.settings.aiEnabled).toBe(false);
  });

  it('keeps the key in local storage only and tests it through the background', async () => {
    const f = fakeApi();
    const c = new PanelController(f.api);
    await c.init();
    c.setAiKeyDraft('  sk-abc ');
    await c.testAiKey();
    expect(await f.api.localStore.get('deepseekApiKey')).toBe('sk-abc');
    expect(JSON.stringify(await f.api.syncStore.getAll())).not.toContain('sk-abc');
    expect(f.api.sendBackground).toHaveBeenCalledWith({ type: 'ai/testKey' });
    expect(c.model.aiKeyTest).toEqual({ ok: true, message: 'The key works.' });
  });

  it('loads a saved key on start', async () => {
    const f = fakeApi();
    await f.api.localStore.set('deepseekApiKey', 'sk-saved');
    const c = new PanelController(f.api);
    await c.init();
    expect(c.model.aiKey).toBe('sk-saved');
  });
});
