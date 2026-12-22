# qpdf in orOS (vendor/qpdf) — origin and terms

Used by Files (`files/pdfq-core.js`, `files/pdfq-worker.js`, image tools study
proposal 7, PDF-Q): «Check PDF» (`qpdf --check`) and «Make PDF smaller» (qpdf
rewrites the file with object streams and stronger compression; optionally
its pictures as JPEG). Runs in a Web Worker on the device; loaded on first use.

| Files | From (npm) | SHA-256 | Licence |
| --- | --- | --- | --- |
| `qpdf.js`, `qpdf.wasm` | `@neslinesli93/qpdf-wasm@0.3.1` `dist/` (qpdf 12.2.0 with zlib and libjpeg-turbo, built with Emscripten) | wasm `69a17eecb26ef73e6b853487500802b18523c7b453382de0063bb2d387edb6bd`, js `c0e8fe62e0c3385dd8cb5d6b613f74d87a4138a3a3343e2add45a067a14d0884` | build: ISC (`LICENSE`); qpdf: Apache-2.0 (`LICENSE.qpdf`), © Jay Berkenbilt and Manfred Holger; libjpeg-turbo: IJG + BSD-3-Clause; zlib: zlib licence |

Unmodified copies. The Windows/Linux program of the same name (Software Center,
orOS Bridge) is the same qpdf, for very large files.
