import { describe, expect, it } from 'vitest';
import { stem } from '../../src/lib/grading/stem';

const same = (...words: string[]) => new Set(words.map(stem)).size === 1;

describe('stem', () => {
  it('merges common inflections', () => {
    expect(same('run', 'runs', 'running')).toBe(true);
    expect(same('study', 'studies', 'studied', 'studying')).toBe(true);
    expect(same('make', 'makes', 'making')).toBe(true);
    expect(same('use', 'uses', 'used', 'using')).toBe(true);
    expect(same('process', 'processes')).toBe(true);
    expect(same('box', 'boxes')).toBe(true);
    expect(same('strong', 'strongly')).toBe(true);
    expect(same('absorb', 'absorbs', 'absorbed')).toBe(true);
  });

  it('maps irregular plurals and past forms', () => {
    expect(same('leaf', 'leaves')).toBe(true);
    expect(same('run', 'ran')).toBe(true);
    expect(same('take', 'took', 'taken', 'takes')).toBe(true);
    expect(same('child', 'children')).toBe(true);
  });

  it('leaves short words, numbers and -ss/-us/-is endings alone', () => {
    expect(stem('is')).toBe('is');
    expect(stem('this')).toBe('this');
    expect(stem('glass')).toBe('glass');
    expect(stem('status')).toBe('status');
    expect(stem('analysis')).toBe('analysis');
    expect(stem('1779')).toBe('1779');
  });

  it('does not over-strip', () => {
    expect(stem('need')).toBe(stem('needs'));
    expect(stem('thing')).toBe('thing');
    expect(stem('family')).toBe('family');
  });
});
