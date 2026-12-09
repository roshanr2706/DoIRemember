# DoIRemember

Active recall for Google Docs. Cover the doc, type everything you remember, and see what you got: which ideas you recalled, which you missed, and which details you got wrong. It grades ideas, not exact wording, so paraphrases, typos and a different order still count.

An optional AI check (DeepSeek, with your own API key) adds feedback on meaning.

## Install

The extension isn't on the Chrome Web Store yet. To install it from this repo:

1. Install [Node.js](https://nodejs.org) 20+ and [pnpm](https://pnpm.io/installation).
2. In this folder, run:
   ```sh
   pnpm install
   pnpm build
   ```
3. Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and choose the `.output/chrome-mv3` folder.
4. Pin DoIRemember from the puzzle-piece menu so its icon is always visible.
5. Reload any Google Docs tabs that were already open.

To update later: `git pull`, `pnpm build`, then click the reload arrow on the extension's card in `chrome://extensions`.

## Use

1. Open a Google Doc you're studying.
2. Click the **Recall** button at the bottom right of the page, or press **Alt+Shift+R**. The doc gets covered.
3. Type everything you remember. Your text is saved as you go, even if you close the tab.
4. Press **Tab** (or **Check**) to grade it.
5. Read the results: each sentence of the doc is marked _recalled_, _partly_ or _missed_, with the words you left out highlighted. Lines you wrote that aren't in the doc are flagged too.
6. **Try again** starts a fresh attempt. **Keep editing** (Shift+Tab) goes back to your text.

Stuck? **Hold to peek** (or Alt+Shift+P) shows the doc for a moment. Each peek costs 2 points, which you can turn off.

### Side panel

Click the toolbar icon to open the side panel. From there you can:

- pick one part of the doc (by heading) instead of the whole thing
- start, peek, check and start over
- see past attempts for this doc, and open any of them again
- change settings: grading strictness, what Tab does, solid or blurred cover, peek penalty

If a doc can't be read (for example, the owner turned off downloading), use **Paste text instead** and paste the text you're studying. Lines starting with `#` become parts.

### AI check (optional)

1. Get an API key at [platform.deepseek.com](https://platform.deepseek.com/api_keys) and add some credit. Each check costs a fraction of a cent.
2. In the side panel's Settings, tick **Check my answers with DeepSeek too** and allow access to `api.deepseek.com` when Chrome asks.
3. Paste the key and click **Test key**.

After each Check, the AI report appears under your score: its own score, the ideas you missed or only partly got, mistakes, and a tip for next time.

### Shortcuts

| Action                  | Default            |
| ----------------------- | ------------------ |
| Cover / uncover the doc | Alt+Shift+R        |
| Peek (2.5 seconds)      | Alt+Shift+P        |
| Check (in the text box) | Tab, or Ctrl+Enter |
| Back to editing         | Shift+Tab          |
| Close                   | Esc                |

Change them at `chrome://extensions/shortcuts`. In Settings, Tab can type a tab character instead, and then Ctrl+Enter checks.

## Privacy

Everything stays in your browser unless you turn on the AI check. Then the part of the doc you're studying and what you typed are sent to DeepSeek with your key. Details: [PRIVACY.md](PRIVACY.md).

## Development

See [AGENTS.md](AGENTS.md) for commands and architecture, and [plan.md](plan.md) for the design and progress.

```sh
pnpm dev         # dev build; opens Chrome with the extension loaded
pnpm check       # typecheck + lint + tests
pnpm playground  # the overlay and side panel on a fake Docs page, http://localhost:5179
pnpm zip         # Web Store zip in .output/
```
