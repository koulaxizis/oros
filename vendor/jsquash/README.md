# jSquash encoders in orOS (vendor/jsquash) — origin and terms

Used by `imgenc.js` (image tools study proposal 5, IMG-ENC): AVIF export and
"Make PNG smaller" in Photo Lab, Files and Atelier. Loaded on first use only
(dynamic `import()`), single-threaded builds (GitHub Pages has no
cross-origin isolation, so the `_mt` / parallel builds would not run).

| Files | From (npm) | SHA-256 of the wasm | Licence |
| --- | --- | --- | --- |
| `avif/avif_enc.js`, `avif/avif_enc.wasm` | `@jsquash/avif@2.1.1` `codec/enc/` (libavif + libaom, built by Squoosh / jSquash) | `d9f2a95164362af48558d176e619becfd49dd97b50b86c679b47100860522b3d` | Apache-2.0 (`avif/LICENSE`); libavif BSD-2-Clause, libaom BSD-2-Clause + AOM patent licence |
| `oxipng/squoosh_oxipng.js`, `oxipng/squoosh_oxipng_bg.wasm` | `@jsquash/oxipng@2.3.0` `codec/pkg/` | `5ea3e53c0b4fc1b4e8d1511d35b89329d9376bec75a9c4d3c054774487e5f9a3` | Apache-2.0 (`oxipng/LICENSE`); oxipng MIT |

Unmodified copies. To update: `npm pack @jsquash/avif @jsquash/oxipng`, copy the
same files, update the hashes here and in CREDITS.md.
