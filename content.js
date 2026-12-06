// Brainrot Tax — Content Script (Time Tracker + Un-closable Glassmorphism Gatekeeper)

(() => {
  if (window.__BRAINROT_TAX_INITIALIZED__) return;
  window.__BRAINROT_TAX_INITIALIZED__ = true;

  const TRACKED_SITES = ["youtube.com", "instagram.com", "reddit.com", "x.com"];
  const GRACE_SECONDS = 60;
  const FLUSH_INTERVAL_SECONDS = 10;

  function detectTrackedSite(hostname) {
    const clean = hostname.toLowerCase().replace(/^www\./, "");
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

  // Overlay state
  let isOverlayOpen = false;
  let overlayHost = null;
  let shadowRoot = null;
  let activeMode = "quiz"; // "quiz" | "excuse"
  let excuseRejectedThisCycle = false;
  let roastBannerText = "";
  let usedQuestionIds = new Set();
  let currentQuestion = null;
  let quizLocked = false;
  let mediaPauseInterval = null;
  let domObserver = null;
  let prevHtmlOverflow = "";
  let prevBodyOverflow = "";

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
        // ignore cross-origin or detached media errors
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

  function handleWindowKeydown(e) {
    if (!isOverlayOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    // Allow typing inside our Shadow DOM (textarea / buttons)
    if (e.target === overlayHost) return;
    // Block host-page shortcuts (Space, k, j, l, arrows, etc.)
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function handleScrollBlock(e) {
    if (!isOverlayOpen) return;
    // Allow scrolling inside our modal card
    if (e.target === overlayHost) return;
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
    window.addEventListener("keydown", handleWindowKeydown, true);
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
    window.removeEventListener("keydown", handleWindowKeydown, true);
    window.removeEventListener("wheel", handleScrollBlock, true);
    window.removeEventListener("touchmove", handleScrollBlock, true);

    if (mediaPauseInterval) {
      clearInterval(mediaPauseInterval);
      mediaPauseInterval = null;
    }
  }

  function pickNextQuestion() {
    const bank = Array.isArray(window.BRAINROT_QUESTIONS) ? window.BRAINROT_QUESTIONS : [];
    if (bank.length === 0) return null;

    let pool = bank.filter((q) => !usedQuestionIds.has(q.id));
    if (pool.length === 0) {
      usedQuestionIds.clear();
      pool = bank;
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    usedQuestionIds.add(chosen.id);
    return chosen;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getOverlayStyles() {
    return `
      :host {
        all: initial;
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483647 !important;
        display: block !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif !important;
      }

      * {
        box-sizing: border-box;
      }

      .bt-backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background:
          radial-gradient(circle at 20% 20%, rgba(99, 102, 241, 0.28), transparent 45%),
          radial-gradient(circle at 80% 80%, rgba(236, 72, 153, 0.22), transparent 45%),
          rgba(7, 10, 20, 0.78);
        backdrop-filter: blur(22px) saturate(160%);
        -webkit-backdrop-filter: blur(22px) saturate(160%);
        animation: btFadeIn 0.28s ease-out;
      }

      @keyframes btFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      @keyframes btPopIn {
        from { opacity: 0; transform: translateY(14px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      @keyframes btShake {
        0%, 100% { transform: translateX(0); }
        20% { transform: translateX(-7px); }
        40% { transform: translateX(7px); }
        60% { transform: translateX(-5px); }
        80% { transform: translateX(5px); }
      }

      .bt-card {
        width: 100%;
        max-width: 580px;
        max-height: 90vh;
        overflow-y: auto;
        background: rgba(17, 21, 37, 0.86);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 22px;
        box-shadow:
          0 28px 80px rgba(0, 0, 0, 0.6),
          inset 0 1px 0 rgba(255, 255, 255, 0.12);
        color: #f8fafc;
        padding: 26px 28px;
        animation: btPopIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      }

      .bt-card.bt-shake {
        animation: btShake 0.38s ease-in-out;
      }

      .bt-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 18px;
      }

      .bt-brand {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .bt-logo {
        width: 40px;
        height: 40px;
        flex-shrink: 0;
        border-radius: 11px;
        box-shadow: 0 6px 20px rgba(99, 102, 241, 0.4);
      }

      .bt-title {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        letter-spacing: -0.02em;
        color: #ffffff;
      }

      .bt-subtitle {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: #94a3b8;
      }

      .bt-site-pill {
        font-size: 12px;
        font-weight: 600;
        color: #c7d2fe;
        background: rgba(99, 102, 241, 0.18);
        border: 1px solid rgba(129, 140, 248, 0.32);
        padding: 5px 11px;
        border-radius: 999px;
        white-space: nowrap;
      }

      .bt-tabs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        padding: 5px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 14px;
        margin-bottom: 18px;
      }

      .bt-tab {
        appearance: none;
        border: none;
        background: transparent;
        color: #94a3b8;
        font-size: 13.5px;
        font-weight: 600;
        padding: 10px 12px;
        border-radius: 10px;
        cursor: pointer;
        transition: all 0.18s ease;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
      }

      .bt-tab:hover:not(:disabled) {
        color: #e2e8f0;
        background: rgba(255, 255, 255, 0.06);
      }

      .bt-tab.active {
        background: linear-gradient(135deg, #6366f1, #8b5cf6);
        color: #ffffff;
        box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);
      }

      .bt-tab:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      .bt-roast-banner {
        margin-bottom: 16px;
        padding: 12px 14px;
        border-radius: 12px;
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(248, 113, 113, 0.35);
        color: #fecaca;
        font-size: 13px;
        line-height: 1.5;
      }

      .bt-roast-banner strong {
        display: block;
        color: #fca5a5;
        font-size: 11.5px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        margin-bottom: 4px;
      }

      .bt-cat-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
      }

      .bt-cat-badge {
        font-size: 11.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #a5b4fc;
        background: rgba(99, 102, 241, 0.16);
        border: 1px solid rgba(129, 140, 248, 0.25);
        padding: 4px 10px;
        border-radius: 999px;
      }

      .bt-reward-hint {
        font-size: 12px;
        color: #94a3b8;
      }

      .bt-prompt {
        font-size: 15.5px;
        font-weight: 500;
        line-height: 1.55;
        color: #f1f5f9;
        margin: 0 0 14px;
      }

      .bt-code {
        margin: 0 0 16px;
        padding: 13px 15px;
        border-radius: 12px;
        background: rgba(2, 6, 23, 0.78);
        border: 1px solid rgba(148, 163, 184, 0.2);
        color: #e2e8f0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 13px;
        line-height: 1.55;
        overflow-x: auto;
        white-space: pre;
      }

      .bt-options {
        display: flex;
        flex-direction: column;
        gap: 9px;
      }

      .bt-option {
        appearance: none;
        width: 100%;
        text-align: left;
        display: flex;
        align-items: flex-start;
        gap: 11px;
        padding: 12px 14px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.11);
        color: #e2e8f0;
        font-size: 14px;
        line-height: 1.45;
        cursor: pointer;
        transition: all 0.16s ease;
      }

      .bt-option:hover:not(:disabled) {
        background: rgba(99, 102, 241, 0.16);
        border-color: rgba(129, 140, 248, 0.5);
        transform: translateY(-1px);
      }

      .bt-option:disabled {
        cursor: default;
      }

      .bt-option.correct {
        background: rgba(16, 185, 129, 0.18);
        border-color: rgba(52, 211, 153, 0.65);
        color: #d1fae5;
      }

      .bt-option.wrong {
        background: rgba(239, 68, 68, 0.18);
        border-color: rgba(248, 113, 113, 0.65);
        color: #fee2e2;
      }

      .bt-opt-key {
        width: 22px;
        height: 22px;
        flex-shrink: 0;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.09);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 700;
        color: #cbd5e1;
        margin-top: 1px;
      }

      .bt-feedback {
        margin-top: 14px;
        padding: 13px 15px;
        border-radius: 12px;
        font-size: 13.5px;
        line-height: 1.5;
      }

      .bt-feedback.success {
        background: rgba(16, 185, 129, 0.15);
        border: 1px solid rgba(52, 211, 153, 0.4);
        color: #a7f3d0;
      }

      .bt-feedback.error {
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(248, 113, 113, 0.35);
        color: #fecaca;
      }

      .bt-feedback.info {
        background: rgba(99, 102, 241, 0.15);
        border: 1px solid rgba(129, 140, 248, 0.35);
        color: #c7d2fe;
      }

      .bt-btn {
        appearance: none;
        border: none;
        border-radius: 11px;
        padding: 11px 18px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.18s ease;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .bt-btn-primary {
        background: linear-gradient(135deg, #6366f1, #8b5cf6);
        color: #ffffff;
        box-shadow: 0 6px 20px rgba(99, 102, 241, 0.35);
      }

      .bt-btn-primary:hover:not(:disabled) {
        filter: brightness(1.08);
        transform: translateY(-1px);
      }

      .bt-btn-primary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
        transform: none;
      }

      .bt-btn-secondary {
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.15);
        color: #e2e8f0;
      }

      .bt-btn-secondary:hover {
        background: rgba(255, 255, 255, 0.14);
      }

      .bt-actions {
        margin-top: 14px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
      }

      .bt-textarea {
        width: 100%;
        min-height: 112px;
        resize: vertical;
        padding: 13px 14px;
        border-radius: 12px;
        background: rgba(2, 6, 23, 0.65);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #f8fafc;
        font-family: inherit;
        font-size: 14px;
        line-height: 1.5;
        outline: none;
        transition: border-color 0.18s ease, box-shadow 0.18s ease;
      }

      .bt-textarea:focus {
        border-color: #818cf8;
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.25);
      }

      .bt-textarea::placeholder {
        color: #64748b;
      }

      .bt-excuse-meta {
        margin-top: 8px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        color: #94a3b8;
      }

      .bt-spinner {
        width: 15px;
        height: 15px;
        border: 2px solid rgba(255, 255, 255, 0.35);
        border-top-color: #ffffff;
        border-radius: 50%;
        animation: btSpin 0.7s linear infinite;
      }

      @keyframes btSpin {
        to { transform: rotate(360deg); }
      }

      .bt-footer-note {
        margin-top: 18px;
        padding-top: 12px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        font-size: 11.5px;
        color: #64748b;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
    `;
  }

  function renderOverlay() {
    if (!shadowRoot) return;

    const roastBannerHtml = roastBannerText
      ? `<div class="bt-roast-banner">
           <strong>Senior Engineer Verdict — Rejected</strong>
           ${escapeHtml(roastBannerText)}
         </div>`
      : "";

    let bodyHtml = "";

    if (activeMode === "quiz") {
      if (!currentQuestion) {
        currentQuestion = pickNextQuestion();
      }
      const q = currentQuestion;
      const letters = ["A", "B", "C", "D"];
      const codeHtml = q.code ? `<pre class="bt-code">${escapeHtml(q.code)}</pre>` : "";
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
          <span class="bt-cat-badge">${escapeHtml(q.category)}</span>
          <span class="bt-reward-hint">Solve to unlock for 10 min</span>
        </div>
        <p class="bt-prompt">${escapeHtml(q.prompt)}</p>
        ${codeHtml}
        <div class="bt-options">${optionsHtml}</div>
        <div id="bt-quiz-feedback"></div>
      `;
    } else {
      // Mode B: AI Excuse Judge
      if (!hasApiKey) {
        bodyHtml = `
          <div class="bt-feedback info">
            <strong>Gemini API Key Not Set</strong><br/>
            Click the <b>Brainrot Tax</b> extension icon in your Chrome toolbar to add a Gemini API key and unlock the sarcastic AI Excuse Judge.
          </div>
          <div class="bt-actions">
            <button id="bt-switch-quiz" class="bt-btn bt-btn-primary" type="button">
              Switch to Quick CS Quiz
            </button>
          </div>
        `;
      } else {
        bodyHtml = `
          <p class="bt-prompt">
            Convince a sleep-deprived Principal Engineer why you <em>actually</em> need <b>${escapeHtml(CURRENT_SITE)}</b> right now.
          </p>
          <textarea
            id="bt-excuse-input"
            class="bt-textarea"
            maxlength="400"
            placeholder="Example: Watching MIT 6.824 Lecture 4 on Raft consensus for my distributed systems assignment..."
          ></textarea>
          <div class="bt-excuse-meta">
            <span>Weak excuses get roasted &amp; force the CS quiz.</span>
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
    }

    shadowRoot.innerHTML = `
      <style>${getOverlayStyles()}</style>
      <div class="bt-backdrop" role="dialog" aria-modal="true" aria-label="Brainrot Tax Gatekeeper">
        <div class="bt-card" id="bt-card">
          <div class="bt-header">
            <div class="bt-brand">
              <svg class="bt-logo" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="btBg" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#6366F1"/>
                    <stop offset="55%" stop-color="#8B5CF6"/>
                    <stop offset="100%" stop-color="#EC4899"/>
                  </linearGradient>
                </defs>
                <rect x="0" y="0" width="128" height="128" rx="28" fill="url(#btBg)"/>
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

          <div class="bt-tabs">
            <button
              id="bt-tab-quiz"
              class="bt-tab ${activeMode === "quiz" ? "active" : ""}"
              type="button"
            >
              Mode A: CS Quiz
            </button>
            <button
              id="bt-tab-excuse"
              class="bt-tab ${activeMode === "excuse" ? "active" : ""}"
              type="button"
              ${excuseRejectedThisCycle ? "disabled" : ""}
              title="${excuseRejectedThisCycle ? "Excuse rejected — solve the CS quiz!" : "Plead your case to Gemini"}"
            >
              Mode B: AI Judge${excuseRejectedThisCycle ? " (Locked)" : ""}
            </button>
          </div>

          <div class="bt-body">${bodyHtml}</div>

          <div class="bt-footer-note">
            <span>Overlay cannot be dismissed without passing.</span>
            <span>Pass = 10 min unlock</span>
          </div>
        </div>
      </div>
    `;

    bindOverlayEvents();
  }

  function triggerShake() {
    const card = shadowRoot?.getElementById("bt-card");
    if (!card) return;
    card.classList.remove("bt-shake");
    void card.offsetWidth;
    card.classList.add("bt-shake");
  }

  function bindOverlayEvents() {
    if (!shadowRoot) return;

    const tabQuiz = shadowRoot.getElementById("bt-tab-quiz");
    const tabExcuse = shadowRoot.getElementById("bt-tab-excuse");

    if (tabQuiz) {
      tabQuiz.addEventListener("click", () => {
        if (activeMode === "quiz") return;
        activeMode = "quiz";
        quizLocked = false;
        renderOverlay();
      });
    }

    if (tabExcuse) {
      tabExcuse.addEventListener("click", () => {
        if (excuseRejectedThisCycle || activeMode === "excuse") return;
        activeMode = "excuse";
        renderOverlay();
      });
    }

    if (activeMode === "quiz") {
      const optionBtns = shadowRoot.querySelectorAll(".bt-option");
      const feedbackEl = shadowRoot.getElementById("bt-quiz-feedback");

      optionBtns.forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (quizLocked || !currentQuestion) return;
          quizLocked = true;

          const chosenIdx = Number(btn.dataset.idx);
          const isCorrect = chosenIdx === currentQuestion.answerIndex;

          optionBtns.forEach((b) => {
            b.disabled = true;
            const bIdx = Number(b.dataset.idx);
            if (bIdx === currentQuestion.answerIndex) {
              b.classList.add("correct");
            } else if (bIdx === chosenIdx && !isCorrect) {
              b.classList.add("wrong");
            }
          });

          if (isCorrect) {
            feedbackEl.innerHTML = `
              <div class="bt-feedback success">
                <strong>Correct! Tax paid.</strong><br/>
                ${escapeHtml(currentQuestion.explanation)}<br/>
                <em>Unlocking ${escapeHtml(CURRENT_SITE)} for 10 minutes...</em>
              </div>
            `;

            const res = await safeSendMessage({
              type: "RECORD_QUIZ_PASS",
              site: CURRENT_SITE
            });
            unlockUntil = res?.unlockUntil || Date.now() + 10 * 60 * 1000;
            wasUnlocked = true;

            setTimeout(() => {
              hideOverlay();
            }, 1300);
          } else {
            triggerShake();
            feedbackEl.innerHTML = `
              <div class="bt-feedback error">
                <strong>Not quite.</strong> ${escapeHtml(currentQuestion.explanation)}
              </div>
              <div class="bt-actions">
                <button id="bt-next-question" class="bt-btn bt-btn-primary" type="button">
                  Try Another Question →
                </button>
              </div>
            `;
            const nextBtn = shadowRoot.getElementById("bt-next-question");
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
    } else {
      const switchBtn = shadowRoot.getElementById("bt-switch-quiz");
      if (switchBtn) {
        switchBtn.addEventListener("click", () => {
          activeMode = "quiz";
          quizLocked = false;
          renderOverlay();
        });
      }

      const textarea = shadowRoot.getElementById("bt-excuse-input");
      const charCount = shadowRoot.getElementById("bt-char-count");
      const submitBtn = shadowRoot.getElementById("bt-submit-excuse");
      const feedbackEl = shadowRoot.getElementById("bt-excuse-feedback");

      if (textarea && charCount) {
        textarea.addEventListener("input", () => {
          charCount.textContent = `${textarea.value.length} / 400`;
        });
        textarea.addEventListener("keydown", (e) => {
          // Ctrl+Enter / Cmd+Enter submits
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && submitBtn && !submitBtn.disabled) {
            e.preventDefault();
            submitBtn.click();
          }
        });
      }

      if (submitBtn && textarea && feedbackEl) {
        submitBtn.addEventListener("click", async () => {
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
            unlockUntil = res.unlockUntil || Date.now() + 10 * 60 * 1000;
            wasUnlocked = true;
            feedbackEl.innerHTML = `
              <div class="bt-feedback success">
                <strong>Approved (10-Minute Pass):</strong><br/>
                ${escapeHtml(res.verdict)}
              </div>
            `;
            submitBtn.textContent = "Unlocked!";
            setTimeout(() => {
              hideOverlay();
            }, 2100);
          } else {
            // Rejected: roast them and force Mode A
            excuseRejectedThisCycle = true;
            roastBannerText = res.verdict || "Weak excuse. Back to the CS quiz.";
            activeMode = "quiz";
            currentQuestion = pickNextQuestion();
            quizLocked = false;
            renderOverlay();
            triggerShake();
          }
        });
      }
    }
  }

  function ensureOverlayMounted() {
    if (!isOverlayOpen || !overlayHost) return;
    if (!document.documentElement.contains(overlayHost)) {
      document.documentElement.appendChild(overlayHost);
    }
  }

  function showOverlay() {
    if (isOverlayOpen || !siteEnabled) return;
    isOverlayOpen = true;
    excuseRejectedThisCycle = false;
    roastBannerText = "";
    activeMode = "quiz";
    quizLocked = false;
    currentQuestion = pickNextQuestion();

    flushActiveSeconds();
    lockPage();

    overlayHost = document.createElement("div");
    overlayHost.setAttribute("data-brainrot-tax", "gatekeeper");
    // Prevent key events typed inside our Shadow DOM from bubbling to host-page
    // shortcut handlers (e.g., YouTube Space/k/j/l/f/m) which see the retargeted <div>.
    const stopBubble = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
      }
      e.stopPropagation();
    };
    overlayHost.addEventListener("keydown", stopBubble);
    overlayHost.addEventListener("keyup", stopBubble);
    overlayHost.addEventListener("keypress", stopBubble);
    shadowRoot = overlayHost.attachShadow({ mode: "closed" });
    document.documentElement.appendChild(overlayHost);

    renderOverlay();

    if (domObserver) domObserver.disconnect();
    domObserver = new MutationObserver(() => {
      ensureOverlayMounted();
    });
    domObserver.observe(document.documentElement, { childList: true });
  }

  function hideOverlay() {
    if (!isOverlayOpen) return;
    isOverlayOpen = false;

    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }

    if (overlayHost && overlayHost.parentNode) {
      overlayHost.parentNode.removeChild(overlayHost);
    }
    overlayHost = null;
    shadowRoot = null;
    graceElapsedSeconds = 0;

    unlockPage();
  }

  async function syncInitialState() {
    const res = await safeSendMessage({
      type: "GET_SITE_STATE",
      site: CURRENT_SITE
    });
    if (!res || !res.ok) return;

    siteEnabled = Boolean(res.enabled);
    unlockUntil = Number(res.unlockUntil || 0);
    hasApiKey = Boolean(res.hasApiKey);
    wasUnlocked = unlockUntil > Date.now();
  }

  // Listen for live popup toggles, unlock changes from sibling tabs, or API key saves
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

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
        if (isOverlayOpen) {
          hideOverlay();
        }
      }
    }

    if (changes.geminiApiKey) {
      hasApiKey = Boolean(String(changes.geminiApiKey.newValue || "").trim());
      if (isOverlayOpen && activeMode === "excuse") {
        renderOverlay();
      }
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

  // Main 1-second heartbeat for active tracking + 60s gatekeeper timer
  syncInitialState().then(() => {
    setInterval(() => {
      if (!siteEnabled) return;
      if (document.visibilityState !== "visible") return;
      if (isOverlayOpen) return;

      pendingActiveSeconds += 1;
      if (pendingActiveSeconds >= FLUSH_INTERVAL_SECONDS) {
        flushActiveSeconds();
      }

      const now = Date.now();
      if (unlockUntil > now) {
        wasUnlocked = true;
        return;
      }

      if (wasUnlocked) {
        // 10-minute unlock pass just expired -> lock immediately
        wasUnlocked = false;
        showOverlay();
        return;
      }

      graceElapsedSeconds += 1;
      if (graceElapsedSeconds >= GRACE_SECONDS) {
        showOverlay();
      }
    }, 1000);
  });
})();
