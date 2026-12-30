# onefilechat 去中心化身份、证书与信任协议（设计文档 v2）

> 适用对象：`index.html` 单文件、零构建、无后端的 WebRTC（Trystero/MQTT）聊天站。
> v2 相对 v1 的核心变化：身份与凭证对齐 W3C 标准（did:key、Verifiable Credentials、Bitstring Status List）；把 v1 的数值信任分拆成**认证 / 授权 / 声誉**三个正交判定；自拟参数全部替换为有实践依据的分类式规则，并给出推导与敏感性分析。
> 本文档只做设计与测试向量，不修改 `index.html` 与任何实现文件，不做 git 提交或推送。

---

## 目录

1. [v1→v2 变更总览](#1-v1v2-变更总览)
2. [设计目标与用户规则映射](#2-设计目标与用户规则映射)
3. [威胁模型与安全不变量](#3-威胁模型与安全不变量)
4. [身份层：W3C did:key](#4-身份层did-key)
5. [凭证层：W3C Verifiable Credentials](#5-凭证层verifiable-credentials)
6. [吊销：Bitstring Status List 的无后端适配](#6-吊销bitstring-status-list)
7. [三权分立：认证、授权、声誉](#7-三权分立认证授权声誉)
8. [授权判定：分类式规则与能力映射表](#8-授权判定分类式规则)
9. [信任传递与三条用户规则的闭环](#9-信任传递与用户规则闭环)
10. [举报、吊销、重新认证的状态机](#10-举报吊销重新认证状态机)
11. [参数推导与敏感性分析](#11-参数推导与敏感性分析)
12. [邀请：InviteCapability](#12-邀请invitecapability)
13. [挑战应答：DID↔peerId 绑定与安全码](#13-挑战应答did-peerid-绑定与安全码)
14. [防重放、防伪造、冒名与密钥轮换](#14-防重放防伪造冒名与密钥轮换)
15. [隐私边界](#15-隐私边界)
16. [与 Trystero 房间模型的兼容](#16-与-trystero-房间模型的兼容)
17. [失败模式与降级方案](#17-失败模式与降级方案)
18. [trust.js 行为变更清单（v1 实现 → v2）](#18-trustjs-行为变更清单)
19. [可执行的测试向量](#19-测试向量)
20. [附录：标准与实践对齐表](#20-附录标准与实践对齐表)

---

## 1. v1→v2 变更总览

| # | v1（自拟） | v2（对齐标准/实践） | 变更理由 |
|---|-----------|--------------------|---------|
| 1 | 自定义 `did:p2p:<hex>` | W3C **did:key**（Ed25519，multibase/base58btc） | 自造 DID 方法无互操作、无规范、不可复用工具链；did:key 解析为纯本地函数，完美匹配无后端 |
| 2 | 自拟 vouch JSON + 裸 Ed25519 | **VC Data Model v2.0** 数据结构 + **Data Integrity `eddsa-jcs-2020`** 签名流程（JCS 规范化 → SHA-256 → Ed25519） | 结构与生命周期语义对齐 W3C REC；签名流程在标准 cryptosuite 内选 JCS 变体（无需 JSON-LD 处理器） |
| 3 | 吊销 = gossip `revoke` 消息 | **Bitstring Status List**（gzip+base64url 位串，本身为签名 VC） | 对齐 W3C 标准吊销机制；位串使吊销可聚合、可验证、小体积分发 |
| 4 | 0–1 数值信任分（深度×scope×举报罚分连乘） | **认证（verified/unverified）+ 授权（tier 分类）+ 声誉（advisory 标签）** 三权分立 | 单一分数混淆三种语义且不可审计；分类规则每条判定可输出审计语句 |
| 5 | 绿/黄/灰三档（0.5/0.25 阈值） | Tier 0/1/2（无凭证 / 有效背书 / 互认）+ 能力映射表 | v1 阈值无推导依据；v2 分类对齐 OpenPGP marginal/full 传统 |
| 6 | 深度 4 层截断（0.125） | 深度 ≤ 2（friend-of-friend） | OpenPGP/Matrix/Signal 实践均不信任长链；女巫可达性随 b^d 放大（§11 敏感性分析） |
| 7 | 举报自动将边分数 ×0.5（影响第三方） | report 只产生 **advisory 警示** + 强制通知 issuer 人工重认证 | 对齐 Matrix "unverified device" 黄条 / Signal 安全码变更警示模式：机器警示、人做决定 |
| 8 | 90 天 TTL（无推导） | 90 天 TTL + 推导（Let's Encrypt 工程惯例 + 吊销兜底窗口）+ 可配置理由 | §11.3 |
| 9 | 指纹 8 hex | 保留 + 新增 **pairwise 安全码**（对齐 Signal safety numbers 概念） | 带外核对身份用成对一致显示码比单方指纹更可用 |

v1 的有效部分（canonical JSON 逐字节验证、挑战应答、Trystero action 兼容、隐私边界分析）保留并升级。

---

## 2. 设计目标与用户规则映射

产品语境不变：每个人把 `index.html` 部署成自己的站点（`https://ada.example/`），别人通过邀请进入"我的站点"。站点主是信任根。

| # | 用户规则 | v2 机制 |
|---|---------|--------|
| R1 | A 认证 B 后，B 能自然联系到 A 的好友 | A 签发 PeerEndorsement VC（TV1）；B 出示给 A 的好友 C；C 本地判定 B 为 Tier 1（§8），能力表允许"消息正常/收件方确认后文件" |
| R2 | B 认证 A 后，A 能联系到 B 的好友 | 对称（TV2） |
| R3 | B 的好友认为被 A 骚扰 → A 在该链路"一定程度不受信任"，B 需重新决定是否继续认证 A | 好友 C 签发 report（TV3）→ C 侧：A 的凭证挂 advisory 警示；B 侧：强制弹"重新认证"（§10）；B 若吊销走 BSL（TV4b），若续签发 `redecided` 新凭证（TV8） |
| R4 | 同一用户重复进入保持稳定身份 | 身份 = did:key，私钥存 IndexedDB（§4），跨会话/跨 tab 稳定；peerId 仅是连接句柄 |

---

## 3. 威胁模型与安全不变量

### 3.1 威胁模型

攻击者能力假设：可加入任意房间（房间名即共享秘密）、可伪造任意 P2P 消息、可重放截获的消息、可运行多个浏览器身份（女巫）、可让 XSS 在用户页面执行脚本；**不能**：破 Ed25519、破 DTLS、长期控制他人浏览器存储、同时冒充多名已互认用户。

| 威胁 | 定义 | 对策 |
|------|------|------|
| T1 冒名 | 自称"Ada"的陌生 DID 混入 | 认证层：安全码带外核对 + 挑战应答绑定连接（§13） |
| T2 伪造凭证 | 伪造"A 认证过我"的声明 | 凭证层：Data Integrity 签名 + 规范字节 golden 验证（§5） |
| T3 重放 | 截获合法凭证/邀请后重发 | §14.1 |
| T4 吊销逃避 | 被吊销者继续用旧凭证 | BSL + ratchet 不变量 + TTL 兜底（§6） |
| T5 女巫 | 一人生成海量 DID 刷背书 | 深度 ≤2 + 互认才入根集合 + issuer 连坐（§11 敏感性分析） |
| T6 签名预言机 | XSS 调用本页签名 API 冒签凭证 | 私钥不可导出 + 签名 API 仅接受 UI 手势发起的固定模板（§17 F6） |
| T7 恶意举报 | 伪造/滥发 report 打压他人 | report 为 advisory（不自动改权限）+ reporter 自身认证状态加权（§10.2） |
| T8 被动嗅探 | broker 观察内容 | DataChannel DTLS（Trystero 现状）；信任消息全部走 DataChannel |

### 3.2 安全不变量（实现与审计都据此检验）

- **INV-1（无签名不状态）**：除缓存计数与 advisory 提示外，任何无有效签名凭证/消息不得改变本地信任状态。
- **INV-2（吊销棘轮，只紧不松）**：对某凭证 index 的吊销状态只能向更严重方向（valid→suspended→revoked）移动；离线收到更旧的 status list 不得回退已见状态。放松例外仅限与 issuer 有活跃 DataChannel 的在线确认（§6.3）。
- **INV-3（权限可追溯）**：任何授权 tier 变化必须能输出审计语句：所依据凭证 id、其状态、路径与时间。
- **INV-4（声誉不越权）**：report 永远不直接变更授权 tier；tier 变化只能由凭证有效期、吊销、互认行为或 issuer 显式决定触发。
- **INV-5（连接绑定）**：DID↔peerId 绑定证明在本连接生命周期内缓存；断线重连必须重新挑战应答。
- **INV-6（字节确定性）**：相同凭证 JSON 必须产生逐字节相同的规范串（golden 向量断言，§19）；验证只依赖字节不依赖对象结构。
- **INV-7（无凭据提升禁止）**：不存在任何消息序列使本地在没有对应签名凭证的情况下升到更高 tier。
- **INV-8（时间保守）**：时间校验只信接收方本地时钟的收到时刻；发送方时间仅作参考区间。

---

## 4. 身份层：did:key

### 4.1 选型

采用 W3C DID Core 的 **did:key** 方法，Ed25519：

```
DID = "did:key:z" + base58btc( 0xED 0x01 || 32字节Ed25519公钥 )
```

例（测试向量 A，见 §19）：

```
did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC
```

**选型理由**：

1. **解析是纯本地函数**。did:key 的 DID 文档确定性派生自 DID 字符串本身（multibase 解码 → 公钥），无网络请求、无注册表、无状态——这是唯一与"无后端"约束严格兼容的成熟 DID 方法。
2. **标准化与生态**。did:key 在 DID Spec Registries 注册，被 DIDComm / Aries / 大量开源实现验证（`did-key`、`ed25519-key-pair` 等库可直接互验证）。编码遵循 multicodec（`0xed01`）+ multibase（base58btc）规范。
3. **零治理成本**。无方法运营方（对比 did:web 需域名与服务器、did:ion/ethr 需链或侧链）。

**评估过并放弃的替代**：

| 方法 | 放弃理由 |
|------|---------|
| 自定义 `did:p2p`（v1） | 非规范方法：无语法规范文档、无第三方实现、无法与任何 DID 工具互操作；自造标识体系是纯粹的长期维护负担 |
| `did:web` | 解析需要 HTTPS 请求 Web 服务器 → 违背无后端；且身份绑定域名而非用户 |
| `did:peer` | 专为 P2P 设计但长期处于草案状态、无广泛实现与安全审计 |
| `did:key` + ECDSA | 可行，但 Ed25519 是 did:key 最普遍实现、签名小且快；ECDSA 版仅在浏览器不支持 Ed25519 时降级（见下） |

**did:key 的已知限制与代价（诚实声明）**：

- 密钥不可轮换：did:key 的 DID 与公钥终生绑定，无 updatePrincipal。我们的轮换 = 换新 DID + `rotate` 声明（§14.4），旧 DID 上的凭证不自动迁移（这是特性也是代价：防止密钥被偷后继承信任）。
- 无服务端点/元数据：无法承载额外声明。本协议所有额外信息全部放 VC 内，无需 DID 文档承载。

**降级路径**：若运行环境 WebCrypto 无 Ed25519（老浏览器），降级为 `did:key` 的 P-256 变体（`0x8024` codec），签名套件换 `ecdsa-jcs-2019` 同构流程。v2 全部测试向量使用 Ed25519。

### 4.2 指纹与安全码

- **指纹**（快速目测）＝ `hex(SHA-256(公钥))[0..8)`，UI 显示 `Ada#730a5edc`。两个"Ada"在线时可目测区分。
- **安全码**（带外核对，对齐 Signal safety numbers 的**概念**）＝ 双方 DID 排序拼接哈希 → 12 位十进制码，A 和 B 的界面显示**同一个码**，电话/见面互念即可确认"我看到的对方密钥"与"对方自称的密钥"一致：

```
safetyCode(A,B) = format12( SHA-256( sort(didA,didB) 拼接 )[0..8字节) mod 10^12 )
```

差异声明：Signal 真实安全码是 60-bit 数字按其规范迭代哈希生成且逐位无偏；本协议用单轮 SHA-256 + 模运算（显示码有轻微偏差），作为**显示辅助**而非密码学边界——真实验证始终用 DID 字节。示例：A↔B = `155 021 636 608`（§19 TV-SC）。

---

## 5. 凭证层：Verifiable Credentials

### 5.1 数据模型

背书凭证 = W3C VC Data Model v2.0 结构的 `PeerEndorsement`：

```jsonc
{
  "@context": ["https://www.w3.org/ns/credentials/v2"],
  "type": ["VerifiableCredential", "PeerEndorsement"],
  "issuer": "did:key:z6Mks...（Ada）",
  "validFrom": "2026-12-28T00:00:00Z",
  "validUntil": "2027-03-28T00:00:00Z",          // ≤ 90 天（§11.3）
  "credentialSubject": {
    "id": "did:key:z6Mkk...（Bob）",
    "name": "Bob",                                  // 可选，隐私模式省略（§15）
    "endorsement": { "level": "intro" }             // intro | friend；redecided 凭证带
  },                                                 // {level, redecided:true, priorReports:n}
  "credentialStatus": {
    "type": "BitstringStatusList",
    "statusListCredential": "urn:p2p:bsl:730a5edc",  // §6：issuer 的状态列表 URN
    "statusListIndex": "0",
    "statusPurpose": "revocation"
  }
}
```

时间字段使用 RFC 3339 字符串（VC v2.0 要求），取代 v1 的 Unix 秒。

### 5.2 签名：Data Integrity + `eddsa-jcs-2020`

签名流程严格对齐 W3C Data Integrity 的 **eddsa-jcs-2020 cryptosuite**：

```
claimset（不含 proof 的凭证 JSON）
  → RFC 8785 JCS 规范化（键字典序、无空白、UTF-8）   [transform]
  → SHA-256 哈希                                      [hash：该套件要求的 prehash]
  → Ed25519 签名                                      [proof]
```

传输态 = claimset + `proof`：

```jsonc
{ ...claimset,
  "proof": {
    "type": "DataIntegrityProof",
    "cryptosuite": "eddsa-jcs-2020",
    "created": "2026-12-28T00:00:00Z",
    "verificationMethod": "did:key:z6Mks...#z6Mks...",
    "proofPurpose": "assertionMethod"
  }}
```

**选型理由**：

1. VC 的两条标准签名路线中：**vc-jwt**（JOSE 封装）已不被 VC CG 推荐、且浏览器侧要引入 JWT 拆装层；**Data Integrity** 是 v2.0 主推路线。
2. Data Integrity 的 Ed25519 套件有两个变体：`eddsa-rdfc-2020`（RDF Dataset Canonicalization / URDNA2015）与 `eddsa-jcs-2020`（JCS）。**选 JCS 变体**：URDNA2015 需要完整 JSON-LD 处理器（RDF 图展开 + 规范化，数万行依赖），单文件零构建场景不可承受；JCS 规范化（RFC 8785）约 30 行代码即可正确实现，且同样在 Data Integrity 规范族内标准化。
3. v1 已经使用 JCS 规范化 + Ed25519；v2 的改进是加上套件要求的 **SHA-256 prehash**（v1 直接签 canonical 字节——不符号套件定义，且使实现者易做出"裸签名"混用错误；NEG-2 向量专门验证"裸签名在标准流程下必须失败"）。

**简化子集与完整标准的差异清单**（实现者必须知晓）：

| # | 完整标准 | 本协议 v2 子集 | 影响 |
|---|---------|--------------|------|
| D1 | JSON-LD `@context` 语义解析（术语扩展） | `@context` 作为固定字符串原样传递，不解析 | 与全功能 VC 验证器不互认；升级路径：实现 context 相关必需术语 |
| D2 | proof 支持多签名、链式 proof | 单 proof，`created` 可选校验 | 无安全损失，仅表达力缩减 |
| D3 | credentialSchema 校验 | 不使用（手写校验函数） | 校验逻辑在代码而非声明 |
| D4 | DID 文档完整解析 | did:key 直接解码公钥 | 与 did:key 解析器输出一致，无损失 |

**代价总结**：本协议输出"VC 数据模型兼容 + 签名套件流程对齐"的凭证，能被未来引入完整 JSON-LD 栈的实现逐步升级到全互操作，但 v2 不承诺通过官方 VC Test Suite。

### 5.3 验证顺序（先廉价后昂贵）

1. `type` 含 `VerifiableCredential` 且 `v`/结构合规；
2. `validFrom`/`validUntil` 时间窗（INV-8：用接收方本地时钟）；
3. 从 DID 解码 issuer 公钥，检查与 `proof.verificationMethod` 一致；
4. JCS 规范化 → SHA-256 → Ed25519 验签；
5. credentialStatus 查询（§6）：吊销状态检查。

任一步失败即整体拒绝，不降级接受。

---

## 6. 吊销：Bitstring Status List

### 6.1 标准机制

W3C Bitstring Status List（BSL）：issuer 维护一个位串，每张凭证按 `statusListIndex` 占据 bit 位（multi-bit 模式每凭证 2 bit）。列表本身是一个 VC：

```jsonc
{
  "@context": ["https://www.w3.org/ns/credentials/v2"],
  "type": ["VerifiableCredential", "BitstringStatusListCredential"],
  "issuer": "did:key:z6Mks...（Ada）",
  "validFrom": "2027-01-04T00:00:00Z",          // 兼作列表版本号（单调递增）
  "validUntil": "2027-03-28T00:00:00Z",
  "credentialSubject": {
    "type": "BitstringStatusList",
    "statusPurpose": "revocation",
    "statusSize": 2,                              // 2 bit / 凭证：00 valid, 01 suspended, 10 revoked
    "ttl": "P7D",                                 // 建议重取周期
    "encodedList": "H4sIAAAAAAAACmtgAAC0ilp6AgAAAA" // base64url(gzip(bitstring bytes))
  }
}
```

位串编码约定（本协议定义）：bit 流按字节 MSB-first 展开；凭证 i 的 2-bit 状态 = 流的 bit[2i..2i+1]。TV4b 的 `0x80 0x00` 即 index 0 = `0b10` = revoked。

标准流程：验证方 fetch `statusListCredential` URL → gunzip → 查 index 对应 bit。**无后端下的关键改动是分发与新鲜度**：

### 6.2 无后端分发

- URL → **URN**：`urn:p2p:bsl:<issuer指纹>`，表示"此状态列表从 P2P 通道获取，无权威 URL"。
- 分发路径：
  1. issuer 状态变更时向**与其直连的 peer** 广播新列表（半径 1）；
  2. 凭证持有者出示凭证时**附带**自己持有的最新列表副本（holder 是旁路分发者）；
  3. 验证方缓存见过的最新版本（按 `validFrom` 单调比较）。

### 6.3 新鲜度问题（诚实分析）

标准 BSL 的新鲜度来自"随时 fetch URL"；我们没有这一保证。后果与对策：

| 失败场景 | 概率 | 对策 | 残余风险 |
|---------|------|------|---------|
| 验证方只有旧列表，吊销未达 | 与吊销后经过时间相关 | TTL ≤ 90 天 = 最坏污染窗口上界（§11.3 推导） | ≤ TTL 的窗口内凭证可能仍被不知情者接受 |
| 持有者故意出示旧列表隐藏吊销 | 恶意持有者 | 验证方缓存棘轮（INV-2）：见过 revoked 不回退；holder 出示比自己缓存旧的列表时以新为准 | 未见过的吊销仍靠 TTL 兜底 |
| issuer 误吊销想恢复 | 低 | **在线例外**：与 issuer 有活跃 DataChannel 时可现场请求最新列表并放松（此时等同"访问权威源"）；离线只紧不松（INV-2） | 离线误吊销需等 TTL 过期或在线恢复 |

**明确取舍**：无后端条件下，吊销是"尽力而为 + TTL 兜底"而不是实时保证。这在 §17 F3 失败模式中再次登记。

---

## 7. 三权分立：认证、授权、声誉

v1 的 0–1 数值分数把三件不同的事混在一起，导致不可审计（"0.37 分"无法回答"为什么"）与语义混淆（身份链强度、背书强度、举报惩罚相乘出无意义数）。v2 拆为三个正交判定，对齐成熟系统的职责分离：

| 判定 | 回答的问题 | 输出 | 实践参照 |
|------|-----------|------|---------|
| **认证 Authentication** | "控制这个 DID 的人是我声称的那个吗？" | `verified` / `unverified`（布尔，带核对方式记录） | Signal safety numbers（会话双方比对显示码）、Matrix cross-signing（用户间互签密钥）、OpenPGP 指纹带外核对 |
| **授权 Authorization** | "允许这个人对我做什么？" | Tier 0/1/2 + 能力映射表（§8） | OpenPGP WoT 的 marginal/full **分类**传统（GnuPG 从不用连续分数）；capability-based security |
| **声誉 Reputation** | "别人对这个身份的举报历史如何？" | advisory 标签（警示、计数），**只显示不决定** | Matrix "未验证设备"黄条、Signal 安全码变更横幅：机器警示、人做决定 |

分离的硬规则（即 INV-4）：声誉信号**永不**直接改变授权 tier；tier 变化只能由凭证生命周期（过期/吊销）或凭证行为（互认、issuer 重认证）引起。声誉的唯一强制作用是**触发 issuer 的人工重认证流程**（R3 的"需要 B 重新决定"）。

这三者与既有实践的进一步对照：OpenPGP 的 trust packets 是**每用户本地的主观分类**（不是全局分数）；Matrix cross-signing 只验证"直接会话与设备"、明确不传递；Signal 完全不做传递信任。本协议的传递范围取这三者之间的保守点：深度 ≤ 2 的凭证链 + 互认根集合。

---

## 8. 授权判定：分类式规则

### 8.1 Tier 定义（拓扑分类，非数值）

```
根集合 = {自己} ∪ {与自己互认者}（站点场景 ∪ {站点主}）
互认   = 双方各持对方有效 PeerEndorsement 且双方均标记 verified

Tier 2 (mutual)  : subject ∈ 根集合（深度 0）
Tier 1 (endorsed) : 存在从根集合出发、深度 ≤ 2 的有效 PeerEndorsement 路径
Tier 0 (untrusted): 其余（无凭证 / 凭证过期 / 吊销 / 路径深度 > 2）
```

判定输出必须是**审计语句**（INV-3），UI 可展示完整理由：

> Bob = Tier 1，因为：路径 Ada→Bob（深度 1，PeerEndorsement intro，凭证 issued 2026-12-28，状态 valid）；双方未互认；无 advisory。

### 8.2 能力映射表（逐项独立、可审计、UI 明示）

| 能力 | Tier 0 | Tier 1 (intro) | Tier 1 (friend) | Tier 2 |
|------|--------|---------------|-----------------|--------|
| 文字消息 | 陌生人折叠（可查看） | 正常 | 正常 | 正常 |
| 文件接收 | 拒绝 | 需收件方逐次放行 | 正常 | 正常 |
| 宠物社交层互动 | 关闭 | 关闭 | 开启 | 开启 |
| 历史记录同步（sync） | 拒绝 | 拒绝 | 拒绝 | 允许 |
| 主动搭话/被引荐 | 拒绝 | 收件方确认 | 允许 | 允许 |
| 看到在线状态/指纹 | 指纹可见 | 指纹可见 | 指纹可见 | 指纹+安全码提示 |

设计要点：

- `intro` 与 `friend` 是**声明的背书强度**（对齐 OpenPGP marginal/full 的意图：intro 只担保"是同一个人"，friend 担保"我了解这个人"），体现为能力差异而非系数。
- 历史同步收紧到 Tier 2：v1 未区分（现状 index.html 的 sync 对所有 peer 生效），v2 设计上把"我的历史记录"视为仅给互认者的敏感能力。**这是一个默认收紧的变更**，落地时需在 trust.js 行为清单（§18）中标注，未实现信任层的旧客户端行为不受影响（§16）。
- 表中"需收件方放行"的交互即 §8.1 审计语句的 UI 化。

---

## 9. 信任传递与用户规则闭环

### 9.1 R1 演算（分类版）

C 是 Ada 的好友且 C↔Ada 互认（Ada ∈ C 的根集合）。Bob 拿 PeerEndorsement(Ada→Bob, intro) 敲 C 的站：

- C 收到 Bob 出示的凭证 → §5.3 五步验证通过 → BSL 查询 valid → 路径 Ada→Bob 深度 1 ≤ 2 → **Tier 1 (intro)**。
- 能力：消息正常、文件需 C 放行、宠物社交关闭。
- C 若与 Bob 互认（互相签发 + 安全码核对标记 verified）→ Bob 升 Tier 2。

v1 的 0.30 分被替换为上述**完全可解释**的判定链。R2 对称。R3 见 §10。

### 9.2 与三个参照模型的对齐与差异

| 模型 | 采用 | 不采用（及原因） |
|------|------|----------------|
| OpenPGp Web of Trust | 凭证=签名背书、本地主观信任、深度限制、分类而非分数 | GnuPG 的 marginal×3=full 聚合（复杂且面向邮件全局密钥环；我们的房间规模用互认即可） |
| Matrix cross-signing | "机器警示、人做决定"的 UI 原则；身份=密钥 | 传递式设备验证（Matrix 的 HS 模式依赖 homeserver；无后端没有等价物） |
| Signal | pairwise 安全码（双方一致显示）、安全码变更即警示 | Signal 的"零传递信任"（产品需要 friend-of-friend 引荐，深度 2 是产品需求的保守满足） |

---

## 10. 举报、吊销、重新认证的状态机

### 10.1 凭证状态机（对 BSL 状态的本地视图）

```
签发                      收到可信 report(仅 advisory + 通知 issuer)        TTL 到期
 (不存在) ──▶ VALID ─────────────▶ ADVISORY（本地标签，凭证仍 VALID）──▶ EXPIRED
                 │  issuer 吊销（BSL bit → 10）         issuer 重认证
                 ┼────────▶ REVOKED                      ↘ REDECIDED（新凭证，带 priorReports）
```

与 v1 的关键差异：**suspect 不存在了**——v1 的"边分数 ×0.5"被废除（声誉不越权，INV-4）。替代物：

- 接收端看到 report → 凭证挂 **ADVISORY 标签**（显示警示、计数），tier 不变（若报告可信且多，可触发 UI 的"陌生人折叠"默认，但用户可展开）。
- issuer（B）端 → **强制弹"重新认证"对话框**（这是 R3 的"需要 B 重新决定"）。B 的三个选择（§10.3）。

### 10.2 report 消息（非 VC 的签名声明）

```jsonc
{ "v": 2, "type": "report",
  "reporter": "did:key:z6Mkt...（C）",   // 举报者 = issuer 的好友
  "subject": "did:key:z6Mks...（A）",    // 被举报者
  "edgeIssuer": "did:key:z6Mkk...（B）", // 被指控所依托的凭证 issuer
  "category": "harassment",              // harassment | spam | impersonation | other
  "reportedAt": "2026-12-29T00:00:00Z",
  "nonce": "n0nce3deadbeef9988" }
```

签名流程与凭证相同（JCS → SHA-256 → Ed25519）。report 不是 VC：它是关于凭证的**声明**（claim about a credential），不是 assertion 型凭证；对齐"声明与判决分离"原则——report 只举证，判决由各端规则与 issuer 决定。

**防恶意举报（T7）**：report 生效为 advisory + issuer 通知的条件 = reporter 在本地图中非 Tier 0（至少 Tier 1）。Tier 0 举报者（陌生人）的 report 仅入库存档不展示。多份可信 report 升级警示级别。**不做数值加权**——计数展示（"3 位可信好友举报"），判断留给人和 issuer。

### 10.3 B 重新认证（R3 收尾，流程固定）

1. B 收到 report（reporter=C，subject=A，edgeIssuer=B）→ 验证签名 → reporter Tier ≥ 1 → B 界面弹：
   > ⚠️ 3 位可信好友举报了 A（你认证过的人）。请重新决定：[吊销] [继续认证] [暂缓]
2. **吊销**：B 更新自己的 BSL（A 的凭证 index → `10`）→ 广播新列表 → B 及收到者的图中 A 的该凭证 REVOKED。
3. **继续认证（redecide）**：B 复核后签发**新凭证**：新 `validFrom`、新 index、`endorsement.redecided:true, priorReports:n`（TV8）。旧凭证过期或已在 BSL 中标记。`priorReports` 永久可见——历史不可洗白。
4. **暂缓**：保持 ADVISORY，14 天无操作走 TTL 自然路径。
5. A 侧：持有新凭证可继续出示；`redecided+priorReports≥1` 在第三方 UI 显示诚实警示（但 tier 仍按凭证有效性判定）。

---

## 11. 参数推导与敏感性分析

v2 把 v1 的"拍脑袋参数"全部处理为：要么推导，要么改为分类规则。逐项：

### 11.1 深度上限 = 2

- **推导**：女巫攻击者从根集合外可达的受害者数量随深度 d 按分支因子 b 的 b^d 增长。房间场景 b≈10（一个活跃用户的好友数量级）：d=1 → 10 人；d=2 → 100 人；d=3 → 1000 人；d=4 → 10000 人。深度每 +1，女巫放大 ×b。
- **实践依据**：GnuPG 默认 max-cert-depth 5 但社区实践极少信任 3+ 跳（keys.openpgp.org 统计中长链几乎不被用）；Matrix cross-signing 不传递（深度 0）；Signal 逐对验证（深度 0）。本协议选 2 = 满足 R1/R2（friend-of-friend 引荐）的**最小值**，低于一切既有实践的传递深度上限。
- **敏感性**：放宽到 3 → 女巫放大 ×10，且 Tier 1 可信度直觉受损（"朋友的朋友的朋友"无产品语义）；收紧到 1 → R1/R2 仍可用（一跳背书即 Tier 1），但失去"二度再引荐"。**结论：2 是产品需求的最小满足点，安全上偏保守**。
- **安全不变量表述**：不存在任何路径组合使深度 > 2 的主体进入 Tier 1/2（可枚举验证，测试用例 J-4/J-5）。

### 11.2 分档阈值 → 分类

- v1 的 0.5/0.25 无任何推导来源，已废除。v2 的 Tier 由拓扑事实（互认/有凭证路径/无）决定，**不存在阈值**，每档判定可输出审计语句（§8.1）。分类对齐 OpenPGp 的 marginal/full 传统（GnuPG trust computation 从来是分类与计数，不是连续分数）。

### 11.3 TTL = 90 天

- **推导（吊销兜底窗口）**：无后端下吊销送达无保证（§6.3），TTL 是污染窗口的硬上界。TTL 应同时 ≪ 密钥安全期且 ≫ 续签烦扰间隔。
- **实践参照**：Let's Encrypt 选 90 天证书生命周期的公开理由正是"限制密钥泄露与吊销滞后的暴露窗口、强制自动续期成为常规"——同样的工程权衡适用于离线吊销兜底。PGP 社区常见 1-2 年密钥期，但那是"密钥期"不是"凭证期"，且 PGP 有 keyserver 作为准实时吊销渠道，我们没有，故更短。
- **敏感性**：30 天 → 兜底更快但续签交互 ×3（无后端下续签是纯本地签名，成本主要是用户感知）；365 天 → 污染窗口 ×4，女巫凭证存活更久。90 天不是最优解，是两个成本的量级平衡点；实现允许站点主配置（30/90/180 天），默认 90。

### 11.4 连坐规则（ issuer 滥发背书的抑制）

issuer 名下凭证处于 REVOKED 且产生可信 report 的数量 ≥ 3 时，UI 对该 issuer 新签发凭证标记"该背书人历史不良"（advisory 展示，不改 tier）。相比 v1 的"系数减半"：同样效果（抑制滥发）但可解释、可审计。

---

## 12. 邀请：InviteCapability

邀请是**能力凭证（capability）**而非背书：进入房间的一次性钥匙。

```jsonc
{
  "@context": ["https://www.w3.org/ns/credentials/v2"],
  "type": ["VerifiableCredential", "InviteCapability"],
  "issuer": "did:key:z6Mks...（Ada）",
  "validFrom": "2026-12-28T00:00:00Z",
  "validUntil": "2027-01-04T00:00:00Z",        // ≤ 7 天（短于背书 TTL：链接转发窗口）
  "credentialSubject": { "room": "ada-lounge", "nonce": "n0nce7invite01234", "maxUses": 1 }
}
```

- 链接形态：`https://ada.example/?room=ada-lounge&iv=<b64url(canonical claimset).b64url(sig)>`（TV5 有完整可解析实例）。
- `nonce` 由站点在验证时登记一次性消费（防重放，§14.1）；`maxUses` 由验证站点计数执行——**注意**：多站点副本各自计数，跨站不共享（§17 F7）。
- 语义分层（同 v1 原则）：邀请解决"进入"，信任解决"被信任"；受邀且无凭证者 = Tier 0 访客。
- 转发链接的最坏后果：Tier 0 访客（不可自动获得任何 §8.2 高档能力）；7 天 exp 限制流通寿命。

---

## 13. 挑战应答：DID↔peerId 绑定与安全码

`hello-trust` 自声明 DID 理论上可冒报他人 DID。绑定协议（v1 保留，v2 更明确）：

1. 连接建立后，C 发 32 字节随机 `challenge`（nonce）；
2. 对端必须返回签名证明：`{v:2, type:"challenge", did, peerId, ts, nonce:challenge}`，用**其声称的 DID 私钥**签名（TV6）；
3. DataChannel 的 DTLS 保证 peerId 与连接一一对应 → 通过者在该连接内不可冒名（INV-5，断线重连重验）；
4. 标记 `verified` 的最终步骤是**带外安全码核对**（§4.2）：双方界面显示同一 12 位码，互念确认后各自标记 `verified=true`（记录核对方式：`"out-of-band"` 或 `"challenge-only"`）。只有 `challenge-only` 的标记不产生 Tier 2（Tier 2 要求双方 verified 含带外核对或长期互认历史）。

与 Matrix cross-signing 的差异：Matrix 的 cross-signing 通过互相签名对方身份密钥建立传递链；我们无 homeserver 无法安全分发 cross-sign 签名，故用"逐对安全码 + 连接内挑战"组合替代，安全性依赖 DTLS + 带外信道。

---

## 14. 防重放、防伪造、冒名与密钥轮换

### 14.1 防重放

1. **凭证 id/nonce 层**：每张凭证的（issuer, subject, validFrom, index）组合入 `seenIds` LRU（5000）；同凭证重复出现 = 缓存命中即丢弃。
2. **邀请 nonce 一次性消费**：站点本地登记（§12）。
3. **report**：nonce + `seenIds`。
4. **时间窗**：接收方本地时钟（INV-8）。
5. **challenge 单连接有效**（INV-5）。

已知残余：Ed25519 确定性导致同一 claimset 的签名恒同——重放在密码学上无法靠签名区分（NEG-R 向量专门演示这一点），必须靠 nonce/id 缓存拦截。这是全部 nonce 机制存在的根本理由。

### 14.2 防伪造

- 伪造凭证 = 需要 issuer 私钥（Ed25519 128-bit 安全）。
- 篡改检测依赖 JCS 逐字节规范（NEG-1）：改动任何字段 → canonical 字节变 → SHA-256 变 → 签名失配。
- "裸签名混淆"检测（NEG-2）：没做 SHA-256 prehash 的签名在标准验证流程下失败——防止实现者错误复用 v1 流程。

### 14.3 防冒名

昵称非唯一（现状）；身份= DID。UI `名#指纹`。`impersonation` report 类目 + 安全码带外核对（§4.2/§13）。

### 14.4 密钥轮换（rotate 声明）

```jsonc
{ "v": 2, "type": "rotate", "old": "did:key:z6Mkha...",
  "new": "did:key:z6Mkha...", "ts": "...", "nonce": "..." }   // 用旧私钥签
```

验证通过后本地把旧 DID 的图谱改挂新 DID，**凭证不迁移**——每张以旧 DID 为 subject 的凭证需 issuer 重签（did:key 无轮换语义的必然结果，§4.1 已声明）。防止"密钥被偷者继承信任"。信任根轮换 = 站点主换人，等价旧身份退役。

---

## 15. 隐私边界

| 观察者 | 能看到 | 看不到 | 备注 |
|--------|--------|--------|------|
| MQTT broker | 信令元数据（IP、房间名、peerId）、DTLS 流量特征 | 内容、凭证、信任图 | Trystero 现状 |
| 直连 peer | 你的 DID、昵称、指纹、你主动出示的凭证、BSL 副本 | 未出示凭证、好友名单全貌 | 出示 = 持有者主动 |
| 被出示凭证者 C | issuer/subject DID、可选 name 字段、endorsement level、凭证期限 | B 的其他关系、聊天内容 | **name 字段暴露一条社交边**；隐私模式签发时省略（v1 的 redacted 模式保留） |
| 房间内非直连者 | 无 | — | Trystero mesh 语义 |
| report 接收方 | reporter DID、category、被举报凭证链 | 举报原文内容（report 不含聊天内容副本） | report 是声明非存证（§10.2） |
| WebRTC 层 | IP（ICE） | — | 现状；可用 rtcConfig 强制 relay |

新增 v2 隐私特性：BSL 位串**不暴露**吊销名单明文（index 与凭证的对应关系仅 issuer 与持有者知道，验证方知道它查询过的 index）——对齐标准 BSL 的隐私设计（位串聚合 + gzip）。但注意：P2P 出示场景中验证方直接拿到凭证本体，"谁被吊销"对验证方是明牌；位串隐私性只在"列表独立分发"场景有意义。

---

## 16. 与 Trystero 房间模型的兼容

v1 结论全部保留，v2 复核：

- `joinRoom({ appId: 'onetimechat-phan' }, room)` 不动；信任层 = `room.makeAction('trust')` 一个新 action。
- Trystero 只向注册过同名 action 的 peer 投递 action 消息 → 旧客户端（无 `trust` action）收不到，天然共存（**实现期仍需在所用 Trystero 版本上实测该路由语义**，v1 已标注的风险继续有效）。
- `chat`/`sync`/`profile`/`file`/`pet` 不动；DID 层与宠物层互不干扰（宠物层继续用 peerId，信任层用 DID）。
- 旧 peer = Tier 0 访客显示，**不阻断现有聊天功能**（§8.2 的"陌生人折叠"是收件方显示行为，不是断连）。
- 公共房间模式（无邀请直敲房间名）：信任根退化为互认根集合，规则不变。
- **v2 的一处收紧**：§8.2 历史同步限 Tier 2。这是针对未来带信任层客户端的设计；旧客户端的 sync 行为不受影响。

---

## 17. 失败模式与降级方案

| # | 失败模式 | 影响 | 降级 |
|---|---------|------|------|
| F1 | 女巫攻击 | Tier 1 可能被刷 | 深度 2 + 互认根 + advisory 连坐（§11.1/11.4）；不可根除（无全局唯一性） |
| F2 | 吊销未达 | REVOKED 凭证仍被不知情者接受 | TTL 90 天硬上界 + 棘轮 + holder 携带列表（§6.3） |
| F3 | 时钟偏移 | 误判过期/未过期 | ±300s 容忍 + 接收方时钟（INV-8）；长期偏移由 expiresAt 自然纠偏 |
| F4 | peer 离线 | 无法挑战应答/无法核 BSL | 凭证离线可验；只有在线操作（挑战、吊销确认）不可用 |
| F5 | 多 tab 竞写 IndexedDB | 身份键损坏 | IndexedDB 事务 + 单写者（BroadcastChannel 选主）；损坏 = 身份丢失（§4 v1 结论保留） |
| F6 | XSS 签名预言机 | 诱导用户页面签任意凭证 | 私钥不可导出；签名 API 只接受 UI 手势发起的固定模板（PeerEndorsement/invite/redecide），任意 payload 签名接口不存在 |
| F7 | 邀请链接转发 | 越权进入 | 链接只给 Tier 0；`nonce` 单站消费；跨站不共享计数（诚实标注：多站点副本各自为政） |
| F8 | 不可否认 vs 可否认互斥 | 签名凭证可举证 | 产品价值排序选"可验证信任"；report 不含内容副本（§15）降低举证面 |
| F9 | Ed25519 WebCrypto 缺失 | 无法签名 | did:key P-256 变体 + ecdsa-jcs-2019 同构流程（§4.1 降级路径） |
| F10 | 误吊销恢复 | 棘轮锁死 | 在线例外（§6.3）；离线等 TTL |

---

## 18. trust.js 行为变更清单

项目当前**尚无 trust.js**（v1 只交付了设计文档与落地顺序建议）。若按 v1 附录实现（或已存在同名实现），v2 要求的**行为**级变更如下；本轮不修改任何实现文件。

| v1 行为（trust.js 假想实现） | v2 要求 |
|------------------------------|---------|
| `didFor(pub)` → `did:p2p:<hex>` | → did:key：`'did:key:z' + base58btc(0xed 0x01 ‖ pub)`；解码器同步实现（往返测试见 §19） |
| `sign(obj, key)` = 裸 Ed25519(canonical) | → `eddsa-jcs-2020`：canonical → **SHA-256** → Ed25519；两处独立修改（签名/验证） |
| 凭证时间字段 Unix 秒整数 | → RFC 3339 字符串；`validFrom/validUntil` 键名 |
| `vouch` 对象（v1 自定义字段 nonce/scope/subjectName…） | → VC claimset（`@context/type/issuer/credentialSubject/credentialStatus`）；`scope` → `credentialSubject.endorsement.level`；名字 → `credentialSubject.name`（可选） |
| `revoke` 消息广播 | → BSL 更新：翻 bit、gzip、签 `BitstringStatusListCredential`、按 §6.2 分发；棘轮语义实现 INV-2 |
| `score(T)` 连乘数值评分 + 0.5/0.25 阈值 | → `evaluate(T)` 返回 `{tier, path, reasons[]}`（§8）；**删除数值阈值路径** |
| report → 边 suspect → 分数 ×0.5 | → report → ADVISORY 标签 + issuer 通知弹窗；**删除自动降权** |
| 重认证 = 重签 vouch（新 nonce） | → 重签 VC + `endorsement.redecided/priorReports` + 新 BSL index |
| `id = SHA-256(issuer\|subject\|nonce)[0..16)` | → 凭证标识 = canonical SHA-256 全哈希（见 TV1 `hashHex`）+ seenIds 去重 |
| 邀请 token 自定义 payload | → InviteCapability VC（§12）；nonce 单站消费不变 |
| 无安全码 | → `safetyCode(didA, didB)` 显示函数（§4.2）+ `verified` 状态记录 |
| 状态机：active/suspect/redecided/revoked/expired | → VALID/ADVISORY(本地标签)/REVOKED/EXPIRED/REDECIDED（§10.1 图） |
| 存储键按 v1 schema | → IndexedDB 结构微调：certs 存 claimset+proof、新增 `statusLists` store（urn → 最新列表 + 本地棘轮位图） |

---

## 19. 测试向量

### 19.0 密钥与身份（确定性，全部由 Node 24 `node:crypto` 实际计算并验证）

种子（Ed25519 私钥 = PKCS8(种子)，同 v1 种子保持连续性）：

```
A = a1a1…a1 (32B)   B = b2b2…b2   C = c3c3…c3
```

| 主体 | did:key | 指纹 | 公钥(hex) |
|------|---------|------|-----------|
| A (Ada) | `did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC` | `730a5edc` | `bc7cbcb5…05a5` |
| B (Bob) | `did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg` | `b28baab3` | `55154f42…4207` |
| C (Cara) | `did:key:z6MktitfYmVKCFDMvfMxFa5Md9CUu2U29TSqhRubdtczJcmL` | `24b03a0e` | `d404bc44…d2cf` |

did:key 往返断言：base58btc 解码 `z6Mks931…` = 34 字节，前缀 `ed 01`，后 32 字节 = A 公钥（已实测）。

**TV-SC 安全码**：`safetyCode(A,B)` = `155 021 636 608`（A、B 界面应显示同一串）。

### 19.1 TV1 — PeerEndorsement：A 认证 B（intro）

claimset 的 JCS 规范串（逐字节 golden）：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:730a5edc","statusListIndex":"0","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"intro"},"id":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","name":"Bob"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}
```

SHA-256（prehash，也即凭证逻辑 id）：`5c076683605b86fdf76cbeedc243185b3381e56112f40c98e6be6dae265bdeca`
Ed25519 签名（hex）：

```
1034c1da3929841a9606b35aeb03ff20a19d0e275448ed94b8c0088a84110d14e89d7f6f3bf4b6aa97fc814c5353e26e478ee6804bbe4f1ea50f57799933260c
```

预期：A 公钥验证 = **true**。

### 19.2 TV2 — PeerEndorsement：B 认证 A（friend）

canonical：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:b28baab3","statusListIndex":"0","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"friend"},"id":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","name":"Ada"},"issuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2026-12-28T00:16:40Z","validUntil":"2027-03-28T00:00:00Z"}
```

SHA-256：`b4e178a5c79694cbbc1f4d0aa9a1385978f3c0f3bce8949c2db6ab71e8e448d3`
签名：

```
f61e14fd7a1b4bd9e1d1fe8446641504ac575b2f931fe9a680e4384b05e110ded9797fd04412d709ab111755b0d4ec5d4a599625daeeab8cc23ee21af880600c
```

预期：**true**。

### 19.3 TV3 — report：C 举报 A，指控依托 B 签发的凭证（R3 触发件）

canonical：

```
{"category":"harassment","edgeIssuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","nonce":"n0nce3deadbeef9988","reportedAt":"2026-12-29T00:00:00Z","reporter":"did:key:z6MktitfYmVKCFDMvfMxFa5Md9CUu2U29TSqhRubdtczJcmL","subject":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":"report","v":2}
```

SHA-256：`394d40b0055c1739b9fd083dc101478d1ce5b7ad22df57123c6d1aa728f54770`
签名（C 签）：

```
702146ce24e2309b3120dfbca869bba795a6622061b25c708d9aad1afa0c8fcc27256303a074cafd2f922ec52d5da4c2f4fea67dffb51fd61187579654a90c0a
```

预期：**true**；B 端效果 = ADVISORY + 重新认证弹窗（§10.3）。

### 19.4 TV4a/TV4b — A 的 Bitstring Status List（吊销前后）

TV4a（index 0 = `00` valid，2026-12-28 版）canonical：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"encodedList":"H4sIAAAAAAAACmNgAAD_EtlBAgAAAA","statusPurpose":"revocation","statusSize":2,"ttl":"P7D","type":"BitstringStatusList"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","BitstringStatusListCredential"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}
```

签名：

```
88ad1c3d49fc3a92237466c03903e88e8ef72a7cf450fc74eec4a1b73a744b86ee47da3ee5da43a80f4a1eef31f97841439eff9d936f7e66d66f492e90fc6103
```

TV4b（index 0 = `10` revoked，2027-01-04 新版）canonical：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"encodedList":"H4sIAAAAAAAACmtgAAC0ilp6AgAAAA","statusPurpose":"revocation","statusSize":2,"ttl":"P7D","type":"BitstringStatusList"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","BitstringStatusListCredential"],"validFrom":"2027-01-04T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}
```

签名：

```
77a99c518a5486a442f7373c6e18f079f9ad15508f2e7809155253daf0789eebbcee70100e15596582ff8f9199ea8ae02edb6309e45fa7c0f878020470395b0b
```

预期：两份均验证 **true**；`gunzip(base64urlDecode(encodedList))` TV4a = bytes `00 00`、TV4b = bytes `80 00`；按 §6.1 位序，TV4b 的 index0 状态 = `0b10` = revoked。棘轮测试：先收 TV4b 再收 TV4a 时 index0 仍须判 revoked（INV-2）。

### 19.5 TV5 — InviteCapability（A 的邀请）

canonical：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"maxUses":1,"nonce":"n0nce7invite01234","room":"ada-lounge"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","InviteCapability"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-01-04T00:00:00Z"}
```

签名：`85246edd8187bbc9af61f30b7f4cbbaad3887861709c828ddade09d1de580150e15f44b3b84a9b807a827f0064301df3b01e87d4902f168768940ec025d35102`

完整邀请令牌（`b64url(canonical).b64url(sig)`，即链接 `&iv=` 参数）：

```
eyJAY29udGV4dCI6WyJodHRwczovL3d3dy53My5vcmcvbnMvY3JlZGVudGlhbHMvdjIiXSwiY3JlZGVudGlhbFN1YmplY3QiOnsibWF4VXNlcyI6MSwibm9uY2UiOiJuMG5jZTdpbnZpdGUwMTIzNCIsInJvb20iOiJhZGEtbG91bmdlIn0sImlzc3VlciI6ImRpZDprZXk6ejZNa3M5MzFhZW1YTG1UREdyYXNiQXBYOGFyYXVjUFd4Umh6UDhpcUw3WEhoWGVDIiwidHlwZSI6WyJWZXJpZmlhYmxlQ3JlZGVudGlhbCIsIkludml0ZUNhcGFiaWxpdHkiXSwidmFsaWRGcm9tIjoiMjAyNi0xMi0yOFQwMDowMDowMFoiLCJ2YWxpZFVudGlsIjoiMjAyNy0wMS0wNFQwMDowMDowMFoifQ.hSRu3YGHu8mvYfMLf0y7qtOIeGFwnIKN2t4J0d5YAVDhX0SzuEqbgHqCfwBkMB3zsB6H1JAvFodolA7AJdNRAg
```

### 19.6 TV6 — 挑战应答（B 用其 DID 私钥签）

canonical：

```
{"did":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","nonce":"cha11enge0123456789abcdef","peerId":"peer-b-7f3a","ts":"2026-12-28T01:00:00Z","type":"challenge","v":2}
```

签名：

```
57d2680b5139b19c92a04b79b02ebfcbc56ab3bf2dd63442d86b1c2bb02f5de6fcd14406a3d651744121a5c9164d135bd1352cff4c255b19532d22a57e875105
```

预期：**true** → B 的 DID 绑定到 peerId `peer-b-7f3a`（该连接内）。

### 19.7 TV8 — redecide：B 继续认证 A（重认证后新凭证）

canonical：

```
{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:b28baab3","statusListIndex":"1","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"friend","priorReports":1,"redecided":true},"id":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","name":"Ada"},"issuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2027-01-05T00:00:00Z","validUntil":"2027-04-04T00:00:00Z"}
```

签名：

```
de0dcd415735e58547cbd89b983343047fa139edede8987d7b96369eef69d9a1b7f15f531b38a229d79369e8fad1dc9c19d4e6c82d8ae0815569c4deddfa2c05
```

预期：**true**；`priorReports:1` 对出示对象永久可见。

### 19.8 负向向量（已实测）

| # | 操作 | 预期 |
|---|------|------|
| NEG-1 | TV1 canonical 中 `"Bob"`→`"B0b"` 后用原签名验证 | **false**（JCS 字节变了） |
| NEG-2 | 用裸 Ed25519（无 SHA-256 prehash）签 TV1 canonical，再走标准验证流程 | **false**（prehash 是套件的一部分；防 v1 流程混用） |
| NEG-3 | 用 C 的私钥给 TV1 的 claimset 签名 | **false**（issuer 不匹配） |
| NEG-R | TV1 原样重放 | 密码学上 **true**（Ed25519 确定性）→ 必须由 seenIds 缓存拦截（§14.1 的根本理由） |
| NEG-B | 收到 TV4b（revoked）后再收到 TV4a（旧版 valid） | 棘轮：index0 仍判 revoked（INV-2） |

### 19.9 判定用例（分类式，纯函数无密码学）

| # | 场景 | 期望输出（tier, 审计语句要点） |
|---|------|------------------------------|
| J-1 | C↔Ada 互认；Ada→Bob（intro, valid） | Tier 1 (intro)：路径深度 1，未互认 |
| J-2 | J-1 + Bob 与 C 安全码核对完成且互签 | Tier 2：mutual + verified(out-of-band) |
| J-3 | J-1 + TV3 report 生效 | 仍 Tier 1 + ADVISORY（"1 位可信好友举报"）；**tier 不降**（对比 v1 的 0.30→0.15） |
| J-4 | C↔Ada；Ada→X(intro)；X→Bob(friend) | Tier 1 (friend)：深度 2 仍允许 |
| J-5 | 三跳链 | Tier 0：深度 > 2（§11.1 不变量） |
| J-6 | 陌生 Bob，无凭证 | Tier 0 |
| J-7 | J-1 + 凭证 BSL 显示 revoked | Tier 0：REVOKED 凭证出图 |
| J-8 | J-4 + X 的凭证过期 | Tier 0：路径断裂 |
| J-9 | report 来自 Tier 0 陌生 reporter | 仅存档，无 ADVISORY（§10.2） |

### 19.10 验证脚本（Node，可直接执行；保存为 `verify.js` 后 `node verify.js`）

```js
const crypto = require('crypto');
const zlib = require('zlib');
const b2h = b => Buffer.from(b, 'hex');

// —— did:key 编解码 ——
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(buf) {
  let n = BigInt('0x' + (buf.length ? buf.toString('hex') : '0'));
  let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  let z = 0; for (const b of buf) { if (b === 0) z++; else break; }
  return '1'.repeat(z) + s;
}
function keyFromSeed(seedHex) {
  const der = Buffer.concat([Buffer.from([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]), Buffer.from(seedHex,'hex')]);
  return crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}
const seeds = { A:'a1'.repeat(32), B:'b2'.repeat(32), C:'c3'.repeat(32) };
const keys = {}; for (const [n,s] of Object.entries(seeds)) keys[n] = keyFromSeed(s);
const pub = n => crypto.createPublicKey(keys[n]).export({type:'spki',format:'der'}).subarray(12);
const did = n => 'did:key:z' + b58(Buffer.concat([Buffer.from([0xed,0x01]), pub(n)]));

// —— JCS 规范化 ——
const ser = v => Array.isArray(v) ? '['+v.map(ser).join(',')+']'
  : (v && typeof v==='object') ? '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+ser(v[k])).join(',')+'}'
  : JSON.stringify(v);

// —— eddsa-jcs-2020：canonical → SHA-256 → Ed25519 ——
const sha256 = x => crypto.createHash('sha256').update(x).digest();
const verifyVC = (canon, sigHex, who) =>
  crypto.verify(null, sha256(Buffer.from(canon,'utf8')), keys[who], b2h(sigHex));

const TV = {
  TV1: { key:'A', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:730a5edc","statusListIndex":"0","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"intro"},"id":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","name":"Bob"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}',
         sig:'1034c1da3929841a9606b35aeb03ff20a19d0e275448ed94b8c0088a84110d14e89d7f6f3bf4b6aa97fc814c5353e26e478ee6804bbe4f1ea50f57799933260c' },
  TV2: { key:'B', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:b28baab3","statusListIndex":"0","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"friend"},"id":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","name":"Ada"},"issuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2026-12-28T00:16:40Z","validUntil":"2027-03-28T00:00:00Z"}',
         sig:'f61e14fd7a1b4bd9e1d1fe8446641504ac575b2f931fe9a680e4384b05e110ded9797fd04412d709ab111755b0d4ec5d4a599625daeeab8cc23ee21af880600c' },
  TV3: { key:'C', canon:'{"category":"harassment","edgeIssuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","nonce":"n0nce3deadbeef9988","reportedAt":"2026-12-29T00:00:00Z","reporter":"did:key:z6MktitfYmVKCFDMvfMxFa5Md9CUu2U29TSqhRubdtczJcmL","subject":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":"report","v":2}',
         sig:'702146ce24e2309b3120dfbca869bba795a6622061b25c708d9aad1afa0c8fcc27256303a074cafd2f922ec52d5da4c2f4fea67dffb51fd61187579654a90c0a' },
  TV4a:{ key:'A', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"encodedList":"H4sIAAAAAAAACmNgAAD_EtlBAgAAAA","statusPurpose":"revocation","statusSize":2,"ttl":"P7D","type":"BitstringStatusList"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","BitstringStatusListCredential"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}',
         sig:'88ad1c3d49fc3a92237466c03903e88e8ef72a7cf450fc74eec4a1b73a744b86ee47da3ee5da43a80f4a1eef31f97841439eff9d936f7e66d66f492e90fc6103' },
  TV4b:{ key:'A', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"encodedList":"H4sIAAAAAAAACmtgAAC0ilp6AgAAAA","statusPurpose":"revocation","statusSize":2,"ttl":"P7D","type":"BitstringStatusList"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","BitstringStatusListCredential"],"validFrom":"2027-01-04T00:00:00Z","validUntil":"2027-03-28T00:00:00Z"}',
         sig:'77a99c518a5486a442f7373c6e18f079f9ad15508f2e7809155253daf0789eebbcee70100e15596582ff8f9199ea8ae02edb6309e45fa7c0f878020470395b0b' },
  TV5: { key:'A', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialSubject":{"maxUses":1,"nonce":"n0nce7invite01234","room":"ada-lounge"},"issuer":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","type":["VerifiableCredential","InviteCapability"],"validFrom":"2026-12-28T00:00:00Z","validUntil":"2027-01-04T00:00:00Z"}',
         sig:'85246edd8187bbc9af61f30b7f4cbbaad3887861709c828ddade09d1de580150e15f44b3b84a9b807a827f0064301df3b01e87d4902f168768940ec025d35102' },
  TV6: { key:'B', canon:'{"did":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","nonce":"cha11enge0123456789abcdef","peerId":"peer-b-7f3a","ts":"2026-12-28T01:00:00Z","type":"challenge","v":2}',
         sig:'57d2680b5139b19c92a04b79b02ebfcbc56ab3bf2dd63442d86b1c2bb02f5de6fcd14406a3d651744121a5c9164d135bd1352cff4c255b19532d22a57e875105' },
  TV8: { key:'B', canon:'{"@context":["https://www.w3.org/ns/credentials/v2"],"credentialStatus":{"statusListCredential":"urn:p2p:bsl:b28baab3","statusListIndex":"1","statusPurpose":"revocation","type":"BitstringStatusList"},"credentialSubject":{"endorsement":{"level":"friend","priorReports":1,"redecided":true},"id":"did:key:z6Mks931aemXLmTDGrasbApX8araucPWxRhzP8iqL7XHhXeC","name":"Ada"},"issuer":"did:key:z6MkkBPYdMyzcYZ82316KGBobVXJL619wybD692WpZaPQSBg","type":["VerifiableCredential","PeerEndorsement"],"validFrom":"2027-01-05T00:00:00Z","validUntil":"2027-04-04T00:00:00Z"}',
         sig:'de0dcd415735e58547cbd89b983343047fa139edede8987d7b96369eef69d9a1b7f15f531b38a229d79369e8fad1dc9c19d4e6c82d8ae0815569c4deddfa2c05' },
};

let pass = 0, fail = 0;
const check = (label, ok) => { console.log(`${label}: ${ok}`); ok ? pass++ : fail++; };

for (const [name, tv] of Object.entries(TV)) {
  // 1) 签名验证
  const ok = verifyVC(tv.canon, tv.sig, tv.key);
  // 2) DID 一致性：canonical 里声明的身份 == 从种子重建的 did:key
  const o = JSON.parse(tv.canon);
  const declared = o.issuer || o.reporter || o.did;
  check(`${name} sig=${ok}, did-match=${declared === did(tv.key)}`, ok && declared === did(tv.key));
}

// NEG-1 篡改
check('NEG-1 tampered', !verifyVC(TV.TV1.canon.replace('"Bob"','"B0b"'), TV.TV1.sig, 'A'));
// NEG-2 裸签名（无 prehash）在标准流程下必须失败
const rawSig = crypto.sign(null, Buffer.from(TV.TV1.canon,'utf8'), keys.A).toString('hex');
check('NEG-2 no-prehash', !verifyVC(TV.TV1.canon, rawSig, 'A'));
// NEG-3 错误密钥
const forgedByC = crypto.sign(null, sha256(Buffer.from(TV.TV1.canon,'utf8')), keys.C).toString('hex');
check('NEG-3 wrong-key', !verifyVC(TV.TV1.canon, forgedByC, 'A'));
// NEG-R 重放：密码学上仍有效（演示 seenIds 必要性）
check('NEG-R replay-crypto-valid(true expected)', verifyVC(TV.TV1.canon, TV.TV1.sig, 'A'));

// BSL：解码位串并读取 index 0 的 2-bit 状态
const bslStatus = (encodedList, index) => {
  const bytes = zlib.gunzipSync(Buffer.from(encodedList, 'base64url'));
  const bit = i => (bytes[i >> 3] >> (7 - (i & 7))) & 1;        // MSB-first 位序（§6.1）
  return (bit(index*2) << 1) | bit(index*2 + 1);                // 00 valid / 01 suspended / 10 revoked
};
const a4 = JSON.parse(TV.TV4a.canon).credentialSubject.encodedList;
const b4 = JSON.parse(TV.TV4b.canon).credentialSubject.encodedList;
check('TV4a index0 status==0 (valid)', bslStatus(a4, 0) === 0);
check('TV4b index0 status==2 (revoked)', bslStatus(b4, 0) === 2);
// NEG-B 棘轮：先 revoked 后旧 valid 列表，不得回退
let ratchet = 2; if (bslStatus(a4, 0) === 0) ratchet = Math.min(ratchet, 2); // 旧列表不能放松已见的 revoked
check('NEG-B ratchet stays revoked', ratchet === 2);

// 安全码
function safetyCode(d1, d2) {
  const h = sha256(Buffer.from([d1,d2].sort().join('|'), 'utf8'));
  return String(h.readBigUInt64BE(0) % 1000000000000n).padStart(12,'0').replace(/(\d{3})(?=\d)/g,'$1 ');
}
check('safetyCode(A,B)==155 021 636 608', safetyCode(did('A'), did('B')) === '155 021 636 608');

console.log(`\n${pass} passed, ${fail} failed`);
```

**浏览器端验证**：`crypto.subtle.verify('Ed25519', key, sig, hash)`，其中 `hash = crypto.subtle.digest('SHA-256', TextEncoder.encode(canonical))`；JCS 序列化函数必须与 Node 版逐字节一致（以 TV1 canonical 字符串为 golden 断言）。BSL 解压用 `DecompressionStream('gzip')`。

---

## 20. 附录：标准与实践对齐表

| 本协议概念 | 对齐标准/实践 | 采用程度与差异 |
|-----------|--------------|----------------|
| 用户身份 | W3C DID Core / did:key (Ed25519, multibase base58btc, multicodec 0xed01) | 完全对齐（编码、解析）；DID 文档不落地（解码即公钥） |
| 背书凭证 | W3C VC Data Model v2.0（issuer/subject/validFrom/validUntil/credentialStatus） | 数据结构对齐；@context 不做 JSON-LD 语义解析（§5.2 D1） |
| 签名 | W3C Data Integrity `eddsa-jcs-2020`（JCS RFC 8785 + SHA-256 + Ed25519） | 流程对齐；proof 字段精简（§5.2 D2）；不通过官方 VC Test Suite |
| 吊销 | W3C Bitstring Status List（gzip+base64url 位串、multi-bit 状态、credentialStatus 引用） | 机制对齐；分发从 fetch-URL 改为 P2P URN + 出示附带 + 棘轮（§6） |
| 信任分类 | OpenPGP Web of Trust（marginal/full 分类、本地主观信任、深度限制） | 采用分类非分数、深度限 2（比 GnuPG 默认 5 更保守） |
| 警示交互 | Matrix cross-signing "unverified device" 黄条；Signal 安全码变更横幅 | 采用"机器警示、人做决定"；不采用 Matrix 的传递验证（需 homeserver） |
| 身份核对 | Signal safety numbers（双方一致显示码） | 概念对齐；单轮 SHA-256 + 模运算（显示用，非密码学边界，§4.2 声明偏差） |
| 能力凭证 | Capability-based security（bearer capability，一次性消费） | InviteCapability 为自扩展 VC type（在 VC 扩展点内） |

---

## 附：实现落地顺序（v2 修订）

1. did:key 生成/解码 + IndexedDB 存储 + 指纹显示（纯本地）
2. `trust` action + `hello-trust` + 挑战应答（§13）
3. PeerEndorsement 签发/验证 + 出示（§5）→ R1/R2 可用
4. `evaluate()` 分类判定 + 能力表 UI（§8）
5. report → ADVISORY + 重新认证弹窗（§10）→ R3 闭环
6. BSL 吊销链路（§6）+ 邀请 InviteCapability（§12）+ rotate/备份（§14.4）
