import { countWords } from '../grading/normalize';
import type { Band, GradeResult, SourceUnitResult, UnitStatus } from '../grading/types';
import type { Settings } from '../storage/settings';
import { formatTime, h, pct, plural, renderMarked } from './dom';
import { AUTO_SCOPE, AUTO_SCOPE_LABEL } from './scope';
import type { RecallSession } from './session';

const BAND_LABEL: Record<Band, string> = {
  strong: 'Strong recall',
  'getting-there': 'Getting there',
  'review-again': 'Review again',
  empty: 'Nothing written yet',
};

const STATUS_LABEL: Record<UnitStatus, string> = {
  recalled: 'Recalled',
  partial: 'Partly',
  missed: 'Missed',
};

export function loadingView(): HTMLElement {
  return h(
    'div',
    { class: 'dir-center', role: 'status' },
    h('p', { class: 'dir-muted', text: 'Reading the doc…' }),
  );
}

export function errorView(session: RecallSession): HTMLElement {
  const paste = h('textarea', {
    class: 'dir-paste',
    placeholder: 'Paste the text you are studying here. Lines starting with # become sections.',
    'aria-label': 'Text to study',
  });
  return h(
    'div',
    { class: 'dir-center dir-error' },
    h('p', {
      class: 'dir-error-msg',
      role: 'alert',
      text: session.state.error ?? 'Something went wrong.',
    }),
    h(
      'div',
      { class: 'dir-row' },
      h('button', { class: 'dir-btn', onclick: () => void session.refresh(), text: 'Try again' }),
      h('button', { class: 'dir-btn', onclick: () => void session.close(), text: 'Close' }),
    ),
    paste,
    h('button', {
      class: 'dir-btn dir-primary',
      onclick: () => void session.usePastedText(paste.value),
      text: 'Use this text',
    }),
  );
}

function scopeSelect(session: RecallSession): HTMLSelectElement {
  const st = session.state;
  const select = h(
    'select',
    {
      class: 'dir-select',
      'aria-label': 'What to recall',
      onchange: (e: Event) => void session.setScope((e.target as HTMLSelectElement).value || null),
    },
    h('option', { value: '', text: 'Whole doc' }),
    h('option', { value: AUTO_SCOPE, text: `${AUTO_SCOPE_LABEL} (auto)` }),
    st.sections.map((o) =>
      h('option', {
        value: o.id,
        text: `${'  '.repeat(Math.max(0, o.level - 1))}${o.label} (${o.words} words)`,
      }),
    ),
  );
  select.value = st.scopeId ?? '';
  return select;
}

export interface RecallViewRefs {
  root: HTMLElement;
  textarea: HTMLTextAreaElement;
  timer: HTMLElement;
  words: HTMLElement;
  peeks: HTMLElement;
}

export function recallView(session: RecallSession, settings: Settings): RecallViewRefs {
  const st = session.state;
  const timer = h('span', { title: 'Time', text: formatTime(session.elapsedMs) });
  const words = h('span', { text: plural(countWords(st.draft), 'word') });
  const peeks = h('span', { text: plural(st.peeks, 'peek') });
  const what =
    st.scopeId === null
      ? 'this doc'
      : st.scopeId === AUTO_SCOPE
        ? 'any part of this doc'
        : `"${session.scopeLabel}"`;
  const textarea = h('textarea', {
    class: 'dir-recall',
    placeholder: `Type everything you remember from ${what}…`,
    'aria-label': 'Your recall',
    spellcheck: 'false',
    value: st.draft,
    oninput: (e: Event) => session.setDraft((e.target as HTMLTextAreaElement).value),
  });
  const tabHint = settings.tabBehavior === 'check' ? 'Tab: check' : 'Ctrl+Enter: check';

  const root = h(
    'div',
    { class: 'dir-view dir-recall-view' },
    h(
      'header',
      { class: 'dir-bar' },
      h(
        'div',
        { class: 'dir-row dir-grow' },
        h('strong', { class: 'dir-title', title: st.docTitle, text: st.docTitle }),
        scopeSelect(session),
        st.source === 'paste' ? h('span', { class: 'dir-tag', text: 'Pasted text' }) : null,
        h('button', {
          class: 'dir-btn dir-icon',
          title: 'Reload the doc text',
          'aria-label': 'Reload the doc text',
          onclick: () => void session.refresh(),
          text: '↻',
        }),
      ),
      h('div', { class: 'dir-stats' }, timer, ' · ', words, ' · ', peeks),
    ),
    textarea,
    h(
      'footer',
      { class: 'dir-bar' },
      h('span', { class: 'dir-muted', text: `${tabHint} · Esc: close` }),
      h(
        'div',
        { class: 'dir-row' },
        h('button', {
          class: 'dir-btn',
          'data-action': 'peek',
          title: 'Hold to show the doc (counts as a peek)',
          text: 'Hold to peek',
        }),
        h('button', { class: 'dir-btn', onclick: () => void session.close(), text: 'Close' }),
        h('button', {
          class: 'dir-btn dir-primary',
          onclick: () => void session.check(),
          text: 'Check',
        }),
      ),
    ),
  );
  return { root, textarea, timer, words, peeks };
}

