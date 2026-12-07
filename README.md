# Brainrot Tax

**Turn doomscrolling into deliberate study.**  
**Brainrot Tax** is a zero-build **Chrome Extension (Manifest V3)** written in vanilla HTML, CSS, and JavaScript that intercepts distracting websites (`youtube.com`, `instagram.com`, `reddit.com`, and `x.com`) with an un-closable glassmorphism gatekeeper. To keep scrolling, you have to pay the tax: solve CS/study questions, survive a sarcastic AI Senior Engineer, or negotiate a strictly bounded break.

> **Why this project exists:** Standard site blockers are too easy to disable, while strict hard-blockers break legitimate study workflows (like watching CS lectures on YouTube). Brainrot Tax combines **behavioral friction**, **AI-assisted context awareness**, and **zero-dependency browser engineering** to keep you honest without blocking real learning.

---

## Key Features

### 1. Un-closable Glassmorphism Gatekeeper
- Tracks daily active **Brainrot Minutes** vs. **Questions Solved** across `youtube.com`, `instagram.com`, `reddit.com`, and `x.com`.
- After a **60-second grace period** (or when an earned pass expires), injects a full-screen, frosted-glass overlay (`z-index: 2147483647`) that blurs the page, locks scrolling, pauses all HTML5 `<video>`/`<audio>` elements, and isolates keyboard events so host hotkeys (Spacebar, `k`, `j`, `l`, `f`) never hijack typing.

### 2. Three Ways Through the Gate
- **Mode A — Quiz / Custom Study Deck:**
  - Ships with a built-in fallback bank of **15 tricky CS MCQs** (Data Structures, Operating Systems, and Python/JS output prediction) with sarcastic explanations.
  - Automatically prioritizes your **Custom Study Deck** if you generate one from your own `.pdf`, `.txt`, `.md` files or pasted notes in the popup (Tab 2).
- **Mode B — AI Excuse Judge:**
  - Plead your case in 2 sentences to a sleep-deprived Senior Engineer powered by the **Gemini API** (`gemini-2.5-flash` with automatic fallback to `gemini-3.5-flash-lite`).
  - Specific, productive excuses earn a temporary pass; vague excuses get roasted and immediately force Mode A.
- **Request Break — AI Break Negotiator:**
  - Negotiate a guilt-free timed break judged against your actual daily stats (`brainrotMinutes`, `questionsSolved`, `breaksUsedToday`).
  - **Hard deterministic guardrails:** AI-granted durations are strictly clamped to **5–25 minutes** (immune to prompt injection), capped at **2 breaks/day** (auto-reset at midnight), backed by `chrome.alarms`, and followed by a **45-minute post-break cooldown** that broadcasts `BREAK_ENDED` to immediately re-lock all open distracting tabs.

### 3. YouTube Study Mode Watchdog
- Toggle **Study Mode** in the popup and set your **Current Study Topic** (e.g., *Operating Systems, DSA, System Design*).
- Detects YouTube SPA navigations (`yt-navigate-finish`, `popstate`, and `<title>` mutations), extracts video title/channel/description, and classifies lectures vs. entertainment via Gemini.
- **Zero wasted API calls:** Results are cached locally in `chrome.storage.local` (`evaluatedVideos`) with a **200-entry FIFO cap**, and the watchdog automatically yields whenever an active break is running.

### 4. Anti-Procrastination Guardrails
- **Anti-Tamper `MutationObserver` + Style Guard:** Deleting or hiding `#brainrot-tax-overlay` in Chrome DevTools immediately re-injects a fresh overlay, increments your daily `inspectAttempts` counter, and adds **+1 extra required question** to unlock.
- **Progressive Tax Inflation:** Daily unlocks per site get progressively more expensive:
  - **Unlock #1:** `1` correct question → **10 min** pass
  - **Unlock #2:** `2` questions in a row → **5 min** pass
  - **Unlock #3+:** `3` questions in a row → **3 min** pass *(any wrong answer resets the streak to 0)*
- **Receipt of Shame Generator:** One-click **"Print Shame Receipt"** in the popup renders a crisp, retina-scaled thermal paper receipt PNG on an offscreen HTML5 `<canvas>` (zero libraries) showing today's Brainrot Minutes, Questions Solved, Daily Unlocks, Inspect Attempts, a tailored sarcastic verdict, and a vector barcode—ready to **Copy Image** or **Download PNG**.

---

## Architecture Overview

```mermaid
flowchart LR
    P["popup.html / popup.js\n(Dashboard, Study Deck,\nCanvas Receipt of Shame)"] <-->|"chrome.storage.local"| S[("Local Storage\nstats, enabledSites,\nunlockUntil, breakState,\nstudyDeck, evaluatedVideos")]
    P -.->|"Optional REST API"| M[("server/\nExpress + MongoDB Atlas")]
    C["content.js / content.css\n(Gatekeeper Overlay,\nAnti-Tamper, YT Watchdog)"] <-->|"chrome.runtime.sendMessage\n+ BREAK_ENDED broadcast"| B["background.js\n(MV3 Service Worker\n+ chrome.alarms)"]
    B <--> S
    B -->|"HTTPS fetch"| G["Google Gemini API\n(gemini-2.5-flash /\ngemini-3.5-flash-lite)"]
```

