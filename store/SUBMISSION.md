# Chrome Web Store submission checklist

Everything the developer dashboard asks for, ready to paste. Not shipped in the extension.

## Before submitting

- [ ] Manual test pass on real Docs done (plan.md §7 M7, first item)
- [ ] `pnpm check` and `pnpm zip` pass; upload `.output/doiremember-<version>-chrome.zip`
- [ ] Bump `version` in `package.json` for each new upload
- [ ] Developer account registered (one-time fee) and email verified
- [x] Privacy policy at a public URL: https://github.com/roshanr2706/DoIRemember/blob/main/PRIVACY.md
- [x] Screenshots (1280×800 PNG, real Google Doc): `store/screenshots/1-recall.png`, `store/screenshots/2-results.png`. Side panel / AI report shots optional.
- [ ] Small promo tile 440×280 (optional but recommended)

## Store listing

**Name:** DoIRemember

**Summary (132 chars max):**
Active recall for Google Docs: cover the doc, type what you remember, and see which ideas you got, missed or got wrong.

**Category:** Education

**Language:** English

**Icon:** `store/icon-128.png` (96 px artwork with 16 px transparent padding, as the store asks)

**Description:**

> Study a Google Doc by recalling it, not rereading it.
>
> DoIRemember covers the doc so you can type everything you remember, then shows you exactly what you got:
>
> • Each idea in the doc marked recalled, partly recalled or missed
> • The key words you left out, and lines you wrote that aren't in the doc
> • A score that counts ideas, not exact wording, so paraphrases, typos and a different order still count
> • Peek when you're stuck (it costs a couple of points)
> • Study the whole doc, one part picked by heading, or just write about any passage and let it find which part you meant
> • Your attempts are saved, so you can see your progress
>
> Optional: add your own DeepSeek API key for AI feedback on meaning, mistakes and what to study next.
>
> Everything stays in your browser unless you turn on the AI check.
>
> Shortcuts: Alt+Shift+R to cover the doc, Tab to check, Alt+Shift+P to peek.

## Privacy practices tab

**Single purpose:**
Helps you practise active recall on a Google Doc by covering it, letting you type what you remember, and grading the attempt.

**Permission justifications:**

| Permission                                 | Justification                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sidePanel`                                | The side panel holds the controls (which part of the doc to study, start, check), settings and past attempts.                                                                                                                                           |
| `storage`                                  | Saves the user's draft while they type, their past attempts, their settings, and (if they add one) their DeepSeek API key, all locally.                                                                                                                 |
| Host `https://docs.google.com/*`           | The extension runs only on Google Docs pages: it shows the cover over the doc and reads the doc's text through Google's export link with the user's own sign-in, so it can grade the attempt. It also lets the side panel see which Docs tab is active. |
| Optional host `https://api.deepseek.com/*` | Requested only if the user turns on the optional AI check, which sends the studied text and the user's attempt to DeepSeek using the user's own API key.                                                                                                |

**Remote code:** No. All code is in the package.

**Data usage** (tick these in the form):

- **Website content:** yes. The text of the Google Doc being studied (used for grading; sent to DeepSeek only when the user turns on the AI check).
- **Personally identifiable info / health / financial / authentication / personal communications / location / web history / user activity:** no.
  - The DeepSeek API key is a credential the user enters for their own account, stored only locally. If the review asks, describe it under "Authentication information": stored locally, sent only to api.deepseek.com as the user's own key.

**Certify:**

- [ ] I do not sell or transfer user data to third parties, outside of the approved use cases (the user-initiated DeepSeek request counts as the single purpose).
- [ ] I do not use or transfer user data for purposes unrelated to the item's single purpose.
- [ ] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/roshanr2706/DoIRemember/blob/main/PRIVACY.md

## After approval

- Update README's Install section with the store link.
- Keep the "load unpacked" steps for testing builds.
