# vendor/

Third-party runtime files checked into the repo so the site keeps working when
a CDN is unreachable (jsDelivr is frequently throttled/blocked from some
networks, which used to push visitors onto the emoji fallback).

## nanonomad.umd.js

- Package: `@nanonomad/core` 1.1.0 — the pet engine, exposes `window.NanoNomad`
  (`NanoNomad`, `createBrowserHost`, …).
- Source: `https://cdn.jsdelivr.net/npm/@nanonomad/core@1.1.0/dist/nanonomad.umd.js`
- SHA-256: `29FCB0E264D404C527D7CE7F8BC6850619D531F5F1EE45AFDC6BDE008226ADC9`
- Size: 44,611 bytes
- License: **GPL-2.0-or-later**. Redistributing this file keeps that license;
  keep the notice intact and do not relicense the repository's combined work
  without checking GPL compatibility.

### Updating

1. Download the new `dist/nanonomad.umd.js` for the target version.
2. Replace the file, then update the version, SHA-256 and size above.
3. Re-check `index.html`: the pet's 6px floor offset relies on the engine's
   internal "safe area" probe, and the character CSS relies on the fill
   variables under `nanonomad-characters/`. Both can change between versions.
4. Verify in a browser that a pose actually renders (the engine resolves even
   when every pose fails, so a silent regression shows up as a 🐾 placeholder).

`index.html` loads this file relatively (resolved against `document.baseURI`),
so the site works from a GitHub Pages project subpath and from `file://`.