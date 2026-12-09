import { gradeRecall } from './grade';

/** The part of the source a recall is about (whole lines, i.e. paragraphs / list items). */
export interface DetectedSpan {
  text: string;
  /** 0-based, inclusive line range in the source. */
  firstLine: number;
  lastLine: number;
  totalLines: number;
}

/** A sentence's match counts for the passage above this; below it, it pulls the window apart. */
const MATCH_FLOOR = 0.25;
/** Weakest total that still counts as "she wrote about something in this doc". */
const MIN_SCORE = 0.3;

/**
 * Find the passage of `source` that `recall` is about, so a short recall can be graded
 * against just that passage instead of the whole doc.
 *
 * Grades against the whole source, then takes the best contiguous run of sentences
 * (max-subarray over `sim - MATCH_FLOOR`): matched sentences add, unmatched ones subtract
 * a little, so a skipped sentence inside the passage stays in (and counts as missed) while
 * stray matches far away are left out. The run is widened to whole lines. Returns null when
 * nothing in the source matches.
 */
export function detectSpan(source: string, recall: string): DetectedSpan | null {
  if (!recall.trim() || !source.trim()) return null;
  const units = gradeRecall(source, recall).sourceUnits;
  if (!units.length) return null;

  let best = 0;
  let bestFrom = -1;
  let bestTo = -1;
  let run = 0;
  let runFrom = 0;
  units.forEach((u, i) => {
    if (run <= 0) {
      run = 0;
      runFrom = i;
    }
    run += u.sim - MATCH_FLOOR;
    if (run > best) {
      best = run;
      bestFrom = runFrom;
      bestTo = i;
    }
  });
  if (bestFrom < 0 || best < MIN_SCORE - MATCH_FLOOR) return null;

  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const firstLine = lineOf(units[bestFrom]!.start);
  const lastLine = lineOf(Math.max(units[bestTo]!.start, units[bestTo]!.end - 1));
  const lines = source.split('\n');
  return {
    text: lines.slice(firstLine, lastLine + 1).join('\n'),
    firstLine,
    lastLine,
    totalLines: lines.length,
  };
}
