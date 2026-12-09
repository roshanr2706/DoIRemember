import { similarity, type UnitFeatures } from './similarity';

const MIN_PAIR_SIM = 0.15;
const SECOND_MATCH_GAIN = 0.05;

export interface Alignment {
  /** For each source unit, the recall unit indices matched to it (ascending, max 2). */
  assigned: number[][];
  /** For each source unit, similarity against its matched recall units. */
  sims: number[];
}

/**
 * Order-independent matching of source units to recall units.
 * - A source unit may draw on up to 2 recall units (people split ideas).
 * - A recall unit may cover several source units, in proportion to its length
 *   (people merge ideas, or type one long run-on paragraph).
 * Greedy over all pairs by descending similarity.
 */
export function alignUnits(src: readonly UnitFeatures[], rec: readonly UnitFeatures[]): Alignment {
  const assigned: number[][] = src.map(() => []);
  const sims: number[] = src.map(() => 0);
  if (src.length === 0 || rec.length === 0) return { assigned, sims };

  const avgWords = Math.max(1, src.reduce((a, s) => a + s.words, 0) / src.length);
  const capacity = rec.map((r) => Math.max(2, Math.ceil(r.words / avgWords) + 1));

  const pairs: { s: number; r: number; sim: number }[] = [];
  src.forEach((s, si) =>
    rec.forEach((r, ri) => {
      const sim = similarity(s, [r]);
      if (sim >= MIN_PAIR_SIM) pairs.push({ s: si, r: ri, sim });
    }),
  );
  pairs.sort((a, b) => b.sim - a.sim || a.s - b.s || a.r - b.r);

  for (const { s, r, sim } of pairs) {
    if (capacity[r]! <= 0) continue;
    const current = assigned[s]!;
    if (current.length === 0) {
      current.push(r);
      sims[s] = sim;
      capacity[r]!--;
    } else if (current.length === 1 && sims[s]! < 0.999) {
      const combined = similarity(src[s]!, [rec[current[0]!]!, rec[r]!]);
      if (combined > sims[s]! + SECOND_MATCH_GAIN) {
        current.push(r);
        current.sort((a, b) => a - b);
        sims[s] = combined;
        capacity[r]!--;
      }
    }
  }
  return { assigned, sims };
}
