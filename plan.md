# DoIRemember — Implementation Plan

A Chrome extension for active recall on Google Docs. You read a doc, hide it, type out everything you remember, and get a grade showing what you got, what you missed and what you added. An optional AI check (bring your own DeepSeek API key) gives feedback that understands meaning, not just wording.

> **How to use this file:** it is the source of truth for progress. Check items off (`- [x]`) **in the same commit** that finishes them. If you change the design, update the relevant section here first. See `AGENTS.md` for working rules.

---

## 1. Problem & user flow

**Today:** the user reads a Google Doc, opens Notepad, types everything she remembers, then compares it with the doc by eye.

**Target flow:**

1. Open a Google Doc. Click the extension icon, which opens the **side panel**.
2. Pick a **scope**: the whole doc or one section (from the doc's headings).
3. Press the **toggle shortcut** (default `Alt+Shift+R`, also a button in the panel). The doc is **covered** by an opaque overlay with a large "recall" text box.
4. Type from memory. Optional: hold **Peek** (`Alt+Shift+P` or a button) to briefly show the doc. Peeks are counted and lower the score.
5. Press **Tab** in the recall box (or click "Check") to **grade**. The overlay switches to the **Review** view:
   - an overall score plus coverage and accuracy numbers
   - the source text with each sentence marked **recalled / partial / missed**
   - your text with **extra or wrong** content marked
   - a word-level diff for each matched sentence pair
6. If **AI check** is enabled and a key is saved, an AI report also appears: concepts missed, factual errors, paraphrases that count as correct, and a short study tip.
7. `Esc` or the toggle closes the overlay. Each attempt is saved in local history for that doc and section.

### Modes

| Mode     | Doc visible?            | What's shown                                                                    |
| -------- | ----------------------- | ------------------------------------------------------------------------------- |
| `off`    | yes                     | nothing injected (only a small floating "Recall" pill, which can be turned off) |
| `recall` | **no** (covered)        | overlay + recall textarea + timer + peek count                                  |
| `peek`   | yes, temporarily        | overlay hidden while the key or button is held                                  |
| `review` | no (covered by results) | grading results; buttons: "Try again", "Show doc", "Close"                      |

About **Tab as the toggle** (as suggested): Google Docs catches most keystrokes inside its own hidden iframe, so a page-level Tab listener is unreliable and would break indenting in Docs. Instead:

- The global toggle is a `chrome.commands` shortcut (works no matter where focus is; the user can rebind it at `chrome://extensions/shortcuts`).
- **Inside our recall textarea**, Tab is ours: `Tab` = check/grade, `Shift+Tab` = back to recall from review. A setting can change Tab to insert a tab character instead.

---

## 2. Key technical decisions

### 2.1 Getting the doc text (Docs renders on canvas)

Google Docs draws text on a `<canvas>`, so the text is **not** in the DOM. Options considered:

| Option                                                                                                                                                         | Verdict                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Scrape the DOM                                                                                                                                                 | No: canvas rendering, and the internal DOM changes often                                                                    |
| Google Docs API + OAuth                                                                                                                                        | No for v1: needs a Cloud project, OAuth consent and app verification, which makes install harder (the opposite of the goal) |
| **Export endpoint** `https://docs.google.com/document/d/<ID>/export?format=html` fetched **from the content script** (same origin, so the user's cookies work) | **Yes.** No OAuth, works for any doc the user can view. HTML keeps the headings, so we can build sections                   |
| Fallback: "Paste source text" box in the side panel                                                                                                            | **Yes**, for docs where export is blocked (owner disabled download/copy) or for non-Docs use                                |

Parse the exported HTML with `DOMParser` into a `DocModel { title, sections: [{ id, heading, level, paragraphs: string[] }] }`. Strip inline styles, images and comments. Cache it per doc ID with a short TTL and a "Refresh" button.

### 2.2 Covering the doc

Inject the overlay into the **top document** as a Shadow DOM host (so Docs CSS can't leak in and ours can't leak out). Position it over the editor area (`.kix-appview-editor`, falling back to the whole viewport below the toolbar). Keep it in place with a `ResizeObserver` and on window resize. Opaque background by default, with an optional "blur" style in settings. Keep the overlay working if the selectors change: **fall back to covering the full viewport**.

### 2.3 Stack

- **WXT** (Vite-based MV3 framework): built-in entrypoints for side panel, content script and background, plus HMR and zip packaging for the Chrome Web Store.
- **TypeScript** (strict). **Vanilla DOM + small helpers** for the UI. No React, to keep the bundle small and the code easy for agents to follow. (Preact is allowed later if the UI gets complex. Record that decision here if so.)
- **Vitest** for unit tests (the grading engine is pure TS and fully tested).
- **Plain `fetch`** for the AI check against DeepSeek's OpenAI-compatible API (called from the background service worker, because the user supplies their own key). No SDK dependency.
- Package manager: **pnpm** (npm works too; scripts must work with both).

### 2.4 Permissions (keep them small for easy install and store review)

- `sidePanel`, `storage`, `activeTab`
- `host_permissions`: `https://docs.google.com/*`, plus `https://api.deepseek.com/*` as an **optional** host permission requested only when the user turns on AI check
- Content script matches: `https://docs.google.com/document/*`

### 2.5 Storage

- `chrome.storage.sync`: settings (no secrets)
- `chrome.storage.local`: API key (never synced, never logged), attempt history, doc cache

---

## 3. Grading engine (local, no AI)

Goal: **better than a plain diff.** A line diff punishes recalling ideas in a different order, rewording, and small typos. Active recall cares about **which ideas were recalled**, so we grade by idea, ignore order, and allow for fuzzy wording.

### 3.1 Pipeline

1. **Normalize** (both texts): Unicode NFKC, lowercase, normalize quotes and dashes, collapse whitespace, strip most punctuation (keep decimal points and `%`), number words to digits for 0–20 ("three" becomes "3"), expand common contractions.
2. **Tokenize** into words, then **stem** (a small Porter-style stemmer: `running`, `runs`, `ran`… at least `-ing/-ed/-s/-es/-ly`).
3. **Segment into units** ("idea units"): split the source into sentences (abbreviation-aware: `e.g.`, `Dr.`, `U.S.`), and split long sentences (> 30 tokens) at `;`, `:` and clause commas. Bullet or list items are units of their own. Segment the recall text the same way.
4. **Weight terms**: inside the chosen scope, compute IDF-style weights over the source units. Stopwords get about 0.1 weight. Numbers, capitalized terms in the original source (proper nouns) and rare terms get boosted (×1.5). These are the **key terms**.
5. **Match units** (order-independent): for each source unit `s` and recall unit `r`, compute
   `sim(s, r) = 0.6 · weightedTokenRecall(s ← r) + 0.25 · charTrigramDice(s, r) + 0.15 · bigramOverlap(s, r)`
   - `weightedTokenRecall`: the share of `s`'s key-term weight found in `r`. A token counts as found if stems are equal **or** the Damerau-Levenshtein distance is ≤ 1 (≤ 2 for tokens of length ≥ 8). This forgives typos.
   - `charTrigramDice`: catches partial words and compound differences.
   - `bigramOverlap`: rewards keeping word order _inside_ an idea.
     Then do a greedy (or Hungarian, if cheap enough) **one-to-many** assignment: a recall unit may cover up to 2 source units (people merge sentences), and a source unit may be covered by up to 2 recall units (people split them).
6. **Classify** each source unit: `recalled` (sim ≥ 0.75), `partial` (0.4–0.75), `missed` (< 0.4). Thresholds live in settings ("Strictness: lenient / normal / strict").
7. **Intrusions**: recall units with best sim < 0.3 to any source unit are **extra** (could be wrong facts or outside knowledge). They are shown, but they only count against **accuracy**, not coverage.
8. **Key-term check**: list the source key terms that are missing from the whole recall text (for example, a missed number or name even though the sentence was mostly right).
9. **Word-level diff** for each matched pair: token-level LCS (Myers) on normalized tokens, mapped back to the original text for display (green = matched, red strikethrough = missing from recall, amber = extra or changed).

### 3.2 Scores

- **Coverage** = Σ over source units of (unit weight × unit sim, capped at 1) / Σ unit weights. Unit weight = the unit's total key-term weight.
- **Accuracy (precision)** = 1 − (intrusion weight / total recall weight).
- **Overall** = `0.8 · coverage + 0.2 · accuracy − peekPenalty` (2 pts per peek, capped at 20), shown as 0–100 with a letter-like band (e.g., "Strong / Getting there / Review again").
- Also report: units recalled/partial/missed counts, key terms missed, time taken.

### 3.3 Interface (pure, testable)

```ts
gradeRecall(source: string, recall: string, opts?: GradeOptions): GradeResult
// GradeResult = { overall, coverage, accuracy, units: SourceUnitResult[], intrusions: RecallUnit[],
//                 missingKeyTerms: string[], pairs: AlignedPair[], stats }
```

Lives in `src/lib/grading/` with **no DOM or chrome APIs**, so it runs in Vitest and in any context.

### 3.4 Test corpus

`tests/fixtures/` has hand-made `(source, recall, expectedBand)` cases: a perfect copy, a reordered copy, paraphrases, typos, a half recall, a confident wrong recall, lists, numbers and dates, and a very short doc. Tests check bands and invariants (reordering doesn't change coverage much, typos lose ≤ 5 pts, an empty recall scores 0, a perfect copy scores ≥ 98).

---

## 4. AI check (optional)

- **Provider: DeepSeek, model `deepseek-flash`** (DeepSeek's current Flash model; legacy alias `deepseek-v4-flash` still accepted). Cheap: roughly $0.30 in / $1.20 out per million tokens at peak, so about 0.3¢ per typical check. The model name is a constant in `src/lib/ai/client.ts` (not a user setting) so it's easy to update when DeepSeek renames models.
- **Off by default.** Settings: `AI check` toggle, `DeepSeek API key` (password field, with show/hide and "Test key"), `Feedback detail` (brief/detailed). Link to `https://platform.deepseek.com/api_keys` for getting a key.
- Turning it on requests the optional host permission for `api.deepseek.com`.
- The call runs in the **background service worker** (keeps the key out of the Docs page context). The content script and side panel send a `runAiCheck` message with `{ source, recall, localResult }`.
- Request: `POST https://api.deepseek.com/chat/completions`, header `Authorization: Bearer <key>`, body `{ model: "deepseek-flash", messages: [system, user], response_format: { type: "json_object" }, temperature: 0.2, max_tokens: 4000, stream: false }`.
  - JSON mode requires the word "json" in the prompt and an example of the output shape; the prompt below includes both.
  - JSON mode can occasionally return empty `content`. Validate the parsed object against the schema (hand-written type guard, no extra dependency); on empty or invalid output, retry once, then show "AI check failed, try again".
  - Check `choices[0].finish_reason`: `length` means truncated (show an error, don't render partial JSON).
  - Errors by HTTP status: 401 → "Check your API key", 402 → "Your DeepSeek balance is empty", 429 → "Too many requests, try again shortly", 5xx/503 → "DeepSeek is busy, try again", network failure → offline message. Use an `AbortController` timeout of about 60s.
  - Verify these API details against `https://api-docs.deepseek.com` when implementing M6; record any differences here.
- Show the AI result **next to** the local grade. The local grade is always computed first and never waits on the AI.
- Privacy note in settings: "When AI check is on, the selected doc text and your recall are sent to DeepSeek using your key."

### 4.1 Prompt (v1, stored in `src/lib/ai/prompt.ts`)

**System:**

```
You are a precise, encouraging study coach grading an active-recall attempt.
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
"score" is an integer 0-100. "status" is one of "recalled", "partial", "missed". "importance" is one of "high", "medium", "low". Use empty arrays when there is nothing to list.
```

**User:**

```
<source>
{{source}}
</source>

<recall>
{{recall}}
</recall>

<local_score>{{overall}}/100 (coverage {{coverage}}, accuracy {{accuracy}})</local_score>

Detail level: {{brief|detailed}}
```

**Output schema (validated in code with a type guard after `JSON.parse`):**

```json
{
  "score": "integer 0-100, meaning-based recall score",
  "summary": "1-2 sentences on how the attempt went",
  "ideas": [
    {
      "idea": "short label",
      "status": "recalled|partial|missed",
      "importance": "high|medium|low",
      "note": "what was missing, if partial/missed"
    }
  ],
  "errors": [{ "recall_quote": "string", "source_quote": "string", "explanation": "string" }],
  "extras": ["string"],
  "study_tip": "one concrete suggestion for the next attempt"
}
```

---

## 5. Side panel (settings + control center)

Sections:

1. **Current doc**: title, scope picker (Whole doc / section dropdown from headings), "Refresh text", "Paste source instead" fallback.
2. **Controls**: Start recall, Peek, Check, Reset. Shows the current shortcut with a link to `chrome://extensions/shortcuts`.
3. **Grading**: strictness (lenient/normal/strict), peek penalty on/off, Tab behaviour (check vs insert tab), cover style (opaque/blur), show the floating pill.
4. **AI check**: toggle, API key, test key, model, detail level, privacy note.
5. **History**: past attempts for this doc and section (date, score, time). Click one to see its review. "Clear history."

---

## 6. File layout (target)

```
DoIRemember/
├─ plan.md                  # this file (source of truth for progress)
├─ AGENTS.md                # rules + context for coding agents
├─ README.md                # user-facing install & usage
├─ package.json / pnpm-lock.yaml / tsconfig.json / wxt.config.ts / vitest.config.ts
├─ src/
│  ├─ entrypoints/
│  │  ├─ background.ts       # commands, message router, AI calls
│  │  ├─ docs.content.ts     # content script on docs.google.com/document/*
│  │  └─ sidepanel/          # index.html, main.ts, styles.css
│  ├─ lib/
│  │  ├─ grading/            # normalize, tokenize, stem, segment, weights, similarity, align, diff, grade.ts
│  │  ├─ docs/               # docId.ts, exportFetch.ts, parseExport.ts (HTML → DocModel)
│  │  ├─ overlay/            # overlay.ts (shadow DOM), recallView.ts, reviewView.ts, styles.css
│  │  ├─ ai/                 # prompt.ts, schema.ts, client.ts
│  │  ├─ storage/            # settings.ts, history.ts, secrets.ts
│  │  └─ messaging.ts        # typed message contracts between contexts
│  └─ types.ts
├─ tests/
│  ├─ grading/*.test.ts
│  ├─ docs/*.test.ts
│  └─ fixtures/
└─ public/icons/
```

---

## 7. Milestones & checklist

Check items off as they are finished (in the same commit). Each milestone ends with `pnpm test` and `pnpm build` passing.

### M0 — Project setup

- [x] Write `plan.md` and `AGENTS.md`
- [x] `git init`, `.gitignore`, first commit, private GitHub repo, push
- [x] Scaffold WXT + TypeScript (strict) + Vitest; `pnpm dev`, `pnpm build`, `pnpm test`, `pnpm zip` scripts
- [x] Manifest: name, icons (placeholder), permissions from §2.4, side panel set to open on action click
- [x] ESLint + Prettier (minimal config) and a `pnpm check` script (typecheck + lint + test)

### M1 — Grading engine (pure TS, test-first)

- [x] `normalize` + `tokenize` + tests
- [x] Light stemmer + tests
- [x] Sentence/unit segmentation (abbreviation- and list-aware) + tests
- [ ] Term weighting (IDF-ish, stopwords, key-term boosts) + tests
- [ ] Similarity measures (weighted token recall with typo tolerance, char-trigram Dice, bigram overlap) + tests
- [ ] Unit alignment (order-independent, many-to-one) + tests
- [ ] Token-level Myers diff mapped back to original text + tests
- [ ] `gradeRecall` with scores and classification + fixture-corpus tests (§3.4 invariants)

### M2 — Doc text extraction

- [ ] Parse doc ID from URL (incl. `/u/0/`, `/edit`, `?tab=` variants) + tests
- [ ] Fetch `export?format=html` from the content script; handle 401/403 (no access / download disabled) with a clear message
- [ ] Parse export HTML → `DocModel` with sections by heading + tests (fixture HTML)
- [ ] Cache per doc with "Refresh"
- [ ] "Paste source" fallback path

### M3 — Overlay (cover + recall + review)

- [ ] Shadow-DOM overlay over `.kix-appview-editor` with full-viewport fallback; follows resize/scroll
- [ ] Recall view: big textarea, timer, peek counter, word count; Tab = check, Shift+Tab = back, Esc = close
- [ ] Peek (hold the shortcut or button) temporarily hides the overlay
- [ ] Review view: scores, per-unit source highlighting, intrusions, missing key terms, word diffs, "Try again", "Show doc"
- [ ] Recall draft survives the overlay closing or reopening (until graded or reset)
- [ ] Opaque and blur cover styles

### M4 — Background, commands, messaging

- [ ] Typed message contracts (`messaging.ts`)
- [ ] `chrome.commands`: toggle recall (`Alt+Shift+R`), peek (`Alt+Shift+P`)
- [ ] Background routes commands to the active Docs tab; ignores non-Docs tabs gracefully

### M5 — Side panel

- [ ] Panel shell + styles (clean, readable, works in light and dark)
- [ ] Current doc + scope picker wired to the content script
- [ ] Controls (start / peek / check / reset)
- [ ] Settings form persisted to `chrome.storage.sync`
- [ ] History list (per doc + scope) from `chrome.storage.local`; click to view a past review

### M6 — AI check (optional)

- [ ] Settings: toggle, DeepSeek key (local only), test key, detail level, privacy note
- [ ] Optional host permission request for `api.deepseek.com` when enabling
- [ ] Background DeepSeek client (`fetch`, `deepseek-flash`, JSON mode) with the §4.1 prompt, schema validation, one retry on empty/invalid JSON, status-based error messages, timeout
- [ ] Render AI report in the review view and the side panel; local grade never blocked
- [ ] Unit tests for prompt building, response validation and error mapping (`fetch` mocked)

### M7 — Polish & ship

- [ ] Manual test pass on real Docs (long doc, doc with tabs, view-only doc, download-disabled doc)
- [ ] Accessibility: focus handling, ARIA labels, keyboard-only flow
- [ ] Real icons + store screenshots
- [ ] `README.md`: install (load unpacked now; Web Store later), usage, privacy
- [ ] `pnpm zip` → Chrome Web Store submission checklist (privacy policy, permission justifications)

### Later / nice to have

- [ ] Spaced repetition: suggest which sections to review next based on history
- [ ] Recall by voice (Web Speech API)
- [ ] Cloze mode: hide only key terms instead of the whole doc
- [ ] Support other sites (any page via a text selection)
- [ ] Embedding-based semantic similarity as a local middle tier between the algorithm and the LLM

---

## 8. Risks & mitigations

| Risk                                                 | Mitigation                                                                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Docs DOM selectors change                            | Only one selector is used (for overlay placement), with a full-viewport fallback. Text comes from the export endpoint, not the DOM |
| Export blocked (download/copy disabled by the owner) | Clear message + "Paste source" fallback                                                                                            |
| Huge docs → slow grading                             | Scope to a section; alignment is O(S·R) on units (fine for a few hundred units); show a warning above ~20k words                   |
| API key exposure                                     | Stored in `storage.local` only, used only in the service worker, never logged, never sent anywhere except `api.deepseek.com`       |
| DeepSeek renames or retires the model                | Model name is one constant; errors from an unknown model show a clear message                                                      |
| Tab conflicts with Docs                              | Tab is handled only inside our own textarea; the global toggle uses `chrome.commands`                                              |
| MV3 service worker sleeps mid-request                | AI call is a single request; on failure, show a retry button                                                                       |

---

## 9. Decision log

- 2026-12-08: Export endpoint over Docs API/OAuth (no OAuth = easier install). WXT + TS + Vitest. Vanilla DOM UI. Local idea-unit grading first; AI optional via the user's own Anthropic key, default model `claude-opus-5-5`.
- 2026-12-08: AI check switched to **DeepSeek** (user's own key), model `deepseek-flash`, plain `fetch` + JSON mode, no SDK. Anthropic option dropped. A "copy prompt to claude.ai" option was considered and rejected.
