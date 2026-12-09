/** The AI check's answer (plan §4.1). Validated by `parseAiReport` before use. */
export type IdeaStatus = 'recalled' | 'partial' | 'missed';
export type Importance = 'high' | 'medium' | 'low';

export interface AiIdea {
  idea: string;
  status: IdeaStatus;
  importance: Importance;
  note: string;
}

export interface AiError {
  recall_quote: string;
  source_quote: string;
  explanation: string;
}

export interface AiReport {
  score: number;
  summary: string;
  ideas: AiIdea[];
  errors: AiError[];
  extras: string[];
  study_tip: string;
}

const STATUS = new Set<string>(['recalled', 'partial', 'missed']);
const IMPORTANCE = new Set<string>(['high', 'medium', 'low']);

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const str = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');

/**
 * Parse and validate the model's JSON. Returns null when it isn't usable (blank, not JSON,
 * wrong shape), which triggers one retry. Small slips are repaired instead of rejected:
 * a missing optional list becomes [], an unknown importance becomes "medium", the score
 * is rounded and clamped. Malformed list items are dropped.
 */
export function parseAiReport(content: string | null | undefined): AiReport | null {
  if (!content || !content.trim()) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const score = typeof raw.score === 'number' ? raw.score : Number(raw.score);
  if (!Number.isFinite(score) || !Array.isArray(raw.ideas)) return null;

  const ideas: AiIdea[] = raw.ideas.flatMap((i): AiIdea[] => {
    if (!isObject(i) || !str(i.idea) || !STATUS.has(i.status as string)) return [];
    return [
      {
        idea: str(i.idea),
        status: i.status as IdeaStatus,
        importance: IMPORTANCE.has(i.importance as string)
          ? (i.importance as Importance)
          : 'medium',
        note: str(i.note),
      },
    ];
  });
  const errors: AiError[] = (Array.isArray(raw.errors) ? raw.errors : []).flatMap((e): AiError[] =>
    isObject(e) && (str(e.recall_quote) || str(e.explanation))
      ? [
          {
            recall_quote: str(e.recall_quote),
            source_quote: str(e.source_quote),
            explanation: str(e.explanation),
          },
        ]
      : [],
  );
  const extras = (Array.isArray(raw.extras) ? raw.extras : []).map(str).filter(Boolean);

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    summary: str(raw.summary),
    ideas,
    errors,
    extras,
    study_tip: str(raw.study_tip),
  };
}
