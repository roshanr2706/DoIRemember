import type { Token } from './types';

export const STOP_WEIGHT = 0.1;
/** Weight for content words that appear only in the recall (unknown to the source). */
export const UNKNOWN_WEIGHT = 1;
const BOOST = 1.5;
const KEY_TERM_MIN_LENGTH = 7;

export interface TermInfo {
  weight: number;
  /** Important enough to list when missing: numbers, names/acronyms, long words. */
  key: boolean;
  /** First surface form seen in the source, for display. */
  display: string;
  /** Unit document frequency. */
  df: number;
  /** Order of first appearance, for stable sorting. */
  order: number;
}

/**
 * IDF-style weights over the source's idea units (each unit is a "document").
 * Stopwords get STOP_WEIGHT; common terms ~0.5; terms in one unit 1.0;
 * numbers and proper nouns/acronyms x1.5. Keyed by stem.
 */
export function computeTermInfo(units: Token[][]): Map<string, TermInfo> {
  const n = units.length;
  const df = new Map<string, number>();
  const proper = new Set<string>();
  const first = new Map<string, { token: Token; order: number }>();
  let order = 0;

  for (const tokens of units) {
    const seen = new Set<string>();
    tokens.forEach((t, i) => {
      if (!seen.has(t.stem)) {
        seen.add(t.stem);
        df.set(t.stem, (df.get(t.stem) ?? 0) + 1);
      }
      if (!t.isStop && !t.isNumber && (t.acronym || (t.capitalized && i > 0))) proper.add(t.stem);
      if (!first.has(t.stem)) first.set(t.stem, { token: t, order: order++ });
    });
  }

  const info = new Map<string, TermInfo>();
  for (const [stem, { token, order: o }] of first) {
    const d = df.get(stem)!;
    if (token.isStop) {
      info.set(stem, { weight: STOP_WEIGHT, key: false, display: token.raw, df: d, order: o });
      continue;
    }
    const base = n <= 1 ? 1 : 0.5 + (0.5 * Math.log(1 + n / d)) / Math.log(1 + n);
    const boosted = token.isNumber || proper.has(stem);
    info.set(stem, {
      weight: boosted ? base * BOOST : base,
      key: boosted || stem.length >= KEY_TERM_MIN_LENGTH,
      display: token.isNumber ? token.norm : token.raw,
      df: d,
      order: o,
    });
  }
  return info;
}
