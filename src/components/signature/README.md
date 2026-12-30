# Signature Components · 视觉签名层

> 给单文件 P2P 聊天应用 One File Chat 的一套独立「视觉签名」：亮玻璃 / 柔和蓝紫光晕，零依赖、可降级、可访问。
> 所有实现都位于 `src/components/signature/`，宿主只增加了 2 行资源引用（另加 1 行说明注释）。

## 目录

- [文件清单](#文件清单)
- [快速集成](#快速集成)
- [全局配置与初始化](#全局配置与初始化)
- [组件 1 · SignatureAura](#组件-1--signatureaura)
- [组件 2 · SignatureBubble](#组件-2--signaturebubble)
- [组件 3 · SignaturePresence](#组件-3--signaturepresence)
- [组件 4 · SignatureMagnetic](#组件-4--signaturemagnetic)
- [主题与设计契约](#主题与设计契约)
- [无障碍与 prefers-reduced-motion](#无障碍与-prefers-reduced-motion)
- [零依赖、体积与调研来源](#零依赖体积与调研来源)
- [验证记录](#验证记录)
- [预览截图](#预览截图)
- [已知边界与维护说明](#已知边界与维护说明)

## 文件清单

| 文件 | 作用 | 是否被 `index.html` 加载 |
| --- | --- | --- |
| `signature.css` | 4 个组件的样式、暗色适配、`prefers-reduced-motion` 显式降级 | 是（1 行 `<link>`） |
| `signature.js` | 经典 IIFE 运行时，暴露 `window.Signature`，自动增强宿主 DOM | 是（1 行 `<script defer>`） |
| `demo.html` | 独立展示页（模拟聊天 + 组件说明 + 明暗切换，可用 `?theme=dark`） | 否 |
| `previews/*.png` | 交付验证截图（demo 与真实 `index.html` 的明/暗/移动/交互/降级） | 否 |
| `README.md` | 本文件 | 否 |

运行时体积（未压缩 / gzip）：`signature.css` 21,549 B / 4,868 B；`signature.js` 32,257 B / 7,398 B。`demo.html` 仅用于展示，不进入应用加载路径。

## 快速集成

`index.html` 中**实际且唯一的预存文件改动**是在 `</head>` 前插入 3 行（第 2548–2550 行：1 行归属说明注释 + 2 行资源引用）：

```html
<!-- ===== SIGNATURE COMPONENTS (p2p-signature owner) — 2 asset lines below ===== -->
<link rel="stylesheet" href="src/components/signature/signature.css">
<script src="src/components/signature/signature.js" defer></script>
```

- 未修改任何宿主全局样式、既有 `<script>`、`<body>` 结构或 `docs/`。
- 没有 `package.json`、没有构建步骤、没有安装依赖；直接打开 `index.html` 或 `demo.html`（`file://`）即可运行。
- 使用经典 IIFE 而非 ES Module，避免 `file://` 下的模块 CORS 限制。

## 全局配置与初始化

`signature.js` 在 `DOMContentLoaded`（若已就绪则立即）自动执行一次 `Signature.init()`。关闭自动初始化：

```html
<!-- 方式 A：在 <html> 上加属性 -->
<html lang="en" data-signature-manual>
```

```html
<!-- 方式 B：在加载 signature.js 之前设置 -->
<script>
  window.SignatureConfig = { auto: false };
</script>
```

`window.Signature.version === "1.0.0"`。也可在加载后手动初始化 / 重建：

```js
// 关闭部分组件，或给组件传参
const controllers = Signature.init({
  aura: { intensity: 0.9, speed: 0.8 },
  bubble: { stagger: 36, maxStagger: 7 },
  presence: { typing: true },
  magnetic: { max: 5 }
});

// 通过 window.SignatureConfig 也可以在自动初始化前预设同样的对象；
// 将某个组件设为 false 可整体关闭（如 magnetic: false）。
// 再次调用 Signature.init({ force: true }) 会先销毁旧实例再重建。
```

`Signature.init()` 返回 `{ aura, bubble, presence, magnetic, destroy() }`；`destroy()` 会移除自动注入内容、类名、监听器和 observer。自动初始化的实例由内部单例持有，重复调用 `init()`（不带 `force`）直接返回已有实例。

## 组件 1 · SignatureAura

**定位**：全页环境光。注入固定定位的 3 个漂移光球、1 条极光带与 1 层细颗粒噪点，位于内容之下、宿主背景之上。纯 CSS 动画（transform/opacity），无 JS 逐帧循环。

**自动行为**：`mount()` 无参数时在 `<body>` 首位插入一个 `.signature-aura` 容器（`data-signature-aura`、`aria-hidden="true"`、`z-index:-1`、`pointer-events:none`）。若页面已有 `[data-signature-aura]` 则复用。`signature.css` 用 `body:has(> .signature-aura){ isolation: isolate; }` 保证负层叠上下文始终成立；真实宿主本身也已有 `body{position:relative;z-index:0}`。

**API**

```js
const aura = Signature.aura.mount({
  intensity: 1,        // 0–1.5，整体不透明度系数
  speed: 1,            // 0.25–3，动画速度倍率（内部 tempo = 1/speed）
  paused: false,       // 仅暂停动画，保留画面
  zIndex: undefined,   // 传入时覆盖 CSS 的 -1
  target: document.body, // 挂载点（仅创建时使用）
  insert: "prepend",   // "prepend"（默认）| "append"
  element: null,       // 复用已有元素
  document: document   // 可选，便于测试/iframe
});

aura.setOptions({ intensity: 0.8, paused: true });
aura.element;  // .signature-aura 节点
aura.destroy(); // 创建的元素会被移除；复用的元素只清理组件写入的内联变量/类
```

**结构**：`.signature-aura` 内含 `.signature-aura__ribbon`、`.signature-aura__orb--a/b/c`、`.signature-aura__grain`。光球使用 `filter: blur(...)` 与 `radial-gradient`；噪点使用内联 SVG `feTurbulence` data URI。

**主题**：`[data-theme="dark"]` 下自动降低整体强度（0.58 → 0.32）并改用更亮的蓝/紫/青组合，颗粒层切换为 `mix-blend-mode: screen`。宿主 `[data-room-theme]` 覆盖 `--accent` / `--accent-2` / `--bg` 时，光晕会随之偏色。

**降级**：`prefers-reduced-motion: reduce` 下所有动画为 `none`，光球与极光带停在写死的静态位置，仍保留完整环境光，不会变成空白。

## 组件 2 · SignatureBubble

**定位**：消息气泡的「到达 + 触摸反馈」。已有 `.msg-wrap` / `.msg` 保持宿主全部布局和配色，只追加动效层与玻璃质感伪元素。

**自动行为**：`Signature.bubble.auto()` 默认监听 `#messages` 与 `[data-signature-bubbles]`，对容器内已有以及后续通过 `childList` 新增的 `.msg-wrap` 自动增强：

- 给 `.msg-wrap.me / .them / .sys` 内的 `.msg` 添加 `signature-bubble` 及 `signature-bubble--me / --them / --sys`，并写 `data-signature-side`；
- 注入 `--signature-bubble-delay` 实现入场错峰（默认 36ms 步进、最多 7 档、110ms 批重置）；
- 监听全页 `pointermove`（passive），为悬停的 `.signature-bubble:not(.signature-bubble--sys)` 写入 `--signature-bubble-glow-x/y`，驱动跟随指针的玻璃高光。

**样式层次**：气泡自身 `position:relative; isolation:isolate; overflow:hidden`；`::before` 是掠过式光泽（仅 hover 时触发一次 `signature-bubble-sheen`），`::after` 是指针跟随径向高光；两者 `z-index:-1`，处于气泡背景之上、文字之下。`--sys` 系统消息不参与高光与扫光，仅保留入场动画。

**API**

```js
// 单个元素（传 .msg-wrap、.msg 或任意节点皆可）
const bubble = Signature.bubble.enhance(element, {
  side: "me",   // "me" | "them" | "sys" | "system" 别名 | "card"；缺省读宿主类名
  delay: 60     // 0–2400ms，入场延迟；减弱动态时不写入
});

// 监听一个容器（同一容器重复调用返回同一个 controller）
const observer = Signature.bubble.observe("#messages", {
  stagger: 36,       // 0–200ms
  maxStagger: 7,     // 0–20
  resetDelay: 110    // 20–2000ms，批次计数重置
});
observer.enhance(node, opts);
observer.destroy();

// 自动绑定全部目标
const auto = Signature.bubble.auto({
  root: document,
  targets: ["#messages", "[data-signature-bubbles]"], // 可为选择器数组或元素
  stagger: 36, maxStagger: 7, resetDelay: 110
});
auto.containers; // 各容器 controller
auto.destroy();
```

**玻璃卡片 helper**：`signature.css` 另提供 `.signature-glass`（背景、1px 亮边、内高光、`backdrop-filter`），以及 `.signature-bubble--card` 变体。宿主无需使用；`demo.html` 的面板用它展示非消息场景。静态元素若直接写 `class="signature-bubble signature-bubble--card signature-glass"`，无需 JS 即可具备入场/悬停效果；指针高光由 `autoBubble` 在页面无聊天容器时保留的全页监听驱动。

**注意**：增强只观察 `childList`，不监听 `class` 或 `characterData` 变化；更换整个 `#messages.innerHTML` 时新增节点仍会被捕获（宿主 `mergeHistory` 正是这种用法）。若宿主把消息包进额外的自定义外层，可显式调用 `Signature.bubble.enhance()` 或给容器加 `data-signature-bubbles`。

**降级**：`prefers-reduced-motion: reduce` 下不注入延迟、入场动画为 `none`、`::before/::after` 直接 `display:none`、hover 不产生位移，气泡完整可见且不响应鼠标动效。

## 组件 3 · SignaturePresence

**定位**：把「在线状态」变成会呼吸的信号灯，并提供可选的玻璃「正在输入」胶囊。包含三部分：

1. **状态灯** `.signature-presence`：默认绿（online），`connecting` 琥珀色，`away` 橙粉，`offline` 灰蓝且关闭呼吸环；`::before` 扩散环 + `::after` 柔光晕（3.2s 循环）。
2. **状态文本同步**：自动读取 `#status-text`，用 `MutationObserver`（`childList/characterData/subtree`）同步 `#status .status-dot` 的 `data-signature-state`。
3. **Typing 胶囊**：`.signature-typing`，三颗渐变呼吸圆点 + 可选 label + 周期性玻璃扫光。可由 `[data-signature-typing]` 声明式水合，也可由 API 创建。

**状态文本匹配顺序**：空文本或含 `connect / loading / linking / joining / waiting` → `connecting`；含整词 `offline` 或 `disconnect / left / failed` → `offline`；含整词 `away` 或 `idle` → `away`；其余 → `online`。因此宿主初始的 `Connecting...` 会变为琥珀色 `connecting`，加入后的 `3 online` 会转为绿色 `online`。

**自动行为**：`Signature.presence.auto()` 默认：

- 增强 `#status .status-dot` 并监听 `#status-text`；
- 增强所有 `[data-signature-presence]` 声明式信标（状态取属性值，如 `data-signature-presence="away"`）；
- 水合所有 `[data-signature-typing]` 节点。

**API**

```js
// 增强任意元素；watchText 可传元素或选择器
const ctrl = Signature.presence.enhance(el, {
  state: "online",           // 可选；优先级高于元素上的 data 属性
  watchText: "#status-text"  // 可选；持续根据文本同步状态
});
ctrl.setState("away");
ctrl.destroy();

// 直接切换状态（未增强的元素会被自动增强）
Signature.presence.setState("#status .status-dot", "connecting");

// 声明式：状态值直接写在 data-signature-presence 上
// <span class="signature-presence" data-signature-presence="away" aria-hidden="true"></span>

// 创建 Typing 胶囊
const typing = Signature.presence.createTyping({ label: "Mira is typing" });
document.querySelector("#messages").appendChild(typing);

// 或水合已有节点：<div data-signature-typing data-label="Mira is typing"></div>
Signature.presence.hydrateTyping(el, { ariaLabel: "Typing" });
```

- `enhance(element, options)` 返回 `{ element, setState(state), destroy() }`。`state` 只接受 `online | connecting | away | offline`，非法值被忽略。
- `createTyping({ label, ariaLabel, tagName = "div", document })` 返回已水合的 `.signature-typing` 元素。
- `hydrateTyping(el, { label, ariaLabel, document })` 幂等：已带 `data-signature-typing-ready="1"` 时直接返回；补入 3 个 `.signature-typing__dot`（包裹在 `aria-hidden="true"` 的 `.signature-typing__dots` 中）和 `.signature-typing__label`。label 来源优先级：已有 `.signature-typing__label` 文本 → `data-label` → `options.label`。无 label 时加 `.signature-typing--dots-only` 并写入 `aria-label`（默认 `"Typing"`）。
- `auto(options)` 返回 `{ controllers, destroy() }`。`options` 可含 `root`、`statusDot`（选择器/元素/false）、`statusText`（选择器/元素/false）、`beacons: false`、`typing: false`。

**在宿主中接入 typing（可选）**：当前协议没有 typing 信令，所以组件**不会凭空在真实聊天里插入输入状态**。当业务层收到输入事件时，可调用 `Signature.presence.createTyping({ label: "Mira is typing" })` 并挂到 `#messages`；收到消息或断线时移除该节点即可。示例见 `demo.html`。

**无障碍**：`createTyping` / `hydrateTyping` 只在缺失时补 `role="status"` 与 `aria-live="polite"`；圆点层对读屏器隐藏，label 可被读出；宿主 `#status` 已有 `role="status"`，状态灯保留宿主给出的 `aria-hidden="true"`，状态语义由文本 `#status-text` 承担，颜色不是唯一信息通道。

**降级**：减弱动态时扩散环和光晕停在静态位置（offline 仍保持隐藏外环），typing 的圆点固定为三档不同不透明度、扫光隐藏，仍能传达“正在输入”。

## 组件 4 · SignatureMagnetic

**定位**：克制的主行动按钮反馈。指针在按钮上时按钮最多朝指针偏移 6px（rAF 缓动跟随），离开后回弹；同时按钮表面有一层跟随指针的圆形柔光。只作用于 `#go`、`#send` 和 `[data-signature-magnetic]`。

**关键实现**：

- 位移写在 CSS 独立属性 `translate` 上，**不覆盖宿主 hover 用的 `transform`**（宿主 `#go:hover` / `#send:hover` 的 `translateY(-1px)` 等照常生效）；两者在视觉上叠加。
- 指针坐标写入 `--signature-magnetic-x/y`，驱动 `::after` 的 `radial-gradient` 柔光；hover 或 `:focus-visible` 时柔光显现。
- 位置计算会扣除当前 `translate`，磁场始终锚定元素布局位置，不会“追着自己跑”。
- 仅在 `pointerType !== "touch"` 时响应；触摸点击不会触发位移。
- 指针离开、取消或失焦时目标归零；rAF 在残余小于 0.35px 时直接吸附并清空内联 `translate` 停止循环（亚像素残差不可见）。

**API**

```js
const magnet = Signature.magnetic.attach(el, {
  strength: 0.24, // 0–0.6，按元素宽高比例计算目标位移
  max: 6,         // 0–14px，位移上限
  ease: 0.18      // 0.05–0.5，每帧缓动系数（越大越快）
});
magnet.setOptions({ max: 4 });
magnet.detach(); // 移除监听、内联变量并清理 translate

// 批量绑定 / 自定义选择器
const all = Signature.magnetic.attachAll({
  root: document,
  selector: "#go, #send, [data-signature-magnetic]",
  strength: 0.24, max: 6, ease: 0.18
});
all.instances;
all.detach(el);
all.destroy();

// 自动初始化等价于 attachAll()
Signature.magnetic.auto();
```

**逐元素覆盖**（可写在宿主 HTML 上，无需 JS）：

```html
<button id="send" data-signature-magnetic="0.32" data-signature-magnetic-max="5">Send</button>
<button data-signature-magnetic="off">不启用</button>
```

- `data-signature-magnetic="" | "on" | "true"` 使用默认强度；数字值作为该元素的 `strength`；`"off" | "false"` 跳过。
- 同一元素重复 `attach` 返回已有 controller（要改参数用 `setOptions`）。
- `Signature.magnetic.auto()` 就是 `attachAll()` 的别名。

**无障碍**：不改变按钮的语义、tabindex、点击区域或键盘行为；`:focus-visible` 同样点亮柔光，键盘聚焦时保留宿主 focus ring（`signature.css` 不覆盖 `outline/box-shadow`）。触摸设备不产生位移。

**降级**：`prefers-reduced-motion: reduce` 下 JavaScript 不施加任何位移（即使指针经过也清空并保持 `translate: none`），CSS 隐藏 `::after` 柔光；按钮恢复为静态原生按钮。媒体查询在运行中切换时也会立即归零。

## 主题与设计契约

- 所有公开类名以 `signature-` 开头（`signature-aura*`、`signature-bubble*`、`signature-glass`、`signature-presence`、`signature-typing*`、`signature-magnetic`），不覆盖宿主既有类名。
- 组件读取宿主 token 并提供兜底：`--accent`、`--accent-2`、`--border`、`--panel`、`--panel-strong`、`--text`、`--text-soft`、`--muted`、`--font`、`--radius`、`--shadow-soft`。因此与宿主亮色、`[data-theme="dark"]` 和 `[data-room-theme="..."]` 共存；暗色专用规则集中在 `[data-theme="dark"]` 选择器下。
- 不使用外部字体、图片、CDN 或运行时请求；噪点纹理由内联 SVG data URI 生成。
- 组件只做“呈现层增强”：不读写 `localStorage`、不修改宿主消息数据、不改变 `#messages` / `#send` 等节点的角色或文本结构，只追加类名、`data-signature-*` 属性、伪元素和内联 CSS 变量。唯一新增 DOM 是 `.signature-aura`（`aria-hidden`）。
- 样式全部位于 `signature.css`，未修改宿主全局样式或 `docs/`。

## 无障碍与 prefers-reduced-motion

**静态可访问性**

- Aura 与所有装饰伪元素/颗粒 `aria-hidden="true"`、`pointer-events:none`，不进入 tab 顺序、不拦截点击。
- Bubble 不改变消息 DOM 语义或文本对比度；高光和扫光都在文字之下。
- Presence 状态由文本 `#status-text` 和宿主 `role="status"` 表达；颜色仅作辅助。Typing 使用 `role="status"` + `aria-live="polite"`；若只显示圆点则补 `aria-label`。
- Magnetic 保留原生 `<button>`、键盘激活、禁用态与 `:focus-visible` 可见焦点；不劫持键盘或滚动。

**减弱动态（`prefers-reduced-motion: reduce`）**

`signature.css` 在末尾设有独立的显式降级区（不依赖宿主已有的全局 reset），`signature.js` 也通过 `matchMedia` 在运行时跳过延迟、位移并监听偏好变化：

| 组件 | 降级后的静态形态 |
| --- | --- |
| Aura | 动画 `none`；光球/极光带停在固定位置与透明度，环境光仍在 |
| Bubble | 入场动画 `none`、无错峰延迟；扫光与指针高光 `display:none`；hover 不平移不缩放 |
| Presence | 扩散环与光晕停在静态形态；offline 外环仍隐藏；Typing 圆点固定为三档不透明度，扫光隐藏 |
| Magnetic | 不写入任何 `translate`；柔光 `display:none`；键盘/点击行为不变 |

验证中实际断言了 `animationName === "none"`、伪元素 `display === "none"`、`translate` 的计算值为 `none` 等（见下节）。

## 零依赖、体积与调研来源

- **零新增依赖**：没有 `package.json`、没有 `node_modules`、没有第三方库、没有构建产物、没有网络资源。全部为手写 CSS/JS/HTML。
- **调研（仅作风格与交互参考，未复制代码或素材）**：
  - 本地 `awesome-design-md` 设计参考目录中的 `linear.app`、`lovable`、`framer`、`apple`、`raycast`、`vercel`、`opencode.ai` 的明暗表面、玻璃层和克制的动效语言；
  - GitHub 公开项目 `granim.js`（MIT）、`vanilla-tilt.js`（MIT）、`atropos`（MIT）用于了解渐变/指针倾斜的常见实现边界；`cursor-effects` 未找到明确 SPDX 许可，因此未采用其任何代码。
- 所有 CSS 动画、DOM 结构、API 与 demo 页面均为本项目原创实现。上述项目仅作为调研对象，不随本项目分发，也不构成运行时依赖。

## 验证记录

仓库本身是纯静态单文件项目，**无既有构建命令 / 无 package.json**。因此用以下方式验证（脚本为本次工作临时放在系统临时目录的测试脚本，未进入仓库）：

| 验证 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| JS 语法 | `node --check src/components/signature/signature.js` | 通过 |
| 补丁格式 | `git diff --check` | 通过（无空白错误） |
| 真实 `index.html` 自动初始化 | Chrome Headless + CDP 打开 `file://.../index.html` | `Signature.version === "1.0.0"`；`body > .signature-aura` 恰好 1 个、`aria-hidden="true"`、`z-index:-1`、默认不透明度 0.58；`#go`、`#send` 均带 `signature-magnetic`；`#status .status-dot` 自动带 `signature-presence`，初始 `Connecting...` 对应 `connecting` |
| 真实 `index.html` 聊天视图 | CDP 中隐藏 `#setup`、显示 `#chat`，向真实 `#messages` 注入 7 条示例消息并把 `#status-text` 改为 `3 online` | 7 个 `.msg-wrap > .msg` 自动获得 `signature-bubble` 与正确 `--me/--them/--sys`；状态灯同步为 `online`；控制台错误/警告列表 `[]` |
| 状态同步 | 在真实页面把 `#status-text` 在 `Connecting...` / `3 online` 间切换 | `connecting` ↔ `online` 正确跟随 |
| 气泡交互 | CDP 移动指针到真实 `.msg-wrap.me .msg` 上 | `--signature-bubble-glow-x/y` 为 `70.0% / 40.0%`；`::after` 不透明度 1；`::before` 动画 `signature-bubble-sheen`；hover 计算 `transform` 有约 -2px 上浮 |
| 磁吸按钮 | CDP 移动指针到真实 `#send` 右侧 | `translate: 5.19px -2.02px`；`--signature-magnetic-x/y: 83.4% / 30.0%`；`::after` 不透明度 1；宿主 hover `transform` 仍为 `translateY(-1px)`；移开后内联 `translate` 清空、计算值 `none` |
| 暗色主题 | 在真实页面设置 `data-theme="dark"` | aura 透明度降为暗色系数（过渡中测得 0.33）；`z-index` 仍为 -1，布局无破坏 |
| Demo 独立页 | CDP 打开 `demo.html`（`file://`） | 1 个 aura；7 条气泡；4 个状态信标 `online/connecting/away/offline`；Typing 胶囊水合出 3 个圆点、`role=status`、label `Mira is typing`；状态切换、悬停、磁吸与真实页一致；控制台错误列表 `[]` |
| 减弱动态 | CDP 以 `prefers-reduced-motion: reduce` 重新加载 demo 并在真实页复测 | aura/bubble/presence/typing 动画均为 `none`；气泡 `::before`、typing 扫光、磁吸柔光 `display:none`；磁吸按钮内联 `translate` 为空、计算值 `none` |

说明：真实 `index.html` 的聊天截图是在 Headless Chrome 中通过 DOM 注入示例对话得到的，用于验证宿主的真实 DOM/class/主题；没有建立真实 P2P 房间或修改应用业务逻辑。所有截图均由本机 Chrome 生成，存放在 `previews/`。

## 预览截图

所有路径相对于本目录（`src/components/signature/`）。

| 截图 | 内容 |
| --- | --- |
| `previews/demo-light.png` | 展示页亮色（1440×1000）：模拟聊天、4 个组件说明卡、状态信标 |
| `previews/demo-dark.png` | 展示页暗色（`?theme=dark`） |
| `previews/demo-hover.png` | 展示页交互态：指针悬停 `Send` 的偏移与柔光 |
| `previews/demo-reduced.png` | 展示页 `prefers-reduced-motion: reduce` 静态状态（与常规态视觉一致但无动效） |
| `previews/app-setup-light.png` | 真实 `index.html` 加入房间界面（1440×960）：宿主卡片原样保留，aura 在背景生效 |
| `previews/app-chat-light.png` | 真实 `index.html` 聊天视图（注入示例消息）：亮色、气泡、状态灯 `3 online`、`Send` |
| `previews/app-chat-dark.png` | 真实 `index.html` 聊天视图暗色 |
| `previews/app-chat-hover-light.png` | 真实 `index.html` 聊天视图：气泡与 `Send` 交互态 |
| `previews/app-chat-mobile.png` | 真实 `index.html` 聊天视图移动端（390×844） |

示例：`![demo light](previews/demo-light.png)`

## 已知边界与维护说明

- **Typing 不自动出现**：宿主协议没有 typing 信令，组件仅提供声明式水合与 API；`demo.html` 的 typing 胶囊是展示用法。接入真实输入状态时由调用方创建/移除节点。
- **只增强 `childList`**：气泡 observer 不监听属性/文本变化；若宿主未来改变 `.msg-wrap` 的结构或类名，请同步更新 `signature.js` 中 `resolveBubbleTarget` / `observeBubbles` 的选择器，或改用 `data-signature-bubbles` 显式声明容器。
- **依赖现代 CSS**：`color-mix()`、`:has()`、独立 `translate` 属性面向现代常青浏览器（Chrome 111+ / Safari 16.2+ / Firefox 121+ 一类）；不支持 `color-mix()` 的旧浏览器会损失部分颜色混合，但不会影响宿主原有样式（宿主自身也已大量使用 `color-mix()`）。
- **自定义配置的时机**：`window.SignatureConfig` 必须在 `signature.js` 执行前设置；已自动初始化后要重建请用 `Signature.init({ force: true, ... })`，否则会直接返回旧实例。
- **不要把 `signature-bubble` 加到同时依赖 `transform` 做定位的元素上**：它会占用 `animation`（`signature-bubble-in`）与 hover `transform`。消息气泡和普通卡片不受影响；如遇宿主自定义 transform，可用 `SignatureConfig: { bubble: false }` 关闭或调用 `Signature.bubble.enhance` 的按需路径。
- **截图成本**：`previews/` 约 6.8 MB，均为验证证据；如仓库需要瘦身，可整体删除该目录而不影响运行时。
