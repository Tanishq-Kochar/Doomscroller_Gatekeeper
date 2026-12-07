# Brainrot Tax — QA Audit & Automated Test Report

**Date:** 2026-12-07  
**Runtime:** Node.js `v24.22.1` (built-in `node:test`, zero external dependencies)  
**Test Command:** `node --test tests/contract.test.js tests/gatekeeper.test.js tests/break-negotiator.test.js tests/youtube-watchdog.test.js`  
**Overall Automated Result:** **17 / 17 Passed (100%)** across 4 test suites (`0` failed, `0` skipped)

---

## 1. Static Audit & Bugs Found / Fixed

Every file (`manifest.json`, `background.js`, `content.js`, `content.css`, `popup.html`, `popup.js`) was audited for Manifest V3 compliance, `chrome.storage.local` key parity, message-passing contracts (`GET_SITE_STATE`, `ADD_ACTIVE_SECONDS`, `RECORD_INSPECT_ATTEMPT`, `RECORD_QUESTION_SOLVED`, `RECORD_UNLOCK`, `RECORD_QUIZ_PASS`, `JUDGE_EXCUSE`, `NEGOTIATE_BREAK`, `CLASSIFY_YOUTUBE_VIDEO`, `BREAK_ENDED`, `CLOSE_CURRENT_TAB`), and runtime race conditions.

### Bugs Found & Fixed

