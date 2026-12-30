/*!
 * onefilechat · src/trust.js（v2）
 * 信任图核心模块：VC 背书凭证、Bitstring Status List 吊销、认证/授权/声誉三权分立
 * （零依赖，浏览器 / Node 18+ 通用；密码学全部复用 src/identity.js v2）
 * 对齐 docs/trust-protocol.md v2（§5 凭证层 / §6 BSL / §7-8 三权分立与分类判定 /
 * §10 举报状态机 / §12 邀请 / §13 挑战应答 / §14 防重放）
 * ----------------------------------------------------------------------------
 * 本模块不实现任何密码学：JCS 规范化、eddsa-jcs-2020（JCS→SHA-256→Ed25519）
 * 签名/验签、did:key 解析、指纹、安全码一律调用 OnefileIdentity 的
 * canonicalize / signWith / verifyWith / credentialId / verifyCredential /
 * signCredential（身份实例）/ safetyCode。只实现业务层：凭证 schema 校验、
 * BSL 位串与棘轮、防重放、Tier 分类判定与能力映射。
 *
 * ── 与 v1 的行为差异（协议 §18）───────────────────────────────────────────
 *   · 凭证 = W3C VC claimset + Data Integrity proof，一律 signCredential /
 *     verifyCredential；不再有自拼 vouch（v1 的 nonce/scope/Unix 秒字段废止）。
 *   · 吊销 = Bitstring Status List：位串 gzip+base64url，本身为签名 VC；
 *     棘轮不变量 INV-2（只紧不松：valid→suspended→revoked 单向，旧列表不能
 *     回退已见状态；放松例外仅限与 issuer 有活跃 DataChannel 的在线确认）。
 *   · 信任 = 分类而非数值：evaluate() 返回 {tier(0/1/2), level, path,
 *     reasons[]}；深度 ≤ 2 截断；v1 的数值评分、0.5/0.25 阈值、suspect×0.5
 *     自动降权全部删除。
 *   · report = advisory：可信 report 只挂警示标签 + 强制 issuer 重新认证，
 *     永不改 tier（INV-4 声誉不越权）；判定输出审计语句（INV-3）。
 *   · 凭证标识 = SHA-256(JCS(claimset)) 全哈希（identity.credentialId），
 *     v1 的 16-hex 短 id 废止；防重放键 = 凭证 id / report id / invite nonce。
 *
 * ── 三权分立（§7）─────────────────────────────────────────────────────
 *   认证 verified/unverified：安全码带外核对（markVerified 'out-of-band'）
 *   授权 Tier 0/1/2        ：evaluateCredentialGraph（§8.1 拓扑分类）
 *   声誉 advisory          ：report 计数展示，只显示不决定（§10.2）
 *
 * ── Tier 判定（§8.1）───────────────────────────────────────────────────
 *   根集合 = {自己} ∪ {互认者：双方各持对方有效 PeerEndorsement 且对端已
 *   markVerified('out-of-band')}（站点场景可加 extraRoots = 站点主）
 *   Tier 2 = 目标 ∈ 根集合（深度 0）
 *   Tier 1 = 从根集合出发深度 ≤ 2 的有效 PeerEndorsement 路径（level =
 *            路径末边 intro|friend，能力差异见 capabilitiesFor）
 *   Tier 0 = 其余（无凭证 / 过期 / 吊销 / 暂停 / 深度 > 2）
 *
 * ── BSL 位串约定（§6.1）───────────────────────────────────────────────
 *   statusSize=2（每凭证 2 bit）：00 valid、01 suspended、10 revoked；
 *   bit 流按字节 MSB-first 展开，凭证 i 占 bit[2i..2i+1]。
 *   gzip：浏览器/Node 统一走 CompressionStream/DecompressionStream（无则
 *   回退 node:zlib）。分发 = P2P URN（urn:p2p:bsl:<issuer指纹>）+ 出示附带
 *   + 本地棘轮缓存；无 fetch，新鲜度由 TTL 90 天兜底（§6.3）。
 *
 * ── 持久化（IndexedDB）────────────────────────────────────────────────
 *   库 onetimechat-trust-graph v2，stores：credentials（key=凭证 id）、
 *   statusLists（key=BSL URN → 最新列表 + 棘轮位图）、reports、seenIds
 *   （LRU 5000）、verified（安全码核对记录）。与 identity.js 的库
 *   onetimechat-trust（钉在 v1）分开，避免其 open(版本1) 抛 VersionError。
 *   Node / 测试注入 memoryTrustStorage()。
 *
 * ── API 一览（UMD：浏览器全局 OnefileTrust / Node require）──────────────────
 *   常量
 *     VERSION / PROTOCOL_VERSION / MAX_DEPTH / DEFAULT_ENDORSEMENT_TTL_MS /
 *     MAX_ENDORSEMENT_TTL_MS / MAX_INVITE_TTL_MS / CLOCK_SKEW_MS /
 *     ENDORSEMENT_LEVELS / REPORT_CATEGORIES / STATUS_CODES / SEVERITY_NAMES
 *   编解码与 BSL 位串
 *     b64urlEncode/b64urlDecode / gzipBytes/gunzipBytes
 *     encodeStatusListBits(statusMap) -> Uint8Array
 *     decodeStatusList(encodedList) -> Promise<Uint8Array>
 *     readStatusCode(bytes, index) -> 0|1|2
 *   凭证签发 / 验证（signer = OnefileIdentity 实例或
 *     {did, signCredential(claimset,{created}), sign(payload)}）
 *     buildEndorsementClaimset(o) / issueEndorsement(signer, o) / verifyEndorsement(vc,{now})
 *     buildInviteClaimset(o) / issueInvite(signer, o) / verifyInvite(vc,{now})
 *     encodeInviteToken(vc) / parseInviteToken(token)
 *     issueStatusList(signer, o) / verifyStatusList(vc,{now})（返回解码位串）
 *   签名消息（非 VC 声明）
 *     issueReport(signer, o) / verifyReport(msg,{now})
 *     issueChallengeResponse(signer, o) / verifyChallengeResponse(msg,{now})
 *   判定（纯函数，无密码学、无 IO；DID 作为不透明字符串处理）
 *     evaluateCredentialGraph(edges, targetDid, {myDid, extraRoots,
 *       verified, reports}) -> {tier, level, depth, path, advisoryCount, reasons}
 *     capabilitiesFor(tier, level) -> 能力映射表（§8.2）
 *   存储与图
 *     memoryTrustStorage() / createTrustStore({storage?, dbName?})
 *     createTrustGraph({identity, store?, storage?, dbName?}) -> graph
 *   graph 方法
 *     issueEndorsement / receiveCredential / receiveStatusList /
 *     getCredentialStatus / receiveReport / redecide / revokeCredential /
 *     evaluate / markVerified / unmarkVerified / safetyCodeWith /
 *     consumeInviteNonce / bindPeer / getPeerBinding / listCredentials /
 *     listStatusLists / listReports / getCredential / wipe
 */
