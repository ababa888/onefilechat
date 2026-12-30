# Vendored runtime files

This directory contains a local copy of the NanoNomad browser engine. `index.html`
loads `vendor/nanonomad.umd.js` first, resolving the relative path against
`document.baseURI`. If that file fails to load, it tries the pinned jsDelivr URL
below. The pet falls back to an emoji if neither engine source loads.

## `nanonomad.umd.js`

- Package: `@nanonomad/core` **1.1.0**; the UMD build exposes `window.NanoNomad`.
- Upstream file URL: <https://cdn.jsdelivr.net/npm/@nanonomad/core@1.1.0/dist/nanonomad.umd.js>
- SHA-256: `29FCB0E264D404C527D7CE7F8BC6850619D531F5F1EE45AFDC6BDE008226ADC9`
- Size: 44,611 bytes
- License: **GPL-2.0-or-later** (as recorded for this vendored file).

The character packs are in `../nanonomad-characters/`; see that directory's
README for their local-first and CDN fallback behavior. Other page dependencies
such as `marked`, DOMPurify, and Trystero are loaded from external URLs in
`index.html`; they are not vendored here.

### Updating

1. Obtain the target version's `dist/nanonomad.umd.js` from the upstream package.
2. Replace the file and update the version, upstream URL, SHA-256, and size above.
3. Check the asset loading and character CSS assumptions in `index.html` against
   the new engine and the pack files.
4. Verify the pet renders with the new files.

Keep the upstream GPL-2.0-or-later notice and license terms with redistributed
copies. Confirm the applicable license obligations for the combined project
with a qualified reviewer; this README is not a compatibility determination.
