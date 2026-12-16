// Brainrot Tax — Manifest V3 Background Service Worker

const TRACKED_SITES = [
  "youtube.com",
  "instagram.com",
  "reddit.com",
  "x.com"
];

const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite"
];

const MAX_BREAKS_PER_DAY = 2;
const MIN_BREAK_MINUTES = 5;
const MAX_BREAK_MINUTES = 25;
const BREAK_COOLDOWN_MS = 45 * 60 * 1000; // 45 minutes
const BREAK_REJECT_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
const BREAK_ALARM_NAME = "brainrot_active_break_end";
const MAX_EVALUATED_VIDEOS = 200;
const DEFAULT_STUDY_TOPIC = "Operating Systems, DSA, System Design";

const DISTRACTING_URL_PATTERNS = [
  "*://*.youtube.com/*",
  "*://*.instagram.com/*",
  "*://*.reddit.com/*",
  "*://*.x.com/*"
];

let storageQueue = Promise.resolve();

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function createDefaultDailyUnlocks() {
  const dailyUnlocks = {};
  for (const site of TRACKED_SITES) {
    dailyUnlocks[site] = 0;
  }
  return dailyUnlocks;
}

/**
 * Computes Progressive Tax Inflation tier for the upcoming unlock on a site.
 * Tier 1: 1q/10m, Tier 2: 2q/5m, Tier 3+: 3q/3m.
 */
function getInflationTier(unlocksSoFar) {
  const count = Math.max(0, Math.floor(Number(unlocksSoFar) || 0));
  if (count === 0) {
    return { unlockNumber: 1, requiredQuestions: 1, durationMinutes: 10 };
  }
  if (count === 1) {
    return { unlockNumber: 2, requiredQuestions: 2, durationMinutes: 5 };
  }
  return { unlockNumber: count + 1, requiredQuestions: 3, durationMinutes: 3 };
}

function getDefaultState() {
  const enabledSites = {};
  const unlockUntil = {};
  for (const site of TRACKED_SITES) {
    enabledSites[site] = true;
    unlockUntil[site] = 0;
  }
  return {
    enabledSites,
    stats: {
      date: getTodayKey(),
      brainrotSeconds: 0,
      questionsSolved: 0,
      inspectAttempts: 0,
      dailyUnlocks: createDefaultDailyUnlocks()
    },
    inspectAttempts: 0,
    unlockUntil,
    geminiApiKey: "",
    studyDeck: [],
    studyDeckMeta: {
      sourceName: "",
      updatedAt: 0
    },
    breakState: {
      activeBreakUntil: null,
      cooldownUntil: null,
      rejectLockoutUntil: null,
      breaksUsedToday: 0,
      lastBreakDate: getTodayKey()
    },
    studyMode: false,
    studyTopic: DEFAULT_STUDY_TOPIC,
    evaluatedVideos: {}
  };
}

/**
 * Normalizes breakState for midnight rollover and expired timers so expired
 * active breaks cleanly transition into their 45-minute cooldown.
 */
function normalizeBreakState(rawBreakState, today, now) {
  const raw = rawBreakState && typeof rawBreakState === "object" ? rawBreakState : {};
  let changed = !rawBreakState || typeof rawBreakState !== "object";

  let lastBreakDate = typeof raw.lastBreakDate === "string" ? raw.lastBreakDate : today;
  let breaksUsedToday = Math.max(0, Math.floor(Number(raw.breaksUsedToday) || 0));

  if (lastBreakDate !== today) {
    breaksUsedToday = 0;
    lastBreakDate = today;
    changed = true;
  }

  let activeBreakUntil =
    typeof raw.activeBreakUntil === "number" && Number.isFinite(raw.activeBreakUntil)
      ? raw.activeBreakUntil
      : null;
  let cooldownUntil =
    typeof raw.cooldownUntil === "number" && Number.isFinite(raw.cooldownUntil)
      ? raw.cooldownUntil
      : null;
  let rejectLockoutUntil =
    typeof raw.rejectLockoutUntil === "number" && Number.isFinite(raw.rejectLockoutUntil)
      ? raw.rejectLockoutUntil
      : null;

  // If an active break expired while the SW was asleep, transition cleanly to cooldown
  if (activeBreakUntil !== null && activeBreakUntil <= now) {
    const computedCooldown = activeBreakUntil + BREAK_COOLDOWN_MS;
    if (computedCooldown > now) {
      cooldownUntil = Math.max(cooldownUntil || 0, computedCooldown);
    }
    activeBreakUntil = null;
    changed = true;
  }

  if (cooldownUntil !== null && cooldownUntil <= now) {
    cooldownUntil = null;
    changed = true;
  }

  if (rejectLockoutUntil !== null && rejectLockoutUntil <= now) {
    rejectLockoutUntil = null;
    changed = true;
  }

  return {
    breakState: {
      activeBreakUntil,
      cooldownUntil,
      rejectLockoutUntil,
      breaksUsedToday,
      lastBreakDate
    },
    changed
  };
}

