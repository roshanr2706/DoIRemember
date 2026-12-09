import { describe, expect, it } from 'vitest';
import { tokenize } from '../../src/lib/grading/normalize';
import { computeTermInfo } from '../../src/lib/grading/weights';

const units = [
  'The cell has a nucleus.',
  'The cell makes ATP in 1779.',
  'Mitochondria power the cell.',
];

describe('computeTermInfo', () => {
  const info = computeTermInfo(units.map(tokenize));

  it('gives stopwords a tiny weight', () => {
    expect(info.get('the')!.weight).toBeCloseTo(0.1);
  });

  it('weights rare terms above common ones', () => {
    expect(info.get('nucleu')?.weight ?? info.get('nucleus')!.weight).toBeGreaterThan(
      info.get('cell')!.weight,
    );
  });

  it('boosts numbers and acronyms and marks them as key terms', () => {
    const atp = info.get('atp')!;
    const year = info.get('1779')!;
    expect(atp.weight).toBeGreaterThan(1);
    expect(year.weight).toBeGreaterThan(1);
    expect(atp.key && year.key).toBe(true);
    expect(atp.display).toBe('ATP');
  });

  it('does not treat sentence-initial capitals as proper nouns', () => {
    expect(info.get('mitochondria')!.weight).toBeLessThanOrEqual(1);
  });
});
