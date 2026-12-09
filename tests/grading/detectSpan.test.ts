import { describe, expect, it } from 'vitest';
import { detectSpan } from '../../src/lib/grading/detectSpan';
import { gradeRecall } from '../../src/lib/grading/grade';

const SOURCE = [
  'Photosynthesis is the process plants use to turn light energy into chemical energy. It takes place mainly in the chloroplasts of leaf cells. Chlorophyll, a green pigment, absorbs red and blue light most strongly.',
  'During the light-dependent reactions, water molecules are split and oxygen is released as a by-product.',
  'The Calvin cycle then uses carbon dioxide, ATP and NADPH to build glucose.',
  'In 1779, Jan Ingenhousz showed that plants need sunlight to produce oxygen.',
  'Cellular respiration later breaks glucose down again in the mitochondria to release energy.',
].join('\n');

describe('detectSpan', () => {
  it('finds the one paragraph a short recall is about', () => {
    const span = detectSpan(SOURCE, 'The Calvin cycle uses CO2, ATP and NADPH to make glucose.');
    expect(span).toMatchObject({ firstLine: 2, lastLine: 2, totalLines: 5 });
    expect(span!.text).toMatch(/^The Calvin cycle/);
  });

  it('keeps whole paragraphs, so a skipped sentence inside still counts as missed', () => {
    // Only the first and last sentence of paragraph 1.
    const recall =
      'Photosynthesis turns light energy into chemical energy. Chlorophyll absorbs red and blue light.';
    const span = detectSpan(SOURCE, recall)!;
    expect([span.firstLine, span.lastLine]).toEqual([0, 0]);
    const graded = gradeRecall(span.text, recall);
    expect(graded.sourceUnits.map((u) => u.status)).toContain('missed'); // the chloroplast sentence
    expect(graded.overall).toBeGreaterThan(gradeRecall(SOURCE, recall).overall);
  });

  it('spans neighbouring paragraphs recalled together, including a gap between them', () => {
    const recall =
      'Water is split and oxygen is released in the light reactions. In 1779 Ingenhousz showed plants need sunlight to make oxygen.';
    expect(detectSpan(SOURCE, recall)).toMatchObject({ firstLine: 1, lastLine: 3 });
  });

  it('returns the whole doc for a full recall', () => {
    expect(detectSpan(SOURCE, SOURCE)).toMatchObject({ firstLine: 0, lastLine: 4 });
  });

  it('returns null when nothing matches', () => {
    expect(detectSpan(SOURCE, '')).toBeNull();
    expect(
      detectSpan(SOURCE, 'The French Revolution began in Paris with the storming of the Bastille.'),
    ).toBeNull();
    expect(detectSpan('', 'anything')).toBeNull();
  });
});
