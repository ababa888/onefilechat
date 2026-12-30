# p2p 聊天网站现状评估与 Google Antigravity 风格设计规范

> 审计基线：2026-12-28 的审计记录；现状补记：2026-12-29  
> 审计范围：工作树 `C:\Users\Lenovo\orca\workspaces\p2p聊天网站\p2p-audit`（源仓库 `E:/p2p聊天网站`，HEAD `d4258a6`），设计参考目录 `E:\awesome-design-md`。  
> 历史交付说明：原审计只新增本文件；2026-12-29 补记只更新文档，并新增 `docs/p1-resilience-and-sync.md`，未改源码或构建配置。  
> 说明：下文的“建议 token / 规范”是给后续前端样式 worker 的落地依据，不代表已经改动实现。

---

## 1. 审计证据（实际查阅与运行）

### 1.1 查阅的关键文件

| 路径 | 规模 | 作用 / 读到的内容 |
| --- | --- | --- |
| `index.html` | 当前基线约 411 KB、8,700+ 行 | 主应用：内联 Personalization 与 identity/trust/onboarding；主样式含 AGX 层；引用 signature 与 emoji-picker；聊天主模块为 ES module |
| `index.html` L40–448 | 409 行 | Personalization 基础令牌 + 设置面板样式（`.pz-*`） |
| `index.html` L449–1212 | 764 行 | Personalization 模块：`ofc.siteConfig.v1` 配置、light/dark/auto、4 套内置模板、头像/宠物偏好、导入导出、设置面板挂载 |
| `index.html` L1214–2547 | 1,334 行 | 主样式：主题令牌（与 L54–120 重复）、8 套房间主题 CSS、join 卡片、聊天壳、气泡、Markdown、输入区、宠物/访客宠物、诊断/信任面板、响应式与 reduced-motion |
| `index.html` 约 L2550–3264 | — | AGX Antigravity-inspired 样式层：`--agx-*` 令牌、浅/深主题、氛围背景、输入/焦点态、join/chat/面板样式、动效与 reduced-motion |
| `index.html` 约 L3266–3272 | 7 行 | Signature 与 emoji-picker 的生产资源引用及功能标记 |
| `index.html` L2721–3753 | 约 1,033 行 | 内联 `OnefileIdentity` v2（W3C `did:key`、JCS RFC 8785、Ed25519/P-256、Data Integrity 凭证、IndexedDB 身份存储） |
| `index.html` L3761–5173 | 约 1,413 行 | 内联 `OnefileTrust`（邀请/背书/状态列表/举报凭证、信任图评估、Tier 与能力矩阵、状态棘轮） |
| `index.html` L5181–6203 | 约 1,023 行 | 内联 `OnefileOnboarding`（host/guest 握手、挑战应答、邀请出示、Tier 判定） |
| `index.html` L6206–8473 | 约 2,268 行 | 聊天主模块：Trystero 动态加载、诊断、主题同步、NanoNomad 宠物 + Mood FSM + 宠物社交、Markdown 渲染、历史同步、文件收发、信任层 UI |
| `vendor/nanonomad.umd.js` | 44,611 bytes | 本地 vendored `@nanonomad/core@1.1.0`（README：GPL-2.0-or-later，SHA-256 已记录） |
| `vendor/README.md` | — | vendored 引擎来源、校验值、升级步骤、GPL 提示 |
| `nanonomad-characters/README.md`、`registry.json`、`default/*`（6 个 SVG + CSS + JSON）、`dog/*`（8 个 SVG + CSS + JSON）、`pet.css` | — | `@nanonomad/characters@1.1.0` 的猫/狗角色包，GPL-2.0-or-later |
| `src/components/signature/` | JS/CSS、README、`demo.html`、预览图 | Aura、Bubble、Presence、Magnetic 四个视觉增强组件；生产入口由 `index.html` 外链加载 |
| `src/features/emoji-picker/` | JS/CSS、README | Unicode 表情选择器，含搜索、分类、最近使用和键盘操作；生产入口由 `index.html` 外链加载 |
| `src/identity.js`、`src/trust.js`、`src/onboarding.js` | UMD 源码 | 对应逻辑仍以内联副本运行，需与 `index.html` 同步 |
| `src/identity.test.html`、`src/trust.test.html` | 浏览器测试页 | Identity 与 Trust 的浏览器手动回归入口，不是自动 CI |
| `dev/personalization-demo.html`、`dev/onboarding-demo.html` | 演示页 | Personalization 与 onboarding 独立演示 |

当前已有 `src/`、`docs/`、浏览器测试页与 demo；仍没有 `package.json`、构建脚本、lint/format 配置或 CI。Identity/Trust/Onboarding 与 Personalization 在 `src/` 有源码，但生产版使用 `index.html` 内联副本，尚无自动同步校验；Signature 与 Emoji Picker 则直接从 `src/` 加载。

### 1.2 awesome-design-md 查阅路径

实际安装位置：`E:\awesome-design-md\node_modules\awesome-design-md`（v1.1.0，MIT，`package.json` / `LICENSE` / `README.md` / `bin/cli.mjs` / `design-md/`）。  
`E:\awesome-design-md` 根目录只有 `package.json`、`package-lock.json`、`node_modules`；全目录检索**没有 `SKILL.md`、`.skill` 或 skills 目录**，没有可调用的 Agent Skill。

### 1.3 实际执行的验证命令与结果

| 验证 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 语法检查 | Python 抽取 HTML 中全部 `<script>`，逐个写临时文件后 `node --check`（Node v24.22.1） | 10 个 script 块：8 个内联脚本（7 classic + 1 module）全部 `OK`；2 个外链（marked、DOMPurify）跳过。CSS 两个 `<style>` 花括号分别 75/75、326/326 平衡 |
| 静态一致性 | Python 对比 `$('id')` 引用与 `id="..."` 定义 | 缺失 ID：0；重复 ID：0；`aria-label` 17 处 |
| 桌面首屏 | Chrome headless `--headless=new --window-size=1440,900 --screenshot` 打开 `file:///.../index.html` | 成功渲染 join 卡片（截图 1440×900）；卡片 440×464，居中 |
| 运行时探针 | 同上环境 + Chrome DevTools Protocol（临时脚本在 `%TEMP%\p2p-cdp`，未入库） | `document.title = One File Chat`；`data-theme=light`；`window.__pzPanel` 存在；`OnefileIdentity / OnefileTrust / OnefileOnboarding` 均存在；`marked`、`DOMPurify` 已从 jsDelivr 载入 |
| 移动端 join | CDP `Emulation.setDeviceMetricsOverride` 390×844 | `.setup-card` 宽 358px，`scrollWidth/innerWidth = 390/390`，无横向溢出；但标题仍换成两行（见问题清单） |
| 入房流程 | CDP 填入 `AuditBot` / `audit-room` 并点击 `#go`，等待 9s | `#chat` display 变为 `flex`；`#join-error` 为空；产生 1 条系统消息；`window.NanoNomad` 加入后加载成功并出现宠物 “Luna”；**`document.documentElement.dataset.roomTheme` 为 `undefined`**；诊断提示“ℹ️ 部分 broker 被屏蔽…” |
| 网络/控制台 | CDP 监听 `Runtime.consoleAPICalled` / `Log.entryAdded` | 出现 `wss://broker.emqx.io:8084/mqtt` 握手 400、`broker.hivemq.com:8884` `ERR_CONNECTION_CLOSED` 等 MQTT broker 连接错误（本机网络环境导致，但说明公网 broker 依赖不稳） |
| 构建 | 仓库无 `package.json` / 构建脚本，无需也无法执行 `npm run build` | **不存在构建步骤**；站点直接以 `index.html` + 静态资源运行（`file://` 或任意静态托管） |