### Project Structure

```text
Doomscroller_gatekeeper/
├── manifest.json       # Chrome Manifest V3 config, permissions, host_permissions, content_scripts
├── background.js       # Service worker: serialized storage queue, inflation tiers, alarms, Gemini API
├── content.js          # In-page tracker, glassmorphism gatekeeper, anti-tamper guards, YT Watchdog
├── content.css         # Scoped dark glassmorphism overlay, break pill, and watchdog toast styles
├── popup.html          # Tabbed extension popup (Dashboard + Study Deck + Receipt & Break modals)
├── popup.css           # Dark glassmorphism popup styling
├── popup.js            # Dashboard state, Gemini PDF/text deck generator, offscreen Canvas receipt
├── icons/              # SVG sources + 16x16, 48x48, 128x128 PNG icons (zero Chrome warnings)
├── server/             # Optional Express + MongoDB Atlas API for persistent multi-file Study Decks
├── tests/              # Isolated zero-dependency Node.js automated test suite (17 tests)
└── TEST_REPORT.md      # QA static audit, bug fixes, and test execution report
```

---

## Quick Start (2 Minutes)

No build step or bundler is required—load it directly into Chrome:

1. **Clone or download** this repository.
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the project root folder (`Doomscroller_gatekeeper`).
5. Pin **Brainrot Tax** from Chrome's Extensions puzzle-piece menu.
6. *(Optional — enables Mode B, Break Negotiator, Study Deck PDF/Notes generator, and YouTube Watchdog)*  
   Open the **Brainrot Tax** popup → **Dashboard** tab → paste your free [Google AI Studio Gemini API Key](https://aistudio.google.com/apikey) → click **Save**.  
   *(Your key is stored locally in `chrome.storage.local` and never sent anywhere except Google's Gemini API.)*

### Optional: Persistent Multi-File Study Decks (MongoDB)
The extension works 100% locally out of the box. If you want uploaded PDF/TXT/MD Study Decks persisted across sessions in MongoDB Atlas:

```bash
cd server
cp .env.example .env   # Add your MONGODB_URI
npm install
npm start              # Runs on http://localhost:3456
```

---

## Running the Automated Tests

The repository includes an isolated, zero-dependency test suite built with Node's native `node:test` runner (requires Node.js 18+; verified on Node `v24.22.1`):

```bash
node --test tests/contract.test.js tests/gatekeeper.test.js tests/break-negotiator.test.js tests/youtube-watchdog.test.js
```

**Coverage (17 / 17 passing):**
- **Static Contract & Error Handling** (`tests/contract.test.js`): MV3 manifest/permissions/PNG verification, popup DOM ID parity, missing API key handling, malformed/`null` Gemini JSON resilience, and `gemini-2.5-flash` → `gemini-3.5-flash-lite` fallback.
- **Core Gatekeeper** (`tests/gatekeeper.test.js`): 60s overlay injection, HTML5 `<video>` pause/re-pause enforcement, built-in CS bank vs. custom Study Deck priority, Progressive Tax Inflation tiers, and Anti-Tamper deletion penalty.
- **AI Break Negotiator** (`tests/break-negotiator.test.js`): Prompt-injection duration clamping (`500m → 25m`, `1m → 5m`), 2/day cap, midnight reset, `chrome.alarms` 45-minute cooldown, `BREAK_ENDED` tab re-lock broadcast, and 5-minute rejection lockout.
- **YouTube Watchdog** (`tests/youtube-watchdog.test.js`): `yt-navigate-finish` SPA detection, DOM metadata extraction, 0-API-call local cache hits, 200-entry FIFO cache eviction, active-break priority override, and non-lecture blocking.

See [TEST_REPORT.md](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/TEST_REPORT.md) for the full QA audit and bugs caught during testing.

---

## How to Customize / Modify

- **Add or remove tracked sites:** Update `TRACKED_SITES` in `background.js`, `content.js`, `popup.js` (`SITES`), and `matches`/`host_permissions` in `manifest.json`.
- **Change the 60-second grace timer:** Edit `GRACE_SECONDS` at the top of `content.js`.
- **Adjust inflation tiers or break limits:** Edit `getInflationTier()`, `MAX_BREAKS_PER_DAY`, `MIN_BREAK_MINUTES`, `MAX_BREAK_MINUTES`, and `BREAK_COOLDOWN_MS` at the top of `background.js`.
- **Edit fallback CS questions:** Modify `BUILTIN_CS_QUESTIONS` in `content.js`.
- After any edit, click **Reload (↻)** on the extension card in `chrome://extensions` and refresh open target tabs.

---

## Tech Stack

- **Extension:** Chrome Manifest V3, Vanilla JavaScript (ES2022+), HTML5 Canvas API, CSS3 Glassmorphism
- **Chrome APIs:** `chrome.storage.local` + `onChanged`, `chrome.alarms`, `chrome.runtime` messaging, `chrome.tabs`
- **AI Integration:** Google Gemini REST API (`generateContent`, structured JSON output, PDF `inlineData`)
- **Optional Backend:** Node.js, Express, MongoDB Driver
- **Testing:** Node.js built-in `node:test`, `node:assert/strict`, `node:vm` (zero external test dependencies)
