export interface Token {
  /** Original surface text of the word this token came from. */
  raw: string;
  /** Normalized form: NFKC, lowercase, contractions expanded, number words as digits. */
  norm: string;
  /** Light stem of `norm` (numbers unchanged). */
  stem: string;
  /** Offsets of `raw` in the original text. Expanded contractions share offsets. */
  start: number;
  end: number;
  isNumber: boolean;
  isStop: boolean;
  capitalized: boolean;
  /** All caps, e.g. ATP, NADPH. */
  acronym: boolean;
}

export interface Span {
  text: string;
  start: number;
  end: number;
}

export type Strictness = 'lenient' | 'normal' | 'strict';

export interface GradeOptions {
  strictness?: Strictness;
  /** Number of times the user peeked at the doc. */
  peeks?: number;
  /** Subtract points for peeks (default true). */
  peekPenalty?: boolean;
}

export type SourceMarkStatus = 'found' | 'missing' | 'neutral';
export type RecallMarkStatus = 'found' | 'extra' | 'neutral';

export interface TextMark<S extends string> {
  start: number;
  end: number;
  status: S;
}

export interface DiffOp {
  op: 'equal' | 'delete' | 'insert';
  /** Index into the source-side sequence (for equal/delete). */
  a?: number;
  /** Index into the recall-side sequence (for equal/insert). */
  b?: number;
}

export type UnitStatus = 'recalled' | 'partial' | 'missed';

export interface SourceUnitResult extends Span {
  index: number;
  /** Similarity to the matched recall text, 0..1. */
  sim: number;
  /** Credit after strictness thresholds, 0..1. */
  credit: number;
  status: UnitStatus;
  /** Indices of recall units matched to this source unit. */
  recallIndices: number[];
  /** Per-word marks (offsets into the full source text). */
  marks: TextMark<SourceMarkStatus>[];
  /** Ordered word diff against the matched recall units (offsets via `diffTokens`). */
  diff: { ops: DiffOp[]; source: Span[]; recall: Span[] };
}

export interface RecallUnitResult extends Span {
  index: number;
  /** Share of this unit's content (by weight) that appears in the source, 0..1. */
  explained: number;
  /** Mostly not in the source: possibly wrong or outside knowledge. */
  isIntrusion: boolean;
  marks: TextMark<RecallMarkStatus>[];
}

export type Band = 'strong' | 'getting-there' | 'review-again' | 'empty';

export interface GradeResult {
  /** 0..100 after peek penalty. */
  overall: number;
  /** Weighted share of source ideas recalled, 0..1. */
  coverage: number;
  /** Share of recall content that is in the source, 0..1. */
  accuracy: number;
  band: Band;
  peekPenalty: number;
  sourceUnits: SourceUnitResult[];
  recallUnits: RecallUnitResult[];
  /** Important source terms (names, numbers, long words) absent from the recall. */
  missingKeyTerms: string[];
  stats: {
    recalled: number;
    partial: number;
    missed: number;
    intrusions: number;
    sourceWords: number;
    recallWords: number;
  };
}
