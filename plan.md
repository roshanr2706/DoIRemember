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

- `sidePanel`, `storage` (`activeTab` was dropped in M7: unused, since the `docs.google.com` host permission already exposes Docs tab URLs)
- `host_permissions`: `https://docs.google.com/*`, plus `https://api.deepseek.com/*` as an **optional** host permission requested only when the user turns on AI check
- Content script matches: `https://docs.google.com/document/*`

### 2.5 Storage

- `chrome.storage.sync`: settings (no secrets)
- `chrome.storage.local`: API key (never synced, never logged), attempt history, doc cache

---

## 3. Grading engine (local, no AI)

Goal: **better than a plain diff.** A line diff punishes recalling ideas in a different order, rewording, and small typos. Active recall cares about **which ideas were recalled**, so we grade by idea, ignore order, and allow for fuzzy wording.

### 3.1 Pipeline (as built; code in `src/lib/grading/`)

1. **Tokenize** (`normalize.ts`) on the original text so every token keeps its offsets: NFKC, lowercase, curly quotes → straight, contractions expanded (`don't` → `do not`, possessive `'s` dropped), number words to digits (`three` → `3`, tens up to `thousand`), decimals/thousands/percents kept as one number token (`3,000` → `3000`). Hyphens split words. Stopwords are flagged.
2. **Stem** (`stem.ts`): a light stemmer (plural, `-ed`, `-ing`, `-ly`, silent e) plus a table of irregular plurals and past forms (`leaves` → `leaf`, `ran` → `run`, `took` → `take`). Stopwords and numbers are not stemmed.
3. **Segment into idea units** (`segment.ts`): every line and bullet item is a unit (markers stripped); lines split into sentences (abbreviation-, initial- and decimal-aware; lowercase sentence starts allowed because typed recall is sloppy); sentences over 30 words are cut at `;`/`:` and then commas. Recall text is segmented the same way.
4. **Weight terms** (`weights.ts`): IDF-style over the source units. Stopwords 0.1; terms in every unit ~0.5; terms in one unit 1.0; numbers and proper nouns/acronyms (capitalized but not unit-initial, or ALL CAPS) ×1.5. **Key terms** = boosted terms + words with stems of 7+ letters. Recall-only words weigh 1.
5. **Typo tolerance** (`fuzzy.ts`, `makeCanonicalizer`): each recall stem is mapped to a source stem if equal, or else within OSA (Damerau-Levenshtein) distance 1 (2 for 8+ letters), only for words of 5+ letters that share a first letter. Numbers must match exactly (1945 ≠ 1946).
6. **Similarity** (`similarity.ts`), recall-oriented ("how much of source unit `s` is in recall units `R`"):
   `sim(s, R) = 0.6 · weightedTokenRecall + 0.25 · trigramContainment + 0.15 · bigramContainment`
   - `weightedTokenRecall`: share of `s`'s term weight found in `R`.
   - `trigramContainment`: share of `s`'s content-word character trigrams found in `R` (catches partial words and compounds). Containment instead of Dice, so a long recall unit isn't penalized for its length.
   - `bigramContainment`: share of `s`'s consecutive content-word pairs found in `R` (rewards keeping word order inside an idea).
7. **Align** (`align.ts`), order-independent and greedy over all pairs by descending similarity (pairs below 0.15 ignored): a source unit may draw on up to 2 recall units (taking a second only if it adds 0.05+); a recall unit may cover `max(2, ceil(words / avgSourceUnitWords) + 1)` source units, so one long run-on paragraph can still match everything.
8. **Classify** each source unit with strictness thresholds (`THRESHOLDS` in `grade.ts`): normal = recalled ≥ 0.7, partial ≥ 0.3, missed below; lenient 0.6/0.25; strict 0.85/0.45. **Credit** is 1 for recalled, 0 for missed, and the similarity itself for partial. If the unit's matched recall is missing one of its key terms, credit is capped at the raw similarity (a wrong year or name costs points even when the rest matches).
9. **Recall side**: each recall content word is "found" if its canonical stem is anywhere in the source, else "extra". A recall unit whose content is less than 50% found (by weight) is an **intrusion** (wrong fact or outside knowledge). Intrusions lower **accuracy**, never coverage.
10. **Missing key terms**: key terms that appear nowhere in the recall, sorted by weight, max 15, shown in their source spelling.
11. **Word marks + diff**: per-word marks with offsets into the original texts (source: found/missing/neutral; recall: found/extra/neutral), plus an ordered token diff per source unit against its matched recall units (`lcsDiff`, LCS-based; same output as Myers at these sizes).