(function (root) {
  'use strict';

  var I = root.OnefileIdentity ||
    (typeof require === 'function' ? require('./identity.js') : null);
  if (!I) throw new Error('trust.js 需要 OnefileIdentity v2（先加载 src/identity.js）');

  // ───────────────────────── 协议常量 ─────────────────────────
  var VERSION = 2;
  var PROTOCOL_VERSION = 2;
  var MAX_DEPTH = 2;                                  // §11.1 深度上限（friend-of-friend）
  var DAY_MS = 86400000;
  var DEFAULT_ENDORSEMENT_TTL_MS = 90 * DAY_MS;       // §11.3 默认 90 天
  var MAX_ENDORSEMENT_TTL_MS = 180 * DAY_MS;          // §11.3 站点主可配置上限
  var MAX_INVITE_TTL_MS = 7 * DAY_MS;                 // §12 邀请 ≤ 7 天
  var CLOCK_SKEW_MS = 300000;                         // §5.3 ±300s
  var MIN_NONCE_LENGTH = 12;                          // 向量最短 15（v1 同款口径）
  var ENDORSEMENT_LEVELS = ['intro', 'friend'];
  var REPORT_CATEGORIES = ['harassment', 'spam', 'impersonation', 'other'];
  var STATUS_CODES = { valid: 0, suspended: 1, revoked: 2 };
  var SEVERITY_NAMES = ['valid', 'suspended', 'revoked'];
  var VC_CONTEXT = 'https://www.w3.org/ns/credentials/v2';
  var BSL_URN_PREFIX = 'urn:p2p:bsl:';
  var SEEN_IDS_LIMIT = 5000;                          // §14.1 LRU
  var GRAPH_DB_NAME = 'onetimechat-trust-graph';
  var GRAPH_DB_VERSION = 2;                           // v2 schema（credentials/statusLists/reports/seenIds/verified）
  var GRAPH_STORES = ['credentials', 'statusLists', 'reports', 'seenIds', 'verified'];
  var DID_KEY_PREFIX = 'did:key:';

  // ───────────────────────── 基础工具 ─────────────────────────
  function isNum(n) { return typeof n === 'number' && isFinite(n); }

  function toMs(x) {
    if (isNum(x)) return x;
    if (typeof x === 'string') { var t = Date.parse(x); if (!isNaN(t)) return t; }
    return NaN;
  }

  function isoOf(ms) { return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'); }

  function optNow(o) { return (o && isNum(o.now)) ? o.now : Date.now(); }

  function randomNonce() {
    var b = new Uint8Array(16);
    (root.crypto || globalThis.crypto).getRandomValues(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
    return 'n' + s;
  }

  function invalid(reason) { return { valid: false, reason: reason }; }

  function validDid(did) { return typeof did === 'string' && !!I.parseDid(did); }

  function bytesToHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function hexToBytes(hex) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) {
      throw new Error('hexToBytes: 非法 hex');
    }
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  // base64url（无填充）；Node 走 Buffer，浏览器走 btoa/atob
  function b64urlEncode(bytes) {
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      return Buffer.from(bytes).toString('base64url');
    }
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlDecode(str) {
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      return new Uint8Array(Buffer.from(str, 'base64url'));
    }
    var s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4 !== 0) s += '=';
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function utf8(str) { return new TextEncoder().encode(str); }

  // gzip / gunzip：优先 Web Streams（浏览器与 Node 18+ 同路径），无则回退 node:zlib
  function nodeZlib(name, bytes) {
    var zlib = require('zlib');
    return Promise.resolve(new Uint8Array(zlib[name](Buffer.from(bytes))));
  }

  function streamThrough(stream, bytes) {
    return new Promise(function (resolve, reject) {
      var writer = stream.writable.getWriter();
      var reader = stream.readable.getReader();
      var chunks = [];
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            var total = 0;
            for (var i = 0; i < chunks.length; i++) total += chunks[i].byteLength;
            var out = new Uint8Array(total);
            var off = 0;
            for (var j = 0; j < chunks.length; j++) {
              out.set(new Uint8Array(chunks[j]), off);
              off += chunks[j].byteLength;
            }
            return resolve(out);
          }
          chunks.push(r.value);
          return pump();
        });
      }
      writer.write(bytes).then(function () { return writer.close(); }).catch(reject);
      pump().catch(reject);
    });
  }

  function gzipBytes(bytes) {
    if (typeof CompressionStream === 'undefined') return nodeZlib('gzipSync', bytes);
    return streamThrough(new CompressionStream('gzip'), bytes);
  }

  function gunzipBytes(bytes) {
    if (typeof DecompressionStream === 'undefined') return nodeZlib('gunzipSync', bytes);
    return streamThrough(new DecompressionStream('gzip'), bytes);
  }

  // 从 wire 消息取出被签名的 payload（剔除 sig）
  function payloadOf(obj) {
    var out = {};
    for (var k in obj) {
      if (k !== 'sig' && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
    }
    return out;
  }

  function validSigHex(sig) { return typeof sig === 'string' && /^[0-9a-f]{128}$/.test(sig); }

  function severityName(sev) { return SEVERITY_NAMES[sev] || 'valid'; }

  // ───────────────────────── BSL 位串（§6.1）─────────────────────────
  // statusMap: {index: code(0|1|2)}；字节长度覆盖最大 index，至少 2 字节（16 槽）
  function encodeStatusListBits(statusMap) {
    var maxIndex = 0;
    for (var k in statusMap) {
      var i = k | 0;
      if (i > maxIndex) maxIndex = i;
    }
    var len = Math.max(2, Math.ceil((maxIndex * 2 + 2) / 8));
    var bytes = new Uint8Array(len);
    for (var k2 in statusMap) {
      var idx = k2 | 0, code = statusMap[k2] | 0;
      var bit = idx * 2;
      bytes[bit >> 3] |= code << (6 - (bit & 7));
    }
    return bytes;
  }

  // 凭证 i 的 2-bit 状态：bit 流 MSB-first，占 bit[2i..2i+1]
  function readStatusCode(bytes, index) {
    function bit(i) { return (bytes[i >> 3] >> (7 - (i & 7))) & 1; }
    return (bit(index * 2) << 1) | bit(index * 2 + 1);
  }

  function decodeStatusList(encodedList) {
    if (typeof encodedList !== 'string' || encodedList === '') {
      return Promise.reject(new Error('decodeStatusList: encodedList 为空'));
    }
    return gunzipBytes(b64urlDecode(encodedList));
  }

  // ───────────────────────── claimset 构造 ─────────────────────────

  function buildEndorsementClaimset(o) {
    var endorsement = { level: o.level };
    if (o.redecided) {
      endorsement.redecided = true;
      endorsement.priorReports = o.priorReports || 0;
    }
    var subject = { id: o.subject, endorsement: endorsement };
    if (o.name !== undefined) subject.name = o.name;
    return {
      '@context': [VC_CONTEXT],
      type: ['VerifiableCredential', 'PeerEndorsement'],
      issuer: o.issuer,
      validFrom: o.validFromISO,
      validUntil: o.validUntilISO,
      credentialSubject: subject,
      credentialStatus: {
        type: 'BitstringStatusList',
        statusListCredential: o.statusListUrn,
        statusListIndex: String(o.statusListIndex),
        statusPurpose: 'revocation'
      }
    };
  }

  function buildInviteClaimset(o) {
    return {
      '@context': [VC_CONTEXT],
      type: ['VerifiableCredential', 'InviteCapability'],
      issuer: o.issuer,
      validFrom: o.validFromISO,
      validUntil: o.validUntilISO,
      credentialSubject: { room: o.room, nonce: o.nonce, maxUses: o.maxUses }
    };
  }

  function buildStatusListClaimset(o) {
    return {
      '@context': [VC_CONTEXT],
      type: ['VerifiableCredential', 'BitstringStatusListCredential'],
      issuer: o.issuer,
      validFrom: o.validFromISO,
      validUntil: o.validUntilISO,
      credentialSubject: {
        type: 'BitstringStatusList',
        statusPurpose: 'revocation',
        statusSize: 2,
        ttl: 'P7D',
        encodedList: o.encodedList
      }
    };
  }

  // ───────────────────────── 签发（signer 协议）─────────────────────────
  // signer：OnefileIdentity 实例，或提供 .did / .signCredential(claimset,{created}) /
  // .sign(payload)（report、challenge 等非 VC 消息用信封的 sig）

  function requireSigner(signer) {
    if (!signer || typeof signer.did !== 'string' || typeof signer.signCredential !== 'function') {
      throw new Error('signer 需提供 .did 与 .signCredential(claimset)（OnefileIdentity 实例即可）');
    }
  }

  function signCredentialWith(signer, claimset, created) {
    return Promise.resolve(signer.signCredential(claimset, { created: created })).then(function (vc) {
      if (!vc || !vc.proof || typeof vc.proof.proofValue !== 'string') {
        throw new Error('signer.signCredential 未返回带 proof.proofValue 的凭证');
      }
      return vc;
    });
  }

  function signMessageWith(signer, payload) {
    if (typeof signer.sign !== 'function') {
      return Promise.reject(new Error('signer 需提供 .sign(payload)（report/challenge 等 非 VC 消息）'));
    }
    return Promise.resolve(signer.sign(payload)).then(function (env) {
      if (!env || typeof env.sig !== 'string') throw new Error('signer.sign 未返回含 sig 的信封');
      var msg = {};
      for (var k in payload) msg[k] = payload[k];
      msg.sig = env.sig;
      return msg;
    });
  }

  // PeerEndorsement 签发（§5.1）。TTL 默认 90 天（§11.3），上限 180 天。
  function issueEndorsement(signer, opts) {
    opts = opts || {};
    try { requireSigner(signer); } catch (e) { return Promise.reject(e); }
    var now = optNow(opts);
    if (!validDid(opts.subject)) return Promise.reject(new Error('issueEndorsement: subject 必须是合法 did:key'));
    if (opts.subject === signer.did) return Promise.reject(new Error('issueEndorsement: 不能给自己签发背书'));
    var level = opts.level || 'intro';
    if (ENDORSEMENT_LEVELS.indexOf(level) < 0) {
      return Promise.reject(new Error('issueEndorsement: level 必须是 intro 或 friend'));
    }
    if (opts.name !== undefined && typeof opts.name !== 'string') {
      return Promise.reject(new Error('issueEndorsement: name 为可选字符串（隐私模式省略，§15）'));
    }
    var validFrom = opts.validFrom !== undefined ? toMs(opts.validFrom) : now;
    if (!isNum(validFrom)) return Promise.reject(new Error('issueEndorsement: validFrom 非法'));
    var validUntil = opts.validUntil !== undefined ? toMs(opts.validUntil)
      : validFrom + (opts.ttlDays ? opts.ttlDays * DAY_MS : DEFAULT_ENDORSEMENT_TTL_MS);
    if (!isNum(validUntil)) return Promise.reject(new Error('issueEndorsement: validUntil 非法'));
    if (validUntil <= validFrom) return Promise.reject(new Error('issueEndorsement: validUntil 必须晚于 validFrom'));
    if (validUntil - validFrom > MAX_ENDORSEMENT_TTL_MS) {
      return Promise.reject(new Error('issueEndorsement: 有效期最长 ' +
        (MAX_ENDORSEMENT_TTL_MS / DAY_MS) + ' 天（默认 90，§11.3）'));
    }
    if (opts.statusListIndex !== undefined && !/^\d+$/.test(String(opts.statusListIndex))) {
      return Promise.reject(new Error('issueEndorsement: statusListIndex 需为非负整数'));
    }
    return I.fingerprint(signer.did).then(function (fp) {
      var claimset = buildEndorsementClaimset({
        issuer: signer.did, subject: opts.subject, level: level, name: opts.name,
        validFromISO: isoOf(validFrom), validUntilISO: isoOf(validUntil),
        statusListIndex: opts.statusListIndex !== undefined ? Number(opts.statusListIndex) : 0,
        statusListUrn: BSL_URN_PREFIX + fp,
        redecided: !!opts.redecided, priorReports: opts.priorReports || 0
      });
      return signCredentialWith(signer, claimset, isoOf(now)).then(function (vc) {
        return I.credentialId(claimset).then(function (id) {
          return { vc: vc, credentialId: id, claimset: claimset };
        });
      });
    });
  }

  // InviteCapability 签发（§12，≤ 7 天）
  function issueInvite(signer, opts) {
    opts = opts || {};
    try { requireSigner(signer); } catch (e) { return Promise.reject(e); }
    var now = optNow(opts);
    if (typeof opts.room !== 'string' || opts.room === '') {
      return Promise.reject(new Error('issueInvite: room 必须是非空字符串'));
    }
    var nonce = opts.nonce || randomNonce();
    if (typeof nonce !== 'string' || nonce.length < MIN_NONCE_LENGTH) {
      return Promise.reject(new Error('issueInvite: nonce 至少 ' + MIN_NONCE_LENGTH + ' 字符'));
    }
    var maxUses = opts.maxUses === undefined ? 1 : opts.maxUses;
    if (!isNum(maxUses) || maxUses < 1) return Promise.reject(new Error('issueInvite: maxUses 需为正整数'));
    var validFrom = opts.validFrom !== undefined ? toMs(opts.validFrom) : now;
    var validUntil = opts.validUntil !== undefined ? toMs(opts.validUntil) : validFrom + MAX_INVITE_TTL_MS;
    if (!isNum(validFrom) || !isNum(validUntil) || validUntil <= validFrom) {
      return Promise.reject(new Error('issueInvite: validFrom/validUntil 非法'));
    }
    if (validUntil - validFrom > MAX_INVITE_TTL_MS + 60000) {
      return Promise.reject(new Error('issueInvite: 邀请有效期最长 7 天（§12）'));
    }
    var claimset = buildInviteClaimset({
      issuer: signer.did, room: opts.room, nonce: nonce, maxUses: maxUses,
      validFromISO: isoOf(validFrom), validUntilISO: isoOf(validUntil)
    });
    return signCredentialWith(signer, claimset, isoOf(now)).then(function (vc) {
      return I.credentialId(claimset).then(function (id) {
        return { vc: vc, credentialId: id, token: encodeInviteToken(vc) };
      });
    });
  }

  // BSL 签发（§6.1）。statusMap: {index: code}
  function issueStatusList(signer, opts) {
    opts = opts || {};
    try { requireSigner(signer); } catch (e) { return Promise.reject(e); }
    var now = optNow(opts);
    var statusMap = opts.statuses || {};
    for (var k in statusMap) {
      var code = statusMap[k] | 0;
      if (code < 0 || code > 2 || !/^\d+$/.test(k)) {
        return Promise.reject(new Error('issueStatusList: 状态码需为 0/1/2，index 需为非负整数'));
      }
    }
    var validFrom = opts.validFrom !== undefined ? toMs(opts.validFrom) : now;
    var validUntil = opts.validUntil !== undefined ? toMs(opts.validUntil) : validFrom + DEFAULT_ENDORSEMENT_TTL_MS;
    if (!isNum(validFrom) || !isNum(validUntil) || validUntil <= validFrom) {
      return Promise.reject(new Error('issueStatusList: validFrom/validUntil 非法'));
    }
    return gzipBytes(encodeStatusListBits(statusMap)).then(function (gz) {
      var claimset = buildStatusListClaimset({
        issuer: signer.did,
        validFromISO: isoOf(validFrom), validUntilISO: isoOf(validUntil),
        encodedList: b64urlEncode(gz)
      });
      return signCredentialWith(signer, claimset, isoOf(now)).then(function (vc) {
        return { vc: vc, claimset: claimset };
      });
    });
  }

  // report 签发（§10.2，非 VC 的签名声明）
  function issueReport(signer, opts) {
    opts = opts || {};
    var now = optNow(opts);
    if (!signer || typeof signer.did !== 'string' || typeof signer.sign !== 'function') {
      return Promise.reject(new Error('issueReport: signer 需提供 .did 与 .sign(payload)'));
    }
    if (!validDid(opts.subject) || !validDid(opts.edgeIssuer)) {
      return Promise.reject(new Error('issueReport: subject / edgeIssuer 必须是合法 did:key'));
    }
    var category = opts.category || 'other';
    if (REPORT_CATEGORIES.indexOf(category) < 0) {
      return Promise.reject(new Error('issueReport: category 必须是 ' + REPORT_CATEGORIES.join('/') + ' 之一'));
    }
    var nonce = opts.nonce || randomNonce();
    if (typeof nonce !== 'string' || nonce.length < MIN_NONCE_LENGTH) {
      return Promise.reject(new Error('issueReport: nonce 至少 ' + MIN_NONCE_LENGTH + ' 字符'));
    }
    var payload = {
      v: PROTOCOL_VERSION, type: 'report',
      reporter: signer.did, subject: opts.subject, edgeIssuer: opts.edgeIssuer,
      category: category,
      reportedAt: opts.reportedAt !== undefined ? (typeof opts.reportedAt === 'string' ? opts.reportedAt : isoOf(opts.reportedAt)) : isoOf(now),
      nonce: nonce
    };
    return signMessageWith(signer, payload).then(function (msg) {
      return I.credentialId(payload).then(function (id) {
        return { msg: msg, reportId: id };
      });
    });
  }

  // 挑战应答签发（§13：证明"我控制该 DID 私钥"，绑定 peerId）
  function issueChallengeResponse(signer, opts) {
    opts = opts || {};
    var now = optNow(opts);
    if (!signer || typeof signer.did !== 'string' || typeof signer.sign !== 'function') {
      return Promise.reject(new Error('issueChallengeResponse: signer 需提供 .did 与 .sign(payload)'));
    }
    if (typeof opts.peerId !== 'string' || opts.peerId === '') {
      return Promise.reject(new Error('issueChallengeResponse: peerId 必须是非空字符串'));
    }
    var nonce = opts.challenge || opts.nonce || randomNonce();
    if (typeof nonce !== 'string' || nonce.length < MIN_NONCE_LENGTH) {
      return Promise.reject(new Error('issueChallengeResponse: challenge 至少 ' + MIN_NONCE_LENGTH + ' 字符'));
    }
    var payload = {
      v: PROTOCOL_VERSION, type: 'challenge',
      did: signer.did, peerId: opts.peerId,
      ts: opts.ts !== undefined ? (typeof opts.ts === 'string' ? opts.ts : isoOf(opts.ts)) : isoOf(now),
      nonce: nonce
    };
    return signMessageWith(signer, payload);
  }

  // ───────────────────────── 验证 ─────────────────────────

  // PeerEndorsement 结构校验（identity.verifyCredential 覆盖 §5.3 步骤 1-4 的
  // 通用部分；这里补 PeerEndorsement 专有字段，§5.3 步骤 5 = BSL 查询另行调用）
  function checkEndorsementFields(vc) {
    if (!Array.isArray(vc.type) || vc.type.indexOf('PeerEndorsement') < 0) {
      return 'type 必须包含 PeerEndorsement';
    }
    var from = toMs(vc.validFrom), until = toMs(vc.validUntil);
    if (!isNum(from) || !isNum(until)) return 'validFrom/validUntil 必须是 RFC 3339 字符串';
    if (until <= from) return 'validUntil 必须晚于 validFrom';
    var subject = vc.credentialSubject;
    if (!subject || typeof subject !== 'object' || !validDid(subject.id)) {
      return 'credentialSubject.id 必须是合法 did:key';
    }
    if (subject.id === vc.issuer) return 'issuer 与 subject 不能相同';
    var en = subject.endorsement;
    if (!en || typeof en !== 'object' || ENDORSEMENT_LEVELS.indexOf(en.level) < 0) {
      return 'endorsement.level 必须是 intro 或 friend';
    }
    if (en.redecided !== undefined && typeof en.redecided !== 'boolean') return 'redecided 需为布尔';
    if (en.priorReports !== undefined && !(isNum(en.priorReports) && en.priorReports >= 0 && Math.floor(en.priorReports) === en.priorReports)) {
      return 'priorReports 需为非负整数';
    }
    if (subject.name !== undefined && typeof subject.name !== 'string') return 'name 需为字符串';
    var cs = vc.credentialStatus;
    if (!cs || typeof cs !== 'object' || cs.type !== 'BitstringStatusList' ||
        cs.statusPurpose !== 'revocation' ||
        typeof cs.statusListCredential !== 'string' ||
        cs.statusListCredential.indexOf(BSL_URN_PREFIX) !== 0 ||
        typeof cs.statusListIndex !== 'string' || !/^\d+$/.test(cs.statusListIndex)) {
      return 'credentialStatus 需为合规的 BitstringStatusList 引用（§6）';
    }
    return null;
  }

  function verifyEndorsement(vc, opts) {
    opts = opts || {};
    if (!vc || typeof vc !== 'object') return Promise.resolve(invalid('凭证对象不完整'));
    // §5.3 先廉价后昂贵：结构校验（第 1 步）在验签（第 4 步）之前
    var err = checkEndorsementFields(vc);
    if (err) return Promise.resolve(invalid('PeerEndorsement 结构校验失败：' + err));
    return I.verifyCredential(vc, { now: optNow(opts) }).then(function (r) {
      if (!r.valid) return invalid(r.reason);
      return {
        valid: true, credentialId: r.credentialId,
        issuer: vc.issuer, subject: vc.credentialSubject.id,
        level: vc.credentialSubject.endorsement.level,
        statusListUrn: vc.credentialStatus.statusListCredential,
        statusListIndex: parseInt(vc.credentialStatus.statusListIndex, 10),
        redecided: !!vc.credentialSubject.endorsement.redecided,
        priorReports: vc.credentialSubject.endorsement.priorReports || 0
      };
    });
  }

  function verifyInvite(vc, opts) {
    opts = opts || {};
    if (!vc || typeof vc !== 'object') return Promise.resolve(invalid('邀请凭证对象不完整'));
    // 结构校验先于验签（§5.3 顺序）
    if (!Array.isArray(vc.type) || vc.type.indexOf('InviteCapability') < 0) {
      return Promise.resolve(invalid('type 必须包含 InviteCapability'));
    }
    var cs = vc.credentialSubject;
    if (!cs || typeof cs !== 'object' || typeof cs.room !== 'string' || cs.room === '') {
      return Promise.resolve(invalid('credentialSubject.room 必须是非空字符串'));
    }
    if (typeof cs.nonce !== 'string' || cs.nonce.length < MIN_NONCE_LENGTH) {
      return Promise.resolve(invalid('nonce 至少 ' + MIN_NONCE_LENGTH + ' 字符（§14.1 防重放）'));
    }
    if (!isNum(cs.maxUses) || cs.maxUses < 1) return Promise.resolve(invalid('maxUses 需为正整数'));
    return I.verifyCredential(vc, { now: optNow(opts) }).then(function (r) {
      if (!r.valid) return invalid(r.reason);
      return { valid: true, credentialId: r.credentialId, room: cs.room, nonce: cs.nonce, maxUses: cs.maxUses };
    });
  }

  // 邀请令牌：b64url(canonical claimset) + '.' + b64url(sig bytes)（§12）
  function encodeInviteToken(vc) {
    var claimset = {};
    for (var k in vc) {
      if (k !== 'proof' && Object.prototype.hasOwnProperty.call(vc, k)) claimset[k] = vc[k];
    }
    return b64urlEncode(utf8(I.canonicalize(claimset))) + '.' +
      b64urlEncode(hexToBytes(vc.proof.proofValue));
  }

  function parseInviteToken(token) {
    try {
      var parts = String(token).split('.');
      if (parts.length !== 2) throw new Error('格式应为 payload.sig');
      var payloadBytes = b64urlDecode(parts[0]);
      var payloadStr = new TextDecoder().decode(payloadBytes);
      var vc = JSON.parse(payloadStr);
      // INV-6：解析出的对象重新规范化必须逐字节还原 payload（防键序注入）
      if (I.canonicalize(vc) !== payloadStr) throw new Error('payload 不是规范 JCS 字节');
      var proof = {
        type: 'DataIntegrityProof',
        cryptosuite: 'eddsa-jcs-2020',
        created: vc.validFrom,
        verificationMethod: vc.issuer + '#' + vc.issuer.slice(DID_KEY_PREFIX.length),
        proofPurpose: 'assertionMethod',
        proofValue: bytesToHex(b64urlDecode(parts[1]))
      };
      vc.proof = proof;
      return vc;
    } catch (e) {
      return null;
    }
  }

  // BSL 验证：结构（先廉价）→ verifyCredential → 位串解压（§6）
  function verifyStatusList(listVc, opts) {
    opts = opts || {};
    if (!listVc || typeof listVc !== 'object') return Promise.resolve(invalid('状态列表对象不完整'));
    if (!Array.isArray(listVc.type) || listVc.type.indexOf('BitstringStatusListCredential') < 0) {
      return Promise.resolve(invalid('type 必须包含 BitstringStatusListCredential'));
    }
    var cs = listVc.credentialSubject;
    if (!cs || typeof cs !== 'object' || cs.type !== 'BitstringStatusList' ||
        cs.statusPurpose !== 'revocation' || cs.statusSize !== 2) {
      return Promise.resolve(invalid('credentialSubject 需为 BitstringStatusList（statusSize=2）'));
    }
    return I.verifyCredential(listVc, { now: optNow(opts) }).then(function (r) {
      if (!r.valid) return invalid(r.reason);
      return decodeStatusList(cs.encodedList).then(function (bytes) {
        var slots = [];
        for (var i = 0; i < bytes.length * 4; i++) slots.push(readStatusCode(bytes, i));
        return { valid: true, bytes: bytes, slots: slots, issuer: listVc.issuer };
      }).catch(function (e) {
        return invalid('encodedList 解压失败：' + (e && e.message ? e.message : String(e)));
      });
    });
  }

  // report 验证（§10.2：签名流程与凭证相同；report 是声明不是 VC）
  function verifyReport(msg, opts) {
    opts = opts || {};
    var now = optNow(opts);
    if (!msg || typeof msg !== 'object') return Promise.resolve(invalid('举报对象不完整'));
    if (msg.v !== PROTOCOL_VERSION) return Promise.resolve(invalid('v 必须为 ' + PROTOCOL_VERSION));
    if (msg.type !== 'report') return Promise.resolve(invalid('type 必须为 report'));
    if (!validDid(msg.reporter) || !validDid(msg.subject) || !validDid(msg.edgeIssuer)) {
      return Promise.resolve(invalid('reporter/subject/edgeIssuer 必须是合法 did:key'));
    }
    if (REPORT_CATEGORIES.indexOf(msg.category) < 0) {
      return Promise.resolve(invalid('category 必须是 ' + REPORT_CATEGORIES.join('/') + ' 之一'));
    }
    var at = toMs(msg.reportedAt);
    if (!isNum(at)) return Promise.resolve(invalid('reportedAt 必须是 RFC 3339 字符串'));
    if (now < at - CLOCK_SKEW_MS) return Promise.resolve(invalid('reportedAt 落在未来（容忍 +300s，INV-8）'));
    if (typeof msg.nonce !== 'string' || msg.nonce.length < MIN_NONCE_LENGTH) {
      return Promise.resolve(invalid('nonce 至少 ' + MIN_NONCE_LENGTH + ' 字符'));
    }
    if (!validSigHex(msg.sig)) return Promise.resolve(invalid('sig 需为 128 位 hex'));
    var payload = payloadOf(msg);
    return I.verifyWith(msg.reporter, payload, msg.sig).then(function (ok) {
      if (!ok) return invalid('签名校验失败（reporter 公钥不匹配或 payload 被篡改）');
      return I.credentialId(payload).then(function (id) {
        return { valid: true, reportId: id };
      });
    }).catch(function (e) { return invalid('验证过程出错：' + (e && e.message ? e.message : String(e))); });
  }

  // 挑战应答验证（§13）
  function verifyChallengeResponse(msg, opts) {
    opts = opts || {};
    var now = optNow(opts);
    if (!msg || typeof msg !== 'object') return Promise.resolve(invalid('挑战应答对象不完整'));
    if (msg.v !== PROTOCOL_VERSION) return Promise.resolve(invalid('v 必须为 ' + PROTOCOL_VERSION));
    if (msg.type !== 'challenge') return Promise.resolve(invalid('type 必须为 challenge'));
    if (!validDid(msg.did)) return Promise.resolve(invalid('did 必须是合法 did:key'));
    if (typeof msg.peerId !== 'string' || msg.peerId === '') return Promise.resolve(invalid('peerId 必须是非空字符串'));
    var ts = toMs(msg.ts);
    if (!isNum(ts)) return Promise.resolve(invalid('ts 必须是 RFC 3339 字符串'));
    if (now < ts - CLOCK_SKEW_MS) return Promise.resolve(invalid('ts 落在未来（容忍 +300s）'));
    if (typeof msg.nonce !== 'string' || msg.nonce.length < MIN_NONCE_LENGTH) {
      return Promise.resolve(invalid('nonce(challenge) 至少 ' + MIN_NONCE_LENGTH + ' 字符'));
    }
    if (!validSigHex(msg.sig)) return Promise.resolve(invalid('sig 需为 128 位 hex'));
    if (opts.expectDid && msg.did !== opts.expectDid) return Promise.resolve(invalid('did 与预期不符'));
    if (opts.expectPeerId && msg.peerId !== opts.expectPeerId) return Promise.resolve(invalid('peerId 与当前连接不符'));
    var payload = payloadOf(msg);
    return I.verifyWith(msg.did, payload, msg.sig).then(function (ok) {
      return ok ? { valid: true, did: msg.did, peerId: msg.peerId } : invalid('签名校验失败（未用其声称的 DID 私钥签名）');
    }).catch(function (e) { return invalid('验证过程出错：' + (e && e.message ? e.message : String(e))); });
  }

  // ───────────────────────── 分类判定（§8，纯函数）─────────────────────────
  // edges: [{issuer, subject, level, status}]，status ∈ valid|suspended|revoked|expired
  // verified: {did: 'out-of-band'|'challenge-only'|'long-term'}（本地核对记录）
  // reports:  [{subject, credible, reporter}]（advisory 输入，不影响 tier，INV-4）
  function evaluateCredentialGraph(edges, targetDid, opts) {
    opts = opts || {};
    var reasons = [];

    var validEdges = [];
    var blockedNote = null;
    (edges || []).forEach(function (e) {
      if (!e || typeof e.issuer !== 'string' || typeof e.subject !== 'string') return;
      if (e.issuer === e.subject) return;
      if (e.status === 'valid' && ENDORSEMENT_LEVELS.indexOf(e.level) >= 0) {
        validEdges.push(e);
      } else if (e.subject === targetDid && e.status && e.status !== 'valid') {
        blockedNote = '存在 ' + shortDid(e.issuer) + '→目标的凭证但状态为 ' + e.status +
          (e.level ? '（level=' + e.level + '）' : '');
      }
    });

    // 根集合（§8.1）：{自己} ∪ {互认者（双向有效背书 + 对端已带外核对）} ∪ extraRoots
    var my = opts.myDid;
    var verified = opts.verified || {};
    function isOob(did) {
      return verified[did] === 'out-of-band' || verified[did] === 'long-term';
    }
    var roots = {};
    if (my) roots[my] = '自己';
    (opts.extraRoots || []).forEach(function (d) { roots[d] = '站点主/附加根'; });
    if (my) {
      var out = {}, inn = {};
      validEdges.forEach(function (e) {
        if (e.issuer === my) out[e.subject] = e;
        if (e.subject === my) inn[e.issuer] = e;
      });
      for (var d in out) {
        if (inn[d] && isOob(d)) roots[d] = '互认 + 已带外核对';
      }
    }

    function levelRank(l) { return l === 'friend' ? 0 : 1; }

    // Tier 2：目标 ∈ 根集合（深度 0）
    if (roots[targetDid]) {
      reasons.push('目标在根集合中（' + roots[targetDid] + '，深度 0）');
      return withAdvisory({ tier: 2, level: null, depth: 0, path: [targetDid], reasons: reasons });
    }

    // Tier 1：深度 ≤ 2 的有效路径（枚举取最优：深度小 → friend 优先 → 路径字典序）
    var best = null;
    for (var r in roots) {
      for (var i = 0; i < validEdges.length; i++) {
        var e1 = validEdges[i];
        if (e1.issuer !== r) continue;
        if (e1.subject === targetDid) {
          var c1 = { depth: 1, level: e1.level, path: [r, targetDid], edge: e1 };
          if (isBetter(c1, best)) best = c1;
        } else {
          for (var j = 0; j < validEdges.length; j++) {
            var e2 = validEdges[j];
            if (e2.issuer !== e1.subject || e2.subject !== targetDid) continue;
            if (e2.subject === r) continue;
            var c2 = { depth: 2, level: e2.level, path: [r, e1.subject, targetDid], edge: e2 };
            if (isBetter(c2, best)) best = c2;
          }
        }
      }
    }

    function isBetter(c, cur) {
      if (!cur) return true;
      if (c.depth !== cur.depth) return c.depth < cur.depth;
      if (levelRank(c.level) !== levelRank(cur.level)) return levelRank(c.level) < levelRank(cur.level);
      return c.path.join('>') < cur.path.join('>');
    }

    var result;
    if (best) {
      var pathDesc = best.path.map(shortDid).join('→');
      reasons.push('路径 ' + pathDesc + '（深度 ' + best.depth + '，PeerEndorsement ' + best.level + '，状态 valid）');
      var mutual = my && best.path.indexOf(my) === 0 &&
        validEdges.some(function (e) { return e.issuer === my && e.subject === targetDid; }) &&
        validEdges.some(function (e) { return e.issuer === targetDid && e.subject === my; });
      reasons.push(mutual ? '双方已互签但尚未完成带外核对（Tier 2 需 markVerified out-of-band）' : '双方未互认');
      result = { tier: 1, level: best.level, depth: best.depth, path: best.path, reasons: reasons };
    } else {
      reasons.push(blockedNote || '无可达的有效凭证路径（深度 ≤ ' + MAX_DEPTH + '）');
      result = { tier: 0, level: null, depth: null, path: null, reasons: reasons };
    }
    return withAdvisory(result);

    function withAdvisory(r) {
      var count = 0, reporters = [];
      (opts.reports || []).forEach(function (rep) {
        if (rep.subject === targetDid && rep.credible) { count++; reporters.push(shortDid(rep.reporter)); }
      });
      r.advisoryCount = count;
      if (count > 0) {
        r.reasons.push('⚠ ' + count + ' 位可信者举报（advisory，仅警示，不影响 tier——INV-4）' +
          (reporters.length ? '：' + reporters.join('、') : ''));
      }
      return r;
    }
  }

  function shortDid(did) {
    if (typeof did !== 'string') return String(did);
    var tail = did.slice(-6);
    return (did.indexOf(DID_KEY_PREFIX) === 0 ? '…' + tail : did);
  }

  // 能力映射表（§8.2）：值 ∈ allow | confirm | deny | fold | off / presence 描述
  function capabilitiesFor(tier, level) {
    if (tier === 2) {
      return { text: 'allow', file: 'allow', pet: 'on', sync: 'allow', reachOut: 'allow', presence: 'fingerprint+safety-code' };
    }
    if (tier === 1) {
      var strong = level === 'friend';
      return {
        text: 'allow',
        file: strong ? 'allow' : 'confirm',      // intro：收件方逐次放行
        pet: strong ? 'on' : 'off',
        sync: 'deny',                             // 历史同步收紧到 Tier 2（§8.2）
        reachOut: strong ? 'allow' : 'confirm',
        presence: 'fingerprint'
      };
    }
    return { text: 'fold', file: 'deny', pet: 'off', sync: 'deny', reachOut: 'deny', presence: 'fingerprint' };
  }

  // ───────────────────────── 存储层 ─────────────────────────
  // storage 接口：{get(store,key), put(store,record), delete(store,key),
  //               getAll(store), clear()}，store ∈ GRAPH_STORES

  function memoryTrustStorage() {
    var maps = {};
    GRAPH_STORES.forEach(function (s) { maps[s] = new Map(); });
    return {
      get: function (s, k) { return Promise.resolve(maps[s].get(k) || null); },
      put: function (s, rec) { maps[s].set(rec.id || rec.key, rec); return Promise.resolve(); },
      delete: function (s, k) { maps[s].delete(k); return Promise.resolve(); },
      getAll: function (s) { return Promise.resolve(Array.from(maps[s].values())); },
      clear: function () { GRAPH_STORES.forEach(function (x) { maps[x].clear(); }); return Promise.resolve(); }
    };
  }

  function idbTrustStorage(dbName) {
    var dbPromise = null;
    function getDb() {
      if (typeof indexedDB === 'undefined') {
        return Promise.reject(new Error('此环境没有 IndexedDB。注入 OnefileTrust.memoryTrustStorage() 或自定义 storage。'));
      }
      if (!dbPromise) {
        dbPromise = new Promise(function (resolve, reject) {
          var req = indexedDB.open(dbName, GRAPH_DB_VERSION);
          req.onupgradeneeded = function () {
            var db = req.result;
            GRAPH_STORES.forEach(function (s) {
              if (!db.objectStoreNames.contains(s)) {
                db.createObjectStore(s, { keyPath: s === 'statusLists' ? 'key' : 'id' });
              }
            });
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error || new Error('打开信任图 IndexedDB 失败')); };
        });
      }
      return dbPromise;
    }
    function tx(store, mode, fn) {
      return getDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(store, mode);
          var req = fn(t.objectStore(store));
          t.oncomplete = function () { resolve(req && req.result); };
          t.onerror = function () { reject(t.error); };
          t.onabort = function () { reject(t.error || new Error('IndexedDB 事务被中止')); };
        });
      });
    }
    return {
      get: function (s, k) { return tx(s, 'readonly', function (st) { return st.get(k); }); },
      put: function (s, rec) { return tx(s, 'readwrite', function (st) { st.put(rec); return null; }); },
      delete: function (s, k) { return tx(s, 'readwrite', function (st) { st.delete(k); return null; }); },
      getAll: function (s) { return tx(s, 'readonly', function (st) { return st.getAll(); }).then(function (r) { return r || []; }); },
      clear: function () {
        return getDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(GRAPH_STORES, 'readwrite');
            GRAPH_STORES.forEach(function (s) { t.objectStore(s).clear(); });
            t.oncomplete = function () { resolve(); };
            t.onerror = function () { reject(t.error); };
          });
        });
      }
    };
  }

  // TrustStore：类型化封装 + seenIds LRU（§14.1）
  function createTrustStore(opts) {
    opts = opts || {};
    var storage = opts.storage || idbTrustStorage(opts.dbName || GRAPH_DB_NAME);
    var seen = null;
    var seenSeq = 0;

    function loadSeen() {
      if (seen) return Promise.resolve();
      return storage.getAll('seenIds').then(function (rows) {
        seen = new Map();
        var maxSeq = 0;
        (rows || []).forEach(function (r) {
          seen.set(r.id, r.seq);
          if (r.seq > maxSeq) maxSeq = r.seq;
        });
        seenSeq = maxSeq;
      });
    }

    return {
      putCredential: function (rec) { return storage.put('credentials', rec); },
      getCredential: function (id) { return storage.get('credentials', id); },
      listCredentials: function () { return storage.getAll('credentials'); },
      putStatusList: function (rec) { return storage.put('statusLists', rec); },
      getStatusList: function (key) { return storage.get('statusLists', key); },
      listStatusLists: function () { return storage.getAll('statusLists'); },
      putReport: function (rec) { return storage.put('reports', rec); },
      listReports: function () { return storage.getAll('reports'); },
      putVerified: function (rec) { return storage.put('verified', rec); },
      getVerified: function (did) { return storage.get('verified', did); },
      listVerified: function () { return storage.getAll('verified'); },
      deleteVerified: function (did) { return storage.delete('verified', did); },
      isSeen: function (id) { return loadSeen().then(function () { return seen.has(id); }); },
      markSeen: function (id) {
        return loadSeen().then(function () {
          if (seen.has(id)) return;
          seenSeq++;
          seen.set(id, seenSeq);
          var w = storage.put('seenIds', { id: id, seq: seenSeq });
          if (seen.size > SEEN_IDS_LIMIT) {
            var oldestId = null, oldestSeq = Infinity;
            seen.forEach(function (s, k) { if (s < oldestSeq) { oldestSeq = s; oldestId = k; } });
            if (oldestId !== null) {
              seen.delete(oldestId);
              return w.then(function () { return storage.delete('seenIds', oldestId); });
            }
          }
          return w;
        });
      },
      clear: function () {
        return storage.clear().then(function () { seen = new Map(); seenSeq = 0; });
      },
      _storage: storage
    };
  }

  // ───────────────────────── 信任图（业务层）─────────────────────────
  // identity：OnefileIdentity 实例或 {did, signCredential, sign}——本地信任根
  function createTrustGraph(opts) {
    opts = opts || {};
    if (!opts.identity || typeof opts.identity.did !== 'string' ||
        typeof opts.identity.signCredential !== 'function') {
      return Promise.reject(new Error('createTrustGraph: 需要 identity（OnefileIdentity 实例，提供 .did/.signCredential/.sign）'));
    }
    var identity = opts.identity;
    var peerBindings = new Map(); // DID → {peerId, at}（INV-5：连接生命周期内）

    var storePromise = Promise.resolve(
      opts.store || createTrustStore({ storage: opts.storage, dbName: opts.dbName })
    );
    return storePromise.then(function (store) {

      function ownUrn() {
        return I.fingerprint(identity.did).then(function (fp) { return BSL_URN_PREFIX + fp; });
      }

      // 棘轮查询：本地对该 URN 见过的最严重状态（未知列表 → 0，吊销未知靠 TTL 兜底）
      function ratchetSeverity(urn, index) {
        return store.getStatusList(urn).then(function (rec) {
          if (!rec || !rec.ratchet) return 0;
          var sev = rec.ratchet[String(index)];
          return typeof sev === 'number' ? sev : 0;
        });
      }

      // 凭证有效状态：expired（本地时钟）→ BSL 棘轮 → valid
      function credentialEffectiveStatus(vc, now) {
        var until = toMs(vc.validUntil);
        if (isNum(until) && now > until) return Promise.resolve('expired');
        if (!vc.credentialStatus) return Promise.resolve('valid');
        return ratchetSeverity(vc.credentialStatus.statusListCredential,
          parseInt(vc.credentialStatus.statusListIndex, 10))
          .then(function (sev) { return severityName(sev); });
      }

      // 更新自己 BSL 棘轮（只紧不松）并签发新列表 VC（§6.2 分发）
      function updateOwnStatusList(newStatuses, now) {
        return ownUrn().then(function (urn) {
          return store.getStatusList(urn).then(function (rec) {
            var ratchet = (rec && rec.ratchet) || {};
            for (var k in newStatuses) {
              var idx = String(k | 0);
              ratchet[idx] = Math.max(ratchet[idx] || 0, newStatuses[k] | 0); // INV-2
            }
            return gzipBytes(encodeStatusListBits(ratchet)).then(function (gz) {
              var claimset = buildStatusListClaimset({
                issuer: identity.did,
                validFromISO: isoOf(now),
                validUntilISO: isoOf(now + DEFAULT_ENDORSEMENT_TTL_MS),
                encodedList: b64urlEncode(gz)
              });
              return signCredentialWith(identity, claimset, isoOf(now)).then(function (listVc) {
                return store.putStatusList({
                  key: urn, issuer: identity.did, ratchet: ratchet,
                  latestVc: listVc, updatedAt: now
                }).then(function () {
                  return { list: listVc, urn: urn, ratchet: ratchet };
                });
              });
            });
          });
        });
      }

      // 下一个空闲 statusListIndex = 自己已签发凭证数（单调递增）
      function nextStatusListIndex() {
        return store.listCredentials().then(function (recs) {
          var n = 0;
          (recs || []).forEach(function (r) { if (r.issuer === identity.did) n++; });
          return n;
        });
      }

      var graph = {
        identity: identity,

        // ── 签发 PeerEndorsement（本地为 issuer），入库并返回传输态 VC ──
        issueEndorsement: function (subjectDid, o) {
          o = o || {};
          var now = optNow(o);
          return nextStatusListIndex().then(function (idx) {
            return issueEndorsement(identity, {
              subject: subjectDid, level: o.level, name: o.name,
              validFrom: o.validFrom !== undefined ? o.validFrom : now,
              validUntil: o.validUntil, ttlDays: o.ttlDays,
              statusListIndex: o.statusListIndex !== undefined ? o.statusListIndex : idx,
              redecided: o.redecided, priorReports: o.priorReports, now: now
            }).then(function (r) {
              var rec = {
                id: r.credentialId, vc: r.vc, kind: 'PeerEndorsement',
                issuer: identity.did, subject: subjectDid,
                level: r.vc.credentialSubject.endorsement.level,
                statusListIndex: r.vc.credentialStatus ? parseInt(r.vc.credentialStatus.statusListIndex, 10) : null,
                validFrom: r.vc.validFrom, validUntil: r.vc.validUntil,
                firstSeen: now, source: 'self'
              };
              return store.putCredential(rec).then(function () { return store.markSeen(r.credentialId); })
                .then(function () { return r; });
            });
          });
        },

        // ── 接收凭证：§5.3 五步（1-4 验签 + 5 BSL 棘轮查询）+ 防重放 ──
        receiveCredential: function (vc, o) {
          o = o || {};
          var now = optNow(o);
          return verifyEndorsement(vc, { now: now }).then(function (r) {
            if (!r.valid) return { accepted: false, reason: r.reason };
            var id = r.credentialId;
            return store.isSeen(id).then(function (s) {
              if (s) return { accepted: false, replay: true, reason: '凭证 id 已在 seenIds 缓存（NEG-R，§14.1）' };
              return store.markSeen(id).then(function () {
                return credentialEffectiveStatus(vc, now).then(function (status) {
                  var rec = {
                    id: id, vc: vc, kind: 'PeerEndorsement',
                    issuer: r.issuer, subject: r.subject, level: r.level,
                    statusListIndex: r.statusListIndex,
                    validFrom: vc.validFrom, validUntil: vc.validUntil,
                    firstSeen: now, source: o.source || null
                  };
                  return store.putCredential(rec).then(function () {
                    return { accepted: true, credentialId: id, status: status };
                  });
                });
              });
            });
          });
        },

        // ── 接收 BSL：验证 + 棘轮合并（INV-2 只紧不松）──
        // o.fromIssuerDirectly：与 issuer 有活跃 DataChannel（§6.3 在线例外，
        // 列表视为权威源，允许放松——等同"访问权威源"）
        receiveStatusList: function (listVc, o) {
          o = o || {};
          var now = optNow(o);
          return verifyStatusList(listVc, { now: now }).then(function (r) {
            if (!r.valid) return { accepted: false, reason: r.reason };
            return I.fingerprint(r.issuer).then(function (fp) {
              var key = BSL_URN_PREFIX + fp;
              return store.getStatusList(key).then(function (rec) {
                var oldRatchet = (rec && rec.ratchet) || {};
                var ratchet, changed = 0;
                if (o.fromIssuerDirectly) {
                  ratchet = {};                      // 权威源覆盖（在线例外）
                  for (var i = 0; i < r.slots.length; i++) ratchet[String(i)] = r.slots[i];
                  changed = -1;                      // 表示权威覆盖
                } else {
                  ratchet = {};
                  for (var k in oldRatchet) ratchet[k] = oldRatchet[k];
                  for (var j = 0; j < r.slots.length; j++) {
                    var code = r.slots[j];
                    var prev = ratchet[String(j)];
                    if (prev === undefined) {
                      ratchet[String(j)] = code;     // 首次见到该槽
                      if (code > 0) changed++;
                    } else if (code > prev) {
                      ratchet[String(j)] = code;     // 只紧不松（INV-2）
                      changed++;
                    }
                    // code ≤ prev：旧列表不能回退已见状态，保持不动
                  }
                }
                var latestVc = listVc;
                if (!o.fromIssuerDirectly && rec && rec.latestVc &&
                    toMs(rec.latestVc.validFrom) > toMs(listVc.validFrom)) {
                  latestVc = rec.latestVc;           // 只记最新版本（单调 validFrom，§6.2）
                }
                return store.putStatusList({
                  key: key, issuer: r.issuer, ratchet: ratchet,
                  latestVc: latestVc, updatedAt: now
                }).then(function () {
                  return {
                    accepted: true, key: key, changed: changed,
                    authoritative: !!o.fromIssuerDirectly
                  };
                });
              });
            });
          });
        },

        // ── 查询凭证有效状态（含 BSL 棘轮 + 过期，按本地时钟）──
        getCredentialStatus: function (credentialIdOrVc, o) {
          o = o || {};
          var now = optNow(o);
          function statusOf(vc) { return credentialEffectiveStatus(vc, now); }
          if (credentialIdOrVc && typeof credentialIdOrVc === 'object' && credentialIdOrVc.proof) {
            return statusOf(credentialIdOrVc);
          }
          return store.getCredential(credentialIdOrVc).then(function (rec) {
            if (!rec) return null;
            return statusOf(rec.vc);
          });
        },

        // ── 接收举报：验证 + 防重放 + 可信度（reporter tier ≥ 1）──
        // 声誉不越权（INV-4）：只挂 advisory + issuer 通知，不改 tier
        receiveReport: function (msg, o) {
          o = o || {};
          var now = optNow(o);
          return verifyReport(msg, { now: now }).then(function (r) {
            if (!r.valid) return { accepted: false, reason: r.reason };
            var id = r.reportId;
            return store.isSeen(id).then(function (s) {
              if (s) return { accepted: false, replay: true, reason: 'report id 已在 seenIds 缓存' };
              return store.markSeen(id).then(function () {
                return graph.evaluate(msg.reporter, { now: now }).then(function (ev) {
                  var credible = ev.tier >= 1;       // §10.2：Tier 0 举报者仅存档不展示
                  return store.putReport({
                    id: id, report: msg, reporter: msg.reporter, subject: msg.subject,
                    edgeIssuer: msg.edgeIssuer, category: msg.category,
                    credible: credible, reporterTier: ev.tier, firstSeen: now
                  }).then(function () {
                    return store.listReports().then(function (rows) {
                      var advisoryCount = 0;
                      (rows || []).forEach(function (x) {
                        if (x.subject === msg.subject && x.credible) advisoryCount++;
                      });
                      var needsRedecision = credible && msg.edgeIssuer === identity.did;
                      var out = {
                        accepted: true, credible: credible, reporterTier: ev.tier,
                        advisoryCount: advisoryCount, needsRedecision: needsRedecision
                      };
                      if (needsRedecision) {
                        out.note = '⚠ ' + advisoryCount + ' 位可信者举报了 ' +
                          shortDid(msg.subject) + '（你认证过的人）。请重新决定：[吊销][继续认证][暂缓]（§10.3）';
                      }
                      return out;
                    });
                  });
                });
              });
            });
          });
        },

        // ── 重新认证（§10.3 redecide）：新凭证带 priorReports，旧凭证入 BSL 吊销 ──
        redecide: function (subjectDid, o) {
          o = o || {};
          var now = optNow(o);
          return store.listCredentials().then(function (recs) {
            var mine = (recs || []).filter(function (r) {
              return r.issuer === identity.did && r.subject === subjectDid;
            });
            if (mine.length === 0) {
              throw new Error('redecide: 没有自己签发给 ' + shortDid(subjectDid) + ' 的凭证');
            }
            return store.listReports().then(function (rows) {
              var prior = 0;
              (rows || []).forEach(function (x) {
                if (x.subject === subjectDid && x.credible) prior++;
              });
              var lastLevel = mine[mine.length - 1].level;
              return graph.issueEndorsement(subjectDid, {
                level: o.level || lastLevel, name: o.name,
                ttlDays: o.ttlDays, now: now,
                redecided: true, priorReports: prior
              }).then(function (r) {
                // 旧凭证全部入 BSL 标记（历史不可洗白；ratchet 只紧不松）
                var revokeMap = {};
                mine.forEach(function (m) {
                  if (m.statusListIndex !== null) revokeMap[m.statusListIndex] = STATUS_CODES.revoked;
                });
                return updateOwnStatusList(revokeMap, now).then(function (list) {
                  r.priorReports = prior;
                  r.revokedOldIndexes = Object.keys(revokeMap).map(Number);
                  r.statusList = list.list;
                  return r;
                });
              });
            });
          });
        },

        // ── 吊销自己签发的凭证：翻 BSL bit → 签新列表（可广播）──
        revokeCredential: function (credentialId, o) {
          o = o || {};
          var now = optNow(o);
          return store.getCredential(credentialId).then(function (rec) {
            if (!rec) throw new Error('revokeCredential: 凭证不在本地库');
            if (rec.issuer !== identity.did) throw new Error('revokeCredential: 只能吊销自己签发的凭证');
            if (rec.statusListIndex === null || rec.statusListIndex === undefined) {
              throw new Error('revokeCredential: 凭证无 credentialStatus，无法入 BSL');
            }
            var map = {};
            map[rec.statusListIndex] = STATUS_CODES.revoked;
            return updateOwnStatusList(map, now).then(function (list) {
              return {
                list: list.list, revokedIndex: rec.statusListIndex,
                status: 'revoked',
                note: '向直连 peer 广播新列表（§6.2 半径 1）；离线者由 TTL 90 天兜底'
              };
            });
          });
        },

        // ── 分类判定（§8.1）：以本地身份为根，输出审计语句（INV-3）──
        evaluate: function (targetDid, o) {
          o = o || {};
          var now = optNow(o);
          return store.listCredentials().then(function (recs) {
            return store.listStatusLists().then(function (lists) {
              var ratchets = {};
              (lists || []).forEach(function (l) { ratchets[l.key] = l.ratchet || {}; });
              return store.listVerified().then(function (vrows) {
                var verified = {};
                (vrows || []).forEach(function (v) { verified[v.id] = v.method; });
                return store.listReports().then(function (rrows) {
                  var edges = [];
                  (recs || []).forEach(function (rec) {
                    if (rec.kind !== 'PeerEndorsement') return;
                    var status;
                    var until = toMs(rec.validUntil);
                    if (isNum(until) && now > until) status = 'expired';
                    else {
                      var rat = ratchets[rec.vc.credentialStatus.statusListCredential] || {};
                      status = severityName(typeof rat[String(rec.statusListIndex)] === 'number'
                        ? rat[String(rec.statusListIndex)] : 0);
                    }
                    edges.push({ issuer: rec.issuer, subject: rec.subject, level: rec.level, status: status });
                  });
                  var reports = (rrows || []).map(function (x) {
                    return { subject: x.subject, credible: !!x.credible, reporter: x.reporter };
                  });
                  return evaluateCredentialGraph(edges, targetDid, {
                    myDid: identity.did, extraRoots: o.extraRoots,
                    verified: verified, reports: reports
                  });
                });
              });
            });
          });
        },

        // ── 认证层（§4.2/§13）：安全码核对记录（Tier 2 的前提）──
        markVerified: function (peerDid, method) {
          if (!validDid(peerDid)) return Promise.reject(new Error('markVerified: peerDid 必须是合法 did:key'));
          if (method !== 'out-of-band' && method !== 'challenge-only') {
            return Promise.reject(new Error('markVerified: method 需为 "out-of-band"（安全码带外核对）或 "challenge-only"'));
          }
          return store.putVerified({ id: peerDid, method: method, at: Date.now() });
        },

        unmarkVerified: function (peerDid) { return store.deleteVerified(peerDid); },

        safetyCodeWith: function (peerDid) { return I.safetyCode(identity.did, peerDid); },

        // ── 邀请 nonce 一次性消费（§12：站点本地登记）──
        consumeInviteNonce: function (vc, o) {
          o = o || {};
          var now = optNow(o);
          return verifyInvite(vc, { now: now }).then(function (r) {
            if (!r.valid) return { accepted: false, code: 'invalid', reason: r.reason };
            var key = 'invite:' + r.nonce;
            return store.isSeen(key).then(function (s) {
              // code:'nonce-replayed' 让 host 引擎区分“同一链接的后续宾客/同 peer 重试”
              // 与真正的伪造/过期邀请；r.nonce/r.room 一并带回用于幂等补 ACK 与计数。
              if (s) return { accepted: false, code: 'nonce-replayed', nonce: r.nonce, room: r.room, reason: '邀请 nonce 已消费（§14.1）' };
              return store.markSeen(key).then(function () {
                return { accepted: true, code: 'ok', room: r.room, nonce: r.nonce };
              });
            });
          });
        },

        // ── 挑战应答绑定（§13 / INV-5：连接生命周期内缓存，断线重连重验）──
        bindPeer: function (msg, o) {
          o = o || {};
          var now = optNow(o);
          return verifyChallengeResponse(msg, { now: now, expectPeerId: o.expectPeerId }).then(function (r) {
            if (!r.valid) return { bound: false, reason: r.reason };
            peerBindings.set(r.did, { peerId: r.peerId, at: now });
            return { bound: true, did: r.did, peerId: r.peerId };
          });
        },

        getPeerBinding: function (did) {
          var b = peerBindings.get(did);
          return b ? { peerId: b.peerId, at: b.at } : null;
        },

        getCredential: function (id) { return store.getCredential(id); },
        listCredentials: function () { return store.listCredentials(); },
        listStatusLists: function () { return store.listStatusLists(); },
        listReports: function () { return store.listReports(); },
        wipe: function () { return store.clear(); },
        _store: store
      };
      return graph;
    });
  }

  // ───────────────────────── 导出（UMD）─────────────────────────
  var api = {
    VERSION: VERSION,
    PROTOCOL_VERSION: PROTOCOL_VERSION,
    MAX_DEPTH: MAX_DEPTH,
    DEFAULT_ENDORSEMENT_TTL_MS: DEFAULT_ENDORSEMENT_TTL_MS,
    MAX_ENDORSEMENT_TTL_MS: MAX_ENDORSEMENT_TTL_MS,
    MAX_INVITE_TTL_MS: MAX_INVITE_TTL_MS,
    CLOCK_SKEW_MS: CLOCK_SKEW_MS,
    ENDORSEMENT_LEVELS: ENDORSEMENT_LEVELS,
    REPORT_CATEGORIES: REPORT_CATEGORIES,
    STATUS_CODES: STATUS_CODES,
    SEVERITY_NAMES: SEVERITY_NAMES,
    SEEN_IDS_LIMIT: SEEN_IDS_LIMIT,
    GRAPH_DB_NAME: GRAPH_DB_NAME,

    // 编解码与 BSL 位串
    b64urlEncode: b64urlEncode,
    b64urlDecode: b64urlDecode,
    gzipBytes: gzipBytes,
    gunzipBytes: gunzipBytes,
    encodeStatusListBits: encodeStatusListBits,
    decodeStatusList: decodeStatusList,
    readStatusCode: readStatusCode,

    // claimset 与签发 / 验证
    buildEndorsementClaimset: buildEndorsementClaimset,
    buildInviteClaimset: buildInviteClaimset,
    buildStatusListClaimset: buildStatusListClaimset,
    issueEndorsement: issueEndorsement,
    verifyEndorsement: verifyEndorsement,
    issueInvite: issueInvite,
    verifyInvite: verifyInvite,
    encodeInviteToken: encodeInviteToken,
    parseInviteToken: parseInviteToken,
    issueStatusList: issueStatusList,
    verifyStatusList: verifyStatusList,
    issueReport: issueReport,
    verifyReport: verifyReport,
    issueChallengeResponse: issueChallengeResponse,
    verifyChallengeResponse: verifyChallengeResponse,

    // 判定（纯函数）
    evaluateCredentialGraph: evaluateCredentialGraph,
    capabilitiesFor: capabilitiesFor,

    // 存储与图
    memoryTrustStorage: memoryTrustStorage,
    createTrustStore: createTrustStore,
    createTrustGraph: createTrustGraph
  };

  if (typeof module === 'object' && module.exports) module.exports = api; // Node
  root.OnefileTrust = api;                                             // 浏览器全局

})(typeof globalThis !== 'undefined' ? globalThis : this);
