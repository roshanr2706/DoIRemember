import { alignUnits } from './align';
import { lcsDiff } from './diff';
import { countWords, tokenize } from './normalize';
import { segmentUnits } from './segment';
import { makeCanonicalizer, unitFeatures } from './similarity';
import type {
  Band,
  GradeOptions,
  GradeResult,
  RecallMarkStatus,
  RecallUnitResult,
  SourceMarkStatus,
  SourceUnitResult,
  Span,
  Strictness,
  TextMark,
  Token,
} from './types';
import { computeTermInfo, STOP_WEIGHT, UNKNOWN_WEIGHT } from './weights';

/** Similarity thresholds: >= recalled counts fully, < missed counts zero, linear between. */
export const THRESHOLDS: Record<Strictness, { recalled: number; missed: number }> = {
  lenient: { recalled: 0.65, missed: 0.3 },
  normal: { recalled: 0.75, missed: 0.4 },
  strict: { recalled: 0.85, missed: 0.5 },
};

const INTRUSION_BELOW = 0.5;
const PEEK_POINTS = 2;
const PEEK_CAP = 20;
const MAX_KEY_TERMS = 15;

function tokenizeSpan(span: Span): Token[] {
  return tokenize(span.text).map((t) => ({
    ...t,
    start: t.start + span.start,
    end: t.end + span.start,
  }));
}

/** One mark per word (expanded contractions share offsets; keep the most informative status). */
function wordMarks<S extends string>(
  tokens: Token[],
  status: (t: Token, i: number) => S,
  rank: (s: S) => number,
): TextMark<S>[] {
  const out: TextMark<S>[] = [];
  tokens.forEach((t, i) => {
    const s = status(t, i);
    const last = out[out.length - 1];
    if (last && last.start === t.start) {
      if (rank(s) > rank(last.status)) last.status = s;
    } else out.push({ start: t.start, end: t.end, status: s });
  });
  return out;
}

function bandFor(overall: number): Band {
  if (overall >= 85) return 'strong';
  if (overall >= 60) return 'getting-there';
  return 'review-again';
}

/**
 * Grade a free-recall attempt against the source text. Pure: no DOM, no chrome APIs.
 * See plan.md §3 for the algorithm.
 */
