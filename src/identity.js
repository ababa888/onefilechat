/*!
 * onefilechat · src/identity.js
 * 去中心化身份与签名基础模块（零依赖，浏览器 / Node 18+ 通用）
 * 对齐 docs/trust-protocol.md（设计文档 v2）
 * ----------------------------------------------------------------------------
 * 职责：只提供与具体证书业务无关的密码学原语与验证入口，保持 schema 中立。
 * 凭证类型语义（PeerEndorsement / InviteCapability / report 的字段含义）、
 * BSL 状态机与棘轮、seenIds 防重放缓存、tier 判定均由上层 trust.js 实现
 * （协议 §18 行为变更清单）。
 *
 * ── v1 → v2 破坏性变化（trust.js 同步改造对照）─────────────────────
 *  1. DID 编码：自定义 did:p2p:/did:p2pe: → W3C did:key（multibase base58btc）：
 *     Ed25519: "did:key:z" + base58btc( 0xED 0x01 ‖ 32字节公钥 )
 *     P-256  : "did:key:z" + base58btc( 0x80 0x24 ‖ 33字节压缩点 )   // 降级变体
 *     parseDid() 返回 {alg, publicHex}；旧前缀一律解析失败。
 *     ⚠ 旧版持久化身份记录（did:p2p:）loadIdentity 时直接报错：did:key 与
 *     公钥终生绑定，v1 身份无法迁移，只能重新生成（协议 §4.1 已声明）。
 *  2. 签名套件：v1 裸 Ed25519(canonical) → Data Integrity cryptosuite：
 *     Ed25519: `eddsa-jcs-2020`  = Ed25519( SHA-256( JCS(payload) ) )
 *              —— SHA-256 prehash 是套件的一部分，裸签名在标准验证下必失败
 *              （协议 NEG-2 向量，防 v1 流程混用）。
 *     P-256  : `ecdsa-jcs-2019` 同构流程 = ECDSA-P256/SHA-256 签 SHA-256(canonical)。
 *              实现注记：WebCrypto 的 ECDSA sign(key, data) 内部即做 SHA-256，
 *              故本模块对 P-256 直接签 canonical 字节，数学上等价于签 prehash
 *              digest（Ed25519 是 PureEdDSA 签消息本身，必须手动 prehash）。
 *     signWith()/verifyWith() 与身份信封 sign()/verify() 均已切换到套件语义。
 *  3. 指纹口径不变：hex(SHA-256(公钥原始字节))[0..8)（8 hex，协议 §4.2）。
 *     P-256 下公钥字节 = 33 字节压缩点。
 *  4. 新增验证入口：
 *     - verifyCredential(vc, {now})：Data Integrity 凭证验证（协议 §5.3 步骤 1-4：
 *       结构 / 时间窗(接收方时钟, ±300s) / DID↔verificationMethod 一致 / 套件验签）。
 *       BSL 吊销查询（步骤 5）不在本模块——返回的 credentialStatus 供上层处理。
 *     - id.signCredential(claimset)：生成 {...claimset, proof} 传输态凭证。
 *     - credentialId(claimset)：= SHA-256(JCS) 全哈希（协议 §18 凭证标识口径）。
 *  5. 新增 safetyCode(didA, didB)：pairwise 安全码（协议 §4.2/TV-SC），
 *     双方排序拼接哈希 → 12 位十进制显示码（显示辅助，非密码学边界）。
 *
 * ── canonical JSON（JCS, RFC 8785）──────────────────────────────────────
 *   canonicalize(value)：键按 UTF-16 码元升序、无空白、JSON 字符串转义、
 *   ECMAScript 最短往返数字、数组保序。与协议 §19.10 Node 版 ser() 逐字节一致，
 *   以 TV1 canonical 字符串为 golden 断言。仅接受纯 JSON 值；
 *   undefined/function/symbol/bigint/Date/Map/循环引用一律抛错。
 *
 * ── 签名信封（通用结构，schema 中立，供非 VC 消息使用）───────────────
 *   { payload, sig(hex), signer(DID), keyId(DID) }
 *   report/challenge/rotate 等消息 = canonical(整个对象) + 附带 sig（TV3/TV6），
 *   用 signWith/verifyWith；VC 凭证 = claimset + proof，用 signCredential/
 *   verifyCredential。两种形态的签名/验证流程完全一致（同一 cryptosuite）。
 *
 * ── 私钥可导出与不可导出的取舍（协议 §4/F6）────────────────────────────
 *   createIdentity({extractable:false})（默认）：私钥不可导出，XSS 拿不走私钥
 *   本体（签名预言机风险由上层"仅接受 UI 手势发起的固定模板"缓解，协议 F6）。
 *   {extractable:true}：可导出 JWK 备份迁移，但任何 JS 都能导出。
 *   身份丢失风险（协议 §4 保留）：身份在 IndexedDB，清数据/换浏览器 = 身份
 *   消失，无账户找回；恢复只能靠重新互认或导入备份 JWK。
 *
 * ── 密钥轮换（协议 §14.4）──────────────────────────────────────────────
 *   did:key 无轮换语义（DID 与公钥终生绑定）：id.rotate() = 换新 DID + 旧 DID
 *   入 keychain 历史；旧凭证不迁移（issuer 需重签，防"密钥被偷者继承信任"）。
 *   rotate 声明（用旧私钥签）的生成与发布由上层 trust.js 负责。
 *
 * ── 运行环境要求 ──────────────────────────────────────────────────────
 *   crypto.subtle 仅安全上下文：https、http://localhost / 127.0.0.1、file://。
 *   Ed25519 需 Chrome/Edge 113+、Safari 17+、Firefox 129+；不支持时本模块
 *   不静默降级——createIdentity() 默认 Ed25519 抛错并说明，调用方需显式
 *   {alg:'P-256'} 接受 did:key P-256 变体 + ecdsa-jcs-2019（协议 §4.1/F9）。
 *   持久化默认 IndexedDB（onetimechat-trust / keys，§4）；Node 注入 memoryStorage()。
 *
 * ── API 一览（UMD：浏览器全局 OnefileIdentity / Node require）──────────────
 *   编解码
 *     b58Encode(bytes) / b58Decode(str)          // base58btc
 *     canonicalize(value) -> string              // JCS (RFC 8785)
 *     sha256Hex(str) -> hex
 *   DID 与指纹
 *     didFromPublicKey(keyOrHex, alg?) -> "did:key:z…"
 *     parseDid(did) -> {alg, publicHex} | null
 *     fingerprint(keyOrHexOrDid, alg?) -> "8 hex" // §4.2
 *     safetyCode(didA, didB) -> "xxx xxx xxx xxx"// §4.2 pairwise
 *   密钥原语（v2 套件语义）
 *     generateKeyPair({alg, extractable}) -> {privateKey, publicKey}
 *     exportPublicHex(key) -> hex     // Ed25519:32B / P-256:33B 压缩点
 *     importPublicHex(hex, alg?) -> CryptoKey
 *     exportPrivateJwk(key) / importPrivateJwk(jwk, {extractable})
 *     signWith(privateKey, payload) -> hex        // eddsa-jcs-2020 流程
 *     verifyWith(pubKeyOrHexOrDid, payload, sigHex) -> boolean
 *   凭证入口（Data Integrity）
 *     credentialId(claimset) -> hex              // SHA-256(JCS) 全哈希
 *     verifyCredential(vc, {now}) -> {valid, reason?, credentialId?}
 *   身份管理
 *     createIdentity({id, alg, extractable, storage, overwrite}) -> Identity
 *     loadIdentity(id, {storage}) -> Identity | null
 *     deleteIdentity(id, {storage}) / listIdentities({storage})
 *     memoryStorage()
 *   Identity 实例
 *     id.id / id.did / id.keyId / id.fingerprint / id.alg / id.extractable
 *     id.sign(payload, {signer}) -> envelope          // 通用信封
 *     id.signCredential(claimset, {created}) -> vc    // {...claimset, proof}
 *     id.verify(envelope, {keyring}) -> {valid, reason?}
 *     id.rotate() -> {did, previousDid}
 *     id.lookupKey(did) / id.keyHistory() / id.exportPrivateKey() / id.destroy()
 */
