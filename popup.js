// Brainrot Tax — Tabbed Popup Dashboard & Study Deck Script

const SITES = [
  { key: "youtube.com", label: "YouTube" },
  { key: "instagram.com", label: "Instagram" },
  { key: "reddit.com", label: "Reddit" },
  { key: "x.com", label: "X (Twitter)" }
];

const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-3.5-flash-lite"];
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DB_API_BASE = "http://localhost:3456/api";

const STUDY_DECK_PROMPT = `You are a brutally sarcastic senior staff engineer writing a quiz to gatekeep a procrastinating student's doomscrolling.
Based ONLY on the provided study material, generate EXACTLY 15 conceptual multiple-choice questions that test deep understanding (not trivial word matching).

Return ONLY a valid JSON array of exactly 15 objects matching this exact schema:
[
  {
    "question": "Clear, concise conceptual question",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "roastExplanation": "Short, sarcastic senior-engineer explanation of why the right answer is right (and roasting anyone who missed it)."
  }
]

Rules:
- Exactly 15 items in the JSON array.
- "options" MUST contain exactly 4 non-empty strings.
- "correctIndex" MUST be an integer 0, 1, 2, or 3.
- "roastExplanation" MUST be a witty, sarcastic senior-engineer explanation (1-2 sentences).
- Output raw JSON only, no markdown fences or extra commentary.`;

let cachedState = null;
let selectedFiles = [];
let savedDecks = [];
let dbConnected = false;
let countdownTimer = null;
let lastReceiptCanvas = null;

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMinutes(totalSeconds) {
  const mins = (Number(totalSeconds) || 0) / 60;
  if (mins < 10) {
    return `${mins.toFixed(1)}m`;
  }
  return `${Math.round(mins)}m`;
}

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")} left`;
}

