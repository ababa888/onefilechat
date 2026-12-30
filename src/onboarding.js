/*!
 * onefilechat · src/onboarding.js（v2）
 * 邀请与入站认证模块：InviteCapability 邀请令牌 / 链接、访客入站、挑战应答绑定
 * （§13）、安全码带外核对（§4.2）、信任凭证（背书 / BSL 吊销 / report advisory）
 * 的数据通道交换编排（§12 / §10 / §6.2 / §8）。
 * ----------------------------------------------------------------------------
 * 依赖（零构建，按顺序加载）：
 *   src/identity.js → 全局 OnefileIdentity（DID / 签名 / 指纹 / 安全码原语）
 *   src/trust.js    → 全局 OnefileTrust（凭证签发验证 / BSL / 分类判定 / 信任图）
 *
 * ── 职责边界 ──────────────────────────────────────────────────────────────
 *   本模块只做"流程编排"，不实现任何密码学、不定义凭证 schema：
 *   · 邀请签发 / 验证 / nonce 消费 → OnefileTrust.issueInvite / parseInviteToken /
 *     verifyInvite / graph.consumeInviteNonce（§12 InviteCapability）
 *   · 挑战应答 / 绑定 → OnefileTrust.issueChallengeResponse / graph.bindPeer（§13）
 *   · 安全码 → identity.safetyCode（§4.2，双方一致显示）
 *   · 背书 / BSL / report → graph.issueEndorsement / receiveCredential /
 *     receiveStatusList / receiveReport / redecide / revokeCredential（§5/§6/§10）
 *   · Tier 与能力 → graph.evaluate + capabilitiesFor（§8，UI 实时展示审计语句）
 *
 * ── 邀请的两层结构 ────────────────────────────────────────────────────────
 *   1) 能力令牌（协议层，trust.js 签发）：
 *      token = b64url(JCS(claimset)) + '.' + b64url(sig)
 *      claimset = { @context, type:[VC,InviteCapability], issuer(站点主 DID),
 *                   validFrom/validUntil, credentialSubject:{room,nonce,maxUses} }
 *      链接形式：`<siteUrl>#invite=<token>`；纯令牌文本 = token 本身。
 *   2) 外层信封（onboarding 层，站点主 DID 再签名，承载协议层放不下的字段）：
 *      { v:2, type:'onboarding-invite', site, room, host, token,
 *        validFrom/validUntil, intro?, sig }
 *      intro = 可选介绍背书（string 或 {level:'intro', note}），访客打开链接时
 *      看到站点主的介绍语。链接默认携带信封（`#invite=<b64url(JCS(信封))>`，
 *      b64url 串不含 '.'，与令牌的两段式天然可区分）。
 *
 * ── 数据通道适配器（可注入，本模块核心扩展点）─────────────────────────────
 *   adapter 契约（三方消息全部走它，真实 Trystero 接入时只需实现一次）：
 *     adapter.myPeerId      : string                本端连接句柄
 *     adapter.joinRoom(room) : Promise<void>         进入房间
 *     adapter.leaveRoom()    : Promise<void>         离开房间
 *     adapter.peerIds()      : string[]              同房间其他 peer
 *     adapter.send(peerId, msg)   : Promise<void>   定向发送（JSON 可序列化对象）
 *     adapter.broadcast(msg)      : Promise<void>    房间内广播（缺省时退化为逐个 send）
 *     adapter.on(event, cb) : 取消订阅函数           事件：
 *       'join'    (peerId)                 新 peer 进入房间
 *       'leave'   (peerId)                 peer 离开
 *       'message' ({from, data})           收到消息
 *   Trystero 集成（后续接入参考，本演示用 mock）：
 *     joinRoom → joinRoom({appId}, room)；send/broadcast → room.makeAction('trust')
 *     注册的 action；on('message') → action 回调；on('join'/'leave') →
 *     room.onPeerJoin/onPeerLeave。DTLS 保证 peerId 与连接一一对应（INV-5 依赖）。
 *
 * ── 线上消息（wire，全部 {v:2, t:'…'} 的 JSON 对象）──────────────────────
 *     {t:'invite',            invite:token}   访客出示邀请令牌（进房后广播）
 *     {t:'challenge',         challenge}      站点主发挑战 nonce（32 hex；§13：
 *                                             连接一建立即发——不等待邀请出示，
 *                                             直连公共房间同样完成 DID↔peerId 绑定）
 *     {t:'challenge-response', msg}           访客用其 DID 私钥签的应答（TV6 形态）
 *     {t:'credential',        vc}             PeerEndorsement VC（双向交换）
 *     {t:'status-list',       vc}             BitstringStatusList VC（吊销广播，§6.2）
 *     {t:'report',            msg}            report 签名声明（advisory，§10.2）
 *
 * ── 访客会话状态机（guest.phase）─────────────────────────────────────────
 *   idle → invited（令牌验证通过）→ joined（进入房间）→ challenge-ok（挑战应答
 *   完成，DID↔peerId 绑定）→ verified（安全码带外核对，markVerified out-of-band）
 *   站点主视角的每个 peer 有独立 session：inviteAccepted → did 绑定 → verified。
 *
 * ── API 一览（UMD：浏览器全局 OnefileOnboarding / Node require）────────────
 *   常量
 *     VERSION / INVITE_PARAM('invite') / WIRE / PHASES
 *   邀请编解码
 *     inviteValueOf(input) -> token|null       从链接/文本中取 #invite= 值
 *     inviteLinkFromToken(site, token) -> link 纯令牌形式的链接
 *   入站双方
 *     createOnboardingHost({identity, graph?, storage?, adapter, room?,
 *                            onState, onEvent}) -> Promise<Host>
 *     createOnboardingGuest({identity, graph?, storage?, adapter,
 *                            onState, onEvent}) -> Promise<Guest>
 *   Host（站点主端）
 *     host.createInvite({site, room, ttlDays, maxUses, intro}) -> 邀请描述符
 *       {token, link, envelope, site, room, hostDid, hostFingerprint,
 *        validFromISO, validUntilISO, nonce, maxUses, intro}
 *     host.confirmGuest(did)               安全码核对完成 → verified(out-of-band)
 *     host.endorseGuest(did, {level,name}) 签发 PeerEndorsement 并经通道送达
 *     host.revokeGuest(did)               吊销（BSL 翻 bit + 广播新列表）
 *     host.redecideGuest(did, {level,name}) 续签（redecided+priorReports+新 BSL）
 *     host.holdGuest(did)                 暂缓（保持 ADVISORY，TTL 自然路径）
 *     host.myCredentialFor(did) / host.safetyCodeFor(did) / host.evaluate(did)
 *     host.state() -> 快照（onState 实时推送同款）
 *   Guest（访客端）
 *     guest.openInvite(linkOrToken) -> 邀请描述符（验证信封签名 + 令牌五步验证）
 *     guest.enter()                      进入房间并出示令牌（nonce 消费在站点侧）
 *     guest.confirmHost()               安全码核对完成 → verified(out-of-band)
 *     guest.endorseHost({level,name})    回签站点主（互认路径）
 *     guest.presentCredential(vc)        出示其他凭证给站点主
 *     guest.safetyCodeForHost() / guest.evaluateHost() / guest.state()
 *
 * ── 集成点（index.html 后续接入）─────────────────────────────────────────
 *   1. <script src="src/identity.js"><\/script> <script src="src/trust.js"><\/script>
 *      <script src="src/onboarding.js"><\/script>（顺序不可颠倒）
 *   2. 站点主：loadIdentity → createTrustGraph → 包一层 Trystero adapter →
 *      createOnboardingHost；"生成邀请"按钮调 host.createInvite，链接入剪贴板。
 *   3. 访客：检测 location.hash 含 #invite= → loadIdentity →
 *      createOnboardingGuest → guest.openInvite(location.href) → guest.enter()。
 *   4. onState / onEvent 驱动 UI：未验证 / 已验证 / Tier 0-2 + 能力表 +
 *      advisory 提示；'redecide-required' 事件弹出 [吊销][继续认证][暂缓]。
 *   5. 本模块不触碰聊天消息本身（chat/sync/profile/file/pet 不动，协议 §16）。
 */
