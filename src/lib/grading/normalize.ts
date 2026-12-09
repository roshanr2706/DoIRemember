import { stem } from './stem';
import type { Token } from './types';

/**
 * Word pattern on the ORIGINAL text (so offsets stay valid):
 * letters/digits, joined by apostrophes, dots between letters/digits (e.g., 3.14),
 * or commas between digits (3,000); optional trailing %.
 */
const WORD_RE = /[\p{L}\p{N}]+(?:(?:['’]|\.(?=[\p{L}\p{N}])|,(?=\p{N}{3}))[\p{L}\p{N}]+)*%?/gu;

const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
  hundred: '100',
  thousand: '1000',
};

const IRREGULAR_CONTRACTIONS: Record<string, string[]> = {
  "won't": ['will', 'not'],
  "can't": ['can', 'not'],
  "shan't": ['shall', 'not'],
  "ain't": ['is', 'not'],
};

const CONTRACTION_SUFFIXES: [string, string | null][] = [
  ["n't", 'not'],
  ["'re", 'are'],
  ["'ll", 'will'],
  ["'ve", 'have'],
  ["'m", 'am'],
  ["'d", 'would'],
  ["'s", null], // possessive or "is": keep the base only
];

// prettier-ignore
const STOPWORDS = new Set([
  'a','about','above','after','again','against','all','also','am','an','and','any','are','as','at',
  'be','because','been','before','being','below','between','both','but','by','can','could','did',
  'do','does','doing','down','during','each','eg','etc','few','for','from','further','had','has',
  'have','having','he','her','here','hers','herself','him','himself','his','how','i','ie','if',
  'in','into','is','it','its','itself','just','me','more','most','my','myself','no','nor','not',
  'now','of','off','on','once','only','or','other','our','ours','ourselves','out','over','own',
  'same','she','should','so','some','such','than','that','the','their','theirs','them',
  'themselves','then','there','these','they','this','those','through','to','too','under','until',
  'up','very','was','we','were','what','when','where','which','while','who','whom','why','will',
  'with','would','you','your','yours','yourself','yourselves','shall','may','might','must','us',
]);

export function isStopword(norm: string): boolean {
  return STOPWORDS.has(norm);
}

const NUMBER_RE = /^\d+(?:\.\d+)?%?$/;

function normalizeWord(raw: string): string[] {
  let w = raw.normalize('NFKC').toLowerCase().replace(/’/g, "'");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(w)) return [w.replace(/,/g, '')];
  if (/^[\p{L}]+(\.[\p{L}]+)+$/u.test(w)) w = w.replace(/\./g, ''); // e.g -> eg, u.s -> us

  const irregular = IRREGULAR_CONTRACTIONS[w];
  if (irregular) return [...irregular];
  for (const [suffix, expansion] of CONTRACTION_SUFFIXES) {
    if (w.length > suffix.length && w.endsWith(suffix)) {
      const base = w.slice(0, -suffix.length).replace(/'/g, '');
      return expansion ? [base, expansion] : [base];
    }
  }
  w = w.replace(/'/g, '');
  return [NUMBER_WORDS[w] ?? w];
}

/** Split text into normalized, stemmed tokens with offsets into the original text. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    const capitalized = /^\p{Lu}/u.test(raw);
    const acronym = /^[\p{Lu}\d]{2,}$/u.test(raw) && /\p{Lu}/u.test(raw);
    for (const norm of normalizeWord(raw)) {
      if (!norm) continue;
      const isNumber = NUMBER_RE.test(norm);
      out.push({
        raw,
        norm,
        stem: isNumber || STOPWORDS.has(norm) ? norm : stem(norm),
        start,
        end,
        isNumber,
        isStop: STOPWORDS.has(norm),
        capitalized,
        acronym,
      });
    }
  }
  return out;
}

export function countWords(text: string): number {
  return text.match(WORD_RE)?.length ?? 0;
}