---

## 1.4 2026-12-29 现状补记（本次只读核对）

此前“仓库不存在 src/、没有测试”的结论已过时。当前 `src/` 已包含 identity/trust/onboarding 与 personalization 源文件、`identity.test.html` / `trust.test.html` 浏览器测试页、Signature 组件和 Emoji Picker。`index.html` 已落地 AGX Antigravity-inspired 样式：`--agx-*` 令牌、明暗适配、氛围背景、焦点/表单、Join/Chat/面板、动效及 reduced-motion 规则。

生产入口约在 L3266–3272：`src/components/signature/signature.css/js` 和 `src/features/emoji-picker/emoji-picker.css/js` 作为静态资源加载。Signature 包含 Aura、Bubble、Presence、Magnetic 四个视觉增强组件，另有 `src/components/signature/demo.html` 与 `previews/`；Emoji Picker 提供搜索、分类、最近使用、键盘操作和本机偏好，细节与手动路径分别见两个目录的 README。Emoji Picker 当前没有独立测试页。

Identity/Trust/Onboarding 与 Personalization 在 `src/` 有源码，生产版仍是 `index.html` 内联副本；没有自动同步生成/校验。Signature 与 Emoji Picker 则由生产 HTML 直接外链，不需内联。详见 [P1/P2 韧性与同步方案](p1-resilience-and-sync.md)。

## 2. 项目现状评估

### 2.1 技术栈

- **纯原生单页应用**：无框架、无打包器、无 TypeScript、无构建产物；HTML + CSS + 原生 JS（classic scripts + 1 个 `<script type="module">`）。
- **实时通信**：`@trystero-p2p/mqtt`（代码按 0.27 API 适配，动态 `import('https://esm.sh/@trystero-p2p/mqtt')`，**未锁版本**），房间 `appId: 'onetimechat-phan'`；聊天/文件/历史同步/宠物/信任分别用 Trystero action（`chat`、`file`、`sync`、`pet`、`trust`）与 `makeUserState('profile')`。
- **内容渲染**：`marked`（Markdown）+ `DOMPurify`（净化）+ `github-markdown-css`（light 版，jsDelivr，均**未锁版本、未 vendored**）。
- **身份与信任**：源码位于 `src/identity.js`、`src/trust.js`、`src/onboarding.js`，生产版由 `index.html` 内联副本运行（无自动同步校验）；WebCrypto 提供 `did:key`（Ed25519 主，P-256 降级）、JCS 规范化、Data Integrity 凭证、IndexedDB 持久化 + 内存降级、Tier 0–2 能力矩阵。
- **宠物**：本地 vendored `@nanonomad/core@1.1.0` UMD + 本地角色包；CDN 仅作最后兜底；另有 emoji 降级宠物；`PetMoodFSM` 情绪状态机 + 宠物社交（greet / chase / mood 广播，受 director 选举约束）。
- **持久化**：`localStorage`（`ofc.siteConfig.v1`、`chat_name`、`chat_sync_history`、`chat_<room>` 聊天记录）；IndexedDB（身份/信任图）。
- **样式体系**：既有主题令牌、Personalization 四套模板与已落地 AGX 样式并存；AGX 定义 `--agx-*` 令牌，覆盖 join/chat/输入/面板、焦点态、动效与浅/深主题，并含 reduced-motion 规则。Signature CSS/JS 通过静态资源接入，提供 Aura、Bubble、Presence、Magnetic 增强。8 套房间主题的运行时接入状态仍需单独核实。

### 2.2 启动 / 构建命令

- **构建**：无（纯静态）。
- **本地运行**：直接用现代浏览器打开 `index.html`（`file://` 可用，但 `crypto.subtle` 需安全上下文；`file://` 在 Chrome/Edge 可用，Firefox 的 `file://` 无 IndexedDB 会退化为内存身份），或任意静态服务器，例如 `python -m http.server 8080` 后访问 `http://localhost:8080/`。
- **依赖获取（运行时）**：浏览器联网访问 `esm.sh`（Trystero，首次入房/诊断时动态加载）与 `cdn.jsdelivr.net`（marked、DOMPurify、github-markdown-css）。宠物引擎优先从 `vendor/` 读取，角色优先从 `nanonomad-characters/` 读取，CDN 作为兜底；signature 与 emoji-picker 是本地静态资源。

### 2.3 已有功能清单（按代码核实）

**核心聊天**
- Join 页：昵称（记住到 `localStorage.chat_name`）、房间名、`?room=` 预填、房间主题预览 chip。
- 入房后：`history.replaceState` 写入 `?room=`；恢复本地历史；系统消息；顶栏在线人数（稳定 `userId` 去重）+ hover/focus 名单弹窗。
- 消息：Trystero `chat` 广播；`marked` 解析 + `DOMPurify` 净化；`target="_blank" rel="noopener"`；本地历史按时间合并去重，上限 500 条 / 256K UTF-16 单元；配额不足时丢弃旧一半重试；新成员入房可定向同步历史（可用顶栏开关关闭，默认开启）。
- 文件：选择/拖放/粘贴图片；50MB 发送限制；分块进度（Trystero progress）；图片缩略图 + 点击新窗口打开；文件消息在历史中只存占位文本。
- 其他交互：Enter 发送 / Shift+Enter 换行；输入框自适应高度；WebAudio 800Hz 提示音；顶栏房间公告（topic）编辑；在线名单。
- 房间主题：8 套（night/forest/tea/ocean/cyber/sakura/dune/aurora），CSS 与 FNV-1a 选择函数都齐全（**但未接入，见 2.5**）。

**连接诊断**
- 顶栏诊断面板：逐个 WebSocket 探测 Trystero 默认 MQTT broker（3s 超时）、展示房间/在线人数/本机 UID、每 3s 刷新 socket 状态、重新检测、错误提示文案、点外/Esc 关闭。

**信任层（较重）**
- 启动即初始化/恢复 did:key 身份；顶栏指纹 chip；面板展示 Tier、能力矩阵、安全码、DID、邀请创建/复制、`#invite=` 链接入房 banner、挑战应答、凭证交换、撤销/重新认证/报告（advisory）。
- 邀请 token 编码/解析、撤销棘轮与状态列表、信任图评估逻辑完备，且注释与 Node 参考实现对齐。

**个性化**
- 主题模式 light/dark/auto（单一状态源 `ofc.siteConfig.v1`，首屏防闪烁脚本）；4 套模板（玻璃拟态/纸质墨色/终端绿/深海蓝）；站点头像（emoji 或图片）、标题/欢迎语、宠物开关与猫/狗变体预览、配置 JSON 导入导出/重置；设置面板桌面右下、移动端底部抽屉。

