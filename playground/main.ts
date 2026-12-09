import { docModelFromText } from '../src/lib/docs/parseExport';
import { DocLoadError } from '../src/lib/docs/exportFetch';
import type { LoadedDoc } from '../src/lib/docs/docCache';
import { Overlay } from '../src/lib/overlay/overlay';
import { RecallSession } from '../src/lib/overlay/session';
import { DEFAULT_SETTINGS, type Settings } from '../src/lib/storage/settings';
import { memoryStore } from '../src/lib/storage/store';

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
const settings: Settings = { ...DEFAULT_SETTINGS };
const session = new RecallSession({
  docKey: 'playground',
  store: memoryStore(),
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
Object.assign(window, { session });