| # | Severity | File | Bug Description | Fix Applied |
|---|---|---|---|---|
| 1 | **High** (Race Condition) | [content.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/content.js#L1944-L1966) | **YouTube Watchdog self-cancellation race:** When `background.js` cached a newly classified video into `evaluatedVideos` before sending the `CLASSIFY_YOUTUBE_VIDEO` response, `chrome.storage.onChanged` fired in `content.js`, called `scheduleYouTubeWatchdogCheck(true)`, incremented `watchdogScanToken`, and caused the in-flight `runYouTubeWatchdog()` call to abort and drop its verdict. | Scoped `changes.evaluatedVideos` re-scans to only fire when the cache is actually cleared (`Object.keys(newValue).length === 0`), preventing normal cache writes from cancelling in-flight scans. |
| 2 | **Medium** (Error Handling) | [background.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/background.js#L390-L410) | **Uncaught `SyntaxError`/`TypeError` on malformed or `null` Gemini JSON:** In `callGeminiModel`, `callGeminiBreakModel`, and `callGeminiVideoClassifierModel`, the fallback `JSON.parse(match[0])` was unguarded and non-object JSON (`null`, primitives, arrays) caused raw `TypeError`s when reading properties like `parsed.approved` or `parsed.isLecture`. | Wrapped fallback `JSON.parse(match[0])` in `try/catch` and validated `parsed && typeof parsed === "object" && !Array.isArray(parsed)` across all three Gemini helpers. |
| 3 | **Medium** (Race Condition) | [content.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/content.js#L2024-L2035) | **Premature "Break's Over" dismissal:** If the local 1-second timer detected break expiration slightly before `chrome.alarms` broadcast `BREAK_ENDED`, `breakState.cooldownUntil` was momentarily `null`, which could cause `updateOverlayBreakTimers()` on the next tick to prematurely call `hideOverlay()`. Also, starting a break from the popup did not clear pending YouTube watchdog timers/toasts. | Eagerly computed local `cooldownUntil = activeBreakUntil + 45m` when `wasOnBreak` expires locally, and cleared `watchdogNavTimer` + `hideWatchdogToast()` when an active break begins. |
| 4 | **Low** (UI State Sync) | [popup.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/popup.js#L139-L157) | **Stale popup break status after service-worker sleep:** Opening the popup after `activeBreakUntil` expired (before `background.js` normalized it) briefly showed "Breaks Available" instead of "Cooldown". | Added local `activeBreakUntil <= now` → `cooldownUntil` normalization inside `popup.js` `loadState()`. |

### Static Contract Checks Verified
- **`manifest.json`**: Manifest V3, permissions include `storage`, `unlimitedStorage`, `activeTab`, `scripting`, `alarms`; `host_permissions` cover `youtube.com`, `instagram.com`, `reddit.com`, `x.com`, `generativelanguage.googleapis.com`, and local MongoDB server; `content_scripts` inject `content.js` + `content.css`; PNG icons (`16`, `48`, `128`) exist with valid PNG magic bytes.
- **DOM ID Parity**: All DOM IDs queried via `document.getElementById(...)` in `popup.js` exist in `popup.html`.
- **Syntax**: `node --check` passed with exit code `0` on `background.js`, `content.js`, and `popup.js`.

---

## 2. Automated Test Suite Breakdown (`tests/`)

The test suite lives cleanly inside `tests/` (isolated from the extension runtime, zero npm dependencies):
- [tests/helpers/chrome-mock.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/helpers/chrome-mock.js) — Mocks `chrome.storage.local` + `onChanged`, `chrome.alarms`, `chrome.runtime`, `chrome.tabs`, controllable clock `Date`, and `fetch`.
- [tests/helpers/dom-mock.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/helpers/dom-mock.js) — Mocks DOM, `<video>` playback, `MutationObserver`, SPA `yt-navigate-finish` events, and fake timers.

| Module | Test Case | Status |
|---|---|---|
| **Static Contract & Error Handling** ([contract.test.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/contract.test.js)) | `manifest.json` MV3, permissions, host permissions, content scripts & PNG headers | PASS |
| | Every DOM ID in `popup.js` exists in `popup.html` | PASS |
| | Missing Gemini API key returns `noKey: true` across `JUDGE_EXCUSE`, `NEGOTIATE_BREAK`, `CLASSIFY_YOUTUBE_VIDEO` (0 fetch calls) | PASS |
| | Malformed JSON & `null` JSON from Gemini handled gracefully without unhandled exceptions | PASS |
| | Automatic fallback from `gemini-2.5-flash` (HTTP 404) to `gemini-3.5-flash-lite` | PASS |
| **Core Gatekeeper** ([gatekeeper.test.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/gatekeeper.test.js)) | Overlay injected at 60s, pauses playing `<video>`, re-pauses on `play` attempt | PASS |
| | Built-in 15-question CS fallback bank used when `studyDeck` is empty | PASS |
| | Custom `studyDeck` from `chrome.storage.local` prioritized over built-in CS bank | PASS |
| | Progressive Tax Inflation (`1q/10m` → `2q/5m` → `3q/3m`) & Anti-Tamper deletion re-injection + `inspectAttempts` + `+1` penalty | PASS |
| **Subsystem A: Break Negotiator** ([break-negotiator.test.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/break-negotiator.test.js)) | Hard duration clamping (`500` mins → `25` mins; `1` min → `5` mins) | PASS |
| | 2-breaks-per-day cap & automatic midnight reset | PASS |
| | Alarm expiration (`brainrot_active_break_end`) enforces 45-min cooldown & broadcasts `BREAK_ENDED` to re-lock open tabs | PASS |
| | 5-minute `rejectLockoutUntil` enforced after a rejected break request | PASS |
| **Subsystem B: YouTube Watchdog** ([youtube-watchdog.test.js](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/tests/youtube-watchdog.test.js)) | `yt-navigate-finish` SPA navigation detection, metadata extraction & blocking non-lecture videos | PASS |
| | Local cache hit serves repeat video with `cached: true` and `0` Gemini API calls | PASS |
| | FIFO cache eviction caps `evaluatedVideos` at `200` entries | PASS |
| | Priority override during active break (`0` Gemini API calls, no blocking, break pill shown) | PASS |

---

## 3. Live Browser Verification Results

- **Attempted via Antigravity Browser Surface:** Blocked on environment setup — Chrome remote debugging was not active (`DevToolsActivePort` not found at `C:\Users\tanis\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).
- **How to enable automated browser verification (optional):** Open `chrome://inspect/#remote-debugging` in Chrome and enable remote debugging, then re-run browser verification.

### Recommended Manual Checks in Chrome
1. Open `chrome://extensions`, enable **Developer mode**, click **Reload (↻)** (or **Load unpacked**) on `Doomscroller_gatekeeper`, and confirm **zero manifest warnings/errors**.
2. Open `https://www.youtube.com` and open DevTools Console (`F12`) to confirm zero errors from `content.js`/`content.css` and `window.__BRAINROT_TAX_INITIALIZED__ === true`.
3. With a **live Gemini API key** saved in the popup:
   - Test **Mode B (AI Excuse Judge)** and **Request Break** to verify live Gemini JSON responses and the 45-minute post-break cooldown alarm.
   - Toggle **Study Mode (Allow Lectures on YouTube)** ON, navigate between a CS lecture video and an entertainment video via YouTube's SPA click navigation, and verify the scanning toast, lecture approval, and `🚨 Brainrot Detected` overlay.
   - Click **Print Shame Receipt** in the popup to confirm the thermal-receipt PNG renders and downloads/copies cleanly.