function formatUpdatedAt(timestamp) {
  if (!timestamp || !Number.isFinite(Number(timestamp))) {
    return "";
  }
  try {
    const date = new Date(Number(timestamp));
    return `Updated ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  } catch {
    return "";
  }
}

async function loadState() {
  let stored = {};
  try {
    stored = (await chrome.storage.local.get([
      "enabledSites",
      "unlockUntil",
      "stats",
      "inspectAttempts",
      "geminiApiKey",
      "studyDeck",
      "studyDeckMeta",
      "breakState",
      "studyMode",
      "studyTopic",
      "evaluatedVideos"
    ])) || {};
  } catch (_) {
    stored = {};
  }

  const enabledSites = {};
  const unlockUntil = {};
  const defaultDailyUnlocks = {};
  for (const s of SITES) {
    enabledSites[s.key] = stored.enabledSites?.[s.key] ?? true;
    unlockUntil[s.key] = Number(stored.unlockUntil?.[s.key] || 0);
    defaultDailyUnlocks[s.key] = 0;
  }

  const today = getTodayKey();
  const isToday = stored.stats && stored.stats.date === today;
  const dailyUnlocks = { ...defaultDailyUnlocks };
  if (isToday && stored.stats.dailyUnlocks && typeof stored.stats.dailyUnlocks === "object") {
    for (const s of SITES) {
      dailyUnlocks[s.key] = Math.max(0, Number(stored.stats.dailyUnlocks[s.key] || 0));
    }
  }

  const inspectAttempts = isToday
    ? Math.max(0, Number(stored.stats.inspectAttempts ?? stored.inspectAttempts ?? 0))
    : 0;

  const stats = isToday
    ? {
      date: today,
      brainrotSeconds: Number(stored.stats.brainrotSeconds || 0),
      questionsSolved: Number(stored.stats.questionsSolved || 0),
      inspectAttempts,
      dailyUnlocks
    }
    : {
      date: today,
      brainrotSeconds: 0,
      questionsSolved: 0,
      inspectAttempts: 0,
      dailyUnlocks: defaultDailyUnlocks
    };

  const geminiApiKey = typeof stored.geminiApiKey === "string" ? stored.geminiApiKey : "";
  const studyDeck = Array.isArray(stored.studyDeck) ? stored.studyDeck : [];
  const studyDeckMeta =
    stored.studyDeckMeta && typeof stored.studyDeckMeta === "object"
      ? {
        sourceName: String(stored.studyDeckMeta.sourceName || ""),
        updatedAt: Number(stored.studyDeckMeta.updatedAt || 0)
      }
      : { sourceName: "", updatedAt: 0 };

  const now = Date.now();
  const rawBreak = stored.breakState && typeof stored.breakState === "object" ? stored.breakState : {};
  const isBreakToday = rawBreak.lastBreakDate === today;
  let activeBreakUntil = Number(rawBreak.activeBreakUntil) || null;
  let cooldownUntil = Number(rawBreak.cooldownUntil) || null;
  let rejectLockoutUntil = Number(rawBreak.rejectLockoutUntil) || null;
  if (activeBreakUntil && activeBreakUntil <= now) {
    const computedCooldown = activeBreakUntil + 45 * 60 * 1000;
    if (computedCooldown > now) {
      cooldownUntil = Math.max(cooldownUntil || 0, computedCooldown);
    }
    activeBreakUntil = null;
  }
  if (cooldownUntil && cooldownUntil <= now) cooldownUntil = null;
  if (rejectLockoutUntil && rejectLockoutUntil <= now) rejectLockoutUntil = null;
  const breakState = {
    activeBreakUntil,
    cooldownUntil,
    rejectLockoutUntil,
    breaksUsedToday: isBreakToday ? Math.max(0, Number(rawBreak.breaksUsedToday || 0)) : 0,
    lastBreakDate: today
  };

  const studyMode = Boolean(stored.studyMode);
  const studyTopic =
    typeof stored.studyTopic === "string" && stored.studyTopic.trim()
      ? stored.studyTopic.trim()
      : "Operating Systems, DSA, System Design";
  const evaluatedVideos =
    stored.evaluatedVideos && typeof stored.evaluatedVideos === "object" && !Array.isArray(stored.evaluatedVideos)
      ? stored.evaluatedVideos
      : {};

  cachedState = {
    enabledSites,
    unlockUntil,
    stats,
    geminiApiKey,
    studyDeck,
    studyDeckMeta,
    breakState,
    studyMode,
    studyTopic,
    evaluatedVideos
  };
  return cachedState;
}

function getTotalDailyUnlocks(dailyUnlocks) {
  if (!dailyUnlocks || typeof dailyUnlocks !== "object") return 0;
  return SITES.reduce((sum, s) => sum + Math.max(0, Number(dailyUnlocks[s.key] || 0)), 0);
}

/* ==================== RENDERING ==================== */

function renderStudyModeControls(studyMode, studyTopic, evaluatedVideos) {
  const toggleEl = document.getElementById("study-mode-toggle");
  const topicInput = document.getElementById("study-topic-input");
  const cacheCountEl = document.getElementById("video-cache-count");
  const clearBtn = document.getElementById("clear-video-cache-btn");

  if (toggleEl) {
    toggleEl.checked = Boolean(studyMode);
  }
  if (topicInput && document.activeElement !== topicInput) {
    topicInput.value = studyTopic || "";
  }
  const count = evaluatedVideos && typeof evaluatedVideos === "object"
    ? Object.keys(evaluatedVideos).length
    : 0;
  if (cacheCountEl) {
    cacheCountEl.textContent = `${count} cached video${count === 1 ? "" : "s"}`;
  }
  if (clearBtn) {
    clearBtn.disabled = count === 0;
  }
}

function renderStats(stats) {
  document.getElementById("stat-minutes").textContent = formatMinutes(stats.brainrotSeconds);
  document.getElementById("stat-solved").textContent = String(stats.questionsSolved || 0);
  document.getElementById("today-date").textContent = stats.date;

  const totalUnlocks = getTotalDailyUnlocks(stats.dailyUnlocks);
  const unlocksEl = document.getElementById("stat-unlocks");
  unlocksEl.textContent = `${totalUnlocks} unlock${totalUnlocks === 1 ? "" : "s"}`;

  const inspects = Math.max(0, Number(stats.inspectAttempts || 0));
  const inspectsEl = document.getElementById("stat-inspects");
  inspectsEl.textContent = `${inspects} inspect${inspects === 1 ? "" : "s"}`;
  inspectsEl.classList.toggle("flagged", inspects > 0);
}

function renderSites(enabledSites, unlockUntil) {
  const container = document.getElementById("site-list");
  container.innerHTML = "";
  const now = Date.now();

  for (const site of SITES) {
    const isEnabled = Boolean(enabledSites[site.key]);
    const remainingMs = (unlockUntil[site.key] || 0) - now;
    const isUnlocked = remainingMs > 0;

    const row = document.createElement("div");
    row.className = "site-row";

    const info = document.createElement("div");
    info.className = "site-info";

    const nameEl = document.createElement("span");
    nameEl.className = "site-name";
    nameEl.textContent = `${site.label} (${site.key})`;

    const statusEl = document.createElement("span");
    statusEl.className = "site-status" + (isEnabled && isUnlocked ? " unlocked" : "");
    statusEl.dataset.siteStatus = site.key;
    if (!isEnabled) {
      statusEl.textContent = "Disabled";
    } else if (isUnlocked) {
      statusEl.textContent = `Unlocked — ${formatRemaining(remainingMs)}`;
    } else {
      statusEl.textContent = "Protected";
    }

    info.appendChild(nameEl);
    info.appendChild(statusEl);

    const label = document.createElement("label");
    label.className = "switch";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = isEnabled;
    checkbox.setAttribute("aria-label", `Toggle Brainrot Tax for ${site.key}`);

    checkbox.addEventListener("change", async () => {
      const current = await loadState();
      current.enabledSites[site.key] = checkbox.checked;
      await chrome.storage.local.set({ enabledSites: current.enabledSites });
      renderSites(current.enabledSites, current.unlockUntil);
    });

    const slider = document.createElement("span");
    slider.className = "slider";

    label.appendChild(checkbox);
    label.appendChild(slider);

    row.appendChild(info);
    row.appendChild(label);
    container.appendChild(row);
  }
}

function renderBreakStatus(breakState) {
  const barEl = document.getElementById("break-status-bar");
  const labelEl = document.getElementById("break-status-label");
  const detailEl = document.getElementById("break-status-detail");
  const openBtn = document.getElementById("open-break-btn");
  if (!barEl || !labelEl || !detailEl) return;

  const now = Date.now();
  const bs = breakState || {};
  const used = Math.max(0, Number(bs.breaksUsedToday || 0));
  const left = Math.max(0, 2 - used);

  barEl.classList.remove("active-break", "cooldown", "exhausted");

  if (bs.activeBreakUntil && bs.activeBreakUntil > now) {
    barEl.classList.add("active-break");
    labelEl.textContent = "Active Break";
    detailEl.textContent = formatRemaining(bs.activeBreakUntil - now);
    if (openBtn) {
      openBtn.disabled = true;
      openBtn.textContent = "On Break";
    }
  } else if (bs.cooldownUntil && bs.cooldownUntil > now) {
    barEl.classList.add("cooldown");
    labelEl.textContent = "Cooldown";
    detailEl.textContent = formatRemaining(bs.cooldownUntil - now);
    if (openBtn) {
      openBtn.disabled = true;
      openBtn.textContent = "Cooldown";
    }
  } else if (bs.rejectLockoutUntil && bs.rejectLockoutUntil > now) {
    barEl.classList.add("exhausted");
    labelEl.textContent = "Break Locked";
    detailEl.textContent = `Retry in ${formatRemaining(bs.rejectLockoutUntil - now)}`;
    if (openBtn) {
      openBtn.disabled = true;
      openBtn.textContent = "Locked";
    }
  } else if (left <= 0) {
    barEl.classList.add("exhausted");
    labelEl.textContent = "Breaks Available: 0/2";
    detailEl.textContent = "Daily limit reached";
    if (openBtn) {
      openBtn.disabled = true;
      openBtn.textContent = "0/2 Left";
    }
  } else {
    labelEl.textContent = `Breaks Available: ${left}/2`;
    detailEl.textContent = "5–25 min AI breaks";
    if (openBtn) {
      openBtn.disabled = false;
      openBtn.textContent = "Request Break";
    }
  }
}

function setPopupBreakFeedback(message, type) {
  const el = document.getElementById("popup-break-feedback");
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.className = "deck-feedback";
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.className = `deck-feedback ${type || ""}`.trim();
}

async function openBreakModal() {
  const state = await loadState();
  const used = Math.max(0, Number(state.breakState?.breaksUsedToday || 0));
  const left = Math.max(0, 2 - used);
  const subEl = document.getElementById("break-modal-sub");
  if (subEl) {
    subEl.textContent = `Breaks left today: ${left}/2 • Hard-clamped 5–25 min`;
  }
  setPopupBreakFeedback("", "");
  document.getElementById("break-modal").hidden = false;
  document.getElementById("popup-break-reason")?.focus();
}

function closeBreakModal() {
  document.getElementById("break-modal").hidden = true;
  setPopupBreakFeedback("", "");
}

async function handlePopupBreakSubmit() {
  const reasonInput = document.getElementById("popup-break-reason");
  const minutesInput = document.getElementById("popup-break-minutes");
  const submitBtn = document.getElementById("popup-break-submit");
  const spinner = document.getElementById("popup-break-spinner");
  const submitText = document.getElementById("popup-break-submit-text");

  const reason = reasonInput.value.trim();
  const requestedMinutes = Number(minutesInput.value) || 15;

  if (!reason) {
    setPopupBreakFeedback("Enter a brief reason for your break first.", "error");
    return;
  }

  submitBtn.disabled = true;
  spinner.hidden = false;
  submitText.textContent = "Negotiating with Gemini...";
  setPopupBreakFeedback("", "");

  try {
    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "NEGOTIATE_BREAK",
          site: "all distracting sites",
          reason,
          requestedMinutes
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { ok: false, error: "No response from background worker." });
          }
        }
      );
    });

    if (!res || !res.ok) {
      setPopupBreakFeedback(res?.error || "Break request failed.", "error");
      const refreshed = await loadState();
      renderBreakStatus(refreshed.breakState);
      return;
    }

    const refreshed = await loadState();
    renderBreakStatus(refreshed.breakState);

    if (res.approved) {
      reasonInput.value = "";
      setPopupBreakFeedback(
        `Approved (${res.grantedMinutes} min): ${res.verdict}`,
        "success"
      );
      setTimeout(() => {
        closeBreakModal();
      }, 1800);
    } else {
      setPopupBreakFeedback(
        `Denied (locked 5m): ${res.verdict}`,
        "error"
      );
    }
  } finally {
    submitBtn.disabled = false;
    spinner.hidden = true;
    submitText.textContent = "Negotiate Break with Gemini";
  }
}

function updateSiteCountdowns() {
  if (!cachedState) return;
  renderBreakStatus(cachedState.breakState);
  const now = Date.now();
  for (const site of SITES) {
    const statusEl = document.querySelector(`[data-site-status="${site.key}"]`);
    if (!statusEl) continue;
    const isEnabled = Boolean(cachedState.enabledSites[site.key]);
    const remainingMs = (cachedState.unlockUntil[site.key] || 0) - now;
    if (!isEnabled) {
      statusEl.textContent = "Disabled";
      statusEl.classList.remove("unlocked");
    } else if (remainingMs > 0) {
      statusEl.textContent = `Unlocked — ${formatRemaining(remainingMs)}`;
      statusEl.classList.add("unlocked");
    } else {
      statusEl.textContent = "Protected";
      statusEl.classList.remove("unlocked");
    }
  }
}

function renderApiKeyStatus(apiKey) {
  const statusEl = document.getElementById("key-status");
  if (apiKey.trim()) {
    statusEl.textContent = "Saved";
    statusEl.classList.add("saved");
  } else {
    statusEl.textContent = "Not set";
    statusEl.classList.remove("saved");
  }
}

function renderStudyDeck(studyDeck, studyDeckMeta) {
  const count = Array.isArray(studyDeck) ? studyDeck.length : 0;
  const tabPill = document.getElementById("tab-deck-count");
  const badge = document.getElementById("deck-badge");
  const sourceEl = document.getElementById("deck-source");
  const updatedEl = document.getElementById("deck-updated");
  const clearBtn = document.getElementById("clear-deck-btn");

  tabPill.textContent = String(count);

  if (count > 0) {
    badge.textContent = `${count} Question${count === 1 ? "" : "s"}`;
    badge.classList.add("active");
    sourceEl.textContent = studyDeckMeta?.sourceName
      ? `Source: ${studyDeckMeta.sourceName}`
      : "Custom study deck active";
    updatedEl.textContent =
      formatUpdatedAt(studyDeckMeta?.updatedAt) || "Prioritized in quiz overlay";
    clearBtn.disabled = false;
  } else {
    badge.textContent = "0 Custom";
    badge.classList.remove("active");
    sourceEl.textContent = "Using 15 built-in CS fallback questions";
    updatedEl.textContent = "Upload a PDF or paste notes below";
    clearBtn.disabled = true;
  }
}

/* ==================== TAB SWITCHING ==================== */

function switchTab(tabName) {
  const isDashboard = tabName === "dashboard";
  const dashBtn = document.getElementById("tab-btn-dashboard");
  const deckBtn = document.getElementById("tab-btn-deck");
  const dashPanel = document.getElementById("tab-dashboard");
  const deckPanel = document.getElementById("tab-deck");

  dashBtn.classList.toggle("active", isDashboard);
  dashBtn.setAttribute("aria-selected", String(isDashboard));
  deckBtn.classList.toggle("active", !isDashboard);
  deckBtn.setAttribute("aria-selected", String(!isDashboard));

  dashPanel.hidden = !isDashboard;
  deckPanel.hidden = isDashboard;
}

/* ==================== FILE READING & GEMINI DECK GENERATION ==================== */

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Failed to read text file "${file.name}".`));
    reader.readAsText(file);
  });
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error(`Failed to encode "${file.name}" as base64.`));
        return;
      }
      resolve(dataUrl.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error(`Failed to read PDF "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function isPdfFile(file) {
  if (!file) return false;
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function isTextFile(file) {
  if (!file) return false;
  const lower = file.name.toLowerCase();
  return (
    file.type === "text/plain" ||
    file.type === "text/markdown" ||
    lower.endsWith(".txt") ||
    lower.endsWith(".md")
  );
}

/**
 * Validates and sanitizes Gemini's MCQ JSON payload into up to 15 clean questions.
 */
function validateQuestions(raw) {
  let list = raw;
  if (raw && !Array.isArray(raw) && Array.isArray(raw.questions)) {
    list = raw.questions;
  }
  if (!Array.isArray(list)) {
    throw new Error("Gemini did not return a JSON array of questions.");
  }

  const valid = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;

    const question = typeof item.question === "string" ? item.question.trim() : "";
    const options = Array.isArray(item.options)
      ? item.options.map((opt) => (typeof opt === "string" ? opt.trim() : ""))
      : [];
    const correctIndex = item.correctIndex;
    const roastExplanation =
      typeof item.roastExplanation === "string" ? item.roastExplanation.trim() : "";

    const hasValidOptions = options.length === 4 && options.every((opt) => opt.length > 0);
    const hasValidIndex = Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex <= 3;

    if (question && hasValidOptions && hasValidIndex && roastExplanation) {
      valid.push({
        question,
        options,
        correctIndex,
        roastExplanation
      });
    }
  }

  if (valid.length === 0) {
    throw new Error("Gemini returned 0 valid questions matching the required schema.");
  }

  return valid.slice(0, 15);
}

function extractGeminiJsonText(responseJson) {
  const parts = responseJson?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new Error("Gemini returned an empty response.");
  }
  const combined = parts
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  if (!combined) {
    throw new Error("Gemini response contained no text payload.");
  }
  return combined
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function shouldFallbackModel(status, errorMessage) {
  if (status === 404 || status === 400) {
    return true;
  }
  const lower = String(errorMessage || "").toLowerCase();
  return (
    lower.includes("not found") ||
    lower.includes("not supported") ||
    lower.includes("model") && lower.includes("unavailable")
  );
}

async function callGeminiForDeck(apiKey, parts) {
  let lastError = null;

  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.7
        }
      })
    });

    if (response.ok) {
      const data = await response.json();
      const jsonText = extractGeminiJsonText(data);
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        throw new Error("Failed to parse JSON from Gemini response.");
      }
      return { questions: validateQuestions(parsed), model };
    }

    let apiErrMsg = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) {
        apiErrMsg = errBody.error.message;
      }
    } catch {
      // Ignore JSON parse failure on error body
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error("Invalid Gemini API key. Check your key in the Dashboard tab.");
    }
    if (response.status === 429) {
      throw new Error("Gemini API rate limit exceeded. Wait a moment and try again.");
    }

    lastError = new Error(`Gemini (${model}): ${apiErrMsg}`);
    const hasNextModel = i < GEMINI_MODELS.length - 1;
    if (hasNextModel && shouldFallbackModel(response.status, apiErrMsg)) {
      continue;
    }
    throw lastError;
  }

  throw lastError || new Error("Failed to generate questions with Gemini.");
}

function setDeckFeedback(message, type) {
  const el = document.getElementById("deck-feedback");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.className = "deck-feedback";
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.className = `deck-feedback ${type || ""}`.trim();
}

function setGeneratingState(isLoading, customLabel) {
  const btn = document.getElementById("generate-deck-btn");
  const spinner = document.getElementById("generate-spinner");
  const btnText = document.getElementById("generate-btn-text");
  btn.disabled = isLoading;
  spinner.hidden = !isLoading;
  btnText.textContent = isLoading
    ? (customLabel || "Generating & Saving...")
    : "Generate & Save to MongoDB";
}

function setDbStatus(connected, label) {
  dbConnected = Boolean(connected);
  const pill = document.getElementById("db-status-pill");
  if (!pill) return;
  pill.classList.remove("connected", "offline");
  if (dbConnected) {
    pill.textContent = label || "MongoDB Connected";
    pill.classList.add("connected");
  } else {
    pill.textContent = label || "DB Offline (Local)";
    pill.classList.add("offline");
  }
}

function renderSavedDecksList(decks) {
  const listEl = document.getElementById("saved-decks-list");
  const countEl = document.getElementById("saved-decks-count");
  if (!listEl || !countEl) return;

  const items = Array.isArray(decks) ? decks : [];
  countEl.textContent = `${items.length} file${items.length === 1 ? "" : "s"}`;
  listEl.innerHTML = "";

  if (items.length === 0) {
    const empty = document.createElement("p");
    empty.className = "saved-decks-empty";
    empty.textContent = dbConnected
      ? "No files saved in MongoDB yet. Upload PDFs, TXT, MD, or notes below."
      : "Start server (npm start in server/) to sync persistent multi-file decks with MongoDB.";
    listEl.appendChild(empty);
    return;
  }

  for (const deck of items) {
    const row = document.createElement("div");
    row.className = "saved-deck-item" + (deck.enabled ? "" : " disabled");

    const info = document.createElement("div");
    info.className = "saved-deck-info";

    const nameEl = document.createElement("span");
    nameEl.className = "saved-deck-name";
    nameEl.textContent = deck.name;
    nameEl.title = deck.name;

    const metaEl = document.createElement("span");
    metaEl.className = "saved-deck-meta";
    const qCount = deck.questionCount ?? (Array.isArray(deck.questions) ? deck.questions.length : 0);
    const datePart = formatUpdatedAt(deck.createdAt).replace(/^Updated\s*/, "");
    metaEl.textContent = `${qCount} Qs${datePart ? " • " + datePart : ""}`;

    info.appendChild(nameEl);
    info.appendChild(metaEl);

    const controls = document.createElement("div");
    controls.className = "saved-deck-controls";

    const toggleLabel = document.createElement("label");
    toggleLabel.className = "switch mini";
    toggleLabel.title = deck.enabled ? "Disable deck in quiz pool" : "Enable deck in quiz pool";

    const toggleInput = document.createElement("input");
    toggleInput.type = "checkbox";
    toggleInput.checked = Boolean(deck.enabled);
    toggleInput.setAttribute("aria-label", `Toggle study deck ${deck.name}`);
    toggleInput.addEventListener("change", async () => {
      try {
        const res = await fetch(`${DB_API_BASE}/decks/${encodeURIComponent(deck.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: toggleInput.checked })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await syncDecksFromMongoDB();
      } catch (err) {
        toggleInput.checked = !toggleInput.checked;
        setDeckFeedback(`Failed to update "${deck.name}": ${err.message}`, "error");
      }
    });

    const slider = document.createElement("span");
    slider.className = "slider";
    toggleLabel.appendChild(toggleInput);
    toggleLabel.appendChild(slider);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "deck-del-btn";
    delBtn.title = `Delete "${deck.name}" from MongoDB`;
    delBtn.setAttribute("aria-label", `Delete ${deck.name}`);
    delBtn.textContent = "×";
    delBtn.addEventListener("click", async () => {
      try {
        const res = await fetch(`${DB_API_BASE}/decks/${encodeURIComponent(deck.id)}`, {
          method: "DELETE"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await syncDecksFromMongoDB();
        setDeckFeedback(`Deleted "${deck.name}" from MongoDB.`, "success");
      } catch (err) {
        setDeckFeedback(`Failed to delete "${deck.name}": ${err.message}`, "error");
      }
    });

    controls.appendChild(toggleLabel);
    controls.appendChild(delBtn);

    row.appendChild(info);
    row.appendChild(controls);
    listEl.appendChild(row);
  }
}

