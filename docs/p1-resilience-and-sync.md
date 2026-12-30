# P1/P2：韧性、隐私边界与静态同步方案

> 盘点日期：2026-12-29。本文基于当前 `index.html`、`src/`、`vendor/`、`nanonomad-characters/` 和现有测试页的只读检查；以下是方案，不表示这些改动已经实现。
>
> 约束：保留纯静态部署和无 package/build 依赖的现状。实施可用轻量脚本和静态资源完成，不要求先引入打包器。

## 结论摘要

1. 主要在线硬依赖是 esm.sh 上的 Trystero 和 jsDelivr 上的 Markdown 依赖。Trystero 已懒加载，失败后可重试；Markdown 两个经典脚本位于主应用逻辑前，CDN 故障可能导致 Markdown 不可用。NanoNomad 已本地优先、CDN 兜底、emoji 最后兜底；signature 与 emoji-picker 走本地静态文件。
2. 本地历史受 500 条、256 Ki UTF-16 序列化长度预算约束，且默认允许向新成员同步；身份/信任数据落在 IndexedDB。文件发送端限制 50 MiB，接收端没有同等显式上限；历史只存文件占位文本，刷新后不能从历史恢复 Blob。P2P 不代表应用层端到端加密；公开 broker、房间名、在线状态等元数据仍有暴露面。
3. `src/` 与生产 `index.html` 同时维护。identity/trust/onboarding/personalization 存在内联副本；signature 与 emoji-picker 是外链模块。建议用零依赖 Python 校验器做 inline 区块比对，并校验外链目标和测试入口；先报告差异，不自动覆盖文件。

## 现状清单

| 面向 | 当前实现 | 边界与缺口 |
| --- | --- | --- |
| 实时依赖 | `index.html` 动态 `import('https://esm.sh/@trystero-p2p/mqtt')`，首次 Join 或诊断时加载；失败会清空 memoized Promise，允许再次尝试 | URL 未固定版本；esm.sh、MQTT broker 或网络不可用时 P2P 不可用。UI 可先工作，但没有离线聊天替代通道 |
| Markdown 依赖 | `marked`、DOMPurify、`github-markdown-css` 从 jsDelivr 获取 | `marked`/DOMPurify 是主应用逻辑前的普通脚本引用；未加载时仍可能执行后续逻辑并遇到缺失全局。CSS 失败则退回站点基础样式 |
| 宠物 | `vendor/nanonomad.umd.js` 优先；缺失才尝试固定版本 jsDelivr 引擎；角色 CSS/素材本地优先，CDN 兜底；失败时 emoji 宠物 | 核心聊天不应等待宠物资源；应保留现有 `file://` 特殊处理 |
| 本地视觉模块 | `src/components/signature/` 的 CSS/JS 与 `src/features/emoji-picker/` 的 CSS/JS 由 `index.html` 直接加载 | 文件丢失或路径大小写不一致会分别失去视觉增强或表情 UI；模块故障不应阻断主聊天 |
| 本地数据 | `localStorage` 保存偏好、昵称、房间聊天历史、同步开关及 emoji 设置/最近/分类；Identity 与 Trust 使用 IndexedDB | 无统一配额与清理 UI；隐私浏览、配额耗尽或 storage API 抛错时需要一致的提示/内存降级策略。IndexedDB 清除会丢失本地身份根 |
| 历史同步 | `chat_sync_history` 默认开启；`chat_<room>` 最多 500 条、JSON 序列化长度约 256 Ki UTF-16 单元，超限时删除较旧记录重试 | 新成员可能收到近期消息；P2P 分发不等于只在本机保存。单条大消息或多个房间的总 localStorage 用量仍可能耗尽配额 |
| 文件 | 发送端 `sendFile()` 拒绝大于 50 MiB；Trystero 提供传输进度；接收端用 metadata 显示进度，消息体使用 Blob/object URL | 接收端无显式大小/类型/并发限额；metadata 来自远端，不能信任；Blob 内存占用、对象 URL 生命周期和恶意文件名/类型需防护。历史只留占位文本 |
| 测试 | `src/identity.test.html`、`src/trust.test.html`、signature `demo.html`、emoji README 手动路径 | 没有统一 runner、CI 或静态源/内联同步检查；emoji-picker 未见独立测试页 |

## P1：先做可用性与安全边界加固

### 1. 外部依赖加载与降级

