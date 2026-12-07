// Lightweight DOM + controllable timer mock for running content.js in node:test
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT_DIR = path.resolve(__dirname, "..", "..");

class MockClassList {
  constructor(el) {
    this._el = el;
    this._set = new Set();
  }
  add(...names) {
    for (const n of names) if (n) this._set.add(n);
  }
  remove(...names) {
    for (const n of names) this._set.delete(n);
  }
  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) this._set.delete(name);
      else this._set.add(name);
    } else if (force) {
      this._set.add(name);
    } else {
      this._set.delete(name);
    }
  }
  contains(name) {
    return this._set.has(name);
  }
  get length() {
    return this._set.size;
  }
}

class MockStyle {
  constructor() {
    this._props = {};
  }
  setProperty(name, value) {
    this._props[name] = String(value);
    this[name] = String(value);
  }
  getPropertyValue(name) {
    return this._props[name] || "";
  }
}

class MockElement {
  constructor(tagName, doc) {
    this.tagName = String(tagName || "DIV").toUpperCase();
    this._doc = doc;
    this.id = "";
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.classList = new MockClassList(this);
    this.style = new MockStyle();
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this._textContent = "";
    this._innerHTML = "";
    this._listeners = new Map();
    this.offsetWidth = 100;

    // Video/audio media properties
    this.paused = false;
    this.pauseCalls = 0;
    this.playCalls = 0;
  }

  get textContent() {
    if (this._textContent) return this._textContent;
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join("");
    }
    return this._innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  set textContent(val) {
    this._textContent = String(val ?? "");
    this._innerHTML = this._textContent;
    this.children = [];
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(html) {
    this._innerHTML = String(html ?? "");
    this._textContent = "";
    this.children = [];
    // Parse all opening tags (including nested elements like .bt-option inside .bt-options)
    const openTagRe = /<(button|div|span|p|pre|textarea|input|strong|h1)\b([^>]*)>/gi;
    let m;
    while ((m = openTagRe.exec(this._innerHTML)) !== null) {
      const tag = m[1].toUpperCase();
      const attrStr = m[2] || "";
      const child = new MockElement(tag, this._doc);
      const idMatch = attrStr.match(/\bid=["']([^"']+)["']/i);
      if (idMatch) child.id = idMatch[1];
      const classMatch = attrStr.match(/\bclass=["']([^"']+)["']/i);
      if (classMatch) {
        for (const cls of classMatch[1].split(/\s+/)) child.classList.add(cls);
      }
      const dataIdx = attrStr.match(/\bdata-idx=["']([^"']+)["']/i);
      if (dataIdx) child.dataset.idx = dataIdx[1];
      const valMatch = attrStr.match(/\bvalue=["']([^"']+)["']/i);
      if (valMatch) child.value = valMatch[1];
      if (/\bdisabled\b/i.test(attrStr)) child.disabled = true;
      child.parentNode = this;
      this.children.push(child);
    }
  }

  setAttribute(name, val) {
    const k = String(name);
    const v = String(val);
    this.attributes.set(k, v);
    if (k === "id") this.id = v;
    if (k === "hidden") this.hidden = true;
    this._doc._notifyObservers(this, "attributes", k);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    this._doc._notifyObservers(this, "childList");
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
      this._doc._notifyObservers(this, "childList");
    }
    return child;
  }