async function syncDecksFromMongoDB() {
  try {
    const res = await fetch(`${DB_API_BASE}/decks`, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "DB error");

    setDbStatus(true, "MongoDB Connected");
    savedDecks = Array.isArray(data.decks) ? data.decks : [];
    const activeQuestions = Array.isArray(data.activeQuestions) ? data.activeQuestions : [];
    const enabledCount = savedDecks.filter((d) => d.enabled).length;

    const meta = {
      sourceName:
        enabledCount > 0
          ? `${enabledCount} active file${enabledCount === 1 ? "" : "s"} (MongoDB)`
          : savedDecks.length > 0
            ? "All MongoDB decks paused"
            : "",
      updatedAt: savedDecks[0]?.createdAt || 0
    };

    await chrome.storage.local.set({
      studyDeck: activeQuestions,
      studyDeckMeta: meta
    });

    renderStudyDeck(activeQuestions, meta);
    renderSavedDecksList(savedDecks);
    const clearBtn = document.getElementById("clear-deck-btn");
    if (clearBtn) {
      clearBtn.disabled = savedDecks.length === 0 && activeQuestions.length === 0;
    }
    return true;
  } catch {
    setDbStatus(false, "DB Offline (Local)");
    renderSavedDecksList([]);
    return false;
  }
}

