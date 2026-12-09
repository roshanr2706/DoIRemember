import { describe, expect, it } from 'vitest';
import { lcsDiff } from '../../src/lib/grading/diff';

describe('lcsDiff', () => {
  it('returns equal/delete/insert ops in order', () => {
    const ops = lcsDiff(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e']);
    expect(ops.map((o) => o.op)).toEqual(['equal', 'delete', 'insert', 'equal', 'equal', 'insert']);
    expect(ops[0]).toEqual({ op: 'equal', a: 0, b: 0 });
  });

  it('handles empty sides', () => {
    expect(lcsDiff([], ['a'])).toEqual([{ op: 'insert', b: 0 }]);
    expect(lcsDiff(['a'], [])).toEqual([{ op: 'delete', a: 0 }]);
  });
});
