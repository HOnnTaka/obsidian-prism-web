// Obsidian Prism Web — 默认配置与桌面专属模块锁闭表
(function (root) {
  'use strict';

  /** 桌面端守护进程 / 本地文件专属、在网页端永久锁闭为 off 的配置键 */
  const DESKTOP_LOCKED_OFF_KEYS = Object.freeze([
    'effortSliderModule',
    'periodicModelPicker',
    'thoughtTranslate',
    'omniModule',
    'sidebarStudio',
    'projectPartitions',
    'autoUpdate',
  ]);

  /** 对齐用户桌面端 config.json 的网页默认配置 */
  const DEFAULT_WEB_CONFIG = Object.freeze({
    language: 'zh-CN',
    lang: 'zh-CN',
    palette: 'obsidian',
    lightPreset: 'alabaster',
    darkAuraStyle: 'neon',
    motionLevel: 'standard',
    performanceMode: 'performance',
    ignoreReducedMotion: false,
    targetFps: '60',
    telemetryModule: 'off',
    telemetryQuotaMode: 'compact',
    effortSliderModule: 'off',
    effortMemory: 'on',
    periodicModelPicker: 'off',
    thoughtTranslate: 'off',
    thoughtTrigger: 'expand',
    thoughtView: 'immersive',
    homeLayout: 'classic',
    homeMode: 'classic',
    homeRipple: true,
    homeGlow: true,
    convRipple: 'subtle',
    ripple: 'on',
    composerRestyle: true,
    composer: 'on',
    placeholderStyle: 'studio',
    promptStyle: 'studio',
    mascot: 'quad',
    logoInk: 'accent',
    sidebarRestyle: true,
    sidebar: 'on',
    sidebarCompact: false,
    sidebarNavFold: 'on',
    projectPartitions: 'off',
    smoothCaret: true,
    scrollBottomMotion: 'smooth',
    contextMenu: true,
    accentTone: 'follow',
    cornerStyle: 'balanced',
    chatFont: 'default',
    chatFontCustom: '',
    codeFont: 'default',
    codeFontCustom: '',
    codeLigatures: true,
    ambientIntensity: '70',
    darkAura: 'balanced',
    omniModule: 'off',
    linkTarget: 'external',
    sidebarStudio: 'off',
    hostLocalization: 'auto',
    autoUpdate: 'off',
    updateChannel: 'beta',
    autoArchiveOnExit: false,
  });

  function sanitizeWebConfig(raw) {
    const out = Object.assign({}, DEFAULT_WEB_CONFIG, raw && typeof raw === 'object' ? raw : {});
    if (out.homeLayout === 'studio' || out.homeMode === 'studio') {
      out.homeLayout = 'classic';
      out.homeMode = 'classic';
    }
    out.telemetryModule =
      out.telemetryModule === 'on' || out.telemetryModule === 'auto' ? out.telemetryModule : 'off';
    out.telemetryQuotaMode = out.telemetryQuotaMode === 'both' ? 'both' : 'compact';
    for (let i = 0; i < DESKTOP_LOCKED_OFF_KEYS.length; i++) {
      out[DESKTOP_LOCKED_OFF_KEYS[i]] = 'off';
    }
    if (out.lang && !out.language) out.language = out.lang;
    if (out.language && !out.lang) out.lang = out.language;
    return out;
  }

  const api = Object.freeze({
    VERSION: '1.0.9-beta.2',
    WEB_PORT_VERSION: '1.1.0-web',
    ENABLED_STORAGE_KEY: 'ag-prism-web:enabled',
    CONFIG_STORAGE_KEY: 'ag-prism:config',
    DESKTOP_LOCKED_OFF_KEYS,
    DEFAULT_WEB_CONFIG,
    sanitizeWebConfig,
  });

  root.__agPrismWebDefaults = api;
  if (typeof window !== 'undefined' && window !== root) {
    window.__agPrismWebDefaults = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