function updateSelectedFilesUI() {
  const listEl = document.getElementById("selected-files-list");
  const dropText = document.getElementById("file-drop-text");
  if (!listEl) return;

  listEl.innerHTML = "";
  if (selectedFiles.length === 0) {
    listEl.hidden = true;
    dropText.textContent = "Choose one or more PDF, TXT, or MD files";
    return;
  }

  listEl.hidden = false;
  dropText.textContent = `${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"} queued — click to add more`;

  selectedFiles.forEach((file, idx) => {
    const row = document.createElement("div");
    row.className = "selected-file-row";

    const nameEl = document.createElement("span");
    nameEl.className = "selected-file-name";
    nameEl.textContent = file.name;
    nameEl.title = file.name;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "ghost-btn";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => {
      selectedFiles.splice(idx, 1);
      updateSelectedFilesUI();
    });

    row.appendChild(nameEl);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
  });
}

async function persistDeckToMongoDB(name, fileType, model, questions) {
  const res = await fetch(`${DB_API_BASE}/decks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, fileType, model, questions })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.deck;
}

async function handleGenerateDeck() {
  setDeckFeedback("", "");

  const state = await loadState();
  const apiKey = state.geminiApiKey.trim();
  if (!apiKey) {
    setDeckFeedback(
      "Missing Gemini API key! Go to the Dashboard tab (Tab 1) to save your API key first.",
      "error"
    );
    return;
  }

  const notesInput = document.getElementById("deck-notes-input");
  const pastedNotes = notesInput.value.trim();

  if (selectedFiles.length === 0 && !pastedNotes) {
    setDeckFeedback(
      "Upload one or more .pdf, .txt, or .md files or paste some study notes first.",
      "error"
    );
    return;
  }

  // Build individual jobs so each uploaded file becomes its own persistent MongoDB deck
  const jobs = [];
  for (const file of selectedFiles) {
    if (isPdfFile(file)) {
      jobs.push({ kind: "pdf", file, name: file.name, fileType: "pdf" });
    } else if (isTextFile(file)) {
      const ext = file.name.toLowerCase().endsWith(".md") ? "md" : "txt";
      jobs.push({ kind: "text", file, name: file.name, fileType: ext });
    } else {
      setDeckFeedback(`Unsupported file "${file.name}". Use .pdf, .txt, or .md.`, "error");
      return;
    }
  }
  if (pastedNotes) {
    const firstLine = pastedNotes.split(/\r?\n/)[0].trim().slice(0, 42);
    jobs.push({
      kind: "notes",
      text: pastedNotes,
      name: firstLine ? `Notes: ${firstLine}` : "Pasted Notes",
      fileType: "notes"
    });
  }

  setGeneratingState(true, `Processing 1 / ${jobs.length}...`);

  let savedToDbCount = 0;
  let totalQuestionsAdded = 0;
  let lastModel = "";
  const localFallbackQuestions = [...(state.studyDeck || [])];

  try {
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      setGeneratingState(true, `Generating (${i + 1}/${jobs.length})...`);
      setDeckFeedback(`Sending "${job.name}" to Gemini (${i + 1}/${jobs.length})...`, "loading");

      const parts = [{ text: STUDY_DECK_PROMPT }];
      if (job.kind === "pdf") {
        const base64 = await readFileAsBase64(job.file);
        parts.push({
          inlineData: {
            mimeType: "application/pdf",
            data: base64
          }
        });
      } else if (job.kind === "text") {
        const fileText = (await readFileAsText(job.file)).trim();
        if (!fileText) {
          throw new Error(`The file "${job.name}" is empty.`);
        }
        parts.push({ text: `Study File (${job.name}):\n${fileText}` });
      } else {
        parts.push({ text: `Pasted Study Notes:\n${job.text}` });
      }

      const { questions, model } = await callGeminiForDeck(apiKey, parts);
      lastModel = model;
      totalQuestionsAdded += questions.length;

      try {
        await persistDeckToMongoDB(job.name, job.fileType, model, questions);
        savedToDbCount += 1;
      } catch {
        // Server offline fallback: append locally so generated questions aren't lost
        for (const q of questions) {
          localFallbackQuestions.push({ ...q, category: job.name });
        }
      }
    }

    // Clear queued inputs after successful generation
    selectedFiles = [];
    document.getElementById("deck-file-input").value = "";
    updateSelectedFilesUI();
    notesInput.value = "";

    if (savedToDbCount > 0) {
      await syncDecksFromMongoDB();
      setDeckFeedback(
        `Saved ${savedToDbCount} deck${savedToDbCount === 1 ? "" : "s"} (${totalQuestionsAdded} questions) to MongoDB (${lastModel}).`,
        "success"
      );
    } else {
      const meta = {
        sourceName: `${jobs.map((j) => j.name).join(", ")} (Local — DB Offline)`,
        updatedAt: Date.now()
      };
      await chrome.storage.local.set({
        studyDeck: localFallbackQuestions,
        studyDeckMeta: meta
      });
      renderStudyDeck(localFallbackQuestions, meta);
      setDeckFeedback(
        `Saved ${totalQuestionsAdded} questions locally. Start server (npm start in server/) to persist in MongoDB.`,
        "success"
      );
    }
  } catch (err) {
    setDeckFeedback(err?.message || "Failed to generate study deck.", "error");
  } finally {
    setGeneratingState(false);
  }
}

/* ==================== RECEIPT OF SHAME (OFFSCREEN CANVAS) ==================== */

function getShameVerdict(brainrotMinutes, questionsSolved, totalUnlocks, inspectAttempts) {
  if (inspectAttempts > 0) {
    return `DevTools tampering caught ${inspectAttempts}x. Trying to delete your own guardrails in Elements panel is peak junior-dev energy. Take the L and study.`;
  }
  if (brainrotMinutes >= 60) {
    return `${brainrotMinutes.toFixed(1)} min sacrificed to the feed. Your attention span just filed for Chapter 11 while prod is still on fire.`;
  }
  if (brainrotMinutes >= 20) {
    return `${brainrotMinutes.toFixed(1)} min of doomscrolling and ${totalUnlocks} unlock(s) today. At least you paid ${questionsSolved} tax question(s). Now close the tab.`;
  }
  if (questionsSolved > 0) {
    return `Kept brainrot to ${brainrotMinutes.toFixed(1)} min and solved ${questionsSolved} question(s). Grudging senior-engineer nod—almost employable.`;
  }
  return `0.0 min of brainrot logged today. Suspiciously disciplined—either you're locked in shipping code or you forgot to open Chrome.`;
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawSerratedReceiptPaper(ctx, x, y, width, height, toothWidth, toothHeight) {
  const teethCount = Math.floor(width / toothWidth);
  const actualToothW = width / teethCount;

  ctx.beginPath();
  ctx.moveTo(x, y + toothHeight);

  // Serrated top edge
  for (let i = 0; i < teethCount; i++) {
    const midX = x + i * actualToothW + actualToothW / 2;
    const endX = x + (i + 1) * actualToothW;
    ctx.lineTo(midX, y);
    ctx.lineTo(endX, y + toothHeight);
  }

  // Right edge
  ctx.lineTo(x + width, y + height - toothHeight);

  // Serrated bottom edge (right to left)
  for (let i = teethCount - 1; i >= 0; i--) {
    const midX = x + i * actualToothW + actualToothW / 2;
    const startX = x + i * actualToothW;
    ctx.lineTo(midX, y + height);
    ctx.lineTo(startX, y + height - toothHeight);
  }

  ctx.closePath();
}

function drawDashedDivider(ctx, leftX, rightX, y) {
  ctx.save();
  ctx.strokeStyle = "#71717a";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(leftX, y);
  ctx.lineTo(rightX, y);
  ctx.stroke();
  ctx.restore();
}

function drawDotLeaderRow(ctx, leftX, rightX, y, label, value, options = {}) {
  const font = options.bold
    ? 'bold 13px "Courier New", Consolas, monospace'
    : '13px "Courier New", Consolas, monospace';
  const color = options.color || "#18181b";

  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";

  ctx.textAlign = "left";
  ctx.fillText(label, leftX, y);

  ctx.textAlign = "right";
  ctx.fillText(value, rightX, y);

  const labelW = ctx.measureText(label).width;
  const valueW = ctx.measureText(value).width;
  const dotsStart = leftX + labelW + 8;
  const dotsEnd = rightX - valueW - 8;

  if (dotsEnd > dotsStart + 8) {
    ctx.fillStyle = options.color ? "rgba(185, 28, 28, 0.45)" : "#a1a1aa";
    ctx.textAlign = "left";
    const dotStep = 6;
    for (let dx = dotsStart; dx < dotsEnd; dx += dotStep) {
      ctx.fillText(".", dx, y);
    }
  }
  ctx.restore();
}

function drawVectorBarcode(ctx, centerX, topY, width, height, seedStr) {
  // Deterministic hash-based bar widths for realistic thermal barcode
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const startX = centerX - width / 2;
  const endX = centerX + width / 2;
  let x = startX;

  ctx.save();
  ctx.fillStyle = "#18181b";

  // Guard bars on left
  ctx.fillRect(x, topY, 2, height + 5);
  x += 4;
  ctx.fillRect(x, topY, 2, height + 5);
  x += 5;

  let step = 0;
  while (x < endX - 10) {
    hash = Math.imul(hash ^ (step + 0x9e3779b9), 2654435761) >>> 0;
    const barW = 1 + (hash % 4); // 1px to 4px
    const gapW = 1 + ((hash >>> 4) % 3); // 1px to 3px
    if (x + barW > endX - 10) break;
    ctx.fillRect(x, topY, barW, height);
    x += barW + gapW;
    step++;
  }

  // Guard bars on right
  ctx.fillRect(endX - 8, topY, 2, height + 5);
  ctx.fillRect(endX - 4, topY, 2, height + 5);
  ctx.restore();
}

/**
 * Renders the thermal-paper "Receipt of Shame" PNG on an offscreen 2x retina Canvas.
 */
function renderShameReceiptCanvas(stats) {
  const logicalW = 420;
  const logicalH = 640;
  const scale = 2;

  const canvas = document.createElement("canvas");
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;

  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  // Subtle dark outer frame
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Paper geometry
  const paperX = 18;
  const paperY = 16;
  const paperW = logicalW - paperX * 2;
  const paperH = logicalH - paperY * 2;
  const padX = paperX + 24;
  const rightX = paperX + paperW - 24;
  const centerX = logicalW / 2;

  // Draw thermal paper with drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  drawSerratedReceiptPaper(ctx, paperX, paperY, paperW, paperH, 12, 8);
  ctx.fillStyle = "#faf7f0";
  ctx.fill();
  ctx.restore();

  // Clip inside paper for subtle thermal grain
  ctx.save();
  drawSerratedReceiptPaper(ctx, paperX, paperY, paperW, paperH, 12, 8);
  ctx.clip();
  ctx.fillStyle = "rgba(24, 24, 27, 0.018)";
  for (let gy = paperY + 12; gy < paperY + paperH - 12; gy += 4) {
    ctx.fillRect(paperX, gy, paperW, 1);
  }
  ctx.restore();

  // Compute stats values
  const brainrotMinutes = (Number(stats.brainrotSeconds) || 0) / 60;
  const questionsSolved = Math.max(0, Number(stats.questionsSolved || 0));
  const totalUnlocks = getTotalDailyUnlocks(stats.dailyUnlocks);
  const inspectAttempts = Math.max(0, Number(stats.inspectAttempts || 0));
  const now = new Date();
  const timeStr = now.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  const dateStr = stats.date || getTodayKey();

  // Header
  ctx.fillStyle = "#18181b";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = 'bold 20px "Courier New", Consolas, monospace';
  ctx.fillText("*** BRAINROT TAX ***", centerX, 62);

  ctx.font = 'bold 12.5px "Courier New", Consolas, monospace';
  ctx.fillText("OFFICIAL RECEIPT OF SHAME", centerX, 86);

  ctx.fillStyle = "#52525b";
  ctx.font = '11px "Courier New", Consolas, monospace';
  ctx.fillText(`${dateStr}  •  ${timeStr}`, centerX, 108);
  ctx.fillText("TERM #MV3-042   CLERK: SR. ENG", centerX, 124);

  drawDashedDivider(ctx, padX, rightX, 144);

  // Line items
  let y = 172;
  const rowGap = 32;

  drawDotLeaderRow(
    ctx,
    padX,
    rightX,
    y,
    "BRAINROT MINUTES",
    `${brainrotMinutes.toFixed(1)} MIN`
  );
  y += rowGap;

  drawDotLeaderRow(ctx, padX, rightX, y, "QUESTIONS SOLVED", String(questionsSolved));
  y += rowGap;

  drawDotLeaderRow(ctx, padX, rightX, y, "DAILY UNLOCKS", String(totalUnlocks));
  y += rowGap;

  const inspectLabel = "INSPECT ATTEMPTS";
  const inspectValue = inspectAttempts > 0 ? `${inspectAttempts} [FLAGGED]` : "0";
  drawDotLeaderRow(ctx, padX, rightX, y, inspectLabel, inspectValue, {
    bold: inspectAttempts > 0,
    color: inspectAttempts > 0 ? "#b91c1c" : "#18181b"
  });

  drawDashedDivider(ctx, padX, rightX, 298);

  // Verdict Section
  ctx.fillStyle = "#18181b";
  ctx.textAlign = "center";
  ctx.font = 'bold 12.5px "Courier New", Consolas, monospace';
  ctx.fillText("— VERDICT —", centerX, 322);

  const verdict = getShameVerdict(
    brainrotMinutes,
    questionsSolved,
    totalUnlocks,
    inspectAttempts
  );
  ctx.font = '12px "Courier New", Consolas, monospace';
  ctx.fillStyle = inspectAttempts > 0 ? "#991b1b" : "#27272a";
  ctx.textAlign = "left";

  const wrapped = wrapCanvasText(ctx, verdict, rightX - padX);
  let verdictY = 348;
  for (const line of wrapped.slice(0, 6)) {
    ctx.fillText(line, padX, verdictY);
    verdictY += 19;
  }

  drawDashedDivider(ctx, padX, rightX, 474);

  // Vector Barcode
  const barcodeSeed = `${dateStr}|${Math.round(brainrotMinutes * 10)}|${questionsSolved}|${totalUnlocks}|${inspectAttempts}`;
  drawVectorBarcode(ctx, centerX, 492, 240, 56, barcodeSeed);

  const serialCode = `BT-${dateStr.replace(/-/g, "")}-${String(questionsSolved).padStart(2, "0")}${String(inspectAttempts).padStart(2, "0")}`;
  ctx.fillStyle = "#52525b";
  ctx.textAlign = "center";
  ctx.font = '10.5px "Courier New", Consolas, monospace';
  ctx.fillText(serialCode, centerX, 564);

  // Footer
  ctx.fillStyle = "#18181b";
  ctx.font = 'bold 12px "Courier New", Consolas, monospace';
  ctx.fillText("NO REFUNDS • CLOSE THE TAB", centerX, 592);

  return canvas;
}

function setReceiptFeedback(message, type) {
  const el = document.getElementById("receipt-feedback");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.className = "deck-feedback";
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.className = `deck-feedback ${type || ""}`.trim();
}

async function openShameReceipt() {
  const state = await loadState();
  lastReceiptCanvas = renderShameReceiptCanvas(state.stats);
  const previewImg = document.getElementById("receipt-preview-img");
  previewImg.src = lastReceiptCanvas.toDataURL("image/png");
  setReceiptFeedback("", "");
  document.getElementById("receipt-modal").hidden = false;
}

function closeShameReceipt() {
  document.getElementById("receipt-modal").hidden = true;
  setReceiptFeedback("", "");
}

function handleCopyReceipt() {
  if (!lastReceiptCanvas) return;
  setReceiptFeedback("Copying image to clipboard...", "loading");

  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    setReceiptFeedback(
      "Clipboard image copy is unavailable in this browser. Use Download PNG instead.",
      "error"
    );
    return;
  }

  lastReceiptCanvas.toBlob(async (blob) => {
    if (!blob) {
      setReceiptFeedback("Failed to render receipt PNG blob.", "error");
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setReceiptFeedback("Copied to clipboard!", "success");
    } catch (err) {
      setReceiptFeedback(
        `Clipboard permission denied (${err?.message || "blocked"}). Use Download PNG instead.`,
        "error"
      );
    }
  }, "image/png");
}

function handleDownloadReceipt() {
  if (!lastReceiptCanvas) return;
  const dateKey = cachedState?.stats?.date || getTodayKey();
  const link = document.createElement("a");
  link.download = `brainrot-shame-receipt-${dateKey}.png`;
  link.href = lastReceiptCanvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  link.remove();
  setReceiptFeedback(`Downloaded brainrot-shame-receipt-${dateKey}.png`, "success");
}

/* ==================== INITIALIZATION ==================== */

async function init() {
  const state = await loadState();
  renderStats(state.stats);
  renderBreakStatus(state.breakState);
  renderStudyModeControls(state.studyMode, state.studyTopic, state.evaluatedVideos);
  renderSites(state.enabledSites, state.unlockUntil);
  renderStudyDeck(state.studyDeck, state.studyDeckMeta);

  // Tab navigation
  document.getElementById("tab-btn-dashboard").addEventListener("click", () => {
    switchTab("dashboard");
  });
  document.getElementById("tab-btn-deck").addEventListener("click", () => {
    switchTab("deck");
  });

  // YouTube Study Mode controls (Tab 1)
  const studyModeToggle = document.getElementById("study-mode-toggle");
  const studyTopicInput = document.getElementById("study-topic-input");
  const saveTopicBtn = document.getElementById("save-topic-btn");
  const clearVideoCacheBtn = document.getElementById("clear-video-cache-btn");
  const studyModeFeedback = document.getElementById("study-mode-feedback");

  const showStudyModeFeedback = (msg) => {
    if (!studyModeFeedback) return;
    studyModeFeedback.hidden = false;
    studyModeFeedback.textContent = msg;
    studyModeFeedback.classList.add("success");
    setTimeout(() => {
      studyModeFeedback.hidden = true;
      studyModeFeedback.classList.remove("success");
    }, 2400);
  };

  studyModeToggle.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ studyMode: studyModeToggle.checked });
      showStudyModeFeedback(
        studyModeToggle.checked
          ? "Study Mode ON — YouTube lectures matching your topic are allowed."
          : "Study Mode OFF — standard YouTube gatekeeper active."
      );
    } catch (_) {
      showStudyModeFeedback("Could not save Study Mode setting.");
    }
  });

  const saveStudyTopic = async () => {
    const trimmed = studyTopicInput.value.trim() || "Operating Systems, DSA, System Design";
    studyTopicInput.value = trimmed;
    try {
      await chrome.storage.local.set({ studyTopic: trimmed });
      showStudyModeFeedback(`Study topic saved: "${trimmed}"`);
    } catch (_) {
      showStudyModeFeedback("Could not save study topic.");
    }
  };

  saveTopicBtn.addEventListener("click", saveStudyTopic);
  studyTopicInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveStudyTopic();
    }
  });

  clearVideoCacheBtn.addEventListener("click", async () => {
    try {
      await chrome.storage.local.set({ evaluatedVideos: {} });
      renderStudyModeControls(studyModeToggle.checked, studyTopicInput.value.trim(), {});
      showStudyModeFeedback("Cleared cached YouTube video verdicts.");
    } catch (_) {
      showStudyModeFeedback("Could not clear video cache.");
    }
  });

  // AI Break Negotiator modal controls (Tab 1)
  document.getElementById("open-break-btn").addEventListener("click", openBreakModal);
  document.getElementById("break-close-btn").addEventListener("click", closeBreakModal);
  document.getElementById("popup-break-submit").addEventListener("click", handlePopupBreakSubmit);
  document.getElementById("break-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      closeBreakModal();
    }
  });

  // Receipt of Shame controls (Tab 1)
  document.getElementById("print-receipt-btn").addEventListener("click", openShameReceipt);
  document.getElementById("receipt-close-btn").addEventListener("click", closeShameReceipt);
  document.getElementById("receipt-copy-btn").addEventListener("click", handleCopyReceipt);
  document.getElementById("receipt-download-btn").addEventListener("click", handleDownloadReceipt);
  document.getElementById("receipt-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      closeShameReceipt();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!document.getElementById("receipt-modal").hidden) {
        closeShameReceipt();
      } else if (!document.getElementById("break-modal").hidden) {
        closeBreakModal();
      }
    }
  });

  // API key controls (Tab 1)
  const keyInput = document.getElementById("api-key-input");
  const toggleBtn = document.getElementById("toggle-key-vis");
  const saveBtn = document.getElementById("save-key-btn");
  const feedbackEl = document.getElementById("key-feedback");

  keyInput.value = state.geminiApiKey;
  renderApiKeyStatus(state.geminiApiKey);

  toggleBtn.addEventListener("click", () => {
    const isPassword = keyInput.type === "password";
    keyInput.type = isPassword ? "text" : "password";
    toggleBtn.textContent = isPassword ? "Hide" : "Show";
  });

  const saveApiKey = async () => {
    const trimmed = keyInput.value.trim();
    await chrome.storage.local.set({ geminiApiKey: trimmed });
    renderApiKeyStatus(trimmed);
    feedbackEl.textContent = trimmed
      ? "Gemini API key saved locally! Mode B & Study Deck ready."
      : "API key cleared. Mode B & Study Deck require a key.";
    feedbackEl.classList.add("success");
    setTimeout(() => {
      feedbackEl.classList.remove("success");
    }, 2500);
  };

  saveBtn.addEventListener("click", saveApiKey);
  keyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveApiKey();
    }
  });

  // Study Deck controls (Tab 2)
  const fileInput = document.getElementById("deck-file-input");
  const clearDeckBtn = document.getElementById("clear-deck-btn");
  const generateBtn = document.getElementById("generate-deck-btn");

  fileInput.addEventListener("change", () => {
    const picked = Array.from(fileInput.files || []);
    for (const f of picked) {
      const exists = selectedFiles.some((existing) => existing.name === f.name && existing.size === f.size);
      if (!exists) {
        selectedFiles.push(f);
      }
    }
    fileInput.value = "";
    updateSelectedFilesUI();
    setDeckFeedback("", "");
  });

  clearDeckBtn.addEventListener("click", async () => {
    try {
      if (dbConnected) {
        await fetch(`${DB_API_BASE}/decks`, { method: "DELETE" });
      }
    } catch {
      // ignore if DB went offline
    }
    savedDecks = [];
    const emptyMeta = { sourceName: "", updatedAt: 0 };
    await chrome.storage.local.set({
      studyDeck: [],
      studyDeckMeta: emptyMeta
    });
    renderStudyDeck([], emptyMeta);
    renderSavedDecksList([]);
    setDeckFeedback("All custom study decks cleared. Reverted to built-in CS questions.", "success");
  });

  generateBtn.addEventListener("click", handleGenerateDeck);

  // Sync persistent multi-file Study Decks from MongoDB on popup open
  syncDecksFromMongoDB();

  // Live refresh via chrome.storage.onChanged
  chrome.storage.onChanged.addListener(async (_changes, area) => {
    if (area !== "local") return;
    try {
      const updated = await loadState();
      renderStats(updated.stats);
      renderBreakStatus(updated.breakState);
      renderStudyModeControls(updated.studyMode, updated.studyTopic, updated.evaluatedVideos);
      renderSites(updated.enabledSites, updated.unlockUntil);
      renderApiKeyStatus(updated.geminiApiKey);
      renderStudyDeck(updated.studyDeck, updated.studyDeckMeta);
      if (keyInput && document.activeElement !== keyInput) {
        keyInput.value = updated.geminiApiKey;
      }
    } catch (_) {
      // Ignore transient storage refresh errors while popup is closing
    }
  });

  // Tick active unlock countdowns every second while popup is open
  countdownTimer = setInterval(updateSiteCountdowns, 1000);
  window.addEventListener("unload", () => {
    if (countdownTimer) clearInterval(countdownTimer);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  init().catch(() => {});
});