**房间伴侣**
- 12 个确定性宠物变体（按昵称 FNV-1a 选猫/狗、配色、名字）；Mood FSM（CALM/CURIOUS/HAPPY/EXCITED/ALERT/SLEEPY/LONELY 等，静默与时段衰减）；消息/加入/文件事件驱动情绪；访客宠物（最多 4 个引擎实例，超出用 emoji 条）；greet/chase/摸头心情广播；宠物关闭时退化为 emoji 宠物。

### 2.4 完成度判断

- **功能完成度：高（功能型原型 / 可演示产品级）**。核心聊天、文件、历史、诊断、信任身份、宠物社交都已实现，且在 `file://` 下实测能完成首屏渲染与入房、历史/系统消息渲染、宠物加载。  
- **工程完成度：中**。已有 `src/` 源模块、Identity/Trust 浏览器测试页、Signature demo 与 Emoji Picker/签名文档；仍无构建、CI 或自动测试命令，且内联模块缺少同步校验。主 HTML 仍是大型单文件。
- **视觉完成度：中**。方向已经非常接近 Antigravity：明亮冷白蓝底、三团柔和径向渐变、蓝紫渐变主按钮、玻璃壳、大圆角；但存在若干肉眼可见的布局瑕疵与控件拥挤，且“玻璃 + 大阴影 + 多彩主题”叠加后有过度装饰倾向。

### 2.5 优点

1. **隐私/安全意识到位**：私钥默认不可导出、DOMPurify 处理 Markdown、链接 `noopener`、历史同步开关、身份不可用时显式提示而非静默降级、GPL/来源写进 vendor README。
2. **降级链设计成熟**：Trystero 懒加载避免 CDN 慢拖死 UI；宠物本地引擎 → CDN → emoji 三级；身份 IndexedDB → 内存；历史配额逐次减半重试；诊断面板给出可操作提示。
3. **确定性视觉身份**：房间主题、宠物变体都由名字哈希派生，零配置、零同步、同房间一致，是很有辨识度的产品特点。
4. **可访问性基线不错**：关键按钮有 `aria-label`、`role="log"`、`role="alert"`、`aria-pressed`、`:focus-visible` 统一 ring、全局 `prefers-reduced-motion` 降级、移动端底部抽屉 + 安全区适配。
5. **单文件部署体验极佳**：一个 HTML + 两个静态目录即可托管到 GitHub Pages 子路径，宠物资源按 `document.baseURI` 解析。

### 2.6 明显短板与风险（历史审计观察，2026-12-28；需按当前基线复核）

| 级别 | 问题 | 证据 |
| --- | --- | --- |
| 高 | **房间主题是死代码**：8 套 CSS 与 `applyRoomTheme()` 都存在，但全文件没有任何调用点；入房后 `data-room-theme` 未设置，join 页预览 chip 与实际效果不一致 | `index.html` L7557 定义、L7563–7571 仅用于 chip；CDP 实测入房后 `roomTheme === undefined` |
| 高 | **外部运行时依赖是多点故障**：Trystero 从 esm.sh 动态 import 且 URL 不带版本；marked / DOMPurify / github-markdown-css 全部从 jsDelivr 无版本加载（仅 NanoNomad 已 vendored） | L6210、L2700–2701、L1213；CDP 实测 MQTT broker 握手 400 / 连接关闭 |
| 高 | **单文件 + 重复令牌导致维护风险**：`:root` / `[data-theme=dark]` 令牌在 Personalization 与主样式中重复定义；identity/trust/onboarding/personalization 的 `src/` 源码与生产内联副本需要同步，但暂无校验门禁 | 见 1.4 |
| 中 | **首屏标题换行**：join 卡片 440px 内同时放品牌头像、标题和 3 个 36px 操作按钮，标题被挤成 “One File / Chat” 两行（桌面与 390px 手机都出现） | 1440×900 与 390×844 截图；`.brand` 宽度仅 105.75px / 109px |
| 中 | **宠物名牌遮挡 footer**：聊天页宠物 “Luna” 名牌压在 “Github \| Disclaimer \| A product of KGA” 上 | 入房截图实测；`#pet-container` bottom 6px，`.footer` 也在底部，预留 58px 跑道未覆盖标签 |
| 中 | **顶栏控件过载**：聊天顶栏 7 个操作 + Logout，图标含义重复（房间公告与诊断都是“铅笔”轮廓）；≤560px 才整体换行；诊断按钮 `.badge::after` 绝对定位但 `#diag-btn` 没有 `position: relative`，红点会锚到 body | L2604–2626、L2278–2301、L2455；`#diag-btn` 未继承定位 |
| 中 | **中英文混用**：`<html lang="en">`，join 页与错误提示混杂中文，诊断/信任/设置面板几乎全中文，按钮 tooltip 中英混排 | L2、L2562–2590、L2652、L7936 等 |
| 中 | **隐私默认值与安全边界**：历史同步默认开启，新成员会收到本机最近 500 条/约 512KiB 聊天记录；公共 MQTT + 可猜房间名，应用层没有额外房间口令/端到端密钥输入；Tier 能力矩阵目前主要是 advisory/展示，`chat`/`file` 收发处未见 Tier 强制校验 | L7516、L7855–7858、L7575–7578、L7866–7883；能力矩阵 L4576、L7934 |
| 中 | **文件体验脆弱**：仅发送端做 50MB 限制，接收端无上限；`URL.createObjectURL` 未 revoke；大文件经 DataChannel 整块进内存；历史里只保留文件名占位，刷新后不可再下载 | L7667–7684、L7723–7731、L7872–7883 |
| 中 | **可访问性缺口**：`user-scalable=no, maximum-scale=1.0` 禁止缩放；多指 `touchmove` 被 preventDefault；图片预览 `img` 无 `alt`；`mergeHistory` 整段 `innerHTML=''` 重渲染会触发 `aria-live=polite` 反复播报；大量 11px 辅助文字对比度偏低 | L5、L2699、L7625、L7671、L1762、L2050–2056 |
| 低 | **测试与质量门禁未自动化**：已有 `src/identity.test.html`、`src/trust.test.html` 浏览器测试页和 Signature demo；但无自动测试命令、lint、HTML 校验或 CI，Emoji Picker 未见独立测试页 | `src/*.test.html`、`src/components/signature/demo.html`、仓库文件清单 |
| 低 | **许可证信息不完整**：vendored NanoNomad 为 GPL-2.0-or-later，但仓库根目录没有 LICENSE / NOTICE；`nanonomad-characters/README.md` 仍写“引擎从 CDN 运行时加载”，与已 vendored 事实不符 | `vendor/README.md`、`nanonomad-characters/README.md` |
| 低 | **深色模式下 Markdown 样式来源冲突**：引入的是 `github-markdown-light.min.css`，主样式只覆盖了部分元素，表格边框/其他细节可能透出浅色主题 | L1213、L1958–1994 |

---

## 3. awesome-design-md 可用资源梳理

### 3.1 实际可用形态

