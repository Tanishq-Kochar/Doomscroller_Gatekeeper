// Brainrot Tax — Popup Dashboard Script

const SITES = [
  { key: "youtube.com", label: "YouTube" },
  { key: "instagram.com", label: "Instagram" },
  { key: "reddit.com", label: "Reddit" },
  { key: "x.com", label: "X (Twitter)" }
];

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

async function loadState() {
  const stored = await chrome.storage.local.get([
    "enabledSites",
    "unlockUntil",
    "stats",
    "geminiApiKey"
  ]);

  const enabledSites = {};
  const unlockUntil = {};
  for (const s of SITES) {
    enabledSites[s.key] = stored.enabledSites?.[s.key] ?? true;
    unlockUntil[s.key] = Number(stored.unlockUntil?.[s.key] || 0);
  }

  const today = getTodayKey();
  const stats = stored.stats && stored.stats.date === today
    ? stored.stats
    : { date: today, brainrotSeconds: 0, questionsSolved: 0 };

  const geminiApiKey = typeof stored.geminiApiKey === "string" ? stored.geminiApiKey : "";

  return { enabledSites, unlockUntil, stats, geminiApiKey };
}

function renderStats(stats) {
  document.getElementById("stat-minutes").textContent = formatMinutes(stats.brainrotSeconds);
  document.getElementById("stat-solved").textContent = String(stats.questionsSolved || 0);
  document.getElementById("today-date").textContent = stats.date;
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

async function init() {
  const state = await loadState();
  renderStats(state.stats);
  renderSites(state.enabledSites, state.unlockUntil);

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

  saveBtn.addEventListener("click", async () => {
    const trimmed = keyInput.value.trim();
    await chrome.storage.local.set({ geminiApiKey: trimmed });
    renderApiKeyStatus(trimmed);
    feedbackEl.textContent = trimmed
      ? "Gemini API key saved locally! Mode B is ready."
      : "API key cleared. Mode B disabled until a key is added.";
    feedbackEl.classList.add("success");
    setTimeout(() => {
      feedbackEl.classList.remove("success");
    }, 2500);
  });

  // Live refresh if stats or unlocks change while popup is open
  chrome.storage.onChanged.addListener(async (_changes, area) => {
    if (area !== "local") return;
    const updated = await loadState();
    renderStats(updated.stats);
    renderSites(updated.enabledSites, updated.unlockUntil);
  });
}

document.addEventListener("DOMContentLoaded", init);
