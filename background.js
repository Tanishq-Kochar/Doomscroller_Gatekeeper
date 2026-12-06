// Brainrot Tax — Manifest V3 Background Service Worker

const TRACKED_SITES = [
  "youtube.com",
  "instagram.com",
  "reddit.com",
  "x.com"
];

const UNLOCK_DURATION_MS = 10 * 60 * 1000; // 10 minutes
const GEMINI_MODEL = "gemini-3.5-flash-lite";

let storageQueue = Promise.resolve();

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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
    unlockUntil,
    stats: {
      date: getTodayKey(),
      brainrotSeconds: 0,
      questionsSolved: 0
    },
    geminiApiKey: ""
  };
}

async function readState() {
  const defaults = getDefaultState();
  const stored = await chrome.storage.local.get([
    "enabledSites",
    "unlockUntil",
    "stats",
    "geminiApiKey"
  ]);

  const enabledSites = { ...defaults.enabledSites, ...(stored.enabledSites || {}) };
  const unlockUntil = { ...defaults.unlockUntil, ...(stored.unlockUntil || {}) };
  let stats = stored.stats || defaults.stats;

  const today = getTodayKey();
  if (!stats || stats.date !== today) {
    stats = {
      date: today,
      brainrotSeconds: 0,
      questionsSolved: 0
    };
  }

  const geminiApiKey = typeof stored.geminiApiKey === "string" ? stored.geminiApiKey.trim() : "";

  return { enabledSites, unlockUntil, stats, geminiApiKey };
}

function enqueueStorageOp(fn) {
  const next = storageQueue.then(fn, fn);
  storageQueue = next.catch(() => {});
  return next;
}

chrome.runtime.onInstalled.addListener(() => {
  enqueueStorageOp(async () => {
    const state = await readState();
    await chrome.storage.local.set(state);
  });
});

async function callGeminiExcuseJudge(apiKey, site, excuse) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemInstruction = [
    "You are 'Brainrot Tax', a brutally sarcastic, sleep-deprived Principal Software Engineer reviewing a developer's excuse to visit a distracting website.",
    "Decide if their excuse is genuinely productive, specific, and time-sensitive (e.g., watching a specific CS lecture/tutorial, looking up a real bug fix, doing actual work research) OR if it is lazy procrastination, vague, or obvious brainrot.",
    "Be strict: vague excuses like 'studying', 'checking something', 'taking a quick break', 'bored', or 'just 5 minutes' MUST be rejected.",
    "Respond ONLY with valid JSON matching this exact schema: {\"approved\": boolean, \"verdict\": string}.",
    "Keep 'verdict' to 1-3 punchy, witty, sarcastic sentences (under 240 characters). If approved, sound reluctantly impressed and mention their 10-minute pass. If rejected, roast them ruthlessly and tell them to enjoy the CS quiz."
  ].join(" ");

  const userPrompt = `Site requested: ${site}\nUser's excuse: "${excuse}"`;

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
        maxOutputTokens: 200,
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
    throw new Error(detail);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

  if (!rawText.trim()) {
    throw new Error("Empty response from Gemini API.");
  }

  // Strip optional markdown code fences just in case
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    // Fallback regex extraction if model wrapped JSON with extra text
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
      ? "Fine. Ten minutes. Don't make me regret this."
      : "Weak excuse. Back to the CS quiz with you.";

  return { approved, verdict };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === "GET_SITE_STATE") {
    enqueueStorageOp(async () => {
      const state = await readState();
      const site = message.site;
      return {
        ok: true,
        enabled: Boolean(state.enabledSites[site]),
        unlockUntil: Number(state.unlockUntil[site] || 0),
        hasApiKey: Boolean(state.geminiApiKey),
        stats: state.stats
      };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "ADD_ACTIVE_SECONDS") {
    const delta = Math.max(0, Math.min(300, Math.round(Number(message.seconds) || 0)));
    if (delta === 0) {
      sendResponse({ ok: true });
      return false;
    }

    enqueueStorageOp(async () => {
      const state = await readState();
      state.stats.brainrotSeconds += delta;
      await chrome.storage.local.set({ stats: state.stats });
      return { ok: true, stats: state.stats };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "RECORD_QUIZ_PASS") {
    const site = message.site;
    enqueueStorageOp(async () => {
      const state = await readState();
      state.stats.questionsSolved += 1;
      const unlockUntil = Date.now() + UNLOCK_DURATION_MS;
      if (TRACKED_SITES.includes(site)) {
        state.unlockUntil[site] = unlockUntil;
      }
      await chrome.storage.local.set({
        stats: state.stats,
        unlockUntil: state.unlockUntil
      });
      return { ok: true, unlockUntil, stats: state.stats };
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
          verdict: "That's not even a sentence. Put some effort into your procrastination — or just solve the CS quiz."
        };
      }

      const result = await callGeminiExcuseJudge(state.geminiApiKey, site, excuse);
      let unlockUntil = 0;

      if (result.approved && TRACKED_SITES.includes(site)) {
        unlockUntil = await enqueueStorageOp(async () => {
          const latest = await readState();
          const until = Date.now() + UNLOCK_DURATION_MS;
          latest.unlockUntil[site] = until;
          await chrome.storage.local.set({ unlockUntil: latest.unlockUntil });
          return until;
        });
      }

      return {
        ok: true,
        approved: result.approved,
        verdict: result.verdict,
        unlockUntil
      };
    })()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message || "Gemini request failed." }));
    return true;
  }

  return false;
});
