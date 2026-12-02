// Obsidian Prism Web — ISOLATED 世界存储与多帧同步消息桥接
(() => {
  'use strict';

  const MSG_CHANNEL = 'obsidian-prism-web';
  const STORAGE_KEYS = ['prismWebEnabled', 'prismWebConfig'];
  const pendingRequests = new Map();
  let reqSeq = 0;
  let lastStorageSig = '';
  let lastKnownEnabled;
  let lastKnownCfg;

  function computeSig(enabled, cfg) {
    try {
      return JSON.stringify({
        enabled: typeof enabled === 'boolean' ? enabled : null,
        cfg: cfg && typeof cfg === 'object' ? cfg : null,
      });
    } catch {
      return '';
    }
  }

  function isOuterRemoteWrapper() {
    try {
      return (
        window.self === window.top &&
        Boolean(document.querySelector('iframe[src*="antigravity.static.usercontent.goog"]'))
      );
    } catch {
      return false;
    }
  }

  async function persistToChromeStorage(enabled, cfg) {
    try {
      const nextEnabled = typeof enabled === 'boolean' ? enabled : lastKnownEnabled;
      const nextCfg = cfg && typeof cfg === 'object' ? cfg : lastKnownCfg;
      const sig = computeSig(nextEnabled, nextCfg);
      if (sig && sig === lastStorageSig) return;

      const patch = {};
      if (typeof nextEnabled === 'boolean') {
        lastKnownEnabled = nextEnabled;
        patch.prismWebEnabled = nextEnabled;
      }
      if (nextCfg && typeof nextCfg === 'object') {
        lastKnownCfg = nextCfg;
        patch.prismWebConfig = nextCfg;
      }
      if (Object.keys(patch).length > 0) {
        lastStorageSig = sig;
        await chrome.storage.local.set(patch);
      }
    } catch {}
  }

  async function hydrateMainWorldFromStorage() {
    try {
      const saved = await chrome.storage.local.get(STORAGE_KEYS);
      const hasEnabled = typeof saved.prismWebEnabled === 'boolean';
      const hasCfg = Boolean(saved.prismWebConfig && typeof saved.prismWebConfig === 'object');
      if (hasEnabled) lastKnownEnabled = saved.prismWebEnabled;
      if (hasCfg) lastKnownCfg = saved.prismWebConfig;
      const sig = computeSig(lastKnownEnabled, lastKnownCfg);
      if (sig) lastStorageSig = sig;

      if (hasEnabled || hasCfg) {
        window.postMessage(
          {
            channel: MSG_CHANNEL,
            dir: 'iso-to-main',
            type: 'HYDRATE_FROM_STORAGE',
            enabled: saved.prismWebEnabled,
            cfg: saved.prismWebConfig,
          },
          window.location.origin
        );
      }
    } catch {}
  }

  function requestMainWorld(type, payload = null, timeoutMs = 2500) {
    return new Promise((resolve) => {
      const reqId = `prism-req-${++reqSeq}-${Date.now()}`;
      const timer = setTimeout(() => {
        pendingRequests.delete(reqId);
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);
      pendingRequests.set(reqId, (res) => {
        clearTimeout(timer);
        pendingRequests.delete(reqId);
        resolve(res || { ok: false });
      });
      try {
        window.postMessage(
          Object.assign(
            {
              channel: MSG_CHANNEL,
              dir: 'iso-to-main',
              type,
              reqId,
            },
            payload || null
          ),
          window.location.origin
        );
      } catch (err) {
        clearTimeout(timer);
        pendingRequests.delete(reqId);
        resolve({ ok: false, error: String(err?.message || err) });
      }
    });
  }

  window.addEventListener('message', (ev) => {
    if (!ev || ev.source !== window || ev.origin !== window.location.origin) return;
    const data = ev.data;
    if (!data || typeof data !== 'object' || data.channel !== MSG_CHANNEL || data.dir !== 'main-to-iso') return;

    if (data.type === 'STATE_SYNC') {
      void persistToChromeStorage(data.enabled, data.cfg);
    }

    if (data.replyTo && pendingRequests.has(data.replyTo)) {
      const resolver = pendingRequests.get(data.replyTo);
      resolver(data);
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (!changes.prismWebEnabled && !changes.prismWebConfig) return;
    (async () => {
      try {
        const saved = await chrome.storage.local.get(STORAGE_KEYS);
        const nextEnabled = typeof saved.prismWebEnabled === 'boolean' ? saved.prismWebEnabled : lastKnownEnabled;
        const nextCfg = saved.prismWebConfig && typeof saved.prismWebConfig === 'object' ? saved.prismWebConfig : lastKnownCfg;
        const sig = computeSig(nextEnabled, nextCfg);
        if (sig && sig === lastStorageSig) return;
        if (typeof nextEnabled === 'boolean') lastKnownEnabled = nextEnabled;
        if (nextCfg && typeof nextCfg === 'object') lastKnownCfg = nextCfg;
        if (sig) lastStorageSig = sig;
        window.postMessage(
          {
            channel: MSG_CHANNEL,
            dir: 'iso-to-main',
            type: 'HYDRATE_FROM_STORAGE',
            enabled: nextEnabled,
            cfg: nextCfg,
          },
          window.location.origin
        );
      } catch {}
    })();
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') {
      sendResponse({ ok: false, error: 'invalid-message' });
      return false;
    }
    const { type, ...rest } = message;

    // 当页面是外层远程控制壳（内部嵌有 antigravity.static.usercontent.goog iframe）时，
    // 跳过响应 GET_STATE / OPEN_SETTINGS，把权威响应权让渡给内部真实 UI iframe
    if (isOuterRemoteWrapper()) {
      if (type === 'SET_ENABLED' || type === 'PATCH_CONFIG' || type === 'RESET_CONFIG') {
        void requestMainWorld(type, rest);
      }
      return false;
    }

    (async () => {
      const res = await requestMainWorld(type, rest);
      if (res && res.ok) {
        await persistToChromeStorage(res.enabled, res.cfg);
      }
      sendResponse(res);
    })();
    return true;
  });

  void hydrateMainWorldFromStorage();
})();
