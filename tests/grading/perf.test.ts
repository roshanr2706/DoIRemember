import { expect, it } from 'vitest';
import { gradeRecall } from '../../src/lib/grading/grade';
import { SOURCE, PARAPHRASE } from '../fixtures/photosynthesis';

it('grades a ~5,000-word doc against a ~2,500-word recall quickly', () => {
  // Make each repetition distinct so units don't all collapse into identical ones.
  const big = Array.from({ length: 60 }, (_, i) => SOURCE.replace(/1779/g, String(1700 + i))).join(
    '\n',
  );
  const recall = Array.from({ length: 40 }, (_, i) =>
    PARAPHRASE.replace(/1779/g, String(1700 + i)),
  ).join('\n');
  const t0 = performance.now();
  const r = gradeRecall(big, recall);
  const ms = performance.now() - t0;
  expect(r.sourceUnits.length).toBe(360);
  expect(ms).toBeLessThan(3000);
});
