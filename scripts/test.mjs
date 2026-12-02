// Obsidian Prism Web — 自动化构建产物、Trusted Types 安全与规范检查脚本
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'dist', 'chrome-extension');
const USERSCRIPT_PATH = path.join(ROOT_DIR, 'dist', 'obsidian-prism-web.user.js');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++) {
    assert.equal(buf[i], sig[i], `Invalid PNG signature in ${filePath}`);
  }
  const chunkType = buf.subarray(12, 16).toString('ascii');
  assert.equal(chunkType, 'IHDR', `First chunk must be IHDR in ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function collectFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function checkSyntax(filePath) {
  execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
}

async function runChecks() {
  // 1. Validate MV3 manifest & referenced files / icons / store metadata
  const manifestPath = path.join(EXT_DIR, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'Missing dist/chrome-extension/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3, 'Must use manifest_version 3');
  assert.ok(manifest.name.length <= 75, `manifest.name exceeds 75 chars (${manifest.name.length})`);
  assert.ok(manifest.description.length <= 132, `manifest.description exceeds 132 chars (${manifest.description.length})`);
  assert.ok(/unofficial/i.test(manifest.name) && /unofficial/i.test(manifest.description), 'Store metadata must clearly state Unofficial status');
  assert.ok(!manifest.host_permissions.includes('<all_urls>'), 'Should scope host_permissions');
  assert.ok(
    manifest.host_permissions.includes('https://antigravity.static.usercontent.goog/*'),
    'host_permissions must include antigravity.static.usercontent.goog'
  );

  for (const [sizeStr, relPath] of Object.entries(manifest.icons || {})) {
    const target = path.join(EXT_DIR, relPath);
    assert.ok(fs.existsSync(target), `Missing icon ${relPath}`);
    const dim = readPngDimensions(target);
    assert.equal(dim.width, Number(sizeStr), `Icon width mismatch for ${relPath}`);
    assert.equal(dim.height, Number(sizeStr), `Icon height mismatch for ${relPath}`);
  }
  for (const [sizeStr, relPath] of Object.entries(manifest.action?.default_icon || {})) {
    const target = path.join(EXT_DIR, relPath);
    assert.ok(fs.existsSync(target), `Missing action icon ${relPath}`);
    const dim = readPngDimensions(target);
    assert.equal(dim.width, Number(sizeStr), `Action icon width mismatch for ${relPath}`);
    assert.equal(dim.height, Number(sizeStr), `Action icon height mismatch for ${relPath}`);
  }
  if (manifest.action?.default_popup) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.action.default_popup)), 'Missing default_popup HTML');
  }
  for (const cs of manifest.content_scripts || []) {
    assert.equal(cs.all_frames, true, 'All content_scripts must set all_frames: true for Remote Control iframe');
    assert.ok(
      Array.isArray(cs.matches) && cs.matches.includes('https://antigravity.static.usercontent.goog/*'),
      'All content_scripts must match antigravity.static.usercontent.goog/*'
    );
    for (const rel of [...(cs.css || []), ...(cs.js || [])]) {
      assert.ok(fs.existsSync(path.join(EXT_DIR, rel)), `Missing content_script asset: ${rel}`);
    }
  }

  // 2. Syntax check all generated JS artifacts
  const extJsFiles = collectFiles(EXT_DIR, ['.js']);
  assert.ok(extJsFiles.length >= 7, 'Expected at least 7 built extension JS files including telemetry');
  for (const jsFile of extJsFiles) {
    checkSyntax(jsFile);
  }
  assert.ok(fs.existsSync(path.join(EXT_DIR, 'content', 'prism-vendor-telemetry.js')), 'Missing prism-vendor-telemetry.js');
  assert.ok(fs.existsSync(USERSCRIPT_PATH), 'Missing dist/obsidian-prism-web.user.js');
  checkSyntax(USERSCRIPT_PATH);
  const userscriptText = fs.readFileSync(USERSCRIPT_PATH, 'utf8');
  assert.ok(
    userscriptText.includes('@match        https://antigravity.static.usercontent.goog/*'),
    'Userscript must @match antigravity.static.usercontent.goog/*'
  );

  // 3. Scan src/** for Trusted Types & MV3 CSP violations + Remote Control iframe guardrails
  const bridgeSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'extension', 'bridge-isolated.js'), 'utf8');
  assert.ok(bridgeSrc.includes('chrome.storage.onChanged'), 'bridge-isolated.js must listen to chrome.storage.onChanged');
  assert.ok(bridgeSrc.includes('antigravity.static.usercontent.goog'), 'bridge-isolated.js must handle Remote Control iframe wrapper');
  const bootSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'web-bootstrap.js'), 'utf8');
  assert.ok(!bootSrc.includes('if (root.self !== root.top) return;'), 'web-bootstrap.js must allow allowed iframe hosts');
  assert.ok(bootSrc.includes('antigravity.static.usercontent.goog'), 'web-bootstrap.js must allowlist antigravity.static.usercontent.goog');
  const srcJsFiles = collectFiles(path.join(ROOT_DIR, 'src'), ['.js']);
  const forbiddenJsPatterns = [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\beval\s*\(/,
    /\bnew\s+Function\b/,
  ];
  for (const file of srcJsFiles) {
    const text = fs.readFileSync(file, 'utf8');
    for (const re of forbiddenJsPatterns) {
      assert.ok(!re.test(text), `Forbidden pattern ${re} found in ${file}`);
    }
  }

  const popupHtml = fs.readFileSync(path.join(ROOT_DIR, 'src', 'extension', 'popup', 'popup.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(popupHtml), 'Popup HTML must not contain inline scripts');
  assert.ok(!/\son[a-z]+\s*=/i.test(popupHtml), 'Popup HTML must not contain inline event handlers');

  // 4. Verify merged web i18n dictionary strings
  const dictText = fs.readFileSync(path.join(EXT_DIR, 'content', 'prism-i18n-dict.js'), 'utf8');
  assert.ok(dictText.includes('远程会话'), 'Merged zh-CN dict missing web string: 远程会话');
  assert.ok(dictText.includes('下载桌面端应用'), 'Merged zh-CN dict missing web string: 下载桌面端应用');

  // 5. Verify CSS bundle flattened, SVG className patches, integer DPR & telemetry default-off patches
  const cssText = fs.readFileSync(path.join(EXT_DIR, 'assets', 'prism.css'), 'utf8');
  assert.ok(cssText.includes('[data-ag-cs-palette=obsidian]') || cssText.includes('[data-ag-cs-palette="obsidian"]'), 'Missing flattened obsidian palette CSS');
  assert.ok(cssText.includes('html[data-ag-prism-web="1"]'), 'Missing web-overrides CSS');
  assert.ok(!cssText.includes('[data-ag-cs-row="telemetryModule"]{display:none'), 'web-overrides.css must not hide telemetryModule');
  const coreText = fs.readFileSync(path.join(EXT_DIR, 'content', 'prism-vendor-core.js'), 'utf8');
  assert.ok(!coreText.includes("if (k === 'class') e.className = v;"), 'SVGElement.className patch missing in core');
  assert.ok(!coreText.includes('animSvg.className ='), 'animSvg.className patch missing in core');
  assert.ok(coreText.includes("['telemetryModule', 'auto|on', 'off']"), 'ui-runtime telemetryModule default must be patched to off');

  const addonsText = fs.readFileSync(path.join(EXT_DIR, 'content', 'prism-vendor-addons.js'), 'utf8');
  assert.ok(addonsText.includes("telemetryModule: mkSp(['auto', 'on', 'off'], 'off')"), 'settings-panel telemetryModule default must be patched to off');
  const telemetryBundle = fs.readFileSync(path.join(EXT_DIR, 'content', 'prism-vendor-telemetry.js'), 'utf8');
  assert.ok(telemetryBundle.includes("let md='off',qm='compact'"), 'inline-fallback default mode must be patched to off');
  assert.ok(telemetryBundle.includes('__agPrismWebTelemetryCore'), 'telemetry core bundle missing');
  assert.ok(telemetryBundle.includes('__agPrismWebTelemetryProvider'), 'web telemetry provider missing');
  const legacyReadDpr = 'const readDpr = () => min((win?.devicePixelRatio) || 1, isPerf() ? 1 : 2);';
  const patchedReadDpr = 'return isPerf() ? 1 : r >= 1.5 ? 2 : 1;';
  assert.ok(!addonsText.includes(legacyReadDpr), 'Legacy fractional readDpr must be patched in prism-vendor-addons.js');
  assert.ok(addonsText.includes(patchedReadDpr), 'Integer readDpr patch missing in prism-vendor-addons.js');
  assert.ok(!userscriptText.includes(legacyReadDpr), 'Legacy fractional readDpr must be patched in userscript');
  assert.ok(userscriptText.includes(patchedReadDpr), 'Integer readDpr patch missing in userscript');

  // 6. Verify GPL-3.0, store docs, self-contained vendor manifest, no personal paths, & ZIP archive
  assert.ok(fs.existsSync(path.join(EXT_DIR, 'LICENSE')), 'Missing LICENSE in extension output');
  assert.ok(fs.existsSync(path.join(EXT_DIR, 'THIRD_PARTY_NOTICES.md')), 'Missing THIRD_PARTY_NOTICES.md in extension output');
  const readmePath = path.join(ROOT_DIR, 'README.md');
  assert.ok(fs.existsSync(readmePath), 'Missing README.md');
  const readmeText = fs.readFileSync(readmePath, 'utf8');
  assert.ok(readmeText.includes('@RMvdesi') && readmeText.includes('GPL-3.0'), 'README.md must include @RMvdesi and GPL-3.0 attribution');

  for (const reqFile of [
    'PRIVACY.md',
    'CHROMEWEBSTORE.md',
    '.gitignore',
    '.github/workflows/ci.yml',
    '.github/workflows/release.yml',
    'vendor/obsidian-prism/UPSTREAM_MANIFEST.json',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT_DIR, ...reqFile.split('/'))), `Missing required repo file: ${reqFile}`);
  }
  const cwsText = fs.readFileSync(path.join(ROOT_DIR, 'CHROMEWEBSTORE.md'), 'utf8');
  assert.ok(cwsText.includes(manifest.name), 'CHROMEWEBSTORE.md must contain exact manifest.name');
  assert.ok(cwsText.includes(manifest.description), 'CHROMEWEBSTORE.md must contain exact manifest.description');

  // Scan repo files for leaked personal local paths or personal emails
  const leakCheckTargets = [
    ...collectFiles(path.join(ROOT_DIR, 'src'), ['.js', '.css', '.html', '.json']),
    ...collectFiles(path.join(ROOT_DIR, 'scripts'), ['.mjs', '.js']),
    ...collectFiles(path.join(ROOT_DIR, '.github'), ['.yml', '.yaml']),
    readmePath,
    path.join(ROOT_DIR, 'PRIVACY.md'),
    path.join(ROOT_DIR, 'CHROMEWEBSTORE.md'),
    path.join(ROOT_DIR, 'package.json'),
    path.join(ROOT_DIR, 'vendor', 'obsidian-prism', 'UPSTREAM_MANIFEST.json'),
  ];
  const personalLeakRe = /(?:C:[\\/]+Users[\\/]+|\/Users\/|@163\.com\b)/i;
  for (const lf of leakCheckTargets) {
    const content = fs.readFileSync(lf, 'utf8');
    assert.ok(!personalLeakRe.test(content), `Leaked local path or personal email in ${lf}`);
  }

  // Validate packaged ZIP archive
  const zipPath = path.join(ROOT_DIR, 'dist', `obsidian-prism-web-v${manifest.version}-chrome-edge.zip`);
  assert.ok(fs.existsSync(zipPath), `Missing packaged ZIP: ${zipPath}`);
  const zipBuf = fs.readFileSync(zipPath);
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50, 'Invalid ZIP local header signature');
  const zipEntryNames = [];
  for (let i = 0; i < zipBuf.length - 46; i++) {
    if (zipBuf.readUInt32LE(i) === 0x02014b50) {
      const nameLen = zipBuf.readUInt16LE(i + 28);
      const extraLen = zipBuf.readUInt16LE(i + 30);
      const commentLen = zipBuf.readUInt16LE(i + 32);
      const entryName = zipBuf.subarray(i + 46, i + 46 + nameLen).toString('utf8');
      zipEntryNames.push(entryName);
      i += 45 + nameLen + extraLen + commentLen;
    }
  }
  for (const expected of [
    'manifest.json',
    'icons/icon-16.png',
    'icons/icon-48.png',
    'icons/icon-128.png',
    'content/prism-vendor-telemetry.js',
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
  ]) {
    assert.ok(zipEntryNames.includes(expected), `ZIP missing ${expected}`);
  }
  for (const forbidden of ['CHROMEWEBSTORE.md', 'PRIVACY.md', 'README.md']) {
    assert.ok(!zipEntryNames.includes(forbidden), `ZIP must exclude ${forbidden}`);
  }

  // 7. Behavioral sandbox tests for Remote Control iframe allowlist, echo-loop suppression & bridge routing
  function createMockDom(hostname, isTop) {
    const attrs = new Map();
    const listeners = new Map();
    const postedMessages = [];
    const docEl = {
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
    };
    const lsStore = new Map();
    const doc = {
      documentElement: docEl,
      body: null,
      readyState: 'loading',
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
      removeEventListener() {},
    };
    const win = {
      location: { hostname, origin: `https://${hostname}`, href: `https://${hostname}/` },
      navigator: { language: 'zh-CN' },
      localStorage: {
        getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
        setItem: (k, v) => lsStore.set(k, String(v)),
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener() {},
      postMessage(msg, targetOrigin) {
        postedMessages.push({ msg, targetOrigin });
      },
      dispatchMessage(data) {
        for (const fn of listeners.get('message') || []) {
          fn({ source: win, origin: win.location.origin, data });
        }
      },
      top: isTop ? null : { _outer: true },
    };
    win.self = win;
    if (isTop) win.top = win;
    return { win, doc, attrs, postedMessages };
  }

  const bootstrapBundle = fs.readFileSync(path.join(EXT_DIR, 'content', 'web-bootstrap.js'), 'utf8');

  // 7a. Allowed cross-origin Remote Control iframe boots & suppresses echo loop
  const remoteIframeEnv = createMockDom('antigravity.static.usercontent.goog', false);
  vm.runInNewContext(bootstrapBundle, {
    globalThis: remoteIframeEnv.win,
    window: remoteIframeEnv.win,
    document: remoteIframeEnv.doc,
    setTimeout,
    clearTimeout,
    MutationObserver: undefined,
    Object, Array, String, Number, Boolean, RegExp, JSON, Math, Date, Promise, Error,
  });
  assert.ok(remoteIframeEnv.win.__agPrismWeb, 'Remote Control iframe must initialize __agPrismWeb');
  assert.equal(remoteIframeEnv.attrs.get('data-ag-prism-web'), '1');
  assert.equal(remoteIframeEnv.attrs.get('data-ag-cs-palette'), 'obsidian');

  remoteIframeEnv.postedMessages.length = 0;
  remoteIframeEnv.win.dispatchMessage({
    channel: 'obsidian-prism-web',
    dir: 'iso-to-main',
    type: 'HYDRATE_FROM_STORAGE',
    reqId: 'r-hydrate-1',
    enabled: true,
    cfg: { palette: 'warm' },
  });
  assert.equal(remoteIframeEnv.attrs.get('data-ag-cs-palette'), 'warm', 'HYDRATE_FROM_STORAGE must apply palette');
  assert.equal(
    remoteIframeEnv.postedMessages.some((m) => m.msg.type === 'STATE_SYNC'),
    false,
    'HYDRATE_FROM_STORAGE must NOT emit STATE_SYNC echo loop'
  );
  assert.equal(remoteIframeEnv.postedMessages[0]?.msg?.replyTo, 'r-hydrate-1');

  // 7b. Unrelated third-party iframe (e.g. accounts.google.com) is strictly skipped
  const blockedIframeEnv = createMockDom('accounts.google.com', false);
  vm.runInNewContext(bootstrapBundle, {
    globalThis: blockedIframeEnv.win,
    window: blockedIframeEnv.win,
    document: blockedIframeEnv.doc,
    setTimeout,
    clearTimeout,
    MutationObserver: undefined,
    Object, Array, String, Number, Boolean, RegExp, JSON, Math, Date, Promise, Error,
  });
  assert.equal(blockedIframeEnv.win.__agPrismWeb, undefined, 'Unrelated iframe must NOT boot __agPrismWeb');
  assert.equal(blockedIframeEnv.attrs.size, 0, 'Unrelated iframe must NOT mutate documentElement attributes');

  // 7c. Outer wrapper bridge yields GET_STATE / OPEN_SETTINGS to inner iframe while storage.onChanged propagates
  const bridgeCode = fs.readFileSync(path.join(EXT_DIR, 'content', 'bridge-isolated.js'), 'utf8');
  const outerDom = createMockDom('antigravity.google.com', true);
  outerDom.doc.querySelector = (sel) => (sel.includes('antigravity.static.usercontent.goog') ? { tagName: 'IFRAME' } : null);
  let msgHandler = null;
  let storageHandler = null;
  const mockChrome = {
    storage: {
      local: {
        get: async () => ({ prismWebEnabled: true, prismWebConfig: { palette: 'warm' } }),
        set: async () => {},
      },
      onChanged: { addListener: (fn) => { storageHandler = fn; } },
    },
    runtime: {
      onMessage: { addListener: (fn) => { msgHandler = fn; } },
    },
  };
  vm.runInNewContext(bridgeCode, {
    window: outerDom.win,
    document: outerDom.doc,
    chrome: mockChrome,
    setTimeout,
    clearTimeout,
    Map, Promise, JSON, Object, Date,
  });
  assert.equal(typeof msgHandler, 'function');
  assert.equal(typeof storageHandler, 'function');
  let responded = false;
  const keepOpen = msgHandler({ type: 'GET_STATE' }, {}, () => { responded = true; });
  assert.equal(keepOpen, false, 'Outer Remote wrapper must return false for GET_STATE so inner iframe answers');
  assert.equal(responded, false);

  // 7d. Mascot rig integer DPR clamping across fractional browser zoom / DPI levels
  const rigMarkerStart = '/* === dual-mascot-rig.js === */';
  const rigMarkerEnd = '/* === host-workbench-enhancer.js === */';
  const rigStart = addonsText.indexOf(rigMarkerStart);
  const rigEnd = addonsText.indexOf(rigMarkerEnd);
  assert.ok(rigStart !== -1 && rigEnd > rigStart, 'Expected dual-mascot-rig.js section in prism-vendor-addons.js');
  const rigSection = addonsText.slice(rigStart, rigEnd);

  function createMascotCanvasStub(tag) {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      style: {},
      dataset: {},
      children,
      clientWidth: 640,
      width: 0,
      height: 0,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const i = children.indexOf(child);
        if (i >= 0) children.splice(i, 1);
        child.parentNode = null;
      },
      replaceChildren() { children.length = 0; },
      remove() {
        if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
          el.parentNode.removeChild(el);
        }
      },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect() { return { left: 0, right: 96, top: 0, bottom: 84, width: 96, height: 84 }; },
      getContext() {
        return {
          setTransform() {},
          clearRect() {},
          fillRect() {},
          save() {},
          restore() {},
          translate() {},
          scale() {},
          rotate() {},
          beginPath() {},
          rect() {},
          clip() {},
          drawImage() {},
          fillStyle: '',
          imageSmoothingEnabled: true,
        };
      },
    };
    return el;
  }

  const rigCases = [
    { dpr: 0.75, perfMode: 'quality', expectDpr: 1 },
    { dpr: 0.9, perfMode: 'quality', expectDpr: 1 },
    { dpr: 1.25, perfMode: 'quality', expectDpr: 1 },
    { dpr: 1.5, perfMode: 'quality', expectDpr: 2 },
    { dpr: 1.75, perfMode: 'quality', expectDpr: 2 },
    { dpr: 2.0, perfMode: 'quality', expectDpr: 2 },
    { dpr: 0.9, perfMode: 'performance', expectDpr: 1 },
    { dpr: 1.5, perfMode: 'performance', expectDpr: 1 },
    { dpr: 2.0, perfMode: 'performance', expectDpr: 1 },
  ];

  for (const tc of rigCases) {
    const docEl = createMascotCanvasStub('html');
    docEl.setAttribute('data-ag-cs-perf-mode', tc.perfMode);
    docEl.dataset = { agCsPerfMode: tc.perfMode };
    const head = createMascotCanvasStub('head');
    const body = createMascotCanvasStub('body');
    const doc = {
      hidden: false,
      documentElement: docEl,
      head,
      body,
      createElement: (tag) => {
        const el = createMascotCanvasStub(tag);
        el.ownerDocument = doc;
        return el;
      },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    };
    const rigWin = {
      devicePixelRatio: tc.dpr,
      innerWidth: 1280,
      innerHeight: 800,
      document: doc,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener() {},
      removeEventListener() {},
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };
    doc.defaultView = rigWin;
    rigWin.window = rigWin;
    rigWin.self = rigWin;
    rigWin.top = rigWin;

    vm.runInNewContext(rigSection, {
      globalThis: rigWin,
      window: rigWin,
      document: doc,
      performance: { now: () => Date.now() },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Object, Array, String, Number, Boolean, RegExp, JSON, Math, Date, Promise, Error, Set, Map, WeakMap,
    });
    const hostEl = doc.createElement('div');
    body.appendChild(hostEl);
    const stage = rigWin.__agDualMascotRig.mountDualMascotStage(hostEl, {
      mascot: 'quad',
      quietSleep: true,
      autoPause: true,
    });
    assert.ok(stage, `Expected mountDualMascotStage result for dpr=${tc.dpr}`);
    const actorCanvases = hostEl.children
      .filter((c) => c.className === 'ag-v2-mascot-actor')
      .map((actor) => actor.children.find((ch) => ch.className === 'ag-v2-mascot-canvas'))
      .filter(Boolean);
    assert.equal(actorCanvases.length, 4, 'Expected 4 quad mascot canvases');
    for (const cv of actorCanvases) {
      assert.equal(cv.width, 96 * tc.expectDpr, `Canvas width mismatch at dpr=${tc.dpr}, perf=${tc.perfMode}`);
      assert.equal(cv.height, 84 * tc.expectDpr, `Canvas height mismatch at dpr=${tc.dpr}, perf=${tc.perfMode}`);
    }
    stage.dispose();
  }

  // 7e. Telemetry default-off verification in clean vm sandbox
  const telDefaultEnv = createMockDom('antigravity.google.com', true);
  const telBootEnv = {
    globalThis: telDefaultEnv.win,
    window: telDefaultEnv.win,
    document: telDefaultEnv.doc,
    setTimeout,
    clearTimeout,
    MutationObserver: undefined,
    Object, Array, String, Number, Boolean, RegExp, JSON, Math, Date, Promise, Error, Map, Set, WeakMap, WeakRef,
  };
  vm.runInNewContext(telemetryBundle, telBootEnv);
  vm.runInNewContext(bootstrapBundle, telBootEnv);
  assert.equal(telDefaultEnv.win.__agPrismWeb.getConfig().telemetryModule, 'off', 'Telemetry must default to off');
  assert.equal(telDefaultEnv.attrs.get('data-ag-cs-telemetry'), 'off', 'Root attribute data-ag-cs-telemetry must default to off');
  assert.equal(telDefaultEnv.win.__agPrismWebTelemetryProvider.getDebugState().rpcCalls, 0, 'Telemetry must make 0 RPC calls when off');
  assert.equal(telDefaultEnv.win.__agPrismMetricsCall, undefined, '__agPrismMetricsCall must not be installed when telemetry is off');

  // 7f. Telemetry closed-loop test with mock React Fiber (ga-root + anchor), Quota & Subagents
  async function runTelemetryProviderLoopTest() {
    const convUuid = '11111111-2222-3333-4444-555555555555';
    const subUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    let lsCalls = 0;

    const mockLs = {
      async getUserStatus() {
        lsCalls += 1;
        return {
          userStatus: {
            email: 'tester@example.com',
            cascadeModelConfigData: {
              clientModelConfigs: [
                {
                  label: 'Gemini 4 Neon (XHigh)',
                  modelId: 'MODEL_GEMINI_4_NEON_XHIGH',
                  modelOrAlias: { choice: { case: 'model', value: 1042 } },
                },
              ],
            },
          },
        };
      },
      async retrieveUserQuotaSummary() {
        lsCalls += 1;
        return {
          response: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [
                  {
                    bucketId: 'gemini-5h',
                    window: '5h',
                    remaining: { case: 'remainingFraction', value: 0.85 },
                    resetTime: new Date(Date.now() + 3600000).toISOString(),
                  },
                  {
                    bucketId: 'gemini-weekly',
                    window: 'weekly',
                    remaining: { case: 'remainingFraction', value: 0.92 },
                    resetTime: new Date(Date.now() + 86400000).toISOString(),
                  },
                ],
              },
            ],
          },
        };
      },
      async getCascadeTrajectory({ cascadeId }) {
        lsCalls += 1;
        if (cascadeId === subUuid) {
          return {
            status: 1,
            numTotalSteps: 2,
            trajectory: {
              cascadeId: subUuid,
              steps: [
                { type: 1, status: 3, metadata: { createdAt: '2026-12-02T05:00:00Z' } },
                { type: 2, status: 3, metadata: { createdAt: '2026-12-02T05:00:01Z', completedAt: '2026-12-02T05:00:03Z' } },
              ],
              generatorMetadata: [
                {
                  stepIndices: [1],
                  chatModel: {
                    model: 1042,
                    timeToFirstToken: { seconds: 0, nanos: 300000000 },
                    streamingDuration: { seconds: 2, nanos: 0 },
                    usage: {
                      model: 1042,
                      inputTokens: '1200',
                      cacheReadTokens: '4800',
                      cacheWriteTokens: '0',
                      outputTokens: '300',
                      responseOutputTokens: '300',
                      apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
                      responseId: 'resp-sub-1',
                    },
                  },
                },
              ],
            },
          };
        }
        return {
          status: 1,
          numTotalSteps: 4,
          trajectory: {
            cascadeId: convUuid,
            steps: [
              { stepCase: 'userInput', status: 3, metadata: { createdAt: '2026-12-02T05:00:00Z' } },
              {
                stepCase: 'plannerResponse',
                status: 3,
                hasResponseText: true,
                metadata: { createdAt: '2026-12-02T05:00:01Z', completedAt: '2026-12-02T05:00:05Z' },
              },
              {
                stepCase: 'invokeSubagent',
                status: 3,
                invokeSubagent: { conversationId: subUuid },
                metadata: { createdAt: '2026-12-02T05:00:06Z', completedAt: '2026-12-02T05:00:09Z' },
              },
            ],
            generatorMetadata: [
              {
                stepIndices: [1],
                chatModel: {
                  model: 1042,
                  timeToFirstToken: { seconds: 0, nanos: 500000000 },
                  streamingDuration: { seconds: 4, nanos: 0 },
                  chatStartMetadata: {
                    createdAt: '2026-12-02T05:00:01Z',
                    startStepIndex: 1,
                    contextWindowMetadata: {
                      estimatedTokensUsed: 64000,
                      maxContextTokens: 512000,
                    },
                  },
                  usage: {
                    model: 1042,
                    inputTokens: '5000',
                    cacheReadTokens: '15000',
                    cacheWriteTokens: '0',
                    outputTokens: '400',
                    responseOutputTokens: '400',
                    apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
                    responseId: 'resp-main-1',
                  },
                },
              },
            ],
          },
        };
      },
    };

    const mockMgr = {
      peek(cid) {
        if (cid !== convUuid) return null;
        return {
          getState() {
            return {
              status: 1,
              contextWindowUsage: {
                estimatedTokensUsed: 128000,
                maxContextTokens: 512000,
                lastStepIndex: 3,
              },
            };
          },
        };
      },
      getAgentStates() {
        return new Map([[convUuid, { getState: () => ({ cascadeId: convUuid, status: 1 }) }]]);
      },
    };

    const mockStore = {
      getState() {
        return {
          conversation: { convoState: { cascadeId: convUuid } },
          modelQuotaApi: {},
        };
      },
    };

    const gaRootEl = {
      tagName: 'GA-ROOT',
      '__reactContainer$web': {
        memoizedProps: { value: mockLs },
        child: {
          memoizedProps: { value: mockMgr },
          sibling: { memoizedProps: { store: mockStore }, child: null, sibling: null },
          child: null,
        },
        sibling: null,
      },
    };
    const convViewEl = {
      getAttribute: (k) => (k === 'data-cascade-id' ? convUuid : null),
      '__reactFiber$web': {
        memoizedProps: { store: mockStore },
        return: {
          memoizedProps: { value: mockMgr },
          return: { memoizedProps: { value: mockLs }, return: null },
        },
      },
    };

    const loopEnv = createMockDom('antigravity.google.com', true);
    loopEnv.doc.getElementById = () => null;
    loopEnv.doc.body = { children: [gaRootEl] };
    loopEnv.doc.querySelector = (sel) => {
      if (sel === 'ga-root') return gaRootEl;
      if (sel === '[data-testid="conversation-view"]') return convViewEl;
      return null;
    };
    loopEnv.doc.querySelectorAll = (sel) => (sel.includes('conversation-view') ? [convViewEl] : []);

    const ctx = {
      globalThis: loopEnv.win,
      window: loopEnv.win,
      document: loopEnv.doc,
      setTimeout,
      clearTimeout,
      MutationObserver: undefined,
      Object, Array, String, Number, Boolean, RegExp, JSON, Math, Date, Promise, Error, Map, Set, WeakMap, WeakRef,
    };
    vm.runInNewContext(telemetryBundle, ctx);
    vm.runInNewContext(bootstrapBundle, ctx);

    // Enable telemetry via webApi and verify provider installs & resolves snapshot
    loopEnv.win.__agPrismWeb.patchConfig({ telemetryModule: 'on', telemetryQuotaMode: 'both' });
    assert.equal(typeof loopEnv.win.__agPrismMetricsCall, 'function', 'Telemetry provider must install __agPrismMetricsCall when enabled');

    const resolved = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Telemetry call timeout')), 3000);
      loopEnv.win.__agPrismMetricsResolve = (id, snap) => {
        if (id === 77) {
          clearTimeout(timer);
          resolve(snap);
        }
      };
      loopEnv.win.__agPrismMetricsCall(JSON.stringify({ id: 77, input: { conversationId: convUuid, force: true } }));
    });

    assert.equal(resolved.connection, 'live');
    assert.equal(resolved.transport, 'renderer-proxy');
    assert.equal(resolved.groups.length, 1);
    assert.equal(resolved.groups[0].windows['5h'].remaining, 0.85);
    assert.equal(resolved.groups[0].windows.weekly.remaining, 0.92);
    assert.equal(resolved.speed.context.usedTokens, 128000);
    assert.equal(resolved.speed.context.maxTokens, 512000);
    assert.equal(Math.round(resolved.speed.context.usedFraction * 100), 25);
    assert.equal(Math.round(resolved.speed.tps), 100);
    assert.equal(resolved.speed.ttftSeconds, 0.5);
    assert.equal(resolved.speed.cache.hitRate, 0.75);
    assert.equal(resolved.speed.taskUsage.subagents, 1);
    assert.equal(resolved.speed.taskUsage.own.totalTokens, 20400);
    assert.equal(resolved.speed.taskUsage.delegated.totalTokens, 6300);
    assert.equal(resolved.speed.taskUsage.total.totalTokens, 26700);
    assert.ok(lsCalls >= 4, 'Expected live LS calls when enabled');

    // No active conversationId -> still returns live quota without throwing
    const noCidSnap = await loopEnv.win.__agPrismWebTelemetryProvider.fetchSnapshot({ force: false });
    assert.equal(noCidSnap.connection, 'live');
    assert.equal(noCidSnap.groups.length, 1);

    // Turning telemetry back off resets provider state cleanly
    loopEnv.win.__agPrismWeb.patchConfig({ telemetryModule: 'off' });
    assert.equal(loopEnv.attrs.get('data-ag-cs-telemetry'), 'off');
    assert.equal(loopEnv.win.__agPrismMetricsCall, undefined, '__agPrismMetricsCall must be removed when telemetry turned off');
    assert.equal(loopEnv.win.__agPrismWebTelemetryProvider.getDebugState().installed, false);
  }

  await runTelemetryProviderLoopTest();

  console.log(`All ${extJsFiles.length + 1} JS syntax checks, PNG dimensions, Trusted Types, i18n, CSS, GPL-3.0, ZIP, default-off telemetry & closed-loop tests passed!`);
}

await runChecks();
