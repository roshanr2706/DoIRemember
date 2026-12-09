import { describe, expect, it } from 'vitest';
import { osaDistance, stemsMatch } from '../../src/lib/grading/fuzzy';

describe('osaDistance', () => {
  it('counts edits with transpositions as one', () => {
    expect(osaDistance('kitten', 'sitting')).toBe(3);
    expect(osaDistance('recieve', 'receive')).toBe(1);
    expect(osaDistance('abc', 'abc')).toBe(0);
    expect(osaDistance('', 'abc')).toBe(3);
  });
});

describe('stemsMatch', () => {
  it('forgives small typos in longer words', () => {
    expect(stemsMatch('chlorophyl', 'chlorophyll')).toBe(true);
    expect(stemsMatch('photosynthsis', 'photosynthesis')).toBe(true);
    expect(stemsMatch('pigmnt', 'pigment')).toBe(true);
  });

  it('is strict for short words and numbers', () => {
    expect(stemsMatch('cat', 'car')).toBe(false);
    expect(stemsMatch('1945', '1946')).toBe(false);
    expect(stemsMatch('light', 'night')).toBe(false); // 5 letters, distance 1, but first letter differs
  });
});