  contains(node) {
    if (node === this) return true;
    for (const c of this.children) {
      if (c.contains(node)) return true;
    }
    return false;
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this._listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchEvent(evt) {
    const e = typeof evt === "string" ? { type: evt } : evt;
    e.target = e.target || this;
    e.preventDefault = e.preventDefault || (() => { e.defaultPrevented = true; });
    e.stopPropagation = e.stopPropagation || (() => { e.propagationStopped = true; });
    e.stopImmediatePropagation = e.stopImmediatePropagation || (() => { e.propagationStopped = true; });
    const list = this._listeners.get(e.type) || [];
    for (const fn of [...list]) fn(e);
    return !e.defaultPrevented;
  }

  click() {
    this.dispatchEvent({ type: "click", target: this });
  }

  focus() {}

  pause() {
    this.paused = true;
    this.pauseCalls += 1;
  }

  play() {
    this.paused = false;
    this.playCalls += 1;
    this._doc.dispatchEvent({ type: "play", target: this });
    return Promise.resolve();
  }

  getBoundingClientRect() {
    return { width: 1280, height: 720, top: 0, left: 0, right: 1280, bottom: 720 };
  }

  _matches(selector) {
    const s = selector.trim();
    if (s.startsWith("#")) return this.id === s.slice(1);
    if (s.startsWith(".")) return this.classList.contains(s.slice(1));
    if (s === "video" || s === "audio") return this.tagName === s.toUpperCase();
    if (s === "video.html5-main-video") return this.tagName === "VIDEO" && this.classList.contains("html5-main-video");
    if (s.includes(" ")) {
      const lastPart = s.split(/\s+/).pop();
      return this._matches(lastPart);
    }
    return this.tagName === s.toUpperCase();
  }

  querySelectorAll(selector) {
    const parts = selector.split(",").map((p) => p.trim());
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (parts.some((p) => c._matches(p))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function createDomEnvironment(chromeMock, options = {}) {
  const urlStr = options.url || "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  let parsedUrl = new URL(urlStr);

  const observers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._records = [];
    }
    observe(target, opts) {
      this._targets.push({ target, opts });
      observers.push(this);
    }
    disconnect() {
      this._targets = [];
      const idx = observers.indexOf(this);
      if (idx >= 0) observers.splice(idx, 1);
    }
    takeRecords() {
      const r = this._records;
      this._records = [];
      return r;
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const customQueryMap = new Map();

  const document = {
    visibilityState: "visible",
    title: options.title || "Operating Systems Lecture 1 - YouTube",
    documentElement: null,
    body: null,
    head: null,
    _notifyObservers(target, type, attrName) {
      for (const obs of [...observers]) {
        for (const entry of obs._targets) {
          if (entry.target === target && entry.opts[type]) {
            if (type === "attributes" && entry.opts.attributeFilter && !entry.opts.attributeFilter.includes(attrName)) {
              continue;
            }
            const rec = { type, target, attributeName: attrName };
            obs._records.push(rec);
            obs._cb([rec], obs);
          }
        }
      }
    },
    createElement(tag) {
      return new MockElement(tag, document);
    },
    querySelector(sel) {
      if (customQueryMap.has(sel)) return customQueryMap.get(sel);
      return document.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return document.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const e = typeof evt === "string" ? { type: evt } : evt;
      const list = docListeners.get(e.type) || [];
      for (const fn of [...list]) fn(e);
    }
  };

  document.documentElement = new MockElement("HTML", document);
  document.head = new MockElement("HEAD", document);
  document.body = new MockElement("BODY", document);
  document.documentElement.appendChild(document.head);
  document.documentElement.appendChild(document.body);

  // Controllable fake timers
  let nextTimerId = 1;
  const timers = new Map();
  const DateClass = options.DateClass || Date;

  function mockSetTimeout(fn, delay = 0) {
    const id = nextTimerId++;
    timers.set(id, { id, fn, delay: Math.max(0, delay), nextRun: DateClass.now() + Math.max(0, delay), repeat: false });
    return id;
  }
  function mockSetInterval(fn, delay = 0) {
    const id = nextTimerId++;
    timers.set(id, { id, fn, delay: Math.max(1, delay), nextRun: DateClass.now() + Math.max(1, delay), repeat: true });
    return id;
  }
  function mockClearTimer(id) {
    timers.delete(id);
  }

  async function advanceTime(ms) {
    const target = DateClass.now() + ms;
    while (true) {
      let soonest = null;
      for (const t of timers.values()) {
        if (t.nextRun <= target && (!soonest || t.nextRun < soonest.nextRun)) {
          soonest = t;
        }
      }
      if (!soonest) break;
      if (DateClass.setNow) DateClass.setNow(soonest.nextRun);
      if (soonest.repeat) {
        soonest.nextRun += soonest.delay;
      } else {
        timers.delete(soonest.id);
      }
      soonest.fn();
      // Flush microtasks after each timer callback
      await Promise.resolve();
      await Promise.resolve();
    }
    if (DateClass.setNow) DateClass.setNow(target);
    await new Promise((r) => setImmediate(r));
  }

  const location = {
    get href() { return parsedUrl.href; },
    get hostname() { return parsedUrl.hostname; },
    get pathname() { return parsedUrl.pathname; },
    get search() { return parsedUrl.search; },
    replace(u) { parsedUrl = new URL(u); }
  };

  const window = {
    location,
    document,
    innerWidth: 1280,
    innerHeight: 720,
    MutationObserver: MockMutationObserver,
    URLSearchParams,
    getComputedStyle(el) {
      return {
        display: el.style.display || "flex",
        visibility: el.style.visibility || "visible",
        opacity: el.style.opacity || "1",
        pointerEvents: el.style.pointerEvents || "auto",
        zIndex: el.style.zIndex || "2147483647"
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const e = typeof evt === "string" ? { type: evt } : evt;
      const list = winListeners.get(e.type) || [];
      for (const fn of [...list]) fn(e);
    }
  };

  // Wire tab message listener so chrome.tabs.sendMessage delivers BREAK_ENDED to this tab
  const tabId = options.tabId || 1;
  const tabRecord = chromeMock.registerTab(tabId, parsedUrl.href);
  const contentChrome = {
    storage: chromeMock.chrome.storage,
    runtime: {
      id: chromeMock.chrome.runtime.id,
      get lastError() { return chromeMock.chrome.runtime.lastError; },
      sendMessage(payload, cb) {
        return chromeMock.chrome.runtime.sendMessage(payload, cb);
      },
      onMessage: {
        addListener(fn) {
          tabRecord.onMessageListeners.push(fn);
        }
      }
    }
  };

  function navigateTo(newUrl, newTitle) {
    parsedUrl = new URL(newUrl);
    tabRecord.url = parsedUrl.href;
    if (newTitle !== undefined) document.title = newTitle;
  }

  function setYouTubeMeta({ title, channel, description }) {
    if (title !== undefined) {
      const el = document.createElement("yt-formatted-string");
      el.textContent = title;
      customQueryMap.set("h1.ytd-watch-metadata yt-formatted-string", el);
      document.title = `${title} - YouTube`;
    }
    if (channel !== undefined) {
      const el = document.createElement("a");
      el.textContent = channel;
      customQueryMap.set("ytd-watch-metadata ytd-channel-name #text a", el);
    }
    if (description !== undefined) {
      const el = document.createElement("yt-attributed-string");
      el.textContent = description;
      customQueryMap.set("#description-inline-expander yt-attributed-string", el);
    }
  }

  function mountContentScript() {
    const code = fs.readFileSync(path.join(ROOT_DIR, "content.js"), "utf8");
    const context = {
      window,
      document,
      chrome: contentChrome,
      MutationObserver: MockMutationObserver,
      URLSearchParams,
      console,
      setTimeout: mockSetTimeout,
      clearTimeout: mockClearTimer,
      setInterval: mockSetInterval,
      clearInterval: mockClearTimer,
      Promise,
      Date: DateClass,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Set,
      Map,
      JSON,
      Error,
      RegExp,
      parseFloat
    };
    vm.createContext(context);
    vm.runInContext(code, context, { filename: "content.js" });
    return context;
  }

  return {
    window,
    document,
    tabRecord,
    timers,
    advanceTime,
    navigateTo,
    setYouTubeMeta,
    mountContentScript
  };
}

module.exports = {
  createDomEnvironment
};
