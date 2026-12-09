import type { AiState } from '../messaging';
import { h, plural } from '../overlay/dom';
import type { AiIdea, AiReport } from './report';

/**
 * The AI report as DOM, shared by the overlay (prefix "dir-") and the side panel
 * (prefix ""). Each stylesheet styles the `${p}ai-*` classes.
 */
export interface AiViewOptions {
  prefix: string;
  /** Show the "Check with AI" / retry button (results shown, AI turned on). */
  canRun: boolean;
  onRun: () => void;
}

const STATUS_LABEL: Record<AiIdea['status'], string> = {
  missed: 'Missed',
  partial: 'Partly',
  recalled: 'Recalled',
};
const ORDER: Record<AiIdea['status'], number> = { missed: 0, partial: 1, recalled: 2 };
const WEIGHT: Record<AiIdea['importance'], number> = { high: 0, medium: 1, low: 2 };

export function aiView(ai: AiState | null, o: AiViewOptions): HTMLElement | null {
  const p = o.prefix;
  const runBtn = (text: string) =>
    h('button', { class: `${p}btn ${p}ai-run`, text, onclick: () => o.onRun() });

  if (!ai) {
    return o.canRun
      ? h(
          'section',
          { class: `${p}ai ${p}ai-idle` },
          h('p', { class: `${p}muted`, text: 'Get feedback on meaning, not just wording.' }),
          runBtn('Check with AI'),
        )
      : null;
  }
  if (ai.status === 'loading') {
    return h(
      'section',
      { class: `${p}ai`, 'aria-busy': 'true' },
      h('p', {
        class: `${p}muted`,
        role: 'status',
        text: 'Asking DeepSeek… (your score above is ready)',
      }),
    );
  }
  if (ai.status === 'error') {
    return h(
      'section',
      { class: `${p}ai` },
      h('p', { class: `${p}ai-error`, role: 'alert', text: ai.error }),
      o.canRun ? runBtn('Try AI check again') : null,
    );
  }
  return reportView(ai.report, p);
}

function reportView(r: AiReport, p: string): HTMLElement {
  const ideas = [...r.ideas].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || WEIGHT[a.importance] - WEIGHT[b.importance],
  );
  const toWork = ideas.filter((i) => i.status !== 'recalled');
  const recalled = ideas.filter((i) => i.status === 'recalled');
  const ideaItem = (i: AiIdea) =>
    h(
      'li',
      { class: `${p}ai-idea ${p}ai-${i.status}` },
      h('span', { class: `${p}ai-tag`, text: STATUS_LABEL[i.status] }),
      h(
        'span',
        {},
        h('strong', { text: i.idea }),
        i.importance === 'high' ? h('span', { class: `${p}ai-key`, text: ' key idea' }) : null,
        i.note ? h('span', { class: `${p}muted`, text: ` ${i.note}` }) : null,
      ),
    );

  return h(
    'section',
    { class: `${p}ai`, 'aria-label': 'AI check' },
    h(
      'div',
      { class: `${p}ai-head` },
      h('span', {
        class: `${p}ai-score`,
        title: 'AI score (meaning-based)',
        text: String(r.score),
      }),
      h(
        'div',
        {},
        h('h3', { class: `${p}ai-title`, text: 'AI check' }),
        r.summary ? h('p', { text: r.summary }) : null,
      ),
    ),
    toWork.length ? h('ul', { class: `${p}ai-ideas` }, toWork.map(ideaItem)) : null,
    recalled.length
      ? h(
          'details',
          {},
          h('summary', { text: `${plural(recalled.length, 'idea')} recalled` }),
          h('ul', { class: `${p}ai-ideas` }, recalled.map(ideaItem)),
        )
      : null,
    r.errors.length
      ? h(
          'div',
          {},
          h('h4', { class: `${p}ai-sub`, text: 'Mistakes' }),
          h(
            'ul',
            { class: `${p}ai-errors` },
            r.errors.map((e) =>
              h(
                'li',
                {},
                e.recall_quote ? h('q', { text: e.recall_quote }) : null,
                e.source_quote ? [' → the doc says ', h('q', { text: e.source_quote })] : null,
                e.explanation ? h('div', { class: `${p}muted`, text: e.explanation }) : null,
              ),
            ),
          ),
        )
      : null,
    r.extras.length
      ? h(
          'div',
          {},
          h('h4', { class: `${p}ai-sub`, text: 'Not in the doc (not counted against you)' }),
          h(
            'ul',
            { class: `${p}ai-extras` },
            r.extras.map((x) => h('li', { text: x })),
          ),
        )
      : null,
    r.study_tip
      ? h('p', { class: `${p}ai-tip` }, h('strong', { text: 'Next time: ' }), r.study_tip)
      : null,
  );
}