async function readState() {
  const defaults = getDefaultState();
  let stored = {};
  try {
    stored = (await chrome.storage.local.get([
      "enabledSites",
      "stats",
      "inspectAttempts",
      "unlockUntil",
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

  const enabledSites = { ...defaults.enabledSites, ...(stored.enabledSites || {}) };
  const unlockUntil = { ...defaults.unlockUntil, ...(stored.unlockUntil || {}) };

  const today = getTodayKey();
  let stats = stored.stats;
  let statsReset = false;
  if (!stats || typeof stats !== "object" || stats.date !== today) {
    stats = {
      date: today,
      brainrotSeconds: 0,
      questionsSolved: 0,
      inspectAttempts: 0,
      dailyUnlocks: createDefaultDailyUnlocks()
    };
    statsReset = true;
  } else {
    const rawDailyUnlocks =
      stats.dailyUnlocks && typeof stats.dailyUnlocks === "object"
        ? stats.dailyUnlocks
        : {};
    const dailyUnlocks = createDefaultDailyUnlocks();
    for (const site of TRACKED_SITES) {
      dailyUnlocks[site] = Math.max(0, Math.floor(Number(rawDailyUnlocks[site]) || 0));
    }

    const inspectAttempts = Math.max(
      0,
      Math.floor(
        Number(
          stats.inspectAttempts !== undefined
            ? stats.inspectAttempts
            : stored.inspectAttempts
        ) || 0
      )
    );

    stats = {
      date: today,
      brainrotSeconds: Number(stats.brainrotSeconds) || 0,
      questionsSolved: Number(stats.questionsSolved) || 0,
      inspectAttempts,
      dailyUnlocks
    };
  }

  const geminiApiKey = typeof stored.geminiApiKey === "string" ? stored.geminiApiKey.trim() : "";
  const studyDeck = Array.isArray(stored.studyDeck) ? stored.studyDeck : [];
  const studyDeckMeta = stored.studyDeckMeta && typeof stored.studyDeckMeta === "object"
    ? {
      sourceName: String(stored.studyDeckMeta.sourceName || ""),
      updatedAt: Number(stored.studyDeckMeta.updatedAt) || 0
    }
    : defaults.studyDeckMeta;

  const { breakState, changed: breakStateChanged } = normalizeBreakState(
    stored.breakState,
    today,
    Date.now()
  );

  const studyMode = Boolean(stored.studyMode);
  const studyTopic =
    typeof stored.studyTopic === "string" && stored.studyTopic.trim()
      ? stored.studyTopic.trim()
      : DEFAULT_STUDY_TOPIC;
  const evaluatedVideos =
    stored.evaluatedVideos && typeof stored.evaluatedVideos === "object" && !Array.isArray(stored.evaluatedVideos)
      ? stored.evaluatedVideos
      : {};

  return {
    enabledSites,
    stats,
    inspectAttempts: stats.inspectAttempts,
    unlockUntil,
    geminiApiKey,
    studyDeck,
    studyDeckMeta,
    breakState,
    studyMode,
    studyTopic,
    evaluatedVideos,
    _statsReset: statsReset,
    _breakStateChanged: breakStateChanged
  };
}

/**
 * Serializes read-modify-write chrome.storage.local operations across tabs.
 */
function enqueueStorageOp(fn) {
  const next = storageQueue.then(fn, fn);
  storageQueue = next.catch(() => { });
  return next;
}

async function broadcastBreakEnded(breakState) {
  try {
    const tabs = await chrome.tabs.query({ url: DISTRACTING_URL_PATTERNS });
    await Promise.allSettled(
      tabs.map((tab) =>
        tab.id !== undefined
          ? chrome.tabs.sendMessage(tab.id, { type: "BREAK_ENDED", breakState })
          : Promise.resolve()
      )
    );
  } catch (_) {
    // Ignore tab query/messaging errors
  }
}

async function reconcileBreakAlarm() {
  await enqueueStorageOp(async () => {
    const state = await readState();
    if (state._breakStateChanged || state._statsReset) {
      try {
        await chrome.storage.local.set({
          stats: state.stats,
          inspectAttempts: state.stats.inspectAttempts,
          breakState: state.breakState
        });
      } catch (_) {
        // Ignore transient storage write errors during SW startup
      }
    }
    try {
      if (state.breakState.activeBreakUntil && state.breakState.activeBreakUntil > Date.now()) {
        await chrome.alarms.create(BREAK_ALARM_NAME, {
          when: state.breakState.activeBreakUntil
        });
      } else {
        await chrome.alarms.clear(BREAK_ALARM_NAME);
      }
    } catch (_) {
      // Ignore transient chrome.alarms errors during SW lifecycle transitions
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  enqueueStorageOp(async () => {
    const state = await readState();
    await chrome.storage.local.set({
      enabledSites: state.enabledSites,
      stats: state.stats,
      inspectAttempts: state.stats.inspectAttempts,
      unlockUntil: state.unlockUntil,
      geminiApiKey: state.geminiApiKey,
      studyDeck: state.studyDeck,
      studyDeckMeta: state.studyDeckMeta,
      breakState: state.breakState,
      studyMode: state.studyMode,
      studyTopic: state.studyTopic,
      evaluatedVideos: state.evaluatedVideos
    });
  })
    .then(reconcileBreakAlarm)
    .catch(() => { });
});

chrome.runtime.onStartup.addListener(() => {
  reconcileBreakAlarm().catch(() => { });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm || alarm.name !== BREAK_ALARM_NAME) return;
  enqueueStorageOp(async () => {
    const state = await readState();
    const now = Date.now();
    // Always enforce the 45-minute cooldown when a break expires
    state.breakState.activeBreakUntil = null;
    state.breakState.cooldownUntil = now + BREAK_COOLDOWN_MS;
    await chrome.storage.local.set({ breakState: state.breakState });
    return state.breakState;
  })
    .then((updatedBreakState) => broadcastBreakEnded(updatedBreakState))
    .catch(() => { });
});

async function callGeminiModel(model, apiKey, systemInstruction, userPrompt) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemInstruction }]
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }]
        }
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errData = await response.json();
      if (errData?.error?.message) {
        detail = errData.error.message;
      }
    } catch (_) {
      // ignore JSON parse errors
    }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

  if (!rawText.trim()) {
    throw new Error("Empty response from Gemini API.");
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error("Could not parse Gemini verdict.");
    }
    try {
      parsed = JSON.parse(match[0]);
    } catch (_2) {
      throw new Error("Could not parse Gemini verdict.");
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Could not parse Gemini verdict.");
  }

  const approved = Boolean(parsed.approved);
  const verdict = typeof parsed.verdict === "string" && parsed.verdict.trim()
    ? parsed.verdict.trim()
    : approved
      ? "Fine. Enjoy your temporary pass. Don't make me regret this."
      : "Weak excuse. Back to the CS quiz with you.";

  return { approved, verdict };
}

