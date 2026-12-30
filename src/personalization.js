/* ============================================================
 * onefilechat · 个人定制模块（Personalization）
 * ------------------------------------------------------------
 * 让每个人都能拥有并定制自己的单文件聊天站。
 * 纯原生 JS，无构建、无依赖；需与同目录 personalization.css 一起引入。
 * 本模块不依赖 index.html，可独立运行；主题令牌与 index.html 同名同值，
 * 后续集成时只需把 <html data-theme> / CSS 变量的所有权交给本模块。
 *
 * ── 快速接入（3 步）────────────────────────────────────────
 * 1) 在页面 <head> 引入资源：
 *      <link rel="stylesheet" href="src/personalization.css">
 *      <script src="src/personalization.js"><\/script>
 * 2) 给需要跟随定制的元素加 data-pz 标记（模块自动更新其内容）：
 *      <h1 data-pz="title"></h1>       → 站点名
 *      <p  data-pz="welcome"></p>      → 欢迎语
 *      <span data-pz="avatar"></span>  → 头像（emoji 或图片 URL，元素应为空）
 * 3) 页面加载后挂载设置面板（不挂载也可纯 API 使用）：
 *      Personalization.mountPanel();
 *
 * ── API 一览 ────────────────────────────────────────────────
 * Personalization.get()              → 当前配置（深拷贝）
 * Personalization.set(patch)         → 合并写入，立即应用 + 持久化 + 通知订阅者
 * Personalization.reset()            → 恢复默认配置
 * Personalization.apply()            → 手动把当前配置重新应用到 DOM
 * Personalization.subscribe(fn)      → 订阅配置变化，返回解绑函数
 * Personalization.exportJSON()       → 导出 JSON 字符串
 * Personalization.importJSON(str)   → 从 JSON 字符串导入（含校验），失败抛错
 * Personalization.registerTemplate(tpl) → 注册新的风格模板（见下方模板注册表）
 * Personalization.listTemplates()    → 已注册模板列表
 * Personalization.listPets()        → 宠物列表（id/label/asset）
 * Personalization.mountPanel(opts)  → 挂载设置面板，返回 {open,close,toggle}
 *     opts.petAssetBase：宠物 SVG 资源的基础路径（默认 'nanonomad-characters/'）
 *
 * ── 配置结构（localStorage key: ofc.siteConfig.v1）──────────
 * {
 *   siteName: 'One File Chat',             // 站点名（≤40 字）
 *   welcome: 'A tiny, serverless room…',   // 欢迎语（≤120 字）
 *   avatar:  '💬',                         // emoji 或 http(s)/data:image URL
 *   theme:   'auto',                       // 'light' | 'dark' | 'auto'
 *   template:'glass',                      // 风格模板 id（见注册表）
 *   pet: { enabled: true, character: 'cat' } // 桌面宠物偏好
 * }
 *
 * ── 模板注册表（可扩展）─────────────────────────────────────
 * 内置 4 套：glass（默认 · 玻璃拟态，对应 index.html 基线）、
 * paper（纸质墨色）、terminal（终端绿）、ocean（深海蓝）。
 * 注册新模板：
 *   Personalization.registerTemplate({
 *     id: 'candy', name: '糖果', description: '高饱和甜美风',
 *     swatch: ['#ff6b9d', '#c084fc', '#fdf2f8'],     // 面板里的色卡
 *     vars: {
 *       light: { '--accent': '#ec4899', ... },        // 亮色模式的 CSS 变量覆盖
 *       dark:  { '--accent': '#f472b6', ... }         // 暗色模式的覆盖
 *     }
 *   });
 *   未指定的变量自动回落到 personalization.css 里的基础令牌。
 * ============================================================ */
