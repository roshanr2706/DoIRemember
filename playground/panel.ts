// The real side panel UI, driven by the playground page's session instead of Chrome APIs.
import '../src/entrypoints/sidepanel/styles.css';
import { isStateBroadcast, type ContentMessage, type ContentReply } from '../src/lib/messaging';
import { handleContentMessage, panelState } from '../src/lib/overlay/contentMessages';
import type { RecallSession } from '../src/lib/overlay/session';
import type { PanelApi } from '../src/lib/panel/api';
import { PanelController } from '../src/lib/panel/controller';
import { renderPanel } from '../src/lib/panel/views';
import type { KeyValueStore } from '../src/lib/storage/store';

interface Playground {
  session: RecallSession;
  local: KeyValueStore;
  sync: KeyValueStore;
  storageListeners: Set<(area: 'local' | 'sync', keys: string[]) => void>;
  grantAi: () => boolean;
  hasAi: () => boolean;
  testKey: () => Promise<unknown>;
}

// The parent page's module may run after this one.
const host = window.parent as unknown as { playground?: Playground };
while (!host.playground) await new Promise((r) => setTimeout(r, 20));
const pg = host.playground;
const TAB_ID = 1;

const api: PanelApi = {
  activeDocTab: async () => ({
    tabId: TAB_ID,
    url: 'https://docs.google.com/document/d/playground/edit',
  }),
  send: (_tabId, msg: ContentMessage): Promise<ContentReply> =>
    handleContentMessage(pg.session, msg),
  onBroadcast(fn) {
    // Same throttle as the content script.
    let pending: ReturnType<typeof setTimeout> | null = null;
    return pg.session.subscribe(() => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        const msg = { type: 'recall/state', state: panelState(pg.session) };
        if (isStateBroadcast(msg)) fn(msg.state, TAB_ID);
      }, 300);
    });
  },
  onActiveTabChange: () => () => {},
  onStorageChange(fn) {
    pg.storageListeners.add(fn);
    return () => pg.storageListeners.delete(fn);
  },
  syncStore: pg.sync,
  localStore: pg.local,
  shortcuts: async () => ({ toggle: 'Alt+Shift+R', peek: 'Alt+Shift+P' }),
  openShortcutsPage: () => alert('Opens chrome://extensions/shortcuts in the extension.'),
  reloadTab: () => parent.location.reload(),
  requestAiPermission: async () => pg.grantAi(),
  hasAiPermission: async () => pg.hasAi(),
  sendBackground: () => pg.testKey(),
  openUrl: (url) => window.open(url, '_blank'),
};

const root = document.getElementById('app')!;
const controller = new PanelController(api);
controller.subscribe(() => renderPanel(root, controller));
renderPanel(root, controller);
void controller.init();
Object.assign(window, { controller });