(function (root) {
  'use strict';

  var I = root.OnefileIdentity ||
    (typeof require === 'function' ? require('./identity.js') : null);
  var T = root.OnefileTrust ||
    (typeof require === 'function' ? require('./trust.js') : null);
  if (!I) throw new Error('onboarding.js 需要 OnefileIdentity v2（先加载 src/identity.js）');
  if (!T) throw new Error('onboarding.js 需要 OnefileTrust v2（先加载 src/trust.js）');

  var VERSION = 2;
  var INVITE_PARAM = 'invite';
  var INVITE_TYPE = 'onboarding-invite';
  var DAY_MS = 86400000;
  var DEFAULT_INVITE_TTL_DAYS = 7;      // §12 邀请 ≤ 7 天（trust.js 强制上限）

  var WIRE = {
    INVITE: 'invite',
    INVITE_ACK: 'invite-ack',
    CHALLENGE: 'challenge',
    CHALLENGE_RESPONSE: 'challenge-response',
    CREDENTIAL: 'credential',
    STATUS_LIST: 'status-list',
    REPORT: 'report'
  };

  var PHASES = ['idle', 'invited', 'joined', 'challenge-ok', 'verified'];

  // ───────────────────────── 小工具 ─────────────────────────

  function toErrText(e) { return (e && e.message) ? e.message : String(e); }

  function emit(opts, type, data) {
    if (typeof opts.onEvent === 'function') {
      try { opts.onEvent(type, data || {}); } catch (e) { /* UI 回调异常不中断流程 */ }
    }
  }

  function checkAdapter(adapter) {
    if (!adapter || typeof adapter.myPeerId !== 'string' ||
        typeof adapter.joinRoom !== 'function' ||
        typeof adapter.send !== 'function' ||
        typeof adapter.on !== 'function') {
      throw new Error('需要数据通道适配器：{myPeerId, joinRoom, send, on(join/leave/message)}' +
        '（可选 leaveRoom / peerIds / broadcast；Trystero 集成见模块头注释）');
    }
  }

  function checkIdentity(identity) {
    if (!identity || typeof identity.did !== 'string' ||
        typeof identity.signCredential !== 'function' ||
        typeof identity.sign !== 'function') {
      throw new Error('需要 OnefileIdentity 实例（提供 .did/.signCredential/.sign）');
    }
  }

  function randomChallenge() {
    var b = new Uint8Array(16);
    (root.crypto || globalThis.crypto).getRandomValues(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
    return s; // 32 hex（§13 的 challenge nonce）
  }

  function copyObj(src) {
    var out = {};
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    }
    return out;
  }

  function wireMsg(type, extra) {
    var m = { v: VERSION, t: type };
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) m[k] = extra[k];
    }
    return m;
  }

  // ───────────────────────── 邀请编解码 ─────────────────────────

  // 从链接 / #invite= 片段 / 纯令牌文本中提取邀请载荷
  function inviteValueOf(input) {
    if (typeof input !== 'string') return null;
    var s = input.trim();
    if (!s) return null;
    var marker = '#' + INVITE_PARAM + '=';
    var idx = s.indexOf(marker);
    if (idx >= 0) return s.slice(idx + marker.length);
    if (s.indexOf(INVITE_PARAM + '=') === 0) return s.slice(INVITE_PARAM.length + 1);
    return s; // 纯令牌或信封 b64
  }

  // 纯令牌形式的链接：site + '#invite=' + token（token 含 '.'，与信封区分）
  function inviteLinkFromToken(siteUrl, token) {
    return (siteUrl || '') + '#' + INVITE_PARAM + '=' + token;
  }

  // 判别载荷形态：含 '.' → 纯令牌（payload.sig 两段）；否则 → 信封 b64
  function splitInvitePayload(value) {
    var s = String(value);
    if (s.indexOf('.') >= 0) return { envelope: null, token: s };
    var bytes = T.b64urlDecode(s);
    var obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || obj.v !== VERSION || obj.type !== INVITE_TYPE) {
      throw new Error('信封格式不符（需要 v=2, type=' + INVITE_TYPE + '）');
    }
    if (!I.parseDid(obj.host)) throw new Error('信封 host 不是合法 did:key');
    if (typeof obj.token !== 'string' || obj.token.indexOf('.') < 0) {
      throw new Error('信封缺少合法 token 字段');
    }
    return { envelope: obj, token: obj.token };
  }

  // 信封签名验证：payload（除 sig 外全部字段）用 host DID 公钥验签
  function verifyEnvelope(env) {
    if (!/^[0-9a-f]{128}$/.test(env.sig || '')) {
      return Promise.reject(new Error('信封 sig 非法（需 128 hex）'));
    }
    var payload = copyObj(env); delete payload.sig;
    return I.verifyWith(env.host, payload, env.sig).then(function (ok) {
      if (!ok) throw new Error('信封签名校验失败（站点主公钥不匹配或内容被篡改）');
      return env;
    });
  }

  // ───────────────────────── 适配器收发封装 ─────────────────────────

  function makeTransport(opts, adapter) {
    function sendTo(peerId, msg) {
      return Promise.resolve(adapter.send(peerId, msg)).catch(function (e) {
        emit(opts, 'error', { where: 'send', peerId: peerId, error: toErrText(e) });
      });
    }
    function broadcast(msg) {
      var p = (typeof adapter.broadcast === 'function')
        ? adapter.broadcast(msg)
        : Promise.all((adapter.peerIds ? adapter.peerIds() : []).map(function (id) {
            return adapter.send(id, msg);
          })).then(function () {});
      return Promise.resolve(p).catch(function (e) {
        emit(opts, 'error', { where: 'broadcast', error: toErrText(e) });
      });
    }
    return { sendTo: sendTo, broadcast: broadcast };
  }

  // ───────────────────────── Host（站点主端）─────────────────────────

  /**
   * createOnboardingHost({identity, graph?, storage?, adapter, room?,
   *   onState?, onEvent?}) → Promise<Host>
   * 生命周期内自动处理：invite 出示（nonce 消费）→ 挑战下发 → 挑战应答绑定 →
   * 凭证 / 状态列表 / report 接收。room 可选：传入后校验邀请房间一致。
   */
  function createOnboardingHost(opts) {
    opts = opts || {};
    try { checkIdentity(opts.identity); checkAdapter(opts.adapter); }
    catch (e) { return Promise.reject(new Error('createOnboardingHost: ' + toErrText(e))); }

    var identity = opts.identity;
    var adapter = opts.adapter;
    var room = typeof opts.room === 'string' ? opts.room : null;
    var graphP = opts.graph ? Promise.resolve(opts.graph)
      : T.createTrustGraph({ identity: identity, storage: opts.storage });

    return graphP.then(function (graph) {
      var sessions = {};   // peerId → {peerId, did, inviteAccepted}
      var verified = {};   // did → true（本端安全码核对记录）
      var tx = makeTransport(opts, adapter);

      function sessionOf(peerId) {
        return sessions[peerId] ||
          (sessions[peerId] = { peerId: peerId, did: null, inviteAccepted: false });
      }
      function sessionByDid(did) {
        for (var k in sessions) { if (sessions[k].did === did) return sessions[k]; }
        return null;
      }
      function peerIdOf(did) { var s = sessionByDid(did); return s ? s.peerId : null; }

      function sendChallenge(peerId) {
        var s = sessionOf(peerId);
        if (s.challengeSent) return Promise.resolve(); // 已发过挑战（join 时即发，§13）
        s.challengeSent = true;
        var challenge = randomChallenge();
        s.challenge = challenge;
        emit(opts, 'challenge-sent', { peerId: peerId });
        return tx.sendTo(peerId, wireMsg(WIRE.CHALLENGE, { challenge: challenge }));
      }

      // 向出示邀请的访客回签名 ACK：访客据此把传输层 peerId 与邀请中的 host DID
      // 密码学绑定（多人 mesh 里每个客户端都内嵌 host 引擎，都会下发挑战）。
      function sendInviteAck(from, vc, r) {
        var cs = (vc && vc.credentialSubject) || {};
        var ack = {
          nonce: r.nonce,
          room: r.room || cs.room || room || null,
          host: identity.did,
          peerId: from,
          ts: Date.now()
        };
        return identity.sign(ack).then(function (signed) {
          return tx.sendTo(from, wireMsg(WIRE.INVITE_ACK, { ack: signed.payload, sig: signed.sig }));
        }).catch(function () { /* ACK 仅用于加速与身份绑定，失败不影响入房 */ });
      }

      // 同一邀请链接可被多位宾客复用：nonce 在本站只登记一次；后续持同一有效令牌的
      // 新 peer 按令牌 maxUses 对“不同 peer”计数放行，同一 peer 重发则幂等补 ACK。
      function admitInvitePeer(from, vc, r, shared) {
        var s = sessionOf(from);
        var isNew = !s.inviteAccepted;
        s.inviteAccepted = true;
        s.inviteNonce = r.nonce;
        if (isNew) {
          emit(opts, 'invite-consumed', { peerId: from, room: r.room, nonce: r.nonce, shared: !!shared });
        }
        return sendChallenge(from).then(function () {
          return sendInviteAck(from, vc, r);
        }).then(function () { refreshState(); return true; });
      }

      // ── wire 消息处理 ──
      function handleInvitePresentation(from, data) {
        // 经 #invite= 进入的访客页也内嵌 host 引擎；只有真正的站点主端消费邀请，
        // 避免宾客之间把共享 nonce 在各自 trust graph 里提前登记/误拒。
        if (opts.acceptInvites === false) return Promise.resolve(false);
        var vc = T.parseInviteToken(String(data.invite || ''));
        if (!vc) {
          emit(opts, 'invite-rejected', { peerId: from, reason: '令牌无法解析（payload.sig 两段 base64url）' });
          return Promise.resolve(false);
        }
        var cs = vc.credentialSubject || {};
        if (room && cs.room !== room) {
          emit(opts, 'invite-rejected', { peerId: from, reason: '邀请房间不匹配：' + cs.room + ' ≠ ' + room });
          return Promise.resolve(false);
        }
        return graph.consumeInviteNonce(vc).then(function (r) {
          if (r.accepted) return admitInvitePeer(from, vc, r, false);
          if (r.code === 'nonce-replayed') {
            // 同一 peer 的可靠重试：幂等补 ACK，不再刷“邀请被拒绝”
            var existing = sessionOf(from);
            if (existing.inviteAccepted && existing.inviteNonce === r.nonce) {
              return sendInviteAck(from, vc, r).then(function () { return true; });
            }
            // 同一链接分享给多位宾客：按令牌内 maxUses 对不同 peer 计数
            var maxUses = cs.maxUses || 1;
            var used = 0;
            for (var k in sessions) {
              if (sessions[k].inviteAccepted && sessions[k].inviteNonce === r.nonce) used++;
            }
            if (used >= maxUses) {
              emit(opts, 'invite-rejected', {
                peerId: from,
                reason: '邀请链接已达最大使用次数（maxUses=' + maxUses + '），请联系房主重新生成'
              });
              return false;
            }
            return admitInvitePeer(from, vc, r, true);
          }
          emit(opts, 'invite-rejected', { peerId: from, reason: r.reason });
          return false;
        });
      }

      function handleChallengeResponse(from, data) {
        return graph.bindPeer(data.msg, { expectPeerId: from }).then(function (r) {
          if (r.bound) {
            var s = sessionOf(from);
            s.did = r.did;
            emit(opts, 'peer-bound', { did: r.did, peerId: from });
          } else {
            emit(opts, 'challenge-failed', { peerId: from, reason: r.reason });
          }
          refreshState();
        });
      }

      function handleCredential(from, data) {
        return graph.receiveCredential(data.vc).then(function (r) {
          var info = { from: from, accepted: r.accepted, reason: r.reason || null };
          if (r.accepted) {
            var sub = data.vc.credentialSubject || {};
            info.issuer = data.vc.issuer; info.subject = sub.id; info.status = r.status;
          }
          emit(opts, 'credential-received', info);
          refreshState();
        });
      }

      function handleStatusList(from, data) {
        var bound = sessionOf(from).did;
        var direct = !!bound && data.vc && data.vc.issuer === bound; // §6.3 在线例外
        return graph.receiveStatusList(data.vc, { fromIssuerDirectly: direct }).then(function (r) {
          emit(opts, 'status-list-received', {
            from: from, accepted: r.accepted, authoritative: r.authoritative, reason: r.reason || null
          });
          refreshState();
        });
      }

      function handleReport(from, data) {
        return graph.receiveReport(data.msg).then(function (r) {
          var info = copyObj(r);
          info.from = from; info.subject = data.msg.subject;
          emit(opts, 'report-received', info);
          if (r.needsRedecision) {
            emit(opts, 'redecide-required', {
              subject: data.msg.subject,
              advisoryCount: r.advisoryCount,
              note: r.note,
              choices: ['revoke', 'redecide', 'hold'] // 吊销 / 续签 / 暂缓（§10.3）
            });
          }
          refreshState();
        });
      }

      adapter.on('join', function (peerId) {
        var s = sessionOf(peerId);
        emit(opts, 'peer-joined', { peerId: peerId });
        // §13：连接建立即发挑战（不等待邀请出示）；直连公共房间也能完成
        // DID↔peerId 绑定，安全码 / 背书 / 互认在无邀请场景同样可用。
        sendChallenge(peerId);
        refreshState();
      });
      adapter.on('leave', function (peerId) {
        if (sessions[peerId]) {
          var did = sessions[peerId].did;
          delete sessions[peerId]; // INV-5：断线重连需重新挑战应答
          emit(opts, 'peer-left', { peerId: peerId, did: did || null });
        }
        refreshState();
      });
      adapter.on('message', function (ev) {
        var from = ev && ev.from, data = ev && ev.data;
        if (!data || data.v !== VERSION || typeof data.t !== 'string') return;
        try {
          switch (data.t) {
            case WIRE.INVITE: handleInvitePresentation(from, data); break;
            case WIRE.CHALLENGE_RESPONSE: handleChallengeResponse(from, data); break;
            case WIRE.CREDENTIAL: handleCredential(from, data); break;
            case WIRE.STATUS_LIST: handleStatusList(from, data); break;
            case WIRE.REPORT: handleReport(from, data); break;
          }
        } catch (e) {
          emit(opts, 'error', { where: 'message:' + data.t, error: toErrText(e) });
        }
      });

      // ── 状态快照（onState 推送同款）──
      function evaluateWithCaps(did) {
        return graph.evaluate(did).then(function (ev) {
          var out = copyObj(ev);
          out.capabilities = T.capabilitiesFor(ev.tier, ev.level);
          return out;
        });
      }

      function state() {
        return I.fingerprint(identity.did).then(function (fp) {
          var ids = Object.keys(sessions);
          return Promise.all(ids.map(function (pid) {
            var s = sessions[pid];
            var base = {
              peerId: pid, did: s.did, inviteAccepted: s.inviteAccepted,
              verified: s.did ? !!verified[s.did] : false,
              tier: null, level: null, depth: null, advisoryCount: 0,
              reasons: [], capabilities: T.capabilitiesFor(0, null),
              fingerprint: null, safetyCode: null
            };
            if (!s.did) return Promise.resolve(base);
            return evaluateWithCaps(s.did).then(function (ev) {
              base.tier = ev.tier; base.level = ev.level; base.depth = ev.depth;
              base.advisoryCount = ev.advisoryCount;
              base.reasons = ev.reasons; base.capabilities = ev.capabilities;
              return I.fingerprint(s.did).then(function (gfp) {
                base.fingerprint = gfp;
                return graph.safetyCodeWith(s.did);
              });
            }).then(function (code) { base.safetyCode = code; return base; });
          })).then(function (peers) {
            return {
              role: 'host', version: VERSION,
              did: identity.did, fingerprint: fp, room: room,
              peers: peers
            };
          });
        });
      }

      function refreshState() {
        return state().then(function (s) {
          if (typeof opts.onState === 'function') {
            try { opts.onState(s); } catch (e) { /* UI 回调异常不中断 */ }
          }
          return s;
        });
      }

      // ── Host 动作 ──

      // 生成签名邀请（信封 + InviteCapability 令牌 + 链接 + 纯令牌文本）
      function createInvite(o) {
        o = o || {};
        var roomName = typeof o.room === 'string' && o.room ? o.room : room;
        if (!roomName) return Promise.reject(new Error('createInvite: 需要 room'));
        var site = o.site !== undefined ? String(o.site || '') : '';
        var ttlDays = o.ttlDays === undefined ? DEFAULT_INVITE_TTL_DAYS : o.ttlDays;
        var now = Date.now();
        return T.issueInvite(identity, {
          room: roomName,
          maxUses: o.maxUses === undefined ? 1 : o.maxUses,
          validFrom: now,
          validUntil: now + ttlDays * DAY_MS, // trust.js 强制 ≤ 7 天
          now: now
        }).then(function (r) {
          var payload = {
            v: VERSION, type: INVITE_TYPE,
            site: site, room: roomName, host: identity.did,
            token: r.token,
            validFrom: r.vc.validFrom, validUntil: r.vc.validUntil
          };
          if (o.intro !== undefined && o.intro !== null) payload.intro = o.intro;
          return identity.sign(payload).then(function (env) {
            var envelope = copyObj(env.payload);
            envelope.sig = env.sig;
            var encoded = T.b64urlEncode(new TextEncoder().encode(I.canonicalize(envelope)));
            var link = (site ? site : '') + '#' + INVITE_PARAM + '=' + encoded;
            return I.fingerprint(identity.did).then(function (fp) {
              var out = {
                token: r.token,          // 纯令牌文本
                tokenOnly: r.token,
                link: link,               // 邀请链接（#invite=…）
                envelope: envelope,
                site: site, room: roomName,
                hostDid: identity.did, hostFingerprint: fp,
                validFromISO: r.vc.validFrom, validUntilISO: r.vc.validUntil,
                nonce: r.vc.credentialSubject.nonce,
                maxUses: r.vc.credentialSubject.maxUses,
                intro: o.intro !== undefined ? o.intro : null,
                vc: r.vc, credentialId: r.credentialId
              };
              emit(opts, 'invite-issued', copyObj(out));
              return out;
            });
          });
        });
      }

      // 安全码带外核对完成（§4.2/§13：Tier 2 的前提）
      function confirmGuest(did) {
        return graph.markVerified(did, 'out-of-band').then(function () {
          verified[did] = true;
          emit(opts, 'verified', { did: did, method: 'out-of-band' });
          return refreshState();
        });
      }

      // 签发背书并经数据通道送达访客
      function endorseGuest(did, o) {
        o = o || {};
        return graph.issueEndorsement(did, { level: o.level, name: o.name }).then(function (r) {
          var pid = peerIdOf(did);
          if (!pid) {
            emit(opts, 'error', { where: 'endorseGuest', error: '对方不在线：凭证已入库、未送达' });
            refreshState();
            return r;
          }
          return tx.sendTo(pid, wireMsg(WIRE.CREDENTIAL, { vc: r.vc })).then(function () {
            emit(opts, 'credential-sent', { to: did, credentialId: r.credentialId });
            refreshState();
            return r;
          });
        });
      }

      function myCredentialFor(did) {
        return graph.listCredentials().then(function (recs) {
          var mine = (recs || []).filter(function (x) {
            return x.issuer === identity.did && x.subject === did;
          });
          return mine.length ? mine[mine.length - 1] : null;
        });
      }

      // 吊销（§10.3 选择 1）：BSL 翻 bit → 广播新列表（半径 1，TTL 兜底）
      function revokeGuest(did) {
        return myCredentialFor(did).then(function (rec) {
          if (!rec) throw new Error('revokeGuest: 没有签发给该访客的凭证');
          return graph.revokeCredential(rec.id).then(function (r) {
            emit(opts, 'revoked', { subject: did, revokedIndex: r.revokedIndex });
            return tx.broadcast(wireMsg(WIRE.STATUS_LIST, { vc: r.list })).then(function () {
              emit(opts, 'status-list-sent', { to: 'room' });
              return refreshState().then(function () { return r; });
            });
          });
        });
      }

      // 续签（§10.3 选择 2 redecide）：新凭证 redecided+priorReports + 旧凭证入 BSL
      function redecideGuest(did, o) {
        o = o || {};
        return graph.redecide(did, { level: o.level, name: o.name }).then(function (r) {
          var pid = peerIdOf(did);
          var sendP = pid
            ? tx.sendTo(pid, wireMsg(WIRE.CREDENTIAL, { vc: r.vc })).then(function () {
                emit(opts, 'credential-sent', { to: did, credentialId: r.credentialId });
              })
            : Promise.resolve();
          return sendP.then(function () {
            return tx.broadcast(wireMsg(WIRE.STATUS_LIST, { vc: r.statusList })).then(function () {
              emit(opts, 'redecided', { subject: did, priorReports: r.priorReports });
              emit(opts, 'status-list-sent', { to: 'room' });
              return refreshState().then(function () { return r; });
            });
          });
        });
      }

      // 暂缓（§10.3 选择 3）：保持 ADVISORY，14 天无操作走 TTL 自然路径
      function holdGuest(did) {
        emit(opts, 'held', { subject: did, note: '保持 ADVISORY；TTL 90 天自然过期（§10.3 暂缓）' });
        return refreshState();
      }

      var host = {
        role: 'host',
        identity: identity,
        graph: graph,
        adapter: adapter,
        state: state,
        createInvite: createInvite,
        confirmGuest: confirmGuest,
        endorseGuest: endorseGuest,
        revokeGuest: revokeGuest,
        redecideGuest: redecideGuest,
        holdGuest: holdGuest,
        myCredentialFor: myCredentialFor,
        safetyCodeFor: function (did) { return graph.safetyCodeWith(did); },
        evaluate: evaluateWithCaps,
        peerIdOf: peerIdOf,
        sessionByDid: sessionByDid,
        leaveRoom: function () { return Promise.resolve(adapter.leaveRoom && adapter.leaveRoom()); }
      };
      return host;
    });
  }

  // ───────────────────────── Guest（访客端）─────────────────────────

  /**
   * createOnboardingGuest({identity, graph?, storage?, adapter,
   *   onState?, onEvent?}) → Promise<Guest>
   * 流程：openInvite（信封签名 + 令牌五步验证）→ enter（进房 + 出示令牌）→
   * 自动应答站点主挑战 → confirmHost（安全码核对）→ 接收背书 / BSL / advisory。
   */
  function createOnboardingGuest(opts) {
    opts = opts || {};
    try { checkIdentity(opts.identity); checkAdapter(opts.adapter); }
    catch (e) { return Promise.reject(new Error('createOnboardingGuest: ' + toErrText(e))); }

    var identity = opts.identity;
    var adapter = opts.adapter;
    var graphP = opts.graph ? Promise.resolve(opts.graph)
      : T.createTrustGraph({ identity: identity, storage: opts.storage });

    return graphP.then(function (graph) {
      var phase = 'idle';
      var invite = null;      // 邀请描述符
      var hostDid = null;
      var hostPeerId = null;
      var hostPeerAuthenticated = false; // 经签名 INVITE_ACK 密码学确认
      var verifiedLocal = false;
      var tx = makeTransport(opts, adapter);
      // 邀请可靠出示的重试状态（见 enter()）
      var inviteAcked = false;
      var inviteRetryCount = 0;
      var inviteRetryTimer = null;

      // ── wire 消息处理 ──
      function handleChallenge(from, data) {
        // 多人 mesh 中每个客户端都内嵌 host 引擎并下发挑战；hostPeerId 只在未绑定时
        // 采用第一个挑战者（房主最先在房），之后以签名 INVITE_ACK 的绑定为权威，
        // 避免被其他宾客的内嵌 host 覆盖导致凭证/报告发错对象。
        if (!hostPeerId) hostPeerId = from;
        return T.issueChallengeResponse(identity, {
          peerId: adapter.myPeerId,
          challenge: data.challenge
        }).then(function (msg) {
          return tx.sendTo(from, wireMsg(WIRE.CHALLENGE_RESPONSE, { msg: msg })).then(function () {
            phase = 'challenge-ok';
            emit(opts, 'challenge-ok', { hostPeerId: from });
            refreshState();
          });
        });
      }

      function handleCredential(from, data) {
        return graph.receiveCredential(data.vc).then(function (r) {
          var info = { from: from, accepted: r.accepted, reason: r.reason || null };
          if (r.accepted) {
            var sub = data.vc.credentialSubject || {};
            info.issuer = data.vc.issuer; info.subject = sub.id; info.status = r.status;
          }
          emit(opts, 'credential-received', info);
          refreshState();
        });
      }

      function handleStatusList(from, data) {
        // 站点主经活跃 DataChannel 直发自己的列表 → §6.3 在线例外（权威源）
        var direct = !!hostDid && data.vc && data.vc.issuer === hostDid && from === hostPeerId;
        return graph.receiveStatusList(data.vc, { fromIssuerDirectly: direct }).then(function (r) {
          emit(opts, 'status-list-received', {
            from: from, accepted: r.accepted, authoritative: r.authoritative, reason: r.reason || null
          });
          refreshState();
        });
      }

      function handleReport(from, data) {
        return graph.receiveReport(data.msg).then(function (r) {
          var info = copyObj(r);
          info.from = from; info.subject = data.msg.subject;
          emit(opts, 'report-received', info);
          refreshState();
        });
      }

      adapter.on('leave', function (peerId) {
        if (peerId === hostPeerId) {
          emit(opts, 'host-left', { peerId: peerId });
          phase = 'joined'; // INV-5：断线重连需重新挑战应答
          refreshState();
        }
      });
      // 站点主对 INVITE 的签名 ACK：用邀请中携带的 host DID 验签，通过后把 ACK
      // 来源 peerId 绑定为权威 hostPeerId，并停止邀请重试。旧版 host 不回 ACK 时
      // 退化为“首个挑战者 + 定时/重连重试”，仍能完成入房（Tier 0/挑战绑定）。
      function handleInviteAck(from, data) {
        var ack = data.ack || {};
        var wantHost = hostDid || (invite && invite.hostDid);
        var sigOkP = wantHost
          ? I.verifyWith(wantHost, ack, data.sig).catch(function () { return false; })
          : Promise.resolve(false);
        return sigOkP.then(function (ok) {
          if (ok && ack.host === wantHost && (!ack.peerId || ack.peerId === adapter.myPeerId)) {
            hostPeerId = from;
            hostPeerAuthenticated = true;
          } else if (!hostPeerId) {
            hostPeerId = from;
          }
          inviteAcked = true;
          stopInviteRetry();
          emit(opts, 'invite-acked', { hostPeerId: from, authenticated: !!ok });
          return refreshState();
        });
      }

      adapter.on('message', function (ev) {
        var from = ev && ev.from, data = ev && ev.data;
        if (!data || data.v !== VERSION || typeof data.t !== 'string') return;
        try {
          switch (data.t) {
            case WIRE.INVITE_ACK: handleInviteAck(from, data); break;
            case WIRE.CHALLENGE: handleChallenge(from, data); break;
            case WIRE.CREDENTIAL: handleCredential(from, data); break;
            case WIRE.STATUS_LIST: handleStatusList(from, data); break;
            case WIRE.REPORT: handleReport(from, data); break;
          }
        } catch (e) {
          emit(opts, 'error', { where: 'message:' + data.t, error: toErrText(e) });
        }
      });

      // ── 状态快照 ──
      // 访客眼中的站点主：挑战应答绑定后把站点主加入根集合（§8.1 站点场景）
      function evaluateHost() {
        if (!hostDid) return Promise.resolve(null);
        var rooted = (phase === 'challenge-ok' || phase === 'verified');
        return graph.evaluate(hostDid, { extraRoots: rooted ? [hostDid] : [] }).then(function (ev) {
          var out = copyObj(ev);
          out.capabilities = T.capabilitiesFor(ev.tier, ev.level);
          return out;
        });
      }

      // 站点主签给我的背书（含 BSL 棘轮状态与 redecided/priorReports 展示）
      function myEndorsement() {
        if (!hostDid) return Promise.resolve(null);
        return graph.listCredentials().then(function (recs) {
          var mine = (recs || []).filter(function (x) {
            return x.subject === identity.did && x.issuer === hostDid;
          });
          if (!mine.length) return null;
          var rec = mine[mine.length - 1];
          return graph.getCredentialStatus(rec.id).then(function (status) {
            var en = (rec.vc.credentialSubject || {}).endorsement || {};
            return {
              issuer: rec.issuer, level: rec.level, status: status,
              validFromISO: rec.validFrom, validUntilISO: rec.validUntil,
              redecided: !!en.redecided, priorReports: en.priorReports || 0
            };
          });
        });
      }

      function advisoryAboutHost() {
        return graph.listReports().then(function (rows) {
          var n = 0;
          (rows || []).forEach(function (x) {
            if (x.subject === hostDid && x.credible) n++;
          });
          return n;
        });
      }

      function state() {
        return I.fingerprint(identity.did).then(function (fp) {
          var hostFpP = hostDid ? I.fingerprint(hostDid) : Promise.resolve(null);
          var safetyP = hostDid ? graph.safetyCodeWith(hostDid) : Promise.resolve(null);
          return Promise.all([hostFpP, safetyP, evaluateHost(), myEndorsement(), advisoryAboutHost()])
            .then(function (results) {
              return {
                role: 'guest', version: VERSION,
                did: identity.did, fingerprint: fp,
                phase: phase,
                invite: invite ? {
                  site: invite.site, room: invite.room, hostDid: invite.hostDid,
                  validFromISO: invite.validFromISO, validUntilISO: invite.validUntilISO,
                  nonce: invite.nonce, maxUses: invite.maxUses, intro: invite.intro
                } : null,
                hostDid: hostDid, hostFingerprint: results[0],
                hostPeerId: hostPeerId, hostPeerAuthenticated: hostPeerAuthenticated,
                safetyCode: results[1],
                verified: verifiedLocal,
                hostView: results[2],
                endorsement: results[3],
                advisoryCountAboutHost: results[4]
              };
            });
        });
      }

      function refreshState() {
        return state().then(function (s) {
          if (typeof opts.onState === 'function') {
            try { opts.onState(s); } catch (e) { /* UI 回调异常不中断 */ }
          }
          return s;
        });
      }

      // ── Guest 动作 ──

      // 打开邀请：信封签名 → 令牌五步验证 → 描述符（site/room/host/有效期/intro）
      function openInvite(input) {
        var value = inviteValueOf(input);
        if (!value) return Promise.reject(new Error('openInvite: 未找到邀请内容（#invite=… 链接或纯令牌文本）'));
        var split;
        try { split = splitInvitePayload(value); }
        catch (e) { return Promise.reject(new Error('openInvite: ' + toErrText(e))); }
        var envP = split.envelope ? verifyEnvelope(split.envelope) : Promise.resolve(null);
        return envP.then(function (env) {
          var vc = T.parseInviteToken(split.token);
          if (!vc) throw new Error('邀请令牌无法解析（payload.sig 两段 base64url）');
          if (env && vc.issuer !== env.host) throw new Error('信封 host 与令牌 issuer 不一致');
          if (env && env.room && env.room !== vc.credentialSubject.room) {
            throw new Error('信封 room 与令牌 room 不一致');
          }
          return T.verifyInvite(vc).then(function (r) {
            if (!r.valid) throw new Error('邀请令牌验证失败：' + r.reason);
            var desc = {
              site: env ? env.site : null,
              room: r.room, hostDid: vc.issuer,
              validFromISO: vc.validFrom, validUntilISO: vc.validUntil,
              nonce: r.nonce, maxUses: r.maxUses,
              intro: (env && env.intro !== undefined) ? env.intro : null,
              token: split.token, envelope: env, vc: vc
            };
            return I.fingerprint(vc.issuer).then(function (fp) {
              desc.hostFingerprint = fp;
              invite = desc; hostDid = vc.issuer;
              // 挑战可能在 openInvite 的异步验签期间已经完成（消息先到），
              // 此时不能把 phase 从 challenge-ok 拉回 invited。
              if (phase === 'idle') phase = 'invited';
              emit(opts, 'invite-opened', copyObj(desc));
              return refreshState().then(function () { return desc; });
            });
          });
        }).catch(function (e) {
          emit(opts, 'error', { where: 'openInvite', error: toErrText(e) });
          throw e;
        });
      }

      // ── 邀请可靠出示 ──
      // Trystero action.send 不会为尚未建立的 peer 连接排队：首次进入时 P2P 连接往往
      // 还没建立（实测公共 broker/复杂 NAT 下需 10~20 秒），一次性广播会永久丢失，
      // 房主侧表现为“没有收到邀请、看不到受邀状态”。策略：进入即发 + 每个新 peer
      // 连接时立即重发 + 定时重试，直到收到站点主签名 INVITE_ACK 或达到上限。
      var INVITE_RETRY_MS = 2000;
      var INVITE_MAX_RETRIES = 30; // 最长约 60s，覆盖慢打洞与 broker 抖动
      function stopInviteRetry() {
        if (inviteRetryTimer) { clearTimeout(inviteRetryTimer); inviteRetryTimer = null; }
      }
      function sendInvitePresentation() {
        if (!invite || inviteAcked) return Promise.resolve();
        return tx.broadcast(wireMsg(WIRE.INVITE, { invite: invite.token }));
      }
      function scheduleInviteRetry() {
        stopInviteRetry();
        if (inviteAcked || inviteRetryCount >= INVITE_MAX_RETRIES) return;
        inviteRetryTimer = setTimeout(function () {
          inviteRetryTimer = null;
          if (inviteAcked) return;
          inviteRetryCount++;
          sendInvitePresentation().then(function () { scheduleInviteRetry(); });
        }, INVITE_RETRY_MS);
      }

      // 进入房间并出示令牌（nonce 一次性消费在站点侧，§12）
      function enter() {
        if (!invite) return Promise.reject(new Error('enter: 请先 openInvite'));
        return Promise.resolve(adapter.joinRoom(invite.room)).then(function () {
          // 挑战应答可能在 joinRoom 等待期间已经完成（传输层事件早于本回调），
          // 状态只能沿 invited→joined→challenge-ok→verified 前进，不能回退覆盖。
          if (phase !== 'challenge-ok' && phase !== 'verified') phase = 'joined';
          emit(opts, 'entered-room', { room: invite.room, peerId: adapter.myPeerId });
          // 新传输连接（很可能就是站点主）出现时立即重发；adapter 注册 join 监听会
          // 对 knownPeers 重放，已在线的房主也会立刻再收到一次（host 侧幂等）。
          adapter.on('join', function () {
            if (!inviteAcked) sendInvitePresentation();
          });
          inviteAcked = false;
          inviteRetryCount = 0;
          return sendInvitePresentation().then(function () {
            scheduleInviteRetry();
            return refreshState();
          });
        });
      }

      function confirmHost() {
        if (!hostDid) return Promise.reject(new Error('confirmHost: 尚未打开邀请'));
        return graph.markVerified(hostDid, 'out-of-band').then(function () {
          verifiedLocal = true;
          phase = 'verified';
          emit(opts, 'verified', { did: hostDid, method: 'out-of-band' });
          return refreshState();
        });
      }

      // 回签站点主（互认路径：双方各持对方有效 PeerEndorsement，§8.1）
      function endorseHost(o) {
        o = o || {};
        if (!hostDid || !hostPeerId) {
          return Promise.reject(new Error('endorseHost: 需先进入房间并完成挑战应答'));
        }
        return graph.issueEndorsement(hostDid, { level: o.level, name: o.name }).then(function (r) {
          return tx.sendTo(hostPeerId, wireMsg(WIRE.CREDENTIAL, { vc: r.vc })).then(function () {
            emit(opts, 'credential-sent', { to: hostDid, credentialId: r.credentialId });
            return refreshState().then(function () { return r; });
          });
        });
      }

      // 出示其他凭证给站点主（R1：访客携带别站背书前来）
      function presentCredential(vc) {
        if (!hostPeerId) return Promise.reject(new Error('presentCredential: 尚未进入房间'));
        return tx.sendTo(hostPeerId, wireMsg(WIRE.CREDENTIAL, { vc: vc })).then(function () {
          emit(opts, 'credential-sent', { to: hostDid, credentialId: null, presented: true });
        });
      }

      var guest = {
        role: 'guest',
        identity: identity,
        graph: graph,
        adapter: adapter,
        state: state,
        openInvite: openInvite,
        enter: enter,
        confirmHost: confirmHost,
        endorseHost: endorseHost,
        presentCredential: presentCredential,
        evaluateHost: evaluateHost,
        safetyCodeForHost: function () { return graph.safetyCodeWith(hostDid); },
        leaveRoom: function () { return Promise.resolve(adapter.leaveRoom && adapter.leaveRoom()); }
      };
      return guest;
    });
  }

  // ───────────────────────── 导出（UMD）─────────────────────────

  var api = {
    VERSION: VERSION,
    INVITE_PARAM: INVITE_PARAM,
    WIRE: WIRE,
    PHASES: PHASES,
    DEFAULT_INVITE_TTL_DAYS: DEFAULT_INVITE_TTL_DAYS,
    inviteValueOf: inviteValueOf,
    inviteLinkFromToken: inviteLinkFromToken,
    createOnboardingHost: createOnboardingHost,
    createOnboardingGuest: createOnboardingGuest
  };

  if (typeof module === 'object' && module.exports) module.exports = api; // Node
  root.OnefileOnboarding = api;                                          // 浏览器全局

})(typeof globalThis !== 'undefined' ? globalThis : this);