**Markdown 脚本要有明确的失败状态。** 保留本地静态部署，把 `marked` 与 DOMPurify 固定到已审阅版本，优先放入受控本地 vendor 目录；记录来源、许可证、版本和 SHA-256。若暂不 vendoring，至少固定 CDN URL 版本并提供次级镜像或超时处理。`renderMessage()` 应检查 `window.marked` 与 `window.DOMPurify`；缺少时用纯文本 `textContent` 显示消息，并给出“Markdown 暂不可用”提示，不把原文送入 `innerHTML`。

**Trystero 保持懒加载，补版本与失败体验。** 固定 npm 包版本对应的 esm.sh URL；保留失败后清除 Promise、允许重试的行为。Join 期间显示加载态，加载失败后保留输入并提供重试按钮/诊断入口。P2P 依赖不可用时说明消息不会发送，不把消息悄悄存本地并声称已送达。Broker 探测只是连通性提示，不保证实际可用。

**本地资源降级按影响面隔离。** signature 加载失败只丢失视觉增强；emoji-picker 失败时仍可用系统输入法或粘贴 Unicode；NanoNomad 继续本地 → CDN → emoji 顺序且不阻塞聊天。可增加部署预检；运行时提示应非阻塞。Service worker/PWA 可选，不是当前必要前提，也不能被描述为 Trystero 离线能力。

### 2. 本地存储与历史隐私

- 将历史同步开关改为首次使用明确确认，并说明新加入成员可能收到本机近期记录；可将默认改为关闭。关闭时必须禁止发送历史快照，不能只更新 UI 状态。
- 保留现有每房间 500 条/256 Ki 序列化长度预算，同时增加单条消息长度、房间数量或总字节预算。序列化长度不是磁盘实际字节数，应标作近似预算；捕获 `QuotaExceededError` 并提示可清理某房间历史。
- 提供清除此房间本机历史、清理全部聊天历史、清理身份/信任数据的动作。说明重置身份会更换 DID，并可能需要重新互认。不要顺带清除用户偏好或导出数据。
- 不在 localStorage 保存私钥原始材料、文件 Blob 或敏感附件；私钥继续通过不可导出 CryptoKey/IndexedDB 管理。Storage 不可用时提示数据是临时态，避免用户误以为刷新后仍在。
- 对 URL 中的 room 参数做长度和控制字符限制；错误/诊断信息不要输出完整邀请 token、私钥材料或消息正文。

### 3. P2P 文件收发边界

1. **两端限额一致。** 发送前和接收 metadata 到达时都检查大小，建议先以当前的 50 MiB 作为接收硬上限；再限制单 peer 和全房间并发数。超限应拒绝/取消并释放临时状态。检查实际累计字节，不只相信 metadata。
2. **Metadata 视为不可信输入。** 限制文件名长度，清理路径分隔符、控制字符和双向文本控制符；DOM 用 `textContent` 构造，下载名使用安全 basename。MIME 只作为展示提示，不用于安全断言；默认不自动执行/嵌入 HTML、SVG 等活动内容。
3. **分块接收与背压。** 确认当前 Trystero file action 的 progress API 约束；应用层补齐取消、超时、断线清理、累计大小和并发限额。大文件优先流式/分块写入 IndexedDB 或 OPFS，避免额外复制整份 ArrayBuffer。若 API 只能返回完整 Blob，则维持 50 MiB 上限并限并发，说明峰值内存可能高于文件大小。
4. **回收对象 URL。** 每条文件消息记录其 object URL，在消息 DOM 被清理/替换、房间切换、聊天卸载时调用 `URL.revokeObjectURL()`；不要在下载页还需要读取前过早撤销。
5. **说清保留语义。** 当前历史中的 `[File: name (size)]` 是占位文本，没有可恢复附件。传输成功不能描述为持久存储。若以后缓存附件，应单独征得用户选择，纳入总配额并提供清理入口。
6. **传输隐私说明准确。** WebRTC DataChannel 通常有传输层 DTLS 保护，但当前代码未见消息/文件的独立应用层加密密钥协商。不能把“P2P”或 broker 不转发正文表述成端到端加密；房间发现、broker、IP 连接信息与 metadata 仍可能暴露。若要抵御 broker/中间节点，需另立协议和威胁模型。

## P2：建立源文件与发布 HTML 的同步门禁

### 1. 声明每种模块的权威来源

