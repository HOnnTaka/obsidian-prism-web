// Obsidian Prism Web — 网页端 MAIN 世界 / 油猴脚本主引导与通道协调器
(function (root) {
  'use strict';

  const isTopFrame = (() => {
    try {
      return root.self === root.top;
    } catch {
      return false;
    }
  })();
  const currentHost = String(root.location?.hostname || '').toLowerCase();
  const isAllowedFrameHost =
    currentHost === 'antigravity.static.usercontent.goog' ||
    currentHost === 'antigravity.google.com';
  if (!isTopFrame && !isAllowedFrameHost) return;
  if (root.__agPrismWebLoaded) return;
  root.__agPrismWebLoaded = true;

  const win = typeof window !== 'undefined' ? window : root;
  const doc = typeof document !== 'undefined' ? document : null;
  const defaults = root.__agPrismWebDefaults || win.__agPrismWebDefaults;
  if (!defaults || !doc) return;

  const {
    VERSION,
    WEB_PORT_VERSION,
    ENABLED_STORAGE_KEY,
    CONFIG_STORAGE_KEY,
    DESKTOP_LOCKED_OFF_KEYS,
    DEFAULT_WEB_CONFIG,
    sanitizeWebConfig,
  } = defaults;

  const MSG_CHANNEL = 'obsidian-prism-web';
  const gm = root.__agPrismWebGm || win.__agPrismWebGm || null;

  // 缓存可选通道模块引用，支持运行期无刷新关闭再重新开启
  let cachedMascotRig = root.__agDualMascotRig || win.__agDualMascotRig || null;
  let cachedMascotArt = root.__agPrismMascotArt || win.__agPrismMascotArt || null;
  let cachedMascotHop = root.__agPrismMascotHop || win.__agPrismMascotHop || null;
  let cachedContextMenu = root.__agPrismContextMenu || win.__agPrismContextMenu || null;

  let currentEnabled = true;
  let currentConfig = sanitizeWebConfig(DEFAULT_WEB_CONFIG);
  let booted = false;
  let pendingChannelTimer = 0;
  let spaSettleTimers = [];
  let spaObserver = null;
  let spaLastUrl = String(win.location?.href || '');

  function safeCall(fn) {
    try {
      return typeof fn === 'function' ? fn() : undefined;
    } catch {
      return undefined;
    }
  }

  function mirrorGlobal(key, val) {
    if (val === undefined) return;
    try {
      root[key] = val;
    } catch {}
    try {
      if (win && win !== root) win[key] = val;
    } catch {}
  }

  function mirrorAllKnownGlobals() {
    const keys = [
      '__agDomBus',
      '__agPrismDomBus',
      '__agPrismReducedMotionGuard',
      '__agPrismFontCustomizer',
      '__agPrismTitleBarOverlay',
      '__agPrismRippleWorker',
      '__agCsI18nCore',
      '__agAnimatedIcons',
      '__agMotionEngine',
      '__agCsRippleCore',
      '__agPrismConvAura',
      '__agPrismSmoothCaret',
      '__agPrismHomeRippleHost',
      '__agPrismModelGlyphCrystal',
      '__agPrismStreamChoreography',
      '__agPrismRimCanvas',
      '__agCsUiMain',
      '__agCsLocales',
      '__agPrismI18nTr',
      '__agPrismI18nExtBeta4',
      '__agPrismSettingsPanel',
      '__agPrismSettingsExtBeta4',
      '__agPrismMascotHop',
      '__agDualMascotRig',
      '__agPrismMascotArt',
      '__agPrismHostEnhancer',
      '__agPrismContextMenu',
      '__agPrismHostI18nFactory',
      '__agPrismWebZhDict',
      '__agPrismCapsuleSkin',
      '__agVialCore',
      '__agCsPulseVialBridge',
      '__agPrismTelemetry',
      '__agPrismWebTelemetryCore',
      '__agPrismWebTelemetryProvider',
      '__agPrismMetricsCall',
    ];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = root[k] !== undefined ? root[k] : win[k];
      if (v !== undefined) mirrorGlobal(k, v);
    }
    const loc = root.__agCsLocales || win.__agCsLocales;
    if (loc && typeof loc === 'object') {
      loc.__isFullLocales = true;
      mirrorGlobal('__agCsLocales', loc);
    }
  }

  function readStorageJson(key) {
    if (gm && typeof gm.getValue === 'function') {
      try {
        const gmVal = gm.getValue(key, null);
        if (gmVal && typeof gmVal === 'object') return gmVal;
        if (typeof gmVal === 'string') {
          const parsed = JSON.parse(gmVal);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {}
    }
    try {
      const raw = win.localStorage?.getItem?.(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function readEnabledFlag() {
    if (gm && typeof gm.getValue === 'function') {
      try {
        const gmFlag = gm.getValue(ENABLED_STORAGE_KEY, null);
        if (typeof gmFlag === 'boolean') return gmFlag;
        if (gmFlag === '0' || gmFlag === 'false') return false;
        if (gmFlag === '1' || gmFlag === 'true') return true;
      } catch {}
    }
    try {
      const raw = win.localStorage?.getItem?.(ENABLED_STORAGE_KEY);
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {}
    return true;
  }

  function persistStateLocal(enabled, cfg) {
    const clean = sanitizeWebConfig(cfg);
    try {
      win.localStorage?.setItem?.(ENABLED_STORAGE_KEY, enabled ? '1' : '0');
      const cfgJson = JSON.stringify(clean);
      win.localStorage?.setItem?.(CONFIG_STORAGE_KEY, cfgJson);
      win.localStorage?.setItem?.('agClaudeStyle.settings.v3', cfgJson);
      win.localStorage?.setItem?.('ag-prism:lastFileConfig', cfgJson);
    } catch {}
    if (gm && typeof gm.setValue === 'function') {
      try {
        gm.setValue(ENABLED_STORAGE_KEY, Boolean(enabled));
        gm.setValue(CONFIG_STORAGE_KEY, clean);
      } catch {}
    }
  }

  function emitIsoSync(extra) {
    try {
      win.postMessage(
        Object.assign(
          {
            channel: MSG_CHANNEL,
            dir: 'main-to-iso',
            type: 'STATE_SYNC',
            enabled: currentEnabled,
            cfg: currentConfig,
          },
          extra || null
        ),
        win.location.origin
      );
    } catch {}
  }

  function applyEarlyRootAttrs(enabled, cfg) {
    const html = doc.documentElement;
    if (!html) return;
    if (!enabled) {
      html.removeAttribute('data-ag-prism-web');
      html.removeAttribute('data-ag-prism');
      html.removeAttribute('data-ag-cs-style');
      html.removeAttribute('data-ag-cs-telemetry');
      html.removeAttribute('data-ag-cs-telemetry-quota');
      return;
    }
    html.setAttribute('data-ag-prism-web', '1');
    html.setAttribute('data-ag-prism', WEB_PORT_VERSION);
    html.setAttribute('data-ag-cs-style', '1');
    html.setAttribute('data-ag-cs-palette', cfg.palette === 'claude' ? 'warm' : cfg.palette || 'obsidian');
    html.setAttribute('data-ag-cs-light-preset', cfg.lightPreset === 'crystal' ? 'crystal' : 'alabaster');
    html.setAttribute('data-ag-cs-accent', cfg.accentTone || 'follow');
    html.setAttribute('data-ag-cs-corners', cfg.cornerStyle || 'balanced');
    const telMode = cfg?.telemetryModule === 'on' || cfg?.telemetryModule === 'auto' ? cfg.telemetryModule : 'off';
    const quotaMode = cfg?.telemetryQuotaMode === 'both' ? 'both' : 'compact';
    html.setAttribute('data-ag-cs-telemetry', telMode);
    html.setAttribute('data-ag-cs-telemetry-quota', quotaMode);
  }

  function installOfflineBridges() {
    const offlineRepo = () =>
      Promise.resolve({
        ok: false,
        offline: true,
        isGitRepo: false,
        noRemote: true,
        hasRemote: false,
        branch: 'web',
        commit: 'web',
        shortHash: 'web',
        remoteUrl: '',
        hasUpdates: false,
        upToDate: true,
        updated: false,
        message: 'Web edition',
      });
    const repoStub = Object.assign(offlineRepo, {
      __prismBridgeReady: true,
      call: offlineRepo,
      request: offlineRepo,
      status: offlineRepo,
      pull: offlineRepo,
      sync: offlineRepo,
      dispose() {},
    });
    const thoughtStub = {
      __prismBridgeReady: true,
      call: () => Promise.resolve({ ok: false, offline: true }),
      cacheStats: () => Promise.resolve({ ok: false, offline: true }),
      clearCache: () => Promise.resolve({ ok: false, offline: true }),
      cancelTranslate: () => Promise.resolve({ ok: false, offline: true }),
      dispose() {},
    };
    const usageStub = {
      __prismBridgeReady: true,
      isOnline: () => false,
      fetchBatch: () => Promise.resolve({ ok: false, offline: true, records: [], summaries: [] }),
      listSummaries: () => Promise.resolve({ ok: false, offline: true, records: [], summaries: [] }),
      dispose() {},
    };
    mirrorGlobal('__agPrismRepoBridge', repoStub);
    mirrorGlobal('__agPrismThoughtBridge', thoughtStub);
    mirrorGlobal('__agPrismUsageBridge', usageStub);
  }

  function isZhLanguageSetting(cfg) {
    const raw = String(cfg?.language || cfg?.lang || 'auto').trim().toLowerCase().replace(/_/g, '-');
    if (!raw || raw === 'auto') {
      const nav = String(win.navigator?.language || 'zh-CN').toLowerCase().replace(/_/g, '-');
      return nav === 'zh' || /^zh-(?:cn|hans|sg)(?:-|$)/.test(nav);
    }
    return raw === 'zh' || raw === 'zh-cn' || raw === 'zh-hans' || /^zh-(?:cn|hans|sg)(?:-|$)/.test(raw);
  }

  function resolveHostI18nTargetMode(cfg) {
    const locMode = cfg?.hostLocalization || 'auto';
    if (locMode === 'off') return 'off';
    if (locMode === 'on') return 'on';
    return isZhLanguageSetting(cfg) ? 'auto' : 'none';
  }

  function cleanupMascotDom() {
    safeCall(() => (win.__agPrismMascotHop || root.__agPrismMascotHop)?.dispose?.());
    safeCall(() => (win.__agDualMascotRig || root.__agDualMascotRig)?.dispose?.(doc));
    safeCall(() => doc.getElementById('ag-prism-mascot-hop-style')?.remove());
    safeCall(() => {
      doc.querySelectorAll('.ag-cs-crab, .ag-cs-dual-stage, .ag-cs-crab-stage, .ag-cs-mascot-stage, .ag-v2-mascot-stage, .ag-v2-habitat-prop, .ag-prism-mascot-hop-layer').forEach((el) => {
        safeCall(() => el.__agMascotApi?.dispose?.());
        el.remove();
      });
    });
    safeCall(() => doc.querySelectorAll('[data-ag-cs-crab-anchor]').forEach((el) => el.removeAttribute('data-ag-cs-crab-anchor')));
    doc.documentElement?.removeAttribute('data-ag-cs-has-crab');
    doc.documentElement?.removeAttribute('data-ag-cs-mascot-drag');
  }

  function syncHostI18nChannel(cfg) {
    const factory = win.__agPrismHostI18nFactory || root.__agPrismHostI18nFactory;
    const dict = win.__agPrismWebZhDict || root.__agPrismWebZhDict;
    const existing = win.__agPrismHostI18n || root.__agPrismHostI18n;
    const targetMode = resolveHostI18nTargetMode(cfg);

    if (targetMode === 'none' || targetMode === 'off') {
      if (existing) {
        if (targetMode === 'off' && typeof existing.setMode === 'function') {
          safeCall(() => existing.setMode('off'));
        } else {
          safeCall(() => existing.destroy?.());
          try {
            delete win.__agPrismHostI18n;
            delete root.__agPrismHostI18n;
          } catch {}
        }
      }
      doc.documentElement?.removeAttribute('data-ag-prism-host-i18n');
      return;
    }

    if (!factory || typeof factory.mountHostI18n !== 'function' || !dict) return;
    if (existing && typeof existing.getStatus === 'function') {
      const st = existing.getStatus();
      if (st && st.status !== 'destroyed') {
        if (st.mode !== targetMode && typeof existing.setMode === 'function') {
          existing.setMode(targetMode);
        } else if (typeof existing.scan === 'function') {
          existing.scan();
        }
        return;
      }
    }
    const inst = factory.mountHostI18n({
      root: win,
      doc,
      mode: targetMode,
      dict,
    });
    if (inst) mirrorGlobal('__agPrismHostI18n', inst);
  }

  function syncMascotChannel(cfg) {
    const off = cfg?.mascot === 'off' || cfg?.mascot === false;
    if (off) {
      cleanupMascotDom();
      try {
        delete win.__agDualMascotRig;
        delete root.__agDualMascotRig;
      } catch {}
      return;
    }
    if (cachedMascotRig && !(win.__agDualMascotRig || root.__agDualMascotRig)) {
      mirrorGlobal('__agDualMascotRig', cachedMascotRig);
      if (cachedMascotArt) mirrorGlobal('__agPrismMascotArt', cachedMascotArt);
      if (cachedMascotHop) mirrorGlobal('__agPrismMascotHop', cachedMascotHop);
      safeCall(() => win.__agPrism?.sync?.());
    }
  }

  function syncContextMenuChannel(cfg) {
    const enabled = cfg?.contextMenu !== false && cfg?.contextMenu !== 'off';
    let ctx = win.__agPrismContextMenu || root.__agPrismContextMenu || cachedContextMenu;
    if (!enabled) {
      if (ctx && !ctx.getState?.()?.destroyed) {
        safeCall(() => ctx.sync?.({ enabled: false }));
      }
      return;
    }
    if ((!ctx || ctx.getState?.()?.destroyed) && typeof cachedContextMenu?.createContextMenuController === 'function') {
      ctx = cachedContextMenu.createContextMenuController();
      cachedContextMenu = ctx;
      mirrorGlobal('__agPrismContextMenu', ctx);
    }
    if (ctx && typeof ctx.sync === 'function') {
      ctx.sync({
        enabled: true,
        lang: cfg?.language || cfg?.lang || 'zh-CN',
        motionLevel: cfg?.motionLevel || 'standard',
      });
    }
  }

  function syncWorkbenchEnhancerChannel() {
    const api = win.__agPrism || root.__agPrism;
    if (api && typeof api.syncHostEnhancer === 'function') {
      safeCall(() => api.syncHostEnhancer());
    }
  }

  function syncTelemetryChannel(cfg) {
    const provider = win.__agPrismWebTelemetryProvider || root.__agPrismWebTelemetryProvider;
    const tel = win.__agPrismTelemetry || root.__agPrismTelemetry;
    const api = win.__agPrism || root.__agPrism;
    const telMode = cfg?.telemetryModule === 'on' || cfg?.telemetryModule === 'auto' ? cfg.telemetryModule : 'off';
    if (telMode === 'off') {
      safeCall(() => tel?.sync?.(Object.assign({}, cfg, { telemetryModule: 'off' })));
      safeCall(() => api?.detachTelemetry?.());
      safeCall(() => provider?.reset?.());
      return;
    }
    safeCall(() => provider?.install?.());
    safeCall(() => tel?.sync?.(Object.assign({}, cfg, { telemetryModule: telMode })));
    safeCall(() => api?.syncTelemetry?.());
  }

  function syncWebChannels(cfg) {
    if (!currentEnabled) return;
    const effective = sanitizeWebConfig(cfg);
    syncHostI18nChannel(effective);
    syncMascotChannel(effective);
    syncContextMenuChannel(effective);
    syncWorkbenchEnhancerChannel();
    syncTelemetryChannel(effective);
  }

  function scheduleChannelSync() {
    if (pendingChannelTimer) clearTimeout(pendingChannelTimer);
    pendingChannelTimer = setTimeout(() => {
      pendingChannelTimer = 0;
      const liveCfg = getLiveConfig();
      syncWebChannels(liveCfg);
    }, 16);
  }

  function getLiveConfig() {
    const api = win.__agPrism || root.__agPrism;
    const live = safeCall(() => api?.getState?.()?.cfg);
    if (live && typeof live === 'object') {
      return sanitizeWebConfig(live);
    }
    return sanitizeWebConfig(currentConfig);
  }

  function installSettingsBinding() {
    const handleSettingPayload = (rawJson) => {
      try {
        const msg = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
        if (!msg || typeof msg !== 'object') return;
        const patch = {};
        if (msg.action === 'patch-batch' && msg.entries && typeof msg.entries === 'object') {
          Object.assign(patch, msg.entries);
        } else if (typeof msg.key === 'string' && msg.key) {
          patch[msg.key] = msg.value;
        }
        if (!Object.keys(patch).length) return;
        for (let i = 0; i < DESKTOP_LOCKED_OFF_KEYS.length; i++) {
          const lockedKey = DESKTOP_LOCKED_OFF_KEYS[i];
          if (lockedKey in patch) patch[lockedKey] = 'off';
        }
        currentConfig = sanitizeWebConfig(Object.assign({}, currentConfig, patch));
        persistStateLocal(currentEnabled, currentConfig);
        emitIsoSync();
        scheduleChannelSync();
      } catch {}
    };
    mirrorGlobal('__agPrismSetting', handleSettingPayload);
    mirrorGlobal('__agClaudeStyleSetting', handleSettingPayload);
  }

  function clearSpaSettleHooks() {
    for (let i = 0; i < spaSettleTimers.length; i++) clearTimeout(spaSettleTimers[i]);
    spaSettleTimers = [];
    if (spaObserver) {
      safeCall(() => spaObserver.disconnect());
      spaObserver = null;
    }
  }

  function armSpaSettleHooks() {
    clearSpaSettleHooks();
    const runPass = () => {
      if (!currentEnabled) return;
      const api = win.__agPrism || root.__agPrism;
      safeCall(() => api?.sync?.());
      safeCall(() => (win.__agPrismHostI18n || root.__agPrismHostI18n)?.scan?.());
    };
    for (const ms of [120, 450, 1200, 2600]) {
      spaSettleTimers.push(setTimeout(runPass, ms));
    }
    if (typeof MutationObserver === 'function' && doc.body) {
      let debounce = 0;
      spaObserver = new MutationObserver(() => {
        if (!currentEnabled) return;
        const href = String(win.location?.href || '');
        const urlChanged = href !== spaLastUrl;
        if (urlChanged) spaLastUrl = href;
        const hasHome = Boolean(doc.querySelector('.agy-home'));
        const hasStyleAttr = doc.documentElement?.hasAttribute('data-ag-cs-style');
        if (urlChanged || !hasStyleAttr || (hasHome && !doc.querySelector('.agy-home .ag-cs-ripple-canvas'))) {
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => {
            debounce = 0;
            applyEarlyRootAttrs(true, currentConfig);
            runPass();
            syncWebChannels(getLiveConfig());
          }, 80);
        }
      });
      spaObserver.observe(doc.body, { childList: true, subtree: true });
    }
  }

  function mountRuntimeNow(silent = false) {
    if (!currentEnabled || !doc.body) return;
    if (currentConfig.mascot !== 'off' && currentConfig.mascot !== false) {
      if (cachedMascotRig) mirrorGlobal('__agDualMascotRig', cachedMascotRig);
      if (cachedMascotArt) mirrorGlobal('__agPrismMascotArt', cachedMascotArt);
      if (cachedMascotHop) mirrorGlobal('__agPrismMascotHop', cachedMascotHop);
    }
    mirrorAllKnownGlobals();
    installOfflineBridges();
    installSettingsBinding();

    const bootCfg = sanitizeWebConfig(
      Object.assign({}, currentConfig, {
        binding: '__agPrismSetting',
        codeHash: WEB_PORT_VERSION,
      })
    );
    if (bootCfg.telemetryModule === 'on' || bootCfg.telemetryModule === 'auto') {
      safeCall(() => (win.__agPrismWebTelemetryProvider || root.__agPrismWebTelemetryProvider)?.install?.());
    }
    applyEarlyRootAttrs(true, bootCfg);

    const existing = win.__agPrism || root.__agPrism;
    if (existing && existing.version === VERSION && typeof existing.refreshConfig === 'function') {
      existing.refreshConfig(bootCfg);
    } else if (typeof (root.__agCsUiMain || win.__agCsUiMain) === 'function') {
      (root.__agCsUiMain || win.__agCsUiMain)(bootCfg);
      mirrorGlobal('__agPrism', win.__agPrism || root.__agPrism);
      mirrorGlobal('__agClaudeStyle', win.__agPrism || root.__agPrism);
    }

    booted = true;
    const liveCfg = getLiveConfig();
    currentConfig = liveCfg;
    syncWebChannels(liveCfg);
    armSpaSettleHooks();
    if (!silent) emitIsoSync();
  }

  function teardownRuntime() {
    clearSpaSettleHooks();
    if (pendingChannelTimer) {
      clearTimeout(pendingChannelTimer);
      pendingChannelTimer = 0;
    }
    safeCall(() => (win.__agPrismTelemetry || root.__agPrismTelemetry)?.destroy?.());
    safeCall(() => (win.__agCsPulseBridgeInst || root.__agCsPulseBridgeInst)?.destroy?.());
    safeCall(() => (win.__agPrismWebTelemetryProvider || root.__agPrismWebTelemetryProvider)?.reset?.());
    safeCall(() => doc.querySelectorAll('#ag-prism-pulse-bar, [data-ag-prism-fallback="1"]').forEach((el) => el.remove()));
    safeCall(() => (win.__agPrismHostI18n || root.__agPrismHostI18n)?.destroy?.());
    safeCall(() => (win.__agPrismContextMenu || root.__agPrismContextMenu)?.destroy?.());
    safeCall(() => (win.__agPrism || root.__agPrism)?.destroy?.());
    cleanupMascotDom();
    applyEarlyRootAttrs(false, currentConfig);
    try {
      delete win.__agPrism;
      delete root.__agPrism;
      delete win.__agClaudeStyle;
      delete root.__agClaudeStyle;
      delete win.__agPrismHostI18n;
      delete root.__agPrismHostI18n;
    } catch {}
    booted = false;
  }

  function applyConfigPatch(patch, replaceAll = false, silent = false) {
    if (!patch || typeof patch !== 'object') return getStateSnapshot();
    const base = replaceAll ? DEFAULT_WEB_CONFIG : currentConfig;
    const next = sanitizeWebConfig(Object.assign({}, base, patch));
    currentConfig = next;
    persistStateLocal(currentEnabled, currentConfig);
    if (currentEnabled) {
      applyEarlyRootAttrs(true, currentConfig);
      const api = win.__agPrism || root.__agPrism;
      if (api) {
        if (!replaceAll && typeof api.saveSettingsBatch === 'function') {
          api.saveSettingsBatch(patch);
          safeCall(() => api.sync?.());
        } else if (typeof api.refreshConfig === 'function') {
          api.refreshConfig(Object.assign({}, currentConfig, { binding: '__agPrismSetting' }));
        }
      } else if (doc.body && !booted) {
        mountRuntimeNow();
      }
      syncWebChannels(getLiveConfig());
    }
    if (!silent) emitIsoSync();
    return getStateSnapshot();
  }

  function setEnabled(nextEnabled, silent = false) {
    const flag = Boolean(nextEnabled);
    currentEnabled = flag;
    persistStateLocal(currentEnabled, currentConfig);
    if (flag) {
      applyEarlyRootAttrs(true, currentConfig);
      if (doc.body) {
        mountRuntimeNow(silent);
      } else {
        waitForBodyAndMount();
      }
    } else {
      teardownRuntime();
    }
    if (!silent) emitIsoSync();
    return getStateSnapshot();
  }

  function resetConfig() {
    return applyConfigPatch(DEFAULT_WEB_CONFIG, true);
  }

  function waitForCondition(checkFn, timeoutMs = 2400) {
    return new Promise((resolve) => {
      const start = Date.now();
      const step = () => {
        const val = safeCall(checkFn);
        if (val) return resolve(val);
        if (Date.now() - start >= timeoutMs) return resolve(null);
        setTimeout(step, 50);
      };
      step();
    });
  }

  async function openSettings() {
    if (!currentEnabled) setEnabled(true);
    if (!doc.body) return { ok: false, reason: 'no-body' };

    let dlg = doc.querySelector('[role="dialog"]');
    if (!dlg) {
      const settingsBtn =
        doc.querySelector('[data-testid="settings-button"]') ||
        Array.from(doc.querySelectorAll('aside button, nav button, button')).find((b) =>
          /^(?:settings|设置|偏好设置)$/i.test(String(b.textContent || '').trim())
        );
      if (!settingsBtn) return { ok: false, reason: 'settings-button-not-found' };
      settingsBtn.click();
      dlg = await waitForCondition(() => doc.querySelector('[role="dialog"]'), 2200);
      if (!dlg) return { ok: false, reason: 'dialog-timeout' };
    }

    const appBtn = await waitForCondition(() => {
      const buttons = Array.from(dlg.querySelectorAll('button, [role="tab"]'));
      return buttons.find((b) => /^(?:appearance|外观|外觀)$/i.test(String(b.textContent || '').trim())) || null;
    }, 1800);
    if (appBtn) appBtn.click();

    const sec = await waitForCondition(() => {
      const api = win.__agPrism || root.__agPrism;
      safeCall(() => api?.sync?.());
      return doc.getElementById('ag-cs-settings-sec');
    }, 2400);

    if (!sec) return { ok: false, reason: 'prism-section-not-mounted' };
    const foldBtn = sec.querySelector('[aria-expanded="false"], .ag-cs-settings-fold-btn');
    if (foldBtn && foldBtn.getAttribute('aria-expanded') === 'false') {
      foldBtn.click();
    }
    safeCall(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    return { ok: true, mounted: true };
  }

  function getStateSnapshot() {
    return {
      ok: true,
      version: WEB_PORT_VERSION,
      enabled: currentEnabled,
      cfg: sanitizeWebConfig(currentConfig),
    };
  }

  function handleIsoMessage(ev) {
    if (!ev || ev.source !== win || ev.origin !== win.location.origin) return;
    const d = ev.data;
    if (!d || typeof d !== 'object' || d.channel !== MSG_CHANNEL || d.dir !== 'iso-to-main') return;
    const reply = (payload) => {
      try {
        win.postMessage(
          Object.assign(
            {
              channel: MSG_CHANNEL,
              dir: 'main-to-iso',
              replyTo: d.reqId || null,
            },
            payload
          ),
          win.location.origin
        );
      } catch {}
    };

    if (d.type === 'HYDRATE_FROM_STORAGE') {
      const nextEnabled = typeof d.enabled === 'boolean' ? d.enabled : currentEnabled;
      const nextCfg = d.cfg && typeof d.cfg === 'object' ? sanitizeWebConfig(d.cfg) : currentConfig;
      const enabledChanged = nextEnabled !== currentEnabled;
      const cfgChanged = JSON.stringify(nextCfg) !== JSON.stringify(currentConfig);
      if (!enabledChanged && !cfgChanged) {
        reply(getStateSnapshot());
        return;
      }
      if (cfgChanged) {
        currentConfig = nextCfg;
      }
      if (enabledChanged) {
        setEnabled(nextEnabled, true);
      } else if (cfgChanged) {
        applyConfigPatch(nextCfg, true, true);
      }
      reply(getStateSnapshot());
      return;
    }
    if (d.type === 'GET_STATE') {
      reply(getStateSnapshot());
      return;
    }
    if (d.type === 'SET_ENABLED') {
      reply(setEnabled(d.enabled));
      return;
    }
    if (d.type === 'PATCH_CONFIG') {
      reply(applyConfigPatch(d.patch, false));
      return;
    }
    if (d.type === 'RESET_CONFIG') {
      reply(resetConfig());
      return;
    }
    if (d.type === 'OPEN_SETTINGS') {
      (async () => {
        const res = await openSettings();
        reply(Object.assign(getStateSnapshot(), res || {}));
      })();
    }
  }

  let bodyWaitBound = false;
  function waitForBodyAndMount() {
    if (doc.body) {
      mountRuntimeNow();
      return;
    }
    if (bodyWaitBound) return;
    bodyWaitBound = true;
    const onReady = () => {
      if (!doc.body) return;
      doc.removeEventListener('DOMContentLoaded', onReady);
      doc.removeEventListener('readystatechange', onReady);
      bodyWaitBound = false;
      if (currentEnabled) mountRuntimeNow();
    };
    doc.addEventListener('DOMContentLoaded', onReady);
    doc.addEventListener('readystatechange', onReady);
  }

  // 初始化状态：尽可能在 document_start 阶段挂载根属性避免闪烁
  currentEnabled = readEnabledFlag();
  currentConfig = sanitizeWebConfig(readStorageJson(CONFIG_STORAGE_KEY));
  applyEarlyRootAttrs(currentEnabled, currentConfig);

  win.addEventListener('message', handleIsoMessage);

  // 油猴脚本菜单快捷注册
  if (gm && typeof gm.registerMenuCommand === 'function') {
    safeCall(() =>
      gm.registerMenuCommand('切换 Obsidian Prism 美化开关', () => {
        setEnabled(!currentEnabled);
      })
    );
    safeCall(() =>
      gm.registerMenuCommand('打开 Obsidian Prism 外观设置', () => {
        void openSettings();
      })
    );
    safeCall(() =>
      gm.registerMenuCommand('切换实时上下文遥测（水瓶与配额）', () => {
        const nextMode = currentConfig.telemetryModule === 'off' ? 'on' : 'off';
        applyConfigPatch({ telemetryModule: nextMode });
      })
    );
    safeCall(() =>
      gm.registerMenuCommand('恢复 Obsidian Prism 默认配置', () => {
        resetConfig();
      })
    );
  }

  const webApi = {
    version: WEB_PORT_VERSION,
    isEnabled: () => currentEnabled,
    setEnabled,
    getConfig: () => getLiveConfig(),
    patchConfig: (patch) => applyConfigPatch(patch, false),
    resetConfig,
    openSettings,
    syncChannels: () => syncWebChannels(getLiveConfig()),
  };
  mirrorGlobal('__agPrismWeb', webApi);

  if (currentEnabled) {
    waitForBodyAndMount();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
