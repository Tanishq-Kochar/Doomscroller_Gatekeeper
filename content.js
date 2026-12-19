// Brainrot Tax — Content Script (Time Tracker + Un-closable Glassmorphism Gatekeeper)

(() => {
  if (window.__BRAINROT_TAX_INITIALIZED__) return;
  window.__BRAINROT_TAX_INITIALIZED__ = true;

  const TRACKED_SITES = ["youtube.com", "instagram.com", "reddit.com", "x.com"];
  const GRACE_SECONDS = 60;
  const FLUSH_INTERVAL_SECONDS = 10;
  const UNLOCK_FALLBACK_MS = 10 * 60 * 1000;

  // Built-in fallback bank of 15 tricky CS MCQs:
  // 5 Data Structures, 5 Operating Systems, 5 Python/JS Output Prediction
  // Unified schema: { question, options: [4], correctIndex, roastExplanation, category?, code? }
  const BUILTIN_CS_QUESTIONS = [
    // --- Data Structures (5) ---
    {
      category: "Data Structures",
      question: "What is the tightest worst-case time complexity of building a binary max-heap from an unsorted array of n elements using Floyd's bottom-up heapify?",
      options: [
        "O(n)",
        "O(n log n)",
        "O(log n)",
        "O(n^2)"
      ],
      correctIndex: 0,
      roastExplanation: "It's O(n). Most nodes live near the bottom and sift down barely at all—summing the geometric series gives linear time, not the O(n log n) folklore people recite in interviews."
    },
    {
      category: "Data Structures",
      question: "What is the total time complexity of inserting n already-sorted elements one by one into an initially empty, standard (unbalanced) Binary Search Tree?",
      options: [
        "O(n)",
        "O(n log n)",
        "O(n^2)",
        "O(log n)"
      ],
      correctIndex: 2,
      roastExplanation: "O(n^2). Congratulations, you just invented the world's most over-engineered singly linked list: 1 + 2 + ... + n comparisons because every node hangs off the right spine."
    },
    {
      category: "Data Structures",
      question: "A dynamic array doubles its capacity whenever it runs out of space. What is the amortized time complexity of a single append operation?",
      options: [
        "O(log n)",
        "O(1)",
        "O(n)",
        "O(n log n)"
      ],
      correctIndex: 1,
      roastExplanation: "O(1) amortized. Doubling copies 1 + 2 + 4 + ... + n = O(n) elements across n appends, so each push averages constant work—unlike your attention span."
    },
    {
      category: "Data Structures",
      question: "Which sorting algorithm is NOT stable in its standard in-place implementation?",
      options: [
        "Insertion Sort",
        "Merge Sort",
        "Bubble Sort",
        "Heapsort"
      ],
      correctIndex: 3,
      roastExplanation: "Heapsort. Swapping the root with the tail and sifting across arbitrary distances yeets equal elements out of their original relative order."
    },
    {
      category: "Data Structures",
      question: "In a hash table using open addressing (linear probing), why can't deleting a key simply reset its bucket to 'empty'?",
      options: [
        "It breaks the hash function's determinism",
        "It can prematurely terminate probe chains for other keys that collided there",
        "It causes the load factor to exceed 1.0",
        "It forces an immediate O(n^2) rehash"
      ],
      correctIndex: 1,
      roastExplanation: "Lookups stop at the first empty slot. Clearing a bucket without a tombstone marker strands every key placed further down the probe chain in limbo—classic bug."
    },

    // --- Operating Systems (5) ---
    {
      category: "Operating Systems",
      question: "A single process executes three consecutive fork() calls with no errors. How many total processes exist afterward?",
      code: "fork();\nfork();\nfork();",
      options: [
        "3 processes total",
        "4 processes total",
        "6 processes total",
        "8 processes total"
      ],
      correctIndex: 3,
      roastExplanation: "8 processes (2^3). Every existing process forks on each call, doubling the population—and if you forgot that, please never write a daemon near production."
    },
    {
      category: "Operating Systems",
      question: "What directly causes thrashing in a demand-paged virtual memory system?",
      options: [
        "Too many CPU cores competing for L1 cache",
        "Active processes' combined working sets exceed physical RAM, causing constant page faults",
        "A process creating too many zombie child processes",
        "Disk fragmentation slowing down sequential file reads"
      ],
      correctIndex: 1,
      roastExplanation: "When active working sets outgrow physical RAM, the OS spends all its time swapping pages in and right back out—basically your brain switching between 47 browser tabs."
    },
    {
      category: "Operating Systems",
      question: "Which of the following is NOT one of the four Coffman conditions necessary for deadlock?",
      options: [
        "Mutual Exclusion",
        "Hold and Wait",
        "Preemption",
        "Circular Wait"
      ],
      correctIndex: 2,
      roastExplanation: "Deadlock requires NO Preemption. Allowing the OS to forcibly rip a resource away actually breaks deadlock—just like this overlay is ripping away your feed."
    },
    {
      category: "Operating Systems",
      question: "Within the same process, what do two OS threads share versus keep private?",
      options: [
        "Share heap & address space; each has its own stack and registers",
        "Share stack & registers; each has its own heap",
        "Share everything including stack and program counter",
        "Share nothing; all memory is copy-on-write"
      ],
      correctIndex: 0,
      roastExplanation: "Threads share the process address space (heap, globals, code, FDs) while keeping their own stack and registers—which is why shared mutable state keeps senior engineers employed."
    },
    {
      category: "Operating Systems",
      question: "A TLB miss occurs for a valid virtual page that is already resident in physical RAM. What happens next?",
      options: [
        "A hard page fault triggers a disk read",
        "The process is terminated with SIGSEGV",
        "The page table in RAM is walked, the TLB is updated, and access retries",
        "The CPU flushes all caches and performs a context switch"
      ],
      correctIndex: 2,
      roastExplanation: "A TLB miss is just a translation-cache miss, not a disk fault. Walk the page table in RAM, refill the TLB, and retry—zero disk I/O required."
    },

    // --- Python / JS Output Prediction (5) ---
    {
      category: "Python Output",
      question: "What does this Python snippet print?",
      code: "def add(x, lst=[]):\n    lst.append(x)\n    return lst\n\nprint(add(1), add(2))",
      options: [
        "[1] [2]",
        "[1] [1, 2]",
        "[1, 2] [1, 2]",
        "TypeError"
      ],
      correctIndex: 2,
      roastExplanation: "Prints [1, 2] [1, 2]. Mutable default arguments are evaluated once at def-time, so both calls return the exact same list object before print() even formats them."
    },
    {
      category: "Python Output",
      question: "What does this Python snippet print?",
      code: "funcs = [lambda: i for i in range(3)]\nprint([f() for f in funcs])",
      options: [
        "[0, 1, 2]",
        "[2, 2, 2]",
        "[3, 3, 3]",
        "NameError"
      ],
      correctIndex: 1,
      roastExplanation: "[2, 2, 2]. Python closures are late-binding: every lambda captures the loop variable i by reference, and after range(3) finishes, i is stuck at 2."
    },
    {
      category: "JavaScript Output",
      question: "In what order are the letters logged to the console?",
      code: "console.log('A');\nsetTimeout(() => console.log('B'), 0);\nPromise.resolve().then(() => console.log('C'));\nconsole.log('D');",
      options: [
        "A, B, C, D",
        "A, D, B, C",
        "A, D, C, B",
        "A, C, D, B"
      ],
      correctIndex: 2,
      roastExplanation: "A, D, C, B. Sync code runs first (A, D), microtasks drain completely before any paint or timer (Promise -> C), and macrotasks go last (setTimeout -> B)."
    },
    {
      category: "JavaScript Output",
      question: "What does this JavaScript snippet log?",
      code: "console.log([] == ![], typeof null);",
      options: [
        "false 'null'",
        "true 'null'",
        "false 'object'",
        "true 'object'"
      ],
      correctIndex: 3,
      roastExplanation: "true 'object'. ![] is false (0) and [] coerces to '' (0), while typeof null === 'object' is a 1995 type-tag bug we are legally required to live with forever."
    },
    {
      category: "JavaScript Output",
      question: "What does this JavaScript loop log?",
      code: "for (var i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0);\n}",
      options: [
        "0, 1, 2",
        "1, 2, 3",
        "2, 2, 2",
        "3, 3, 3"
      ],
      correctIndex: 3,
      roastExplanation: "3, 3, 3. var is function-scoped, so all three callbacks share the same i, which hits 3 when the loop exits. Use let and save everyone a code review comment."
    }
  ];

  /** Normalizes window.location.hostname to one of the 4 tracked domains. */
  function detectTrackedSite(hostname) {
    const clean = String(hostname || "").toLowerCase().replace(/^www\./, "");
    for (const site of TRACKED_SITES) {
      if (clean === site || clean.endsWith("." + site)) {
        return site;
      }
    }
    return null;
  }

  const CURRENT_SITE = detectTrackedSite(window.location.hostname);
  if (!CURRENT_SITE) return;

  // Runtime state
  let siteEnabled = true;
  let unlockUntil = 0;
  let hasApiKey = false;
  let wasUnlocked = false;
  let graceElapsedSeconds = 0;
  let pendingActiveSeconds = 0;

  // Custom Study Deck state (prioritized over BUILTIN_CS_QUESTIONS when non-empty)
  let customStudyDeck = [];
  let customStudyDeckMeta = { sourceName: "", updatedAt: 0 };

  // Progressive Tax Inflation & Anti-Tamper state
  let unlockNumber = 1;
  let baseRequiredQuestions = 1;
  let passDurationMinutes = 10;
  let tamperPenaltyQuestions = 0;
  let currentStreak = 0;
  let inspectAttemptsCount = 0;
  let tamperBannerText = "";

  // AI Break Negotiator state
  const MAX_BREAKS_PER_DAY = 2;
  let breakState = {
    activeBreakUntil: null,
    cooldownUntil: null,
    rejectLockoutUntil: null,
    breaksUsedToday: 0,
    lastBreakDate: ""
  };
  let wasOnBreak = false;
  let breakPillEl = null;
  let breakVerdictBanner = "";
  let overlayReason = "gatekeeper"; // "gatekeeper" | "break_ended"

  // Subsystem B: YouTube Lecture vs. Brainrot Watchdog state
  const WATCHDOG_RENDER_DELAY_MS = 1500;
  let studyMode = false;
  let studyTopic = "Operating Systems, DSA, System Design";
  let watchdogBannerText = "";
  let watchdogToastEl = null;
  let watchdogToastTimer = null;
  let watchdogNavTimer = null;
  let watchdogScanToken = 0;
  let lastObservedVideoId = null;
  let lastEvaluatedWatchKey = null;
  let currentVideoApproved = false;
  let ytUrlObserver = null;

  // Overlay state
  let isOverlayOpen = false;
  let isUnlockingInThisTab = false;
  let isInternalUpdate = false;
  let lastTamperAt = 0;
  let overlayMountedAt = 0;
  let autoUnlockTimer = null;
  let overlayEl = null;
  let activeMode = "quiz"; // "quiz" | "excuse" | "break"
  let excuseRejectedThisCycle = false;
  let roastBannerText = "";
  let usedQuestionKeys = new Set();
  let currentQuestion = null;
  let currentQuestionIsCustom = false;
  let quizLocked = false;
  let mediaPauseInterval = null;
  let tamperGuardInterval = null;
  let domObserver = null;
  let attrObserver = null;
  let prevHtmlOverflow = "";
  let prevBodyOverflow = "";

  function getTotalRequiredQuestions() {
    return baseRequiredQuestions + tamperPenaltyQuestions;
  }

  function applySiteState(res) {
    if (!res || !res.ok) return;
    siteEnabled = Boolean(res.enabled);
    unlockUntil = Number(res.unlockUntil || 0);
    hasApiKey = Boolean(res.hasApiKey);
    if (typeof res.unlockNumber === "number" && res.unlockNumber >= 1) {
      unlockNumber = res.unlockNumber;
    }
    if (typeof res.requiredQuestions === "number" && res.requiredQuestions >= 1) {
      baseRequiredQuestions = res.requiredQuestions;
    }
    if (typeof res.durationMinutes === "number" && res.durationMinutes >= 1) {
      passDurationMinutes = res.durationMinutes;
    }
    if (typeof res.inspectAttempts === "number" && res.inspectAttempts >= 0) {
      inspectAttemptsCount = res.inspectAttempts;
    }
    if (res.breakState && typeof res.breakState === "object") {
      breakState = {
        activeBreakUntil: res.breakState.activeBreakUntil || null,
        cooldownUntil: res.breakState.cooldownUntil || null,
        rejectLockoutUntil: res.breakState.rejectLockoutUntil || null,
        breaksUsedToday: Number(res.breakState.breaksUsedToday || 0),
        lastBreakDate: String(res.breakState.lastBreakDate || "")
      };
    }
    if (typeof res.studyMode === "boolean") {
      studyMode = res.studyMode;
    }
    if (typeof res.studyTopic === "string" && res.studyTopic.trim()) {
      studyTopic = res.studyTopic.trim();
    }
  }

  /* ==================== SUBSYSTEM B: YOUTUBE WATCHDOG ==================== */

  function getYouTubeVideoId() {
    if (CURRENT_SITE !== "youtube.com") return null;
    if (window.location.pathname !== "/watch") return null;
    try {
      const v = new URLSearchParams(window.location.search).get("v");
      return v && v.trim() ? v.trim() : null;
    } catch (_) {
      return null;
    }
  }

  function extractYouTubeMetadata(videoId) {
    const titleSelectors = [
      "h1.ytd-watch-metadata yt-formatted-string",
      "ytd-watch-metadata h1 yt-formatted-string",
      "ytd-watch-metadata h1",
      "#title h1 yt-formatted-string"
    ];
    let videoTitle = "";
    for (const sel of titleSelectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        videoTitle = el.textContent.trim();
        break;
      }
    }
    if (!videoTitle) {
      videoTitle = String(document.title || "").replace(/\s*-\s*YouTube$/i, "").trim();
    }

    const channelSelectors = [
      "ytd-watch-metadata ytd-channel-name #text a",
      "ytd-video-owner-renderer ytd-channel-name #text a",
      "#owner #channel-name a",
      "#upload-info #channel-name a",
      "ytd-channel-name #text"
    ];
    let channelName = "";
    for (const sel of channelSelectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        channelName = el.textContent.trim();
        break;
      }
    }
    if (!channelName) channelName = "Unknown Channel";

    const descSelectors = [
      "#description-inline-expander yt-attributed-string",
      "ytd-text-inline-expander #snippet-text",
      "#description-inline-expander",
      "#description .content"
    ];
    let descriptionSnippet = "";
    for (const sel of descSelectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        descriptionSnippet = el.textContent.replace(/\s+/g, " ").trim().slice(0, 250);
        break;
      }
    }
    if (!descriptionSnippet) {
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc && metaDesc.getAttribute("content")) {
        descriptionSnippet = metaDesc.getAttribute("content").replace(/\s+/g, " ").trim().slice(0, 250);
      }
    }

    return { videoId, videoTitle, channelName, descriptionSnippet };
  }

  function hideWatchdogToast() {
    if (watchdogToastTimer) {
      clearTimeout(watchdogToastTimer);
      watchdogToastTimer = null;
    }
    if (watchdogToastEl && watchdogToastEl.parentNode) {
      watchdogToastEl.parentNode.removeChild(watchdogToastEl);
    }
    watchdogToastEl = null;
  }

  function showWatchdogToast(message, variant = "scanning", autoHideMs = 0) {
    hideWatchdogToast();
    if (!document.documentElement) return;
    const el = document.createElement("div");
    el.id = "brainrot-tax-watchdog-toast";
    el.setAttribute("role", "status");
    if (variant === "verified" || variant === "error") {
      el.classList.add(variant);
    }
    const spinnerHtml = variant === "scanning" ? `<span class="bt-toast-spinner" aria-hidden="true"></span>` : "";
    el.innerHTML = `${spinnerHtml}<span>${escapeHtml(message)}</span>`;
    document.documentElement.appendChild(el);
    watchdogToastEl = el;

    if (autoHideMs > 0) {
      watchdogToastTimer = setTimeout(() => {
        hideWatchdogToast();
      }, autoHideMs);
    }
  }

  /** Resumes the primary HTML5 YouTube player when a lecture is verified. */
  function playMainYouTubeVideo() {
    try {
      const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
      if (video && video.paused) {
        video.play().catch(() => {});
      }
    } catch (_) {
      // Ignore transient playback errors on detached video nodes
    }
  }

  async function runYouTubeWatchdog(videoId, scanToken) {
    const now = Date.now();
    // Respect active break, cooldown hard-lock, or active earned pass
    if (!siteEnabled || !studyMode) return;
    if (isBreakActive(now) || isBreakCooldown(now)) return;
    if (unlockUntil > now) return;
    if (getYouTubeVideoId() !== videoId) return;

    const watchKey = `${videoId}_${studyTopic.toLowerCase().trim()}`;
    if (watchKey === lastEvaluatedWatchKey && currentVideoApproved) {
      return;
    }

    // Immediately pause <video> and show non-intrusive scanning toast
    pauseAllMedia();
    showWatchdogToast("Scanning video relevance...", "scanning");

    const meta = extractYouTubeMetadata(videoId);
    const res = await safeSendMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: meta.videoId,
      videoTitle: meta.videoTitle,
      channelName: meta.channelName,
      descriptionSnippet: meta.descriptionSnippet
    });

    // Abort if user navigated away or a newer scan started while awaiting Gemini
    if (scanToken !== watchdogScanToken || getYouTubeVideoId() !== videoId) {
      return;
    }

    if (!res || !res.ok) {
      currentVideoApproved = false;
      showWatchdogToast(
        res?.noKey
          ? "Study Mode: Add Gemini API key in popup to scan lectures."
          : `Study Mode error: ${res?.error || "scan failed"}`,
        "error",
        4000
      );
      return;
    }

    lastEvaluatedWatchKey = watchKey;

    if (res.isLecture || res.verdict === "approved") {
      currentVideoApproved = true;
      graceElapsedSeconds = 0;
      if (isOverlayOpen && overlayReason === "gatekeeper") {
        hideOverlay();
      }
      if (res.cached) {
        hideWatchdogToast();
      } else {
        showWatchdogToast(`✅ Lecture Verified: ${res.reason}`, "verified", 4200);
      }
      playMainYouTubeVideo();
    } else {
      currentVideoApproved = false;
      hideWatchdogToast();
      pauseAllMedia();
      const topicLabel = res.studyTopic || studyTopic;
      const bannerMsg = `🚨 Brainrot Detected: '${meta.videoTitle}' doesn't look like ${topicLabel}. ${res.reason}`;
      if (isOverlayOpen) {
        watchdogBannerText = bannerMsg;
        renderOverlay();
      } else {
        showOverlay({ reason: "gatekeeper", watchdogBanner: bannerMsg });
      }
    }
  }

  function scheduleYouTubeWatchdogCheck(force = false) {
    if (CURRENT_SITE !== "youtube.com") return;

    const videoId = getYouTubeVideoId();
    if (!videoId) {
      lastObservedVideoId = null;
      currentVideoApproved = false;
      if (watchdogNavTimer) {
        clearTimeout(watchdogNavTimer);
        watchdogNavTimer = null;
      }
      hideWatchdogToast();
      return;
    }

    const now = Date.now();
    if (!siteEnabled || !studyMode || isBreakActive(now) || isBreakCooldown(now) || unlockUntil > now) {
      return;
    }

    const watchKey = `${videoId}_${studyTopic.toLowerCase().trim()}`;
    if (!force && videoId === lastObservedVideoId && watchKey === lastEvaluatedWatchKey) {
      return;
    }

    lastObservedVideoId = videoId;
    currentVideoApproved = false;
    if (watchdogNavTimer) {
      clearTimeout(watchdogNavTimer);
    }

    const token = ++watchdogScanToken;
    // Wait ~1.5s after navigation so YouTube's DOM renders new video metadata
    watchdogNavTimer = setTimeout(() => {
      watchdogNavTimer = null;
      runYouTubeWatchdog(videoId, token);
    }, WATCHDOG_RENDER_DELAY_MS);
  }

  function initYouTubeWatchdogListeners() {
    if (CURRENT_SITE !== "youtube.com") return;

    // 1. Native YouTube SPA navigation event
    window.addEventListener("yt-navigate-finish", () => {
      scheduleYouTubeWatchdogCheck(false);
    });

    // 2. Browser history back/forward
    window.addEventListener("popstate", () => {
      scheduleYouTubeWatchdogCheck(false);
    });

    // 3. Lightweight MutationObserver on <title> to catch pushState ?v= changes without polling
    const observeTarget = document.querySelector("title") || document.head || document.documentElement;
    if (observeTarget && !ytUrlObserver) {
      ytUrlObserver = new MutationObserver(() => {
        const vid = getYouTubeVideoId();
        if (vid !== lastObservedVideoId) {
          scheduleYouTubeWatchdogCheck(false);
        }
      });
      ytUrlObserver.observe(observeTarget, { childList: true, subtree: true, characterData: true });
    }
  }

  function formatMmSs(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function isBreakActive(now = Date.now()) {
    return Boolean(breakState.activeBreakUntil && breakState.activeBreakUntil > now);
  }

  function isBreakCooldown(now = Date.now()) {
    return Boolean(breakState.cooldownUntil && breakState.cooldownUntil > now);
  }

  function isBreakRejectLocked(now = Date.now()) {
    return Boolean(breakState.rejectLockoutUntil && breakState.rejectLockoutUntil > now);
  }

  function removeBreakPill() {
    if (breakPillEl && breakPillEl.parentNode) {
      breakPillEl.parentNode.removeChild(breakPillEl);
    }
    breakPillEl = null;
  }

  function updateBreakPill() {
    const now = Date.now();
    if (!siteEnabled || isOverlayOpen || !isBreakActive(now) || !document.documentElement) {
      removeBreakPill();
      return;
    }
    const remaining = formatMmSs(breakState.activeBreakUntil - now);
    if (!breakPillEl || !document.documentElement.contains(breakPillEl)) {
      removeBreakPill();
      breakPillEl = document.createElement("div");
      breakPillEl.id = "brainrot-tax-break-pill";
      breakPillEl.setAttribute("role", "status");
      breakPillEl.innerHTML = `<span class="bt-break-dot"></span><span id="bt-break-pill-text">Break: ${remaining} left</span>`;
      document.documentElement.appendChild(breakPillEl);
    } else {
      const textEl = breakPillEl.querySelector("#bt-break-pill-text");
      if (textEl) {
        textEl.textContent = `Break: ${remaining} left`;
      }
    }
  }

  function updateOverlayBreakTimers() {
    if (!isOverlayOpen || !overlayEl) return;
    const now = Date.now();
    if (overlayReason === "break_ended") {
      if (!isBreakCooldown(now)) {
        hideOverlay();
        return;
      }
      const cdEl = overlayEl.querySelector("#bt-break-over-cooldown-text");
      if (cdEl) {
        cdEl.textContent = `Break Cooldown: ${formatMmSs(breakState.cooldownUntil - now)} left`;
      }
      return;
    }
    const rejectLocked = isBreakRejectLocked(now);
    const tabBreak = overlayEl.querySelector("#bt-tab-break");
    if (tabBreak) {
      tabBreak.disabled = rejectLocked;
      tabBreak.textContent = rejectLocked
        ? `Break (${formatMmSs(breakState.rejectLockoutUntil - now)})`
        : "Request Break";
    }
    if (activeMode === "break") {
      const cooldownEl = overlayEl.querySelector("#bt-break-live-timer");
      if (cooldownEl) {
        if (isBreakCooldown(now)) {
          cooldownEl.textContent = `Cooldown: ${formatMmSs(breakState.cooldownUntil - now)} left`;
        } else if (rejectLocked) {
          cooldownEl.textContent = `Locked: ${formatMmSs(breakState.rejectLockoutUntil - now)} left`;
        } else {
          // Cooldown or lockout just finished — re-render form
          renderOverlay();
        }
      }
    }
  }

  function isValidQuestion(q) {
    return (
      q &&
      typeof q === "object" &&
      typeof q.question === "string" &&
      q.question.trim().length > 0 &&
      Array.isArray(q.options) &&
      q.options.length === 4 &&
      q.options.every((opt) => typeof opt === "string" && opt.trim().length > 0) &&
      Number.isInteger(q.correctIndex) &&
      q.correctIndex >= 0 &&
      q.correctIndex <= 3 &&
      typeof q.roastExplanation === "string" &&
      q.roastExplanation.trim().length > 0
    );
  }

  function sanitizeStudyDeck(rawDeck) {
    if (!Array.isArray(rawDeck)) return [];
    return rawDeck.filter(isValidQuestion);
  }

  function safeSendMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.id) {
          resolve({ ok: false, error: "Extension context invalidated." });
          return;
        }
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { ok: false });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err.message });
      }
    });
  }

  function flushActiveSeconds() {
    if (pendingActiveSeconds <= 0) return;
    const toSend = pendingActiveSeconds;
    pendingActiveSeconds = 0;
    safeSendMessage({
      type: "ADD_ACTIVE_SECONDS",
      site: CURRENT_SITE,
      seconds: toSend
    });
  }

  function pauseAllMedia() {
    const mediaEls = document.querySelectorAll("video, audio");
    mediaEls.forEach((el) => {
      try {
        if (!el.paused) {
          el.pause();
        }
      } catch (_) {
        // Ignore cross-origin or detached media errors
      }
    });
  }

  function handleMediaPlayCapture(e) {
    if (!isOverlayOpen) return;
    const target = e.target;
    if (target && (target.tagName === "VIDEO" || target.tagName === "AUDIO")) {
      try {
        target.pause();
      } catch (_) {}
    }
  }

  function handleWindowKeyCapture(e) {
    if (!isOverlayOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }

    // Mode A keyboard shortcuts: 1-4 select options A-D; Enter advances to Next/Continue
    if (
      e.type === "keydown" &&
      overlayReason === "gatekeeper" &&
      activeMode === "quiz" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      overlayEl
    ) {
      if (!quizLocked && e.key >= "1" && e.key <= "4") {
        const idx = Number(e.key) - 1;
        const optionBtn = overlayEl.querySelectorAll(".bt-option")[idx];
        if (optionBtn && !optionBtn.disabled) {
          e.preventDefault();
          e.stopImmediatePropagation();
          optionBtn.click();
          return;
        }
      } else if (quizLocked && e.key === "Enter") {
        const actionBtn =
          overlayEl.querySelector("#bt-continue-btn") ||
          overlayEl.querySelector("#bt-next-question");
        if (actionBtn) {
          e.preventDefault();
          e.stopImmediatePropagation();
          actionBtn.click();
          return;
        }
      }
    }

    // Allow keystrokes directed inside our overlay (textarea, buttons)
    if (overlayEl && overlayEl.contains(e.target)) {
      return;
    }
    // Block host-page shortcuts outside the overlay
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function handleScrollBlock(e) {
    if (!isOverlayOpen) return;
    if (overlayEl && overlayEl.contains(e.target)) {
      return;
    }
    e.preventDefault();
  }

  function lockPage() {
    prevHtmlOverflow = document.documentElement.style.overflow;
    prevBodyOverflow = document.body ? document.body.style.overflow : "";
    document.documentElement.style.setProperty("overflow", "hidden", "important");
    if (document.body) {
      document.body.style.setProperty("overflow", "hidden", "important");
    }

    pauseAllMedia();
    document.addEventListener("play", handleMediaPlayCapture, true);
    window.addEventListener("keydown", handleWindowKeyCapture, true);
    window.addEventListener("keyup", handleWindowKeyCapture, true);
    window.addEventListener("keypress", handleWindowKeyCapture, true);
    window.addEventListener("wheel", handleScrollBlock, { passive: false, capture: true });
    window.addEventListener("touchmove", handleScrollBlock, { passive: false, capture: true });

    if (mediaPauseInterval) clearInterval(mediaPauseInterval);
    mediaPauseInterval = setInterval(pauseAllMedia, 500);
  }

  function unlockPage() {
    document.documentElement.style.overflow = prevHtmlOverflow;
    if (document.body) {
      document.body.style.overflow = prevBodyOverflow;
    }

    document.removeEventListener("play", handleMediaPlayCapture, true);
    window.removeEventListener("keydown", handleWindowKeyCapture, true);
    window.removeEventListener("keyup", handleWindowKeyCapture, true);
    window.removeEventListener("keypress", handleWindowKeyCapture, true);
    window.removeEventListener("wheel", handleScrollBlock, true);
    window.removeEventListener("touchmove", handleScrollBlock, true);

    if (mediaPauseInterval) {
      clearInterval(mediaPauseInterval);
      mediaPauseInterval = null;
    }
  }

  function pickNextQuestion() {
    const useCustom = customStudyDeck.length > 0;
    const bank = useCustom ? customStudyDeck : BUILTIN_CS_QUESTIONS;
    const prefix = useCustom ? "custom" : "builtin";

    let pool = [];
    for (let i = 0; i < bank.length; i++) {
      const key = `${prefix}:${i}:${bank[i].question.slice(0, 40)}`;
      if (!usedQuestionKeys.has(key)) {
        pool.push({ q: bank[i], key });
      }
    }

    if (pool.length === 0) {
      // Clear keys for current source and reshuffle
      for (const k of Array.from(usedQuestionKeys)) {
        if (k.startsWith(prefix + ":")) {
          usedQuestionKeys.delete(k);
        }
      }
      pool = bank.map((q, i) => ({
        q,
        key: `${prefix}:${i}:${q.question.slice(0, 40)}`
      }));
    }

    const picked = pool[Math.floor(Math.random() * pool.length)];
    usedQuestionKeys.add(picked.key);
    currentQuestionIsCustom = useCustom;
    return picked.q;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function triggerShake() {
    const card = overlayEl?.querySelector("#bt-card");
    if (!card) return;
    card.classList.remove("bt-shake");
    void card.offsetWidth;
    card.classList.add("bt-shake");
  }

  function updateStreakUi() {
    if (!overlayEl) return;
    const totalRequired = getTotalRequiredQuestions();
    const pct = Math.min(100, Math.round((currentStreak / Math.max(1, totalRequired)) * 100));
    const metaTextEl = overlayEl.querySelector("#bt-streak-text");
    const fillEl = overlayEl.querySelector("#bt-streak-fill");
    const penaltyEl = overlayEl.querySelector("#bt-penalty-pill");
    if (metaTextEl) {
      metaTextEl.textContent = `Unlock #${unlockNumber} • Streak: ${currentStreak} / ${totalRequired} • Pass: ${passDurationMinutes} min`;
    }
    if (fillEl) {
      fillEl.style.width = `${pct}%`;
    }
    if (penaltyEl) {
      penaltyEl.textContent = `+${tamperPenaltyQuestions} tamper penalty`;
    }
  }

  function renderOverlay() {
    if (!overlayEl) return;

    if (overlayReason === "break_ended") {
      const now = Date.now();
      const cooldownText = isBreakCooldown(now)
        ? `Break Cooldown: ${formatMmSs(breakState.cooldownUntil - now)} left`
        : "45-minute break cooldown active";
      const tamperBannerHtml = tamperBannerText
        ? `<div class="bt-tamper-banner" id="bt-tamper-banner">
             <strong>Anti-Tamper Alert</strong>
             <span id="bt-tamper-banner-text">${escapeHtml(tamperBannerText)}</span>
           </div>`
        : "";

      overlayEl.innerHTML = `
        <div class="bt-card bt-break-over-card" id="bt-card" role="dialog" aria-modal="true" aria-label="Break Ended">
          <div class="bt-break-over-icon" aria-hidden="true">&#9200;</div>
          <span class="bt-break-over-kicker">Time's Up</span>
          <h1 class="bt-break-over-title">Break's Over</h1>
          <p class="bt-break-over-desc">
            Your scheduled break on <b>${escapeHtml(CURRENT_SITE)}</b> has ended.<br/>
            No extensions or overrides are allowed. Time to lock back in.
          </p>
          ${tamperBannerHtml}
          <div class="bt-break-over-cooldown">
            <span id="bt-break-over-cooldown-text">${escapeHtml(cooldownText)}</span>
          </div>
          <div class="bt-break-over-actions">
            <button id="bt-close-tab-btn" class="bt-btn bt-btn-close-tab" type="button">
              Close This Tab &amp; Get Back to Work
            </button>
          </div>
          <p class="bt-break-over-footnote">
            Brainrot Tax &bull; Hard Break Limit Enforced
          </p>
        </div>
      `;

      const closeBtn = overlayEl.querySelector("#bt-close-tab-btn");
      if (closeBtn) {
        closeBtn.addEventListener("click", async () => {
          const res = await safeSendMessage({ type: "CLOSE_CURRENT_TAB" });
          if (!res || !res.ok) {
            window.location.replace("about:blank");
          }
        });
      }
      return;
    }

    const totalRequired = getTotalRequiredQuestions();
    const streakPct = Math.min(100, Math.round((currentStreak / Math.max(1, totalRequired)) * 100));

    const tamperBannerHtml = tamperBannerText
      ? `<div class="bt-tamper-banner" id="bt-tamper-banner">
           <strong>Anti-Tamper Alert</strong>
           <span id="bt-tamper-banner-text">${escapeHtml(tamperBannerText)}</span>
         </div>`
      : "";

    const penaltyPillHtml = tamperPenaltyQuestions > 0
      ? `<span class="bt-penalty-pill" id="bt-penalty-pill">+${tamperPenaltyQuestions} tamper penalty</span>`
      : "";

    const streakBarHtml = `
      <div class="bt-streak-bar">
        <div class="bt-streak-meta">
          <span id="bt-streak-text">Unlock #${unlockNumber} • Streak: ${currentStreak} / ${totalRequired} • Pass: ${passDurationMinutes} min</span>
          ${penaltyPillHtml}
        </div>
        <div class="bt-streak-track">
          <div class="bt-streak-fill" id="bt-streak-fill" style="width: ${streakPct}%;"></div>
        </div>
      </div>
    `;

    const roastBannerHtml = roastBannerText
      ? `<div class="bt-roast-banner">
           <strong>Senior Engineer Verdict — Rejected</strong>
           ${escapeHtml(roastBannerText)}
         </div>`
      : "";

    const watchdogBannerHtml = watchdogBannerText
      ? `<div class="bt-watchdog-banner">${escapeHtml(watchdogBannerText)}</div>`
      : "";

    let bodyHtml = "";

    if (activeMode === "quiz") {
      if (!currentQuestion) {
        currentQuestion = pickNextQuestion();
      }
      const q = currentQuestion;
      const letters = ["A", "B", "C", "D"];
      const codeHtml = q.code ? `<pre class="bt-code">${escapeHtml(q.code)}</pre>` : "";

      const sourceBadgeHtml = currentQuestionIsCustom
        ? `<span class="bt-cat-badge study-deck" title="${escapeHtml(customStudyDeckMeta?.sourceName || "Custom Study Deck")}">Study Deck${customStudyDeckMeta?.sourceName ? ` · ${escapeHtml(customStudyDeckMeta.sourceName.slice(0, 24))}` : ""}</span>`
        : `<span class="bt-cat-badge">${escapeHtml(q.category || "CS Fundamentals")}</span>`;

      const optionsHtml = q.options
        .map(
          (opt, idx) => `
          <button class="bt-option" data-idx="${idx}" type="button">
            <span class="bt-opt-key">${letters[idx]}</span>
            <span>${escapeHtml(opt)}</span>
          </button>`
        )
        .join("");

      bodyHtml = `
        ${roastBannerHtml}
        <div class="bt-cat-row">
          <div class="bt-badges">${sourceBadgeHtml}</div>
          <span class="bt-reward-hint">${totalRequired === 1 ? `Solve to unlock for ${passDurationMinutes} min` : `Solve ${totalRequired} in a row for ${passDurationMinutes} min`}</span>
        </div>
        <p class="bt-prompt">${escapeHtml(q.question)}</p>
        ${codeHtml}
        <div class="bt-options">${optionsHtml}</div>
        <div id="bt-quiz-feedback"></div>
      `;
    } else if (activeMode === "excuse") {
      // Mode B: AI Excuse Judge
      if (!hasApiKey) {
        bodyHtml = `
          <div class="bt-feedback info">
            <strong>Gemini API Key Not Set</strong><br/>
            Click the <b>Brainrot Tax</b> extension icon in your Chrome toolbar to add your Gemini API key in the popup and unlock the sarcastic AI Excuse Judge.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Mode A: Quiz
            </button>
          </div>
        `;
      } else {
        bodyHtml = `
          <p class="bt-prompt">
            Write a 2-sentence excuse to convince a sleep-deprived Principal Engineer why you <em>actually</em> need <b>${escapeHtml(CURRENT_SITE)}</b> right now.
          </p>
          <textarea
            id="bt-excuse-input"
            class="bt-textarea"
            maxlength="400"
            placeholder="Example: Watching MIT 6.824 Lecture 4 on Raft consensus for my distributed systems lab. I'll close the tab right after the leader election diagram."
          ></textarea>
          <div class="bt-excuse-meta">
            <span>Weak excuses get roasted &amp; force Mode A.</span>
            <span id="bt-char-count">0 / 400</span>
          </div>
          <div id="bt-excuse-feedback"></div>
          <div class="bt-actions">
            <button id="bt-submit-excuse" class="bt-btn bt-btn-primary" type="button">
              Submit Excuse
            </button>
          </div>
        `;
      }
    } else {
      // Request Break tab (AI Break Negotiator)
      const now = Date.now();
      const breaksLeft = Math.max(0, MAX_BREAKS_PER_DAY - Number(breakState.breaksUsedToday || 0));
      const inCooldown = isBreakCooldown(now);
      const inRejectLockout = isBreakRejectLocked(now);

      let statusPillHtml = "";
      if (inCooldown) {
        statusPillHtml = `<span class="bt-break-pill-status cooldown" id="bt-break-live-timer">Cooldown: ${formatMmSs(breakState.cooldownUntil - now)} left</span>`;
      } else if (inRejectLockout) {
        statusPillHtml = `<span class="bt-break-pill-status exhausted" id="bt-break-live-timer">Locked: ${formatMmSs(breakState.rejectLockoutUntil - now)} left</span>`;
      } else if (breaksLeft <= 0) {
        statusPillHtml = `<span class="bt-break-pill-status exhausted">Breaks left today: 0/${MAX_BREAKS_PER_DAY}</span>`;
      } else {
        statusPillHtml = `<span class="bt-break-pill-status">Breaks left today: ${breaksLeft}/${MAX_BREAKS_PER_DAY}</span>`;
      }

      const breakVerdictHtml = breakVerdictBanner
        ? `<div class="bt-roast-banner">
             <strong>Productivity Coach — Denied</strong>
             ${escapeHtml(breakVerdictBanner)}
           </div>`
        : "";

      if (!hasApiKey) {
        bodyHtml = `
          <div class="bt-break-header">
            <span class="bt-cat-badge">AI Break Negotiator</span>
            ${statusPillHtml}
          </div>
          <div class="bt-feedback info">
            <strong>Gemini API Key Not Set</strong><br/>
            Add your Gemini API key in the <b>Brainrot Tax</b> popup (Dashboard tab) to negotiate timed breaks.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Mode A: Quiz
            </button>
          </div>
        `;
      } else if (inCooldown) {
        bodyHtml = `
          <div class="bt-break-header">
            <span class="bt-cat-badge">AI Break Negotiator</span>
            ${statusPillHtml}
          </div>
          <div class="bt-feedback info">
            <strong>Break Cooldown Active</strong><br/>
            You must wait 45 minutes after your last break before negotiating another one. Solve Mode A if you need a quick pass.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Mode A: Quiz
            </button>
          </div>
        `;
      } else if (breaksLeft <= 0) {
        bodyHtml = `
          <div class="bt-break-header">
            <span class="bt-cat-badge">AI Break Negotiator</span>
            ${statusPillHtml}
          </div>
          <div class="bt-feedback error">
            <strong>Daily Limit Reached (2/2)</strong><br/>
            You've used both AI-negotiated breaks for today. Resets automatically tomorrow.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Mode A: Quiz
            </button>
          </div>
        `;
      } else if (inRejectLockout) {
        bodyHtml = `
          <div class="bt-break-header">
            <span class="bt-cat-badge">AI Break Negotiator</span>
            ${statusPillHtml}
          </div>
          ${breakVerdictHtml}
          <div class="bt-feedback error">
            <strong>Break Tab Locked (5 min)</strong><br/>
            Your last break request was rejected. Wait for the timer or pay the tax in Mode A.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Mode A: Quiz
            </button>
          </div>
        `;
      } else {
        bodyHtml = `
          <div class="bt-break-header">
            <span class="bt-cat-badge">AI Break Negotiator</span>
            ${statusPillHtml}
          </div>
          ${breakVerdictHtml}
          <p class="bt-prompt">
            Negotiate a guilt-free timed break with your strict productivity coach. High brainrot or 0 solved questions will shrink your allowance.
          </p>
          <textarea
            id="bt-break-reason"
            class="bt-textarea"
            maxlength="300"
            placeholder="Example: Just finished 90 minutes of OS assignment debugging and grabbing lunch for 15 minutes..."
          ></textarea>
          <div class="bt-break-minutes-row">
            <label class="bt-break-minutes-label" for="bt-break-minutes">
              Desired Break (minutes)
              <span class="bt-break-minutes-sub">Hard-clamped to 5–25 min • 45m cooldown after</span>
            </label>
            <input
              id="bt-break-minutes"
              class="bt-number-input"
              type="number"
              min="5"
              max="30"
              value="15"
            />
          </div>
          <div id="bt-break-feedback"></div>
          <div class="bt-actions">
            <button id="bt-submit-break" class="bt-btn bt-btn-primary" type="button">
              Negotiate Break
            </button>
          </div>
        `;
      }
    }

    const modeALabel = customStudyDeck.length > 0 ? "Mode A: Study" : "Mode A: Quiz";
    const breakTabLocked = isBreakRejectLocked();
    const breakTabLabel = breakTabLocked
      ? `Break (${formatMmSs(breakState.rejectLockoutUntil - Date.now())})`
      : "Request Break";

    overlayEl.innerHTML = `
      <div class="bt-card" id="bt-card" role="dialog" aria-modal="true" aria-label="Brainrot Tax Gatekeeper">
        <div class="bt-header">
          <div class="bt-brand">
            <svg class="bt-logo" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="btLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#6366F1"/>
                  <stop offset="55%" stop-color="#8B5CF6"/>
                  <stop offset="100%" stop-color="#EC4899"/>
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="128" height="128" rx="28" fill="url(#btLogoGrad)"/>
              <path d="M64 24L98 38V63C98 84 83.5 100.5 64 107C44.5 100.5 30 84 30 63V38L64 24Z" fill="#FFFFFF" fill-opacity="0.95"/>
              <path d="M68 42L50 67H63L60 88L78 63H65L68 42Z" fill="#4F46E5"/>
            </svg>
            <div>
              <h1 class="bt-title">Brainrot Tax</h1>
              <p class="bt-subtitle">Pay the gatekeeper to keep scrolling.</p>
            </div>
          </div>
          <span class="bt-site-pill">${escapeHtml(CURRENT_SITE)}</span>
        </div>

        ${tamperBannerHtml}
        ${watchdogBannerHtml}
        ${streakBarHtml}

        <div class="bt-tabs">
          <button
            id="bt-tab-quiz"
            class="bt-tab ${activeMode === "quiz" ? "active" : ""}"
            type="button"
          >
            ${modeALabel}
          </button>
          <button
            id="bt-tab-excuse"
            class="bt-tab ${activeMode === "excuse" ? "active" : ""}"
            type="button"
            ${excuseRejectedThisCycle ? "disabled" : ""}
            title="${excuseRejectedThisCycle ? "Excuse rejected — solve the quiz!" : "Plead your case to Gemini"}"
          >
            Mode B: Judge${excuseRejectedThisCycle ? " (Locked)" : ""}
          </button>
          <button
            id="bt-tab-break"
            class="bt-tab ${activeMode === "break" ? "active" : ""}"
            type="button"
            ${breakTabLocked ? "disabled" : ""}
            title="${breakTabLocked ? "Break request locked for 5 minutes after rejection" : "Negotiate a timed break with Gemini"}"
          >
            ${breakTabLabel}
          </button>
        </div>

        <div class="bt-body">${bodyHtml}</div>

        <div class="bt-footer-note">
          <span>${activeMode === "quiz" ? "Shortcuts: 1–4 answer • Enter continue" : "Overlay cannot be dismissed without passing."}</span>
          <span>Pass = ${passDurationMinutes} min unlock</span>
        </div>
      </div>
    `;

    bindOverlayEvents();
  }

  function scheduleUnlockDismiss(delayMs) {
    if (autoUnlockTimer) clearTimeout(autoUnlockTimer);
    autoUnlockTimer = setTimeout(() => {
      hideOverlay();
    }, delayMs);
  }

  function bindOverlayEvents() {
    if (!overlayEl) return;

    const tabQuiz = overlayEl.querySelector("#bt-tab-quiz");
    const tabExcuse = overlayEl.querySelector("#bt-tab-excuse");
    const tabBreak = overlayEl.querySelector("#bt-tab-break");

    if (tabQuiz) {
      tabQuiz.addEventListener("click", () => {
        if (activeMode === "quiz" || isUnlockingInThisTab) return;
        activeMode = "quiz";
        quizLocked = false;
        renderOverlay();
      });
    }

    if (tabExcuse) {
      tabExcuse.addEventListener("click", () => {
        if (excuseRejectedThisCycle || activeMode === "excuse" || isUnlockingInThisTab) return;
        activeMode = "excuse";
        renderOverlay();
      });
    }

    if (tabBreak) {
      tabBreak.addEventListener("click", () => {
        if (isBreakRejectLocked() || activeMode === "break" || isUnlockingInThisTab) return;
        activeMode = "break";
        renderOverlay();
      });
    }

    if (activeMode === "quiz") {
      const optionBtns = overlayEl.querySelectorAll(".bt-option");
      const feedbackEl = overlayEl.querySelector("#bt-quiz-feedback");

      optionBtns.forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (quizLocked || !currentQuestion) return;
          quizLocked = true;

          const chosenIdx = Number(btn.dataset.idx);
          const isCorrect = chosenIdx === currentQuestion.correctIndex;

          optionBtns.forEach((b) => {
            b.disabled = true;
            const bIdx = Number(b.dataset.idx);
            if (bIdx === currentQuestion.correctIndex) {
              b.classList.add("correct");
            } else if (bIdx === chosenIdx && !isCorrect) {
              b.classList.add("wrong");
            }
          });

          const totalRequired = getTotalRequiredQuestions();

          if (isCorrect) {
            currentStreak += 1;
            updateStreakUi();

            await safeSendMessage({
              type: "RECORD_QUESTION_SOLVED",
              site: CURRENT_SITE
            });

            if (currentStreak < totalRequired) {
              feedbackEl.innerHTML = `
                <div class="bt-feedback success">
                  <strong>Correct! Streak ${currentStreak}/${totalRequired} — keep going!</strong><br/>
                  ${escapeHtml(currentQuestion.roastExplanation)}
                </div>
                <div class="bt-actions">
                  <button id="bt-next-question" class="bt-btn bt-btn-primary" type="button">
                    Next Question →
                  </button>
                </div>
              `;
              const nextBtn = overlayEl.querySelector("#bt-next-question");
              if (nextBtn) {
                nextBtn.addEventListener("click", () => {
                  currentQuestion = pickNextQuestion();
                  quizLocked = false;
                  renderOverlay();
                });
              }
            } else {
              isUnlockingInThisTab = true;
              const res = await safeSendMessage({
                type: "RECORD_UNLOCK",
                site: CURRENT_SITE
              });
              const grantedMinutes = Number(res?.durationMinutes) || passDurationMinutes;
              unlockUntil = res?.unlockUntil || Date.now() + grantedMinutes * 60 * 1000;
              wasUnlocked = true;

              feedbackEl.innerHTML = `
                <div class="bt-feedback success">
                  <strong>Tax Paid! Unlocking for ${grantedMinutes} minutes...</strong><br/>
                  ${escapeHtml(currentQuestion.roastExplanation)}
                  <span class="bt-unlock-note">Enjoy your ${grantedMinutes}-minute pass on ${escapeHtml(CURRENT_SITE)}.</span>
                </div>
                <div class="bt-actions">
                  <button id="bt-continue-btn" class="bt-btn bt-btn-success" type="button">
                    Continue to ${escapeHtml(CURRENT_SITE)} →
                  </button>
                </div>
              `;

              const continueBtn = overlayEl.querySelector("#bt-continue-btn");
              if (continueBtn) {
                continueBtn.addEventListener("click", () => {
                  hideOverlay();
                });
              }

              scheduleUnlockDismiss(1500);
            }
          } else {
            currentStreak = 0;
            updateStreakUi();
            triggerShake();
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                <strong>Wrong! Streak reset to 0/${totalRequired}.</strong> ${escapeHtml(currentQuestion.roastExplanation)}
              </div>
              <div class="bt-actions">
                <button id="bt-next-question" class="bt-btn bt-btn-primary" type="button">
                  Next Question →
                </button>
              </div>
            `;
            const nextBtn = overlayEl.querySelector("#bt-next-question");
            if (nextBtn) {
              nextBtn.addEventListener("click", () => {
                currentQuestion = pickNextQuestion();
                quizLocked = false;
                renderOverlay();
              });
            }
          }
        });
      });
    } else if (activeMode === "excuse") {
      const switchBtn = overlayEl.querySelector("#bt-switch-quiz");
      if (switchBtn) {
        switchBtn.addEventListener("click", () => {
          activeMode = "quiz";
          quizLocked = false;
          renderOverlay();
        });
      }

      const textarea = overlayEl.querySelector("#bt-excuse-input");
      const charCount = overlayEl.querySelector("#bt-char-count");
      const submitBtn = overlayEl.querySelector("#bt-submit-excuse");
      const feedbackEl = overlayEl.querySelector("#bt-excuse-feedback");

      if (textarea && charCount) {
        textarea.addEventListener("input", () => {
          charCount.textContent = `${textarea.value.length} / 400`;
        });
        textarea.addEventListener("keydown", (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && submitBtn && !submitBtn.disabled) {
            e.preventDefault();
            submitBtn.click();
          }
        });
        // Focus textarea for immediate typing
        textarea.focus();
      }

      if (submitBtn && textarea && feedbackEl) {
        submitBtn.addEventListener("click", async () => {
          if (isUnlockingInThisTab) {
            hideOverlay();
            return;
          }
          const excuse = textarea.value.trim();
          if (!excuse) {
            triggerShake();
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                Type an actual excuse first. Telepathy isn't in the sprint.
              </div>
            `;
            return;
          }

          submitBtn.disabled = true;
          textarea.disabled = true;
          submitBtn.innerHTML = `<span class="bt-spinner"></span> Judging your life choices...`;
          feedbackEl.innerHTML = "";

          const res = await safeSendMessage({
            type: "JUDGE_EXCUSE",
            site: CURRENT_SITE,
            excuse
          });

          if (!res || !res.ok) {
            if (res?.noKey) {
              hasApiKey = false;
              renderOverlay();
              return;
            }
            submitBtn.disabled = false;
            textarea.disabled = false;
            submitBtn.textContent = "Submit Excuse";
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                <strong>Gemini API Error:</strong> ${escapeHtml(res?.error || "Request failed.")}<br/>
                Check your API key in the extension popup, or switch to Mode A.
              </div>
            `;
            return;
          }

          if (res.approved) {
            isUnlockingInThisTab = true;
            const grantedMinutes = Number(res.durationMinutes) || passDurationMinutes;
            unlockUntil = res.unlockUntil || Date.now() + grantedMinutes * 60 * 1000;
            wasUnlocked = true;
            feedbackEl.innerHTML = `
              <div class="bt-feedback success">
                <strong>Approved (${grantedMinutes}-Minute Pass):</strong><br/>
                ${escapeHtml(res.verdict)}
                <span class="bt-unlock-note">Unlocking ${escapeHtml(CURRENT_SITE)} for ${grantedMinutes} minutes...</span>
              </div>
            `;
            submitBtn.classList.remove("bt-btn-primary");
            submitBtn.classList.add("bt-btn-success");
            submitBtn.disabled = false;
            submitBtn.textContent = `Continue to ${CURRENT_SITE} →`;

            scheduleUnlockDismiss(2800);
          } else {
            // Rejected: show roast banner, lock Mode B for this cycle, and force Mode A
            excuseRejectedThisCycle = true;
            roastBannerText = res.verdict || "Weak excuse. Back to the quiz with you.";
            activeMode = "quiz";
            currentQuestion = pickNextQuestion();
            quizLocked = false;
            renderOverlay();
            triggerShake();
          }
        });
      }
    } else {
      // Request Break tab events
      const switchBtn = overlayEl.querySelector("#bt-switch-quiz");
      if (switchBtn) {
        switchBtn.addEventListener("click", () => {
          activeMode = "quiz";
          quizLocked = false;
          renderOverlay();
        });
      }

      const reasonInput = overlayEl.querySelector("#bt-break-reason");
      const minutesInput = overlayEl.querySelector("#bt-break-minutes");
      const submitBtn = overlayEl.querySelector("#bt-submit-break");
      const feedbackEl = overlayEl.querySelector("#bt-break-feedback");

      if (reasonInput) {
        reasonInput.addEventListener("keydown", (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && submitBtn && !submitBtn.disabled) {
            e.preventDefault();
            submitBtn.click();
          }
        });
        reasonInput.focus();
      }

      if (submitBtn && reasonInput && minutesInput && feedbackEl) {
        submitBtn.addEventListener("click", async () => {
          if (isUnlockingInThisTab) {
            hideOverlay();
            return;
          }
          const reason = reasonInput.value.trim();
          const requestedMinutes = Number(minutesInput.value) || 15;
          if (!reason) {
            triggerShake();
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                Give your productivity coach an actual reason for this break.
              </div>
            `;
            return;
          }

          submitBtn.disabled = true;
          reasonInput.disabled = true;
          minutesInput.disabled = true;
          submitBtn.innerHTML = `<span class="bt-spinner"></span> Negotiating break...`;
          feedbackEl.innerHTML = "";

          const res = await safeSendMessage({
            type: "NEGOTIATE_BREAK",
            site: CURRENT_SITE,
            reason,
            requestedMinutes
          });

          if (!res || !res.ok) {
            if (res?.breakState) {
              breakState = res.breakState;
            }
            if (res?.noKey) {
              hasApiKey = false;
              renderOverlay();
              return;
            }
            if (res?.inCooldown || res?.limitReached || res?.inRejectLockout) {
              renderOverlay();
              return;
            }
            submitBtn.disabled = false;
            reasonInput.disabled = false;
            minutesInput.disabled = false;
            submitBtn.textContent = "Negotiate Break";
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                <strong>Gemini API Error:</strong> ${escapeHtml(res?.error || "Request failed.")}
              </div>
            `;
            return;
          }

          if (res.breakState) {
            breakState = res.breakState;
          }

          if (res.approved) {
            isUnlockingInThisTab = true;
            wasOnBreak = true;
            breakVerdictBanner = "";
            feedbackEl.innerHTML = `
              <div class="bt-feedback success">
                <strong>Break Approved (${res.grantedMinutes} min):</strong><br/>
                ${escapeHtml(res.verdict)}
                <span class="bt-unlock-note">Starting ${res.grantedMinutes}-minute break timer...</span>
              </div>
            `;
            submitBtn.classList.remove("bt-btn-primary");
            submitBtn.classList.add("bt-btn-success");
            submitBtn.disabled = false;
            submitBtn.textContent = `Start Break (${res.grantedMinutes}m) →`;

            scheduleUnlockDismiss(2000);
          } else {
            // Rejected: show sarcastic verdict and disable Request Break tab for 5 minutes
            breakVerdictBanner = res.verdict || "Break denied. Back to work.";
            activeMode = "quiz";
            roastBannerText = res.verdict || "Break denied. Request Break locked for 5 minutes.";
            currentQuestion = pickNextQuestion();
            quizLocked = false;
            renderOverlay();
            triggerShake();
          }
        });
      }
    }
  }

  function createOverlayElement() {
    const el = document.createElement("div");
    el.id = "brainrot-tax-overlay";
    el.setAttribute("data-brainrot-tax", "gatekeeper");

    // CRITICAL: Stop keydown, keyup, and keypress propagation in the bubble phase
    // on #brainrot-tax-overlay so typing Spacebar, k, j, l, f, m inside Mode B's
    // <textarea> NEVER triggers YouTube/Reddit/X/Instagram keyboard shortcuts.
    const stopKeyBubble = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
      }
      e.stopPropagation();
    };
    el.addEventListener("keydown", stopKeyBubble, false);
    el.addEventListener("keyup", stopKeyBubble, false);
    el.addEventListener("keypress", stopKeyBubble, false);
    return el;
  }

  function disconnectAntiTamperGuards() {
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    if (attrObserver) {
      attrObserver.disconnect();
      attrObserver = null;
    }
    if (tamperGuardInterval) {
      clearInterval(tamperGuardInterval);
      tamperGuardInterval = null;
    }
  }

  function isOverlayVisuallyTampered() {
    if (!overlayEl || !document.documentElement.contains(overlayEl)) {
      return true;
    }
    if (overlayEl.hidden) {
      return true;
    }
    // Brief grace window right after internal mount for layout settling
    if (Date.now() - overlayMountedAt < 350) {
      return false;
    }
    const cs = window.getComputedStyle(overlayEl);
    if (!cs) return false;
    if (cs.display === "none") return true;
    if (cs.visibility === "hidden" || cs.visibility === "collapse") return true;
    if (parseFloat(cs.opacity) < 0.9) return true;
    if (cs.pointerEvents === "none") return true;
    const z = Number(cs.zIndex);
    if (Number.isNaN(z) || z < 2147483647) return true;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw > 0 && vh > 0) {
      const rect = overlayEl.getBoundingClientRect();
      if (rect.width < vw * 0.8 || rect.height < vh * 0.8) {
        return true;
      }
    }
    return false;
  }

  function attachAntiTamperGuards() {
    disconnectAntiTamperGuards();
    if (!isOverlayOpen || !overlayEl) return;

    domObserver = new MutationObserver(() => {
      if (!isOverlayOpen || isInternalUpdate || isUnlockingInThisTab) return;
      if (!overlayEl || !document.documentElement.contains(overlayEl)) {
        handleTamperDetected("removed");
      }
    });
    domObserver.observe(document.documentElement, { childList: true });

    attrObserver = new MutationObserver(() => {
      if (!isOverlayOpen || isInternalUpdate || isUnlockingInThisTab) return;
      if (isOverlayVisuallyTampered() || (overlayEl && (overlayEl.hasAttribute("style") || overlayEl.hasAttribute("hidden") || overlayEl.classList.length > 0))) {
        handleTamperDetected("attribute");
      }
    });
    attrObserver.observe(overlayEl, {
      attributes: true,
      attributeFilter: ["style", "class", "hidden"]
    });

    tamperGuardInterval = setInterval(() => {
      if (!isOverlayOpen || isInternalUpdate || isUnlockingInThisTab) return;
      if (isOverlayVisuallyTampered()) {
        handleTamperDetected("computed-style");
      }
    }, 500);
  }

  function handleTamperDetected() {
    if (!isOverlayOpen || isInternalUpdate || isUnlockingInThisTab) return;
    const now = Date.now();
    if (now - lastTamperAt < 1000) return;
    lastTamperAt = now;

    tamperPenaltyQuestions += 1;
    inspectAttemptsCount += 1;
    tamperBannerText = `DevTools tampering detected! Inspect attempt #${inspectAttemptsCount} logged. +1 extra question added to your tax.`;

    // Remove any tampered node and re-inject a fresh overlay inside isInternalUpdate guard
    isInternalUpdate = true;
    try {
      disconnectAntiTamperGuards();
      const existing = document.querySelectorAll("#brainrot-tax-overlay");
      existing.forEach((node) => {
        if (node.parentNode) node.parentNode.removeChild(node);
      });
      if (overlayEl && overlayEl.parentNode) {
        overlayEl.parentNode.removeChild(overlayEl);
      }

      overlayEl = createOverlayElement();
      overlayMountedAt = Date.now();
      document.documentElement.appendChild(overlayEl);
      renderOverlay();
      triggerShake();
      attachAntiTamperGuards();
      if (domObserver) domObserver.takeRecords();
      if (attrObserver) attrObserver.takeRecords();
    } finally {
      isInternalUpdate = false;
    }

    safeSendMessage({
      type: "RECORD_INSPECT_ATTEMPT",
      site: CURRENT_SITE
    }).then((res) => {
      if (res?.ok && typeof res.inspectAttempts === "number") {
        inspectAttemptsCount = res.inspectAttempts;
        tamperBannerText = `DevTools tampering detected! Inspect attempt #${inspectAttemptsCount} logged. +1 extra question added to your tax.`;
        const bannerTextEl = overlayEl?.querySelector("#bt-tamper-banner-text");
        if (bannerTextEl) {
          bannerTextEl.textContent = tamperBannerText;
        }
      }
    });
  }

  function showOverlay(options = {}) {
    if (isOverlayOpen || !siteEnabled || !document.documentElement) return;
    isOverlayOpen = true;
    overlayReason = options.reason === "break_ended" ? "break_ended" : "gatekeeper";
    isUnlockingInThisTab = false;
    excuseRejectedThisCycle = false;
    roastBannerText = "";
    watchdogBannerText = typeof options.watchdogBanner === "string" ? options.watchdogBanner : "";
    tamperPenaltyQuestions = 0;
    tamperBannerText = "";
    currentStreak = 0;
    activeMode = "quiz";
    quizLocked = false;
    currentQuestion = pickNextQuestion();

    flushActiveSeconds();
    removeBreakPill();
    lockPage();

    isInternalUpdate = true;
    try {
      overlayEl = createOverlayElement();
      overlayMountedAt = Date.now();
      document.documentElement.appendChild(overlayEl);
      renderOverlay();
      attachAntiTamperGuards();
      if (domObserver) domObserver.takeRecords();
      if (attrObserver) attrObserver.takeRecords();
    } finally {
      isInternalUpdate = false;
    }

    // Refresh latest inflation tier & inspectAttempts from background.js
    safeSendMessage({
      type: "GET_SITE_STATE",
      site: CURRENT_SITE
    }).then((res) => {
      if (!res || !res.ok || !isOverlayOpen) return;
      applySiteState(res);
      if (overlayReason === "break_ended") {
        updateOverlayBreakTimers();
        return;
      }
      if (!quizLocked && !isUnlockingInThisTab) {
        isInternalUpdate = true;
        try {
          renderOverlay();
          if (attrObserver) attrObserver.takeRecords();
        } finally {
          isInternalUpdate = false;
        }
      } else {
        updateStreakUi();
      }
    });
  }

  function hideOverlay() {
    if (!isOverlayOpen) return;
    isOverlayOpen = false;
    isUnlockingInThisTab = false;

    if (autoUnlockTimer) {
      clearTimeout(autoUnlockTimer);
      autoUnlockTimer = null;
    }

    isInternalUpdate = true;
    try {
      disconnectAntiTamperGuards();
      if (overlayEl && overlayEl.parentNode) {
        overlayEl.parentNode.removeChild(overlayEl);
      }
      overlayEl = null;
    } finally {
      isInternalUpdate = false;
    }

    graceElapsedSeconds = 0;
    unlockPage();
    updateBreakPill();
  }

  async function syncInitialState() {
    let localData = {};
    const readLocalDeck = async () => {
      try {
        if (!chrome?.storage?.local) return {};
        return (await chrome.storage.local.get(["studyDeck", "studyDeckMeta"])) || {};
      } catch (_) {
        return {};
      }
    };
    const [res, fetchedLocal] = await Promise.all([
      safeSendMessage({
        type: "GET_SITE_STATE",
        site: CURRENT_SITE
      }),
      readLocalDeck()
    ]);
    localData = fetchedLocal;

    if (localData) {
      customStudyDeck = sanitizeStudyDeck(localData.studyDeck);
      if (localData.studyDeckMeta && typeof localData.studyDeckMeta === "object") {
        customStudyDeckMeta = localData.studyDeckMeta;
      }
    }

    if (!res || !res.ok) return;

    applySiteState(res);
    wasUnlocked = unlockUntil > Date.now();
    wasOnBreak = isBreakActive();
    updateBreakPill();
    initYouTubeWatchdogListeners();
    // Enforce hard "Break's Over" lock across refreshes & new tabs during cooldown
    if (siteEnabled && isBreakCooldown()) {
      showOverlay({ reason: "break_ended" });
    } else if (CURRENT_SITE === "youtube.com" && studyMode && getYouTubeVideoId()) {
      scheduleYouTubeWatchdogCheck(true);
    }
  }

  // Listen for instant BREAK_ENDED broadcast from background.js chrome.alarms
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "BREAK_ENDED") return;
    if (message.breakState) {
      breakState = message.breakState;
    } else {
      breakState.activeBreakUntil = null;
    }
    wasOnBreak = false;
    removeBreakPill();
    if (siteEnabled) {
      if (isOverlayOpen) {
        overlayReason = "break_ended";
        renderOverlay();
      } else {
        showOverlay({ reason: "break_ended" });
      }
    }
  });

  // React live to storage changes (popup toggles, sibling-tab unlocks, API key, studyDeck)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes) return;
    try {

    if (changes.enabledSites) {
      const nextMap = changes.enabledSites.newValue || {};
      siteEnabled = Boolean(nextMap[CURRENT_SITE]);
      if (!siteEnabled && isOverlayOpen) {
        hideOverlay();
      }
    }

    if (changes.unlockUntil) {
      const nextUnlockMap = changes.unlockUntil.newValue || {};
      unlockUntil = Number(nextUnlockMap[CURRENT_SITE] || 0);
      if (unlockUntil > Date.now()) {
        wasUnlocked = true;
        if (isOverlayOpen && !isUnlockingInThisTab) {
          hideOverlay();
        }
      }
    }

    if (changes.geminiApiKey) {
      hasApiKey = Boolean(String(changes.geminiApiKey.newValue || "").trim());
      if (isOverlayOpen && (activeMode === "excuse" || activeMode === "break") && !isUnlockingInThisTab) {
        renderOverlay();
      }
    }

    if (changes.breakState) {
      const nextBreak = changes.breakState.newValue || {};
      breakState = {
        activeBreakUntil: nextBreak.activeBreakUntil || null,
        cooldownUntil: nextBreak.cooldownUntil || null,
        rejectLockoutUntil: nextBreak.rejectLockoutUntil || null,
        breaksUsedToday: Number(nextBreak.breaksUsedToday || 0),
        lastBreakDate: String(nextBreak.lastBreakDate || "")
      };
      if (isBreakActive()) {
        wasOnBreak = true;
        if (watchdogNavTimer) {
          clearTimeout(watchdogNavTimer);
          watchdogNavTimer = null;
        }
        hideWatchdogToast();
        if (isOverlayOpen && !isUnlockingInThisTab) {
          hideOverlay();
        }
        updateBreakPill();
      } else {
        removeBreakPill();
        if (isOverlayOpen && !isUnlockingInThisTab) {
          updateOverlayBreakTimers();
        }
      }
    }

    if (changes.studyMode || changes.studyTopic || changes.evaluatedVideos) {
      const cacheCleared = Boolean(
        changes.evaluatedVideos &&
        Object.keys(changes.evaluatedVideos.newValue || {}).length === 0
      );
      if (changes.studyMode) {
        studyMode = Boolean(changes.studyMode.newValue);
      }
      if (changes.studyTopic) {
        const nextTopic = String(changes.studyTopic.newValue || "").trim();
        studyTopic = nextTopic || "Operating Systems, DSA, System Design";
      }
      if (cacheCleared || changes.studyTopic) {
        lastEvaluatedWatchKey = null;
        currentVideoApproved = false;
      }
      if (CURRENT_SITE === "youtube.com" && (changes.studyMode || changes.studyTopic || cacheCleared)) {
        if (studyMode && getYouTubeVideoId()) {
          scheduleYouTubeWatchdogCheck(true);
        } else if (!studyMode) {
          currentVideoApproved = false;
          hideWatchdogToast();
        }
      }
    }

    if (changes.studyDeck || changes.studyDeckMeta) {
      if (changes.studyDeck) {
        customStudyDeck = sanitizeStudyDeck(changes.studyDeck.newValue);
        for (const k of Array.from(usedQuestionKeys)) {
          if (k.startsWith("custom:")) {
            usedQuestionKeys.delete(k);
          }
        }
      }
      if (changes.studyDeckMeta) {
        customStudyDeckMeta = changes.studyDeckMeta.newValue || { sourceName: "", updatedAt: 0 };
      }
      if (isOverlayOpen && activeMode === "quiz" && !quizLocked && !isUnlockingInThisTab) {
        currentQuestion = pickNextQuestion();
        renderOverlay();
      }
    }
    } catch (_) {
      // Fail gracefully on unexpected storage change shapes without breaking host page
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushActiveSeconds();
    }
  });

  window.addEventListener("pagehide", () => {
    flushActiveSeconds();
  });

  // Main 1-second heartbeat for active time tracking, break pill, and 60s gatekeeper timer
  syncInitialState()
    .catch(() => {})
    .then(() => {
    setInterval(() => {
      const now = Date.now();

      if (isOverlayOpen) {
        updateOverlayBreakTimers();
        return;
      }

      if (!siteEnabled) {
        removeBreakPill();
        return;
      }

      // Check active AI-negotiated break first (works across refreshes/new tabs)
      if (isBreakActive(now)) {
        wasOnBreak = true;
        updateBreakPill();
        if (document.visibilityState === "visible") {
          pendingActiveSeconds += 1;
          if (pendingActiveSeconds >= FLUSH_INTERVAL_SECONDS) {
            flushActiveSeconds();
          }
        }
        return;
      }

      if (wasOnBreak) {
        // Break timer expired locally (fallback alongside chrome.alarms BREAK_ENDED)
        wasOnBreak = false;
        if (!breakState.cooldownUntil && breakState.activeBreakUntil) {
          breakState.cooldownUntil = breakState.activeBreakUntil + 45 * 60 * 1000;
        }
        breakState.activeBreakUntil = null;
        removeBreakPill();
        showOverlay({ reason: "break_ended" });
        return;
      }

      if (isBreakCooldown(now)) {
        // Hard-lock persists for the entire post-break cooldown (no refresh bypass)
        removeBreakPill();
        showOverlay({ reason: "break_ended" });
        return;
      }

      if (document.visibilityState !== "visible") return;

      pendingActiveSeconds += 1;
      if (pendingActiveSeconds >= FLUSH_INTERVAL_SECONDS) {
        flushActiveSeconds();
      }

      if (unlockUntil > now) {
        wasUnlocked = true;
        return;
      }

      if (wasUnlocked) {
        // Unlock pass just expired -> lock immediately
        wasUnlocked = false;
        showOverlay();
        return;
      }

      // If Study Mode verified the current YouTube lecture, let it play uninterrupted
      if (CURRENT_SITE === "youtube.com" && studyMode && currentVideoApproved && getYouTubeVideoId()) {
        return;
      }

      graceElapsedSeconds += 1;
      if (graceElapsedSeconds >= GRACE_SECONDS) {
        showOverlay();
      }
    }, 1000);
  });
})();