export function gradeRecall(source: string, recall: string, opts: GradeOptions = {}): GradeResult {
  const th = THRESHOLDS[opts.strictness ?? 'normal'];

  const srcSpans = segmentUnits(source);
  const recSpans = segmentUnits(recall);
  const srcToks = srcSpans.map(tokenizeSpan);
  const recToks = recSpans.map(tokenizeSpan);

  const info = computeTermInfo(srcToks);
  const canon = makeCanonicalizer(info.keys());
  const srcIds = srcToks.map((ts) => ts.map((t) => t.stem));
  const recIds = recToks.map((ts) => ts.map((t) => canon(t.stem)));
  const weightOf = (id: string, t: Token) =>
    info.get(id)?.weight ?? (t.isStop ? STOP_WEIGHT : UNKNOWN_WEIGHT);

  const srcF = srcToks.map((ts, i) => unitFeatures(ts, srcIds[i]!, weightOf));
  const recF = recToks.map((ts, i) => unitFeatures(ts, recIds[i]!, weightOf));
  const { assigned, sims } = alignUnits(srcF, recF);

  // --- Source side: coverage ---
  let weightSum = 0;
  let creditSum = 0;
  const sourceUnits: SourceUnitResult[] = srcSpans.map((span, i) => {
    const sim = Math.min(1, sims[i]!);
    const matched = new Set(assigned[i]!.flatMap((r) => recIds[r]!));
    // A missing key term (name, number, technical word) means the idea is not fully
    // recalled even if the rest matches: credit is then capped at the raw similarity.
    const missesKeyTerm = srcIds[i]!.some((id) => info.get(id)?.key && !matched.has(id));
    let credit =
      sim >= th.recalled ? 1 : sim < th.missed ? 0 : (sim - th.missed) / (th.recalled - th.missed);
    if (missesKeyTerm) credit = Math.min(credit, sim);
    const status = sim >= th.recalled ? 'recalled' : sim >= th.missed ? 'partial' : 'missed';
    const unitWeight = [...srcF[i]!.ids.values()].reduce((a, w) => a + w, 0);
    weightSum += unitWeight;
    creditSum += unitWeight * credit;

    const tokens = srcToks[i]!;
    const marks = wordMarks<SourceMarkStatus>(
      tokens,
      (t, k) => (t.isStop ? 'neutral' : matched.has(srcIds[i]![k]!) ? 'found' : 'missing'),
      (s) => (s === 'missing' ? 2 : s === 'found' ? 1 : 0),
    );

    const recTokens = assigned[i]!.flatMap((r) => recToks[r]!);
    const recTokenIds = assigned[i]!.flatMap((r) => recIds[r]!);
    const diff = {
      ops: recTokens.length ? lcsDiff(srcIds[i]!, recTokenIds) : [],
      source: tokens.map((t) => ({
        text: source.slice(t.start, t.end),
        start: t.start,
        end: t.end,
      })),
      recall: recTokens.map((t) => ({
        text: recall.slice(t.start, t.end),
        start: t.start,
        end: t.end,
      })),
    };

    return { ...span, index: i, sim, credit, status, recallIndices: assigned[i]!, marks, diff };
  });
  const coverage = weightSum > 0 ? creditSum / weightSum : 0;

  // --- Recall side: accuracy and intrusions ---
  const sourceVocab = new Set(srcIds.flat());
  let recTotal = 0;
  let recExplained = 0;
  const recallUnits: RecallUnitResult[] = recSpans.map((span, i) => {
    let total = 0;
    let explained = 0;
    recToks[i]!.forEach((t, k) => {
      if (t.isStop) return;
      const id = recIds[i]![k]!;
      const w = weightOf(id, t);
      total += w;
      if (sourceVocab.has(id)) explained += w;
    });
    recTotal += total;
    recExplained += explained;
    const share = total > 0 ? explained / total : 1;
    const marks = wordMarks<RecallMarkStatus>(
      recToks[i]!,
      (t, k) => (t.isStop ? 'neutral' : sourceVocab.has(recIds[i]![k]!) ? 'found' : 'extra'),
      (s) => (s === 'extra' ? 2 : s === 'found' ? 1 : 0),
    );
    return {
      ...span,
      index: i,
      explained: share,
      isIntrusion: total > 0 && share < INTRUSION_BELOW,
      marks,
    };
  });
  const accuracy = recTotal > 0 ? recExplained / recTotal : 1;

  // --- Missing key terms ---
  const recallVocab = new Set(recIds.flat());
  const seenDisplay = new Set<string>();
  const missingKeyTerms = [...info.entries()]
    .filter(([id, ti]) => ti.key && !recallVocab.has(id))
    .sort((a, b) => b[1].weight - a[1].weight || a[1].order - b[1].order)
    .map(([, ti]) => ti.display)
    .filter((d) => !seenDisplay.has(d.toLowerCase()) && seenDisplay.add(d.toLowerCase()))
    .slice(0, MAX_KEY_TERMS);

  // --- Scores ---
  const recallWords = countWords(recall);
  const peekPenalty =
    opts.peekPenalty === false ? 0 : Math.min(PEEK_CAP, PEEK_POINTS * Math.max(0, opts.peeks ?? 0));
  const raw = Math.round(100 * coverage * (0.8 + 0.2 * accuracy));
  const overall = recallWords === 0 ? 0 : Math.max(0, Math.min(100, raw - peekPenalty));

  return {
    overall,
    coverage,
    accuracy,
    band: recallWords === 0 ? 'empty' : bandFor(overall),
    peekPenalty,
    sourceUnits,
    recallUnits,
    missingKeyTerms,
    stats: {
      recalled: sourceUnits.filter((u) => u.status === 'recalled').length,
      partial: sourceUnits.filter((u) => u.status === 'partial').length,
      missed: sourceUnits.filter((u) => u.status === 'missed').length,
      intrusions: recallUnits.filter((u) => u.isIntrusion).length,
      sourceWords: countWords(source),
      recallWords,
    },
  };
}
