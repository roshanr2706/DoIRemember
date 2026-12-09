import { countWords } from './normalize';
import type { Span } from './types';

const BULLET_RE = /^\s*(?:[-*•‣◦▪●–]|\d{1,3}[.)]|[a-z][.)])\s+/;
const SENTENCE_END_RE = /[.!?]+["'”’)\]]*(?=\s|$)/g;

// prettier-ignore
const ABBREVIATIONS = new Set([
  'mr','mrs','ms','dr','prof','sr','jr','st','vs','fig','approx','eg','ie','cf','al','inc','ltd',
  'co','jan','feb','mar','apr','jun','jul','aug','sep','sept','oct','nov','dec','mt','ft','dept',
  'vol','pp','ch','no','nos','pg',
]);

const MAX_UNIT_WORDS = 30;

function trimSpan(text: string, start: number, end: number): Span | null {
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  if (start >= end) return null;
  const slice = text.slice(start, end);
  return /[\p{L}\p{N}]/u.test(slice) ? { text: slice, start, end } : null;
}

function isAbbreviationEnd(before: string, punct: string): boolean {
  if (punct !== '.') return false;
  const word = /(\S+)$/.exec(before)?.[1]?.replace(/^[("'“‘]+/, '') ?? '';
  if (!word) return false;
  if (word.includes('.')) return true; // e.g, U.S, p.m
  if (/^\p{L}$/u.test(word)) return true; // initial: J. R. Doe
  return ABBREVIATIONS.has(word.toLowerCase());
}

function splitSentences(text: string, start: number, end: number): Span[] {
  const out: Span[] = [];
  const block = text.slice(start, end);
  let cur = 0;
  for (const m of block.matchAll(SENTENCE_END_RE)) {
    const punct = m[0].replace(/["'”’)\]]+$/, '');
    if (isAbbreviationEnd(block.slice(cur, m.index), punct)) continue;
    const span = trimSpan(text, start + cur, start + m.index + m[0].length);
    if (span) out.push(span);
    cur = m.index + m[0].length;
  }
  const rest = trimSpan(text, start + cur, end);
  if (rest) out.push(rest);
  return out;
}

/** Greedily cut a span after separator characters, keeping pieces between minWords..MAX. */
function chunkAt(text: string, span: Span, sep: RegExp, minWords: number): Span[] {
  if (countWords(span.text) <= MAX_UNIT_WORDS) return [span];
  const breaks = [...span.text.matchAll(sep)].map((m) => span.start + m.index + m[0].length);
  const out: Span[] = [];
  let cur = span.start;
  for (const b of breaks) {
    const left = countWords(text.slice(cur, b));
    const right = countWords(text.slice(b, span.end));
    if (left >= minWords && right >= Math.min(minWords, 8)) {
      const piece = trimSpan(text, cur, b);
      if (piece) out.push(piece);
      cur = b;
    }
  }
  const rest = trimSpan(text, cur, span.end);
  if (rest) out.push(rest);
  return out;
}

function splitLong(text: string, span: Span): Span[] {
  return chunkAt(text, span, /[;:]/g, 5).flatMap((s) => chunkAt(text, s, /,/g, 12));
}

/**
 * Split text into "idea units": one per line/bullet item, then per sentence,
 * with very long sentences cut at ; : and commas. Offsets point into `text`.
 */
export function segmentUnits(text: string): Span[] {
  const units: Span[] = [];
  for (const line of text.matchAll(/[^\n]+/g)) {
    let start = line.index;
    const end = start + line[0].length;
    const bullet = BULLET_RE.exec(line[0]);
    if (bullet) start += bullet[0].length;
    for (const sentence of splitSentences(text, start, end)) {
      units.push(...splitLong(text, sentence));
    }
  }
  return units;
}
