import { describe, expect, it } from 'vitest';
import { countWords, tokenize } from '../../src/lib/grading/normalize';

const norms = (s: string) => tokenize(s).map((t) => t.norm);

describe('tokenize', () => {
  it('lowercases and splits on punctuation and hyphens', () => {
    expect(norms('Hello, World! Well-known facts.')).toEqual([
      'hello',
      'world',
      'well',
      'known',
      'facts',
    ]);
  });

  it('keeps decimals, thousands and percents as single number tokens', () => {
    const toks = tokenize('It rose 3.5% to 3,000 people in 1779.');
    expect(toks.map((t) => t.norm)).toEqual([
      'it',
      'rose',
      '3.5%',
      'to',
      '3000',
      'people',
      'in',
      '1779',
    ]);
    expect(toks.filter((t) => t.isNumber).map((t) => t.norm)).toEqual(['3.5%', '3000', '1779']);
  });

  it('converts number words to digits', () => {
    expect(norms('three cells and Twelve steps')).toEqual(['3', 'cells', 'and', '12', 'steps']);
  });

  it('expands contractions and drops possessive s', () => {
    expect(norms("don't won't they're the plant's")).toEqual([
      'do',
      'not',
      'will',
      'not',
      'they',
      'are',
      'the',
      'plant',
    ]);
  });

  it('handles curly apostrophes and NFKC forms', () => {
    expect(norms('can’t ﬁnd')).toEqual(['can', 'not', 'find']);
  });

  it('records offsets into the original text', () => {
    const text = 'Light energy.';
    const toks = tokenize(text);
    expect(toks.map((t) => text.slice(t.start, t.end))).toEqual(['Light', 'energy']);
  });

  it('flags stopwords and capitalization', () => {
    const [the, atp] = tokenize('the ATP');
    expect(the!.isStop).toBe(true);
    expect(atp!.isStop).toBe(false);
    expect(atp!.capitalized).toBe(true);
  });

  it('counts words', () => {
    expect(countWords('One two, three-four.')).toBe(4);
    expect(countWords('   ')).toBe(0);
  });
});