- **没有 skills**：目录内无 `SKILL.md` / skills 机制，不能作为 skill 直接加载。
- **可用的 54 套 DESIGN.md**（README 徽章写 55，实际数到 54 个目录，每套均有 `DESIGN.md`、`preview.html`、`preview-dark.html`、`README.md`）。内容遵循 Google Stitch DESIGN.md 九段式结构：视觉主题、色板、字体层级、组件、布局间距、纵深阴影、Do/Don't、响应式、Agent Prompt。
- **CLI**：`bin/cli.mjs` 是纯交互式选择器（选一整套后复制为项目根目录 `DESIGN.md`），没有非交互参数；不适合直接照搬到本项目，直接阅读 `DESIGN.md + `preview.html` 更可控。
- **许可证注意**：包本身 MIT；README 声明 DESIGN.md 是从公开网站提取的可见 CSS 值，“不主张对任何站点视觉身份的所有权”。`preview.html` 通过 Google Fonts 引入 Inter/JetBrains Mono 等；各 DESIGN.md 里的品牌字体（SF Pro、sohne-var、Roobert、Camera Plain、GT Walsheim 等）多为**专有字体，不可随项目分发**。只借鉴 token/布局/动效原则，不拷贝品牌资产与成段代码。

### 3.2 与 Google Antigravity 风格最相关的参考（文件路径与适用点）

> **明确结论**：54 套里**没有 Google / Antigravity 专属 DESIGN.md**（仅 `cal` 提到 Google Fonts 的 Cal Sans、`sanity` 提到 Google Fonts 的 IBM Plex Mono/Inter）。下面按“干净明亮表面、柔和渐变、克制玻璃、大圆角、轻阴影、宽敞留白、细腻微动效、Google 式蓝紫点缀”逐项挑选最贴近的参考，并标注路径。

| 参考 | 文件路径（均在 `E:\awesome-design-md\node_modules\awesome-design-md\design-md\` 下） | 适用点 | 不适用/注意 |
| --- | --- | --- | --- |
| **Expo** | `expo\DESIGN.md`、`expo\preview.html` | 最贴近“明亮冷白画布 + 大圆角 + 极轻阴影”：冷白 `#f0f0f3`、24px–9999px 几何、耳语级阴影、薰衣草灰边框、蓝/紫/天蓝点缀 | 黑 CTA 过重；本项目主 CTA 应保留蓝紫渐变 |
| **MiniMax** | `minimax\DESIGN.md`、`minimax\preview.html` | 胶囊按钮 9999px、20–24px 卡片、品牌蓝 `#1456f0`、**紫色调阴影** `rgba(44,30,116,0.16)`、蓝粉辅助色 | 视觉偏营销页，卡片阴影需再轻 |
| **Together AI** | `together.ai\DESIGN.md`、`together.ai\preview.html` | “纯白画布 + 粉/蓝/薰衣草柔和云雾渐变”、薰衣草 `#bdbbff`、深蓝调阴影 `rgba(1,1,32,0.1)`、玻璃态按钮透明度 | 4–8px 小圆角与本项目大圆角相悖，只取渐变与阴影色相 |
| **Notion** | `notion\DESIGN.md`、`notion\preview.html` | 超细边框 + 多层极低透明度阴影（<0.05）、胶囊状态徽章、界面只用一种高饱和蓝 `#0075de` | 暖灰底偏纸质，本项目的底应更冷更亮 |
| **Apple** | `apple\DESIGN.md`、`apple\preview.html` | 大色块克制、`#f5f5f7` 浅灰蓝底、单一蓝色 `#0071e3`、胶囊 CTA、柔和大模糊阴影 | 大量纯黑 hero 不适合聊天工具 |
| **Stripe** | `stripe\DESIGN.md`、`stripe\preview.html` | 白底 + 深海军蓝标题 + 紫 `#533afd`；标志性的**蓝调多层阴影**；细字重大标题；表格/安全信息排版参考 | 4–8px 小圆角不适用；字体专有 |
| **Cohere** | `cohere\DESIGN.md`、`cohere\preview.html` | 22px 标志卡片圆角、黑白色系 + 紫罗兰渐变点缀、克制的色彩纪律 | 字体与 hero 渐变较重 |
| **Lovable** | `lovable\DESIGN.md`、`lovable\preview.html` | 用同一色相的不同透明度构建中性色阶；胶囊按钮；暖色柔和渐变垫底；无阴影靠边框分层 | 奶油纸感与“冷白明亮”方向不同，只借方法 |
| **Miro** | `miro\DESIGN.md`、`miro\preview.html` | 柔和粉彩辅助色（珊瑚/玫瑰/青/橙/黄）、8–50px 圆角、`ring shadow` 替代边框 | 信息密度偏高 |
| **Clay** | `clay\DESIGN.md`、`clay\preview.html` | 24–40px 大圆角、多层 inset 高光阴影、俏皮 hover 微动效 | 硬投影/倾斜跳跃过 playful，本项目只借“轻微抬升 + 弹簧” |
| **Webflow** | `webflow\DESIGN.md`、`webflow\preview.html` | 干净白面 + 蓝 `#146ef5` + 紫/粉/绿辅助色的 Google 式多色倾向 | 品牌蓝更接近 Google Blue，可作 `#4285F4` 的旁证 |
| **Airtable / Coinbase** | `airtable\DESIGN.md`、`coinbase\DESIGN.md` | 白底 + 单一蓝（`#1b61c9` / `#0052ff`）的可信感、紧凑但不拥挤的表单 | 偏企业官网，仅取色彩纪律 |

**结论：Antigravity 规范应以项目现有 glass 令牌为骨架，吸收 Expo/MiniMax（大圆角+轻阴影+冷白）、Together AI（白底柔和云雾渐变）、Stripe/Apple（蓝色点缀与蓝调阴影）、Notion（细边框与胶囊徽章）的原则，再用 Google 品牌蓝 `#4285F4` → 靛紫 `#7C6BFF`/`#8B5CF6` 作为唯一点缀。**

---

## 4. Google Antigravity 风格设计规范（建议落地版）

### 4.1 气质定义

- **关键词**：明亮的雾面玻璃、冷白纸感、柔和极光渐变、蓝紫渐变只出现在“动作与身份”上、大圆角、轻到几乎感觉不到的阴影、宽松的呼吸感、顺滑但克制的微动效。
- **三条纪律**
  1. **色彩克制**：界面 90% 是无彩色/冷白；饱和色只给主 CTA、选中态、自己的消息气泡、身份指纹、宠物/主题少量点缀。
  2. **玻璃克制**：毛玻璃只用于**容器层**（聊天壳、join 卡片、设置/诊断/信任面板、弹层），气泡与文字表面用高不透明度实色；任何玻璃表面必须有 `@supports not (backdrop-filter)` 的实色回退。
  3. **纵深克制**：同一屏只允许 1 个“浮起”层级（shell/卡片），内部元素靠 1px 边框与 4–8px 柔光区分，不再层层大阴影。

### 4.2 颜色 Token

保留现有变量名（Personalization 4 套模板和房间主题都按这些名字覆写，改名会破坏兼容），新增变量必须给 fallback。

#### 浅色（主推，Antigravity 默认）

