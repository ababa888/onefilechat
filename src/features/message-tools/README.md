# Message tools

Zero dependency browser helpers for searching rendered chat messages and showing local delivery feedback. The module does not change the chat protocol or claim that a peer received a message; the host app decides when a send promise is considered successful.

## Files

- `message-tools.js` exports `MessageTools.createMessageSearch()` and `MessageTools.createDeliveryFeedback()` (UMD, also loadable with `require()` in Node).
- `message-tools.css` uses the app's `--agx-*` tokens when present and has fallbacks.
- `smoke.html` is a standalone browser smoke test with no server or package install.

## Minimal integration with `index.html`

The current page has `#messages[role=log]`, `.msg-wrap` message rows and `.msg.markdown-body` message content. The composer is `#msg`; `#send` and Enter call `sendText()`. In `sendText()`, `sendMsg({ n: myName, t, ts })` is currently called synchronously and does not expose delivery confirmation. Add the following only after the module files are included from `src/features/message-tools/`:

```html
<link rel="stylesheet" href="src/features/message-tools/message-tools.css">
<script src="src/features/message-tools/message-tools.js"></script>
```

Mount search in an existing toolbar/container, keeping `#messages` as its search scope:

```js
const messageSearch = MessageTools.createMessageSearch({
  container: document.querySelector('#chat-toolbar'), // choose an existing or added toolbar slot
  messages: document.querySelector('#messages')
});
```

Each result navigates the message list to its highlighted occurrence. Search indexes the current rendered DOM; if history is rerendered, the search is refreshed on the next input. No message text is sent to a server or persisted by this module.

For feedback, create a status target associated with the local message row and call the helper from the send flow. A minimal pattern is:

```js
const delivery = MessageTools.createDeliveryFeedback({
  container: statusSlot,
  onRetry: id => retryPendingSend(id),
  onStateChange: event => console.debug('send UI state', event)
});
delivery.add(localMessageId, { label: 'Message' }); // starts as sending
sendMsg(payload).then(
  () => delivery.setState(localMessageId, 'delivered'),
  error => delivery.setState(localMessageId, 'failed', error.message)
);
```

The retry callback is a hook only: the host owns the payload, retry policy, and whether it calls `setState(id, 'sending')` again. Treat `delivered` as the result of the host's available send signal; Trystero's current `sendText()` provides no peer receipt acknowledgement.

## Verify

Open `smoke.html` in a modern browser. It runs assertions for case-insensitive search, safe literal matching, next/previous navigation, clearing highlights, delivery state updates, and the retry callback; the result appears on the page and in the console. Also run `node --check message-tools.js` from this directory.
