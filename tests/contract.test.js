const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  ROOT_DIR,
  createChromeMock,
  createGeminiJsonResponse,
  loadBackground
} = require("./helpers/chrome-mock");

describe("Static Contract, Manifest & Gemini Error Handling", () => {
  it("manifest.json declares MV3, all required permissions, host_permissions, content_scripts, and valid icons", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "manifest.json"), "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.name, "Brainrot Tax");

    for (const perm of ["storage", "unlimitedStorage", "alarms"]) {
      assert.ok(manifest.permissions.includes(perm), `Missing permission: ${perm}`);
    }
    for (const unused of ["activeTab", "scripting"]) {
      assert.ok(!manifest.permissions.includes(unused), `Unused permission should be removed: ${unused}`);
    }

    for (const host of [
      "*://*.youtube.com/*",
      "*://*.instagram.com/*",
      "*://*.reddit.com/*",
      "*://*.x.com/*",
      "https://generativelanguage.googleapis.com/*"
    ]) {
      assert.ok(manifest.host_permissions.includes(host), `Missing host_permission: ${host}`);
    }

    assert.equal(manifest.background.service_worker, "background.js");
    assert.equal(manifest.action.default_popup, "popup.html");
    assert.deepEqual(manifest.content_scripts[0].js, ["content.js"]);
    assert.deepEqual(manifest.content_scripts[0].css, ["content.css"]);

    for (const sz of ["16", "48", "128"]) {
      const iconPath = path.join(ROOT_DIR, manifest.icons[sz]);
      assert.ok(fs.existsSync(iconPath), `Missing icon file: ${manifest.icons[sz]}`);
      const buf = fs.readFileSync(iconPath);
      // PNG magic header check
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50);
      assert.equal(buf[2], 0x4e);
      assert.equal(buf[3], 0x47);
    }
  });

  it("every DOM ID referenced by popup.js exists in popup.html", () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, "popup.html"), "utf8");
    const js = fs.readFileSync(path.join(ROOT_DIR, "popup.js"), "utf8");
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const jsIds = [...js.matchAll(/getElementById\(["']([^"']+)["']\)/g)].map((m) => m[1]);
    assert.ok(jsIds.length > 20, "Expected popup.js to query DOM IDs");
    for (const id of jsIds) {
      assert.ok(htmlIds.has(id), `popup.js references missing HTML id="${id}"`);
    }
  });

  it("returns noKey: true gracefully across JUDGE_EXCUSE, NEGOTIATE_BREAK, and CLASSIFY_YOUTUBE_VIDEO when Gemini API key is missing", async () => {
    const chromeMock = createChromeMock({ geminiApiKey: "" });
    let fetchCalls = 0;
    loadBackground(chromeMock, async () => {
      fetchCalls += 1;
      throw new Error("fetch should not be called without API key");
    });

    const excuseRes = await chromeMock.sendRuntimeMessage({
      type: "JUDGE_EXCUSE",
      site: "youtube.com",
      excuse: "Watching an operating systems lecture on paging."
    });
    assert.equal(excuseRes.ok, false);
    assert.equal(excuseRes.noKey, true);

    const breakRes = await chromeMock.sendRuntimeMessage({
      type: "NEGOTIATE_BREAK",
      site: "youtube.com",
      reason: "Finished my lab assignment and need a lunch break.",
      requestedMinutes: 15
    });
    assert.equal(breakRes.ok, false);
    assert.equal(breakRes.noKey, true);

    const videoRes = await chromeMock.sendRuntimeMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: "abc123",
      videoTitle: "MIT 6.824 Raft Lecture",
      channelName: "MIT OpenCourseWare"
    });
    assert.equal(videoRes.ok, false);
    assert.equal(videoRes.noKey, true);
    assert.equal(fetchCalls, 0);
  });

  it("handles malformed JSON and null JSON from Gemini without throwing unhandled errors", async () => {
    const chromeMock = createChromeMock({ geminiApiKey: "test-key-123" });
    let mode = "malformed";
    loadBackground(chromeMock, async () => {
      if (mode === "malformed") {
        return createGeminiJsonResponse("{broken: not valid json}");
      }
      return createGeminiJsonResponse("null");
    });

    const res1 = await chromeMock.sendRuntimeMessage({
      type: "JUDGE_EXCUSE",
      site: "youtube.com",
      excuse: "Checking a specific compiler error video."
    });
    assert.equal(res1.ok, false);
    assert.match(res1.error, /Could not parse Gemini verdict/i);

    const res2 = await chromeMock.sendRuntimeMessage({
      type: "NEGOTIATE_BREAK",
      site: "youtube.com",
      reason: "Completed two hours of DSA practice.",
      requestedMinutes: 10
    });
    assert.equal(res2.ok, false);
    assert.match(res2.error, /Could not parse Gemini break decision/i);

    mode = "null";
    const res3 = await chromeMock.sendRuntimeMessage({
      type: "CLASSIFY_YOUTUBE_VIDEO",
      videoId: "vid999",
      videoTitle: "Virtual Memory Explained",
      channelName: "CS Channel"
    });
    assert.equal(res3.ok, false);
    assert.match(res3.error, /Could not parse Gemini video classification/i);
  });

  it("falls back from gemini-2.5-flash (HTTP 404) to gemini-3.5-flash-lite automatically", async () => {
    const chromeMock = createChromeMock({ geminiApiKey: "test-key-123" });
    const calledUrls = [];
    loadBackground(chromeMock, async (url) => {
      calledUrls.push(url);
      if (url.includes("gemini-2.5-flash")) {
        return createGeminiJsonResponse("Model no longer available", 404);
      }
      return createGeminiJsonResponse({ approved: true, verdict: "Fine, 10 minutes." });
    });

    const res = await chromeMock.sendRuntimeMessage({
      type: "JUDGE_EXCUSE",
      site: "youtube.com",
      excuse: "Watching MIT 6.824 Lecture 4 on Raft consensus."
    });

    assert.equal(res.ok, true);
    assert.equal(res.approved, true);
    assert.equal(calledUrls.length, 2);
    assert.ok(calledUrls[0].includes("gemini-2.5-flash"));
    assert.ok(calledUrls[1].includes("gemini-3.5-flash-lite"));
  });
});