(function (root) {
  'use strict';

  var DEFAULT_ALGORITHM = 'Ed25519';
  var DID_SCHEME = 'did:key:';      // DID 方案前缀（verificationMethod fragment 由此截取）
  var DID_PREFIX = DID_SCHEME + 'z'; // 多重编码 z = base58btc
  var DB_NAME = 'onetimechat-trust';
  var DB_VERSION = 1;
  var STORE = 'keys';

  // ───────────────────────── 基础工具 ─────────────────────────

  function subtle() {
    var c = root.crypto || (typeof globalThis !== 'undefined' && globalThis.crypto);
    if (!c || !c.subtle) {
      throw new Error(
        'WebCrypto (crypto.subtle) 不可用。安全上下文才能使用：' +
        '请通过 https、http://localhost / http://127.0.0.1，或直接以 file:// 打开页面。' +
        '局域网裸 http 地址（如 http://192.168.x.x）不是安全上下文，crypto.subtle 为 undefined。'
      );
    }
    return c.subtle;
  }

  function utf8(str) { return new TextEncoder().encode(str); }

  function bytesToHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function hexToBytes(hex) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) {
      throw new Error('hexToBytes: 非法 hex 字符串');
    }
    var bytes = new Uint8Array(hex.length / 2);
    for (var i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  function isCryptoKey(k) {
    return !!k && typeof k === 'object' &&
      (k.type === 'public' || k.type === 'private' || k.type === 'secret') &&
      !!k.algorithm && typeof k.extractable === 'boolean';
  }

  // ───────────────────────── base58btc ─────────────────────────

  var B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

  function b58Encode(bytes) {
    var n = BigInt('0x' + (bytes.length ? bytesToHex(bytes) : '0'));
    var s = '';
    while (n > 0n) {
      s = B58[Number(n % 58n)] + s;
      n /= 58n;
    }
    var z = 0;
    for (var i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) z++; else break;
    }
    return '1'.repeat(z) + s;
  }

  function b58Decode(str) {
    if (typeof str !== 'string' || str === '') throw new Error('b58Decode: 空字符串');
    var n = 0n;
    for (var i = 0; i < str.length; i++) {
      var idx = B58.indexOf(str[i]);
      if (idx < 0) throw new Error('b58Decode: 非法 base58 字符 "' + str[i] + '"');
      n = n * 58n + BigInt(idx);
    }
    var hex = n.toString(16);
    if (hex.length % 2 === 1) hex = '0' + hex;
    var body = hexToBytes(hex === '' ? '00' : hex);
    var zeros = 0;
    for (var j = 0; j < str.length; j++) {
      if (str[j] === '1') zeros++; else break;
    }
    if (zeros === 0) return body;
    var out = new Uint8Array(zeros + body.length);
    out.set(body, zeros);
    return out;
  }

  // ───────────────────────── 算法实现 ─────────────────────────

  // P-256 参数（公钥压缩/解压，BigInt 运算）
  var P256 = {
    p: 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn,
    b: 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn
  };

  function compressP256(raw65) {
    var out = new Uint8Array(33);
    out[0] = (raw65[64] & 1) === 1 ? 0x03 : 0x02;
    out.set(raw65.subarray(1, 33), 1);
    return out;
  }

  function decompressP256(comp33) {
    var x = 0n;
    for (var i = 1; i < 33; i++) x = (x << 8n) | BigInt(comp33[i]);
    if (x >= P256.p) throw new Error('decompressP256: x 超出素域范围');
    var rhs = (x * x * x - 3n * x + P256.b) % P256.p;
    if (rhs < 0n) rhs += P256.p;
    var y0 = modPow(rhs, (P256.p + 1n) / 4n, P256.p);
    if ((y0 * y0) % P256.p !== rhs) throw new Error('decompressP256: 点不在曲线上');
    var wantOdd = comp33[0] === 0x03;
    var y = ((y0 & 1n) === 1n) === wantOdd ? y0 : P256.p - y0;
    var out = new Uint8Array(65);
    out[0] = 0x04;
    var xb = x.toString(16).padStart(64, '0');
    var yb = y.toString(16).padStart(64, '0');
    for (var j = 0; j < 32; j++) {
      out[1 + j] = parseInt(xb.substr(j * 2, 2), 16);
      out[33 + j] = parseInt(yb.substr(j * 2, 2), 16);
    }
    return out;
  }

  function modPow(base, exp, mod) {
    var result = 1n;
    base %= mod;
    while (exp > 0n) {
      if (exp & 1n) result = (result * base) % mod;
      base = (base * base) % mod;
      exp >>= 1n;
    }
    return result;
  }

  // 统一算法适配层。prehash：套件是否要求先 SHA-256 再签。
  // Ed25519(eddsa-jcs-2020)=true；P-256(ecdsa-jcs-2019)=false（WebCrypto
  // ECDSA 内部 SHA-256，直接签 canonical 字节即等价于签其 SHA-256 digest）。
  var ALGS = {
    'Ed25519': {
      suite: 'eddsa-jcs-2020',
      codecPrefix: [0xed, 0x01],          // multicodec ed25519-pub
      pubkeyLen: 32,
      prehash: true,
      generate: function (extractable) {
        return subtle().generateKey('Ed25519', extractable, ['sign', 'verify']);
      },
      signParams: function () { return 'Ed25519'; },
      exportPublicHex: function (key) {
        return subtle().exportKey('raw', key).then(function (buf) {
          return bytesToHex(new Uint8Array(buf));
        });
      },
      importPublicHex: function (hex) {
        return subtle().importKey('raw', hexToBytes(hex), 'Ed25519', true, ['verify']);
      },
      importPrivateJwk: function (jwk, extractable) {
        return subtle().importKey('jwk', jwk, 'Ed25519', extractable, ['sign']);
      },
      isPrivateJwk: function (jwk) {
        return jwk && jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && typeof jwk.d === 'string';
      }
    },
    'P-256': {
      suite: 'ecdsa-jcs-2019',
      codecPrefix: [0x80, 0x24],          // multicodec p256-pub (varint 0x1200)
      pubkeyLen: 33,                      // 压缩点
      prehash: false,
      generate: function (extractable) {
        return subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, extractable, ['sign', 'verify']);
      },
      signParams: function () { return { name: 'ECDSA', hash: { name: 'SHA-256' } }; },
      exportPublicHex: function (key) {
        return subtle().exportKey('raw', key).then(function (buf) {
          return bytesToHex(compressP256(new Uint8Array(buf)));
        });
      },
      importPublicHex: function (hex) {
        var comp = hexToBytes(hex);
        if (comp.length !== 33) throw new Error('P-256 公钥 hex 应为 33 字节压缩点（66 hex 字符）');
        return subtle().importKey('raw', decompressP256(comp), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
      },
      importPrivateJwk: function (jwk, extractable) {
        return subtle().importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d },
          { name: 'ECDSA', namedCurve: 'P-256' }, extractable, ['sign']);
      },
      isPrivateJwk: function (jwk) {
        return jwk && jwk.kty === 'EC' && jwk.crv === 'P-256' && typeof jwk.d === 'string';
      }
    }
  };

  function algOfKey(key) {
    var name = key && key.algorithm && key.algorithm.name;
    if (name === 'Ed25519') return 'Ed25519';
    if (name === 'ECDSA') return 'P-256';
    throw new Error('不支持的密钥算法：' + name + '（本模块支持 Ed25519 / ECDSA P-256）');
  }

  // did:key 编码：multibase(base58btc) + multicodec 前缀 + 公钥字节
  function makeDid(alg, publicHex) {
    var impl = ALGS[alg];
    var bytes = new Uint8Array(impl.codecPrefix.length + impl.pubkeyLen);
    bytes.set(impl.codecPrefix, 0);
    bytes.set(hexToBytes(publicHex), impl.codecPrefix.length);
    return DID_PREFIX + b58Encode(bytes);
  }

  // ───────────────────────── 能力探测 ─────────────────────────

  var supportCache = {};
  function isAlgorithmSupported(alg) {
    alg = alg || DEFAULT_ALGORITHM;
    if (!ALGS[alg]) return Promise.reject(new Error('isAlgorithmSupported: 未知算法 ' + alg));
    if (supportCache[alg] !== undefined) return Promise.resolve(supportCache[alg]);
    return ALGS[alg].generate(false).then(function () {
      supportCache[alg] = true;
      return true;
    }).catch(function () {
      supportCache[alg] = false;
      return false;
    });
  }

  function requireAlgorithm(alg) {
    return isAlgorithmSupported(alg).then(function (ok) {
      if (ok) return alg;
      if (alg === 'Ed25519') {
        throw new Error(
          '当前环境的 WebCrypto 不支持 Ed25519（老浏览器）。' +
          '不是静默降级：请显式选择 createIdentity({alg:"P-256"}) 接受 did:key 的 ' +
          'P-256 变体（0x8024 codec，套件 ecdsa-jcs-2019），或升级浏览器' +
          '（Chrome/Edge 113+、Safari 17+、Firefox 129+）。' +
          '取舍：P-256 变体身份与 v2 全部测试向量（Ed25519）不可互换，' +
          '不宜作为站点主/信任根的长期身份（协议 §4.1 降级路径、F9）。'
        );
      }
      throw new Error('当前环境的 WebCrypto 不支持 ' + alg);
    });
  }

  // ───────────────────────── canonical JSON（JCS）─────────────────────────

  function canonicalize(value) {
    return _canon(value, new WeakSet());
  }

  function _canon(v, seen) {
    if (v === null) return 'null';
    var t = typeof v;
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return JSON.stringify(v);
    if (t === 'number') {
      if (!isFinite(v)) throw new TypeError('canonicalize: 不支持 NaN/Infinity');
      return JSON.stringify(v); // ECMAScript 最短往返表示
    }
    if (t === 'object') {
      if (seen.has(v)) throw new TypeError('canonicalize: 检测到循环引用');
      if (Array.isArray(v)) {
        seen.add(v);
        var parts = [];
        for (var i = 0; i < v.length; i++) parts.push(_canon(v[i], seen));
        seen.delete(v);
        return '[' + parts.join(',') + ']';
      }
      var proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('canonicalize: 仅支持纯 JSON 对象/数组，收到 ' +
          ((v.constructor && v.constructor.name) || '非普通对象') + '，请先转换为 JSON 值');
      }
      seen.add(v);
      var keys = Object.keys(v).sort(); // UTF-16 码元升序
      parts = [];
      for (var j = 0; j < keys.length; j++) {
        parts.push(JSON.stringify(keys[j]) + ':' + _canon(v[keys[j]], seen));
      }
      seen.delete(v);
      return '{' + parts.join(',') + '}';
    }
    throw new TypeError('canonicalize: 不支持的类型 ' + t +
      '（undefined/function/symbol/bigint 请先转换为 JSON 值）');
  }

  function sha256Hex(str) {
    return subtle().digest('SHA-256', utf8(str)).then(function (buf) {
      return bytesToHex(new Uint8Array(buf));
    });
  }

  // ───────────────────────── DID 与指纹 ─────────────────────────

  function publicKeyHex(input, alg) {
    if (typeof input === 'string' && /^[0-9a-fA-F]+$/.test(input) && input.length % 2 === 0) {
      return Promise.resolve(input.toLowerCase());
    }
    if (typeof input === 'string' && input.indexOf('did:') === 0) {
      var parsed = parseDid(input);
      if (!parsed) return Promise.reject(new Error('publicKeyHex: 无法解析 DID: ' + input));
      return Promise.resolve(parsed.publicHex);
    }
    if (isCryptoKey(input)) {
      if (input.type !== 'public') return Promise.reject(new Error('publicKeyHex: 需要公钥'));
      return ALGS[alg || algOfKey(input)].exportPublicHex(input);
    }
    return Promise.reject(new Error('publicKeyHex: 非法输入'));
  }

  function didFromPublicKey(input, alg) {
    return publicKeyHex(input, alg).then(function (hex) {
      var a = alg || (isCryptoKey(input) ? algOfKey(input) : guessAlgFromHex(hex));
      return makeDid(a, hex);
    });
  }

  function guessAlgFromHex(hex) {
    // Ed25519 公钥 32B(64 hex)；P-256 压缩点 33B(66 hex)
    return hex.length === 64 ? 'Ed25519' : 'P-256';
  }

  function parseDid(did) {
    if (typeof did !== 'string' || did.indexOf(DID_PREFIX) !== 0) return null;
    var bytes;
    try {
      bytes = b58Decode(did.slice(DID_PREFIX.length));
    } catch (e) {
      return null;
    }
    for (var alg in ALGS) {
      var impl = ALGS[alg];
      var pref = impl.codecPrefix;
      if (bytes.length === pref.length + impl.pubkeyLen &&
          bytes[0] === pref[0] && bytes[1] === pref[1]) {
        return { alg: alg, publicHex: bytesToHex(bytes.subarray(pref.length)) };
      }
    }
    return null;
  }

  // §4.2：指纹 = hex(SHA-256(公钥原始字节))[0..8)，8 hex（P-256 为压缩点字节）
  function fingerprint(input, alg) {
    return publicKeyHex(input, alg).then(function (hex) {
      return subtle().digest('SHA-256', hexToBytes(hex)).then(function (buf) {
        return bytesToHex(new Uint8Array(buf)).slice(0, 8);
      });
    });
  }

  // §4.2 pairwise 安全码：双方 DID 排序拼接('│') 的 SHA-256 前 8 字节
  // → mod 10^12 → 12 位十进制，每 3 位空格。双方显示同一串。
  // 显示辅助，非密码学边界（协议已声明与 Signal 规范的偏差）。
  function safetyCode(didA, didB) {
    var joined = [didA, didB].sort().join('|');
    return subtle().digest('SHA-256', utf8(joined)).then(function (buf) {
      var b = new Uint8Array(buf);
      var n = 0n;
      for (var i = 0; i < 8; i++) n = (n << 8n) | BigInt(b[i]); // readBigUInt64BE
      var digits = String(n % 1000000000000n).padStart(12, '0');
      return digits.replace(/(\d{3})(?=\d)/g, '$1 ');
    });
  }

  // ───────────────────────── 密钥原语（v2 套件）─────────────────────────

  function generateKeyPair(opts) {
    opts = opts || {};
    var alg = opts.alg || DEFAULT_ALGORITHM;
    return requireAlgorithm(alg).then(function () {
      return ALGS[alg].generate(!!opts.extractable);
    });
  }

  function importPublicHex(hex, alg) {
    return ALGS[alg || guessAlgFromHex(hex)].importPublicHex(hex);
  }

  function exportPrivateJwk(privateKey) {
    if (!isCryptoKey(privateKey) || privateKey.type !== 'private') {
      return Promise.reject(new Error('exportPrivateJwk: 需要私钥 CryptoKey'));
    }
    return subtle().exportKey('jwk', privateKey);
  }

  function importPrivateJwk(jwk, opts) {
    opts = opts || {};
    var alg = ALGS.Ed25519.isPrivateJwk(jwk) ? 'Ed25519'
      : (ALGS['P-256'].isPrivateJwk(jwk) ? 'P-256' : null);
    if (!alg) return Promise.reject(new Error('importPrivateJwk: 不是合法的 Ed25519 / EC P-256 私钥 JWK（缺少 d）'));
    return ALGS[alg].importPrivateJwk(jwk, opts.extractable !== false);
  }

  // 套件输入：prehash 算法签 SHA-256(canonical)，否则直接签 canonical 字节
  function suiteInput(impl, payload) {
    var data = utf8(canonicalize(payload));
    return impl.prehash ? subtle().digest('SHA-256', data) : Promise.resolve(data);
  }

  function signWith(privateKey, payload) {
    if (!isCryptoKey(privateKey) || privateKey.type !== 'private') {
      return Promise.reject(new Error('signWith: 需要私钥 CryptoKey'));
    }
    var impl = ALGS[algOfKey(privateKey)];
    return suiteInput(impl, payload).then(function (input) {
      return subtle().sign(impl.signParams(), privateKey, input);
    }).then(function (sig) {
      return bytesToHex(new Uint8Array(sig));
    });
  }

  // pub：CryptoKey / 公钥 hex / DID 字符串
  function verifyWith(pub, payload, sigHex) {
    var keyPromise;
    if (isCryptoKey(pub)) {
      keyPromise = Promise.resolve(pub);
    } else if (typeof pub === 'string') {
      var parsed = parseDid(pub);
      var hex = parsed ? parsed.publicHex : pub.toLowerCase();
      keyPromise = importPublicHex(hex, parsed ? parsed.alg : undefined);
    } else {
      return Promise.reject(new Error('verifyWith: 公钥需为 CryptoKey、hex 或 DID 字符串'));
    }
    return keyPromise.then(function (key) {
      var impl = ALGS[algOfKey(key)];
      return suiteInput(impl, payload).then(function (input) {
        return subtle().verify(impl.signParams(), key, hexToBytes(sigHex), input);
      });
    });
  }

  // ───────────────────────── Data Integrity 凭证入口 ─────────────────────────

  // 凭证标识 = SHA-256(JCS(claimset)) 全哈希（协议 §18）
  function credentialId(claimset) {
    return sha256Hex(canonicalize(claimset));
  }

  function invalid(reason) { return { valid: false, reason: reason }; }

  function parseRfc3339(s) {
    var t = (typeof s === 'string') ? Date.parse(s) : NaN;
    return isNaN(t) ? null : t;
  }

  // §5.3 步骤 1-4：结构 → 时间窗(接收方时钟, validFrom 容忍 300s) →
  // DID↔verificationMethod 一致 → cryptosuite 验签。
  // 步骤 5（BSL 吊销查询）由上层 trust.js 执行（凭证的 credentialStatus 字段照常可读）。
  function verifyCredential(vc, opts) {
    opts = opts || {};
    if (!vc || typeof vc !== 'object') return Promise.resolve(invalid('凭证必须是对象'));
    if (!vc.proof || typeof vc.proof !== 'object') {
      return Promise.resolve(invalid('缺少 proof（传输态 = claimset + proof）'));
    }
    var typeOk = Array.isArray(vc.type) ? vc.type.indexOf('VerifiableCredential') >= 0
      : vc.type === 'VerifiableCredential';
    if (!typeOk) return Promise.resolve(invalid('type 必须包含 VerifiableCredential'));
    var issuer = vc.issuer;
    var parsed = parseDid(issuer);
    if (!parsed) return Promise.resolve(invalid('issuer 不是合法的 did:key: ' + issuer));

    var proof = vc.proof;
    if (proof.type !== 'DataIntegrityProof') {
      return Promise.resolve(invalid('proof.type 应为 DataIntegrityProof'));
    }
    var expectedSuite = ALGS[parsed.alg].suite;
    if (proof.cryptosuite !== expectedSuite) {
      return Promise.resolve(invalid('proof.cryptosuite=' + proof.cryptosuite +
        ' 与 issuer 公钥算法要求的 ' + expectedSuite + ' 不匹配'));
    }
    if (proof.proofPurpose !== 'assertionMethod') {
      return Promise.resolve(invalid('proof.proofPurpose 应为 assertionMethod'));
    }
    if (typeof proof.proofValue !== 'string') {
      return Promise.resolve(invalid('缺少 proof.proofValue'));
    }
    // verificationMethod：主体必须等于 issuer，fragment = DID 的 key 部分
    var vm = proof.verificationMethod;
    if (typeof vm !== 'string' || vm.indexOf(issuer + '#') !== 0) {
      return Promise.resolve(invalid('verificationMethod 必须以 issuer DID 开头并带 #fragment'));
    }
    if (vm.slice(issuer.length + 1) !== issuer.slice(DID_SCHEME.length)) {
      return Promise.resolve(invalid('verificationMethod 的 fragment 与 DID 主体不一致'));
    }

    // 时间窗（INV-8：接收方本地时钟；可通过 opts.now 注入以便测试）
    var now = (typeof opts.now === 'number') ? opts.now : Date.now();
    var from = parseRfc3339(vc.validFrom);
    var until = parseRfc3339(vc.validUntil);
    if (vc.validFrom !== undefined && from === null) {
      return Promise.resolve(invalid('validFrom 不是合法的 RFC 3339 时间'));
    }
    if (vc.validUntil !== undefined && until === null) {
      return Promise.resolve(invalid('validUntil 不是合法的 RFC 3339 时间'));
    }
    if (from !== null && now < from - 300000) {
      return Promise.resolve(invalid('凭证尚未生效（validFrom 未到，容忍 ±300s）'));
    }
    if (until !== null && now > until) {
      return Promise.resolve(invalid('凭证已过期（validUntil，按接收方本地时钟）'));
    }

    // claimset = 剔除 proof 的全部其余字段；验证只依赖 JCS 字节（INV-6）
    var claimset = {};
    for (var k in vc) {
      if (Object.prototype.hasOwnProperty.call(vc, k) && k !== 'proof') claimset[k] = vc[k];
    }
    return verifyWith(issuer, claimset, proof.proofValue).then(function (ok) {
      if (!ok) return invalid('签名校验失败：claimset 被篡改，或 proofValue/公钥不匹配');
      return credentialId(claimset).then(function (id) {
        return { valid: true, credentialId: id };
      });
    });
  }

  // ───────────────────────── 存储层 ─────────────────────────

  function defaultStorage() {
    var dbPromise = null;

    function getDb() {
      if (typeof indexedDB === 'undefined') {
        return Promise.reject(new Error(
          '此环境没有 IndexedDB（不支持的浏览器或 Node）。' +
          '可注入 OnefileIdentity.memoryStorage() 或自定义 {get,put,delete,list} 存储。'
        ));
      }
      if (!dbPromise) {
        dbPromise = new Promise(function (resolve, reject) {
          var req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = function () {
            var db = req.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error || new Error('打开 IndexedDB 失败')); };
        });
      }
      return dbPromise;
    }

    function friendlyCloneError(e) {
      if (e && e.name === 'DataCloneError') {
        return new Error(
          '此浏览器不支持把不可导出的 CryptoKey 存入 IndexedDB。' +
          '请改用 createIdentity({extractable:true})（以私钥 JWK 持久化）或升级浏览器。'
        );
      }
      return e;
    }

    return {
      get: function (id) {
        return getDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
          });
        });
      },
      put: function (record) {
        return getDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put(record);
            tx.oncomplete = function () { resolve(); };
            tx.onerror = function () { reject(tx.error); };
            tx.onabort = function () { reject(tx.error || new Error('IndexedDB 写入被中止')); };
          });
        }).catch(function (e) { throw friendlyCloneError(e); });
      },
      delete: function (id) {
        return getDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).delete(id);
            tx.oncomplete = function () { resolve(); };
            tx.onerror = function () { reject(tx.error); };
          });
        });
      },
      list: function () {
        return getDb().then(function (db) {
          return new Promise(function (resolve, reject) {
            var req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
            req.onsuccess = function () { resolve(req.result || []); };
            req.onerror = function () { reject(req.error); };
          });
        });
      }
    };
  }

  function memoryStorage() {
    var map = new Map();
    return {
      get: function (id) { return Promise.resolve(map.get(id) || null); },
      put: function (record) { map.set(record.id, record); return Promise.resolve(); },
      delete: function (id) { map.delete(id); return Promise.resolve(); },
      list: function () { return Promise.resolve(Array.from(map.values())); }
    };
  }

  function resolveStorage(opts) {
    return (opts && opts.storage) || defaultStorage();
  }

  // ───────────────────────── 身份管理 ─────────────────────────

  function makeIdentity(record, privateKey, publicKey, storage) {
    var verifyKeyCache = new Map(); // publicHex -> CryptoKey

    function cachedKeyFor(hex, alg) {
      if (!verifyKeyCache.has(hex)) {
        verifyKeyCache.set(hex, importPublicHex(hex, alg));
      }
      return verifyKeyCache.get(hex);
    }

    function save() { return storage.put(record); }

    function keyringGet(keyring, keyId) {
      if (!keyring) return null;
      var v = (typeof keyring.get === 'function' && !(keyring instanceof WeakMap))
        ? keyring.get(keyId)
        : keyring[keyId];
      if (!v) return null;
      if (isCryptoKey(v) && v.type === 'public') return { key: v };
      if (typeof v !== 'string') return null;
      var parsed = parseDid(v);
      return parsed ? { hex: parsed.publicHex, alg: parsed.alg }
        : { hex: v.toLowerCase(), alg: record.alg };
    }

    var identity = {
      id: record.id,
      alg: record.alg,
      get extractable() { return !!record.extractable; },
      get createdAt() { return record.createdAt; },
      get did() { return record.did; },
      get keyId() { return record.did; },
      get fingerprint() { return record.fingerprint; },
      get publicHex() { return record.publicHex; },
      get suite() { return ALGS[record.alg].suite; },

      // 通用信封 {payload, sig, signer, keyId}（非 VC 消息用）
      sign: function (payload, opts) {
        opts = opts || {};
        return signWith(privateKey, payload).then(function (sig) {
          return {
            payload: payload,
            sig: sig,
            signer: opts.signer !== undefined ? opts.signer : record.did,
            keyId: record.did
          };
        });
      },

      // 生成 Data Integrity 传输态凭证：{...claimset, proof}
      signCredential: function (claimset, opts) {
        opts = opts || {};
        var created = opts.created || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        return signWith(privateKey, claimset).then(function (sig) {
          var proof = {
            type: 'DataIntegrityProof',
            cryptosuite: ALGS[record.alg].suite,
            created: created,
            verificationMethod: record.did + '#' + record.did.slice(DID_SCHEME.length),
            proofPurpose: 'assertionMethod',
            proofValue: sig
          };
          var vc = {};
          for (var k in claimset) {
            if (Object.prototype.hasOwnProperty.call(claimset, k)) vc[k] = claimset[k];
          }
          vc.proof = proof;
          return vc;
        });
      },

      // 信封验证：公钥定位顺序 signer(DID) → 本身份 keychain → opts.keyring
      verify: function (envelope, opts) {
        opts = opts || {};
        if (!envelope || typeof envelope !== 'object' ||
            typeof envelope.sig !== 'string' || !('payload' in envelope)) {
          return Promise.resolve(invalid('信封格式不完整（需要 payload/sig 字段）'));
        }
        var hex = null, alg = null, externalKey = null;
        var fromSigner = typeof envelope.signer === 'string' ? parseDid(envelope.signer) : null;
        if (fromSigner) {
          hex = fromSigner.publicHex; alg = fromSigner.alg;
        } else {
          if (typeof envelope.keyId !== 'string') {
            return Promise.resolve(invalid('signer 不是 DID，且缺少 keyId，无法定位公钥'));
          }
          var found = identity.lookupKey(envelope.keyId);
          if (found) { hex = found; alg = record.alg; }
          else {
            var kr = keyringGet(opts.keyring, envelope.keyId);
            if (kr) {
              if (kr.key) externalKey = kr.key;
              else { hex = kr.hex; alg = kr.alg; }
            }
          }
          if (!hex && !externalKey) {
            return Promise.resolve(invalid('keyId=' + String(envelope.keyId).slice(0, 30) +
              '… 不在当前身份密钥链或 keyring 中'));
          }
        }
        var keyPromise = externalKey ? Promise.resolve(externalKey) : cachedKeyFor(hex, alg);
        return keyPromise.then(function (key) {
          return verifyWith(key, envelope.payload, envelope.sig);
        }).then(function (ok) {
          return ok ? { valid: true } : invalid('签名校验失败：payload 被篡改，或 sig/公钥不匹配');
        }).catch(function (e) {
          return invalid('验签过程出错：' + (e && e.message ? e.message : String(e)));
        });
      },

      // 轮换（§14.4）：did:key 无轮换语义 → 换新 DID，旧 DID 入 keychain 历史，
      // 旧私钥销毁。旧凭证不迁移（issuer 需重签）。
      rotate: function () {
        var oldDid = record.did;
        return ALGS[record.alg].generate(!!record.extractable).then(function (pair) {
          var newPrivatePromise = record.extractable
            ? exportPrivateJwk(pair.privateKey)
            : Promise.resolve(pair.privateKey);
          return Promise.all([ALGS[record.alg].exportPublicHex(pair.publicKey), newPrivatePromise])
            .then(function (r) { return { pair: pair, newPublicHex: r[0], newPrivate: r[1] }; });
        }).then(function (r) {
          var newDid = makeDid(record.alg, r.newPublicHex);
          return fingerprint(r.newPublicHex, record.alg).then(function (fp) {
            record.previous = record.previous || [];
            record.previous.push({
              did: record.did,
              publicHex: record.publicHex,
              retiredAt: new Date().toISOString()
            });
            record.did = newDid;
            record.keyId = newDid;
            record.publicHex = r.newPublicHex;
            record.fingerprint = fp;
            record.privateKey = r.newPrivate;
            record.updatedAt = new Date().toISOString();
            privateKey = r.pair.privateKey;
            publicKey = r.pair.publicKey;
            verifyKeyCache.clear();
            return save();
          });
        }).then(function () {
          return { did: record.did, previousDid: oldDid };
        });
      },

      lookupKey: function (did) {
        if (did === record.did) return record.publicHex;
        var prev = record.previous || [];
        for (var i = 0; i < prev.length; i++) {
          if (prev[i].did === did) return prev[i].publicHex;
        }
        return null;
      },

      keyHistory: function () {
        var list = [{ did: record.did, retiredAt: null, current: true }];
        var prev = record.previous || [];
        for (var i = prev.length - 1; i >= 0; i--) {
          list.push({ did: prev[i].did, retiredAt: prev[i].retiredAt, current: false });
        }
        return list;
      },

      exportPrivateKey: function () {
        if (!record.extractable) {
          return Promise.reject(new Error(
            '该身份创建时 extractable=false，私钥被浏览器标记为不可导出（防 XSS 窃取）。' +
            '备份/迁移请用 createIdentity({extractable:true})，或按协议 §4.3 由上层实现' +
            'rotate-转交流程。'
          ));
        }
        return exportPrivateJwk(privateKey);
      },

      destroy: function () { return storage.delete(record.id); }
    };
    return identity;
  }

  function createIdentity(opts) {
    opts = opts || {};
    var id = opts.id || 'identity';
    var alg = opts.alg || DEFAULT_ALGORITHM;
    var extractable = !!opts.extractable;
    var storage = resolveStorage(opts);

    return requireAlgorithm(alg).then(function () {
      return storage.get(id);
    }).then(function (existing) {
      if (existing && !opts.overwrite) {
        throw new Error('身份 "' + id + '" 已存在，请用 loadIdentity("' + id + '") 或传 {overwrite:true}');
      }
      return ALGS[alg].generate(extractable);
    }).then(function (pair) {
      return ALGS[alg].exportPublicHex(pair.publicKey).then(function (pubHex) {
        var did = makeDid(alg, pubHex);
        return fingerprint(pubHex, alg).then(function (fp) {
          var privatePromise = extractable ? exportPrivateJwk(pair.privateKey)
            : Promise.resolve(pair.privateKey);
          return privatePromise.then(function (storedPrivate) {
            var record = {
              id: id,
              version: 2, // v2 schema（did:key）
              alg: alg,
              extractable: extractable,
              createdAt: new Date().toISOString(),
              did: did,
              keyId: did,
              fingerprint: fp,
              publicHex: pubHex,
              privateKey: storedPrivate,
              previous: []
            };
            return storage.put(record).then(function () {
              return makeIdentity(record, pair.privateKey, pair.publicKey, storage);
            });
          });
        });
      });
    });
  }

  function loadIdentity(id, opts) {
    opts = opts || {};
    var identityId = typeof id === 'string' ? id : 'identity';
    var storage = resolveStorage(opts);

    return storage.get(identityId).then(function (record) {
      if (!record) return null;
      if (typeof record.did !== 'string' || record.did.indexOf('did:key:') !== 0) {
        throw new Error(
          '身份 "' + identityId + '" 是旧版（v1 did:p2p:/did:p2pe:）记录，与 v2 did:key 不兼容。' +
          'did:key 与公钥终生绑定，无法迁移编码：请 deleteIdentity("' + identityId + '") 后重新生成，' +
          '旧身份的凭证只能用旧版实现验证。'
        );
      }
      var alg = record.alg;
      if (!ALGS[alg]) throw new Error('身份 "' + identityId + '" 持久化数据损坏：未知算法 ' + alg);
      var privateKey;
      if (record.extractable) {
        privateKey = null;
      } else if (isCryptoKey(record.privateKey) && record.privateKey.type === 'private') {
        privateKey = record.privateKey;
      } else {
        throw new Error('身份 "' + identityId + '" 持久化数据损坏：私钥字段无效');
      }
      var publicKeyPromise = importPublicHex(record.publicHex, alg);
      if (record.extractable) {
        if (!ALGS[alg].isPrivateJwk(record.privateKey)) {
          throw new Error('身份 "' + identityId + '" 持久化数据损坏：私钥 JWK 无效');
        }
        return ALGS[alg].importPrivateJwk(record.privateKey, true).then(function (priv) {
          return publicKeyPromise.then(function (pub) {
            return makeIdentity(record, priv, pub, storage);
          });
        });
      }
      return publicKeyPromise.then(function (pub) {
        return makeIdentity(record, privateKey, pub, storage);
      });
    });
  }

  function deleteIdentity(id, opts) {
    return resolveStorage(opts).delete(typeof id === 'string' ? id : 'identity');
  }

  function listIdentities(opts) {
    return resolveStorage(opts).list().then(function (records) {
      return records.map(function (r) {
        return {
          id: r.id,
          did: r.did,
          alg: r.alg,
          fingerprint: r.fingerprint,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt || null,
          extractable: !!r.extractable,
          previousCount: (r.previous || []).length
        };
      });
    });
  }

  // ───────────────────────── 导出（UMD）─────────────────────────

  var api = {
    VERSION: 2,
    DEFAULT_ALGORITHM: DEFAULT_ALGORITHM,
    ALGORITHMS: ['Ed25519', 'P-256'],
    SUITES: { 'Ed25519': 'eddsa-jcs-2020', 'P-256': 'ecdsa-jcs-2019' },
    isAlgorithmSupported: isAlgorithmSupported,
    b58Encode: b58Encode,
    b58Decode: b58Decode,
    canonicalize: canonicalize,
    sha256Hex: sha256Hex,
    didFromPublicKey: didFromPublicKey,
    parseDid: parseDid,
    fingerprint: fingerprint,
    safetyCode: safetyCode,
    generateKeyPair: generateKeyPair,
    exportPublicHex: function (key) {
      return ALGS[algOfKey(key)].exportPublicHex(key);
    },
    importPublicHex: importPublicHex,
    exportPrivateJwk: exportPrivateJwk,
    importPrivateJwk: importPrivateJwk,
    signWith: signWith,
    verifyWith: verifyWith,
    credentialId: credentialId,
    verifyCredential: verifyCredential,
    createIdentity: createIdentity,
    loadIdentity: loadIdentity,
    deleteIdentity: deleteIdentity,
    listIdentities: listIdentities,
    memoryStorage: memoryStorage
  };

  if (typeof module === 'object' && module.exports) module.exports = api; // Node
  root.OnefileIdentity = api;                                          // 浏览器全局

})(typeof globalThis !== 'undefined' ? globalThis : this);