| Token | 建议值 | 用途 |
| --- | --- | --- |
| `--bg` | `#f4f7fe` | 页面基底（比现 `#eef3ff` 更接近冷白） |
| `--bg-2` | `#fbfdff` | 渐变亮端 |
| `--surface-solid`（新） | `#ffffff` | 无玻璃回退、卡片内部实色 |
| `--panel` | `rgba(255,255,255,0.80)` | 聊天壳/卡片玻璃底（不透明度略升，减少“糊”） |
| `--panel-strong` | `rgba(255,255,255,0.94)` | 输入框聚焦、弹层、设置面板 |
| `--panel-soft` | `rgba(255,255,255,0.56)` | 次级按钮底 |
| `--text` | `#162033` | 主文字（对 `#ffffff` 对比度 ≈ 16:1） |
| `--text-soft` | `#3c4a63` | 次级文字 |
| `--muted` | `#68758c` | 说明/占位（避免再浅） |
| `--border` | `rgba(22,32,51,0.09)` | 分隔线、容器描边 |
| `--border-strong` | `rgba(22,32,51,0.16)` | hover / 强调描边 |
| `--accent` | `#4285f4` | Google Blue：焦点、链接、选中 |
| `--accent-2` | `#8b5cf6` | 靛紫：渐变终点 |
| `--accent-3`（新） | `#60a5fa` | 天蓝：图表/插画/宠物点缀 |
| `--bubble-me` | `linear-gradient(135deg,#4285f4 0%,#6d6bff 55%,#8b5cf6 100%)` | 自己气泡/主 CTA |
| `--bubble-them` | `rgba(255,255,255,0.96)` | 对方气泡（实色为主） |
| `--link` | `#2f62e8` | 正文链接（比 accent 深一档保证对比度） |
| `--success` / `--warning` / `--danger` | `#16a34a` / `#d97706` / `#e5484d` | 语义色，只用于状态徽章/提示 |
| 渐变背景 | 三团 radial：蓝 `rgba(66,133,244,0.16)`、紫 `rgba(139,92,246,0.12)`、天蓝 `rgba(56,189,248,0.10)`，叠 `linear-gradient(160deg,#fbfdff,#f4f7fe)` | 降低现有 0.24/0.18/0.12 的浓度，更“干净明亮” |

#### 深色（对等支持，不做暗黑炫技）

| Token | 建议值 | 用途 |
| --- | --- | --- |
| `--bg` | `#0b1020` | 深空蓝黑底 |
| `--bg-2` | `#111a30` | 渐变亮端 |
| `--surface-solid` | `#141c31` | 回退实色 |
| `--panel` | `rgba(19,26,45,0.76)` | 玻璃壳 |
| `--panel-strong` | `rgba(24,32,54,0.94)` | 弹层 |
| `--panel-soft` | `rgba(255,255,255,0.055)` | 次级底 |
| `--text` / `--text-soft` / `--muted` | `#e8edf7` / `#c8d2e4` / `#95a3bd` | 保持现有可读性 |
| `--border` / `--border-strong` | `rgba(255,255,255,0.10)` / `0.18` | 加 1px 顶部内高光 `rgba(255,255,255,0.06)` |
| `--accent` / `--accent-2` | `#7c96ff` / `#a78bfa` | 提亮一档 |
| 渐变背景 | 蓝/紫/青三团，透明度 0.18/0.14/0.10 | 比浅色略收敛 |

**取舍**：浅色为默认与首要打磨对象（`data-theme="light"`，`auto` 跟随系统）；深色必须保持 token 对等、不能只靠覆盖个别组件。房间主题（若接线）只允许改 `--accent*` 与背景径向色，不要覆盖 `--text`/`--panel` 等表面变量，避免破坏 Antigravity 基准。

### 4.3 字体

- **首选栈（零依赖、离线可用）**：`Inter, "Google Sans Text", "Google Sans", system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`。  
  不引入专有 Google Sans 字体文件；若允许加一个开源 webfont，只引 `Inter`（SIL OFL 1.1，可 self-host 或 Google Fonts），并设置 `font-display: swap`。无网络时回退 system-ui 不应改变布局。
- **等宽**：`ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Consolas, monospace`，用于 DID、指纹、UID、安全码、诊断地址。
- **层级**

| 角色 | 字号 / 行高 | 字重 | 字距 |
| --- | --- | --- | --- |
| 品牌标题 | `clamp(22px, 4.5vw, 26px) / 1.15` | 700 | `-0.03em` |
| 房间名 / 面板标题 | `17px / 1.25` | 650 | `-0.02em` |
| 正文 / 输入框 | `15–16px / 1.5`（输入框保持 16px 防 iOS 缩放） | 400 | 0 |
| 消息气泡 | `14px / 1.55` | 400 | 0 |
| 元信息 / 时间 / 标签 | `12–12.5px / 1.4` | 500 | `0.01em` |
| 胶囊/徽章 | `11.5–12px / 1.2` | 650 | `0.02em` |
| 大数字（在线人数/诊断） | 启用 `font-variant-numeric: tabular-nums` | 650 | `-0.01em` |

- 中文界面不要把字号压到 10px 以下（现有 `.pet-name` 10px、`.guest-chip-name` 9px、`.ob-did` 10.5px 建议提到 11–12px）；`<html lang>` 与 UI 文案语言统一（建议 `zh-CN` 或完整 i18n 二选一）。

### 4.4 圆角

| Token | 值 | 用途 |
| --- | --- | --- |
| `--radius-xs`（新） | `8px` | 徽章、微型图标按钮、代码块内联 |
| `--radius-sm` | `12px` | 输入框内嵌、设置项、小按钮（保持模板兼容） |
| `--radius` | `18px` | 气泡（配合 6px 尾角）、中等卡片（保持模板兼容） |
| `--radius-lg`（新） | `24px` | 聊天壳 `#chat`、诊断/信任面板 |
| `--radius-xl`（新） | `28px` | join `.setup-card`、设置面板桌面端 |
| `--radius-pill`（新） | `999px` | 状态 chip、系统消息、开关、主题 chip |
| 按钮专用 | `14px`（大 CTA）/ `13px`（图标按钮 36–42px，用 `12–14px`） | 与圆角层级一致 |

大圆角必须配合内边距：卡片内边距 ≥ 24px，图标按钮 36px 用 11–12px 圆角、42px 用 13–14px，避免“圆角大于内容”。

### 4.5 阴影与玻璃

**浅色**
- `--shadow-soft`：`0 1px 2px rgba(16,24,40,0.04), 0 2px 8px rgba(31,45,74,0.05)`（气泡、按钮、chip）
- `--shadow`（浮起壳/卡片）：`0 1px 2px rgba(16,24,40,0.04), 0 12px 32px -12px rgba(31,45,74,0.16), 0 32px 64px -32px rgba(66,133,244,0.14)`
- `--shadow-accent`（主按钮/品牌 orb）：`0 8px 22px -8px rgba(91,124,250,0.45)`
- `--ring`：`0 0 0 3px rgba(66,133,244,0.28)` + `outline: 2px solid transparent` 保证高对比模式可见
- 玻璃：`backdrop-filter: blur(18px) saturate(125%)`（现 140% 略艳），边框 `1px solid rgba(255,255,255,0.55)` + 顶部内高光 `inset 0 1px 0 rgba(255,255,255,0.65)`；`@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` 时回退 `background: var(--surface-solid)`。