async function callGeminiBreakModel(model, apiKey, systemInstruction, userPrompt) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemInstruction }]
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }]
        }
      ],
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 512,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errData = await response.json();
      if (errData?.error?.message) {
        detail = errData.error.message;
      }
    } catch (_) { }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!rawText.trim()) {
    throw new Error("Empty response from Gemini API.");
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error("Could not parse Gemini break decision.");
    }
    try {
      parsed = JSON.parse(match[0]);
    } catch (_2) {
      throw new Error("Could not parse Gemini break decision.");
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Could not parse Gemini break decision.");
  }

  const approved = Boolean(parsed.approved);
  const rawGranted = Number(parsed.grantedMinutes);
  const grantedMinutes = approved
    ? Math.min(Math.max(Math.round(Number.isFinite(rawGranted) ? rawGranted : MIN_BREAK_MINUTES), MIN_BREAK_MINUTES), MAX_BREAK_MINUTES)
    : 0;
  const verdict =
    typeof parsed.verdict === "string" && parsed.verdict.trim()
      ? parsed.verdict.trim()
      : approved
        ? `Break granted for ${grantedMinutes} minutes. Don't waste it.`
        : "Denied. Earn your break first, then try again in 5 minutes.";

  return { approved, grantedMinutes, verdict };
}

