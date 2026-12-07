// Lightweight Chrome MV3 API mock + background.js VM loader for node:test
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT_DIR = path.resolve(__dirname, "..", "..");

function deepClone(val) {
  if (val === undefined) return undefined;
  return JSON.parse(JSON.stringify(val));
}

function createChromeMock(initialStorage = {}) {
  let store = deepClone(initialStorage) || {};
  const storageListeners = [];
  const runtimeMessageListeners = [];
  const installedListeners = [];
  const startupListeners = [];
  const alarmListeners = [];
  const alarms = new Map();
  const tabs = new Map(); // tabId -> { id, url, onMessageListeners: [] }
  const sentTabMessages = [];
  const removedTabIds = [];

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          if (keys === null || keys === undefined) {
            return deepClone(store);
          }
          if (typeof keys === "string") {
            return keys in store ? { [keys]: deepClone(store[keys]) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (k in store) out[k] = deepClone(store[k]);
            }
            return out;
          }
          const out = {};
          for (const [k, defVal] of Object.entries(keys)) {
            out[k] = k in store ? deepClone(store[k]) : deepClone(defVal);
          }
          return out;
        },
        async set(items) {
          const changes = {};
          for (const [k, v] of Object.entries(items || {})) {
            const oldValue = deepClone(store[k]);
            store[k] = deepClone(v);
            changes[k] = { oldValue, newValue: deepClone(v) };
          }
          for (const fn of [...storageListeners]) {
            fn(changes, "local");
          }
        },
        async clear() {
          store = {};
        }
      },
      onChanged: {
        addListener(fn) {
          storageListeners.push(fn);
        },
        removeListener(fn) {
          const idx = storageListeners.indexOf(fn);
          if (idx >= 0) storageListeners.splice(idx, 1);
        }
      }
    },
    alarms: {
      async create(name, info) {
        alarms.set(name, { name, ...(info || {}) });
      },
      async clear(name) {
        return alarms.delete(name);
      },
      async get(name) {
        return alarms.get(name) || null;
      },
      onAlarm: {
        addListener(fn) {
          alarmListeners.push(fn);
        }
      }
    },
    tabs: {
      async query(queryInfo = {}) {
        const list = Array.from(tabs.values());
        if (!queryInfo.url) return list.map((t) => ({ id: t.id, url: t.url }));
        const patterns = Array.isArray(queryInfo.url) ? queryInfo.url : [queryInfo.url];
        return list
          .filter((t) =>
            patterns.some((p) => {
              const hostMatch = p.match(/\*\.([a-z0-9.-]+)\/\*/i);
              if (!hostMatch) return true;
              return t.url.includes(hostMatch[1]);
            })
          )
          .map((t) => ({ id: t.id, url: t.url }));
      },
      async sendMessage(tabId, message) {
        sentTabMessages.push({ tabId, message: deepClone(message) });
        const tab = tabs.get(tabId);
        if (!tab) return;
        for (const fn of tab.onMessageListeners) {
          fn(deepClone(message), { tab: { id: tabId, url: tab.url } }, () => {});
        }
      },
      async remove(tabId) {
        removedTabIds.push(tabId);
        tabs.delete(tabId);
      }
    },
    runtime: {
      id: "brainrot-tax-test-id",
      lastError: null,
      onInstalled: {
        addListener(fn) {
          installedListeners.push(fn);
        }
      },
      onStartup: {
        addListener(fn) {
          startupListeners.push(fn);
        }
      },
      onMessage: {
        addListener(fn) {
          runtimeMessageListeners.push(fn);
        }
      },
      sendMessage(message, callback) {
        let responded = false;
        const sendResponse = (res) => {
          if (responded) return;
          responded = true;
          if (callback) callback(deepClone(res));
        };
        for (const fn of runtimeMessageListeners) {
          const keepAlive = fn(deepClone(message), { tab: { id: 1 } }, sendResponse);
          if (keepAlive || responded) return;
        }
        if (!responded && callback) callback(undefined);
      }
    }
  };

  function sendRuntimeMessage(message, sender = { tab: { id: 1 } }) {
    return new Promise((resolve) => {
      let resolved = false;
      const sendResponse = (res) => {
        if (resolved) return;
        resolved = true;
        resolve(deepClone(res));
      };
      for (const fn of runtimeMessageListeners) {
        const isAsync = fn(deepClone(message), sender, sendResponse);
        if (isAsync || resolved) return;
      }
      if (!resolved) resolve(undefined);
    });
  }

  async function triggerAlarm(name) {
    const alarm = alarms.get(name) || { name };
    alarms.delete(name);
    for (const fn of alarmListeners) {
      fn(alarm);
    }
    // Wait for queued async alarm handler & broadcast promises
    await new Promise((r) => setTimeout(r, 20));
  }

  function registerTab(tabId, url) {
    const tab = { id: tabId, url, onMessageListeners: [] };
    tabs.set(tabId, tab);
    return tab;
  }

  function getRawStorage() {
    return deepClone(store);
  }

  return {
    chrome,
    alarms,
    tabs,
    sentTabMessages,
    removedTabIds,
    sendRuntimeMessage,
    triggerAlarm,
    registerTab,
    getRawStorage,
    async triggerOnInstalled() {
      for (const fn of installedListeners) fn({ reason: "install" });
      await new Promise((r) => setTimeout(r, 15));
    }
  };
}

function createClockDate(initialMs) {
  let currentMs = initialMs;
  class MockDate extends Date {
    constructor(...args) {
      if (args.length === 0) {
        super(currentMs);
      } else {
        super(...args);
      }
    }
    static now() {
      return currentMs;
    }
  }
  MockDate.advance = (ms) => {
    currentMs += ms;
  };
  MockDate.setNow = (ms) => {
    currentMs = ms;
  };
  return MockDate;
}

function createGeminiJsonResponse(payloadObj, status = 200) {
  const text = typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj);
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (status >= 400) {
        return { error: { message: text } };
      }
      return {
        candidates: [{ content: { parts: [{ text }] } }]
      };
    }
  };
}

function loadBackground(chromeMock, fetchMock, options = {}) {
  const code = fs.readFileSync(path.join(ROOT_DIR, "background.js"), "utf8");
  const context = {
    chrome: chromeMock.chrome,
    fetch: fetchMock,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date: options.DateClass || Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Error,
    RegExp,
    encodeURIComponent
  };
  vm.createContext(context);
  vm.runInContext(code, context, { filename: "background.js" });
  return context;
}

module.exports = {
  ROOT_DIR,
  createChromeMock,
  createClockDate,
  createGeminiJsonResponse,
  loadBackground
};
