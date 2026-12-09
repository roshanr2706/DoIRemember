import type { Band } from '../grading/types';
import { formatTime, h } from '../overlay/dom';
import { aiView } from '../ai/render';
import { AUTO_SCOPE, AUTO_SCOPE_LABEL } from '../overlay/scope';
import type { Attempt } from '../storage/history';
import type { Settings } from '../storage/settings';
import type { PanelController, PanelModel } from './controller';

/** Two non-breaking spaces (plain spaces collapse in <option>). */
const INDENT = String.fromCharCode(160, 160);

/** View-only state that must survive re-renders. */
const ui = { settingsOpen: false, confirmClear: false, showKey: false };

const BAND_LABEL: Record<Band, string> = {
  strong: 'Strong',
  'getting-there': 'Getting there',
  'review-again': 'Review again',
  empty: 'Empty',
};

const MODE_LABEL: Record<string, string> = {
  off: 'Not started',
  loading: 'Loading the doc…',
  error: 'Could not read the doc',
  recall: 'Recalling',
  review: 'Showing results',
};

let renderPanelAgain = () => {};

/**
 * Render the whole panel into `root`. Called on every model change; the element that
 * had focus (by `data-focus` key) gets focus and caret back, so live updates from the
 * Docs tab never interrupt typing or a keyboard user.
 */
