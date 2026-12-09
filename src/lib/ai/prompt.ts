/** Prompt v1 for the AI check (plan §4.1). Change it there first. */

export const PROMPT_VERSION = 1;

export const SYSTEM_PROMPT = `You are a precise, encouraging study coach grading an active-recall attempt.
The student read SOURCE, then wrote RECALL from memory without looking.

Grade what the student remembered, not how they phrased it:
- A paraphrase that keeps the meaning counts as recalled. Do not penalize wording, order, spelling, or grammar.
- An idea counts as partial if its core is there but a specific detail (number, name, date, condition, step) is missing or vague.
- An idea is missed if it is absent from RECALL.
- A statement in RECALL that contradicts SOURCE is an error. Quote both sides.
- A statement in RECALL that is not in SOURCE but is not contradicted is "extra". Do not count it against the student unless it is factually wrong in general.

Break SOURCE into its key ideas (usually one per meaningful claim, definition, step, or list item; ignore filler).
Weight ideas by importance to understanding the material: a central concept counts more than a passing example.

Be specific and brief. Quote short phrases, not whole paragraphs. Do not invent content that is not in SOURCE.
A LOCAL_SCORE from a word-matching algorithm is included for reference only; use your own judgment.

Respond with a single JSON object only, no markdown and no text outside it, in exactly this shape:
{
  "score": 0,
  "summary": "",
  "ideas": [{ "idea": "", "status": "recalled", "importance": "high", "note": "" }],
  "errors": [{ "recall_quote": "", "source_quote": "", "explanation": "" }],
  "extras": [""],
  "study_tip": ""
}
"score" is an integer 0-100. "status" is one of "recalled", "partial", "missed". "importance" is one of "high", "medium", "low". Use empty arrays when there is nothing to list.`;

export interface AiInput {
  source: string;
  recall: string;
  local: { overall: number; coverage: number; accuracy: number };
  detail: 'brief' | 'detailed';
}

/** Longest source sent (characters). Bigger docs: pick a part. Keeps cost and latency sane. */
export const MAX_SOURCE_CHARS = 60_000;
export const MAX_RECALL_CHARS = 30_000;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Keep the student's text from closing our tags early. */
const fence = (text: string, tag: string) => text.replaceAll(`</${tag}>`, `< /${tag}>`);

export function buildUserPrompt(input: AiInput): string {
  return `<source>
${fence(input.source.trim(), 'source')}
</source>

<recall>
${fence(input.recall.trim(), 'recall')}
</recall>

<local_score>${input.local.overall}/100 (coverage ${pct(input.local.coverage)}, accuracy ${pct(input.local.accuracy)})</local_score>

Detail level: ${input.detail}`;
}

export function buildMessages(input: AiInput): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
  ];
}
