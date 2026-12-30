# NanoNomad character assets

This directory contains the character assets attributed by the existing
project documentation to `@nanonomad/characters` **1.1.0**, under that
package's `assets/` directory. The documented upstream path is:

<https://cdn.jsdelivr.net/npm/@nanonomad/characters@1.1.0/assets/>

`index.html` uses `default/` or `dog/` according to the selected pet. On HTTP(S)
pages it probes the matching local directory first, then uses the pinned CDN
asset directory if the local `character.json` is unavailable. It loads the
selected pack's CSS from that base and retries the CSS from the CDN if needed.
When opened with `file://`, the page skips the local asset probe and goes
directly to the CDN because browsers block the sibling-file fetch. Thus the
character data and CSS are not guaranteed to be served locally in every case.

| Path | Contents / runtime use |
| --- | --- |
| `default/` | Cat pack: `character.json`, `default.css`, and 6 pose SVGs; used by the runtime. |
| `dog/` | Dog pack: `character.json`, `dog.css`, and 8 pose SVGs; used by the runtime. |
| `pet.css` | Present as a copy; `index.html` does not load this file directly. |
| `registry.json` | Present as a copy; `index.html` does not load this file directly. |

The existing vendoring record identifies these character assets as **GPL-2.0-or-later**.
Keep the upstream license and notices with redistributed copies. The project
does not include upstream package metadata or a license file alongside these
assets, so verify the source, exact provenance, and applicable license notice
against the upstream package before relying on this record for distribution.
