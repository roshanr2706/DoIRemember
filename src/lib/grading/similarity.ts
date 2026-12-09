import { osaDistance, stemsMatch } from './fuzzy';
import type { Token } from './types';

/** Precomputed, order-free view of one idea unit. */
export interface UnitFeatures {
  /** Canonical term id -> weight (unique). */
  ids: Map<string, number>;
  /** Character trigrams of content words (catches partial words / compounds). */
  tri: Set<string>;
  /** Consecutive content-word id pairs (rewards keeping word order inside an idea). */
  bi: Set<string>;
  /** Word count, used for alignment capacity. */
  words: number;
}

export function unitFeatures(
  tokens: readonly Token[],
  ids: readonly string[],
  weightOf: (id: string, t: Token) => number,
): UnitFeatures {
  const idMap = new Map<string, number>();
  const tri = new Set<string>();
  const bi = new Set<string>();
  let prev: string | null = null;
  tokens.forEach((t, i) => {
    const id = ids[i]!;
    if (!idMap.has(id)) idMap.set(id, weightOf(id, t));
    if (t.isStop) return;
    const padded = `_${t.norm}_`;
    for (let k = 0; k + 3 <= padded.length; k++) tri.add(padded.slice(k, k + 3));
    if (prev !== null) bi.add(`${prev} ${id}`);
    prev = id;
  });
  return { ids: idMap, tri, bi, words: new Set(tokens.map((t) => t.start)).size };
}

const W_TOKENS = 0.6;
const W_TRIGRAMS = 0.25;
const W_BIGRAMS = 0.15;

/**
 * How much of source unit `s` is present in the recall units `rs` (0..1).
 * Recall-oriented: extra recall content does not lower it (accuracy handles that).
 */
export function similarity(s: UnitFeatures, rs: readonly UnitFeatures[]): number {
  if (s.ids.size === 0 || rs.length === 0) return 0;
  let total = 0;
  let hit = 0;
  for (const [id, w] of s.ids) {
    total += w;
    if (rs.some((r) => r.ids.has(id))) hit += w;
  }
  const tok = total > 0 ? hit / total : 0;
  const share = (set: Set<string>, pick: (r: UnitFeatures) => Set<string>) => {
    if (set.size === 0) return tok;
    let n = 0;
    for (const x of set) if (rs.some((r) => pick(r).has(x))) n++;
    return n / set.size;
  };
  return (
    W_TOKENS * tok + W_TRIGRAMS * share(s.tri, (r) => r.tri) + W_BIGRAMS * share(s.bi, (r) => r.bi)
  );
}

/**
 * Map recall stems onto source stems so typos count as the same word.
 * Exact stems win; otherwise the closest fuzzy match; otherwise the stem itself.
 */
export function makeCanonicalizer(sourceStems: Iterable<string>): (stem: string) => string {
  const exact = new Set(sourceStems);
  const candidates = [...exact].filter((s) => s.length >= 5 && !/\d/.test(s));
  const cache = new Map<string, string>();
  return (stem) => {
    if (exact.has(stem)) return stem;
    const hit = cache.get(stem);
    if (hit !== undefined) return hit;
    let best = stem;
    let bestD = Infinity;
    for (const c of candidates) {
      if (!stemsMatch(stem, c)) continue;
      const d = osaDistance(stem, c);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    cache.set(stem, best);
    return best;
  };
}