export function renderPanel(root: HTMLElement, c: PanelController): void {
  renderPanelAgain = () => renderPanel(root, c);
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active && root.contains(active) ? active.dataset.focus : undefined;
  const sel =
    active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement
      ? [active.selectionStart, active.selectionEnd]
      : null;
  const scrollY = root.scrollTop;

  const m = c.model;
  root.replaceChildren(
    header(m),
    ...body(m, c),
    settingsSection(m, c),
    h('footer', { class: 'foot' }, shortcutsLine(m, c)),
  );

  root.scrollTop = scrollY;
  if (focusKey) {
    const el = root.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`);
    el?.focus();
    if (sel && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) {
      try {
        el.setSelectionRange(sel[0] ?? null, sel[1] ?? null);
      } catch {
        /* inputs like checkboxes have no selection */
      }
    }
  }
}

function header(m: PanelModel): HTMLElement {
  return h(
    'header',
    { class: 'head' },
    h('h1', { text: 'DoIRemember' }),
    m.doc ? h('p', { class: 'doc-title', text: m.doc.docTitle || 'Untitled doc' }) : null,
  );
}

function body(m: PanelModel, c: PanelController): HTMLElement[] {
  switch (m.status) {
    case 'loading':
      return [notice('Loading…')];
    case 'no-doc':
      return [notice('Open a Google Doc in this window to start recalling it.')];
    case 'no-receiver':
      return [
        notice(
          'This doc was open before DoIRemember was installed or updated. Reload the page to use it here.',
          h('button', { class: 'btn primary', text: 'Reload page', onclick: () => c.reloadTab() }),
        ),
      ];
    case 'ready':
      return m.doc ? [docSection(m, c), controlsSection(m, c), historySection(m, c)] : [];
  }
}

function notice(text: string, ...extra: HTMLElement[]): HTMLElement {
  return h('section', { class: 'card notice' }, h('p', { text }), ...extra);
}

function docSection(m: PanelModel, c: PanelController): HTMLElement {
  const doc = m.doc!;
  const busy = doc.mode === 'loading';
  const picker = h(
    'select',
    {
      'data-focus': 'scope',
      'aria-label': 'Part of the doc to recall',
      disabled: busy || doc.sections.length === 0,
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        void c.send({ type: 'recall/setScope', scopeId: v || null });
      },
    },
    h('option', { value: '', text: 'Whole doc' }),
    h('option', { value: AUTO_SCOPE, text: `${AUTO_SCOPE_LABEL} (auto)` }),
    doc.sections.map((s) =>
      h('option', {
        value: s.id,
        text: `${INDENT.repeat(Math.max(0, s.level - 1))}${s.label} (${s.words} words)`,
      }),
    ),
  );
  picker.value = doc.scopeId ?? '';

  return h(
    'section',
    { class: 'card' },
    h('h2', { text: 'Recall' }),
    h('label', { class: 'field' }, h('span', { text: 'Part' }), picker),
    h(
      'p',
      { class: 'muted small' },
      doc.source === 'paste' ? 'Using pasted text. ' : null,
      doc.sections.length === 0 && doc.source
        ? 'No headings found, so the whole doc is used. '
        : null,
    ),
    h(
      'div',
      { class: 'row' },
      h('button', {
        class: 'btn',
        'data-focus': 'refresh',
        text: 'Refresh text',
        disabled: busy,
        title: 'Read the doc again (after you edit it)',
        onclick: () => void c.send({ type: 'recall/refresh' }),
      }),
      h('button', {
        class: 'btn link',
        'data-focus': 'paste-toggle',
        text: m.pasteOpen ? 'Cancel paste' : 'Paste text instead',
        'aria-expanded': String(m.pasteOpen),
        onclick: () => c.setPasteOpen(!m.pasteOpen),
      }),
    ),
    m.pasteOpen ? pasteBox(m, c) : null,
  );
}

function pasteBox(m: PanelModel, c: PanelController): HTMLElement {
  return h(
    'div',
    { class: 'paste' },
    h('textarea', {
      'data-focus': 'paste',
      rows: 6,
      placeholder: 'Paste the text you are studying. Lines starting with # become sections.',
      'aria-label': 'Text to study',
      value: m.pasteText,
      oninput: (e: Event) => c.setPasteText((e.target as HTMLTextAreaElement).value),
    }),
    h('button', {
      class: 'btn primary',
      'data-focus': 'paste-use',
      text: 'Use this text',
      onclick: () => void c.usePaste(),
    }),
  );
}

function controlsSection(m: PanelModel, c: PanelController): HTMLElement {
  const doc = m.doc!;
  const btn = (key: string, text: string, onclick: () => void, primary = false, title?: string) =>
    h('button', {
      class: primary ? 'btn primary' : 'btn',
      'data-focus': key,
      text,
      title,
      onclick,
    });
  const send =
    (type: 'recall/open' | 'recall/close' | 'recall/peek' | 'recall/check' | 'recall/reset') =>
    () =>
      void c.send({ type });

  let buttons: HTMLElement[];
  switch (doc.mode) {
    case 'recall':
      buttons = [
        btn('check', 'Check', send('recall/check'), true),
        btn(
          'peek',
          'Peek',
          send('recall/peek'),
          false,
          'Show the doc for a moment (counts as a peek)',
        ),
        btn('reset', 'Start over', send('recall/reset'), false, 'Clear what you typed'),
        btn('close', 'Close', send('recall/close')),
      ];
      break;
    case 'review':
      buttons = [
        btn('reset', 'Try again', send('recall/reset'), true),
        btn('close', 'Close', send('recall/close')),
      ];
      break;
    case 'loading':
      buttons = [];
      break;
    default:
      buttons = [btn('open', 'Start recall', send('recall/open'), true)];
  }

  const status: (string | HTMLElement)[] = [MODE_LABEL[doc.mode] ?? doc.mode];
  if (doc.mode === 'recall') {
    status.push(` · ${doc.draftWords} words · ${doc.peeks} peeks`);
  }
  if (doc.mode === 'review' && doc.lastScore) {
    status.push(' · ', scoreChip(doc.lastScore.overall, doc.lastScore.band));
  }

  return h(
    'section',
    { class: 'card' },
    h('p', { class: 'status', role: 'status' }, ...status),
    m.error ? h('p', { class: 'error', role: 'alert', text: m.error }) : null,
    buttons.length ? h('div', { class: 'row' }, buttons) : null,
    doc.mode === 'review'
      ? aiView(doc.ai, {
          prefix: '',
          canRun: m.settings.aiEnabled,
          onRun: () => void c.send({ type: 'recall/runAi' }),
        })
      : null,
  );
}

function scoreChip(score: number, band: Band): HTMLElement {
  return h('span', { class: `chip band-${band}`, title: BAND_LABEL[band], text: String(score) });
}

function historySection(m: PanelModel, c: PanelController): HTMLElement {
  const items = c.visibleAttempts();
  const scopeLabel = m.doc?.scopeLabel ?? 'Whole doc';
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'row spread' },
      h('h2', { text: 'History' }),
      h(
        'label',
        { class: 'check small' },
        h('input', {
          type: 'checkbox',
          'data-focus': 'show-all',
          checked: m.showAllAttempts,
          onchange: (e: Event) => c.setShowAll((e.target as HTMLInputElement).checked),
        }),
        'All parts',
      ),
    ),
    items.length === 0
      ? h('p', {
          class: 'muted small',
          text: m.showAllAttempts
            ? 'No attempts yet for this doc.'
            : `No attempts yet for ${scopeLabel}.`,
        })
      : h(
          'ol',
          { class: 'history' },
          items.map((a, i) => historyItem(a, i, m.showAllAttempts, c)),
        ),
    m.attempts.length
      ? h('button', {
          class: 'btn link danger small',
          'data-focus': 'clear-history',
          text: ui.confirmClear
            ? 'Click again to delete all attempts for this doc'
            : 'Clear history for this doc',
          onblur: () => {
            if (!ui.confirmClear) return;
            ui.confirmClear = false;
            renderPanelAgain();
          },
          onclick: () => {
            if (ui.confirmClear) {
              ui.confirmClear = false;
              void c.clearHistory();
            } else {
              ui.confirmClear = true;
              renderPanelAgain();
            }
          },
        })
      : null,
  );
}

function historyItem(a: Attempt, i: number, showScope: boolean, c: PanelController): HTMLElement {
  return h(
    'li',
    {},
    h(
      'button',
      {
        class: 'attempt',
        'data-focus': `attempt-${i}`,
        title: 'Show this attempt in the doc',
        onclick: () => void c.viewAttempt(a),
      },
      scoreChip(a.overall, a.band),
      h(
        'span',
        { class: 'attempt-meta' },
        h('span', { text: formatWhen(a.at) }),
        h('span', {
          class: 'muted small',
          text: [
            showScope ? a.scopeLabel : null,
            formatTime(a.elapsedMs),
            a.peeks ? `${a.peeks} peeks` : null,
            a.strictness !== 'normal' ? a.strictness : null,
          ]
            .filter(Boolean)
            .join(' · '),
        }),
      ),
    ),
  );
}

function formatWhen(at: number): string {
  const d = new Date(at);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`;
}

function settingsSection(m: PanelModel, c: PanelController): HTMLElement {
  const s = m.settings;
  const select = <K extends keyof Settings>(
    key: K,
    label: string,
    options: [Settings[K] & string, string][],
    hint?: string,
  ) => {
    const el = h(
      'select',
      {
        'data-focus': `set-${key}`,
        onchange: (e: Event) =>
          void c.updateSettings({
            [key]: (e.target as HTMLSelectElement).value,
          } as Partial<Settings>),
      },
      options.map(([v, t]) => h('option', { value: v, text: t })),
    );
    el.value = String(s[key]);
    return h(
      'label',
      { class: 'field' },
      h('span', { text: label }),
      el,
      hint ? h('small', { class: 'muted', text: hint }) : null,
    );
  };
  const toggle = (key: 'peekPenalty' | 'showPill', label: string) =>
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        'data-focus': `set-${key}`,
        checked: s[key],
        onchange: (e: Event) =>
          void c.updateSettings({ [key]: (e.target as HTMLInputElement).checked }),
      }),
      label,
    );

  return h(
    'details',
    {
      class: 'card settings',
      open: ui.settingsOpen,
      ontoggle: (e: Event) => (ui.settingsOpen = (e.target as HTMLDetailsElement).open),
    },
    h('summary', {}, h('h2', { text: 'Settings' })),
    select(
      'strictness',
      'Grading',
      [
        ['lenient', 'Lenient'],
        ['normal', 'Normal'],
        ['strict', 'Strict'],
      ],
      'How close your words must be to count an idea as remembered.',
    ),
    select('tabBehavior', 'Tab key in the recall box', [
      ['check', 'Checks my answer'],
      ['insert', 'Types a tab (Ctrl+Enter checks)'],
    ]),
    select('coverStyle', 'Cover', [
      ['opaque', 'Solid'],
      ['blur', 'Blurred'],
    ]),
    toggle('peekPenalty', 'Peeking costs 2 points each'),
    toggle('showPill', 'Show the Recall button on Docs pages'),
    aiSettings(m, c),
  );
}

