# NanoNomad character packs (vendored)

Copied verbatim from the npm package `@nanonomad/characters@1.1.0` (`assets/` folder)
and served from this folder so the single-file chat app can load them same-origin
(no cross-origin fetch, no version drift with the CDN).

Source: https://cdn.jsdelivr.net/npm/@nanonomad/characters@1.1.0/assets/

| Path | Contents |
| --- | --- |
| `default/` | Cat pack: `character.json`, `default.css`, 6 pose SVGs |
| `dog/` | Doggo pack: `character.json`, `dog.css`, 8 pose SVGs |
| `pet.css` | Engine base stylesheet (copy kept for reference; the engine embeds its own) |
| `registry.json` | Pack index (copy kept for reference) |

These assets are licensed **GPL-2.0-or-later** (same as `@nanonomad/core`). The engine
itself is loaded at runtime from the jsDelivr CDN and is not copied into `index.html`.
If you redistribute this site, keep this notice and the upstream license intact.

The runtime resolves this folder relative to `document.baseURI`, so it works both at
a domain root and under a GitHub Pages project path (`/repo/`).