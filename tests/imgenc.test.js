// IMG-ENC (image tools study proposal 5): AVIF and a smaller PNG through
// the vendored jSquash encoders, and print CMYK (an Adobe CMYK JPEG and
// a TIFF, both with the Coated FOGRA39 profile inside) made on the
// device by imgenc.js; the wiring in Photo Lab, its batch, Files and
// Atelier. The JPEG's pixels were checked against Pillow while building
// (mean error under 1 of 255 at quality 90).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const E = require("../imgenc.js");
const PDFX = require("../designkit/pdfx.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const ICC = new Uint8Array(fs.readFileSync(path.join(ROOT, "vendor/icc/ISOcoated_v2_eci.icc")));
const conv = E.cmykConv(ICC, PDFX);

function picture(w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = x < w / 3 ? 230 : x < 2 * w / 3 ? 20 : 255; d[i + 1] = x < w / 3 ? 30 : x < 2 * w / 3 ? 160 : 255; d[i + 2] = x < w / 3 ? 40 : x < 2 * w / 3 ? 60 : 255;
    d[i + 3] = y < 3 && x > w - 4 ? 0 : 255;
  }
  return { width: w, height: h, data: d };
}
function segments(b) {
  const out = [];
  let p = 2;
  while (p < b.length && b[p] === 0xff && b[p + 1] !== 0xda) {
    const len = (b[p + 2] << 8) | b[p + 3];
    out.push({ m: b[p + 1], body: b.subarray(p + 4, p + 2 + len) });
    p += 2 + len;
  }
  out.push({ m: b[p + 1] });
  return out;
}

test("CMYK pixels: through the profile, greys in black ink, transparency over white", () => {
  const img = picture(12, 6), cm = E.cmyk(img, conv);
  assert.deepEqual([...cm.slice(0, 4)], [0, 254, 245, 1], "a red: magenta and yellow");
  assert.deepEqual([...cm.slice(11 * 4, 11 * 4 + 4)], [0, 0, 0, 0], "transparent → paper");
  const grey = E.cmyk({ width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) }, conv);
  assert.equal(grey[0] + grey[1] + grey[2], 0, "grey is K only");
  assert.ok(grey[3] > 100 && grey[3] < 200);
});

test("CMYK JPEG: Adobe marker, the profile in APP2 parts, four components, inverted like Photoshop", () => {
  const j = E.jpegCmyk(picture(37, 21), { quality: 92, icc: ICC, conv });
  assert.deepEqual([...j.subarray(0, 2)], [0xff, 0xd8]);
  assert.deepEqual([...j.subarray(-2)], [0xff, 0xd9]);
  const s = segments(j);
  const adobe = s.find((x) => x.m === 0xee);
  assert.equal(Buffer.from(adobe.body.subarray(0, 5)).toString("latin1"), "Adobe");
  assert.equal(adobe.body[11], 0, "transform 0: CMYK, not YCCK");
  const icc = s.filter((x) => x.m === 0xe2);
  assert.equal(icc.length, Math.ceil(ICC.length / 65519));
  const joined = Buffer.concat(icc.map((x) => { assert.equal(Buffer.from(x.body.subarray(0, 12)).toString("latin1"), "ICC_PROFILE\u0000"); return Buffer.from(x.body.subarray(14)); }));
  assert.equal(crypto.createHash("sha256").update(joined).digest("hex"), crypto.createHash("sha256").update(ICC).digest("hex"));
  const sof = s.find((x) => x.m === 0xc0).body;
  assert.equal(sof[5], 4, "four components");
  assert.equal((sof[1] << 8) | sof[2], 21); assert.equal((sof[3] << 8) | sof[4], 37);
  assert.equal(s[s.length - 1].m, 0xda);
  // without a profile: no APP2
  assert.equal(segments(E.jpegCmyk(picture(8, 8), { conv })).filter((x) => x.m === 0xe2).length, 0);
});

