// Obsidian Prism Web — 从上游 Obsidian Prism 目录同步所需前端与编译白名单文件到 vendor/obsidian-prism
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(ROOT_DIR, 'vendor', 'obsidian-prism');

const UPSTREAM_WHITELIST = [
  // CSS 与编译器（3）
  'style.css',
  'src/compiler/css-flatten.cjs',
  'src/compiler/css-pack.cjs',
  // Core 运行时（16）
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
  // Addons（15）
  'src/runtime/i18n-tr-locale.js',
  'i18n-locales.js',
  'assets/brand-mark-svg.js',
  'vendor/clawd-mascot/tavern-atlas-data.js',
  'vendor/clawd-mascot/octopath-stage-webgl.js',
  'src/runtime/i18n-ext-beta4.js',
  'settings-panel.js',
  'src/runtime/settings-ext-beta4.js',
  'src/runtime/mascot-hop-transition.js',
  'dual-mascot-rig.js',
  'host-workbench-enhancer.js',
  'context-menu-btw.js',
  'vendor/host-i18n/reverse-patterns.js',
  'vendor/host-i18n/host-i18n-runtime.js',
  'vendor/host-i18n/zh-CN.json',
  // Telemetry 前端与纯计算模块（8）
  'vendor/pulse-dashboard/capsule-skin.js',
  'vial-core.js',
  'pulse-vial-bridge.js',
  'vendor/pulse-dashboard/inline-fallback.js',
  'vendor/pulse-dashboard/sidecars/panel/context.mjs',
  'vendor/pulse-dashboard/sidecars/panel/rate-quality.mjs',
  'vendor/pulse-dashboard/sidecars/panel/metrics.mjs',
  'vendor/pulse-dashboard/sidecars/panel/delegation.mjs',
];

function parseSourceArg(argv) {
  let rawSource = process.env.OBSIDIAN_PRISM_SOURCE || '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source' && argv[i + 1]) {
      rawSource = argv[++i];
    }
  }
  if (!rawSource.trim()) {
    throw new Error(
      'Missing upstream directory. Pass --source "<path-to-obsidian-prism>" or set OBSIDIAN_PRISM_SOURCE.'
    );
  }
  return path.resolve(rawSource);
}

function sha256File(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function main() {
  const sourceDir = parseSourceArg(process.argv.slice(2));
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Upstream directory does not exist: ${sourceDir}`);
  }

  const upstreamPkgPath = path.join(sourceDir, 'package.json');
  let upstreamVersion = 'unknown';
  if (fs.existsSync(upstreamPkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(upstreamPkgPath, 'utf8'));
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        upstreamVersion = pkg.version.trim();
      }
    } catch {}
  }

  fs.rmSync(VENDOR_DIR, { recursive: true, force: true });
  fs.mkdirSync(VENDOR_DIR, { recursive: true });

  const manifestFiles = [];
  for (const rel of UPSTREAM_WHITELIST) {
    const srcFile = path.join(sourceDir, ...rel.split('/'));
    if (!fs.existsSync(srcFile)) {
      throw new Error(`Missing required upstream whitelist file: ${rel}`);
    }
    const dstFile = path.join(VENDOR_DIR, ...rel.split('/'));
    fs.mkdirSync(path.dirname(dstFile), { recursive: true });
    const data = fs.readFileSync(srcFile);
    fs.writeFileSync(dstFile, data);
    manifestFiles.push({
      path: rel,
      bytes: data.length,
      sha256: sha256File(data),
    });
  }

  const manifest = {
    upstreamRepo: 'https://github.com/RMvdesi/obsidian-prism',
    license: 'GPL-3.0-only',
    upstreamVersion,
    syncedAt: new Date().toISOString(),
    files: manifestFiles,
  };
  fs.writeFileSync(
    path.join(VENDOR_DIR, 'UPSTREAM_MANIFEST.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );

  console.log(
    `Synced ${manifestFiles.length} upstream files (v${upstreamVersion}) into vendor/obsidian-prism/`
  );
}

main();
