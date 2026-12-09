import { describe, expect, it } from 'vitest';
import { segmentUnits } from '../../src/lib/grading/segment';

const texts = (s: string) => segmentUnits(s).map((u) => u.text);

describe('segmentUnits', () => {
  it('splits sentences', () => {
    expect(texts('Cells divide. They grow! Do they die? Yes.')).toEqual([
      'Cells divide.',
      'They grow!',
      'Do they die?',
      'Yes.',
    ]);
  });

  it('does not split on abbreviations, initials or decimals', () => {
    expect(texts('Dr. Smith met J. R. Doe, e.g. at 3.5 p.m. in the U.S. today. Next one.')).toEqual(
      ['Dr. Smith met J. R. Doe, e.g. at 3.5 p.m. in the U.S. today.', 'Next one.'],
    );
  });

  it('splits on lowercase sentence starts too (typed recall)', () => {
    expect(texts('water is split. oxygen is released')).toEqual([
      'water is split.',
      'oxygen is released',
    ]);
  });

  it('treats lines and bullet items as separate units, stripping markers', () => {
    expect(texts('- first item\n* second item\n3. third item\n\nPlain line')).toEqual([
      'first item',
      'second item',
      'third item',
      'Plain line',
    ]);
  });

  it('keeps offsets pointing into the original text', () => {
    const src = '  - Alpha beta.  Gamma.';
    for (const u of segmentUnits(src)) expect(src.slice(u.start, u.end)).toBe(u.text);
  });

  it('splits very long sentences at semicolons and commas', () => {
    const clause = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
    const long = `${clause(15)}; ${clause(15)}, ${clause(14)}.`;
    const units = segmentUnits(long);
    expect(units.length).toBeGreaterThanOrEqual(2);
    expect(units.every((u) => u.text.split(/\s+/).length <= 31)).toBe(true);
  });

  it('ignores empty input', () => {
    expect(segmentUnits('  \n\n ')).toEqual([]);
  });
});
