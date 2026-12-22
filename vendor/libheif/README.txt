vendor/libheif/ - libheif for the browser (used by Files' Preview to show HEIC/HEIF photos)
=========================================================================================
What:     libheif 1.23.7 as built by libheif-js 1.23.7 (Emscripten, WebAssembly),
          with the libde265 1.0.15 HEVC decoder inside the wasm.
Source:   https://github.com/catdad-experiments/libheif-js (npm libheif-js@1.23.7,
          files libheif-wasm/libheif.js and libheif-wasm/libheif.wasm, unchanged)
          libheif: https://github.com/strukturag/libheif
          libde265: https://github.com/strukturag/libde265
Licences: libheif and libde265: LGPL-3.0 (LICENSE); libheif-js: LGPL-3.0 (LICENSE.libheif-js).
          The library stays in its own files: anyone can swap them for another build of
          the same interface.
Get it again:  npm pack libheif-js@1.23.7 && tar -xzf libheif-js-1.23.7.tgz
               cp package/libheif-wasm/libheif.js package/libheif-wasm/libheif.wasm vendor/libheif/
SHA-256:
ec22b8b60ac056c354d476168e5e27e8f7db92250a0b6f607a96e52ff11db926  libheif.js
9bf5bc3831018db9c8a44772afe4bdd4580d958564284178de141985606e3ede  libheif.wasm
Loaded only when a HEIC/HEIF file is opened (files/heic-worker.js, in a worker);
kept by the service worker's runtime cache, never precached.