function tiffTags(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tags = {};
  assert.equal(Buffer.from(b.subarray(0, 4)).toString("hex"), "49492a00");
  const ifd = v.getUint32(4, true), n = v.getUint16(ifd, true);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, tag = v.getUint16(e, true);
    assert.ok(tag > last, "tags in order"); last = tag;
    tags[tag] = { type: v.getUint16(e + 2, true), count: v.getUint32(e + 4, true), v: v.getUint32(e + 8, true), at: e + 8 };
  }
  return { tags, v };
}
test("CMYK TIFF: separated, ink set CMYK, the profile and an XMP packet inside, deflate or plain", async () => {
  const img = picture(30, 10), xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/">AI</x:xmpmeta>';
  for (const deflate of [undefined, false]) {
    const b = await E.tiffCmyk(img, { icc: ICC, conv, xmp, deflate });
    const { tags } = tiffTags(b);
    assert.equal(tags[262].v & 0xffff, 5);
    assert.equal(tags[277].v & 0xffff, 4);
    assert.equal(tags[332].v & 0xffff, 1);
    assert.equal(tags[34675].count, ICC.length);
    assert.equal(Buffer.from(b.subarray(tags[34675].v, tags[34675].v + 4)).toString("hex"), Buffer.from(ICC.subarray(0, 4)).toString("hex"));
    assert.equal(Buffer.from(b.subarray(tags[700].v, tags[700].v + tags[700].count)).toString("utf8"), xmp);
    const comp = tags[259].v & 0xffff, off = tags[273].v, cnt = tags[279].v;
    assert.equal(off + cnt, b.length);
    const raw = comp === 8 ? require("zlib").inflateSync(Buffer.from(b.subarray(off, off + cnt))) : Buffer.from(b.subarray(off, off + cnt));
    assert.equal(comp, deflate === false ? 1 : 8);
    assert.deepEqual(new Uint8Array(raw), E.cmyk(img, conv));
  }
});

test("AVIF options: quality, lossless as libavif wants it", () => {
  assert.equal(E.avifOpts({ quality: 80 }).quality, 80);
  assert.equal(E.avifOpts({}).quality, 60);
  const l = E.avifOpts({ lossless: true });
  assert.equal(l.quality, 100); assert.equal(l.subsample, 3); assert.equal(l.lossless, true);
  assert.deepEqual(Object.keys(E.KINDS).sort(), ["avif", "cmykjpg", "cmyktif", "pngs"]);
});

test("the vendored encoders are the recorded files, single-threaded, no eval (the CSP)", () => {
  const sum = (f) => crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex");
  const readme = read("vendor/jsquash/README.md");
  assert.ok(readme.includes(sum("vendor/jsquash/avif/avif_enc.wasm")));
  assert.ok(readme.includes(sum("vendor/jsquash/oxipng/squoosh_oxipng_bg.wasm")));
  for (const f of ["vendor/jsquash/avif/avif_enc.js", "vendor/jsquash/oxipng/squoosh_oxipng.js", "imgenc.js"]) {
    assert.doesNotMatch(read(f), /new Function|\beval\(/, f);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "vendor/jsquash/avif/LICENSE")));
  assert.ok(fs.existsSync(path.join(ROOT, "vendor/jsquash/oxipng/LICENSE")));
  assert.match(read("CREDITS.md"), /jSquash/);
});

test("wiring: Photo Lab, its batch, Files and Atelier offer the new files; an AI picture never goes as AVIF", () => {
  const io = read("photolab/io.js");
  assert.match(io, /if \(ENC\[fmt\]\) return renderEnc\(fmt, q, scale\);/);
  assert.match(io, /if \(fmt === "avif" && aiOn\(\)\) return Promise\.reject\(new Error\("aiAvif"\)\);/);
  assert.match(io, /r\[0\]\.xmpPacket\(AI_INFO\)/, "the TIFF carries the AI mark");
  const pn = read("photolab/panels.js");
  assert.match(pn, /if \(!PL\.io\.aiOn\(\)\) fmts\.push\(\["avif"/);
  assert.match(pn, /\["cmyktif", t\("fmt\.cmyktif"\)\]/);
  assert.match(read("photolab/commands.js"), /v: \["jpg", "png", "webp", "avif", "pngs", "cmykjpg", "cmyktif"\]/);
  assert.match(read("photolab/assist.js"), /notes\.push\("aiAvif"\)/);
  assert.match(read("photolab/batch.js"), /E\.encodeCanvas\(cv, fmt, q \/ 100\)/);
  assert.match(read("files/files.js"), /window\.orosImgEnc\.encodeCanvas\(c2, o\.fmt === "png" \? "pngs" : "avif"/);
  assert.match(read("files/shrink-core.js"), /avif: "image\/avif"/);
  const at = read("atelier/io.js");
  assert.match(at, /aiIn\(doc, M\.pagesInOrder\(doc\)\) \? \[\] : \["avif"\]/);
  assert.match(at, /encodeCanvas\(cv, kind, 0\.92\)/);
  for (const k of ["fmt.avif", "fmt.pngs", "fmt.cmykjpg", "fmt.cmyktif", "hint.cmyk", "msg.aiAvif"]) {
    assert.ok(read("photolab/strings.js").split('"' + k + '"').length >= 3, k);
    assert.ok(read("i18n/de/photolab.js").includes('"' + k + '"'), k + " DE");
  }
  for (const k of ["exp.avif", "exp.cmyk", "exp.cmykHint"]) {
    assert.ok(read("atelier/core.js").split('"' + k + '"').length >= 3, k);
    assert.ok(read("i18n/de/atelier.js").includes('"' + k + '"'), k + " DE");
  }
  assert.ok(read("i18n/de/assistant.js").includes('"ed.note.aiAvif"'));
});
