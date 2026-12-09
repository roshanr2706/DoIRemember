import { countWords } from '../grading/normalize';
import type { DocModel, DocSection, SectionOption } from './types';

const INTRO_ID = 'intro';

function cleanText(s: string): string {
  return s
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .trim();
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'section'
  );
}

/** Builds sections with unique, stable ids as headings and blocks arrive in order. */
class SectionBuilder {
  readonly sections: DocSection[] = [];
  private readonly used = new Map<string, number>();

  heading(text: string, level: number): void {
    const base = slugify(text);
    const n = (this.used.get(base) ?? 0) + 1;
    this.used.set(base, n);
    this.sections.push({ id: n === 1 ? base : `${base}-${n}`, heading: text, level, blocks: [] });
  }

  block(text: string): void {
    const t = cleanText(text);
    if (!t) return;
    if (this.sections.length === 0) {
      this.sections.push({ id: INTRO_ID, heading: '', level: 0, blocks: [] });
      this.used.set(INTRO_ID, 1);
    }
    this.sections[this.sections.length - 1]!.blocks.push(t);
  }
}

/** Text of an element with <br> turned into line breaks. */
function textWithBreaks(el: Element): string[] {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (clone.textContent ?? '').split('\n');
}

/**
 * Parse the HTML from Google Docs' `export?format=html` into sections.
 * Comments, footnotes, images and styles are dropped.
 */
export function parseExportHtml(html: string): DocModel {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;

  // Comment/footnote reference markers in the text, and their bodies at the end.
  body.querySelectorAll('a[href^="#cmnt"], a[href^="#ftnt"]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (href.includes('_ref')) a.closest('div')?.remove();
    else (a.closest('sup') ?? a).remove();
  });
  body.querySelectorAll('style, script, img, hr').forEach((el) => el.remove());

  let title = cleanText(doc.querySelector('title')?.textContent ?? '');
  const b = new SectionBuilder();

  const visit = (el: Element): void => {
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      const text = cleanText(el.textContent ?? '');
      if (text) b.heading(text, Number(tag[1]));
      return;
    }
    if (tag === 'p') {
      if (el.classList.contains('title')) {
        if (!title) title = cleanText(el.textContent ?? '');
        return;
      }
      textWithBreaks(el).forEach((line) => b.block(line));
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      el.querySelectorAll(':scope > li').forEach((li) => {
        const text = cleanText(li.textContent ?? '');
        if (text) b.block(`- ${text}`);
      });
      return;
    }
    if (tag === 'table') {
      el.querySelectorAll('tr').forEach((tr) => {
        const cells = [...tr.querySelectorAll('td, th')]
          .map((td) => cleanText(td.textContent ?? ''))
          .filter(Boolean);
        if (cells.length) b.block(cells.join('; '));
      });
      return;
    }
    // Containers (div, span wrappers, etc.): walk children.
    [...el.children].forEach(visit);
  };
  [...body.children].forEach(visit);

  return { title: title || 'Untitled document', sections: b.sections };
}

/** Build a model from pasted plain text. Lines starting with "#".."######" are headings. */
export function docModelFromText(text: string, title = 'Pasted text'): DocModel {
  const b = new SectionBuilder();
  for (const line of text.split(/\r?\n/)) {
    const h = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (h) b.heading(cleanText(h[2]!), h[1]!.length);
    else b.block(line);
  }
  return { title, sections: b.sections };
}

/**
 * The text to grade against. `sectionId` null = whole doc (all headings included).
 * For a section: its blocks plus nested subsections (with their headings), but not
 * its own heading, which the user can see as the prompt.
 */
export function scopeText(model: DocModel, sectionId: string | null): string {
  const lines: string[] = [];
  if (sectionId === null) {
    for (const s of model.sections) {
      if (s.heading) lines.push(s.heading);
      lines.push(...s.blocks);
    }
    return lines.join('\n');
  }
  const i = model.sections.findIndex((s) => s.id === sectionId);
  if (i < 0) return '';
  const root = model.sections[i]!;
  lines.push(...root.blocks);
  for (let j = i + 1; j < model.sections.length; j++) {
    const s = model.sections[j]!;
    if (root.level > 0 && s.level <= root.level) break;
    if (root.level === 0) break; // intro has no subsections
    lines.push(s.heading, ...s.blocks);
  }
  return lines.join('\n');
}

/** Options for the side panel's scope picker. */
export function sectionOptions(model: DocModel): SectionOption[] {
  return model.sections
    .map((s) => ({
      id: s.id,
      label: s.level === 0 ? 'Intro (before first heading)' : s.heading,
      level: s.level,
      words: countWords(scopeText(model, s.id)),
    }))
    .filter((o) => o.words > 0);
}
