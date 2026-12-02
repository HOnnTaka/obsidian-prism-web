# Obsidian Prism Web · 黑曜棱镜网页版 (Unofficial)

> **非官方网页端移植声明 & 开源协议**
>
> 本项目是开源项目 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)（by [@RMvdesi](https://github.com/RMvdesi)）的非官方浏览器端移植版本，依据 **`GPL-3.0-only`** 协议发布，将桌面端光学主题、WebGL2 字符涟漪、像素桌宠、界面中文化与可选实时上下文遥测复刻到 `https://antigravity.google.com/*` 网页端。本项目与 Google LLC 无任何关联或背书关系。完整许可证、上游开源致谢与隐私说明请参见 [LICENSE](./LICENSE)、[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 与 [PRIVACY.md](./PRIVACY.md)。

---

## 核心特性

- **四套光学主题与 Smoked Obsidian 表面体系**：默认 `Obsidian 深空`（搭配 `暖白西普 Alabaster` 浅色预设、霓虹暗色辉光、自适应强调色），一键切换 `暖炭黑` / `晶白` / `原生` 配色。
- **WebGL2 字符涟漪背景与底部地平线辉光**：复刻首页星阵字符波纹、鼠标扰动与底部发光呼吸光晕（在网页 `Trusted Types` 限制下自动无缝回退至主线程 WebGL2）。
- **毛玻璃输入编排器、发光 Logo 与光滑光标**：复刻输入卡片高光边缘、`Smooth Caret`、流式响应 5 阶墨迹渐显与动态图标。
- **4 只像素桌宠（`quad`）与 11 款昼夜栖息地摆件**：支持拖拽互动、堆叠、整数 DPR 清晰像素渲染，以及设置面板内 3D 选角舞台。
- **网页端中文界面本地化（`host-i18n`）**：保留上游 `zh-CN` 词库并补充网页端专属词条（`远程会话`、`下载桌面端应用`、`Google 账号` 等）。
- **可选 512K 实时上下文水瓶与配额遥测（默认严格关闭）**：
  - 安装后默认关闭（零轮询、零 Fiber 扫描、零 RPC）。
  - 如需开启，可在**扩展弹窗开关**或网页端 **「设置 → 外观 → Obsidian Prism → 功能模块」** 中手动启用 `上下文水瓶与配额遥测`（支持实体水瓶 / 极简长条、`5h` 与周配额及重置倒计时、`TPS` / `TTFT` / 缓存命中率、子代理消耗统计）。
- **工作台深层增强与右键 `/btw`**：支持代码块吸顶/长代码块折叠、对话导航大纲、侧栏导航折叠以及选中文本右键 `/btw`、`/compact`、`/plan` 等快捷指令。

> 注：依赖本机磁盘扫描、本地 Git 仓库或守护进程端口的功能（跨天磁盘历史热力图大盘、本地视频壁纸、`Git Inline Diff`、AI 思维流翻译、推理强度滑块、3D 元素周期模型选择器）在网页版中保持禁用并隐藏。

---

## 安装方式

### 方式一：加载 Chrome / Edge 浏览器扩展（Manifest V3，推荐）

1. 在本地执行 `npm run build`（或下载 Release 页面提供的 ZIP 解压）。
2. 打开浏览器扩展管理页：`chrome://extensions`（Edge 为 `edge://extensions`）。
3. 开启右上角 **「开发者模式」**，点击 **「加载已解压的扩展程序」**，选择 `dist/chrome-extension`。
4. 打开或刷新 `https://antigravity.google.com/`（同时兼容云端会话 `/u/*/remote` 与远程控制页 `/u/*/r/*` 跨域 `iframe`）即可生效。

### 方式二：Tampermonkey 油猴脚本（单文件）

在 Tampermonkey / Violentmonkey 管理面板中导入构建产出的 `dist/obsidian-prism-web.user.js`，刷新 `https://antigravity.google.com/` 即可；脚本菜单提供开关美化、切换实时遥测、打开完整设置与恢复默认指令。

---

## 自包含构建、打包与测试

本仓库已自包含构建所需的 42 个上游前端与编译文件（位于 `vendor/obsidian-prism/`，版本清单见 `vendor/obsidian-prism/UPSTREAM_MANIFEST.json`），零第三方 `npm` 依赖，在任意环境（需 Node.js >= 22）均可开箱构建与测试：

```bash
# 1. 构建 Chrome/Edge MV3 扩展与 Tampermonkey 用户脚本
npm run build

# 2. 生成可直接上传 Chrome Web Store / Edge Add-ons / GitHub Release 的 ZIP 包
npm run pack

# 3. 运行语法、PNG 图标、Trusted Types 安全、ZIP 完整性、遥测默认关闭与沙箱闭环测试
npm test
```

### 从上游桌面版同步更新（维护者用）

若上游 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 发布了新版本，可通过白名单同步脚本更新 `vendor/obsidian-prism/`：

```bash
node scripts/sync-upstream.mjs --source "/path/to/obsidian-prism"
```

---

## 分发与上架说明

- **GitHub Releases + GreasyFork**：仓库主页位于 [HOnnTaka/obsidian-prism-web](https://github.com/HOnnTaka/obsidian-prism-web)，已配置 `.github/workflows/ci.yml` 与 `release.yml`，推送 `v*` 标签后会自动产出可分发 ZIP 与 `.user.js`。
- **Chrome Web Store / Edge Add-ons**：商店物料、权限合理性说明、隐私披露表与提交前自检清单已整理在 [CHROMEWEBSTORE.md](./CHROMEWEBSTORE.md) 与 [PRIVACY.md](./PRIVACY.md)（公开隐私政策链接：[PRIVACY.md](https://github.com/HOnnTaka/obsidian-prism-web/blob/main/PRIVACY.md)）。上架提交时请截取至少 1 张 `1280×800` 实机截图并上传 `dist/obsidian-prism-web-v1.1.0-chrome-edge.zip`。

---

## 致谢与版权声明（GPL-3.0-only）

- **Upstream Project**: [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi) (`GPL-3.0-only`)
- Upstream third-party credits and MIT notices are preserved verbatim in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) and [LICENSE](./LICENSE).
