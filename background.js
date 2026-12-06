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
    }
  };
}

async function readState() {
  const defaults = getDefaultState();
  const stored = await chrome.storage.local.get([
    "enabledSites",
    "stats",
    "inspectAttempts",
    "unlockUntil",
    "geminiApiKey",
    "studyDeck",
    "studyDeckMeta"
  ]);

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

  return {
    enabledSites,
    stats,
    inspectAttempts: stats.inspectAttempts,
    unlockUntil,
    geminiApiKey,
    studyDeck,
    studyDeckMeta,
    _statsReset: statsReset
  };
}

function enqueueStorageOp(fn) {
  const next = storageQueue.then(fn, fn);
  storageQueue = next.catch(() => {});
  return next;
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
      studyDeckMeta: state.studyDeckMeta
    });
  });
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
    parsed = JSON.parse(match[0]);
  }

  const approved = Boolean(parsed.approved);
  const verdict = typeof parsed.verdict === "string" && parsed.verdict.trim()
    ? parsed.verdict.trim()
    : approved
      ? "Fine. Enjoy your temporary pass. Don't make me regret this."
      : "Weak excuse. Back to the CS quiz with you.";

  return { approved, verdict };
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
      if (state._statsReset) {
        await chrome.storage.local.set({
          stats: state.stats,
          inspectAttempts: state.stats.inspectAttempts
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
        durationMinutes: tier.durationMinutes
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

  return false;
});