**深色**
- `--shadow`：`0 24px 64px rgba(0,0,0,0.45)`，加 `inset 0 1px 0 rgba(255,255,255,0.06)` 描边高光；`--shadow-soft`：`0 4px 16px rgba(0,0,0,0.28)`；`--ring`：`0 0 0 3px rgba(124,150,255,0.32)`。

**限制**：气泡阴影用 `--shadow-soft` 即可，不要用 `--shadow`；面板同时只保留一个 blur 层；不要给每个列表项加阴影。

### 4.6 间距与布局

- 基础单位 4px；推荐梯度：`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`。
- Join 卡片：宽 `min(440px, 100%)`，内边距 `clamp(24px, 4vw, 36px)`，块间距 20px；**头部改为两行**（第一行品牌行 + 仅保留“主题/设置”1 个更多按钮，或把信任/设置/主题收进一个 36px 的“更多/设置”入口），避免标题换行。
- 聊天壳：桌面 `width: min(1040px, calc(100% - 32px))`，`margin: 16px auto 0`，圆角 24px；顶栏高 56–60px、padding `12px 18px`、按钮间距 6px；消息区 padding `20px 22px 24px`；气泡最大宽度 `min(72%, 680px)`，连续同一人消息间距 4px、换人 12–14px。
- 输入区：padding `12px 14px`，输入框 min-height 44px（触控目标 ≥44px 也可顺带修复），文件/发送按钮 42–44px；发送按钮建议改为图标+文字自适应，或保留文字但视觉权重略降（次要动作）。
- 宠物跑道：底部保留 56–64px，但宠物名牌与 footer 必须互斥——把 footer 居中上移或宠物限制在右下角并给 `.footer` 加 `padding-bottom: 64px`；移动端访客 chip 条与输入区不重叠。
- 顶栏：图标按钮 36px 仅限桌面；≤720px 隐藏“历史同步/房间公告”等低频文字或收进“更多”菜单；`aria-label` 与可见 tooltip 统一中文。

### 4.7 动效

| 场景 | 时长 | 曲线 |
| --- | --- | --- |
| hover 颜色/边框 | `160ms` | `ease-out` |
| 按钮按下 | `100ms` | `ease-out`，`scale(.98)` / `translateY(1px)` |
| 弹层/面板出现 | `220ms` | `cubic-bezier(.2,.7,.2,1)`，`opacity 0→1` + `translateY(8px) scale(.98)` |
| 卡片入场 | `480ms` | `cubic-bezier(.2,.7,.2,1)`，位移 ≤14px |
| 消息入场 | `180ms` | `opacity + translateY(4px)`，只对新增消息，不重播历史 |
| 主题/背景切换 | `240ms` | `background-color / color` 过渡，避免整页重排 |
| 宠物弹簧 | ≤600ms | 仅宠物互动使用带过冲曲线，不影响 UI 主流程 |

- 禁止无限循环动画用于 UI chrome（现有 `night-twinkle`、`forest-drift`、`tea-steam`、`ocean-rise` 等房间主题装饰若接线，需限制为低对比静态或可关）；`pet-float` 属于角色表现，可保留但用户关闭宠物时一并移除。
- **Reduced motion**：保留全局规则（`animation-duration:.01ms !important; transition-duration:.01ms !important`），并额外：`html { scroll-behavior: auto }`、禁用房间主题动画层、禁用卡片入场位移（仅保留 opacity）、JS 侧（现有 `prefers-reduced-motion` 检查 L7366）同样跳过宠物长距离追逐，改为原地反应。
- 焦点可见：所有可交互元素 `:focus-visible` 使用统一 `--ring`，不要 `outline:none` 后没有替代。

### 4.8 组件配方（落地提示）

- **Join 卡片**：`.setup-card` → `border-radius: var(--radius-xl)`、`background: var(--panel)`、`border: 1px solid rgba(255,255,255,.6)`、`box-shadow: var(--shadow)`；主按钮 `#go` 保留蓝紫渐变 + `--shadow-accent`，`hover` 只抬 1px，不放大亮度；次要按钮（信任/设置/主题）统一 36px 圆形/圆角图标按钮。
- **顶栏**：`#topbar` 背景改半透明白 `linear-gradient(180deg, rgba(255,255,255,.85), rgba(255,255,255,.55))`；状态 chip 胶囊化并带 6px 绿点 + 2px 淡绿光环；房间名保持居中加粗。
- **气泡**：自己：蓝紫渐变 + 白字 + `--shadow-accent` 轻度；对方：白底 96% 不透明 + 1px 细边 + `--shadow-soft`；系统消息：胶囊、无阴影、`11.5–12px`；同一发送者连续消息隐藏名字，保留 4px 紧凑间距；时间信息放 `title` 即可，不必占气泡内空间。
- **Markdown 气泡**：不要依赖整份 `github-markdown-light.min.css` 裸加载；将所需规则限定在 `.markdown-body` 下并全部走 token（`code` 背景 `rgba(15,23,42,.06)`，dark 下 `rgba(255,255,255,.10)`；`pre` 圆角 10–12px；表格细边框；首位/末位 margin 归零）。
- **输入区**：输入框 16px 防 iOS 缩放；占位符 `--muted`；发送按钮渐变但高度 42–44px，disabled/空输入态降到 60% 透明；附件按钮 42–44px。
- **面板（设置/诊断/信任）**：桌面右上/右下浮层圆角 20–24px、`--panel-strong`、`--shadow`、blur 18px；移动端底部抽屉（设置）或全宽卡片（诊断/信任）保留；关闭按钮 32px 触控友好；诊断状态徽章使用语义色 12% 底 + 深色文字（dark 提亮）。
- **宠物/社交**：宠物本体保留 SVG 彩色变体；名牌胶囊 `11px`、`--panel-strong`、细边框；访客条在移动端最多展示 3 个 chip + `+N`；确保不遮挡 footer/输入区。
- **Do / Don't**
  - Do：冷白留白、单一蓝紫焦点、胶囊状态、细边框、低透明阴影、44px 触控目标、统一图标库（线性 1.8px stroke）。
  - Don't：在气泡上叠毛玻璃、使用纯黑大阴影、同时出现三种以上高饱和色、把标题挤到换行、用两套线性图标表达不同功能、给无限装饰动画、从 DESIGN.md 复制专有字体或整段 CSS。

### 4.9 与现有模板/主题的兼容策略

- 保留 `--radius`, `--radius-sm`, `--blur`, `--shadow`, `--shadow-soft`, `--ring` 等已有变量名；新增 `--radius-lg/xl/pill`、`--surface-solid`、`--accent-3` 等必须写在 `:root`（浅色）和 `[data-theme="dark"]`（深色）两处，模板未覆盖时自动回落。
- Personalization 的 `glass` 模板即 Antigravity 基线；建议把新基线值同步进 `glass`（`vars.light/dark` 为空即回落，不需改 JS）；`paper`/`terminal`/`ocean` 继续通过覆盖变量工作，但需验证新组件（顶栏、气泡、Markdown）在 4 套模板下都可读。
- 房间主题若接线：`applyRoomTheme(r)` 在 `join()` 成功后调用，并只调 `--accent/--accent-2/--bg*/body 背景装饰`；`prefers-reduced-motion` 下关闭装饰层动画；同时在设置里提供“房间主题覆盖/关闭”选项，或至少让 chip 文案与实际一致。

