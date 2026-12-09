import type { DiffOp } from './types';

/**
 * Token-level diff via longest common subsequence (equivalent output to Myers for
 * our sizes: units are short, so O(n*m) is fine). Ops are in reading order;
 * on ties deletions come before insertions.
 */
export function lcsDiff(a: readonly string[], b: readonly string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push({ op: 'equal', a: i++, b: j++ });
    else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) ops.push({ op: 'delete', a: i++ });
    else ops.push({ op: 'insert', b: j++ });
  }
  while (i < n) ops.push({ op: 'delete', a: i++ });
  while (j < m) ops.push({ op: 'insert', b: j++ });
  return ops;
}