function shortcutsLine(m: PanelModel, c: PanelController): HTMLElement {
  return h(
    'p',
    { class: 'muted small' },
    'Shortcuts: ',
    h('kbd', { text: m.shortcuts.toggle }),
    ' cover/uncover, ',
    h('kbd', { text: m.shortcuts.peek }),
    ' peek. ',
    h('button', {
      class: 'btn link small',
      'data-focus': 'shortcuts',
      text: 'Change',
      onclick: () => c.openShortcutsPage(),
    }),
  );
}

function aiSettings(m: PanelModel, c: PanelController): HTMLElement {
  const s = m.settings;
  const on = s.aiEnabled;
  const test = m.aiKeyTest;
  return h(
    'div',
    { class: 'ai-settings' },
    h('h3', { class: 'sub', text: 'AI check (optional)' }),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        'data-focus': 'set-aiEnabled',
        checked: on,
        onchange: (e: Event) => void c.setAiEnabled((e.target as HTMLInputElement).checked),
      }),
      'Check my answers with DeepSeek too',
    ),
    m.aiNotice ? h('p', { class: 'error small', role: 'alert', text: m.aiNotice }) : null,
    on && !m.aiPermission
      ? h('p', {
          class: 'error small',
          text: 'Permission to reach DeepSeek is missing. Turn this off and on again.',
        })
      : null,
    on
      ? [
          h(
            'label',
            { class: 'field' },
            h('span', { text: 'DeepSeek API key' }),
            h(
              'div',
              { class: 'row nowrap' },
              h('input', {
                type: ui.showKey ? 'text' : 'password',
                class: 'key',
                'data-focus': 'ai-key',
                autocomplete: 'off',
                spellcheck: 'false',
                placeholder: 'sk-…',
                value: m.aiKey,
                oninput: (e: Event) => c.setAiKeyDraft((e.target as HTMLInputElement).value),
                onchange: () => void c.saveAiKey(),
              }),
              h('button', {
                class: 'btn',
                'data-focus': 'ai-key-show',
                text: ui.showKey ? 'Hide' : 'Show',
                'aria-pressed': String(ui.showKey),
                onclick: () => {
                  ui.showKey = !ui.showKey;
                  renderPanelAgain();
                },
              }),
            ),
            h(
              'small',
              { class: 'muted' },
              'Stored only on this computer. ',
              h('button', {
                class: 'btn link small',
                'data-focus': 'ai-key-get',
                text: 'Get a key',
                onclick: () => c.openKeysPage(),
              }),
            ),
          ),
          h(
            'div',
            { class: 'row' },
            h('button', {
              class: 'btn',
              'data-focus': 'ai-key-test',
              text: test === 'testing' ? 'Testing…' : 'Test key',
              disabled: test === 'testing',
              onclick: () => void c.testAiKey(),
            }),
            test && test !== 'testing'
              ? h('span', {
                  class: `small ${test.ok ? 'ok' : 'bad'}`,
                  role: 'status',
                  text: test.message,
                })
              : null,
          ),
          h(
            'label',
            { class: 'field', style: 'margin-top: 10px' },
            h('span', { text: 'Feedback' }),
            (() => {
              const el = h(
                'select',
                {
                  'data-focus': 'set-aiDetail',
                  onchange: (e: Event) =>
                    void c.updateSettings({
                      aiDetail: (e.target as HTMLSelectElement).value as Settings['aiDetail'],
                    }),
                },
                h('option', { value: 'brief', text: 'Brief' }),
                h('option', { value: 'detailed', text: 'Detailed' }),
              );
              el.value = s.aiDetail;
              return el;
            })(),
          ),
        ]
      : null,
    h('p', {
      class: 'muted small',
      text: 'When the AI check is on, the part of the doc you are studying and what you typed are sent to DeepSeek using your key. Each check costs a fraction of a cent.',
    }),
  );
}
