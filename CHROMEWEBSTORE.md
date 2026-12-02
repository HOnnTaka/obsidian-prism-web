# Chrome Web Store & Edge Add-ons Listing — Obsidian Prism Web — 黑曜棱镜 (Unofficial)

> Last Updated: 2026-12-02

## Store Listing

**Extension Name** [REQUIRED]
<!-- Must match manifest.json "name". Max 75 characters. -->
Obsidian Prism Web — 黑曜棱镜 (Unofficial)

**Short Description** [REQUIRED]
<!-- Max 132 characters. Must match manifest.json "description". -->
Unofficial optical themes, pixel mascots, Chinese UI & optional context/quota HUD for antigravity.google.com.

**Detailed Description** [REQUIRED]
Unofficial open-source theme, motion, and workspace enhancement extension for the Antigravity web app (antigravity.google.com), ported under GPL-3.0-only from Obsidian Prism by @RMvdesi. This extension is not affiliated with or endorsed by Google LLC.

Key Features
- Four Optical Palettes: Switch between Obsidian dark space, Warm Charcoal, Alabaster / Crystal light presets, and Native styling without page flicker.
- Interactive Canvas Background: Subtle star-field character ripple and horizon glow on the home canvas.
- Glassmorphic Composer & Typography: Refined composer surfaces, smooth caret, custom chat/code fonts, and clean message entrance motion.
- Interactive Pixel Mascots: Four draggable pixel companions (Cat, Crab, Dragon, Whale) with day/night habitat props above the input box.
- Automatic Chinese Localization: Seamless Simplified Chinese localization for web workspace menus, dialogs, and remote session controls while preserving user content.
- Optional Real-Time Context & Quota HUD (Off by Default): Enable in the popup or in-page Settings to view your live 512K context water-vial gauge, throughput (TPS/TTFT), cache hit rate, subagent token totals, and 5-hour / weekly quota countdowns.

How to Use
1. Install the extension and open antigravity.google.com.
2. Click the Obsidian Prism icon in the browser toolbar to switch palettes, change mascot styles, toggle Chinese UI, or opt into the context & quota HUD.
3. Click "Open Full Settings" in the popup to customize fonts, motion level, and import/export JSON presets directly inside Settings -> Appearance.

Privacy & Permissions
All preferences are stored locally on your device. No prompts, chat text, credentials, or browsing history are collected or transmitted to any external server.

Open Source
Licensed under GPL-3.0-only, based on RMvdesi/obsidian-prism.

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Enhances the visual appearance, Chinese localization, and optional in-page context/quota display of the Antigravity web workspace.

**Primary Language** [REQUIRED]
English (with Simplified Chinese UI support)

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `dist/chrome-extension/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | ⬜ Capture before submit | Home canvas with Obsidian theme & quad pixel mascots |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Capture before submit | Settings -> Appearance panel & popup controls |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Capture before submit | Active conversation with optional 512K water-vial & quota HUD |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Optional before submit | Geometric prism showcase tile |

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user's selected theme palette, mascot mode, font settings, localization preference, and optional telemetry toggle locally in `chrome.storage.local` across browser restarts and frames. |
| `https://antigravity.google.com/*` | host_permissions | Applies the custom theme stylesheet at page start and mounts the in-page appearance settings, pixel mascots, Chinese UI localization, and optional user-enabled context/quota HUD on the Antigravity web workspace. |
| `https://antigravity.static.usercontent.goog/*` | host_permissions | Antigravity Remote Control pages render the actual workspace UI inside an embedded frame on this host; required so theme styling, localization, and popup preference changes synchronize inside that embedded frame. |

### Reviewer Note (`"world": "MAIN"`)
- Why `"world": "MAIN"` is used: The extension reads in-memory page state solely when the user visits Antigravity (and reads numeric session context/quota metrics only when the user explicitly turns on the default-off telemetry toggle) to render the in-page appearance controls and context gauge cleanly alongside the host application.
- No remote code execution, no `eval()`, no `innerHTML` (compliant with Trusted Types), and no obfuscation. Full readable source code is published under `GPL-3.0-only` at `https://github.com/HOnnTaka/obsidian-prism-web`.

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://github.com/HOnnTaka/obsidian-prism-web/blob/main/PRIVACY.md`

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
`HOnnTaka`

**Contact Email** [REQUIRED]
`<FILL_IN_STORE_DASHBOARD_EMAIL>` *(enter directly in Chrome Web Store / Edge Partner Center dashboard without committing a personal email into the public Git history)*

**Support URL / Email** [RECOMMENDED]
`https://github.com/HOnnTaka/obsidian-prism-web/issues`

**Homepage URL** [RECOMMENDED]
`https://github.com/HOnnTaka/obsidian-prism-web`

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.1.0 | 2026-12-02 | Self-contained repository build, trademark-safe geometric prism icon, optional real-time 512K context vial & quota telemetry (off by default), Remote Control iframe & integer DPR mascot fixes. | Draft |

## Pre-Submission Checklist
- [x] Configure public repository URLs (`https://github.com/HOnnTaka/obsidian-prism-web`) and live `PRIVACY.md` URL
- [ ] Run `npm run build && npm run pack && npm test`
- [ ] Capture at least 1 real 1280×800 screenshot on `antigravity.google.com`
- [ ] Enter contact email in the store dashboard and upload `dist/obsidian-prism-web-v1.1.0-chrome-edge.zip` (never upload `CHROMEWEBSTORE.md` or source `.git`)