function unitDiff(u: SourceUnitResult): HTMLElement | null {
  if (!u.recallIndices.length || !u.diff.ops.length || u.status === 'recalled') return null;
  const parts = u.diff.ops.map((o) => {
    if (o.op === 'equal') return h('span', { text: `${u.diff.source[o.a!]!.text} ` });
    if (o.op === 'delete')
      return h('del', { title: 'In the doc, not in yours', text: u.diff.source[o.a!]!.text }, ' ');
    return h('ins', { title: 'In yours, not in the doc', text: u.diff.recall[o.b!]!.text }, ' ');
  });
  return h(
    'details',
    { class: 'dir-diff' },
    h('summary', { text: 'Word by word' }),
    h('p', {}, parts),
  );
}

export function reviewView(session: RecallSession, result: GradeResult): HTMLElement {
  const st = session.state;
  const source = session.sourceText();
  const recall = st.draft;
  const s = result.stats;

  const header = h(
    'header',
    { class: 'dir-review-head' },
    h(
      'div',
      {
        class: `dir-score dir-band-${result.band}`,
        role: 'img',
        'aria-label': `Score ${result.overall} out of 100`,
      },
      String(result.overall),
    ),
    h(
      'div',
      { class: 'dir-grow' },
      h('h2', { class: 'dir-h2', text: BAND_LABEL[result.band] }),
      h(
        'p',
        { class: 'dir-muted' },
        `Coverage ${pct(result.coverage)} · Accuracy ${pct(result.accuracy)} · ${formatTime(session.elapsedMs)}`,
        result.peekPenalty ? ` · ${plural(st.peeks, 'peek')} (−${result.peekPenalty})` : '',
      ),
      h(
        'p',
        { class: 'dir-muted' },
        `${s.recalled} recalled · ${s.partial} partly · ${s.missed} missed`,
        s.intrusions ? ` · ${plural(s.intrusions, 'line')} not in the doc` : '',
      ),
      session.detectedNote
        ? h('p', { class: 'dir-muted dir-detected', text: session.detectedNote })
        : null,
    ),
    h(
      'div',
      { class: 'dir-row dir-wrap' },
      h('button', {
        class: 'dir-btn dir-primary',
        onclick: () => void session.tryAgain(),
        text: 'Try again',
      }),
      h('button', {
        class: 'dir-btn',
        title: 'Shift+Tab',
        onclick: () => session.backToRecall(),
        text: 'Keep editing',
      }),
      h('button', { class: 'dir-btn', onclick: () => session.toggleShowDoc(), text: 'Show doc' }),
      h('button', { class: 'dir-btn', onclick: () => void session.close(), text: 'Close' }),
    ),
  );

  const keyTerms = result.missingKeyTerms.length
    ? h(
        'section',
        { class: 'dir-keyterms' },
        h('h3', { class: 'dir-h3', text: 'Key terms you left out' }),
        h(
          'div',
          { class: 'dir-row dir-wrap' },
          result.missingKeyTerms.map((t) => h('span', { class: 'dir-chip', text: t })),
        ),
      )
    : null;

  const sourceCol = h(
    'section',
    { class: 'dir-col', 'aria-label': 'The doc' },
    h('h3', { class: 'dir-h3', text: 'The doc' }),
    result.sourceUnits.map((u) =>
      h(
        'div',
        { class: `dir-unit dir-unit-${u.status}` },
        h('span', { class: `dir-badge dir-badge-${u.status}`, text: STATUS_LABEL[u.status] }),
        h('p', {}, renderMarked(source, u.start, u.end, u.marks)),
        unitDiff(u),
      ),
    ),
  );

  const recallCol = h(
    'section',
    { class: 'dir-col', 'aria-label': 'What you wrote' },
    h('h3', { class: 'dir-h3', text: 'What you wrote' }),
    result.recallUnits.length
      ? result.recallUnits.map((u) =>
          h(
            'div',
            { class: `dir-unit${u.isIntrusion ? ' dir-unit-extra' : ''}` },
            u.isIntrusion
              ? h('span', { class: 'dir-badge dir-badge-extra', text: 'Not in the doc' })
              : null,
            h('p', {}, renderMarked(recall, u.start, u.end, u.marks)),
          ),
        )
      : h('p', { class: 'dir-muted', text: 'Nothing written.' }),
  );

  const legend = h(
    'p',
    { class: 'dir-legend dir-muted' },
    h('span', { class: 'm-missing', text: 'missed word' }),
    h('span', { class: 'm-extra', text: 'not in the doc' }),
  );

  return h(
    'div',
    {
      class: 'dir-view dir-review-view',
      tabindex: '-1',
      'aria-label': `Results: ${result.overall} out of 100, ${BAND_LABEL[result.band]}. Shift+Tab to keep editing.`,
    },
    header,
    // The overlay fills this with the AI check (updated in place, see Overlay.renderAi).
    h('div', { class: 'dir-ai-slot' }),
    keyTerms,
    legend,
    h('div', { class: 'dir-cols' }, sourceCol, recallCol),
  );
}