---

## 5. 功能路线图（适配现有架构 + GitHub 小配件参考）

> 排序原则：先修正确性与视觉基线，再补聊天高频体验，最后做差异化与平台化。成本：S ≈ 0.5–1 人日，M ≈ 2–4 人日，L ≈ 5+ 人日。所有 GitHub 参考仅借**交互模式/小体积组件**，不要整段拷贝源码；许可证以各仓库根目录 `LICENSE` 为准，引入前复核。

### 高优先级（先做，直接放大特点）

| # | 功能 | 成本 | 适配现有架构的方式 | 可借鉴的 GitHub 小配件 / 许可证注意 |
| --- | --- | --- | --- | --- |
| 1 | **修复可见缺陷并接入房间主题**：join 标题换行、宠物名牌压 footer、顶栏控件收纳、diag 红点定位、中英文统一、`applyRoomTheme` 在 join 后调用、移除 `user-scalable=no` 与多指拦截 | S | 纯 `index.html` CSS + 少量 JS；`applyRoomTheme(r)` 已有函数，只需在 `join()` 设置 `currentRoom` 后调用；顶栏用 `<details>`/popover 收纳低频项 | `lucide-icons/lucide`（ISC，统一 1.8px 线性图标，自带 SVG 可内联）；`tabler/tabler-icons`（MIT，备选图标集） |
| 2 | **Antigravity 令牌层与 glass 基线升级**：按 §4 收敛重复 `:root` 块为单一来源（至少先文档化后由样式负责人合并）、新增 radius/surface/shadow token、白底云雾渐变、气泡/顶栏/输入区配方、限定 Markdown CSS 作用域 | M | 只需改 CSS 变量与选择器；保持变量名兼容 4 模板；先改 `glass` 默认，回归 `paper/terminal/ocean` 与 dark | `argyleink/open-props`（MIT，token 命名/尺度参考）；`primer/primitives`（MIT，语义色分层思路）；`floating-ui/floating-ui`（MIT，若弹层需要定位） |
| 3 | **消息交互补齐**：回复引用、表情反应、复制消息、搜索（Ctrl+F 面板）、未读分隔线、新消息“回到底部”胶囊 | M | 扩展 `addMsg/msgWrap` 与历史记录 schema（`{name,text,ts,replyTo?,reactions?}`，保持旧记录兼容）；Trystero 新增 `react` action 或复用 `chat` 带 type；UI 纯 DOM | `missive/emoji-mart`（MIT，表情选择器，可只用数据/精简 UI）；`iamcal/emoji-data`（MIT，emoji 短码/分类表）；`highlightjs/highlight.js`（BSD-3-Clause）或 `shikijs/shiki`（MIT，注意包体，单文件站点优先按需加载） |
| 4 | **命令面板 + 轻量 toast + 快捷键**：`Ctrl/⌘+K` 打开（切主题、复制邀请、开关历史同步、开诊断、清空输入、滚到底）；操作反馈统一 toast 替代零星系统消息；`Esc` 关闭所有浮层 | S–M | 一个内联 vanilla 模块 + 现有按钮 click handler 复用；toast 容器放在 `body` 顶层、`aria-live`；与 Personalization API `Personalization.set()` 对接主题 | `pacocoursey/cmdk`（MIT，仅借交互范式；React 组件不能直接用于本 vanilla 项目）；`floating-ui/floating-ui`（MIT）；`focus-trap/focus-trap`（MIT，弹层焦点陷阱） |
| 5 | **消息与连接状态可见性**：每条消息发送中/已送达/失败重试（Trystero action ack 或 peer 级心跳）；顶栏/诊断显示各 peer RTT 与连接状态；断线时输入区禁用并提示；离线草稿队列 | M | `chat.send` 增加 ack 回调/超时重发；`room.onPeerJoin/Leave` 已有；状态存于消息 DOM `data-state`，失败点击重发；本地历史标记 pending | `trystero-p2p/trystero`（MIT，先核对 LICENSE；以其 action ACK/房间事件模式为准）；`sindresorhus/p-*` 类重试思路可手写，避免新增运行时依赖 |

### 中优先级（增强体验与差异化）

| # | 功能 | 成本 | 适配现有架构的方式 | 可借鉴的 GitHub 小配件 / 许可证注意 |
| --- | --- | --- | --- | --- |
| 6 | **文件体验升级**：全屏拖拽提示层、粘贴/图片预览确认、接收端大小上限与取消、object URL 生命周期回收、图片灯箱（缩放/旋转/下载）、历史保留缩略图（IndexedDB） | M–L | `sendFile/files.onReceive*` 增加 `type:start/chunk/end` 或分片元数据；预览层独立于消息列表；缩略图写 IndexedDB 复用现有 IDB 思路 | `pqina/filepond`（MIT，仅借鉴拖拽/进度/校验 UX，插件较多勿整体引入）；`timmywil/panzoom`（MIT，图片缩放/拖拽）；`webtorrent/webtorrent`（MIT，超大文件可选，复杂且重，谨慎） |
| 7 | **信任层从“展示”走向“可执行”**：按 Tier 能力矩阵实际控制陌生人的文件/历史同步/宠物互动（折叠、逐次确认、拒绝）；安全码确认 + 邀请二维码；面板改造成三步入房引导 | M–L | `capabilitiesFor(tier, level)`（L4576）已有；在 `chat.onMessage`/`files.onReceive`/`sync.onMessage` 入口按 peer 的 DID 绑定结果检查能力；UI 复用 `onboardingHost/Guest.state()`；不改变后端协议 | `soldair/node-qrcode`（MIT，二维码生成）；`zxing-js/library`（Apache-2.0，扫码可选）；`dequelabs/axe-core`（MPL-2.0，a11y 自动审计，仅开发期） |
| 8 | **PWA 与离线壳**：`manifest.webmanifest` + service worker 预缓存 `index.html`、NanoNomad 资源，并把 marked/DOMPurify 锁定版本本地化；离线时仍能打开 join 页/历史 | S–M | 纯静态新增 `sw.js`/`manifest`；缓存策略 stale-while-revalidate；Trystero 仍在线加载但失败时 join 页已有错误提示；不改变聊天逻辑 | `GoogleChrome/workbox`（MIT，若需要生成 SW；单文件站点手写 SW 更轻）；`jakearchibald/idb`（ISC，IndexedDB Promise 封装） |
| 9 | **多语言与可访问性专项**：中/英词典（或统一中文）、`lang` 同步、触控目标 ≥44px、11px 文字提级、合并历史重渲染时暂停 `aria-live`、图片 `alt`、键盘可达的消息操作菜单、对比度审查 | S–M | 文案集中为 `I18N` 字典 + `data-i18n` 属性；不改业务逻辑；与 #1 一起做最省成本 | `dequelabs/axe-core`（MPL-2.0，CI/dev 审计）；`pa11y/pa11y`（LGPL-3.0，注意许可证，非必要不引入）；`formatjs` 过重，不推荐单文件项目 |
| 10 | **宠物轻量增强与性能护栏**：点击宠物触发气泡短语/心情、喂食/摸头小互动、设置里角色图鉴；移动端/低端设备限制访客引擎实例为 2、离屏暂停；情绪对聊天事件更细腻响应 | S–M | 复用 `PET_VARIANTS`、`PetMoodFSM.onEvent`、`petEvent`、`petSocial*`；仅新增交互 UI 与 CSS，不动引擎核心 | 上游 `@nanonomad/core` / `@nanonomad/characters`（**GPL-2.0-or-later**，改动/分发需遵守 GPL；不要复制进闭源分支）；`lottiefiles/lottie-web`（MIT，若做更轻的表情动画） |
| 11 | **对话导出与加密本地备份**：按房间导出 JSON / Markdown / 自包含 HTML；可选口令加密备份（WebCrypto AES-GCM）；导入合并去重 | S | 复用 `currentHistory`、`normalizeHistory`、`setHistory`；导出走 Blob 下载；备注中写清“身份私钥默认不可导出”的既有边界 | `eligrey/FileSaver.js`（MIT，下载兼容）；`Stuk/jszip`（MIT，若需打包附件；注意包体）；加密用浏览器 `crypto.subtle` 自写即可 |
| 12 | **主题/个性化升级**：自定义强调色与背景预设、模板实时预览卡片、可分享主题链接（hash 参数）、房间主题手动锁定/随机 | S–M | 扩展 Personalization `registerTemplate`/`config` 白名单与 `apply()`；主题链接走 `location.hash` 解析，不传敏感数据 | `Simonwep/pickr`（MIT，颜色选择器）；`argyleink/open-props`（MIT，预设色阶） |

