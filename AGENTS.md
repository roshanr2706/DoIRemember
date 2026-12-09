# AGENTS.md — read this first

Context for any coding agent (Claude, Codex, Cursor, …) working in this repo. Keep it short and current.

## What this is

**DoIRemember** is a Chrome (MV3) extension for **active recall on Google Docs**. It covers the doc, the user types what they remember, and it grades the attempt locally (idea-level and order-independent, not a plain diff). An optional AI check uses the user's own DeepSeek API key (`deepseek-flash`).

Full design and progress: **[`plan.md`](plan.md)**. That file is the source of truth.

## Working rules

1. **Start by reading `plan.md` §7 (checklist).** Pick the first unchecked item in the lowest unfinished milestone unless the user says otherwise.
2. **Check items off in `plan.md` in the same commit that finishes them.** If you only partly finish an item, leave it unchecked and add an indented note under it (`  - note: …`).
3. **Design changes go in `plan.md` first** (the relevant section plus a dated line in §9 Decision log), then into the code.
4. **Small commits** with messages like `M1: add stemmer + tests`. Don't commit build output (`.output/`, `.wxt/`), `node_modules/` or secrets.
5. Before you call something done, run `pnpm check` (typecheck + lint + tests) and `pnpm build`, and report real results.
6. The grading engine (`src/lib/grading/`) is **pure TypeScript**: no DOM, no `chrome.*`. Write the tests first (Vitest).

## Stack & commands

- WXT (Vite) + TypeScript strict + Vitest + vanilla DOM UI. Package manager: pnpm.
- `pnpm dev` runs a dev build with HMR (WXT opens Chrome with the extension loaded)
- `pnpm build` builds the production bundle into `.output/chrome-mv3/`
- `pnpm test` runs Vitest; `pnpm check` runs typecheck + lint + test
- `pnpm zip` creates the Web Store zip
- Manual load: `chrome://extensions` → Developer mode → Load unpacked → `.output/chrome-mv3`

- `pnpm format` runs Prettier on everything (run it before committing)
- If types for `defineBackground`/`browser` are missing (fresh clone), run `pnpm build` or `pnpm exec wxt prepare` to generate `.wxt/`.
- Use WXT's `browser` global (typed), not `chrome`: `chrome` has no types here. `browser.sidePanel`, `browser.commands`, etc. all work.
- `pnpm playground` serves `playground/` on http://localhost:5179: the real overlay over a fake Docs page, with a memory store. Use it to check UI changes in a browser (also in `.claude/launch.json`).
- Icons come from `node scripts/make-icons.mjs` (writes `public/icon/*` and `store/icon-128.png`). Store listing text and review answers: `store/SUBMISSION.md`.

## Architecture in one breath

- `entrypoints/docs.content.ts` runs on `docs.google.com/document/*`: fetches the doc text (export endpoint), owns the overlay (cover → recall → review), and runs local grading.
- `entrypoints/background.ts`: `chrome.commands` shortcuts, message routing, **all AI calls** (the API key never enters the Docs page).
- `entrypoints/sidepanel/`: scope picker, controls, settings, history, AI report.
- `lib/messaging.ts`: typed message contracts. Add new messages there, never ad hoc.
- `lib/overlay/session.ts` (`RecallSession`) holds all recall behaviour and state with no DOM; `lib/overlay/overlay.ts` only renders that state. Put logic in the session and test it there.
- `lib/panel/`: side panel. `api.ts` wraps every Chrome call in `PanelApi`, `controller.ts` holds state/actions (test it with a fake `PanelApi`), `views.ts` renders. The playground runs the same panel in an iframe (`playground/panel.ts`) wired straight to its session.
- `lib/storage/`: `store.ts` (`KeyValueStore`; `memoryStore()` for tests), `settings.ts` (sync), `history.ts` (local).

## Gotchas (things that will bite you)

- **Google Docs renders text on `<canvas>`.** Don't scrape the DOM for text. Use `https://docs.google.com/document/d/<ID>/export?format=html`, fetched from the content script (same origin, so cookies go along). Can return 401/403 when the user lacks access or the owner disabled downloads; handle it and offer the paste fallback.
- **Docs catches keystrokes** in a hidden iframe (`.docs-texteventtarget-iframe`). Global shortcuts must use `chrome.commands`. Only handle Tab and other keys **inside our own overlay textarea**.
- The overlay lives in a **Shadow DOM** host on the top document. Only one Docs selector is relied on (`.kix-appview-editor`), always with a full-viewport fallback.
- **MV3 service worker** can be stopped at any time. Don't keep state in globals; use `chrome.storage`.
- **API key**: `chrome.storage.local` only (never `sync`), never logged, never sent to the content script, only used in the background toward `api.deepseek.com`.
- **DeepSeek API** (see plan §4): OpenAI-compatible `POST https://api.deepseek.com/chat/completions`, `Authorization: Bearer <key>`, model **`deepseek-flash`** (one constant in `src/lib/ai/client.ts`). Plain `fetch`, no SDK. JSON mode (`response_format: {type: "json_object"}`) **requires the word "json" and an example shape in the prompt**, and can return empty content: validate, retry once. Check `finish_reason === "length"`. Map 401/402/429/5xx to friendly messages. **Thinking is on by default** for `deepseek-flash`; we send `thinking: {type: "disabled"}`. Key tests use `GET /user/balance` (free). Old aliases `deepseek-chat`/`deepseek-reasoner` are retired; don't use them.
- **No top-level `interface`/`type` declarations in `src/entrypoints/*.ts`**: WXT 0.21 + Vite 8 then fails the build with "Cannot read properties of undefined (reading 'get')". Put types in `src/lib/` or infer them.
- Docs **tabs**: the plain export joins all tabs with no marker. Always export one tab (`&tab=` from the page URL, `exportUrl`), and key drafts/history/cache with `docKeyOf(ref)`.
- Permissions are kept small on purpose (easy install, store review). Ask before adding any; `api.deepseek.com` is an **optional** host permission.

## Conventions

- TypeScript strict, no `any` without a comment saying why. Named exports. Small pure functions in `lib/`.
- UI text: short, plain, friendly. No emoji in UI unless the user asks.
- Tests live in `tests/` and mirror `src/lib/`. Fixtures go in `tests/fixtures/`.

## Repo

- Public GitHub repo: `roshanr2706/DoIRemember`, default branch `main`. Nothing secret goes in it (no keys, no personal data).
