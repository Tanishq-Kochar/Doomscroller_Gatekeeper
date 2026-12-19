const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  createChromeMock,
  createClockDate,
  loadBackground
} = require("./helpers/chrome-mock");
const { createDomEnvironment } = require("./helpers/dom-mock");

describe("Core Gatekeeper (Overlay, Media Pause, Study Deck Priority & Inflation)", () => {
  it("injects overlay after 60s of active browsing and pauses playing HTML5 video", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T10:00:00Z"));
    const chromeMock = createChromeMock({ geminiApiKey: "test-key" });
    loadBackground(chromeMock, async () => { throw new Error("unexpected fetch"); }, { DateClass: MockDate });

    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.youtube.com/watch?v=test123",
      DateClass: MockDate
    });

    // Mount a playing <video> element on the page
    const video = dom.document.createElement("video");
    video.classList.add("html5-main-video");
    video.paused = false;
    dom.document.body.appendChild(video);

    dom.mountContentScript();
    // Wait for syncInitialState()
    await new Promise((r) => setImmediate(r));

    // Before 60s: no overlay
    await dom.advanceTime(59_000);
    assert.equal(dom.document.querySelector("#brainrot-tax-overlay"), null);
    assert.equal(video.paused, false);

    // At 60s: overlay appears and pauses video
    await dom.advanceTime(1_000);
    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay, "Expected #brainrot-tax-overlay to be injected at 60s");
    assert.equal(video.paused, true, "Expected playing <video> to be paused");
    assert.ok(video.pauseCalls >= 1);

    // Attempting to resume video while locked immediately re-pauses it
    await video.play();
    assert.equal(video.paused, true, "Expected play event capture listener to re-pause video");
  });

  it("uses built-in 15-question CS fallback bank when studyDeck is empty", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T10:00:00Z"));
    const chromeMock = createChromeMock({ studyDeck: [] });
    loadBackground(chromeMock, async () => { throw new Error("unexpected fetch"); }, { DateClass: MockDate });

    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.reddit.com/r/programming",
      DateClass: MockDate
    });
    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));

    await dom.advanceTime(60_000);
    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay);
    assert.ok(overlay.innerHTML.includes("Mode A: Quiz"));
    assert.ok(!overlay.innerHTML.includes("Study Deck"), "Should not show Study Deck badge when studyDeck is empty");
    assert.equal(overlay.querySelectorAll(".bt-option").length, 4);
  });

  it("prioritizes custom studyDeck from chrome.storage.local over built-in CS questions", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T10:00:00Z"));
    const customQuestion = {
      question: "CUSTOM_DECK_Q: What is Raft's leader election timeout purpose?",
      options: ["Prevent split votes", "Compress logs", "Encrypt RPCs", "Delete snapshots"],
      correctIndex: 0,
      roastExplanation: "Randomized election timeouts prevent split votes."
    };
    const chromeMock = createChromeMock({
      studyDeck: [customQuestion],
      studyDeckMeta: { sourceName: "distributed-systems.pdf", updatedAt: MockDate.now() }
    });
    loadBackground(chromeMock, async () => { throw new Error("unexpected fetch"); }, { DateClass: MockDate });

    const dom = createDomEnvironment(chromeMock, {
      url: "https://x.com/home",
      DateClass: MockDate
    });
    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));

    await dom.advanceTime(60_000);
    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay);
    assert.ok(overlay.innerHTML.includes("CUSTOM_DECK_Q"), "Expected custom Study Deck question to be prioritized");
    assert.ok(overlay.innerHTML.includes("Study Deck"), "Expected Study Deck badge");
    assert.ok(overlay.innerHTML.includes("distributed-systems.pdf"), "Expected sourceName in badge");
  });

  it("enforces Progressive Tax Inflation (1q/10m -> 2q/5m -> 3q/3m) and Anti-Tamper +1 penalty", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T10:00:00Z"));
    const chromeMock = createChromeMock();
    loadBackground(chromeMock, async () => { throw new Error("unexpected fetch"); }, { DateClass: MockDate });

    // Unlock #1 -> 1 question / 10 min
    const s1 = await chromeMock.sendRuntimeMessage({ type: "GET_SITE_STATE", site: "youtube.com" });
    assert.equal(s1.unlockNumber, 1);
    assert.equal(s1.requiredQuestions, 1);
    assert.equal(s1.durationMinutes, 10);

    const u1 = await chromeMock.sendRuntimeMessage({ type: "RECORD_UNLOCK", site: "youtube.com" });
    assert.equal(u1.durationMinutes, 10);
    assert.equal(u1.dailyUnlocks, 1);

    // Unlock #2 -> 2 questions / 5 min
    const s2 = await chromeMock.sendRuntimeMessage({ type: "GET_SITE_STATE", site: "youtube.com" });
    assert.equal(s2.unlockNumber, 2);
    assert.equal(s2.requiredQuestions, 2);
    assert.equal(s2.durationMinutes, 5);

    const u2 = await chromeMock.sendRuntimeMessage({ type: "RECORD_UNLOCK", site: "youtube.com" });
    assert.equal(u2.durationMinutes, 5);
    assert.equal(u2.dailyUnlocks, 2);

    // Unlock #3+ -> 3 questions / 3 min
    const s3 = await chromeMock.sendRuntimeMessage({ type: "GET_SITE_STATE", site: "youtube.com" });
    assert.equal(s3.unlockNumber, 3);
    assert.equal(s3.requiredQuestions, 3);
    assert.equal(s3.durationMinutes, 3);

    // Anti-Tamper: removing #brainrot-tax-overlay re-injects it, logs inspectAttempts, and adds +1 question
    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.instagram.com/",
      DateClass: MockDate
    });
    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));
    await dom.advanceTime(60_000);

    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay);
    // Simulate DevTools delete
    dom.document.documentElement.removeChild(overlay);
    await new Promise((r) => setTimeout(r, 15));

    const reinjected = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(reinjected, "Expected anti-tamper observer to re-inject overlay immediately");
    assert.ok(reinjected.innerHTML.includes("+1 tamper penalty"), "Expected +1 tamper penalty badge");
    const raw = chromeMock.getRawStorage();
    assert.equal(raw.inspectAttempts, 1);
    assert.equal(raw.stats.inspectAttempts, 1);
  });

  it("supports keyboard shortcuts (1-4) to answer Mode A quiz questions", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-19T12:00:00Z"));
    const customQuestion = {
      question: "KB_SHORTCUT_Q: Which key selects option B?",
      options: ["Key 1", "Key 2", "Key 3", "Key 4"],
      correctIndex: 1,
      roastExplanation: "Pressing 2 picks option B (index 1)."
    };
    const chromeMock = createChromeMock({
      studyDeck: [customQuestion],
      studyDeckMeta: { sourceName: "shortcuts.md", updatedAt: MockDate.now() }
    });
    loadBackground(chromeMock, async () => { throw new Error("unexpected fetch"); }, { DateClass: MockDate });

    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.youtube.com/",
      DateClass: MockDate
    });
    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));
    await dom.advanceTime(60_000);

    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay);
    assert.ok(overlay.innerHTML.includes("Shortcuts: 1–4 answer"));

    // Press "2" to select option index 1 (the correct answer)
    dom.window.dispatchEvent({
      type: "keydown",
      key: "2",
      target: dom.document.body,
      preventDefault() {},
      stopImmediatePropagation() {}
    });
    await new Promise((r) => setTimeout(r, 20));

    const raw = chromeMock.getRawStorage();
    assert.equal(raw.stats.questionsSolved, 1, "Expected pressing '2' to solve the question");
    assert.ok(raw.unlockUntil["youtube.com"] > MockDate.now(), "Expected site unlock after correct shortcut");
  });
});
