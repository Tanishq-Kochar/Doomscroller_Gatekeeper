# Brainrot Tax

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/JavaScript-Vanilla%20ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Gemini 2.5 Flash](https://img.shields.io/badge/AI-Gemini%202.5%20Flash-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![Chrome Alarms API](https://img.shields.io/badge/Scheduling-Chrome%20Alarms%20API-34A853?style=flat-square)
![Node Test Runner](https://img.shields.io/badge/Tests-17%2F17%20node%3Atest-339933?style=flat-square&logo=nodedotjs&logoColor=white)

Standard site blockers fail on dual-use platforms like YouTube and Reddit because blanket bans block legitimate lectures and debugging threads, which pushes users to disable the blocker altogether. **Brainrot Tax** replaces blunt blocking with contextual AI enforcement: it allows verified study content through, imposes escalating CS or custom-note quizzes on everything else, and bounds breaks with a deterministic state machine.

---

## Key Features

- **Contextual Gatekeeper:** Locks distracting sites (`youtube.com`, `instagram.com`, `reddit.com`, `x.com`) behind a full-screen glassmorphism overlay that pauses HTML5 media and isolates keyboard shortcuts. Ships with 15 built-in CS questions (DSA, OS, Python/JS) and prioritizes custom **Study Decks** generated from `.pdf`, `.txt`, `.md`, or pasted notes via Gemini's native PDF `inlineData`.
- **Bounded AI Break Negotiator:** Lets users negotiate timed breaks with an AI productivity coach using live daily stats, while enforcing hard code-level guardrails: 5–25 minute duration clamping, 2 breaks/day cap with midnight reset, 5-minute rejection lockouts, and a 45-minute post-break cooldown that re-locks all open tabs.
- **YouTube Lecture vs. Brainrot Watchdog:** Listens to YouTube's SPA navigation events (`yt-navigate-finish`) to extract video metadata and classify watch pages against your active study topic—letting lectures play uninterrupted while immediately blocking sidebar distractions.
- **Anti-Tamper & Accountability:** Combines a `MutationObserver` + computed-style guard (deleting or hiding the overlay in DevTools re-injects it, logs `inspectAttempts`, and adds +1 required question), **Progressive Tax Inflation** (Unlock #1: 1q/10m → Unlock #2: 2q streak/5m → Unlock #3+: 3q streak/3m), and an offscreen HTML5 Canvas **Receipt of Shame** PNG generator.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Page["Target Tabs (YouTube, Instagram, Reddit, X)"]
        CS["content.js + content.css\n- Active time tracker\n- Glassmorphism gatekeeper\n- Anti-Tamper observers\n- YouTube SPA Watchdog"]
    end

    subgraph Popup["Extension UI"]
        PU["popup.html + popup.js\n- Daily stats & site toggles\n- PDF/Notes Study Deck builder\n- Canvas Receipt of Shame"]
    end

    subgraph Worker["MV3 Background Service Worker"]
        BG["background.js\n- Serialized storage queue\n- Inflation tier & break FSM\n- Message router & tab broadcast"]
        AL["chrome.alarms\n(brainrot_active_break_end)"]
        BG <--> AL
    end

    subgraph Storage["Persistence"]
        ST[("chrome.storage.local\n- stats & dailyUnlocks\n- studyDeck & breakState\n- evaluatedVideos (FIFO 200)")]
    end

    subgraph External["AI API"]
        GM["Gemini 2.5 Flash API\n(fallback: 3.5 Flash Lite)\n- Excuse Judge & Break Coach\n- Video Classifier & PDF MCQs"]
    end

    CS <-->|"chrome.runtime.sendMessage\n+ BREAK_ENDED broadcast"| BG
    CS <-->|"chrome.storage.onChanged"| ST
    PU <-->|"read/write + onChanged"| ST
    PU -->|"NEGOTIATE_BREAK"| BG
    PU -->|"PDF inlineData / text"| GM
    BG <-->|"enqueueStorageOp"| ST
    BG -->|"HTTPS fetch (JSON mode)"| GM
```

---

## Break Negotiator State Machine & Watchdog Flow

```mermaid
flowchart TD
    subgraph BreakFSM["Break Negotiator Lifecycle"]
        direction TB
        L["LOCKED\n(Gatekeeper active; max 2 breaks/day)"]
        NB["NEGOTIATED_BREAK\n(activeBreakUntil set; chrome.alarms armed;\nfloating break pill shown)"]
        CD["COOLDOWN\n(45-min hard lock; BREAK_ENDED broadcast\nto all open distracting tabs)"]

        L -->|"Gemini approves + JS clamps 5-25 min"| NB
        L -->|"Gemini rejects (5-min rejectLockoutUntil)"| L
        NB -->|"chrome.alarms fires or timer expires"| CD
        CD -->|"45 min elapsed (or midnight reset)"| L
    end

    subgraph Watchdog["YouTube Watchdog Flow (yt-navigate-finish)"]
        direction TB
        NAV["User navigates to /watch?v=ID\n(1.5s DOM settle delay)"]
        CHK_BRK{"Active break running?\n(activeBreakUntil > now)"}
        SKIP["Priority Override\nAllow playback, 0 API calls"]
        CHK_CACHE{"videoId + topic in\nevaluatedVideos cache?"}
        HIT["Use cached verdict\n0 API calls"]
        API["Call Gemini Classifier\n& store in FIFO cache (max 200)"]
        DEC{"isLecture === true?"}
        ALLOW["Resume video + Verified toast"]
        BLOCK["Pause video + Inject Gatekeeper\nwith Brainrot Detected banner"]

        NAV --> CHK_BRK
        CHK_BRK -->|"Yes"| SKIP
        CHK_BRK -->|"No"| CHK_CACHE
        CHK_CACHE -->|"Hit"| HIT
        CHK_CACHE -->|"Miss"| API
        HIT --> DEC
        API --> DEC
        DEC -->|"Yes"| ALLOW
        DEC -->|"No"| BLOCK
    end
```

---

## Engineering Decisions & Trade-offs

- **Surviving MV3 Service Worker Idle Cycles:** Manifest V3 service workers are terminated by Chrome after ~30 seconds of inactivity, which makes in-memory `setTimeout` unreliable for 10–25 minute break timers. Break expiration is scheduled with `chrome.alarms` (`brainrot_active_break_end`) and reconciled on `onInstalled`/`onStartup` via `normalizeBreakState()`, so an expired break always transitions into its 45-minute cooldown and broadcasts `BREAK_ENDED` even across browser restarts.
- **Defending Against Prompt Injection:** LLMs can be socially engineered into returning `grantedMinutes: 500`. Rather than trusting model output, `background.js` enforces all constraints deterministically in JavaScript—clamping approved breaks to `[5, 25]` minutes, capping usage at `2` breaks per calendar day, and serializing all `chrome.storage.local` mutations through a single promise queue (`enqueueStorageOp`) to prevent concurrent tab race conditions.
- **Zero-Polling YouTube SPA Detection:** Polling `window.location.href` or calling Gemini on every DOM mutation burns API quota fast. Instead, `content.js` hooks into YouTube's native `yt-navigate-finish` event (with `popstate` and a `<title>` `MutationObserver` fallback), waits 1.5s for metadata hydration, and checks a local `videoId + studyTopic` cache (`evaluatedVideos`, capped at 200 entries FIFO) so re-visited videos cost zero API calls.
- **Zero-Dependency PDF Ingestion:** Bundling `pdf.js` or a build pipeline would add megabytes of vendor code and break unpacked-folder simplicity. `popup.js` reads uploaded PDFs via `FileReader.readAsDataURL()`, strips the data-URI header, and sends the base64 payload directly as `inlineData` (`mimeType: "application/pdf"`) to Gemini's `generateContent` endpoint with `responseMimeType: "application/json"`.

---

## Quick Start & Running Tests

No build step or `npm install` is required for the extension or its test suite.

1. **Load Unpacked in Chrome:** Open `chrome://extensions`, toggle **Developer mode** ON (top-right), click **Load unpacked**, and select this repository folder.
2. **Add a Gemini API Key (Optional):** Click the **Brainrot Tax** toolbar icon → **Dashboard** tab → paste a key from [Google AI Studio](https://aistudio.google.com/apikey) → click **Save**. *(Mode A's 15-question CS quiz works without a key; Mode B, Break Negotiator, Study Deck generation, and YouTube Watchdog use the key.)*
3. **Test on a Tracked Site:** Visit `youtube.com`, `instagram.com`, `reddit.com`, or `x.com` (the gatekeeper triggers after 60s of active browsing, or immediately on non-lecture YouTube videos when **Study Mode** is enabled).
4. **Run the Automated Test Suite (Node.js 18+):**
   ```bash
   node --test tests/contract.test.js tests/gatekeeper.test.js tests/break-negotiator.test.js tests/youtube-watchdog.test.js
   ```
   All 17 tests run in an isolated `node:vm` harness with mocked Chrome MV3 APIs and Gemini responses (zero external test dependencies). See [TEST_REPORT.md](file:///c:/Users/tanis/OneDrive/Documents/College-Stuff/7th-Sem/Projects/Doomscroller_gatekeeper/TEST_REPORT.md) for the full audit and test breakdown.
