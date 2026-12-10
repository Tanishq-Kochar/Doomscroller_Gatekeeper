# Privacy Policy — Brainrot Tax

**Last Updated:** December 10, 2026

**Brainrot Tax** is designed with privacy and local-first operation as core principles. We do not operate any telemetry servers, analytics trackers, or developer-hosted databases that collect your personal data.

## 1. Data Stored Locally on Your Device

All extension state is stored exclusively in your browser's local storage (`chrome.storage.local`) and never leaves your device unless you explicitly trigger an AI feature:

- **Daily Focus Statistics:** Active time spent on enabled sites (`youtube.com`, `instagram.com`, `reddit.com`, `x.com`), questions solved, daily unlock counts, and DevTools tamper attempts.
- **Preferences & Timers:** Per-site enable/disable toggles, temporary unlock timestamps, break/cooldown timers, Study Mode status, and your current study topic.
- **Custom Study Decks:** Questions generated from notes or files you upload.
- **YouTube Video Cache:** Local cache (capped at 200 entries) of video IDs and educational classifications to avoid repeated API calls.
- **Gemini API Key:** Your optional Google Gemini API key, stored locally in `chrome.storage.local`.

## 2. Third-Party API Usage (Google Gemini API)

If—and only if—you provide your own Google Gemini API key and trigger an AI-powered feature, the extension sends the minimum necessary payload directly from your browser to Google's Gemini API (`https://generativelanguage.googleapis.com`):

- **Mode B (AI Excuse Judge):** The target domain name and the short excuse you type.
- **AI Break Negotiator:** The target domain, your break reason, requested duration, and today's aggregate numeric stats (brainrot minutes, questions solved, breaks used).
- **Study Deck Generator:** The text notes or PDF file you explicitly choose to upload for generating quiz questions.
- **YouTube Study Mode Watchdog (when enabled by you):** The current YouTube video's title, channel name, brief description snippet, and your configured study topic.

No data is ever sent to the developer or any third party other than Google's Gemini API under your own API key. Use of the Gemini API is governed by [Google's Privacy Policy](https://policies.google.com/privacy) and [Gemini API Terms of Service](https://ai.google.dev/gemini-api/terms).

## 3. Data Collection, Sale, and Sharing

- We do **not** collect, transmit, store, sell, or share any browsing history, personal information, API keys, or study materials.
- We do **not** use cookies, third-party analytics, or advertising SDKs.

## 4. Permissions Justification

- `storage` & `unlimitedStorage`: Persist daily stats, site toggles, custom Study Decks, and the 200-entry local video classification cache in `chrome.storage.local`.
- `alarms`: Schedule reliable break expiration timers across Manifest V3 service worker idle cycles.
- Host permissions (`youtube.com`, `instagram.com`, `reddit.com`, `x.com`): Inject the gatekeeper overlay, track active time, pause media, and broadcast break-expiration re-locks to open tabs.
- Host permission (`generativelanguage.googleapis.com`): Send user-initiated requests directly to Google's Gemini API.

## 5. Deleting Your Data

You can clear all locally stored data at any time by clearing your Study Deck / Video Cache in the extension popup, clearing your API key, or uninstalling the **Brainrot Tax** extension from `chrome://extensions`.