### 3.2 Scores

- **Coverage** = Σ (unit weight × unit credit) / Σ unit weights, where unit weight = sum of the unit's term weights.
- **Accuracy** = found recall weight / total recall content weight (1 if the recall has no content words).
- **Overall** = `round(100 · coverage · (0.8 + 0.2 · accuracy)) − peekPenalty` (2 pts per peek, max 20), clamped to 0–100. Accuracy multiplies coverage so a near-empty but accurate recall can't score well. An empty recall is 0 with band `empty`.
- **Band**: ≥ 85 `strong`, ≥ 60 `getting-there`, else `review-again`.
- Also reported: recalled/partial/missed/intrusion counts and word counts. Time taken is tracked by the UI (M3), not the engine.

Reference scores on the fixture doc (6 sentences): perfect 100, reordered 100, typos 97, run-on without punctuation 100, close paraphrase 82, first half only 42, wrong year 97, two extra sentences 98 (accuracy 0.89), off-topic 0. A realistic half-remembered attempt with two wrong facts on the playground doc scores 37.

**Headings are not graded.** `scopeText` leaves them out: they are structure, not facts, and counting them as units made real attempts score far too low.

**Auto scope ("Part I wrote about").** `detectSpan(source, recall)` grades against the whole scope text, then takes the best contiguous run of source units by max-subarray over `sim − 0.25` (matched sentences add, unmatched subtract), widened to whole lines (paragraphs / list items). A skipped sentence inside the passage stays in and counts as missed; stray matches elsewhere are left out. Under 0.3 total it returns null and the whole doc is used. The session keeps the result as `detected` and the review says which paragraphs were graded. Text selection in Docs can't be used for this: the page is a canvas and the selection isn't readable.

### 3.3 Interface (pure, testable)

```ts
gradeRecall(source: string, recall: string, opts?: GradeOptions): GradeResult
// GradeOptions = { strictness?: 'lenient'|'normal'|'strict'; peeks?: number; peekPenalty?: boolean }
// GradeResult  = { overall, coverage, accuracy, band, peekPenalty, sourceUnits, recallUnits,
//                  missingKeyTerms, stats }  (full types in src/lib/grading/types.ts)
```

Import from `src/lib/grading` (the `index.ts` barrel). **No DOM or chrome APIs** in this folder, so it runs in Vitest and in any context. Grades a 5,000-word doc against a 2,500-word recall in under a second.

### 3.4 Test corpus

`tests/fixtures/photosynthesis.ts` has original source text plus recall variants: perfect copy, reordered, typos, run-on, paraphrase, half, off-topic, wrong year, extra sentences, and a bulleted list recalled out of order. `tests/grading/grade.test.ts` checks the invariants: perfect ≥ 98, reordering costs ≤ 3 pts, typos cost ≤ 5 pts, empty = 0, off-topic ≤ 15, half recall 30–65, wrong numbers flagged, extras lower accuracy only, peek penalty, strictness ordering, and that every offset points at real text. `perf.test.ts` guards speed.

---

## 4. AI check (optional)