async function callGeminiBreakNegotiator(apiKey, payload) {
  const systemInstruction = [
    "You are 'Brainrot Tax', a strict but fair productivity coach evaluating a user's request for a timed break on distracting sites.",
    "Consider their reason, requested minutes, and today's stats (brainrotMinutes, questionsSolved, breaksUsedToday).",
    "Rules:",
    "1. Reject lazy, vague, or zero-effort excuses (e.g., 'bored', 'just because', 'idk', 'want to scroll').",
    "2. If their reason is reasonable (e.g., finished a task, lunch/coffee break, decompressing after studying), you may approve—but grant FEWER minutes than requested if brainrotMinutes is already high (>= 20) or questionsSolved is 0.",
    "3. grantedMinutes must be an integer between 5 and 25 when approved (and 0 when rejected).",
    "4. Respond ONLY with valid JSON matching this exact schema: {\"approved\": boolean, \"grantedMinutes\": number, \"verdict\": string}.",
    "5. Keep 'verdict' to 1-2 punchy, sarcastic-but-fair sentences (under 220 characters)."
  ].join(" ");

  const userPrompt = [
    `Site: ${payload.site}`,
    `Requested minutes: ${payload.requestedMinutes}`,
    `User's reason: "${payload.reason}"`,
    `Today's stats -> brainrotMinutes: ${payload.brainrotMinutes}, questionsSolved: ${payload.questionsSolved}, breaksUsedToday: ${payload.breaksUsedToday}/${MAX_BREAKS_PER_DAY}`
  ].join("\n");

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i += 1) {
    const model = GEMINI_MODELS[i];
    try {
      return await callGeminiBreakModel(model, apiKey, systemInstruction, userPrompt);
    } catch (err) {
      lastError = err;
      const status = err && typeof err.status === "number" ? err.status : 0;
      const detail = err && err.message ? err.message : "";
      const isApiKeyError = /api[\s_-]*key/i.test(detail);
      const canFallback =
        (status === 404 || status === 400) &&
        !isApiKeyError &&
        i < GEMINI_MODELS.length - 1;
      if (canFallback) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("Gemini break negotiation failed.");
}

async function callGeminiVideoClassifierModel(model, apiKey, systemInstruction, userPrompt) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemInstruction }]
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 300,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errData = await response.json();
      if (errData?.error?.message) {
        detail = errData.error.message;
      }
    } catch (_) { }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!rawText.trim()) {
    throw new Error("Empty response from Gemini API.");
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error("Could not parse Gemini video classification.");
    }
    try {
      parsed = JSON.parse(match[0]);
    } catch (_2) {
      throw new Error("Could not parse Gemini video classification.");
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Could not parse Gemini video classification.");
  }

  const isLecture = Boolean(parsed.isLecture);
  const rawConf = Number(parsed.confidence);
  const confidence = Number.isFinite(rawConf) ? Math.min(Math.max(rawConf, 0), 1) : 0.75;
  const reason =
    typeof parsed.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 180)
      : isLecture
        ? "Educational content matching your study topic."
        : "Looks like entertainment rather than study material.";

  return { isLecture, confidence, reason };
}