| 模块 | 权威源 | 生产入口 | 同步策略 |
| --- | --- | --- | --- |
| Identity | `src/identity.js` | `index.html` 的 `INLINED identity.js` BEGIN/END 区块 | 精确比对；改源后更新区块 |
| Trust | `src/trust.js` | `index.html` 的 `INLINED trust.js` BEGIN/END 区块 | 同上；顺序依赖 Identity |
| Onboarding | `src/onboarding.js` | `index.html` 的 `INLINED onboarding.js` BEGIN/END 区块 | 同上；顺序依赖 Identity/Trust |
| Personalization | `src/personalization.js` 与 `.css` | `index.html` 对应内联区块 | JS/CSS 分别定位并比对 |
| Signature | `src/components/signature/signature.js/.css` | HTML `<script defer>` / `<link>` 外链 | 验证目标存在、引用唯一、路径正确，不复制源码 |
| Emoji Picker | `src/features/emoji-picker/emoji-picker.js/.css` | HTML `<script defer>` / `<link>` 外链 | 验证目标存在、引用唯一、BEGIN/END 注释成对 |

先只读比对 identity/trust/onboarding 与 personalization，确认 marker 可无歧义定位、源码与副本是否漂移，再确定生成器细节。若已有差异，人工审查决定权威版本；不要让脚本自动覆盖独有改动。

### 2. 无 package.json 的校验器

新增 `dev/check-static-sync.py`，只用 Python 标准库：

- 默认 `--check` 只读。提取唯一 BEGIN/END marker 之间内容，统一 CRLF/LF 后与源文件比较；失败报告模块名、首个差异行和 SHA-256，不打印源码正文或测试 fixture。
- 检查 `index.html` 中 signature/emoji-picker 的预期 link/script 各出现一次，目标存在、配对注释完整；路径按仓库大小写验证，避免 Linux 静态托管失效。
- 检查 Identity/Trust/Onboarding inline 区块顺序、所需 `src/` 文件与测试 HTML 存在；可选检查测试页 `<script src>` 相对目标。
- 未来可加 `--write` 生成 inline 区块，但只在显式选择时执行；多 marker、缺 marker、编码异常都报错，不做模糊替换。生成前后输出 diff，保留稳定边界注释。

不加 `package.json`、npm 依赖或打包器。以后有 CI 时再接入 `python dev/check-static-sync.py --check`；现在由维护者本地执行。

### 3. 变更流程与人工验证

1. 修改模块权威源；直接外链模块则确认引用仍存在，inline 模块执行生成/同步动作。
2. 运行静态同步检查，再打开 `index.html` 检查首屏、入房、明暗主题与降级。`file://` 验证不能证明所有浏览器的 IndexedDB/WebCrypto 行为一致。
3. Identity/Trust 分别打开 `src/identity.test.html`、`src/trust.test.html`；Signature 打开 `src/components/signature/demo.html`；Emoji Picker 按 README 手动路径执行。它们是浏览器手动回归入口，不等于自动测试覆盖。
4. 审查同步模块时同时检查源文件和最终 `index.html` 副本；发布前必须通过静态同步检查，避免测试新源码、页面却运行旧副本。

## 建议优先级与验收

| 优先级 | 工作 | 可验证完成条件 |
| --- | --- | --- |
| P1 | Markdown 依赖固定/本地化或安全回退；显式检测库缺失 | 任一 CDN 被拦时页面仍能进入 Join；纯文本消息可读；无未净化 HTML 注入路径 |
| P1 | 历史同步说明/默认策略、存储清理与配额提示 | 同步关闭时对端收不到历史快照；用户能清理单房间历史；配额错误有反馈 |
| P1 | 文件接收上限、metadata 防护、取消/清理与 object URL 生命周期 | 超限文件在接收端被拒绝；恶意文件名不影响 DOM/下载路径；取消/断线后没有悬挂进度与 Blob URL |
| P2 | 建立源/inline 映射与 `dev/check-static-sync.py --check` | 人为篡改任一 inline 副本或删除外链目标时，校验非零退出并指出模块 |
| P2 | 浏览器回归路径与发布清单 | 现有测试/演示入口可按文档打开；上线前静态检查和手动路径有记录 |
| P2 | 威胁模型与数据保留说明 | 产品文案区分本地存储、P2P 传输保护、broker/peer metadata 与应用层 E2EE 状态 |
