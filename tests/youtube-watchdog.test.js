const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  createChromeMock,
  createClockDate,
  createGeminiJsonResponse,
  loadBackground
} = require("./helpers/chrome-mock");
const { createDomEnvironment } = require("./helpers/dom-mock");

describe("Subsystem B — YouTube Lecture vs. Brainrot Watchdog", () => {
  it("detects yt-navigate-finish SPA navigation, extracts metadata, and blocks non-lecture videos", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T16:00:00Z"));
    const chromeMock = createChromeMock({
      geminiApiKey: "test-key",
      studyMode: true,
      studyTopic: "Operating Systems, DSA"
    });

    const capturedPrompts = [];
    loadBackground(
      chromeMock,
      async (_url, init) => {
        const body = JSON.parse(init.body);
        capturedPrompts.push(body.contents[0].parts[0].text);
        return createGeminiJsonResponse({
          isLecture: false,
          confidence: 0.96,
          reason: "Gaming highlight reel, not Operating Systems."
        });
      },
      { DateClass: MockDate }
    );

    // Start on YouTube homepage (not a /watch page)
    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.youtube.com/",
      DateClass: MockDate
    });
    const video = dom.document.createElement("video");
    video.classList.add("html5-main-video");
    video.paused = false;
    dom.document.body.appendChild(video);

    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));

    // Simulate YouTube SPA navigation to a gaming video
    dom.navigateTo("https://www.youtube.com/watch?v=gaming123");
    dom.setYouTubeMeta({
      title: "INSANE Valorant Clutch Compilation #42",
      channel: "ProGamerTV",
      description: "Best clips of the week!"
    });
    dom.window.dispatchEvent("yt-navigate-finish");

    // Wait past the 1500ms YouTube DOM render delay
    await dom.advanceTime(1_600);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(capturedPrompts.length, 1, "Expected 1 Gemini classification call");
    assert.ok(capturedPrompts[0].includes("INSANE Valorant Clutch Compilation #42"));
    assert.ok(capturedPrompts[0].includes("ProGamerTV"));
    assert.ok(capturedPrompts[0].includes("Best clips of the week!"));
    assert.equal(video.paused, true, "Expected non-lecture video to be paused");

    const overlay = dom.document.querySelector("#brainrot-tax-overlay");
    assert.ok(overlay, "Expected gatekeeper overlay to block non-lecture video");
    assert.ok(overlay.innerHTML.includes("Brainrot Detected"), "Expected Brainrot Detected banner");
  });

  it("serves repeat videos from local cache with 0 Gemini API calls", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T16:10:00Z"));
    const chromeMock = createChromeMock({
      geminiApiKey: "test-key",
      studyMode: true,
      studyTopic: "Operating Systems"
    });

    let apiCalls = 0;
    loadBackground(
      chromeMock,
      async () => {
        apiCalls += 1;
        return createGeminiJsonResponse({
          isLecture: true,
          confidence: 0.98,
          reason: "Virtual memory paging lecture."
        });
      },
      { DateClass: MockDate }
    );

    // First classification -> hits Gemini
    const r1 = await chromeMock.sendRuntimeMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: "os_lec_01",
      videoTitle: "Virtual Memory & Page Tables",
      channelName: "MIT OCW",
      descriptionSnippet: "Deep dive into multi-level page tables."
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.cached, false);
    assert.equal(r1.isLecture, true);
    assert.equal(apiCalls, 1);

    // Second classification of same videoId + topic -> served from cache, 0 extra API calls
    const r2 = await chromeMock.sendRuntimeMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: "os_lec_01",
      videoTitle: "Virtual Memory & Page Tables",
      channelName: "MIT OCW",
      descriptionSnippet: "Deep dive into multi-level page tables."
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.cached, true);
    assert.equal(r2.isLecture, true);
    assert.equal(apiCalls, 1, "Expected 0 additional Gemini calls on cache hit");
  });

  it("enforces FIFO cache cap at 200 entries in evaluatedVideos", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T16:20:00Z"));
    const initialCache = {};
    for (let i = 1; i <= 200; i++) {
      initialCache[`vid_${i}_operating systems`] = {
        verdict: "approved",
        isLecture: true,
        confidence: 0.9,
        reason: "Cached lecture",
        title: `Lecture ${i}`,
        evaluatedAt: MockDate.now() - (201 - i) * 1000
      };
    }

    const chromeMock = createChromeMock({
      geminiApiKey: "test-key",
      studyMode: true,
      studyTopic: "Operating Systems",
      evaluatedVideos: initialCache
    });

    loadBackground(
      chromeMock,
      async () =>
        createGeminiJsonResponse({
          isLecture: true,
          confidence: 0.95,
          reason: "201st lecture."
        }),
      { DateClass: MockDate }
    );

    const res = await chromeMock.sendRuntimeMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: "vid_201",
      videoTitle: "Lecture 201",
      channelName: "CS Dept"
    });
    assert.equal(res.ok, true);

    const cache = chromeMock.getRawStorage().evaluatedVideos;
    const keys = Object.keys(cache);
    assert.equal(keys.length, 200, "Expected evaluatedVideos to be capped at 200 entries");
    assert.equal(cache["vid_1_operating systems"], undefined, "Expected oldest entry (vid_1) to be evicted FIFO");
    assert.ok(cache["vid_2_operating systems"], "Expected vid_2 to remain in cache");
    assert.ok(cache["vid_201_operating systems"], "Expected newest entry (vid_201) to be present");
  });

  it("respects priority override when an active break is running (0 API calls, no blocking)", async () => {
    const MockDate = createClockDate(Date.parse("2026-12-07T17:00:00Z"));
    const chromeMock = createChromeMock({
      geminiApiKey: "test-key",
      studyMode: true,
      studyTopic: "Operating Systems",
      breakState: {
        activeBreakUntil: MockDate.now() + 15 * 60 * 1000,
        cooldownUntil: null,
        rejectLockoutUntil: null,
        breaksUsedToday: 1,
        lastBreakDate: "2026-12-07"
      }
    });

    let apiCalls = 0;
    loadBackground(
      chromeMock,
      async () => {
        apiCalls += 1;
        return createGeminiJsonResponse({ isLecture: false, confidence: 1, reason: "Memes" });
      },
      { DateClass: MockDate }
    );

    const dom = createDomEnvironment(chromeMock, {
      url: "https://www.youtube.com/watch?v=funny_cats",
      DateClass: MockDate
    });
    dom.setYouTubeMeta({
      title: "Funny Cats Compilation",
      channel: "CatTV",
      description: "Pure entertainment"
    });
    dom.mountContentScript();
    await new Promise((r) => setImmediate(r));

    dom.window.dispatchEvent("yt-navigate-finish");
    await dom.advanceTime(5_000);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(apiCalls, 0, "Expected 0 Gemini API calls during an active break");
    assert.equal(dom.document.querySelector("#brainrot-tax-overlay"), null, "Should not block during an active break");
    assert.ok(dom.document.querySelector("#brainrot-tax-break-pill"), "Expected active break pill to be displayed");
  });
});