async function classifyYouTubeVideoWithGemini(apiKey, payload) {
  const systemInstruction = [
    "You are 'Brainrot Tax Watchdog', a strict academic focus classifier for YouTube videos.",
    "Approve (isLecture: true) ONLY if the video is genuinely educational, a lecture, tutorial, coding walkthrough, technical deep-dive, or directly relevant to the user's Current Study Topic.",
    "Reject (isLecture: false) gaming, vlogs, memes, movie clips, music, podcasts/drama, reaction videos, sports highlights, or clickbait entertainment.",
    "Respond ONLY with valid JSON matching this exact schema: {\"isLecture\": boolean, \"confidence\": number, \"reason\": string}.",
    "confidence must be a number between 0 and 1. Keep reason to 1 concise sentence (under 140 characters)."
  ].join(" ");

  const userPrompt = [
    `Current Study Topic: ${payload.studyTopic}`,
    `Video Title: ${payload.videoTitle}`,
    `Channel Name: ${payload.channelName}`,
    `Description Snippet: ${payload.descriptionSnippet || "(no description)"}`
  ].join("\n");

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i += 1) {
    const model = GEMINI_MODELS[i];
    try {
      return await callGeminiVideoClassifierModel(model, apiKey, systemInstruction, userPrompt);
    } catch (err) {
      lastError = err;
      const status = err && typeof err.status === "number" ? err.status : 0;
      const detail = err && err.message ? err.message : "";
      const isApiKeyError = /api[\s_-]*key/i.test(detail);
      const canFallback =
        (status === 404 || status === 400) &&
        !isApiKeyError &&
        i < GEMINI_MODELS.length - 1;
      if (canFallback) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("Gemini video classification failed.");
}

/**
 * Enforces a FIFO cap of MAX_EVALUATED_VIDEOS (200) on the local video cache.
 */
function capEvaluatedVideosFifo(cacheObj) {
  const keys = Object.keys(cacheObj);
  if (keys.length <= MAX_EVALUATED_VIDEOS) {
    return cacheObj;
  }
  // Evict oldest entries first (FIFO)
  const excess = keys.length - MAX_EVALUATED_VIDEOS;
  const trimmed = {};
  for (let i = excess; i < keys.length; i += 1) {
    trimmed[keys[i]] = cacheObj[keys[i]];
  }
  return trimmed;
}

async function callGeminiExcuseJudge(apiKey, site, excuse, durationMinutes) {
  const passMinutes = Number(durationMinutes) || 10;
  const systemInstruction = [
    "You are 'Brainrot Tax', a brutally sarcastic, sleep-deprived Senior Software Engineer reviewing a developer's excuse to visit a distracting website.",
    "Decide if their excuse is genuinely productive, specific, and time-sensitive (e.g., watching a specific CS lecture/tutorial, looking up a real bug fix, doing actual work research) OR if it is lazy procrastination, vague, or obvious brainrot.",
    "Be strict: vague excuses like 'studying', 'checking something', 'taking a quick break', 'bored', or 'just 5 minutes' MUST be rejected.",
    "Respond ONLY with valid JSON matching this exact schema: {\"approved\": boolean, \"verdict\": string}.",
    `Keep 'verdict' to 1-3 punchy, witty, sarcastic sentences (under 240 characters). If approved, sound reluctantly impressed and mention their ${passMinutes}-minute pass. If rejected, roast them ruthlessly and tell them to enjoy the CS quiz.`
  ].join(" ");

  const userPrompt = `Site requested: ${site}\nUser's excuse: "${excuse}"`;

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i += 1) {
    const model = GEMINI_MODELS[i];
    try {
      return await callGeminiModel(model, apiKey, systemInstruction, userPrompt);
    } catch (err) {
      lastError = err;
      const status = err && typeof err.status === "number" ? err.status : 0;
      const detail = err && err.message ? err.message : "";
      const isApiKeyError = /api[\s_-]*key/i.test(detail);
      const canFallback =
        (status === 404 || status === 400) &&
        !isApiKeyError &&
        i < GEMINI_MODELS.length - 1;
      if (canFallback) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("Gemini request failed.");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === "GET_SITE_STATE") {
    enqueueStorageOp(async () => {
      const state = await readState();
      if (state._statsReset || state._breakStateChanged) {
        await chrome.storage.local.set({
          stats: state.stats,
          inspectAttempts: state.stats.inspectAttempts,
          breakState: state.breakState
        });
      }
      const site = message.site;
      const unlocksSoFar = Number(state.stats.dailyUnlocks[site] || 0);
      const tier = getInflationTier(unlocksSoFar);
      return {
        ok: true,
        enabled: Boolean(state.enabledSites[site]),
        unlockUntil: Number(state.unlockUntil[site] || 0),
        hasApiKey: Boolean(state.geminiApiKey),
        stats: state.stats,
        inspectAttempts: state.stats.inspectAttempts,
        dailyUnlocks: unlocksSoFar,
        unlockNumber: tier.unlockNumber,
        requiredQuestions: tier.requiredQuestions,
        durationMinutes: tier.durationMinutes,
        breakState: state.breakState,
        studyMode: state.studyMode,
        studyTopic: state.studyTopic
      };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "ADD_ACTIVE_SECONDS") {
    const delta = Math.max(0, Math.min(300, Math.round(Number(message.seconds) || 0)));

    enqueueStorageOp(async () => {
      const state = await readState();
      if (delta > 0) {
        state.stats.brainrotSeconds += delta;
        await chrome.storage.local.set({
          stats: state.stats,
          inspectAttempts: state.stats.inspectAttempts
        });
      } else if (state._statsReset) {
        await chrome.storage.local.set({
          stats: state.stats,
          inspectAttempts: state.stats.inspectAttempts
        });
      }
      return { ok: true, stats: state.stats };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "RECORD_INSPECT_ATTEMPT") {
    enqueueStorageOp(async () => {
      const state = await readState();
      state.stats.inspectAttempts += 1;
      await chrome.storage.local.set({
        stats: state.stats,
        inspectAttempts: state.stats.inspectAttempts
      });
      return {
        ok: true,
        inspectAttempts: state.stats.inspectAttempts,
        stats: state.stats
      };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "RECORD_QUESTION_SOLVED") {
    enqueueStorageOp(async () => {
      const state = await readState();
      state.stats.questionsSolved += 1;
      await chrome.storage.local.set({
        stats: state.stats,
        inspectAttempts: state.stats.inspectAttempts
      });
      return { ok: true, stats: state.stats };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "RECORD_UNLOCK" || message.type === "RECORD_QUIZ_PASS") {
    const site = message.site;
    const isLegacyQuizPass = message.type === "RECORD_QUIZ_PASS";

    enqueueStorageOp(async () => {
      const state = await readState();
      if (isLegacyQuizPass) {
        state.stats.questionsSolved += 1;
      }
      const unlocksSoFar = Number(state.stats.dailyUnlocks[site] || 0);
      const tier = getInflationTier(unlocksSoFar);
      const unlockUntil = Date.now() + tier.durationMinutes * 60 * 1000;
      if (TRACKED_SITES.includes(site)) {
        state.unlockUntil[site] = unlockUntil;
        state.stats.dailyUnlocks[site] = unlocksSoFar + 1;
      }
      await chrome.storage.local.set({
        stats: state.stats,
        inspectAttempts: state.stats.inspectAttempts,
        unlockUntil: state.unlockUntil
      });
      return {
        ok: true,
        unlockUntil,
        durationMinutes: tier.durationMinutes,
        dailyUnlocks: TRACKED_SITES.includes(site) ? state.stats.dailyUnlocks[site] : unlocksSoFar,
        stats: state.stats
      };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "JUDGE_EXCUSE") {
    const site = message.site;
    const excuse = String(message.excuse || "").trim();

    (async () => {
      const state = await readState();
      if (!state.geminiApiKey) {
        return { ok: false, noKey: true, error: "No Gemini API key configured." };
      }
      if (excuse.length < 4) {
        return {
          ok: true,
          approved: false,
          verdict: "That's not even a sentence. Put some effort into your procrastination — or just solve the CS quiz.",
          unlockUntil: 0,
          durationMinutes: 0
        };
      }

      const previewTier = getInflationTier(state.stats.dailyUnlocks[site] || 0);
      const result = await callGeminiExcuseJudge(
        state.geminiApiKey,
        site,
        excuse,
        previewTier.durationMinutes
      );

      let unlockUntil = 0;
      let durationMinutes = 0;
      let dailyUnlocks = Number(state.stats.dailyUnlocks[site] || 0);
      let latestStats = state.stats;

      if (result.approved && TRACKED_SITES.includes(site)) {
        const applied = await enqueueStorageOp(async () => {
          const latest = await readState();
          const unlocksSoFar = Number(latest.stats.dailyUnlocks[site] || 0);
          const tier = getInflationTier(unlocksSoFar);
          const until = Date.now() + tier.durationMinutes * 60 * 1000;
          latest.unlockUntil[site] = until;
          latest.stats.dailyUnlocks[site] = unlocksSoFar + 1;
          await chrome.storage.local.set({
            stats: latest.stats,
            inspectAttempts: latest.stats.inspectAttempts,
            unlockUntil: latest.unlockUntil
          });
          return {
            unlockUntil: until,
            durationMinutes: tier.durationMinutes,
            dailyUnlocks: latest.stats.dailyUnlocks[site],
            stats: latest.stats
          };
        });
        unlockUntil = applied.unlockUntil;
        durationMinutes = applied.durationMinutes;
        dailyUnlocks = applied.dailyUnlocks;
        latestStats = applied.stats;
      }

      return {
        ok: true,
        approved: result.approved,
        verdict: result.verdict,
        unlockUntil,
        durationMinutes,
        dailyUnlocks,
        stats: latestStats
      };
    })()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message || "Gemini request failed." }));
    return true;
  }

  if (message.type === "NEGOTIATE_BREAK") {
    const site = String(message.site || "unknown");
    const reason = String(message.reason || "").trim();
    const requestedMinutes = Math.min(Math.max(Math.round(Number(message.requestedMinutes) || 15), 5), 60);

    (async () => {
      const state = await readState();
      const now = Date.now();
      const bs = state.breakState;

      if (bs.activeBreakUntil && bs.activeBreakUntil > now) {
        return { ok: false, error: "A break is already active.", breakState: bs };
      }
      if (bs.cooldownUntil && bs.cooldownUntil > now) {
        return { ok: false, inCooldown: true, error: "You are still in break cooldown.", breakState: bs };
      }
      if (bs.rejectLockoutUntil && bs.rejectLockoutUntil > now) {
        return { ok: false, inRejectLockout: true, error: "Break requests are locked for 5 minutes after a rejection.", breakState: bs };
      }
      if (bs.breaksUsedToday >= MAX_BREAKS_PER_DAY) {
        return { ok: false, limitReached: true, error: "Daily limit of 2 AI-negotiated breaks reached.", breakState: bs };
      }
      if (!state.geminiApiKey) {
        return { ok: false, noKey: true, error: "No Gemini API key configured." };
      }
      if (reason.length < 4) {
        const updatedReject = await enqueueStorageOp(async () => {
          const latest = await readState();
          latest.breakState.rejectLockoutUntil = Date.now() + BREAK_REJECT_LOCKOUT_MS;
          await chrome.storage.local.set({ breakState: latest.breakState });
          return latest.breakState;
        });
        return {
          ok: true,
          approved: false,
          grantedMinutes: 0,
          verdict: "Four characters isn't a reason. Break tab locked for 5 minutes—go solve a question.",
          breakState: updatedReject
        };
      }

      const brainrotMinutes = Number(((state.stats.brainrotSeconds || 0) / 60).toFixed(1));
      const aiResult = await callGeminiBreakNegotiator(state.geminiApiKey, {
        site,
        reason,
        requestedMinutes,
        brainrotMinutes,
        questionsSolved: Number(state.stats.questionsSolved || 0),
        breaksUsedToday: bs.breaksUsedToday
      });

      if (aiResult.approved) {
        // Hard deterministic clamp: always between 5 and 25 minutes
        const clampedMinutes = Math.min(
          Math.max(Math.round(Number(aiResult.grantedMinutes) || MIN_BREAK_MINUTES), MIN_BREAK_MINUTES),
          MAX_BREAK_MINUTES
        );

        const updatedBreakState = await enqueueStorageOp(async () => {
          const latest = await readState();
          if (latest.breakState.breaksUsedToday >= MAX_BREAKS_PER_DAY) {
            return null;
          }
          const activeUntil = Date.now() + clampedMinutes * 60 * 1000;
          latest.breakState = {
            activeBreakUntil: activeUntil,
            cooldownUntil: null,
            rejectLockoutUntil: null,
            breaksUsedToday: latest.breakState.breaksUsedToday + 1,
            lastBreakDate: getTodayKey()
          };
          await chrome.storage.local.set({ breakState: latest.breakState });
          await chrome.alarms.create(BREAK_ALARM_NAME, { when: activeUntil });
          return latest.breakState;
        });

        if (!updatedBreakState) {
          return {
            ok: false,
            limitReached: true,
            error: "Daily limit of 2 AI-negotiated breaks reached."
          };
        }

        return {
          ok: true,
          approved: true,
          grantedMinutes: clampedMinutes,
          verdict: aiResult.verdict,
          breakState: updatedBreakState
        };
      } else {
        // Rejected: lock Request Break tab for 5 minutes
        const updatedReject = await enqueueStorageOp(async () => {
          const latest = await readState();
          latest.breakState.rejectLockoutUntil = Date.now() + BREAK_REJECT_LOCKOUT_MS;
          await chrome.storage.local.set({ breakState: latest.breakState });
          return latest.breakState;
        });

        return {
          ok: true,
          approved: false,
          grantedMinutes: 0,
          verdict: aiResult.verdict,
          breakState: updatedReject
        };
      }
    })()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message || "Break negotiation failed." }));
    return true;
  }

  if (message.type === "CLASSIFY_YOUTUBE_VIDEO") {
    const videoId = String(message.videoId || "").trim();
    const videoTitle = String(message.videoTitle || "").trim().slice(0, 200);
    const channelName = String(message.channelName || "Unknown Channel").trim().slice(0, 120);
    const descriptionSnippet = String(message.descriptionSnippet || "").trim().slice(0, 250);

    (async () => {
      if (!videoId || !videoTitle) {
        return { ok: false, error: "Missing YouTube video metadata." };
      }

      const state = await readState();
      const topic = state.studyTopic || DEFAULT_STUDY_TOPIC;
      const cacheKey = `${videoId}_${topic.toLowerCase().trim()}`;

      // 1. Check local cache first
      const cached = state.evaluatedVideos[cacheKey];
      if (cached && (cached.verdict === "approved" || cached.verdict === "blocked")) {
        return {
          ok: true,
          cached: true,
          verdict: cached.verdict,
          isLecture: cached.verdict === "approved",
          confidence: Number(cached.confidence || 1),
          reason: String(cached.reason || ""),
          studyTopic: topic
        };
      }

      // 2. Require Gemini API key for uncached videos
      if (!state.geminiApiKey) {
        return {
          ok: false,
          noKey: true,
          error: "No Gemini API key configured.",
          studyTopic: topic
        };
      }

      // 3. Classify via Gemini
      const result = await classifyYouTubeVideoWithGemini(state.geminiApiKey, {
        studyTopic: topic,
        videoTitle,
        channelName,
        descriptionSnippet
      });

      const verdict = result.isLecture ? "approved" : "blocked";

      // 4. Persist to evaluatedVideos with FIFO 200-entry cap
      await enqueueStorageOp(async () => {
        const latest = await readState();
        const nextCache = { ...latest.evaluatedVideos };
        delete nextCache[cacheKey];
        nextCache[cacheKey] = {
          verdict,
          isLecture: result.isLecture,
          confidence: result.confidence,
          reason: result.reason,
          title: videoTitle,
          evaluatedAt: Date.now()
        };
        const capped = capEvaluatedVideosFifo(nextCache);
        await chrome.storage.local.set({ evaluatedVideos: capped });
      });

      return {
        ok: true,
        cached: false,
        verdict,
        isLecture: result.isLecture,
        confidence: result.confidence,
        reason: result.reason,
        studyTopic: topic
      };
    })()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message || "Video classification failed." }));
    return true;
  }

  if (message.type === "CLOSE_CURRENT_TAB") {
    const tabId = _sender?.tab?.id;
    if (typeof tabId === "number") {
      chrome.tabs.remove(tabId)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    sendResponse({ ok: false, error: "No tab ID available." });
    return false;
  }

  return false;
});
