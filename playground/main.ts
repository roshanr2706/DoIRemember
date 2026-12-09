import { handleBackgroundMessage } from '../src/lib/ai/background';
import { getApiKey } from '../src/lib/ai/keyStore';
import { docModelFromText } from '../src/lib/docs/parseExport';
import { DocLoadError } from '../src/lib/docs/exportFetch';
import type { LoadedDoc } from '../src/lib/docs/docCache';
import { Overlay } from '../src/lib/overlay/overlay';
import { RecallSession, type SessionDeps } from '../src/lib/overlay/session';
import { DEFAULT_SETTINGS, loadSettings, type Settings } from '../src/lib/storage/settings';
import { memoryStore, type KeyValueStore } from '../src/lib/storage/store';

const DOC = `# Photosynthesis
Photosynthesis is the process plants use to turn light energy into chemical energy. It takes place mainly in the chloroplasts of leaf cells. Chlorophyll, a green pigment, absorbs red and blue light most strongly.
## Light reactions
During the light-dependent reactions, water molecules are split and oxygen is released as a by-product.
## Calvin cycle
The Calvin cycle then uses carbon dioxide, ATP and NADPH to build glucose.
# History
In 1779, Jan Ingenhousz showed that plants need sunlight to produce oxygen.`;

const page = document.getElementById('page')!;
for (const line of DOC.split('\n')) {
  const m = /^(#+)\s+(.*)$/.exec(line);
  const el = document.createElement(m ? `h${m[1]!.length}` : 'p');
  el.textContent = m ? m[2]! : line;
  page.append(el);
}

let fail = false;
let aiPermission = false;

/** Stands in for api.deepseek.com: a canned answer after a short wait. Key "bad" gets a 401. */
const fakeDeepSeek: typeof fetch = async (url, init) => {
  await new Promise((r) => setTimeout(r, 900));
  const auth = new Headers(init?.headers).get('Authorization') ?? '';
  if (auth.endsWith(' bad')) return new Response('{}', { status: 401 });
  if (String(url).endsWith('/user/balance')) {
    return Response.json({
      is_available: true,
      balance_infos: [{ currency: 'USD', total_balance: '4.20' }],
    });
  }
  const report = {
    score: 58,
    summary:
      'You have the Calvin cycle and water splitting, but most of the opening section is missing.',
    ideas: [
      {
        idea: 'Photosynthesis turns light into chemical energy',
        status: 'missed',
        importance: 'high',
        note: 'The central definition.',
      },
      { idea: 'Happens in chloroplasts', status: 'missed', importance: 'medium', note: '' },
      {
        idea: 'Chlorophyll absorbs red and blue light',
        status: 'missed',
        importance: 'medium',
        note: '',
      },
      { idea: 'Water is split, oxygen released', status: 'recalled', importance: 'high', note: '' },
      {
        idea: 'Calvin cycle builds glucose',
        status: 'partial',
        importance: 'high',
        note: 'Mention NADPH as well as ATP.',
      },
      { idea: 'Ingenhousz, 1779', status: 'missed', importance: 'low', note: '' },
    ],
    errors: [],
    extras: [],
    study_tip: 'Start with the one-sentence definition; the rest hangs off it.',
  };
  return Response.json({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(report) } }],
  });
};
let settings: Settings = { ...DEFAULT_SETTINGS };
const localStore = memoryStore();

/** Stand-ins for storage.onChanged: the panel iframe listens through these. */
type StorageListener = (area: 'local' | 'sync', keys: string[]) => void;
const storageListeners = new Set<StorageListener>();
function watched(area: 'local' | 'sync', store: KeyValueStore): KeyValueStore {
  const notify = (keys: string[]) => storageListeners.forEach((fn) => fn(area, keys));
  return {
    get: (k) => store.get(k),
    set: async (k, v) => (await store.set(k, v), notify([k])),
    remove: async (ks) => (await store.remove(ks), notify(ks)),
    getAll: () => store.getAll(),
  };
}
const local = watched('local', localStore);
const sync = watched('sync', memoryStore());
const session = new RecallSession({
  docKey: 'playground',
  store: local,
  loadDoc: async (): Promise<LoadedDoc> => {
    await new Promise((r) => setTimeout(r, 300));
    if (fail) throw new DocLoadError('export-blocked', 403);
    return {
      model: docModelFromText(DOC, 'Biology notes'),
      fetchedAt: Date.now(),
      source: 'export',
      fromCache: false,
    };
  },
  savePasted: async (text) => ({
    model: docModelFromText(text, 'Pasted'),
    fetchedAt: Date.now(),
    source: 'paste',
    fromCache: false,
  }),
  getSettings: () => settings,
  // Real background handler and client; only fetch is faked (see fakeDeepSeek).
  runAi: async (input) =>
    (await handleBackgroundMessage(
      { type: 'ai/check', input },
      {
        getKey: () => getApiKey(local),
        hasPermission: async () => aiPermission,
        client: { fetch: fakeDeepSeek },
      },
    )) as Awaited<ReturnType<NonNullable<SessionDeps['runAi']>>>,
});
const overlay = new Overlay(session, { getSettings: () => settings });
overlay.mount();

const bind = (id: string, apply: (v: string) => void) =>
  document.getElementById(id)!.addEventListener('change', (e) => {
    apply((e.target as HTMLSelectElement).value);
    overlay.applySettings();
  });
bind('cover', (v) => (settings.coverStyle = v as Settings['coverStyle']));
bind('tab', (v) => (settings.tabBehavior = v as Settings['tabBehavior']));
document.getElementById('fail')!.addEventListener('click', () => {
  fail = true;
  void session.refresh().then(() => session.open());
});

// Keyboard shortcut stand-in (the extension uses chrome.commands in M4).
window.addEventListener('keydown', (e) => {
  if (e.altKey && e.shiftKey && e.code === 'KeyR') void session.toggle();
});
storageListeners.add((area) => {
  if (area !== 'sync') return;
  void loadSettings(sync).then((s) => {
    settings = s;
    overlay.applySettings();
  });
});

const testKey = (key: string) =>
  handleBackgroundMessage(
    { type: 'ai/testKey' },
    {
      getKey: async () => key,
      hasPermission: async () => aiPermission,
      client: { fetch: fakeDeepSeek },
    },
  );

Object.assign(window, {
  session,
  playground: {
    session,
    local,
    sync,
    storageListeners,
    grantAi: () => (aiPermission = true),
    hasAi: () => aiPermission,
    testKey: async () => testKey(await getApiKey(local)),
  },
});
