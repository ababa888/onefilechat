/* Zero-dependency local message search and delivery feedback. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MessageTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATES = new Set(['sending', 'delivered', 'failed']);
  const LABELS = { sending: 'Sending…', delivered: 'Delivered', failed: 'Not delivered' };

  function createDeliveryFeedback(options) {
    const opts = options || {};
    const container = opts.container;
    if (!container) throw new TypeError('container is required');
    const doc = container.ownerDocument;
    const entries = new Map();

    function setState(id, state, detail) {
      if (!STATES.has(state)) throw new TypeError('Unknown delivery state: ' + state);
      const entry = entries.get(String(id));
      if (!entry) return false;
      entry.status.textContent = state === 'failed' && detail ? String(detail) : LABELS[state];
      entry.row.dataset.state = state;
      entry.status.setAttribute('role', state === 'failed' ? 'alert' : 'status');
      entry.retry.hidden = state !== 'failed';
      if (typeof opts.onStateChange === 'function') opts.onStateChange({ id: String(id), state, detail: detail || null });
      return true;
    }

    function add(id, options) {
      const key = String(id);
      if (entries.has(key)) throw new Error('Duplicate delivery id: ' + key);
      const item = options || {};
      const row = doc.createElement('div');
      row.className = 'mt-delivery';
      row.dataset.messageId = key;
      const label = doc.createElement('span');
      label.className = 'mt-delivery-label';
      if (item.label) label.textContent = String(item.label);
      const status = doc.createElement('span');
      status.className = 'mt-delivery-status';
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.className = 'mt-retry';
      retry.textContent = item.retryLabel || 'Retry';
      retry.hidden = true;
      retry.addEventListener('click', function () {
        if (typeof opts.onRetry === 'function') opts.onRetry(key);
      });
      row.append(label, status, retry);
      container.appendChild(row);
      entries.set(key, { row, status, retry });
      setState(key, item.state || 'sending');
      return { setState: function (state, detail) { return setState(key, state, detail); }, element: row };
    }

    return {
      add,
      setState,
      remove: function (id) {
        const key = String(id), entry = entries.get(key);
        if (!entry) return false;
        entry.row.remove();
        entries.delete(key);
        return true;
      },
      destroy: function () { entries.forEach(function (entry) { entry.row.remove(); }); entries.clear(); }
    };
  }

  function createMessageSearch(options) {
    const opts = options || {};
    const root = opts.messages;
    const container = opts.container;
    if (!root || !container) throw new TypeError('messages and container are required');
    const doc = root.ownerDocument;
    const bar = doc.createElement('div');
    bar.className = 'mt-search';
    bar.innerHTML = '<label class="mt-search-label">Search messages<input class="mt-search-input" type="search" autocomplete="off"></label>' +
      '<span class="mt-search-count" aria-live="polite">0 results</span>' +
      '<button class="mt-search-prev" type="button" aria-label="Previous result">↑</button>' +
      '<button class="mt-search-next" type="button" aria-label="Next result">↓</button>';
    container.appendChild(bar);
    const input = bar.querySelector('input');
    const count = bar.querySelector('.mt-search-count');
    const prev = bar.querySelector('.mt-search-prev');
    const next = bar.querySelector('.mt-search-next');
    let hits = [], current = -1;

    function clearMarks() {
      root.querySelectorAll('mark.mt-search-hit').forEach(function (mark) {
        mark.replaceWith(doc.createTextNode(mark.textContent || ''));
      });
      hits = [];
      current = -1;
    }
    function focusHit(index) {
      if (!hits.length) return;
      current = (index + hits.length) % hits.length;
      hits.forEach(function (mark, i) { mark.classList.toggle('is-current', i === current); });
      hits[current].scrollIntoView({ block: 'center', behavior: 'smooth' });
      count.textContent = (current + 1) + ' of ' + hits.length;
    }
    function search(query) {
      clearMarks();
      const term = String(query || '').trim();
      if (!term) { count.textContent = '0 results'; return 0; }
      const lowerTerm = term.toLocaleLowerCase();
      const walker = doc.createTreeWalker(root, 4, {
        acceptNode: function (node) {
          return node.parentElement && node.parentElement.closest('mark, script, style, .mt-delivery')
            ? 2 : (node.nodeValue ? 1 : 2);
        }
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(function (node) {
        const text = node.nodeValue;
        const lower = text.toLocaleLowerCase();
        let from = 0, found;
        const fragment = doc.createDocumentFragment();
        let matched = false;
        while ((found = lower.indexOf(lowerTerm, from)) !== -1) {
          matched = true;
          fragment.appendChild(doc.createTextNode(text.slice(from, found)));
          const mark = doc.createElement('mark');
          mark.className = 'mt-search-hit';
          mark.textContent = text.slice(found, found + term.length);
          fragment.appendChild(mark);
          hits.push(mark);
          from = found + term.length;
        }
        if (matched) {
          fragment.appendChild(doc.createTextNode(text.slice(from)));
          node.replaceWith(fragment);
        }
      });
      count.textContent = hits.length ? '1 of ' + hits.length : '0 results';
      if (hits.length) focusHit(0);
      return hits.length;
    }
    input.addEventListener('input', function () { search(input.value); });
    prev.addEventListener('click', function () { focusHit(current - 1); });
    next.addEventListener('click', function () { focusHit(current + 1); });
    return { element: bar, search, clear: function () { input.value = ''; clearMarks(); count.textContent = '0 results'; }, destroy: function () { clearMarks(); bar.remove(); } };
  }

  return { createDeliveryFeedback, createMessageSearch };
});
