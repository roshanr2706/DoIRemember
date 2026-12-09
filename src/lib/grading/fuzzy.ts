/** Optimal string alignment distance (Damerau-Levenshtein with adjacent transpositions). */
export function osaDistance(a: string, b: string, max = Infinity): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;
  let prev2: number[] = [];
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2]! + 1);
      }
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[lb]!;
}

/**
 * Do two stems refer to the same word, allowing for typos?
 * Exact match always counts. Otherwise both must be words (not numbers) of 5+ letters
 * sharing a first letter, within 1 edit (2 edits for 8+ letters).
 */
export function stemsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 5 || a[0] !== b[0]) return false;
  const max = minLen >= 8 ? 2 : 1;
  return osaDistance(a, b, max) <= max;
}
