# Emoji Picker（独立表情选择器）

纯前端功能模块，零依赖、零外部资源、原生 Unicode 表情。不改后端协议、
不改 Trystero action / 信令、不改消息结构（发出的仍是既有 `{ n, t, ts }`
纯文本消息，表情只是消息文本里的 Unicode 字符，对端无需升级即可正常显示）。

## 为什么选它（现状缺口）

仓库现有功能：Trystero MQTT P2P、昵称/房间、Markdown 消息、文件/图片发送
（内联缩略图 + 点击新窗口打开）、剪贴板粘贴图片、拖拽上传、历史同步、
在线名单、房间主题、明暗主题、房间话题、宠物陪伴/宠物社交、信任层。
**输入栏没有表情选择器**，用户只能从系统输入法或别处复制表情。
候选清单里明暗主题、图片预览（内联）已有实现；消息反应、打字提示、在线
状态点需要新增传输 action/协议，不适合“不改协议”约束；消息搜索是另一个
纯前端候选（已列为后续扩展点）。因此选择表情选择器：纯前端闭环、风险最低、
每天聊天都会用到。

## 文件

| 文件 | 说明 |
| --- | --- |
| `emoji-picker.js` | 模块逻辑：数据（8 类约 350 个原生表情 + 中英文关键词）、搜索、最近使用、分类标签、键盘导航、光标插入、开关/API |
| `emoji-picker.css` | 全部 `.ep-*` 前缀样式；颜色只读宿主 CSS 变量，自动适配明/暗主题、房间主题与 Personalization 模板 |
| `README.md` | 本文件 |

对 `index.html` 仅新增 2 行接线（位于 `</head>` 前，带 `feature:emoji-picker`
注释标记）：

```html
<link rel="stylesheet" href="src/features/emoji-picker/emoji-picker.css">
<script src="src/features/emoji-picker/emoji-picker.js" defer></script>
```

运行时由模块自行把 `#ep-toggle` 按钮插入 `#bar`（`#send` 之前），把
`#ep-panel` 面板插到 `#chat` 之后（`position: fixed`，不受 `#chat` 的
`overflow: hidden` / `backdrop-filter` 裁剪）。不覆盖宿主的任何函数或事件
属性；插入表情时使用 `setRangeText` 并派发 `bubbles: true` 的 `input`
事件，复用宿主已有的 `#msg` 自动增高与发送逻辑。

## 功能

- 点击输入栏表情按钮（或键盘聚焦后按 Enter/Space）打开/关闭面板；
  `Esc`、点击面板外、关闭按钮均可关闭。
- 8 个分类：最近、笑脸、手势、自然、美食、活动、物品、符号；分类选择与
  最近使用（最多 24 个）持久化到 `localStorage`。
- 搜索：支持中文/英文关键词，空格分隔多关键词（AND）；搜索时跨全部分类。
- 点击表情在 `#msg` 当前光标/选区处插入（选区会被替换），保持焦点在输入框；
  面板保持打开便于连续插入多个表情。之后直接按 Enter 或点 Send 即可发送。
- 键盘无障碍：按钮 `aria-haspopup/aria-expanded/aria-controls`；面板
  `role="dialog"`；分类 `role="tablist"`；方向键在表情网格移动、Home/End
  首尾、搜索框按 `ArrowDown` 进入网格、Esc 关闭并归还焦点；`aria-live`
  播报结果数量。
- 响应式：桌面 8 列、≤720px 7 列，按钮尺寸与 `#file-btn` / `#send` 对齐；
  面板宽度/高度不超出视口。
- 明暗主题/房间主题/Personalization 模板：只使用宿主变量（`--panel-strong`、
  `--text`、`--border`、`--accent`、`--shadow` 等）并带兜底值。

## 开关

任一方式即可单独关闭/开启（关闭时模块不挂载任何 DOM；API 仍可用）：

1. `localStorage.setItem('chat_feature_emoji_picker', '0')`（刷新后生效；
   运行时也可调用 `ChatEmojiPicker.disable()`，写入同一 key 并立即卸载）
2. 删除 `index.html` 中带 `feature:emoji-picker` 注释的两行接线
3. 在加载脚本前设置 `window.ChatEmojiPickerConfig = { enabled: false }`
4. `<html data-emoji-picker="off">`
5. 控制台/宿主调用 `window.ChatEmojiPicker.disable()` / `.enable()`

## API（`window.ChatEmojiPicker`）

```js
ChatEmojiPicker.version                 // '1.0.0'
ChatEmojiPicker.enable() / disable()    // 挂载 / 卸载 + 持久化开关
ChatEmojiPicker.isEnabled() / isOpen()
ChatEmojiPicker.open() / close() / toggle()
ChatEmojiPicker.insert('😀')            // 在 #msg 光标处插入（纯函数式入口）
ChatEmojiPicker.categories()           // [{ id, label, count }, ...]
ChatEmojiPicker.on('open'|'close'|'insert', fn) / off(...)
```

## localStorage keys

- `chat_feature_emoji_picker`：`'0'` 关闭 / `'1'` 开启（默认开启）
- `chat_emoji_recent_v1`：最近使用的表情数组（≤24，按使用时间倒序去重）
- `chat_emoji_category_v1`：上次停留的分类 id

## 手动验证路径

1. 用浏览器打开 `index.html`（`file://` 或任意静态服务器均可，无构建步骤）。
2. 点 Join 进入任意房间（或离线时仅看输入栏按钮）：
   - `#bar` 中 `#send` 左侧出现笑脸按钮 `#ep-toggle`，与附件按钮风格一致。
3. 点击笑脸按钮，面板出现在输入栏上方；默认「最近」为空态提示。
4. 切到「笑脸」点 `😀`，再切「手势」点 `👍`：输入框依次出现 `😀👍`，
   光标停在末尾、输入框自动增高、焦点保持在输入框、面板保持打开。
5. 在输入框已有文字中间（或用鼠标/方向键移动光标后）再点表情：插入到
   光标处；选中一段文字后点表情：替换选区。
6. 搜索框输入「笑」「heart」「干杯」：结果实时过滤，底部显示数量；
   清空搜索恢复当前分类；无结果时显示空态文案。
7. 关闭面板再打开：`最近` 分类显示刚用过的表情并去重置前。
8. 右上角切明/暗主题（或 Personalization 换模板）：面板/按钮配色跟随。
9. 按 Esc / 点面板外 / 点关闭按钮：面板关闭；Esc 后焦点回到表情按钮。
10. 控制台 `ChatEmojiPicker.disable()` 后按钮与面板消失；`.enable()` 恢复。

## 后续可扩展点

- 消息搜索（纯前端闭环，下一个优先候选）、消息反应（需新增 Trystero action）、
  打字中提示（需新增 action）、在线状态点（profile user state 扩展）、
  图片灯箱放大预览（当前为内联缩略图 + 新窗口打开）。
- 表情面板：肤色修饰、自定义/收藏分组、GitHub 风格 `:shortcode:` 输入补全
  （需与 Markdown 渲染衔接）、跨设备同步最近使用。