- **Provider: DeepSeek, model `deepseek-flash`** (served by DeepSeek-V4.1-Flash; the retired `deepseek-v4-flash` id is still accepted). Cheap: $0.30 in (cache miss) / $1.20 out per million tokens at peak, half that off-peak, so well under 1¢ per typical check. The model name is a constant in `src/lib/ai/client.ts` (not a user setting) so it's easy to update when DeepSeek renames models.
- **Off by default.** Settings: `AI check` toggle, `DeepSeek API key` (password field, with show/hide and "Test key"), `Feedback detail` (brief/detailed). Link to `https://platform.deepseek.com/api_keys` for getting a key.
- Turning it on requests the optional host permission for `api.deepseek.com`.
- The call runs in the **background service worker** (keeps the key out of the Docs page context). The content script and side panel send a `runAiCheck` message with `{ source, recall, localResult }`.
- Request: `POST https://api.deepseek.com/chat/completions`, header `Authorization: Bearer <key>`, body `{ model: "deepseek-flash", messages: [system, user], response_format: { type: "json_object" }, thinking: { type: "disabled" }, temperature: 0.2, max_tokens: 3000 (brief) / 6000 (detailed), stream: false }`.
  - **Thinking is on by default** for `deepseek-flash` (effort high). We turn it off: grading doesn't need it, and it is slower, costs more, and ignores `temperature`.
  - Source over 60,000 characters (or recall over 30,000) is refused before calling: "pick a smaller part".
  - JSON mode requires the word "json" in the prompt and an example of the output shape; the prompt below includes both.
  - JSON mode can occasionally return empty `content`. Validate the parsed object against the schema (hand-written type guard, no extra dependency); on empty or invalid output, retry once, then show "AI check failed, try again".
  - Check `choices[0].finish_reason`: `length` means truncated (show an error, don't render partial JSON).
  - Errors by HTTP status: 401 → "Check your API key", 402 → "Your DeepSeek balance is empty", 429 → "Too many requests, try again shortly", 5xx/503 → "DeepSeek is busy, try again", network failure → offline message. Use an `AbortController` timeout of about 60s.
  - **Test key** uses `GET /user/balance` (no tokens spent): 200 + `is_available` says whether the key works and the balance can pay; 401 = bad key.
  - Verified against `https://api-docs.deepseek.com` on 2026-12-09 (models, JSON mode, thinking mode, error codes, pricing, balance endpoint). Not yet called with a real key; do that in the M7 manual pass.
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
│  │  ├─ docs/               # docId.ts, exportFetch.ts, parseExport.ts (HTML → DocModel), docCache.ts, current.ts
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
- [x] Term weighting (IDF-ish, stopwords, key-term boosts) + tests
- [x] Similarity measures (weighted token recall with typo tolerance, char-trigram Dice, bigram overlap) + tests
- [x] Unit alignment (order-independent, many-to-one) + tests
- [x] Token-level Myers diff mapped back to original text + tests
- [x] `gradeRecall` with scores and classification + fixture-corpus tests (§3.4 invariants)

### M2 — Doc text extraction

- [x] Parse doc ID from URL (incl. `/u/0/`, `/edit`, `?tab=` variants) + tests
  - note: keeps the `/u/N` account prefix so multi-account users fetch with the right login. Published (`/d/e/…/pub`) links are rejected.
- [x] Fetch `export?format=html` from the content script; handle 401/403 (no access / download disabled) with a clear message
  - note: `redirect: 'manual'` so a sign-in redirect becomes a "signed out" error instead of a CORS failure. Status mapping (403 = download disabled, 404 = no access) is from expectation, **not yet verified on a real doc**; check in the M7 manual pass.
- [x] Parse export HTML → `DocModel` with sections by heading + tests (fixture HTML)
  - note: fixture in `tests/fixtures/docs-export.html` is modelled on Docs' export format, not a captured real export. Replace it with a real one (any test doc) during the M7 manual pass.
- [x] Cache per doc with "Refresh"
- [x] "Paste source" fallback path
  - note: storage and parsing done (`savePastedDoc`, `#` lines = headings). Paste boxes: on the overlay's error screen (M3) and in the side panel ("Paste text instead", M5).

### M3 — Overlay (cover + recall + review)

- [x] Shadow-DOM overlay over `.kix-appview-editor` with full-viewport fallback; follows resize/scroll
  - note: `src/lib/overlay/overlay.ts`. Keyboard/clipboard events are stopped at the cover so Docs never sees them. **Not yet tried on real Docs**: check placement and whether Docs steals focus back (M7).
- [x] Recall view: big textarea, timer, peek counter, word count; Tab = check, Shift+Tab = back, Esc = close
  - note: also Ctrl/Cmd+Enter = check (needed when Tab is set to insert a tab). The header has a scope picker and a reload button, so the overlay works on its own before the side panel exists.
- [x] Peek (hold the shortcut or button) temporarily hides the overlay
  - note: hold the button (pointer or Space/Enter). `chrome.commands` has no key-up, so the keyboard shortcut will be a timed peek (`session.peekFor`, 2.5 s), wired in M4.
- [x] Review view: scores, per-unit source highlighting, intrusions, missing key terms, word diffs, "Try again", "Show doc"
- [x] Recall draft survives the overlay closing or reopening (until graded or reset)
  - note: saved per doc + scope in `storage.local` (debounced, and on `pagehide`), so it also survives a tab reload. Each graded attempt is saved to history (`src/lib/storage/history.ts`); the list is in the side panel (M5).
- [x] Opaque and blur cover styles

### M4 — Background, commands, messaging

- [x] Typed message contracts (`messaging.ts`)
  - note: `ContentMessage` (toggle/open/close/peek/check/reset/setScope/refresh/paste/getState) → content script, which replies `ContentReply` with a `PanelState`; `StateBroadcast` (`recall/state`) from the content script to the side panel, throttled to ~3/s. Runtime guards validate everything received; the content script also checks `sender.id`.
- [x] `chrome.commands`: toggle recall (`Alt+Shift+R`), peek (`Alt+Shift+P`)
  - note: peek via shortcut is a 2.5 s timed peek (no key-up events for commands). **Not yet pressed in real Chrome**; check in the M7 manual pass that Docs doesn't swallow Alt+Shift+R/P first and that they can be rebound at `chrome://extensions/shortcuts`.
- [x] Background routes commands to the active Docs tab; ignores non-Docs tabs gracefully
  - note: `src/lib/commands.ts` (`routeCommand`). Non-Docs tabs are ignored silently. If the Docs tab was open before install/update (no content script), the toolbar icon shows a red "!" with "Reload this Google Doc" for 6 s.

### M5 — Side panel

- [x] Panel shell + styles (clean, readable, works in light and dark)
  - note: `src/lib/panel/` = `api.ts` (all Chrome calls behind `PanelApi`), `controller.ts` (state + actions, tested with a fake API), `views.ts` (re-renders from the model, keeps focus/caret and the Settings open state). Checked in the playground's panel column (`playground/panel.html`), light and dark. **Not yet opened as a real Chrome side panel** (M7).
- [x] Current doc + scope picker wired to the content script
  - note: follows the active tab (`tabs.onActivated`/`onUpdated`/`windows.onFocusChanged`) and live `recall/state` broadcasts from that tab only. `recall/getState` makes the content script load the doc quietly (`RecallSession.prepare()`, no cover) so title and sections show before any recall. Docs open since before install show "Reload page".
- [x] Controls (start / peek / check / reset)
  - note: buttons depend on the mode (Start recall; Check/Peek/Start over/Close; Try again/Close). Panel Peek is the timed 2.5 s peek. Current shortcuts from `commands.getAll()` with a "Change" link to `chrome://extensions/shortcuts`.
- [x] Settings form persisted to `chrome.storage.sync`
  - note: grading strictness, Tab behaviour, cover style, peek penalty, Recall button. AI settings come with M6.
- [x] History list (per doc + scope) from `chrome.storage.local`; click to view a past review
  - note: current part by default, "All parts" to see every attempt. Clicking one opens it in the doc's results view, re-graded against the doc's current text with the strictness it was graded with (`RecallSession.showAttempt`; not re-saved, the in-progress draft is kept). Clear history needs a second click.

### M6 — AI check (optional)

- [x] Settings: toggle, DeepSeek key (local only), test key, detail level, privacy note
  - note: in the panel's Settings. Key field is a password input with Show/Hide, saved to `storage.local` (`deepseekApiKey`) on change; "Get a key" opens platform.deepseek.com.
- [x] Optional host permission request for `api.deepseek.com` when enabling
  - note: requested straight from the toggle's click; refused = toggle stays off with an explanation. The background also checks the permission before every call.
- [x] Background DeepSeek client (`fetch`, `deepseek-flash`, JSON mode) with the §4.1 prompt, schema validation, one retry on empty/invalid JSON, status-based error messages, timeout
  - note: `src/lib/ai/` = `prompt.ts`, `report.ts` (`parseAiReport`: repairs small slips, drops bad items, rejects wrong shapes), `client.ts`, `background.ts` (`handleBackgroundMessage`), `keyStore.ts`, `render.ts`. **Never called with a real key yet** (M7).
- [x] Render AI report in the review view and the side panel; local grade never blocked
  - note: runs automatically after Check when the AI check is on; "Check with AI" / retry buttons otherwise (also for past attempts opened from history). Drawn into its own slot so the results view isn't rebuilt. Late answers for results that changed are dropped. AI results are not saved to history.
- [x] Unit tests for prompt building, response validation and error mapping (`fetch` mocked)
  - note: `tests/ai/`, plus session, overlay and panel tests. The playground fakes `fetch` only (real handler and client); key `bad` simulates a 401.

### M7 — Polish & ship

- [ ] Manual test pass on real Docs (long doc, doc with tabs, view-only doc, download-disabled doc)
  - check: real export status codes for each case match `exportFetch.ts`; multi-tab docs (does export include all tabs, and does `?tab=` matter?); capture a real export as a test fixture
  - note (2026-12-09, Claude driving the user's Chrome on test docs it created):
    - **Works on real Docs:** export fetch (200) and parsing; cover placement under toolbar + ruler; typing goes to our textarea, not Docs; Tab grades without leaking to Docs; Show doc / Esc / Esc; focus returns to Docs' typing frame on close. Real export saved as `tests/fixtures/docs-export-real.html`.
    - **Long doc** (~6,400 words, 257 parts with repeated headings): text loads in 0.5 s, grading 384 sentences takes 0.23 s, part ids unique.
    - **Doc with tabs: bug found and fixed.** The plain export joins all tabs with no marker (tab 2 landed under tab 1's last heading). Now exports `&tab=<id>` from the page URL, keys data per tab (`docKeyOf`), and swaps sessions on an in-page tab switch (`wxt:locationchange`). Verified on the real doc.
    - **Checked by the user (2026-12-09):** `Alt+Shift+R` / `Alt+Shift+P` work on real Docs (Docs doesn't swallow them), and the side panel works (part picker, controls, history).
    - **Still unverified:** view-only and download-disabled docs (status codes / paste fallback), signed-out errors, a real DeepSeek call. Tick this item once those are seen once.
    - **Not testable from automation:** `chrome.commands` shortcuts (synthetic keys don't reach Chrome's accelerators), the side panel (`chrome-extension://` pages can't be opened by the tool), view-only and download-disabled docs (need a doc owned by someone else), signed-out errors, a real DeepSeek call. Left for the user.
- [x] Accessibility: focus handling, ARIA labels, keyboard-only flow
  - note: the cover traps Tab/Shift+Tab inside itself (it is `aria-modal`) and gives focus back to where it was on close. Shift+Tab = "Keep editing" only when focus is on the results themselves, so keyboard users can step back through buttons. From the recall box, Shift+Tab reaches the header controls; Tab/Ctrl+Enter check, Esc closes, Alt+Shift+P peeks. Results and loading screens are labelled/announced. Checked with real key presses in the playground; **not yet with a screen reader**.
- [x] Real icons + store screenshots
  - note: screenshots are 1280×800 PNGs in `store/screenshots/`, captured on the real test doc.
  - note: icons done (`scripts/make-icons.mjs`: page with a yellow cover card and a check mark; `store/icon-128.png` has the store's 16 px padding). Screenshots still to take on a real Google Doc (1280×800), see `store/SUBMISSION.md`.
- [x] `README.md`: install (load unpacked now; Web Store later), usage, privacy
  - note: plus `PRIVACY.md`, the store's privacy policy URL now that the repo is public: https://github.com/roshanr2706/DoIRemember/blob/main/PRIVACY.md. README has a plain-language "How it works".
- [x] `pnpm zip` → Chrome Web Store submission checklist (privacy policy, permission justifications)
  - note: `pnpm zip` gives `.output/doiremember-0.1.0-chrome.zip` (37 kB). `store/SUBMISSION.md` has the listing text, single purpose, permission justifications and data-use answers. Submitting needs the user's developer account.

### Later / nice to have

- [x] Auto scope: "Part I wrote about" finds the passage a short recall is about and grades only that (`detectSpan`, §3)
  - note: tested in the playground and with unit tests; not yet tried on a real doc.
- [ ] Spaced repetition: suggest which sections to review next based on history
- [ ] Recall by voice (Web Speech API)
- [ ] Cloze mode: hide only key terms instead of the whole doc
- [ ] Support other sites (any page via a text selection)
- [ ] Embedding-based semantic similarity as a local middle tier between the algorithm and the LLM

---

## 8. Risks & mitigations

| Risk                                                                                 | Mitigation                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API key readable by content scripts (`storage.local` is shared with them by default) | Our content script never reads it, and the key is only used in the background. The Docs page itself can't reach extension storage. Revisit `storage.local.setAccessLevel` if we ever need stricter isolation |
| Docs DOM selectors change                                                            | Only one selector is used (for overlay placement), with a full-viewport fallback. Text comes from the export endpoint, not the DOM                                                                           |
| Export blocked (download/copy disabled by the owner)                                 | Clear message + "Paste source" fallback                                                                                                                                                                      |
| Huge docs → slow grading                                                             | Scope to a section; alignment is O(S·R) on units (fine for a few hundred units); show a warning above ~20k words                                                                                             |
| API key exposure                                                                     | Stored in `storage.local` only, used only in the service worker, never logged, never sent anywhere except `api.deepseek.com`                                                                                 |
| DeepSeek renames or retires the model                                                | Model name is one constant; errors from an unknown model show a clear message                                                                                                                                |
| Tab conflicts with Docs                                                              | Tab is handled only inside our own textarea; the global toggle uses `chrome.commands`                                                                                                                        |
| MV3 service worker sleeps mid-request                                                | AI call is a single request; on failure, show a retry button                                                                                                                                                 |

---

## 9. Decision log

- 2026-12-08: Export endpoint over Docs API/OAuth (no OAuth = easier install). WXT + TS + Vitest. Vanilla DOM UI. Local idea-unit grading first; AI optional via the user's own Anthropic key, default model `claude-opus-5-5`.
- 2026-12-08: M1 grading refinements (see §3): containment instead of Dice; length-proportional recall-unit capacity (handles run-on recall); fuzzy matching only for 5+ letter words with the same first letter, never numbers; credit curve with thresholds; overall = coverage × (0.8 + 0.2 × accuracy) instead of a weighted sum; missing key term caps a unit's credit; irregular-form table in the stemmer.
- 2026-12-08: M2 doc model: sections keyed by heading slug (dupes get `-2`), text before the first heading is an `intro` section; list items become `- ` lines and table rows `cell; cell` lines; comments and footnotes dropped. A section's scope includes its subsections but not its own heading. Export cache: 10 min TTL in `storage.local`, pruned after a day; pasted text wins until Refresh.
- 2026-12-08: M3 grading recalibration after trying a realistic attempt in the playground (it scored 15 for roughly half the ideas): headings removed from the graded text, partial credit = similarity instead of a linear remap, normal thresholds 0.7/0.3 (lenient 0.6/0.25, strict 0.85/0.45). Same attempt now scores 37; all fixture invariants still hold.
- 2026-12-08: M3 overlay: scope picker + reload button live in the overlay header too (works before the side panel exists). Dev playground (`pnpm playground`, port 5179) mounts the real overlay over a fake Docs layout for visual checks.
- 2026-12-08: M4: side panel talks to the Docs tab only through `ContentMessage`s (the session stays in the content script; the panel is a remote control). No `tabs` or `scripting` permission needed: host permission lets the background see Docs tab URLs.
- 2026-12-08: M5: the blur cover applies only while typing; results always get a solid background (small text over a blurred page was hard to read). Refresh while the cover is closed loads quietly instead of flashing a loading cover.
- 2026-12-09: Added auto scope ("Part I wrote about") as a picker option, not the default: Whole doc stays the default so stopping halfway still scores as half.
- 2026-12-09: Repo made public (history checked: no secrets; commits use the GitHub no-reply email).
- 2026-12-09: M7: doc tabs are handled one tab at a time (export `&tab=`, data keyed per tab; the first tab keeps the plain doc id so existing data still matches).
- 2026-12-09: M7: dropped the unused `activeTab` permission (fewer permissions to justify in review). Store listing icon generated with padding.
- 2026-12-09: M6: thinking mode disabled for the AI check; "Test key" uses the free `/user/balance` endpoint; inputs capped at 60k/30k characters; brief/detailed set `max_tokens` 3000/6000. The recall text is fenced so it can't close the prompt's `<recall>` tag.
- 2026-12-08: AI check switched to **DeepSeek** (user's own key), model `deepseek-flash`, plain `fetch` + JSON mode, no SDK. Anthropic option dropped. A "copy prompt to claude.ai" option was considered and rejected.
