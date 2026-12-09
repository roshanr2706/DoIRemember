// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  docModelFromText,
  parseExportHtml,
  scopeText,
  sectionOptions,
} from '../../src/lib/docs/parseExport';

const html = readFileSync('tests/fixtures/docs-export.html', 'utf8');

describe('parseExportHtml', () => {
  const model = parseExportHtml(html);

  it('reads the title from the Title paragraph', () => {
    expect(model.title).toBe('Biology Notes');
  });

  it('splits sections by heading, with an intro section for text before the first heading', () => {
    expect(model.sections.map((s) => [s.id, s.heading, s.level])).toEqual([
      ['intro', '', 0],
      ['photosynthesis', 'Photosynthesis', 1],
      ['light-reactions', 'Light reactions', 2],
      ['respiration', 'Respiration', 1],
      ['photosynthesis-2', 'Photosynthesis', 1],
    ]);
  });

  it('cleans paragraph text and drops empty paragraphs and comment markers', () => {
    expect(model.sections[0]!.blocks).toEqual(['Cells are the basic unit of life.']);
    expect(model.sections[1]!.blocks).toEqual(['Plants make glucose from light.']);
  });

  it('turns list items into "- " lines and drops footnote markers', () => {
    expect(model.sections[2]!.blocks).toEqual(['- Water is split', '- Oxygen is released']);
    expect(model.sections[4]!.blocks).toEqual(['- Repeat heading section']);
  });

  it('turns table rows into lines and <br> into separate lines', () => {
    expect(model.sections[3]!.blocks).toEqual([
      'Stage; Location',
      'Glycolysis; Cytoplasm',
      'Line one',
      'Line two',
    ]);
  });

  it('drops the footnote and comment bodies at the end', () => {
    const all = model.sections.flatMap((s) => s.blocks).join('\n');
    expect(all).not.toContain('footnote');
    expect(all).not.toContain('reviewer comment');
  });
});

describe('scopeText', () => {
  const model = parseExportHtml(html);

  it('whole doc includes every block but no headings', () => {
    const text = scopeText(model, null);
    expect(text.split('\n')[0]).toBe('Cells are the basic unit of life.');
    expect(text).not.toContain('Light reactions');
    expect(text).toContain('Glycolysis; Cytoplasm');
  });

  it('a section includes its subsections but no headings or later sections', () => {
    expect(scopeText(model, 'photosynthesis')).toBe(
      ['Plants make glucose from light.', '- Water is split', '- Oxygen is released'].join('\n'),
    );
  });

  it('an unknown section id gives an empty string', () => {
    expect(scopeText(model, 'nope')).toBe('');
  });
});

describe('sectionOptions', () => {
  it('lists sections with indentation level and word counts, skipping empty ones', () => {
    const opts = sectionOptions(parseExportHtml(html));
    expect(opts[0]).toEqual({
      id: 'intro',
      label: 'Intro (before first heading)',
      level: 0,
      words: 7,
    });
    expect(opts[1]).toMatchObject({ id: 'photosynthesis', label: 'Photosynthesis', level: 1 });
    expect(opts[1]!.words).toBe(11);
  });
});

describe('docModelFromText (paste fallback)', () => {
  it('uses # lines as headings and other non-empty lines as blocks', () => {
    const m = docModelFromText('Intro line\n\n# Part A\nAlpha.\n## Sub\nBeta.\n# Part B\nGamma.');
    expect(m.title).toBe('Pasted text');
    expect(m.sections.map((s) => [s.id, s.heading, s.level, s.blocks])).toEqual([
      ['intro', '', 0, ['Intro line']],
      ['part-a', 'Part A', 1, ['Alpha.']],
      ['sub', 'Sub', 2, ['Beta.']],
      ['part-b', 'Part B', 1, ['Gamma.']],
    ]);
  });

  it('plain text without headings becomes one section', () => {
    const m = docModelFromText('One.\nTwo.', 'My notes');
    expect(m.title).toBe('My notes');
    expect(m.sections).toEqual([{ id: 'intro', heading: '', level: 0, blocks: ['One.', 'Two.'] }]);
  });
});

describe('parseExportHtml on a real Docs export', () => {
  const model = parseExportHtml(readFileSync('tests/fixtures/docs-export-real.html', 'utf8'));

  it('finds the headings and their nesting', () => {
    expect(model.sections.map((s) => [s.heading, s.level])).toEqual([
      ['Photosynthesis', 1],
      ['Light reactions', 2],
      ['Calvin cycle', 2],
      ['History', 1],
    ]);
  });

  it('gives the same parts and word counts the extension showed on the real doc', () => {
    expect(sectionOptions(model).map((o) => [o.label, o.words])).toEqual([
      ['Photosynthesis', 64],
      ['Light reactions', 17],
      ['Calvin cycle', 13],
      ['History', 12],
    ]);
  });

  it('grades only body text, not headings', () => {
    const text = scopeText(model, null);
    expect(text).toContain('Jan Ingenhousz');
    expect(text).not.toMatch(/^Photosynthesis$/m);
  });
});
