// Obsidian Prism Web — Popup 控制逻辑（async/await，零内联脚本）
(() => {
  'use strict';

  const DEFAULT_UI_CFG = {
    palette: 'obsidian',
    lightPreset: 'alabaster',
    mascot: 'quad',
    homeRipple: true,
    homeGlow: true,
    hostLocalization: 'auto',
    contextMenu: true,
    telemetryModule: 'off',
    telemetryQuotaMode: 'compact',
  };

  let activeTabId = null;
  let tabConnected = false;
  let stateEnabled = true;
  let stateCfg = { ...DEFAULT_UI_CFG };

  const statusLine = document.getElementById('statusLine');
  const masterToggleBtn = document.getElementById('masterToggleBtn');
  const controlsBody = document.getElementById('controlsBody');
  const nonTargetHint = document.getElementById('nonTargetHint');
  const toggleRippleGlow = document.getElementById('toggleRippleGlow');
  const toggleHostI18n = document.getElementById('toggleHostI18n');
  const toggleContextMenu = document.getElementById('toggleContextMenu');
  const toggleTelemetry = document.getElementById('toggleTelemetry');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const resetBtn = document.getElementById('resetBtn');
  const openSiteBtn = document.getElementById('openSiteBtn');

  function normalizeMascotBucket(raw) {
    if (raw === 'off' || raw === false) return 'off';
    if (raw === 'crab' || raw === 'dual') return 'crab';
    return 'quad';
  }

  function renderState() {
    masterToggleBtn.setAttribute('aria-checked', stateEnabled ? 'true' : 'false');
    controlsBody.classList.toggle('is-disabled', !stateEnabled);

    if (tabConnected) {
      statusLine.textContent = stateEnabled ? '已注入当前网页 · 实时同步中' : '已暂停美化 · 可随时恢复';
      nonTargetHint.hidden = true;
      openSettingsBtn.disabled = false;
    } else {
      statusLine.textContent = '配置已保存（若远程控制帧加载中，请稍候）';
      nonTargetHint.hidden = false;
      openSettingsBtn.disabled = true;
    }

    const activeMascot = normalizeMascotBucket(stateCfg.mascot);
    const buttons = document.querySelectorAll('.seg-btn');
    for (const btn of buttons) {
      const key = btn.getAttribute('data-key');
      const val = btn.getAttribute('data-val');
      const cur = key === 'mascot' ? activeMascot : String(stateCfg[key] || DEFAULT_UI_CFG[key] || '');
      btn.setAttribute('data-active', cur === val ? '1' : '0');
    }

    toggleRippleGlow.checked = Boolean(stateCfg.homeRipple !== false || stateCfg.homeGlow !== false);
    toggleHostI18n.checked = stateCfg.hostLocalization !== 'off';
    toggleContextMenu.checked = stateCfg.contextMenu !== false && stateCfg.contextMenu !== 'off';
    toggleTelemetry.checked = stateCfg.telemetryModule === 'on' || stateCfg.telemetryModule === 'auto';
  }

  async function persistFallbackStorage() {
    try {
      await chrome.storage.local.set({
        prismWebEnabled: stateEnabled,
        prismWebConfig: stateCfg,
      });
    } catch {}
  }

  async function sendToActiveTab(message) {
    if (activeTabId === null) return null;
    try {
      const res = await chrome.tabs.sendMessage(activeTabId, message);
      return res && typeof res === 'object' ? res : null;
    } catch {
      return null;
    }
  }

  async function init() {
    try {
      const saved = await chrome.storage.local.get(['prismWebEnabled', 'prismWebConfig']);
      if (typeof saved.prismWebEnabled === 'boolean') stateEnabled = saved.prismWebEnabled;
      if (saved.prismWebConfig && typeof saved.prismWebConfig === 'object') {
        stateCfg = { ...DEFAULT_UI_CFG, ...saved.prismWebConfig };
      }
    } catch {}

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (tab && typeof tab.id === 'number') {
        activeTabId = tab.id;
        const live = await sendToActiveTab({ type: 'GET_STATE' });
        if (live && live.ok) {
          tabConnected = true;
          if (typeof live.enabled === 'boolean') stateEnabled = live.enabled;
          if (live.cfg && typeof live.cfg === 'object') stateCfg = { ...stateCfg, ...live.cfg };
        }
      }
    } catch {}

    renderState();
  }

  async function applyPatch(patch) {
    stateCfg = { ...stateCfg, ...patch };
    renderState();
    await persistFallbackStorage();
    if (tabConnected) {
      const res = await sendToActiveTab({ type: 'PATCH_CONFIG', patch });
      if (res && res.ok && res.cfg) {
        stateCfg = { ...stateCfg, ...res.cfg };
        renderState();
      }
    }
  }

  masterToggleBtn.addEventListener('click', async () => {
    stateEnabled = !stateEnabled;
    renderState();
    await persistFallbackStorage();
    if (tabConnected) {
      const res = await sendToActiveTab({ type: 'SET_ENABLED', enabled: stateEnabled });
      if (res && res.ok && typeof res.enabled === 'boolean') {
        stateEnabled = res.enabled;
        renderState();
      }
    }
  });

  for (const btn of document.querySelectorAll('.seg-btn')) {
    btn.addEventListener('click', async () => {
      const key = btn.getAttribute('data-key');
      const val = btn.getAttribute('data-val');
      if (!key || !val) return;
      await applyPatch({ [key]: val });
    });
  }

  toggleRippleGlow.addEventListener('change', async () => {
    const on = toggleRippleGlow.checked;
    await applyPatch({
      homeRipple: on,
      ripple: on ? 'on' : 'off',
      homeGlow: on,
    });
  });

  toggleHostI18n.addEventListener('change', async () => {
    const on = toggleHostI18n.checked;
    await applyPatch({ hostLocalization: on ? 'auto' : 'off' });
  });

  toggleContextMenu.addEventListener('change', async () => {
    await applyPatch({ contextMenu: toggleContextMenu.checked });
  });

  toggleTelemetry.addEventListener('change', async () => {
    await applyPatch({ telemetryModule: toggleTelemetry.checked ? 'on' : 'off' });
  });

  openSettingsBtn.addEventListener('click', async () => {
    if (!tabConnected) return;
    openSettingsBtn.disabled = true;
    await sendToActiveTab({ type: 'OPEN_SETTINGS' });
    openSettingsBtn.disabled = false;
    window.close();
  });

  resetBtn.addEventListener('click', async () => {
    stateCfg = { ...DEFAULT_UI_CFG };
    renderState();
    await persistFallbackStorage();
    if (tabConnected) {
      const res = await sendToActiveTab({ type: 'RESET_CONFIG' });
      if (res && res.ok && res.cfg) {
        stateCfg = { ...stateCfg, ...res.cfg };
        renderState();
      }
    }
  });

  openSiteBtn.addEventListener('click', async () => {
    await chrome.tabs.create({ url: 'https://antigravity.google.com/' });
    window.close();
  });

  void init();
})();
