# Privacy Policy for Obsidian Prism Web — 黑曜棱镜 (Unofficial)

Last updated: 2026-12-02

## Overview

**Obsidian Prism Web — 黑曜棱镜 (Unofficial)** is an independent, open-source (`GPL-3.0-only`) visual enhancement and interface localization extension for `https://antigravity.google.com/*` and its embedded workspace frame `https://antigravity.static.usercontent.goog/*`.

We do **not** collect, transmit, sell, or share any personal data, prompts, conversation content, credentials, or browsing history.

## What Data Is Stored Locally

Only your visual and interface preferences are stored locally on your device:

- Theme palette (`obsidian`, `warm`, `host`) and light-mode preset (`alabaster`, `crystal`)
- Pixel mascot display mode (`quad`, `crab`, `off`) and optional UI settings (fonts, motion level, localization toggle, context menu toggle)
- Optional real-time telemetry toggle (`telemetryModule`, **disabled by default**) and footer quota display preference (`telemetryQuotaMode`)

## How Data Is Stored

All preferences are saved exclusively on your device using browser-local storage (`chrome.storage.local` in the extension and `localStorage` on the target web origin). The extension does **not** use `chrome.storage.sync`, cookies, remote analytics, or any external servers.

## Optional Local Telemetry (Disabled by Default)

The optional 512K context-window vial and model quota HUD (`telemetryModule`) is **off by default**. When you explicitly turn it on:

- All readings happen strictly in-memory inside the active Antigravity web page to display numeric usage statistics (context window percentage, token throughput `TPS`, `TTFT`, cache hit ratio, subagent token totals, and `5h`/weekly quota remaining fractions).
- Message text, prompts, code snippets, and credentials are never read, stored, logged, or sent to any third party.
- Only a non-reversible local FNV-1a hash of the account identifier is kept in memory to isolate quota caches across sessions.

## Third-Party Services & Network Requests

This extension makes **zero** third-party network requests, loads **zero** remote scripts, and contains **zero** trackers or advertisements.

## Data Retention and Deletion

Preferences remain on your device until you change them, click **恢复默认 / Reset** in the popup, clear site/extension storage, or uninstall the extension.

## Contact

For privacy questions or security reports, please open an issue in our public source repository at <https://github.com/HOnnTaka/obsidian-prism-web/issues> or contact the maintainer email listed on the browser extension store listing.

---

# 隐私政策（中文说明）

最后更新：2026-12-02

1. **零数据收集与零外传**：本扩展为非官方开源（`GPL-3.0-only`）网页外观与本地化增强工具，不收集、不上传、不出售也不与任何第三方共享你的个人身份信息、聊天正文、提示词、代码片段、账号凭据或浏览历史。
2. **纯本地存储**：主题配色、桌宠模式、字体与中文化开关等偏好仅保存在你本机浏览器的 `chrome.storage.local` 与目标网页 `localStorage` 中，不使用 `chrome.storage.sync` 云同步，也没有任何后端服务器或统计 SDK。
3. **可选实时遥测（默认关闭）**：512K 上下文水瓶与配额遥测默认处于关闭状态；仅在你手动开启后，于当前页面内存里读取数值型统计（上下文百分比、速率、缓存命中率与配额余量）用于本地渲染，不读取或保存对话文本。
4. **清除与控制**：可随时在扩展弹窗或网页「设置 → 外观」关闭开关、点击「恢复默认」，或直接卸载扩展清除全部本地配置。