### 低优先级（时间充裕再做，或先评估收益）

| # | 功能 | 成本 | 适配现有架构的方式 | 可借鉴的 GitHub 小配件 / 许可证注意 |
| --- | --- | --- | --- | --- |
| 13 | **房间欢迎/话题卡片与空状态插画**：房间空消息时展示柔和渐变空状态（“说句话开始聊天”）、话题卡片美化、分享房间链接按钮（复制 `?room=`） | S | 纯 DOM/CSS，复用 `#topic-card` 与 `messages` 空状态判断；复制用 `navigator.clipboard`（信任面板已有 fallback 写法 L8393） | `lucide-icons/lucide`（ISC）；插画可自绘 SVG，避免引入外部成员 |
| 14 | **消息微交互与贴纸/大表情**：移动端长按消息菜单、双击点赞、贴纸包（少量本地 SVG/emoji） | S–M | 事件委托挂在 `#messages`；复用 `chat` action 扩展 type；贴纸本地静态资源 | `missive/emoji-mart`（MIT）；贴纸素材注意版权，自己绘制或选 CC0 |
| 15 | **语音消息 / 短视频（WebRTC）** | L | 需新增媒体流权限、录制、分片/信令与降级；与现有文字/文件链路解耦，建议独立 action | `webtorrent` 无关；可参考 `RecordRTC/RecordRTC`（MIT）或原生 `MediaRecorder`，但需评估隐私与体积 |
| 16 | **房间口令加密（应用层 E2E）** | L | 涉及密钥派生（PBKDF2/Argon2）、消息与文件名加密、与信任层/历史同步的兼容；**超出本次“仅前端呈现与文档”范围**，需单独立项设计 | `paulmillr/noble-ciphers`（MIT，可选审计过的 JS 加密原语）；`trystero` 自身加密配置需以其文档为准（MIT，先核对 LICENSE） |

### 路线图前 5 项（按执行顺序）

1. **修复可见缺陷并接入房间主题**（S，高）——立即提升观感与可信度，消除死代码与明显错位。
2. **Antigravity 令牌层与 glass 基线升级**（M，高）——把所有后续 UI 统一到 §4 规范。
3. **消息交互补齐**（M，高）——回复/反应/复制/搜索/未读，是聊天工具留存最高的增量。
4. **命令面板 + toast + 快捷键**（S–M，高）——低成本显著提升“精致产品感”，同时收纳顶栏拥挤。
5. **消息与连接状态可见性**（M，高）——让 P2P 的不确定性可见、可重试，直接改善真实可用性。

---

## 6. 建议给样式 worker 的实施与验收清单

**实施边界**
- 只改 `index.html` 的 CSS/必要的前端呈现 DOM（以及本文件已列出的 JS 小修复，若任务授权），不改 Trystero action 协议、不碰 trust 凭证格式、不改密钥/身份存储。
- 先把重复的两份 `:root` token 合并为一份（或至少保持值一致），再叠 §4 新 token；每加一个 token 同时给 `[data-theme="dark"]` 与 `@supports not (backdrop-filter)` 回退。
- 逐套回归 Personalization 4 模板（glass / paper / terminal / ocean）+ light/dark/auto。

**验收（可在 headless Chrome 中复跑）**
- 1440×900、390×844 两档截图：join 标题单行不换行；卡片无横向溢出；聊天页宠物名牌不压 footer；顶栏按钮不溢出/不换行到难看。
- Join 后 `document.documentElement.dataset.roomTheme` 应为 8 个主题 id 之一（修复 #1 后）。
- 控制台无新增未捕获异常；`prefers-reduced-motion` 模拟下无位移动画；键盘 Tab 可到达所有顶栏/面板/输入区按钮且焦点环可见。
- Markdown 的链接/代码块/表格在 4 模板 + dark 下可读，外链带 `target="_blank" rel="noopener"`（现有逻辑保持不变）。
- 若后续引入任何 GitHub 小配件：记录仓库 URL、版本/tag、LICENSE 到 `docs/`，避免整段复制，优先自写等价小逻辑。

---

## 7. 审计结论摘要

- **现状**：单文件原生 JS 的 P2P 聊天应用，功能完成度高；已落地 AGX 样式、Signature 组件、Emoji Picker、Identity/Trust 浏览器测试页和独立 demo。工程仍缺少自动构建/测试/CI 与源码-内联同步门禁；本节 2.6 的界面问题来自 2026-12-28 历史审计，需对当前基线复核。
- **设计**：Antigravity 方向与现有 glass 基线高度一致；按本文件 §4 收敛为“冷白明亮表面 + 低浓度蓝紫云雾渐变 + 克制玻璃容器 + 大圆角 + 轻量蓝调阴影 + 宽敞间距 + 180–480ms 细腻动效 + 单一蓝紫点缀”，并保留 dark/template 兼容即可明显提升。
- **参考**：`E:\awesome-design-md` 无 skills、无 Antigravity 专属 DESIGN.md；有效资产是 54 套 Stitch 风格 DESIGN.md + preview，最值得借鉴的是 Expo / MiniMax / Together AI / Notion / Apple / Stripe（路径见 §3）。
- **下一步**：按 §5 前 5 项推进，并先落实 [P1/P2 韧性与同步方案](p1-resilience-and-sync.md) 中的 Markdown 降级、历史隐私边界、文件接收限额与静态同步校验；本次仅改动文档。
