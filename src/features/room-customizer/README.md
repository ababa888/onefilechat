# Room customizer

A zero dependency browser module for per room display preferences. It does not change room protocol data and stores settings locally under `ofc.roomCustomizer.v1`.

## Load

```html
<link rel="stylesheet" href="src/features/room-customizer/room-customizer.css">
<script src="src/features/room-customizer/room-customizer.js"></script>
```

```js
RoomCustomizer.init({
  room: 'lobby',
  announcementSlot: '#room-announcement-slot',
  button: '#btn-room-customizer',
  titleSelector: '#room-title',
  subtitleSelector: '#room-subtitle'
});
// Call on room navigation; alternatively dispatch `roomchange` with detail.room.
RoomCustomizer.setRoom('design');
```

If no `#btn-room-customizer` exists, init creates one inside `.top-more-menu` when available, otherwise in `body`. The host should provide `#room-announcement-slot` where the banner belongs and can mark targets with `data-room-module="pet|aura|emoji|search|file"`. Without markers, built-in fallbacks cover pet containers, `.signature-aura`, emoji controls, Message Tools search, and `#file-btn`/`#file-input`. Override any fallback with `selectors`, for example `{ selectors: { emoji: '#my-emoji-button' } }`.

`set(patch)` edits the current room when a room is active and the global defaults when no room is active. Room values override global values field by field. `reset()` clears global and room settings; `reset(roomId)` removes only that room override. Fields are `title`, `subtitle`, `announcement`, `modules` (boolean keys `pet`, `aura`, `emoji`, `search`, `file`), `compact`, and `bannerOpen`. The panel provides the same controls and reset action.

## Standalone check

Open `smoke.html` in a browser. It exercises room overrides, persistence, module visibility, the banner toggle, and reset without requiring the host application.
