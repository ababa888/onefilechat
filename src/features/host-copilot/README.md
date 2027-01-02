# Host Copilot

独立、零依赖的房主点将、广播草稿和访客回复汇总模块，采用宿主 AGX 主题变量并兼容 CommonJS。

```html
<link rel="stylesheet" href="src/features/host-copilot/host-copilot.css">
<div id="host-target-bar"></div><div id="host-copilot-slot"></div>
<script src="src/features/host-copilot/host-copilot.js"></script>
<script>
HostCopilot.init({
  visitors:[{id:'x',name:'小明',group:'游戏组',avatar:'🙂'}],
  bridge:{getRecentReplies:()=>Promise.resolve([{peerId:'x',name:'小明',group:'游戏组',text:'今晚八点可以，我是黄金段位',ts:Date.now()}])},
  onSend:({targets,text})=>sendHostMessage(targets,text)
});
</script>
```

访客格式为 `{id,name,group,avatar}`。宿主可通过 `bridge.getRecentReplies()` 返回回复数组，也可在回复到达时调用 `HostCopilot.recordReply({peerId,name,group,text,ts})`。模块按 `peerId` 保留每位访客最新一条回复。宿主通过 `onSend({targets,text})` 提供发送能力；模块只在房主点击“确认并发送”后调用。

“访客回复汇总”支持游戏组队、朋友约饭、小组作业和全部访客分组。设置 OpenAI 兼容 Base URL、模型和 API Key 后会调用 `/chat/completions`；未配置、网络失败或响应格式无效时自动使用本地规则提取。BYOK 设置保存在本机 `localStorage`（`ofc.hostCopilot.v1`），配置后回复内容会发送到所填服务端。汇总卡片可将结果带入广播草稿并选中对应访客。

`HostCopilot.parse(text, visitors)` 可独立拆分规则草稿。`HostCopilot.generateSummary(group)` 返回汇总 Promise，`group` 可为模板组名或 `all`；`getReplies()`、`getSelected()` 分别读取已收集回复与选中访客。
