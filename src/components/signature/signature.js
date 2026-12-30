/* ==========================================================================
 * One File Chat · Signature Components runtime (p2p-signature)
 * --------------------------------------------------------------------------
 * Classic IIFE (no ES modules, no build step, zero dependencies) so it keeps
 * working when index.html is opened straight from disk via file://.
 *
 * Public namespace: window.Signature
 *   Signature.aura.mount(options)            -> controller
 *   Signature.bubble.enhance(element, opts)  -> bubble element
 *   Signature.bubble.observe(container,opts) -> controller
 *   Signature.bubble.auto(options)           -> composite controller
 *   Signature.presence.enhance(el, options)  -> controller
 *   Signature.presence.createTyping(options) -> typing element
 *   Signature.presence.hydrateTyping(el)     -> typing element
 *   Signature.presence.auto(options)         -> composite controller
 *   Signature.magnetic.attach(el, options)   -> controller
 *   Signature.magnetic.attachAll(options)    -> composite controller
 *   Signature.magnetic.auto(options)         -> composite controller
 *   Signature.init(options)                  -> auto controllers
 *
 * Auto-init runs on DOMContentLoaded unless <html data-signature-manual> or
 * window.SignatureConfig = { auto: false } is set before this script loads.
 * ========================================================================== */
(function (global) {
  'use strict';

  var doc = global.document;
  if (!doc) return;

  var VERSION = '1.0.0';
  var REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

  function prefersReducedMotion() {
    return !!(global.matchMedia && global.matchMedia(REDUCE_QUERY).matches);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function finiteNumber(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function isElement(node) {
    return !!(node && node.nodeType === 1);
  }

  function toArray(list) {
    return Array.prototype.slice.call(list || []);
  }

  function resolveElement(value, root) {
    if (isElement(value)) return value;
    if (typeof value === 'string' && value) {
      try {
        return (root || doc).querySelector(value);
      } catch (err) {
        return null;
      }
    }
    return null;
  }

  /* ========================================================================
   * 1. SIGNATURE AURA
   * ====================================================================== */
  function buildAura(scope) {
    var el = scope.createElement('div');
    el.className = 'signature-aura';
    el.setAttribute('data-signature-aura', '');
    el.setAttribute('aria-hidden', 'true');

    ['ribbon'].forEach(function (name) {
      var child = scope.createElement('span');
      child.className = 'signature-aura__' + name;
      el.appendChild(child);
    });
    ['a', 'b', 'c'].forEach(function (key) {
      var orb = scope.createElement('span');
      orb.className = 'signature-aura__orb signature-aura__orb--' + key;
      el.appendChild(orb);
    });
    var grain = scope.createElement('span');
    grain.className = 'signature-aura__grain';
    el.appendChild(grain);
    return el;
  }

  function mountAura(options) {
    var opts = options || {};
    var scope = opts.document || doc;
    var target = opts.target || scope.body;
    var el = opts.element || scope.querySelector('[data-signature-aura]');
    var created = false;
    var appliedZIndex = false;

    if (!el) {
      if (!target) return null;
      el = buildAura(scope);
      created = true;
      try {
        if (opts.insert === 'append') target.appendChild(el);
        else target.insertBefore(el, target.firstChild);
      } catch (err) {
        target.appendChild(el);
      }
    }

    el.classList.add('signature-aura');
    el.setAttribute('aria-hidden', 'true');
    el.style.zIndex = '';

    var state = {
      intensity: finiteNumber(opts.intensity, 1),
      speed: finiteNumber(opts.speed, 1),
      paused: !!opts.paused,
      zIndex: opts.zIndex
    };

    function apply() {
      var intensity = clamp(state.intensity, 0, 1.5);
      var speed = clamp(state.speed, 0.25, 3);
      el.style.setProperty('--signature-aura-intensity', String(intensity));
      el.style.setProperty('--signature-aura-tempo', String(1 / speed));
      el.classList.toggle('signature-aura--paused', !!state.paused);
      if (state.zIndex !== null && state.zIndex !== undefined && state.zIndex !== '') {
        el.style.zIndex = String(state.zIndex);
        appliedZIndex = true;
      } else {
        appliedZIndex = false;
      }
    }

    apply();

    var controller = {
      element: el,
      setOptions: function (patch) {
        if (!patch) return controller;
        if ('intensity' in patch) state.intensity = finiteNumber(patch.intensity, state.intensity);
        if ('speed' in patch) state.speed = finiteNumber(patch.speed, state.speed);
        if ('paused' in patch) state.paused = !!patch.paused;
        if ('zIndex' in patch) state.zIndex = patch.zIndex;
        apply();
        return controller;
      },
      destroy: function () {
        if (created) {
          if (el.parentNode) el.parentNode.removeChild(el);
        } else {
          el.classList.remove('signature-aura--paused');
          el.style.removeProperty('--signature-aura-intensity');
          el.style.removeProperty('--signature-aura-tempo');
          if (appliedZIndex) el.style.removeProperty('z-index');
        }
      }
    };
    return controller;
  }

  /* ========================================================================
   * 2. SIGNATURE BUBBLE
   * ====================================================================== */
  var BUBBLE_SIDES = { me: true, them: true, sys: true, card: true };
  var containerObservers = new Map();

  function cleanBubbleSide(value) {
    var side = String(value || '').toLowerCase();
    if (side === 'system') return 'sys';
    return BUBBLE_SIDES[side] ? side : '';
  }

  function sideFromHost(host) {
    if (!isElement(host) || !host.classList) return '';
    if (host.classList.contains('me')) return 'me';
    if (host.classList.contains('them')) return 'them';
    if (host.classList.contains('sys')) return 'sys';
    return '';
  }

  function resolveBubbleTarget(node, options) {
    if (!isElement(node)) return null;
    var opts = options || {};
    var bubble = null;
    var host = null;
    var side = cleanBubbleSide(opts.side);

    if (node.classList.contains('msg-wrap')) {
      host = node;
      bubble = node.querySelector('.msg');
      if (!bubble) return null;
    } else if (node.classList.contains('msg')) {
      bubble = node;
      host = node.closest ? node.closest('.msg-wrap') : node.parentElement;
    } else {
      bubble = node;
      host = node.parentElement;
    }

    if (!side) side = sideFromHost(host) || cleanBubbleSide(bubble.getAttribute('data-signature-side'));
    if (!side) {
      if (bubble.classList.contains('signature-bubble--me')) side = 'me';
      else if (bubble.classList.contains('signature-bubble--them')) side = 'them';
      else if (bubble.classList.contains('signature-bubble--sys')) side = 'sys';
      else if (bubble.classList.contains('signature-bubble--card')) side = 'card';
    }
    if (!side) side = 'card';

    return { bubble: bubble, host: host, side: side };
  }

  function enhanceBubble(node, options) {
    var target = resolveBubbleTarget(node, options);
    if (!target) return null;
    var bubble = target.bubble;
    var opts = options || {};

    if (bubble.classList.contains('signature-bubble')) {
      if (!bubble.classList.contains('signature-bubble--' + target.side)) {
        bubble.classList.add('signature-bubble--' + target.side);
      }
      return bubble;
    }

    var delay = clamp(finiteNumber(opts.delay, 0), 0, 2400);
    if (delay > 0 && !prefersReducedMotion()) {
      bubble.style.setProperty('--signature-bubble-delay', delay + 'ms');
    } else {
      bubble.style.removeProperty('--signature-bubble-delay');
    }

    bubble.classList.add('signature-bubble', 'signature-bubble--' + target.side);
    bubble.setAttribute('data-signature-side', target.side);
    return bubble;
  }

  /* Pointer-tracked highlight for every .signature-bubble on the page. */
  var spotlightRefs = 0;
  var spotlightBound = false;
  var spotlightRaf = 0;
  var spotlightEl = null;
  var spotlightX = 0;
  var spotlightY = 0;

  function applySpotlight() {
    spotlightRaf = 0;
    var el = spotlightEl;
    if (!el || !el.isConnected || prefersReducedMotion()) return;
    var rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var x = clamp((spotlightX - rect.left) / rect.width, 0, 1) * 100;
    var y = clamp((spotlightY - rect.top) / rect.height, 0, 1) * 100;
    el.style.setProperty('--signature-bubble-glow-x', x.toFixed(1) + '%');
    el.style.setProperty('--signature-bubble-glow-y', y.toFixed(1) + '%');
  }

  function onSpotlightMove(event) {
    if (event.pointerType === 'touch') return;
    var target = event.target;
    if (!isElement(target) || !target.closest) return;
    var bubble = target.closest('.signature-bubble:not(.signature-bubble--sys)');
    if (!bubble) return;
    spotlightEl = bubble;
    spotlightX = event.clientX;
    spotlightY = event.clientY;
    if (!spotlightRaf) spotlightRaf = global.requestAnimationFrame(applySpotlight);
  }

  function retainSpotlight() {
    spotlightRefs += 1;
    if (spotlightBound) return;
    spotlightBound = true;
    doc.addEventListener('pointermove', onSpotlightMove, { passive: true });
  }

  function releaseSpotlight() {
    spotlightRefs = Math.max(0, spotlightRefs - 1);
    if (spotlightRefs > 0) return;
    spotlightBound = false;
    doc.removeEventListener('pointermove', onSpotlightMove);
    if (spotlightRaf) global.cancelAnimationFrame(spotlightRaf);
    spotlightRaf = 0;
    spotlightEl = null;
  }

  function observeBubbles(container, options) {
    var host = resolveElement(container);
    if (!host) return null;
    if (containerObservers.has(host)) return containerObservers.get(host);

    var opts = options || {};
    var stagger = clamp(finiteNumber(opts.stagger, 36), 0, 200);
    var maxStagger = clamp(Math.round(finiteNumber(opts.maxStagger, 7)), 0, 20);
    var resetDelay = clamp(finiteNumber(opts.resetDelay, 110), 20, 2000);
    var enhanced = new Set();
    var batchIndex = 0;
    var resetTimer = 0;
    var destroyed = false;

    function takeDelay() {
      if (prefersReducedMotion() || stagger === 0) return 0;
      var delay = Math.min(batchIndex, maxStagger) * stagger;
      batchIndex += 1;
      if (resetTimer) global.clearTimeout(resetTimer);
      resetTimer = global.setTimeout(function () {
        batchIndex = 0;
        resetTimer = 0;
      }, resetDelay);
      return delay;
    }

    function addNode(node) {
      if (!isElement(node)) return;
      if (node.matches('.msg-wrap')) {
        var bubble = enhanceBubble(node, { delay: takeDelay() });
        if (bubble) enhanced.add(bubble);
        return;
      }
      if (node.matches('.msg')) {
        var direct = enhanceBubble(node, { delay: takeDelay() });
        if (direct) enhanced.add(direct);
        return;
      }
      var wraps = toArray(node.querySelectorAll('.msg-wrap'));
      if (wraps.length) {
        wraps.forEach(function (wrap) {
          var b = enhanceBubble(wrap, { delay: takeDelay() });
          if (b) enhanced.add(b);
        });
        return;
      }
      toArray(node.querySelectorAll('.msg')).forEach(function (msg) {
        var b = enhanceBubble(msg, { delay: takeDelay() });
        if (b) enhanced.add(b);
      });
    }

    /* Existing messages animate too (useful for static demos/SSR markup). */
    toArray(host.querySelectorAll('.msg-wrap')).forEach(addNode);

    var observer = new MutationObserver(function (records) {
      if (destroyed) return;
      records.forEach(function (record) {
        toArray(record.addedNodes).forEach(addNode);
      });
      enhanced.forEach(function (el) {
        if (!el.isConnected) enhanced.delete(el);
      });
    });
    observer.observe(host, { childList: true });

    retainSpotlight();

    var controller = {
      container: host,
      enhance: function (node, enhanceOpts) {
        var bubble = enhanceBubble(node, enhanceOpts || {});
        if (bubble) enhanced.add(bubble);
        return bubble;
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        observer.disconnect();
        if (resetTimer) global.clearTimeout(resetTimer);
        resetTimer = 0;
        enhanced.forEach(function (bubble) {
          if (!bubble) return;
          bubble.classList.remove('signature-bubble');
          ['me', 'them', 'sys', 'card'].forEach(function (side) {
            bubble.classList.remove('signature-bubble--' + side);
          });
          bubble.style.removeProperty('--signature-bubble-delay');
          bubble.style.removeProperty('--signature-bubble-glow-x');
          bubble.style.removeProperty('--signature-bubble-glow-y');
          bubble.removeAttribute('data-signature-side');
        });
        enhanced.clear();
        containerObservers.delete(host);
        releaseSpotlight();
      }
    };
    containerObservers.set(host, controller);
    return controller;
  }

  function autoBubble(options) {
    var opts = options || {};
    var root = opts.root || doc;
    var rawTargets = opts.targets || ['#messages', '[data-signature-bubbles]'];
    var targets = Array.isArray(rawTargets) ? rawTargets : [rawTargets];
    var controllers = [];
    var seen = new Set();
    var extraSpotlight = false;

    targets.forEach(function (target) {
      if (isElement(target)) {
        if (!seen.has(target)) {
          seen.add(target);
          var c = observeBubbles(target, opts);
          if (c) controllers.push(c);
        }
        return;
      }
      if (typeof target !== 'string' || !target) return;
      var list;
      try {
        list = toArray(root.querySelectorAll(target));
      } catch (err) {
        list = [];
      }
      list.forEach(function (el) {
        if (seen.has(el)) return;
        seen.add(el);
        var controller = observeBubbles(el, opts);
        if (controller) controllers.push(controller);
      });
    });

    /* Keep static .signature-bubble cards reactive even without a chat log. */
    if (!controllers.length) {
      retainSpotlight();
      extraSpotlight = true;
    }

    var destroyed = false;
    return {
      containers: controllers,
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        controllers.slice().forEach(function (c) { c.destroy(); });
        if (extraSpotlight) releaseSpotlight();
      }
    };
  }

  /* ========================================================================
   * 3. SIGNATURE PRESENCE
   * ====================================================================== */
  var PRESENCE_STATES = { online: true, connecting: true, away: true, offline: true };

  function cleanPresenceState(value) {
    var state = String(value || '').trim().toLowerCase();
    return PRESENCE_STATES[state] ? state : '';
  }

  function enhancePresence(element, options) {
    if (!isElement(element)) return null;
    var opts = options || {};
    var el = element;
    var explicit = cleanPresenceState(opts.state) ||
      cleanPresenceState(el.getAttribute('data-signature-state')) ||
      cleanPresenceState(el.getAttribute('data-signature-presence'));

    el.classList.add('signature-presence');
    el.setAttribute('data-signature-state', explicit || 'online');

    var watcher = null;
    var destroyed = false;

    var controller = {
      element: el,
      setState: function (state) {
        var clean = cleanPresenceState(state);
        if (clean && !destroyed) el.setAttribute('data-signature-state', clean);
        return controller;
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        if (watcher) watcher.disconnect();
        watcher = null;
        el.classList.remove('signature-presence');
        el.removeAttribute('data-signature-state');
      }
    };

    var textEl = opts.watchText && opts.watchText !== true ? resolveElement(opts.watchText) : null;
    if (textEl) {
      var readStatus = function () {
        if (destroyed) return;
        var text = (textEl.textContent || '').replace(/\s+/g, ' ').trim();
        var state = 'online';
        if (!text || /connect|loading|linking|joining|waiting/i.test(text)) state = 'connecting';
        else if (/\boffline\b|disconnect|\bleft\b|failed/i.test(text)) state = 'offline';
        else if (/\baway\b|\bidle\b/i.test(text)) state = 'away';
        controller.setState(state);
      };
      watcher = new MutationObserver(readStatus);
      watcher.observe(textEl, { childList: true, characterData: true, subtree: true });
      readStatus();
    }

    return controller;
  }

  function buildTypingDots(scope) {
    var dots = scope.createElement('span');
    dots.className = 'signature-typing__dots';
    dots.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 3; i += 1) {
      var dot = scope.createElement('span');
      dot.className = 'signature-typing__dot';
      dots.appendChild(dot);
    }
    return dots;
  }

  function hydrateTyping(element, options) {
    if (!isElement(element)) return null;
    var opts = options || {};
    var el = element;
    var scope = opts.document || doc;

    if (el.getAttribute('data-signature-typing-ready') === '1') return el;
    el.classList.add('signature-typing');
    el.setAttribute('data-signature-typing', '');
    el.setAttribute('data-signature-typing-ready', '1');

    if (!el.hasAttribute('role')) el.setAttribute('role', 'status');
    if (!el.hasAttribute('aria-live')) el.setAttribute('aria-live', 'polite');

    var labelEl = el.querySelector('.signature-typing__label');
    var attrLabel = (el.getAttribute('data-label') || opts.label || '').replace(/\s+/g, ' ').trim();
    var labelText = labelEl ? labelEl.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!labelText) labelText = attrLabel;

    if (!el.querySelector('.signature-typing__dots')) {
      el.insertBefore(buildTypingDots(scope), el.firstChild);
    }

    if (labelText) {
      if (!labelEl) {
        labelEl = scope.createElement('span');
        labelEl.className = 'signature-typing__label';
        el.appendChild(labelEl);
      }
      if (!labelEl.textContent.trim()) labelEl.textContent = labelText;
      el.classList.remove('signature-typing--dots-only');
    } else {
      el.classList.add('signature-typing--dots-only');
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', opts.ariaLabel || 'Typing');
    }

    return el;
  }

  function createTyping(options) {
    var opts = options || {};
    var scope = opts.document || doc;
    var el = scope.createElement(opts.tagName || 'div');
    el.className = 'signature-typing';
    if (opts.label) el.setAttribute('data-label', String(opts.label));
    if (opts.ariaLabel) el.setAttribute('aria-label', String(opts.ariaLabel));
    return hydrateTyping(el, opts);
  }

  var boundPresence = new Set();

  function autoPresence(options) {
    var opts = options || {};
    var root = opts.root || doc;
    var controllers = [];
    var destroyed = false;

    var statusTargets = [];
    if (opts.statusDot !== false) {
      if (isElement(opts.statusDot)) {
        statusTargets.push(opts.statusDot);
      } else {
        var dotSelector = typeof opts.statusDot === 'string' && opts.statusDot ? opts.statusDot : '#status .status-dot';
        try {
          statusTargets = toArray(root.querySelectorAll(dotSelector));
        } catch (err) {
          statusTargets = [];
        }
      }
    }

    var textTarget = null;
    if (opts.statusText !== false) {
      textTarget = isElement(opts.statusText) ? opts.statusText : resolveElement(opts.statusText || '#status-text', root);
    }

    statusTargets.forEach(function (dot) {
      if (boundPresence.has(dot)) return;
      boundPresence.add(dot);
      var c = enhancePresence(dot, { watchText: textTarget });
      if (c) {
        var originalDestroy = c.destroy;
        c.destroy = function () {
          boundPresence.delete(dot);
          originalDestroy();
        };
        controllers.push(c);
      }
    });

    /* Declarative beacons: <span data-signature-presence="away"></span> */
    if (opts.beacons !== false) {
      toArray(root.querySelectorAll('[data-signature-presence]')).forEach(function (beacon) {
        if (boundPresence.has(beacon)) return;
        boundPresence.add(beacon);
        var bc = enhancePresence(beacon);
        if (bc) {
          var originalBeaconDestroy = bc.destroy;
          bc.destroy = function () {
            boundPresence.delete(beacon);
            originalBeaconDestroy();
          };
          controllers.push(bc);
        }
      });
    }

    if (opts.typing !== false) {
      toArray(root.querySelectorAll('[data-signature-typing]')).forEach(function (typing) {
        hydrateTyping(typing);
      });
    }

    return {
      controllers: controllers,
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        controllers.slice().forEach(function (c) { c.destroy(); });
      }
    };
  }

  function setPresenceState(element, state) {
    var el = resolveElement(element);
    if (!el) return null;
    var clean = cleanPresenceState(state);
    if (!clean) return null;
    if (!el.classList.contains('signature-presence')) {
      return enhancePresence(el, { state: clean });
    }
    el.setAttribute('data-signature-state', clean);
    return el;
  }

  /* ========================================================================
   * 4. SIGNATURE MAGNETIC
   * ====================================================================== */
  var magneticControllers = new Map();

  function normalizeMagneticOptions(options) {
    var opts = options || {};
    return {
      strength: clamp(finiteNumber(opts.strength, 0.24), 0, 0.6),
      max: clamp(finiteNumber(opts.max, 6), 0, 14),
      ease: clamp(finiteNumber(opts.ease, 0.18), 0.05, 0.5)
    };
  }

  function attachMagnetic(element, options) {
    if (!isElement(element)) return null;
    var el = element;
    if (magneticControllers.has(el)) return magneticControllers.get(el);

    var opts = normalizeMagneticOptions(options);
    var hadClass = el.classList.contains('signature-magnetic');
    var raf = 0;
    var curX = 0;
    var curY = 0;
    var targetX = 0;
    var targetY = 0;
    var destroyed = false;

    el.classList.add('signature-magnetic');

    function paint() {
      if (curX === 0 && curY === 0) el.style.removeProperty('translate');
      else el.style.translate = curX.toFixed(2) + 'px ' + curY.toFixed(2) + 'px';
    }

    function tick() {
      raf = 0;
      if (destroyed) return;
      if (prefersReducedMotion()) {
        curX = curY = targetX = targetY = 0;
        paint();
        return;
      }
      curX += (targetX - curX) * opts.ease;
      curY += (targetY - curY) * opts.ease;
      /* Snap sub-half-pixel tails so the rAF loop can stop even on
       * low-frame-rate displays; the residual is visually imperceptible. */
      if (Math.abs(targetX - curX) < 0.35) curX = targetX;
      if (Math.abs(targetY - curY) < 0.35) curY = targetY;
      paint();
      if (curX !== targetX || curY !== targetY) raf = global.requestAnimationFrame(tick);
    }

    function schedule() {
      if (!raf) raf = global.requestAnimationFrame(tick);
    }

    function onEnterMove(event) {
      if (destroyed) return;
      var pointerType = event.pointerType || 'mouse';
      if (pointerType === 'touch') return;
      var rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      /* Subtract our own translate so the magnetic field stays anchored to
       * the element's layout position rather than chasing itself. */
      var baseLeft = rect.left - curX;
      var baseTop = rect.top - curY;
      var px = clamp((event.clientX - baseLeft) / rect.width, 0, 1);
      var py = clamp((event.clientY - baseTop) / rect.height, 0, 1);

      el.style.setProperty('--signature-magnetic-x', (px * 100).toFixed(1) + '%');
      el.style.setProperty('--signature-magnetic-y', (py * 100).toFixed(1) + '%');

      if (prefersReducedMotion()) return;
      targetX = clamp((px - 0.5) * rect.width * opts.strength, -opts.max, opts.max);
      targetY = clamp((py - 0.5) * rect.height * opts.strength, -opts.max, opts.max);
      schedule();
    }

    function settle() {
      if (destroyed) return;
      targetX = 0;
      targetY = 0;
      if (prefersReducedMotion()) {
        curX = 0;
        curY = 0;
        if (raf) {
          global.cancelAnimationFrame(raf);
          raf = 0;
        }
        paint();
        return;
      }
      schedule();
    }

    var media = global.matchMedia ? global.matchMedia(REDUCE_QUERY) : null;
    function onMotionPreferenceChange() {
      if (media && media.matches) settle();
    }

    el.addEventListener('pointerenter', onEnterMove, { passive: true });
    el.addEventListener('pointermove', onEnterMove, { passive: true });
    el.addEventListener('pointerleave', settle, { passive: true });
    el.addEventListener('pointercancel', settle, { passive: true });
    el.addEventListener('blur', settle);
    if (media) {
      if (media.addEventListener) media.addEventListener('change', onMotionPreferenceChange);
      else if (media.addListener) media.addListener(onMotionPreferenceChange);
    }

    var controller = {
      element: el,
      setOptions: function (patch) {
        if (!patch) return controller;
        var next = normalizeMagneticOptions({
          strength: 'strength' in patch ? patch.strength : opts.strength,
          max: 'max' in patch ? patch.max : opts.max,
          ease: 'ease' in patch ? patch.ease : opts.ease
        });
        opts = next;
        return controller;
      },
      detach: function () {
        if (destroyed) return;
        destroyed = true;
        if (raf) global.cancelAnimationFrame(raf);
        raf = 0;
        el.removeEventListener('pointerenter', onEnterMove);
        el.removeEventListener('pointermove', onEnterMove);
        el.removeEventListener('pointerleave', settle);
        el.removeEventListener('pointercancel', settle);
        el.removeEventListener('blur', settle);
        if (media) {
          if (media.removeEventListener) media.removeEventListener('change', onMotionPreferenceChange);
          else if (media.removeListener) media.removeListener(onMotionPreferenceChange);
        }
        el.style.removeProperty('translate');
        el.style.removeProperty('--signature-magnetic-x');
        el.style.removeProperty('--signature-magnetic-y');
        if (!hadClass) el.classList.remove('signature-magnetic');
        magneticControllers.delete(el);
      }
    };
    magneticControllers.set(el, controller);
    return controller;
  }

  function attachAllMagnetic(options) {
    var opts = options || {};
    var root = opts.root || doc;
    var rawSelector = opts.selector || '#go, #send, [data-signature-magnetic]';
    var selectors = Array.isArray(rawSelector) ? rawSelector : [rawSelector];
    var baseOptions = normalizeMagneticOptions(opts);
    var elements = [];
    var seen = new Set();

    selectors.forEach(function (selector) {
      if (isElement(selector)) {
        if (!seen.has(selector)) {
          seen.add(selector);
          elements.push(selector);
        }
        return;
      }
      if (typeof selector !== 'string' || !selector) return;
      var list;
      try {
        list = toArray(root.querySelectorAll(selector));
      } catch (err) {
        list = [];
      }
      list.forEach(function (el) {
        if (seen.has(el)) return;
        seen.add(el);
        elements.push(el);
      });
    });

    var controllers = [];
    elements.forEach(function (el) {
      var raw = el.getAttribute('data-signature-magnetic');
      var flag = String(raw === null ? '' : raw).trim().toLowerCase();
      if (flag === 'off' || flag === 'false') return;

      var per = {
        strength: baseOptions.strength,
        max: baseOptions.max,
        ease: baseOptions.ease
      };
      if (raw !== null && flag !== '' && flag !== 'true' && flag !== 'on') {
        var strength = parseFloat(raw);
        if (Number.isFinite(strength)) per.strength = strength;
      }
      var rawMax = el.getAttribute('data-signature-magnetic-max');
      if (rawMax !== null) {
        var max = parseFloat(rawMax);
        if (Number.isFinite(max)) per.max = max;
      }
      var controller = attachMagnetic(el, per);
      if (controller) controllers.push(controller);
    });

    return {
      instances: controllers,
      detach: function (el) {
        var controller = magneticControllers.get(el);
        if (controller) controller.detach();
      },
      destroy: function () {
        controllers.slice().forEach(function (c) { c.detach(); });
      }
    };
  }

  function autoMagnetic(options) {
    return attachAllMagnetic(options || {});
  }

  /* ========================================================================
   * 5. BOOTSTRAP + PUBLIC API
   * ====================================================================== */
  var autoControllers = null;

  function initSignature(options) {
    var user = options || {};
    if (autoControllers && !user.force) return autoControllers;
    if (autoControllers) {
      try { autoControllers.destroy(); } catch (err) { /* noop */ }
      autoControllers = null;
    }

    var config = global.SignatureConfig && typeof global.SignatureConfig === 'object' ? global.SignatureConfig : {};
    var merged = {};
    Object.keys(config).forEach(function (key) { merged[key] = config[key]; });
    Object.keys(user).forEach(function (key) { if (key !== 'force') merged[key] = user[key]; });

    function asObject(value) {
      return value && typeof value === 'object' ? value : {};
    }

    var controllers = {};
    if (merged.aura !== false) controllers.aura = mountAura(asObject(merged.aura));
    if (merged.bubble !== false) controllers.bubble = autoBubble(asObject(merged.bubble));
    if (merged.presence !== false) controllers.presence = autoPresence(asObject(merged.presence));
    if (merged.magnetic !== false) controllers.magnetic = autoMagnetic(asObject(merged.magnetic));

    controllers.destroy = function () {
      ['aura', 'bubble', 'presence', 'magnetic'].forEach(function (key) {
        var part = controllers[key];
        if (part && typeof part.destroy === 'function') {
          try { part.destroy(); } catch (err) { /* noop */ }
        }
      });
      if (autoControllers === controllers) autoControllers = null;
    };

    autoControllers = controllers;
    return controllers;
  }

  var Signature = {
    version: VERSION,
    aura: {
      mount: mountAura
    },
    bubble: {
      enhance: enhanceBubble,
      observe: observeBubbles,
      auto: autoBubble
    },
    presence: {
      enhance: enhancePresence,
      createTyping: createTyping,
      hydrateTyping: hydrateTyping,
      auto: autoPresence,
      setState: setPresenceState
    },
    magnetic: {
      attach: attachMagnetic,
      attachAll: attachAllMagnetic,
      auto: autoMagnetic
    },
    init: initSignature
  };

  global.Signature = Signature;

  var manual = !!(doc.documentElement && doc.documentElement.hasAttribute('data-signature-manual')) ||
    !!(global.SignatureConfig && global.SignatureConfig.auto === false);

  if (!manual) {
    var boot = function () {
      try {
        initSignature();
      } catch (err) {
        if (global.console && console.warn) console.warn('[Signature] auto-init skipped:', err);
      }
    };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
  }
})(window);
