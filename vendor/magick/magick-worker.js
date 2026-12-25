// orOS Converter — pictures from one format to another (CONV-2, ΑΥΤ-3).
// Module worker around the unchanged magick-wasm 0.0.47 (Apache-2.0;
// ImageMagick 7.1.2 and its libraries, see NOTICE). The WebAssembly
// arrives as bytes from the "convert-pictures" offline pack (checked by
// size and SHA-256 before it is kept), so this worker makes no network
// request of its own. Messages:
//   {t:"init", wasm}                       → {t:"ready"} | {t:"fail"}
//   {t:"convert", id, out, bytes, frames}  → {t:"done", id, bytes} | {t:"fail", id}
// `out` is an ImageMagick format name from converter/anyformat.js; a
// picture never runs anything: ImageMagick only decodes pixels here.
import { initializeImageMagick, ImageMagick, MagickFormat } from "./magick-wasm-0.0.47.js";

const OUT = new Set(["Png", "Jpeg", "WebP", "Avif", "Jxl", "Tiff", "Gif", "Bmp", "Ico", "Qoi", "Pdf", "Tga", "Jp2", "Psd"]);
let ready = false;

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.t === "init") {
    try { await initializeImageMagick(new Uint8Array(m.wasm)); ready = true; self.postMessage({ t: "ready" }); }
    catch (x) { self.postMessage({ t: "fail" }); }
    return;
  }
  if (m.t !== "convert") return;
  try {
    if (!ready || !OUT.has(m.out) || !MagickFormat[m.out]) throw new Error("bad");
    const fmt = MagickFormat[m.out];
    const src = new Uint8Array(m.bytes);
    let out = null;
    const keep = (d) => { out = d.slice(); };
    if (m.frames) {
      ImageMagick.readCollection(src, (all) => { all.coalesce(); all.write(fmt, keep); });
    } else {
      ImageMagick.read(src, (img) => {
        img.autoOrient();
        if (m.out === "Jpeg" || m.out === "WebP" || m.out === "Avif" || m.out === "Jxl") img.quality = 90;
        if (m.out === "Ico" && (img.width > 256 || img.height > 256)) img.resize(256, 256);
        img.write(fmt, keep);
      });
    }
    if (!out) throw new Error("empty");
    self.postMessage({ t: "done", id: m.id, bytes: out.buffer }, [out.buffer]);
  } catch (x) {
    self.postMessage({ t: "fail", id: m.id });
  }
};
