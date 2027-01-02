(function (root) {
  'use strict';
  const api = {
    targetedEnvelope(message, context, peerId) {
      const base = typeof message === 'string' ? { t: message } : { ...(message || {}) };
      const prior = base._host || {};
      return { ...base, _host: { ...prior, template: context.template || '', group: context.group || '', visibility: context.visibility || 'host-only', targetPeerId: String(peerId) } };
    },
    canDisplay(message, { peerId, isHostPeer, context } = {}) {
      const meta = message && message._host;
      const hostOnly = context && (context.visibility === 'host-only' || context.visibility === 'host');
      if (hostOnly && !isHostPeer) return false;
      if (meta && meta.visibility === 'host-only' && !isHostPeer) return false;
      if (!meta) return true;
      if (meta.targetPeerId && String(meta.targetPeerId) !== String(peerId || '')) return false;
      if (context && context.template && meta.template && context.template !== meta.template) return false;
      if (context && context.group && meta.group && context.group !== meta.group) return false;
      return true;
    }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.P2PRouting = api;
})(typeof window !== 'undefined' ? window : globalThis);
