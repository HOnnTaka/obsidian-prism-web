// Obsidian Prism Web — 零依赖构建脚本（输出 Chrome MV3 扩展与 Tampermonkey 用户脚本）
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { generateIcons } from './generate-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_UPSTREAM_DIR = path.join(ROOT_DIR, 'vendor', 'obsidian-prism');

function parseArgs(argv) {
  let sourceDir = process.env.OBSIDIAN_PRISM_SOURCE
    ? path.resolve(process.env.OBSIDIAN_PRISM_SOURCE)
    : DEFAULT_UPSTREAM_DIR;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source' && argv[i + 1]) {
      sourceDir = path.resolve(argv[++i]);
    }
  }
  return { sourceDir };
}

function assertExists(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required source file: ${filePath}`);
  }
}

function escapeJsonForParse(obj) {
  const json = JSON.stringify(obj)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return JSON.stringify(json);
}

function readUpstreamText(sourceDir, relPath) {
  const fullPath = path.join(sourceDir, ...relPath.split('/'));
  assertExists(fullPath);
  return fs.readFileSync(fullPath, 'utf8');
}

function patchExactOnce(code, target, replacement, label) {
  const idx = code.indexOf(target);
  if (idx === -1) {
    throw new Error(`Expected patch target not found in ${label}: ${target}`);
  }
  return code.slice(0, idx) + replacement + code.slice(idx + target.length);
}

function patchUpstreamForWeb(relPath, code) {
  // 在启用 Trusted Types 的网页端 DOMParser 可能抛错进入 createElementNS 降级分支；SVGElement.className 为只读 getter
  if (relPath === 'model-glyph-crystal.js') {
    return patchExactOnce(
      code,
      "if (k === 'class') e.className = v; sa(e, k, v);",
      "sa(e, k, v);",
      relPath
    );
  }
  if (relPath === 'ui-runtime.js') {
    let out = patchExactOnce(
      code,
      'animSvg.className = `ag-anim-icon ag-icon-${iconName}`;',
      "sa(animSvg, 'class', `ag-anim-icon ag-icon-${iconName}`);",
      relPath
    );
    out = patchExactOnce(
      out,
      "['telemetryModule', 'on|off', 'auto'],",
      "['telemetryModule', 'auto|on', 'off'],",
      relPath
    );
    out = patchExactOnce(
      out,
      "const getTelemetryMode = () => aoMode('telemetryModule'),",
      "const getTelemetryMode = () => pickOf(cfg.telemetryModule, 'auto|on', 'off'),",
      relPath
    );
    return out;
  }
  if (relPath === 'settings-panel.js') {
    let out = patchExactOnce(
      code,
      "if (p === 'class') e.className = String(v); e.setAttribute?.(p, String(v));",
      "e.setAttribute?.(p, String(v));",
      relPath
    );
    out = patchExactOnce(
      out,
      "if (k === 'class') e.className = v; e.setAttribute?.(k, v);",
      "e.setAttribute?.(k, v);",
      relPath
    );
    out = patchExactOnce(
      out,
      'telemetryModule: S_AUTO,',
      "telemetryModule: mkSp(['auto', 'on', 'off'], 'off'),",
      relPath
    );
    return out;
  }
  if (relPath === 'vendor/pulse-dashboard/inline-fallback.js') {
    return patchExactOnce(
      code,
      "let md='auto',qm='compact'",
      "let md='off',qm='compact'",
      relPath
    );
  }
  if (relPath === 'dual-mascot-rig.js') {
    // 浏览器任意缩放率（如 90% => dpr=0.9）或 125%/150% DPI 下，小数 dpr 会导致逐行 fillRect 产生半透明抗锯齿横缝；锁定整数 1 或 2
    return patchExactOnce(
      code,
      'const readDpr = () => min((win?.devicePixelRatio) || 1, isPerf() ? 1 : 2);',
      'const readDpr = () => { const r = Number(win?.devicePixelRatio) || 1; return isPerf() ? 1 : r >= 1.5 ? 2 : 1; };',
      relPath
    );
  }
  return code;
}

function concatParts(parts, banner = '') {
  const chunks = [];
  if (banner) chunks.push(banner);
  for (const part of parts) {
    const trimmed = String(part.code || '').trim();
    if (!trimmed) continue;
    chunks.push(`/* === ${part.name} === */\n${trimmed}\n;`);
  }
  return chunks.join('\n\n') + '\n';
}

function loadCjsModuleIsolated(filePath) {
  assertExists(filePath);
  const code = fs.readFileSync(filePath, 'utf8');
  const mod = { exports: {} };
  const fn = vm.runInNewContext(`(function(module, exports, globalThis, window){ ${code}\n})`, {
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    Math,
    Date,
  });
  const fakeWin = {};
  fn(mod, mod.exports, fakeWin, fakeWin);
  return mod.exports;
}

function buildCssBundle(sourceDir, require) {
  const flattenPath = path.join(sourceDir, 'src', 'compiler', 'css-flatten.cjs');
  const packPath = path.join(sourceDir, 'src', 'compiler', 'css-pack.cjs');
  assertExists(flattenPath);
  assertExists(packPath);
  const { flattenNestedCss } = require(flattenPath);
  const { minifyCss } = require(packPath);

  const upstreamCss = readUpstreamText(sourceDir, 'style.css');
  const flattened = flattenNestedCss(upstreamCss);
  const minified = minifyCss(flattened);
  const webOverrides = fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-overrides.css'), 'utf8');
  return `${minified}\n\n/* === Obsidian Prism Web Overrides === */\n${webOverrides}\n`;
}

function buildCoreJs(sourceDir) {
  const coreFiles = [
    'src/runtime/dom-bus.js',
    'src/runtime/reduced-motion-guard.js',
    'src/runtime/font-customizer.js',
    'src/runtime/titlebar-overlay.js',
    'src/runtime/ripple-worker.js',
    'i18n-core.js',
    'animated-icons.js',
    'motion-engine.js',
    'ripple-core.js',
    'conv-aura.js',
    'smooth-caret.js',
    'home-ripple-host.js',
    'model-glyph-crystal.js',
    'stream-choreography.js',
    'prism-rim-canvas.js',
    'ui-runtime.js',
  ];
  const parts = coreFiles.map((rel) => ({
    name: rel,
    code: patchUpstreamForWeb(rel, readUpstreamText(sourceDir, rel)),
  }));
  return concatParts(parts, '// Obsidian Prism Web — Core Runtime Modules (GPL-3.0-only)');
}

function buildAddonsJs(sourceDir) {
  const trData = loadCjsModuleIsolated(path.join(sourceDir, 'src', 'runtime', 'i18n-tr-locale.js'));
  const extBeta4 = loadCjsModuleIsolated(path.join(sourceDir, 'src', 'runtime', 'i18n-ext-beta4.js'));

  const trShim = `(() => {
  const d = JSON.parse(${escapeJsonForParse(trData)});
  globalThis.__agPrismI18nTr = d;
  if (typeof window !== 'undefined') window.__agPrismI18nTr = d;
})();`;

  const extBeta4Shim = `(() => {
  const L = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr'];
  const I = Object.fromEntries(L.map((l, i) => [l, i]));
  const T = JSON.parse(${escapeJsonForParse(extBeta4.TABLE || {})});
  const n = (l) => {
    const r = typeof l === 'string' ? l.trim().toLowerCase().replace(/_/g, '-') : '';
    if (!r || r === 'auto') return 'en';
    if (r === 'zh-tw' || r === 'zh-hk' || r === 'zh-mo' || r === 'zh-hant' || r.startsWith('zh-hant-')) return 'zh-TW';
    if (r === 'zh' || r === 'zh-cn' || r === 'zh-hans' || r.startsWith('zh-') || r === 'yue' || r.startsWith('yue-')) return 'zh-CN';
    if (r === 'tr' || r.startsWith('tr-') || r === 'turkish' || r === 'türkçe' || r === 'turkce') return 'tr';
    for (const c of ['ja', 'ko', 'es', 'fr', 'de']) if (r === c || r.startsWith(c + '-')) return c;
    return 'en';
  };
  const g = (l) => {
    const x = I[n(l)] ?? 2;
    const o = {};
    for (const k of Object.keys(T)) o[k] = T[k][x];
    return o;
  };
  const a = {
    LOCALES: L,
    TABLE: T,
    normalizeLocale: n,
    getStrings: g,
    mergeIntoUiStrings: (b, l) => Object.assign({}, b || {}, g(l)),
  };
  globalThis.__agPrismI18nExtBeta4 = a;
  if (typeof window !== 'undefined') window.__agPrismI18nExtBeta4 = a;
})();`;

  const localesMarkFull = `(() => {
  const loc = globalThis.__agCsLocales || (typeof window !== 'undefined' ? window.__agCsLocales : null);
  if (loc && typeof loc === 'object') {
    loc.__isFullLocales = true;
    globalThis.__agCsLocales = loc;
    if (typeof window !== 'undefined') window.__agCsLocales = loc;
  }
})();`;

  const parts = [
    { name: 'src/runtime/i18n-tr-locale.js (browser-shim)', code: trShim },
    { name: 'i18n-locales.js', code: readUpstreamText(sourceDir, 'i18n-locales.js') },
    { name: 'locales-full-flag', code: localesMarkFull },
    { name: 'assets/brand-mark-svg.js', code: readUpstreamText(sourceDir, 'assets/brand-mark-svg.js') },
    { name: 'vendor/clawd-mascot/tavern-atlas-data.js', code: readUpstreamText(sourceDir, 'vendor/clawd-mascot/tavern-atlas-data.js') },
    { name: 'vendor/clawd-mascot/octopath-stage-webgl.js', code: readUpstreamText(sourceDir, 'vendor/clawd-mascot/octopath-stage-webgl.js') },
    { name: 'src/runtime/i18n-ext-beta4.js (browser-shim)', code: extBeta4Shim },
    { name: 'settings-panel.js', code: patchUpstreamForWeb('settings-panel.js', readUpstreamText(sourceDir, 'settings-panel.js')) },
    { name: 'src/runtime/settings-ext-beta4.js', code: readUpstreamText(sourceDir, 'src/runtime/settings-ext-beta4.js') },
    { name: 'src/runtime/mascot-hop-transition.js', code: readUpstreamText(sourceDir, 'src/runtime/mascot-hop-transition.js') },
    { name: 'dual-mascot-rig.js', code: patchUpstreamForWeb('dual-mascot-rig.js', readUpstreamText(sourceDir, 'dual-mascot-rig.js')) },
    { name: 'host-workbench-enhancer.js', code: readUpstreamText(sourceDir, 'host-workbench-enhancer.js') },
    { name: 'context-menu-btw.js', code: readUpstreamText(sourceDir, 'context-menu-btw.js') },
    { name: 'vendor/host-i18n/reverse-patterns.js', code: readUpstreamText(sourceDir, 'vendor/host-i18n/reverse-patterns.js') },
    { name: 'vendor/host-i18n/host-i18n-runtime.js', code: readUpstreamText(sourceDir, 'vendor/host-i18n/host-i18n-runtime.js') },
  ];
  return concatParts(parts, '// Obsidian Prism Web — Addon Channels (Settings, Mascot, Enhancer, ContextMenu, Host i18n)');
}

function buildTelemetryCoreBundle(sourceDir) {
  const esmFiles = [
    'vendor/pulse-dashboard/sidecars/panel/context.mjs',
    'vendor/pulse-dashboard/sidecars/panel/rate-quality.mjs',
    'vendor/pulse-dashboard/sidecars/panel/metrics.mjs',
    'vendor/pulse-dashboard/sidecars/panel/delegation.mjs',
  ];
  const stripped = esmFiles.map((rel) => {
    const raw = readUpstreamText(sourceDir, rel);
    const cleaned = raw
      .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
      .replace(/^\s*export\s+(?=(?:const|let|var|function|class)\b)/gm, '');
    return `/* --- ${rel} --- */\n${cleaned.trim()}`;
  });
  return `((root) => {
  'use strict';
${stripped.join('\n\n')}

  const api = Object.freeze({
    formatModelName,
    modelContextReference,
    modelContextCapacity,
    contextMetrics,
    safeContext,
    classifyRates,
    seconds,
    tokenCount,
    requestCacheMetrics,
    trajectoryMetrics,
    quotaMetrics,
    conversationId,
    normalizeConversationId,
    delegatedIds,
  });
  try { root.__agPrismWebTelemetryCore = api; } catch {}
  try { if (typeof window !== 'undefined' && window !== root) window.__agPrismWebTelemetryCore = api; } catch {}
})(typeof globalThis !== 'undefined' ? globalThis : window);`;
}

function buildTelemetryJs(sourceDir) {
  const providerCode = fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-telemetry-provider.js'), 'utf8');
  const parts = [
    { name: 'vendor/pulse-dashboard/capsule-skin.js', code: readUpstreamText(sourceDir, 'vendor/pulse-dashboard/capsule-skin.js') },
    { name: 'vial-core.js', code: readUpstreamText(sourceDir, 'vial-core.js') },
    { name: 'pulse-vial-bridge.js', code: readUpstreamText(sourceDir, 'pulse-vial-bridge.js') },
    {
      name: 'vendor/pulse-dashboard/inline-fallback.js',
      code: patchUpstreamForWeb(
        'vendor/pulse-dashboard/inline-fallback.js',
        readUpstreamText(sourceDir, 'vendor/pulse-dashboard/inline-fallback.js')
      ),
    },
    { name: 'telemetry-core (bundled)', code: buildTelemetryCoreBundle(sourceDir) },
    { name: 'src/web-telemetry-provider.js', code: providerCode },
  ];
  return concatParts(
    parts,
    '// Obsidian Prism Web — Telemetry Vial, Metrics Core & Read-Only Browser Provider (Default Off, GPL-3.0-only)'
  );
}

function buildI18nDictJs(sourceDir) {
  const upstreamDict = JSON.parse(readUpstreamText(sourceDir, 'vendor/host-i18n/zh-CN.json'));
  const extraDict = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-i18n-extra.json'), 'utf8'));

  const mergedExact = Object.assign({}, extraDict.exact || {}, upstreamDict.exact || {});
  const seenRegex = new Set();
  const mergedPatterns = [];
  for (const item of [...(upstreamDict.patterns || []), ...(extraDict.patterns || [])]) {
    if (!item || typeof item.regex !== 'string' || seenRegex.has(item.regex)) continue;
    seenRegex.add(item.regex);
    mergedPatterns.push(item);
  }
  const merged = {
    exact: mergedExact,
    patterns: mergedPatterns,
  };

  return `// Obsidian Prism Web — Merged zh-CN Localization Dictionary
(() => {
  'use strict';
  const dict = JSON.parse(${escapeJsonForParse(merged)});
  globalThis.__agPrismWebZhDict = dict;
  if (typeof window !== 'undefined') window.__agPrismWebZhDict = dict;
})();
`;
}

function buildWebBootstrapJs() {
  const defaultsCode = fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-defaults.js'), 'utf8');
  const bootstrapCode = fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-bootstrap.js'), 'utf8');
  return concatParts(
    [
      { name: 'src/web-defaults.js', code: defaultsCode },
      { name: 'src/web-bootstrap.js', code: bootstrapCode },
    ],
    '// Obsidian Prism Web — Bootstrap & Channel Coordinator'
  );
}

function buildUserscript({ cssBundle, coreJs, addonsJs, telemetryJs, dictJs, bootstrapJs }) {
  const header = `// ==UserScript==
// @name         Obsidian Prism Web — 黑曜棱镜网页版
// @namespace    https://github.com/RMvdesi/obsidian-prism
// @version      1.1.0
// @description  非官方 GPL-3.0 网页移植版：将 Obsidian Prism（黑曜棱镜）光学主题、WebGL2 字符涟漪、毛玻璃输入区、4 只像素桌宠、界面中文化与可选 512K 实时上下文水瓶/配额遥测（默认关闭）带到 antigravity.google.com。
// @author       Web port built upon Obsidian Prism by @RMvdesi
// @license      GPL-3.0-only
// @match        https://antigravity.google.com/*
// @match        https://antigravity.static.usercontent.goog/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// ==/UserScript==
`;

  const cssInjectCode = `(() => {
  const cssText = ${JSON.stringify(cssBundle)};
  const injectStyleFallback = () => {
    const root = document.head || document.documentElement;
    if (!root) return false;
    if (document.getElementById('ag-prism-web-style')) return true;
    const st = document.createElement('style');
    st.id = 'ag-prism-web-style';
    st.textContent = cssText;
    root.appendChild(st);
    return true;
  };
  try {
    if (typeof GM_addStyle === 'function') {
      GM_addStyle(cssText);
    } else if (!injectStyleFallback()) {
      document.addEventListener('DOMContentLoaded', injectStyleFallback, { once: true });
    }
  } catch {
    if (!injectStyleFallback()) {
      document.addEventListener('DOMContentLoaded', injectStyleFallback, { once: true });
    }
  }
  const gmAdapter = {
    getValue: (k, d) => (typeof GM_getValue === 'function' ? GM_getValue(k, d) : d),
    setValue: (k, v) => { if (typeof GM_setValue === 'function') GM_setValue(k, v); },
    registerMenuCommand: (t, fn) => { if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(t, fn); },
  };
  globalThis.__agPrismWebGm = gmAdapter;
  if (typeof window !== 'undefined') window.__agPrismWebGm = gmAdapter;
  try {
    if (typeof unsafeWindow !== 'undefined' && unsafeWindow) {
      unsafeWindow.__agPrismWebGm = gmAdapter;
    }
  } catch {}
})();`;

  return (
    header +
    '\n(function () {\n  \'use strict\';\n\n' +
    cssInjectCode +
    '\n\n' +
    coreJs +
    '\n' +
    addonsJs +
    '\n' +
    telemetryJs +
    '\n' +
    dictJs +
    '\n' +
    bootstrapJs +
    '\n})();\n'
  );
}

function copyExtensionStaticAssets(extDir) {
  const popupOutDir = path.join(extDir, 'popup');
  const contentOutDir = path.join(extDir, 'content');
  const assetsOutDir = path.join(extDir, 'assets');
  fs.mkdirSync(popupOutDir, { recursive: true });
  fs.mkdirSync(contentOutDir, { recursive: true });
  fs.mkdirSync(assetsOutDir, { recursive: true });

  fs.copyFileSync(path.join(ROOT_DIR, 'src', 'extension', 'manifest.json'), path.join(extDir, 'manifest.json'));
  fs.copyFileSync(path.join(ROOT_DIR, 'src', 'extension', 'bridge-isolated.js'), path.join(contentOutDir, 'bridge-isolated.js'));
  for (const name of ['popup.html', 'popup.css', 'popup.js']) {
    fs.copyFileSync(path.join(ROOT_DIR, 'src', 'extension', 'popup', name), path.join(popupOutDir, name));
  }
  fs.copyFileSync(path.join(ROOT_DIR, 'LICENSE'), path.join(extDir, 'LICENSE'));
  fs.copyFileSync(path.join(ROOT_DIR, 'THIRD_PARTY_NOTICES.md'), path.join(extDir, 'THIRD_PARTY_NOTICES.md'));
}

function main() {
  const { sourceDir } = parseArgs(process.argv.slice(2));
  assertExists(sourceDir);
  const require = createRequire(import.meta.url);

  const distDir = path.join(ROOT_DIR, 'dist');
  const extDir = path.join(distDir, 'chrome-extension');
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(extDir, { recursive: true });

  const icons = generateIcons(path.join(extDir, 'icons'));
  copyExtensionStaticAssets(extDir);

  const cssBundle = buildCssBundle(sourceDir, require);
  const coreJs = buildCoreJs(sourceDir);
  const addonsJs = buildAddonsJs(sourceDir);
  const telemetryJs = buildTelemetryJs(sourceDir);
  const dictJs = buildI18nDictJs(sourceDir);
  const bootstrapJs = buildWebBootstrapJs();

  fs.writeFileSync(path.join(extDir, 'assets', 'prism.css'), cssBundle, 'utf8');
  fs.writeFileSync(path.join(extDir, 'content', 'prism-vendor-core.js'), coreJs, 'utf8');
  fs.writeFileSync(path.join(extDir, 'content', 'prism-vendor-addons.js'), addonsJs, 'utf8');
  fs.writeFileSync(path.join(extDir, 'content', 'prism-vendor-telemetry.js'), telemetryJs, 'utf8');
  fs.writeFileSync(path.join(extDir, 'content', 'prism-i18n-dict.js'), dictJs, 'utf8');
  fs.writeFileSync(path.join(extDir, 'content', 'web-bootstrap.js'), bootstrapJs, 'utf8');

  const userscriptPath = path.join(distDir, 'obsidian-prism-web.user.js');
  const userscriptContent = buildUserscript({
    cssBundle,
    coreJs,
    addonsJs,
    telemetryJs,
    dictJs,
    bootstrapJs,
  });
  fs.writeFileSync(userscriptPath, userscriptContent, 'utf8');

  const summary = [
    ['icons', `${icons.length} PNGs (${icons.map((i) => `${i.size}px`).join(', ')})`],
    ['assets/prism.css', `${(Buffer.byteLength(cssBundle, 'utf8') / 1024).toFixed(1)} KB`],
    ['content/prism-vendor-core.js', `${(Buffer.byteLength(coreJs, 'utf8') / 1024).toFixed(1)} KB`],
    ['content/prism-vendor-addons.js', `${(Buffer.byteLength(addonsJs, 'utf8') / 1024).toFixed(1)} KB`],
    ['content/prism-vendor-telemetry.js', `${(Buffer.byteLength(telemetryJs, 'utf8') / 1024).toFixed(1)} KB`],
    ['content/prism-i18n-dict.js', `${(Buffer.byteLength(dictJs, 'utf8') / 1024).toFixed(1)} KB`],
    ['content/web-bootstrap.js', `${(Buffer.byteLength(bootstrapJs, 'utf8') / 1024).toFixed(1)} KB`],
    ['dist/obsidian-prism-web.user.js', `${(Buffer.byteLength(userscriptContent, 'utf8') / 1024).toFixed(1)} KB`],
  ];

  console.log(`Built Obsidian Prism Web from: ${path.relative(ROOT_DIR, sourceDir) || '.'}`);
  for (const [label, size] of summary) {
    console.log(`  - ${label}: ${size}`);
  }
}

main();
