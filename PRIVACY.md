# DoIRemember privacy policy

_Last updated: 9 December 2026_

DoIRemember is a Chrome extension for practising recall on Google Docs. It has no server and no accounts, and it collects no analytics.

## What it reads

- **The Google Doc you open**, when you start a recall. The extension downloads the doc's text through Google's own export link, using your existing Google sign-in, so it can grade your attempt. It only reads docs you open, and only on `docs.google.com/document/...` pages.
- **What you type** in the recall box.

## What it stores, and where

All of this is stored by Chrome on your computer:

- your current draft for each doc and part
- your last 30 graded attempts per doc (score, time, peeks and the text you typed)
- a cached copy of the doc's text, kept for up to 10 minutes, or text you pasted in
- your DeepSeek API key, if you add one

Your **settings** (grading strictness, cover style and so on) are stored in Chrome sync, so they follow you to other computers where you're signed in to Chrome. The API key is never synced.

You can remove past attempts with **Clear history** in the side panel. Removing the extension deletes everything it stored.

## What it sends, and to whom

**Nothing, unless you turn on the AI check.** Grading happens in your browser.

If you turn on the AI check and add your own DeepSeek API key, then each time you check an attempt (or click **Check with AI**), the extension sends to DeepSeek (`api.deepseek.com`):

- the text of the part of the doc you're studying
- what you typed
- your local score

It's sent with your API key, so DeepSeek treats it as your request under your account with them. See [DeepSeek's privacy policy](https://www.deepseek.com/privacy) for how they handle it. **Test key** only asks DeepSeek for your account balance.

The extension never sends your data anywhere else, and never sells or shares it.

## Permissions

- **Google Docs pages** (`docs.google.com`): to show the cover, read the doc's text, and let the side panel see which doc is open.
- **Storage**: to keep drafts, history, settings and your API key.
- **Side panel**: for the controls and settings.
- **DeepSeek** (`api.deepseek.com`, optional): asked for only when you turn on the AI check.

## Contact

Questions: open an issue at https://github.com/roshanr2706/DoIRemember/issues, or contact the developer through the Chrome Web Store listing.
