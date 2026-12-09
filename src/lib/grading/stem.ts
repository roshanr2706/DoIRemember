/**
 * A deliberately light English stemmer. Goal: merge common inflections
 * (plural, -ed, -ing, -ly, silent e) so "uses/used/using" match, without the
 * aggressive conflation of a full Porter stemmer. Numbers are returned as-is.
 */
const VOWEL = /[aeiouy]/;
const UNDOUBLE = /([b-df-hj-km-np-rtv-xz])\1$/; // double consonant except l, s, z

function undouble(w: string): string {
  return UNDOUBLE.test(w) && !/(ll|ss|zz)$/.test(w) ? w.slice(0, -1) : w;
}

// prettier-ignore
const IRREGULAR: Record<string, string> = {
  leaves: 'leaf', lives: 'life', knives: 'knife', wives: 'wife', halves: 'half', selves: 'self',
  wolves: 'wolf', children: 'child', men: 'man', women: 'woman', mice: 'mouse', feet: 'foot',
  teeth: 'tooth', geese: 'goose',
  ran: 'run', took: 'take', taken: 'take', made: 'make', gave: 'give', given: 'give', went: 'go',
  gone: 'go', saw: 'see', seen: 'see', came: 'come', got: 'get', gotten: 'get', found: 'find',
  thought: 'think', built: 'build', began: 'begin', begun: 'begin', grew: 'grow', grown: 'grow',
  knew: 'know', known: 'know', shown: 'show', wrote: 'write', written: 'write', held: 'hold',
  led: 'lead', brought: 'bring', bought: 'buy', caught: 'catch', taught: 'teach', felt: 'feel',
  kept: 'keep', meant: 'mean', sent: 'send', spent: 'spend', stood: 'stand', told: 'tell',
  understood: 'understand', won: 'win', chose: 'choose', chosen: 'choose', drove: 'drive',
  driven: 'drive', ate: 'eat', eaten: 'eat', fell: 'fall', fallen: 'fall', flew: 'fly',
  flown: 'fly', froze: 'freeze', frozen: 'freeze', rose: 'rise', risen: 'rise', spoke: 'speak',
  spoken: 'speak', stole: 'steal', threw: 'throw', thrown: 'throw', wore: 'wear', worn: 'wear',
  became: 'become', broke: 'break', broken: 'break', drew: 'draw', drawn: 'draw', sold: 'sell',
  paid: 'pay', said: 'say', lost: 'lose', sat: 'sit', fought: 'fight', sought: 'seek',
};

export function stem(word: string): string {
  if (/\d/.test(word)) return word;
  const base = IRREGULAR[word];
  if (base) return stem(base);
  // Three-letter words: only drop a silent e after a consonant (use -> us, matching used/using).
  if (word.length <= 3)
    return /^[a-z]{2}e$/.test(word) && !/ee$/.test(word) ? word.slice(0, 2) : word;
  let w = word;

  // Plurals and third person -s.
  if (/[^aeiou]ies$/.test(w) || /[^aeiou]ied$/.test(w)) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (/(xes|zes|ches|shes)$/.test(w)) w = w.slice(0, -2);
  else if (/(ss|us|is)$/.test(w)) {
    /* glass, status, analysis: keep */
  } else if (w.endsWith('s')) w = w.slice(0, -1);

  // Adverbs, progressive and past forms.
  if (w.endsWith('ly') && !w.endsWith('ily') && w.length > 5) {
    w = w.slice(0, -2);
  } else if (w.endsWith('ing') && w.length >= 5 && VOWEL.test(w.slice(0, -3))) {
    w = undouble(w.slice(0, -3));
  } else if (w.endsWith('ed') && !w.endsWith('eed') && w.length > 3 && VOWEL.test(w.slice(0, -2))) {
    w = undouble(w.slice(0, -2));
  }

  // Silent e: make/making -> mak.
  if (/[^aeiou]e$/.test(w) && w.length >= 3) w = w.slice(0, -1);
  return w;
}
