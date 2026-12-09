import { describe, expect, it } from 'vitest';
import { gradeRecall } from '../../src/lib/grading/grade';
import * as F from '../fixtures/photosynthesis';

const score = (recall: string, source = F.SOURCE) => gradeRecall(source, recall).overall;

describe('gradeRecall: invariants from plan.md §3.4', () => {
  const perfect = gradeRecall(F.SOURCE, F.SOURCE);

  it('a perfect copy scores >= 98 and marks every unit recalled', () => {
    expect(perfect.overall).toBeGreaterThanOrEqual(98);
    expect(perfect.coverage).toBeGreaterThan(0.98);
    expect(perfect.accuracy).toBeGreaterThan(0.98);
    expect(perfect.sourceUnits.every((u) => u.status === 'recalled')).toBe(true);
    expect(perfect.band).toBe('strong');
    expect(perfect.missingKeyTerms).toEqual([]);
  });

  it('reordering barely changes the score', () => {
    expect(perfect.overall - score(F.REORDERED)).toBeLessThanOrEqual(3);
  });

  it('typos lose at most 5 points', () => {
    expect(perfect.overall - score(F.TYPOS)).toBeLessThanOrEqual(5);
  });

  it('a run-on recall without punctuation still scores high', () => {
    expect(score(F.RUN_ON)).toBeGreaterThanOrEqual(90);
  });

  it('a close paraphrase scores at least "getting there"', () => {
    expect(score(F.PARAPHRASE)).toBeGreaterThanOrEqual(60);
  });

  it('recalling the first half scores around half', () => {
    const r = gradeRecall(F.SOURCE, F.HALF);
    expect(r.overall).toBeGreaterThanOrEqual(30);
    expect(r.overall).toBeLessThanOrEqual(65);
    expect(r.stats.recalled).toBe(3);
    expect(r.stats.missed).toBe(3);
    expect(r.missingKeyTerms).toEqual(expect.arrayContaining(['1779', 'ATP']));
  });

  it('an off-topic recall scores near zero and is flagged as extra', () => {
    const r = gradeRecall(F.SOURCE, F.OFF_TOPIC);
    expect(r.overall).toBeLessThanOrEqual(15);
    expect(r.recallUnits.every((u) => u.isIntrusion)).toBe(true);
    expect(r.band).toBe('review-again');
  });

  it('an empty recall scores 0', () => {
    const r = gradeRecall(F.SOURCE, '   ');
    expect(r.overall).toBe(0);
    expect(r.band).toBe('empty');
    expect(r.stats.missed).toBe(r.sourceUnits.length);
  });

  it('a wrong number is reported as a missing key term and marked extra', () => {
    const r = gradeRecall(F.SOURCE, F.WRONG_YEAR);
    expect(r.missingKeyTerms).toContain('1779');
    const marks = r.recallUnits.flatMap((u) => u.marks);
    const extra = marks
      .filter((m) => m.status === 'extra')
      .map((m) => F.WRONG_YEAR.slice(m.start, m.end));
    expect(extra).toContain('1850');
  });

  it('a wrong key number costs points even when the rest of the sentence matches', () => {
    expect(score(F.WRONG_YEAR)).toBeLessThan(gradeRecall(F.SOURCE, F.SOURCE).overall);
  });

  it('extra unrelated sentences lower accuracy but not coverage', () => {
    const r = gradeRecall(F.SOURCE, F.WITH_EXTRA);
    expect(r.coverage).toBeGreaterThan(0.98);
    expect(r.accuracy).toBeLessThan(0.95);
    expect(r.stats.intrusions).toBeGreaterThanOrEqual(1);
    expect(r.overall).toBeLessThan(perfect.overall);
  });

  it('list items recalled in any order without bullets score high', () => {
    expect(score(F.LIST_RECALL, F.LIST_SOURCE)).toBeGreaterThanOrEqual(90);
  });

  it('a one-sentence doc works', () => {
    expect(
      score('Water boils at 100 degrees.', 'Water boils at 100 degrees Celsius.'),
    ).toBeGreaterThanOrEqual(60);
  });
});

describe('gradeRecall: options and output shape', () => {
  it('applies a peek penalty of 2 per peek, capped at 20', () => {
    const base = gradeRecall(F.SOURCE, F.SOURCE).overall;
    expect(gradeRecall(F.SOURCE, F.SOURCE, { peeks: 3 }).overall).toBe(base - 6);
    expect(gradeRecall(F.SOURCE, F.SOURCE, { peeks: 50 }).overall).toBe(base - 20);
    expect(gradeRecall(F.SOURCE, F.SOURCE, { peeks: 3, peekPenalty: false }).overall).toBe(base);
  });

  it('strict grading is harsher than lenient', () => {
    const lenient = gradeRecall(F.SOURCE, F.PARAPHRASE, { strictness: 'lenient' }).overall;
    const strict = gradeRecall(F.SOURCE, F.PARAPHRASE, { strictness: 'strict' }).overall;
    expect(lenient).toBeGreaterThan(strict);
  });

  it('marks point at real words in the original texts', () => {
    const r = gradeRecall(F.SOURCE, F.HALF);
    for (const u of r.sourceUnits) {
      expect(F.SOURCE.slice(u.start, u.end)).toBe(u.text);
      for (const m of u.marks) expect(F.SOURCE.slice(m.start, m.end)).toMatch(/^[\p{L}\p{N}]/u);
    }
    for (const u of r.recallUnits) expect(F.HALF.slice(u.start, u.end)).toBe(u.text);
  });

  it('missed source words are marked missing', () => {
    const r = gradeRecall('The Calvin cycle builds glucose.', 'The cycle builds glucose.');
    const missing = r.sourceUnits[0]!.marks.filter((m) => m.status === 'missing');
    expect(missing.map((m) => 'The Calvin cycle builds glucose.'.slice(m.start, m.end))).toEqual([
      'Calvin',
    ]);
  });

  it('includes an ordered word diff for matched units', () => {
    const src = 'Plants need sunlight to produce oxygen.';
    const rec = 'Plants need water to produce oxygen.';
    const d = gradeRecall(src, rec).sourceUnits[0]!.diff;
    const text = d.ops.map((o) =>
      o.op === 'equal'
        ? `=${d.source[o.a!]!.text}`
        : o.op === 'delete'
          ? `-${d.source[o.a!]!.text}`
          : `+${d.recall[o.b!]!.text}`,
    );
    expect(text).toEqual(['=Plants', '=need', '-sunlight', '+water', '=to', '=produce', '=oxygen']);
  });
});