(function (global) {
  'use strict';

  if (global.Personalization) return; // 防止重复加载

  var STORAGE_KEY = 'ofc.siteConfig.v1';
  var VERSION = '1.0.0';
  var THEMES = ['light', 'dark', 'auto'];

  var DEFAULTS = {
    siteName: 'One File Chat',
    welcome: 'A tiny, serverless room for your people.',
    avatar: '💬',
    theme: 'auto',
    template: 'glass',
    pet: { enabled: true, character: 'cat' }
  };

  /* 宠物清单与 nanonomad-characters/registry.json 保持一致（id = 目录名） */
  var PETS = [
    { id: 'none', label: '关闭', emoji: '🚫' },
    { id: 'cat', label: '小猫', emoji: '🐱', asset: 'default/default-front.svg' },
    { id: 'dog', label: '小狗', emoji: '🐶', asset: 'dog/dog-front.svg' }
  ];

  /* ---------- 模板注册表 ---------- */
  var templates = new Map();

  function normalizeVars(map) {
    var out = {};
    if (!map) return out;
    Object.keys(map).forEach(function (k) {
      var key = k.charAt(0) === '-' ? k : '--' + k;
      var v = map[k];
      if (typeof v === 'string' || typeof v === 'number') out[key] = String(v);
    });
    return out;
  }

  function registerTemplate(entry) {
    if (!entry || typeof entry.id !== 'string' || !entry.id) return false;
    templates.set(entry.id, {
      id: entry.id,
      name: entry.name || entry.id,
      description: entry.description || '',
      swatch: Array.isArray(entry.swatch) ? entry.swatch.slice() : [],
      vars: {
        light: normalizeVars(entry.vars && entry.vars.light),
        dark: normalizeVars(entry.vars && entry.vars.dark)
      }
    });
    return true;
  }

  /* 内置模板 1：glass —— 玻璃拟态（默认，即 index.html 基线，变量全部回落基础令牌） */
  registerTemplate({
    id: 'glass',
    name: '玻璃拟态',
    description: '默认 · 毛玻璃与蓝紫渐变',
    swatch: ['#5b7cfa', '#8b5cf6', '#eef3ff'],
    vars: { light: {}, dark: {} }
  });

  /* 内置模板 2：paper —— 纸质墨色（衬线、直角、无毛玻璃） */
  registerTemplate({
    id: 'paper',
    name: '纸质墨色',
    description: '暖纸底 · 衬线体 · 墨与赭',
    swatch: ['#b45309', '#f3ecdd', '#2a2315'],
    vars: {
      light: {
        '--font': 'Georgia, "Nimbus Roman", "Songti SC", "Noto Serif SC", serif',
        '--bg': '#f3ecdd', '--bg-2': '#faf5ea',
        '--panel': 'rgba(255, 252, 242, 0.86)',
        '--panel-strong': 'rgba(255, 253, 246, 0.97)',
        '--panel-soft': 'rgba(255, 250, 238, 0.6)',
        '--bubble-me': 'linear-gradient(135deg, #b45309 0%, #d97706 100%)',
        '--bubble-me-text': '#fffaf0',
        '--bubble-them': 'rgba(255, 255, 255, 0.97)',
        '--bubble-them-text': '#2f2a1c',
        '--bubble-system': 'rgba(120, 90, 30, 0.08)',
        '--system-text': '#8a7a55',
        '--text': '#2f2a1c', '--text-soft': '#4d4430', '--muted': '#8a7a55',
        '--input-bg': 'rgba(255, 252, 242, 0.9)',
        '--border': 'rgba(90, 70, 25, 0.18)',
        '--border-strong': 'rgba(90, 70, 25, 0.34)',
        '--link': '#b45309', '--accent': '#b45309', '--accent-2': '#d97706',
        '--danger': '#b91c1c',
        '--radius': '10px', '--radius-sm': '7px', '--blur': '0px',
        '--shadow': '0 16px 44px rgba(94, 74, 32, 0.18)',
        '--shadow-soft': '0 3px 12px rgba(94, 74, 32, 0.1)',
        '--ring': '0 0 0 3px rgba(180, 83, 9, 0.22)'
      },
      dark: {
        '--font': 'Georgia, "Nimbus Roman", "Songti SC", "Noto Serif SC", serif',
        '--bg': '#1d1810', '--bg-2': '#2a2315',
        '--panel': 'rgba(40, 33, 21, 0.88)',
        '--panel-strong': 'rgba(48, 40, 26, 0.96)',
        '--panel-soft': 'rgba(255, 240, 200, 0.06)',
        '--bubble-me': 'linear-gradient(135deg, #b45309 0%, #d97706 100%)',
        '--bubble-me-text': '#fff7e6',
        '--bubble-them': 'rgba(52, 44, 28, 0.95)',
        '--bubble-them-text': '#ecdfbe',
        '--bubble-system': 'rgba(255, 240, 200, 0.08)',
        '--system-text': '#b3a37c',
        '--text': '#ecdfbe', '--text-soft': '#cfc09a', '--muted': '#a89872',
        '--input-bg': 'rgba(30, 25, 15, 0.6)',
        '--border': 'rgba(255, 240, 200, 0.14)',
        '--border-strong': 'rgba(255, 240, 200, 0.26)',
        '--link': '#e8a33d', '--accent': '#d97706', '--accent-2': '#f59e0b',
        '--danger': '#f87171',
        '--radius': '10px', '--radius-sm': '7px', '--blur': '0px',
        '--shadow': '0 20px 60px rgba(0, 0, 0, 0.55)',
        '--shadow-soft': '0 4px 16px rgba(0, 0, 0, 0.3)',
        '--ring': '0 0 0 3px rgba(217, 119, 6, 0.3)'
      }
    }
  });

  /* 内置模板 3：terminal —— 终端绿（等宽字体、直角、扫描感的暗色优先） */
  registerTemplate({
    id: 'terminal',
    name: '终端绿',
    description: '等宽字体 · 极客终端风',
    swatch: ['#22c55e', '#050f08', '#c9f5d3'],
    vars: {
      light: {
        '--font': '"Cascadia Code", Consolas, "JetBrains Mono", "Courier New", monospace',
        '--bg': '#eef2ea', '--bg-2': '#f7faf4',
        '--panel': 'rgba(247, 250, 244, 0.92)',
        '--panel-strong': 'rgba(250, 252, 249, 0.97)',
        '--panel-soft': 'rgba(240, 246, 236, 0.7)',
        '--bubble-me': 'linear-gradient(135deg, #166534 0%, #15803d 100%)',
        '--bubble-me-text': '#eafff0',
        '--bubble-them': 'rgba(255, 255, 255, 0.95)',
        '--bubble-them-text': '#1a2b1e',
        '--bubble-system': 'rgba(22, 101, 52, 0.08)',
        '--system-text': '#5c7a63',
        '--text': '#1a2b1e', '--text-soft': '#2c4232', '--muted': '#5c7a63',
        '--input-bg': 'rgba(255, 255, 255, 0.92)',
        '--border': 'rgba(26, 43, 30, 0.2)',
        '--border-strong': 'rgba(26, 43, 30, 0.38)',
        '--link': '#166534', '--accent': '#16a34a', '--accent-2': '#22c55e',
        '--danger': '#b91c1c',
        '--radius': '4px', '--radius-sm': '3px', '--blur': '0px',
        '--shadow': '0 12px 34px rgba(22, 63, 32, 0.16)',
        '--shadow-soft': '0 2px 10px rgba(22, 63, 32, 0.1)',
        '--ring': '0 0 0 3px rgba(34, 197, 94, 0.25)'
      },
      dark: {
        '--font': '"Cascadia Code", Consolas, "JetBrains Mono", "Courier New", monospace',
        '--bg': '#050f08', '--bg-2': '#0a1f0f',
        '--panel': 'rgba(7, 24, 12, 0.9)',
        '--panel-strong': 'rgba(9, 30, 15, 0.96)',
        '--panel-soft': 'rgba(74, 222, 128, 0.06)',
        '--bubble-me': 'linear-gradient(135deg, #15803d 0%, #22c55e 100%)',
        '--bubble-me-text': '#eafff3',
        '--bubble-them': 'rgba(9, 32, 16, 0.95)',
        '--bubble-them-text': '#c9f5d3',
        '--bubble-system': 'rgba(74, 222, 128, 0.08)',
        '--system-text': '#7fae8a',
        '--text': '#c9f5d3', '--text-soft': '#a3dcae', '--muted': '#7fae8a',
        '--input-bg': 'rgba(5, 15, 8, 0.6)',
        '--border': 'rgba(134, 239, 172, 0.16)',
        '--border-strong': 'rgba(134, 239, 172, 0.3)',
        '--link': '#86efac', '--accent': '#4ade80', '--accent-2': '#22d3ee',
        '--danger': '#fb7185',
        '--radius': '4px', '--radius-sm': '3px', '--blur': '0px',
        '--shadow': '0 18px 50px rgba(0, 0, 0, 0.6)',
        '--shadow-soft': '0 4px 14px rgba(0, 0, 0, 0.35)',
        '--ring': '0 0 0 3px rgba(74, 222, 128, 0.3)'
      }
    }
  });

  /* 内置模板 4：ocean —— 深海蓝（大圆角、强毛玻璃、水色渐变） */
  registerTemplate({
    id: 'ocean',
    name: '深海蓝',
    description: '大圆角 · 水色渐变 · 强毛玻璃',
    swatch: ['#38bdf8', '#2dd4bf', '#06283d'],
    vars: {
      light: {
        '--bg': '#dbeefb', '--bg-2': '#eef7ff',
        '--panel': 'rgba(255, 255, 255, 0.7)',
        '--panel-strong': 'rgba(255, 255, 255, 0.92)',
        '--panel-soft': 'rgba(255, 255, 255, 0.45)',
        '--bubble-me': 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
        '--bubble-me-text': '#f0fbff',
        '--bubble-them': 'rgba(255, 255, 255, 0.95)',
        '--bubble-them-text': '#0b2436',
        '--bubble-system': 'rgba(2, 132, 199, 0.08)',
        '--system-text': '#5b7d92',
        '--text': '#0b2436', '--text-soft': '#27465c', '--muted': '#5b7d92',
        '--input-bg': 'rgba(255, 255, 255, 0.8)',
        '--border': 'rgba(11, 36, 54, 0.14)',
        '--border-strong': 'rgba(11, 36, 54, 0.26)',
        '--link': '#0369a1', '--accent': '#0ea5e9', '--accent-2': '#2dd4bf',
        '--danger': '#e5484d',
        '--radius': '20px', '--radius-sm': '14px', '--blur': '22px',
        '--shadow': '0 24px 70px rgba(2, 48, 77, 0.2)',
        '--shadow-soft': '0 4px 18px rgba(2, 48, 77, 0.1)',
        '--ring': '0 0 0 3px rgba(14, 165, 233, 0.25)'
      },
      dark: {
        '--bg': '#06283d', '--bg-2': '#0c4a6e',
        '--panel': 'rgba(10, 40, 60, 0.72)',
        '--panel-strong': 'rgba(12, 48, 72, 0.94)',
        '--panel-soft': 'rgba(186, 230, 253, 0.05)',
        '--bubble-me': 'linear-gradient(135deg, #0284c7 0%, #22d3ee 100%)',
        '--bubble-me-text': '#f0fbff',
        '--bubble-them': 'rgba(16, 54, 80, 0.95)',
        '--bubble-them-text': '#d9ecf7',
        '--bubble-system': 'rgba(186, 230, 253, 0.08)',
        '--system-text': '#8fb8cc',
        '--text': '#d9ecf7', '--text-soft': '#b3d3e3', '--muted': '#8fb8cc',
        '--input-bg': 'rgba(6, 30, 46, 0.55)',
        '--border': 'rgba(186, 230, 253, 0.12)',
        '--border-strong': 'rgba(186, 230, 253, 0.22)',
        '--link': '#7dd3fc', '--accent': '#38bdf8', '--accent-2': '#2dd4bf',
        '--danger': '#ff7b80',
        '--radius': '20px', '--radius-sm': '14px', '--blur': '22px',
        '--shadow': '0 28px 80px rgba(0, 0, 0, 0.5)',
        '--shadow-soft': '0 4px 18px rgba(0, 0, 0, 0.28)',
        '--ring': '0 0 0 3px rgba(56, 189, 248, 0.3)'
      }
    }
  });

  /* ---------- 状态 ---------- */
  var config = load();
  var listeners = [];
  var appliedVars = [];
  var panelAPI = null;

  function load() {
    var stored = null;
    try {
      if (global.localStorage) stored = localStorage.getItem(STORAGE_KEY);
    } catch (e) { /* 隐私模式等场景直接用默认值 */ }
    var patch = {};
    if (stored) {
      try { patch = JSON.parse(stored) || {}; } catch (e) { patch = {}; }
    }
    return sanitize(patch);
  }

  function save() {
    try {
      if (global.localStorage) localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (e) { /* 写不进去就只保存在内存里 */ }
  }

  function str(v, fallback, max) {
    if (typeof v !== 'string') return fallback;
    v = v.trim();
    return v ? v.slice(0, max) : fallback;
  }

  /* 把任意来源（存储/导入/部分更新合并结果）的补丁收敛成一份完整合法配置 */
  function sanitize(patch) {
    patch = patch || {};
    var petPatch = (patch.pet && typeof patch.pet === 'object') ? patch.pet : {};
    return {
      siteName: str(patch.siteName, DEFAULTS.siteName, 40),
      welcome: str(patch.welcome, DEFAULTS.welcome, 120),
      avatar: str(patch.avatar, DEFAULTS.avatar, 200),
      theme: THEMES.indexOf(patch.theme) >= 0 ? patch.theme : DEFAULTS.theme,
      template: templates.has(patch.template) ? patch.template : DEFAULTS.template,
      pet: {
        enabled: petPatch.enabled === false ? false : true,
        character: PETS.some(function (p) { return p.id === petPatch.character; })
          ? petPatch.character : DEFAULTS.pet.character
      }
    };
  }

  /* ---------- 主题解析（light/dark/auto） ---------- */
  var mql = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)');

  function prefersDark() { return !!(mql && mql.matches); }

  function resolveMode(theme) {
    if (theme === 'light' || theme === 'dark') return theme;
    return prefersDark() ? 'dark' : 'light';
  }

  /* ---------- 应用到 DOM ---------- */
  function apply() {
    var mode = resolveMode(config.theme);
    var root = document.documentElement;
    root.setAttribute('data-theme', mode);
    root.setAttribute('data-pz-template', config.template);
    applyTemplateVars(mode);
    each('[data-pz="title"]', function (el) { el.textContent = config.siteName; });
    each('[data-pz="welcome"]', function (el) { el.textContent = config.welcome; });
    each('[data-pz="avatar"]', renderAvatar);
    if (config.siteName) document.title = config.siteName;
    return mode;
  }

  function each(sel, fn) {
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }

  function renderAvatar(el) {
    var av = config.avatar || '';
    el.textContent = '';
    el.style.backgroundImage = '';
    if (/^(https?:\/\/|data:image\/)/i.test(av)) {
      el.style.backgroundImage = 'url("' + av.replace(/"/g, '%22') + '")';
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
    } else {
      el.textContent = av || '💬';
    }
  }

  /* 把当前模板的变量覆盖写到 <html> 的内联 style 上；切换时先清空旧值 */
  function applyTemplateVars(mode) {
    var style = document.documentElement.style;
    appliedVars.forEach(function (v) { style.removeProperty(v); });
    appliedVars = [];
    var tpl = templates.get(config.template);
    if (!tpl) return;
    var vars = tpl.vars[mode] || {};
    Object.keys(vars).forEach(function (k) {
      style.setProperty(k, vars[k]);
      appliedVars.push(k);
    });
  }

  /* ---------- 读 / 写 ---------- */
  function get() {
    var c = {};
    Object.keys(DEFAULTS).forEach(function (k) { c[k] = config[k]; });
    c.pet = { enabled: config.pet.enabled, character: config.pet.character };
    return c;
  }

  function set(patch) {
    var merged = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      merged[k] = (patch && Object.prototype.hasOwnProperty.call(patch, k)) ? patch[k] : config[k];
    });
    if (patch && patch.pet && typeof patch.pet === 'object') {
      merged.pet = {
        enabled: Object.prototype.hasOwnProperty.call(patch.pet, 'enabled') ? patch.pet.enabled : config.pet.enabled,
        character: Object.prototype.hasOwnProperty.call(patch.pet, 'character') ? patch.pet.character : config.pet.character
      };
    }
    config = sanitize(merged);
    save();
    apply();
    emit();
    return get();
  }

  function reset() {
    config = sanitize({});
    save();
    apply();
    emit();
    return get();
  }

  function emit() {
    var snapshot = get();
    listeners.slice().forEach(function (fn) {
      try { fn(snapshot); } catch (e) { /* 订阅者异常不影响主流程 */ }
    });
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  /* ---------- 导入 / 导出 ---------- */
  function exportJSON() {
    return JSON.stringify({
      app: 'onefilechat',
      module: 'personalization',
      version: 1,
      exportedAt: new Date().toISOString(),
      config: get()
    }, null, 2);
  }

  function importJSON(text) {
    var data = JSON.parse(String(text).replace(/^\uFEFF/, ''));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('配置文件格式不正确');
    }
    var cfg = (data.config && typeof data.config === 'object') ? data.config : data;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw new Error('配置文件缺少 config 字段');
    }
    return set(cfg);
  }

  /* ---------- 设置面板 ---------- */
  function mountPanel(opts) {
    if (panelAPI) return panelAPI;
    opts = opts || {};
    var petBase = opts.petAssetBase || 'nanonomad-characters/';
    var mount = null;
    if (opts.mount) {
      mount = typeof opts.mount === 'string' ? document.querySelector(opts.mount) : opts.mount;
    }
    if (!mount || mount.nodeType !== 1) mount = document.body;

    var panel = document.createElement('div');
    panel.className = 'pz-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '个性化设置');
    panel.hidden = true;
    panel.innerHTML = [
      '<div class="pz-head">',
      '  <span class="pz-head-title">✨ 个人定制</span>',
      '  <button type="button" class="pz-close" aria-label="关闭设置面板">✕</button>',
      '</div>',
      '<div class="pz-body">',
      '  <section class="pz-sec">',
      '    <h3 class="pz-sec-title">站点信息</h3>',
      '    <label class="pz-label" for="pz-name">站点名称</label>',
      '    <input id="pz-name" class="pz-input" maxlength="40" autocomplete="off">',
      '    <label class="pz-label" for="pz-welcome">欢迎语</label>',
      '    <input id="pz-welcome" class="pz-input" maxlength="120" autocomplete="off">',
      '    <label class="pz-label" for="pz-avatar">头像 / 标识（emoji 或图片 URL）</label>',
      '    <div class="pz-avatar-row">',
      '      <span id="pz-avatar-preview" class="pz-avatar-orb" aria-hidden="true"></span>',
      '      <input id="pz-avatar" class="pz-input" maxlength="200" placeholder="💬 或 https://…图片地址" autocomplete="off">',
      '    </div>',
      '  </section>',
      '  <section class="pz-sec">',
      '    <h3 class="pz-sec-title">外观主题</h3>',
      '    <div class="pz-seg" role="radiogroup" aria-label="主题模式">',
      '      <button type="button" data-mode="light">☀️ 亮色</button>',
      '      <button type="button" data-mode="dark">🌙 暗色</button>',
      '      <button type="button" data-mode="auto">🌗 跟随系统</button>',
      '    </div>',
      '    <label class="pz-label">风格模板</label>',
      '    <div class="pz-tpls" id="pz-tpls"></div>',
      '  </section>',
      '  <section class="pz-sec">',
      '    <h3 class="pz-sec-title">桌面宠物</h3>',
      '    <label class="pz-switch-row">',
      '      <span>在页面上陪伴我</span>',
      '      <input type="checkbox" id="pz-pet-on" class="pz-switch">',
      '    </label>',
      '    <div class="pz-pets" id="pz-pets"></div>',
      '  </section>',
      '  <section class="pz-sec">',
      '    <h3 class="pz-sec-title">配置数据</h3>',
      '    <div class="pz-actions">',
      '      <button type="button" id="pz-export" class="pz-btn">⬇️ 导出</button>',
      '      <button type="button" id="pz-import" class="pz-btn pz-btn-ghost">⬆️ 导入</button>',
      '      <button type="button" id="pz-reset" class="pz-btn pz-btn-danger">↺️ 恢复默认</button>',
      '    </div>',
      '    <input type="file" id="pz-import-file" accept=".json,application/json" hidden>',
      '    <p class="pz-note">配置仅保存在本机 localStorage；导出 JSON 可备份、分享或迁移到其它设备。</p>',
      '    <p class="pz-msg" id="pz-msg" role="status" hidden></p>',
      '  </section>',
      '</div>'
    ].join('');

    var fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'pz-fab';
    fab.setAttribute('aria-label', '打开个性化设置');
    fab.title = '个性化设置';
    fab.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.08-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

    mount.appendChild(panel);
    mount.appendChild(fab);

    var $ = function (id) { return panel.querySelector('#' + id); };
    var elName = $('pz-name');
    var elWelcome = $('pz-welcome');
    var elAvatar = $('pz-avatar');
    var elAvatarPrev = $('pz-avatar-preview');
    var elSeg = panel.querySelector('.pz-seg');
    var elTpls = $('pz-tpls');
    var elPetOn = $('pz-pet-on');
    var elPets = $('pz-pets');
    var elMsg = $('pz-msg');

    function esc(s) {
      return String(s).replace(/[&<>"']/g, function (m) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
      });
    }

    function eachIn(root, sel, fn) {
      var list = root.querySelectorAll(sel);
      for (var i = 0; i < list.length; i++) fn(list[i]);
    }

    function buildTemplateChips() {
      elTpls.innerHTML = '';
      templates.forEach(function (tpl) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'pz-tpl';
        b.setAttribute('data-tpl', tpl.id);
        var sw = (tpl.swatch || []).map(function (c) {
          return '<i style="background:' + esc(c) + '"></i>';
        }).join('');
        b.innerHTML =
          '<span class="pz-tpl-sw">' + sw + '</span>' +
          '<span class="pz-tpl-meta"><b>' + esc(tpl.name) + '</b>' +
          '<small>' + esc(tpl.description) + '</small></span>';
        elTpls.appendChild(b);
      });
    }

    function buildPetCards() {
      elPets.innerHTML = '';
      PETS.forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'pz-pet';
        b.setAttribute('data-pet', p.id);
        var media = p.asset
          ? '<span class="pz-pet-media"><img src="' + esc(petBase + p.asset) + '" alt="' + esc(p.label) + '" loading="lazy" onerror="this.remove()"><span class="pz-pet-fallback">' + p.emoji + '</span></span>'
          : '<span class="pz-pet-media"><span class="pz-pet-fallback">' + p.emoji + '</span></span>';
        b.innerHTML = media + '<small>' + esc(p.label) + '</small>';
        elPets.appendChild(b);
      });
    }

    function renderAvatarPreview(av) {
      elAvatarPrev.textContent = '';
      elAvatarPrev.style.backgroundImage = '';
      if (/^(https?:\/\/|data:image\/)/i.test(av)) {
        elAvatarPrev.style.backgroundImage = 'url("' + String(av).replace(/"/g, '%22') + '")';
      } else {
        elAvatarPrev.textContent = av || '💬';
      }
    }

    /* 面板控件 ←→ 当前配置（正在聚焦的输入框不打扰） */
    function refreshControls() {
      var c = get();
      if (document.activeElement !== elName) elName.value = c.siteName;
      if (document.activeElement !== elWelcome) elWelcome.value = c.welcome;
      if (document.activeElement !== elAvatar) elAvatar.value = c.avatar;
      renderAvatarPreview(c.avatar);
      eachIn(elSeg, 'button[data-mode]', function (b) {
        b.classList.toggle('pz-on', b.getAttribute('data-mode') === c.theme);
      });
      eachIn(elTpls, 'button[data-tpl]', function (b) {
        b.classList.toggle('pz-on', b.getAttribute('data-tpl') === c.template);
      });
      elPetOn.checked = c.pet.enabled;
      elPets.classList.toggle('pz-pets-off', !c.pet.enabled);
      eachIn(elPets, 'button[data-pet]', function (b) {
        b.classList.toggle('pz-on', b.getAttribute('data-pet') === c.pet.character);
      });
    }

    /* 控件 → 配置（实时预览：set 会立即 apply 到整页） */
    elName.addEventListener('input', function () { set({ siteName: elName.value }); });
    elWelcome.addEventListener('input', function () { set({ welcome: elWelcome.value }); });
    elAvatar.addEventListener('input', function () { set({ avatar: elAvatar.value }); });
    elSeg.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-mode]') : null;
      if (b) set({ theme: b.getAttribute('data-mode') });
    });
    elTpls.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-tpl]') : null;
      if (b) set({ template: b.getAttribute('data-tpl') });
    });
    elPetOn.addEventListener('change', function () { set({ pet: { enabled: elPetOn.checked } }); });
    elPets.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-pet]') : null;
      if (b) set({ pet: { character: b.getAttribute('data-pet') } });
    });

    /* 导出 / 导入 / 重置 */
    var flashTimer = null;
    function flash(text, isErr) {
      elMsg.textContent = text;
      elMsg.hidden = false;
      elMsg.classList.toggle('pz-msg-err', !!isErr);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(function () { elMsg.hidden = true; }, 2600);
    }

    $('pz-export').addEventListener('click', function () {
      var blob = new Blob([exportJSON()], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'onefilechat-personalization.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      flash('已导出 JSON 文件 ✔');
    });

    $('pz-import').addEventListener('click', function () { $('pz-import-file').click(); });
    $('pz-import-file').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          importJSON(String(reader.result));
          flash('导入成功 ✔');
        } catch (err) {
          flash('导入失败：' + (err && err.message ? err.message : '未知错误'), true);
        }
      };
      reader.onerror = function () { flash('导入失败：无法读取文件', true); };
      reader.readAsText(file);
    });

    $('pz-reset').addEventListener('click', function () {
      if (global.confirm && !global.confirm('恢复默认配置？当前定制将被清除。')) return;
      reset();
      flash('已恢复默认配置 ✔');
    });

    /* 开 / 关 */
    function open() {
      refreshControls();
      panel.hidden = false;
      fab.classList.add('pz-fab-open');
      fab.setAttribute('aria-label', '关闭个性化设置');
      try { elName.focus(); } catch (e) {}
    }
    function close() {
      panel.hidden = true;
      fab.classList.remove('pz-fab-open');
      fab.setAttribute('aria-label', '打开个性化设置');
    }
    function toggle() { if (panel.hidden) open(); else close(); }

    fab.addEventListener('click', toggle);
    panel.querySelector('.pz-close').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) close();
    });

    buildTemplateChips();
    buildPetCards();
    refreshControls();
    /* 外部（导入/其它调用方）改动配置时同步面板显示 */
    subscribe(refreshControls);

    panelAPI = { open: open, close: close, toggle: toggle, panel: panel, fab: fab };
    return panelAPI;
  }

  /* ---------- 系统配色变化时跟随（auto 模式） ---------- */
  if (mql) {
    var onScheme = function () { if (config.theme === 'auto') apply(); };
    if (mql.addEventListener) mql.addEventListener('change', onScheme);
    else if (mql.addListener) mql.addListener(onScheme);
  }

  /* ---------- 对外 API ---------- */
  var Personalization = {
    version: VERSION,
    storageKey: STORAGE_KEY,
    get: get,
    set: set,
    reset: reset,
    apply: apply,
    subscribe: subscribe,
    exportJSON: exportJSON,
    importJSON: importJSON,
    registerTemplate: registerTemplate,
    listTemplates: function () {
      var arr = [];
      templates.forEach(function (t) {
        arr.push({ id: t.id, name: t.name, description: t.description, swatch: t.swatch.slice() });
      });
      return arr;
    },
    listPets: function () {
      return PETS.map(function (p) { return { id: p.id, label: p.label, asset: p.asset || null }; });
    },
    mountPanel: mountPanel
  };

  global.Personalization = Personalization;

  /* 脚本加载即应用已保存配置（尽量早，减少主题闪烁）；DOM 就绪后再补一次，覆盖后渲染的绑定元素 */
  apply();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  }
})(typeof window !== 'undefined' ? window : this);
