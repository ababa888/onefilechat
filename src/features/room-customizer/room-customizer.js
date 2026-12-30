(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RoomCustomizer = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';
  var KEY = 'ofc.roomCustomizer.v1';
  var MODULES = ['pet', 'aura', 'emoji', 'search', 'file'];
  var FALLBACKS = {
    pet: '#pet-container, #guest-pets, #guest-pets-stage, #ndp-pet-container',
    aura: '.signature-aura', emoji: '#ep-toggle, #emoji-picker-toggle, [data-emoji-picker-button]',
    search: '#chat-toolbar .mt-search, #chat-toolbar [data-message-search]',
    file: '#file-btn, #file-input'
  };
  var defaults = { title: '', subtitle: '', announcement: '', modules: { pet: true, aura: true, emoji: true, search: true, file: true }, compact: false, bannerOpen: true };
  var state = { global: clone(defaults), rooms: {} };
  var doc = null, options = {}, currentRoom = '', panel = null, button = null, slot = null, bound = false;
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function cleanEntry(value) {
    value = value && typeof value === 'object' ? value : {};
    var out = {};
    ['title', 'subtitle', 'announcement'].forEach(function (k) { if (typeof value[k] === 'string') out[k] = value[k].slice(0, k === 'announcement' ? 1000 : 120); });
    if (value.modules && typeof value.modules === 'object') {
      out.modules = {};
      MODULES.forEach(function (k) { if (typeof value.modules[k] === 'boolean') out.modules[k] = value.modules[k]; });
    }
    ['compact', 'bannerOpen'].forEach(function (k) { if (typeof value[k] === 'boolean') out[k] = value[k]; });
    return out;
  }
  function load() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(KEY), parsed = raw ? JSON.parse(raw) : {};
      state.global = Object.assign(clone(defaults), cleanEntry(parsed.global));
      state.global.modules = Object.assign({}, defaults.modules, state.global.modules || {});
      state.rooms = parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {};
      Object.keys(state.rooms).forEach(function (k) { state.rooms[k] = cleanEntry(state.rooms[k]); });
    } catch (_) { state = { global: clone(defaults), rooms: {} }; }
  }
  function save() { try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {} }
  function get(room) { var base = clone(state.global); if (room && state.rooms[room]) { var local = state.rooms[room]; Object.keys(local).forEach(function (k) { if (k === 'modules') base.modules = Object.assign(base.modules, local.modules); else base[k] = local[k]; }); } return base; }
  function selectAll(selector) { try { return doc ? Array.prototype.slice.call(doc.querySelectorAll(selector)) : []; } catch (_) { return []; } }
  function findModule(name) {
    var marked = selectAll('[data-room-module="' + name + '"]');
    return marked.length ? marked : selectAll((options.selectors && options.selectors[name]) || FALLBACKS[name] || '');
  }
  function renderBanner(cfg) {
    if (!slot) return;
    slot.textContent = '';
    if (!cfg.announcement) { slot.hidden = true; return; }
    slot.hidden = false;
    var box = doc.createElement('section'); box.className = 'rc-banner'; box.setAttribute('aria-label', options.bannerLabel || 'Room announcement');
    var text = doc.createElement('div'); text.className = 'rc-banner-text'; text.textContent = cfg.announcement;
    var close = doc.createElement('button'); close.type = 'button'; close.className = 'rc-banner-toggle'; close.textContent = cfg.bannerOpen ? 'Collapse' : 'Show'; close.setAttribute('aria-expanded', String(cfg.bannerOpen));
    close.addEventListener('click', function () { write({ bannerOpen: !get(currentRoom).bannerOpen }); });
    box.appendChild(text); box.appendChild(close); box.classList.toggle('is-collapsed', !cfg.bannerOpen); slot.appendChild(box);
  }
  function apply() {
    if (!doc) return get(currentRoom);
    var cfg = get(currentRoom);
    var titleTarget = options.titleSelector || '[data-room-title], #room-title, #room-name';
    selectAll(titleTarget).forEach(function (el) { el.textContent = cfg.title || currentRoom; });
    if (options.titleSelector === 'document.title' && cfg.title) doc.title = cfg.title;
    selectAll(options.subtitleSelector || '[data-room-subtitle], #room-subtitle').forEach(function (el) { el.textContent = cfg.subtitle || ''; });
    renderBanner(cfg);
    MODULES.forEach(function (name) { findModule(name).forEach(function (el) { el.hidden = !cfg.modules[name]; el.setAttribute('aria-hidden', String(!cfg.modules[name])); }); });
    doc.documentElement.classList.toggle('rc-compact', !!cfg.compact);
    return cfg;
  }
  function write(patch) {
    var target = currentRoom ? (state.rooms[currentRoom] || (state.rooms[currentRoom] = {})) : state.global;
    patch = cleanEntry(patch);
    Object.keys(patch).forEach(function (k) { target[k] = k === 'modules' ? Object.assign({}, target.modules || {}, patch.modules) : patch[k]; });
    save(); apply(); syncForm(); return get(currentRoom);
  }
  function reset(room) { if (room === undefined) { state = { global: clone(defaults), rooms: {} }; } else delete state.rooms[room]; save(); apply(); syncForm(); return get(currentRoom); }
  function field(label, key, type) {
    var wrap = doc.createElement('label'); wrap.className = 'rc-field'; var cap = doc.createElement('span'); cap.textContent = label; wrap.appendChild(cap);
    var input = type === 'textarea' ? doc.createElement('textarea') : doc.createElement('input');
    if (type === 'checkbox') input.type = 'checkbox'; else if (type !== 'textarea') input.type = 'text';
    input.setAttribute('data-rc-field', key); wrap.appendChild(input); return wrap;
  }
  function buildPanel() {
    if (!doc || panel) return;
    panel = doc.createElement('section'); panel.className = 'rc-panel'; panel.hidden = true; panel.setAttribute('aria-label', 'Room customization');
    var head = doc.createElement('header'); head.className = 'rc-head'; var title = doc.createElement('strong'); title.textContent = 'Room setup'; head.appendChild(title);
    var close = doc.createElement('button'); close.type = 'button'; close.textContent = 'Done'; close.addEventListener('click', function () { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); }); head.appendChild(close); panel.appendChild(head);
    var form = doc.createElement('div'); form.className = 'rc-body';
    form.appendChild(field('Display title', 'title')); form.appendChild(field('Subtitle', 'subtitle')); form.appendChild(field('Announcement / welcome', 'announcement', 'textarea'));
    var modules = doc.createElement('fieldset'); modules.className = 'rc-modules'; var legend = doc.createElement('legend'); legend.textContent = 'Modules'; modules.appendChild(legend);
    MODULES.forEach(function (name) { var f = field(name.charAt(0).toUpperCase() + name.slice(1), 'module:' + name, 'checkbox'); modules.appendChild(f); }); form.appendChild(modules);
    form.appendChild(field('Compact layout', 'compact', 'checkbox')); panel.appendChild(form);
    var resetButton = doc.createElement('button'); resetButton.type = 'button'; resetButton.className = 'rc-reset'; resetButton.textContent = 'Reset settings'; resetButton.addEventListener('click', function () { reset(currentRoom || undefined); }); panel.appendChild(resetButton);
    panel.addEventListener('input', function (event) { var el = event.target, key = el.getAttribute('data-rc-field'); if (!key) return;
      if (key.indexOf('module:') === 0) { var mods = {}; mods[key.slice(7)] = el.checked; write({ modules: mods }); }
      else if (key === 'compact') write({ compact: el.checked }); else { var patch = {}; patch[key] = el.value; write(patch); }
    });
    var mount = options.mount;
    if (typeof mount === 'string') mount = doc.querySelector(mount);
    (mount || doc.body).appendChild(panel);
  }
  function syncForm() { if (!panel) return; var cfg = get(currentRoom); Array.prototype.forEach.call(panel.querySelectorAll('[data-rc-field]'), function (el) { var key = el.getAttribute('data-rc-field'); if (key.indexOf('module:') === 0) el.checked = cfg.modules[key.slice(7)]; else if (key === 'compact') el.checked = cfg.compact; else el.value = cfg[key] || ''; }); }
  function init(opts) {
    options = opts || {}; doc = options.document || (root && root.document) || null; if (!doc) return api;
    load(); slot = typeof (options.announcementSlot || '#room-announcement-slot') === 'string' ? doc.querySelector(options.announcementSlot || '#room-announcement-slot') : options.announcementSlot;
    var anchor = typeof (options.button || '#btn-room-customizer') === 'string' ? doc.querySelector(options.button || '#btn-room-customizer') : options.button;
    if (!anchor) { anchor = doc.createElement('button'); anchor.id = 'btn-room-customizer'; anchor.type = 'button'; anchor.className = 'rc-trigger'; anchor.textContent = options.buttonLabel || 'Room setup'; (options.buttonMount || doc.querySelector('.top-more-menu') || doc.body).appendChild(anchor); }
    button = anchor; buildPanel(); button.addEventListener('click', function () { panel.hidden = !panel.hidden; button.setAttribute('aria-expanded', String(!panel.hidden)); syncForm(); });
    if (!bound) { doc.addEventListener('roomchange', function (event) { setRoom(event.detail && (event.detail.room || event.detail)); }); bound = true; }
    setRoom(options.room || currentRoom || ''); apply(); return api;
  }
  function setRoom(room) { currentRoom = room == null ? '' : String(room); apply(); syncForm(); return get(currentRoom); }
  var api = { version: '1.0.0', storageKey: KEY, init: init, get: get, set: write, setRoom: setRoom, apply: apply, reset: reset, modules: MODULES.slice() };
  return api;
});
