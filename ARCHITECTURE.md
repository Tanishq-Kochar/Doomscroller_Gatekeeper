# Brainrot Tax — System Architecture

This document outlines the runtime architecture, storage and messaging contracts, security boundaries, and failure-handling design of **Brainrot Tax** (Chrome Manifest V3).

---

## 1. System Overview

Brainrot Tax is a zero-build, vanilla JavaScript Chrome Extension (MV3) with an optional local Express + MongoDB persistence service (`server/`).

| Component | File(s) | Execution Context | Responsibilities |
| --- | --- | --- | --- |
| **Background Service Worker** | `background.js` | Ephemeral MV3 Service Worker | Authoritative state mutations via serialized queue, daily rollover, progressive tax inflation tiers, `chrome.alarms` break scheduling, `BREAK_ENDED` tab broadcasts, and Gemini API calls for Excuse Judge / Break Negotiator / YouTube Classifier. |
| **Content Script** | `content.js`, `content.css` | Isolated World on `youtube.com`, `instagram.com`, `reddit.com`, `x.com` | Active time tracking, 60s grace countdown, un-closable glassmorphism gatekeeper overlay, HTML5 `<video>`/`<audio>` pausing, bubble-phase keyboard isolation, DevTools anti-tamper observers, and YouTube SPA Watchdog. |
| **Popup Dashboard** | `popup.html`, `popup.css`, `popup.js` | Extension Action Popup | Daily stats ledger, site toggles, Break Negotiator trigger, Study Mode & topic controls, Gemini PDF/TXT/MD Study Deck generator, and offscreen HTML5 Canvas "Receipt of Shame" PNG generator. |
| **Optional Deck API** | `server/index.js` | Local Node.js + Express (`127.0.0.1:3456`) | Optional MongoDB Atlas persistence for multi-file Study Decks (`GET/POST/PATCH/DELETE /api/decks`). Extension degrades seamlessly to `chrome.storage.local` when offline. |

---

## 2. Data Flow & Contracts

### `chrome.storage.local` Schema
All extension state lives locally on the user's device:

- `enabledSites`: `{ "youtube.com": boolean, "instagram.com": boolean, "reddit.com": boolean, "x.com": boolean }`
- `stats`: `{ date: "YYYY-MM-DD", brainrotSeconds: number, questionsSolved: number, inspectAttempts: number, dailyUnlocks: Record<Site, number> }` (auto-resets on local calendar date change)
- `inspectAttempts`: top-level mirror of `stats.inspectAttempts`
- `unlockUntil`: `Record<Site, number>` (epoch ms; 10m / 5m / 3m based on daily unlock tier)
- `geminiApiKey`: `string` (optional; never exposed in full to content scripts—`GET_SITE_STATE` only sends `hasApiKey: boolean`)
- `studyDeck`: `Array<{ question: string, options: [string, string, string, string], correctIndex: 0|1|2|3, roastExplanation: string }>`
- `studyDeckMeta`: `{ sourceName: string, updatedAt: number }`
- `breakState`: `{ activeBreakUntil: number|null, cooldownUntil: number|null, rejectLockoutUntil: number|null, breaksUsedToday: number, lastBreakDate: "YYYY-MM-DD" }`
- `studyMode`: `boolean`
- `studyTopic`: `string`
- `evaluatedVideos`: `Record<"${videoId}_${topic}", { verdict, isLecture, confidence, reason, title, evaluatedAt }>` (capped at **200 entries FIFO**)

### Runtime Messaging (`chrome.runtime.sendMessage` / `chrome.tabs.sendMessage`)
- **Content → Background:** `GET_SITE_STATE`, `ADD_ACTIVE_SECONDS`, `RECORD_INSPECT_ATTEMPT`, `RECORD_QUESTION_SOLVED`, `RECORD_UNLOCK` (and legacy `RECORD_QUIZ_PASS`), `JUDGE_EXCUSE`, `NEGOTIATE_BREAK`, `CLASSIFY_YOUTUBE_VIDEO`, `CLOSE_CURRENT_TAB`.
- **Popup → Background:** `NEGOTIATE_BREAK`.
- **Background → Open Distracting Tabs:** `BREAK_ENDED` (broadcast via `chrome.tabs.query` when `brainrot_active_break_end` alarm fires).
- **Live Sync:** `chrome.storage.onChanged` synchronizes site toggles, sibling-tab unlocks, break state, Study Mode settings, and Study Deck updates across all open tabs and the popup.

---

## 3. Security & Permissions Breakdown

`manifest.json` follows Chrome Web Store least-privilege guidelines:

| Declaration | Purpose |
| --- | --- |
| `storage`, `unlimitedStorage` | Persist daily stats, Study Decks, and the 200-entry video classification cache in `chrome.storage.local`. |
| `alarms` | Persist break expiration timers (`brainrot_active_break_end`) across MV3 service worker sleep cycles. |
| `host_permissions` (4 target domains) | Inject `content.js`/`content.css`, query matching tabs, and broadcast `BREAK_ENDED` re-locks without requesting broad `tabs` or `<all_urls>` access. |
| `host_permissions` (`generativelanguage.googleapis.com`) | Route Gemini REST API calls from the background service worker and popup without host-page CSP/CORS failures. |

### Guardrails Against Bypass & Prompt Injection
- **API Key Isolation:** Content scripts never read or transmit the raw `geminiApiKey` directly; all page-triggered Gemini requests go through `background.js`.
- **Deterministic Break Clamping:** Even if an LLM is prompt-injected into returning `grantedMinutes: 500` or `1`, `background.js` deterministically clamps approved durations to `[5, 25]` minutes and enforces `MAX_BREAKS_PER_DAY = 2` and `BREAK_COOLDOWN_MS = 45m`.
- **Anti-Tamper Guards:** `content.js` combines a `MutationObserver` on `document.documentElement`, an attribute observer on `#brainrot-tax-overlay`, and a 500ms computed-style check to detect DevTools deletion/hiding, re-inject the overlay, log `inspectAttempts`, and add `+1` required question.

---

## 4. Failure Handling & Resilience

- **Serialized Storage Queue (`enqueueStorageOp`):** All read-modify-write mutations in `background.js` execute sequentially on a promise chain to prevent lost updates across concurrent tabs.
- **MV3 Service Worker Sleep Recovery:** `reconcileBreakAlarm()` runs on `onInstalled` and `onStartup`, and `normalizeBreakState()` transitions any expired `activeBreakUntil` into its 45-minute `cooldownUntil` automatically even if Chrome was closed.
- **Gemini Model & JSON Resilience:** All Gemini callers try `gemini-2.5-flash` first and automatically fall back to `gemini-3.5-flash-lite` on non-key HTTP 400/404 errors. Response parsing strips markdown fences, safely guards fallback JSON extraction, validates object structure, and returns structured `{ ok: false, error }` payloads instead of throwing unhandled rejections.
- **Graceful Local Fallback:** Missing Gemini API keys return `{ ok: false, noKey: true }` without network calls; offline MongoDB (`server/`) automatically falls back to `chrome.storage.local`; empty `studyDeck` automatically falls back to the 15 built-in CS questions.
