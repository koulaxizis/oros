// IMG-META (image tools study proposal 6): who made a picture, read and
// written in the file's XMP (imgmeta.js), with the older IPTC and EXIF
// read as a fallback; the picture's own bytes, other XMP (the AI mark)
// and Content Credentials are never touched. Also the wiring in Files
// and Photo Lab.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require("../imgmeta.js");
const IA = require("../assistant/imgai.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const b64 = (s) => new Uint8Array(Buffer.from(s, "base64"));

// 4×3 red pictures written by Pillow
const JPG = b64("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDgqKKK8M/VD//Z");
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAFElEQVR4nGM8wcXFAANMDEgAhQMAISYA4vYuch4AAAAASUVORK5CYII=");
const WEBPL = b64("UklGRh4AAABXRUJQVlA4TBEAAAAvA4AAAAdQhSJXof+BiOh/AAA=");
const WEBP = b64("UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoEAAMAAUAmJaACdLoB+AADsAD+9hNf/izkYjs83/4E78Cd+BO/8AAAAAA=");

function seg(marker, body) { const l = body.length + 2; return Buffer.concat([Buffer.from([0xff, marker, l >> 8, l & 255]), body]); }
function withSeg(jpg, s) { return new Uint8Array(Buffer.concat([Buffer.from(jpg.subarray(0, 2)), s, Buffer.from(jpg.subarray(2))])); }
// the scan data (from SOS on) of a JPEG, the IDAT of a PNG, the VP8/VP8L of a WebP
function picture(b) {
  const B = Buffer.from(b);
  if (B[0] === 0xff) return B.subarray(B.indexOf(Buffer.from([0xff, 0xda])));
  if (B[0] === 0x89) { const i = B.indexOf("IDAT"); return B.subarray(i, i + 4 + B.readUInt32BE(i - 4)); }
  const i = B.indexOf("VP8"); const at = B.indexOf("VP8 ") >= 0 ? B.indexOf("VP8 ") : B.indexOf("VP8L");
  return B.subarray(at, at + 8 + B.readUInt32LE(at + 4)) || i;
}

const F = { creator: "Χρήστος Κουλαξίζης; Anna <A&B>", copyright: "© 2026 Γλαρόλυκοι", credit: "Glarolykoi", title: "Το εξώφυλλο", description: "Line one\nline \"two\"" };

for (const [name, pic] of [["JPEG", JPG], ["PNG", PNG], ["WebP lossless", WEBPL], ["WebP", WEBP]]) {
  test(name + ": the five fields go in and come back, the picture untouched", () => {
    assert.deepEqual(M.read(pic).fields, {});
    const r = M.write(pic, F);
    assert.equal(r.how, "xmp");
    const back = M.read(r.bytes);
    assert.equal(back.kind, M.kindOf(pic));
    assert.deepEqual(back.fields, { creator: "Χρήστος Κουλαξίζης; Anna <A&B>", copyright: "© 2026 Γλαρόλυκοι", credit: "Glarolykoi", title: "Το εξώφυλλο", description: "Line one\nline \"two\"" });
    assert.deepEqual(picture(r.bytes), picture(pic), "the picture's own bytes");
    // again: one packet, replaced, not added
    const r2 = M.write(r.bytes, { credit: "Other", title: "" });
    const f2 = M.read(r2.bytes).fields;
    assert.equal(f2.credit, "Other");
    assert.equal(f2.title, undefined);
    assert.equal(f2.creator, F.creator);
    const s = Buffer.from(r2.bytes).toString("latin1");
    assert.equal(s.split("x:xmpmeta xmlns").length, 2, "one XMP packet");
    // nothing changed → same bytes
    assert.equal(M.write(r2.bytes, { credit: "Other" }).how, "same");
  });
}

test("the AI mark stays when the fields are written, and is seen", () => {
  for (const pic of [JPG, PNG, WEBP]) {
    const marked = IA.markBytes(pic, { src: "gen", tool: "orOS Photo Lab", by: "Horde" });
    assert.equal(marked.how, "xmp");
    const r = M.write(marked.bytes, { creator: "Chris", copyright: "CC BY 4.0" });
    assert.equal(r.how, "xmp");
    const back = M.read(r.bytes);
    assert.equal(back.ai, true);
    assert.equal(back.fields.creator, "Chris");
    assert.equal(back.fields.copyright, "CC BY 4.0");
    assert.equal(IA.isAIBytes(r.bytes), true);
    assert.equal(IA.markBytes(r.bytes, { src: "gen" }).how, "has");
  }
});

test("a file with Content Credentials is left alone", () => {
  const c2pa = withSeg(JPG, seg(0xeb, Buffer.from("JP\u0000\u0000\u0000\u0001jumbc2pa", "latin1")));
  const r = M.write(c2pa, { creator: "X" });
  assert.equal(r.how, "c2pa");
  assert.equal(r.bytes, c2pa);
  assert.equal(M.read(c2pa).c2pa, true);
});

test("not a picture, or a broken one, writes nothing", () => {
  assert.equal(M.write(new Uint8Array([1, 2, 3]), { creator: "X" }).how, "");
  assert.equal(M.read(new Uint8Array(0)).kind, "");
  const cut = JPG.subarray(0, 30);
  const r = M.write(cut, { creator: "X" });
  assert.ok(r.how === "" || r.how === "xmp");
});

function iptc(records) {
  const recs = Buffer.concat(records.map(([ds, v]) => { const d = Buffer.from(v, "utf8"); return Buffer.concat([Buffer.from([0x1c, 2, ds, d.length >> 8, d.length & 255]), d]); }));
  const utf = Buffer.from([0x1c, 1, 90, 0, 3, 0x1b, 0x25, 0x47]);
  const data = Buffer.concat([utf, recs]);
  const res = Buffer.concat([Buffer.from("8BIM", "latin1"), Buffer.from([4, 4, 0, 0]), Buffer.from([(data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255]), data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  return seg(0xed, Buffer.concat([Buffer.from("Photoshop 3.0\u0000", "latin1"), res]));
}
function exif(tags) {
  // little-endian TIFF, IFD0 with ASCII tags, values after the IFD
  const n = tags.length, ifdLen = 2 + n * 12 + 4;
  let off = 8 + ifdLen;
  const ents = [], vals = [];
  for (const [tag, s] of tags) {
    const v = Buffer.concat([Buffer.from(s, "utf8"), Buffer.alloc(1)]);
    const e = Buffer.alloc(12); e.writeUInt16LE(tag, 0); e.writeUInt16LE(2, 2); e.writeUInt32LE(v.length, 4);
    if (v.length <= 4) v.copy(e, 8); else { e.writeUInt32LE(off, 8); vals.push(v); off += v.length; }
    ents.push(e);
  }
  const head = Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  const cnt = Buffer.alloc(2); cnt.writeUInt16LE(n);
  return seg(0xe1, Buffer.concat([Buffer.from("Exif\u0000\u0000", "latin1"), head, cnt, ...ents, Buffer.alloc(4), ...vals]));
}

test("older IPTC and EXIF are read when the XMP has nothing, and a removal hides them", () => {
  const pic = withSeg(withSeg(JPG, iptc([[80, "Γιάννης"], [116, "© IPTC"], [5, "Τίτλος"]])), exif([[0x013b, "Exif Artist"], [0x010e, "From EXIF"]]));
  const f = M.read(pic).fields;
  assert.equal(f.creator, "Γιάννης");
  assert.equal(f.copyright, "© IPTC");
  assert.equal(f.title, "Τίτλος");
  assert.equal(f.description, "From EXIF");
  const r = M.write(pic, { creator: "New", title: "" });
  const g = M.read(r.bytes).fields;
  assert.equal(g.creator, "New", "XMP wins");
  assert.equal(g.title, undefined, "removed, though IPTC still has it");
  assert.equal(g.copyright, "© IPTC", "untouched fields still come from IPTC");
  assert.ok(Buffer.from(r.bytes).includes(Buffer.from("Photoshop 3.0")), "the IPTC block is kept");
});

test("fields are cleaned: controls gone, limits kept", () => {
  const c = M.clean({ creator: "a\u0000b\u0007c", description: "x".repeat(5000), title: "  t\r\nu  ", other: "no" });
  assert.equal(c.creator, "abc");
  assert.equal(c.description.length, M.MAX.description);
  assert.equal(c.title, "t\nu");
  assert.equal(c.other, undefined);
});

test("an XMP packet from another program keeps its own properties", () => {
  const x = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:Rating="5" dc:rights="Old"/></rdf:RDF></x:xmpmeta>';
  const out = M.merge(x, { copyright: "New", creator: "Me" });
  assert.match(out, /xmp:Rating="5"/);
  assert.doesNotMatch(out, /Old/);
  assert.match(out, /<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">New<\/rdf:li><\/rdf:Alt><\/dc:rights>/);
  assert.match(out, /<dc:creator><rdf:Seq><rdf:li>Me<\/rdf:li><\/rdf:Seq><\/dc:creator>/);
  assert.match(out, /xmlns:photoshop=/);
  assert.match(out, /<\/rdf:Description>/);
});

const PC = require("../photolab/core.js");
const CMD = require("../photolab/commands.js");

test("Photo Lab: the picture information is part of the project and has a command (parity)", () => {
  const d = PC.newDoc({ w: 100, h: 80, name: "Cover", now: 1, layerName: "Background" });
  assert.equal(PC.normDoc(d).meta, undefined);
  d.meta = { creator: " Chris ", copyright: "©\u0007 2026", other: "x", credit: 5 };
  assert.deepEqual(PC.normDoc(d).meta, { creator: "Chris", copyright: "© 2026" });
  const r = CMD.check([{ op: "meta", creator: "Χρήστος", credit: "Γλαρόλυκοι" }]);
  assert.ok(r.ok, r.err);
  const w = JSON.parse(JSON.stringify(PC.normDoc(d)));
  assert.equal(CMD.apply(w, r.steps[0], { notes: [] }), 1);
  assert.deepEqual(PC.normDoc(w).meta, { creator: "Χρήστος", copyright: "© 2026", credit: "Γλαρόλυκοι" });
  assert.equal(CMD.apply(w, r.steps[0], { notes: [] }), 0, "the same again changes nothing");
  const rm = CMD.check([{ op: "meta", remove: "copyright, title" }]).steps[0];
  assert.equal(CMD.apply(w, rm, { notes: [] }), 1);
  assert.equal(PC.normDoc(w).meta.copyright, "", "removed on purpose");
  assert.equal(PC.normDoc(w).meta.title, "", "a removal also hides the opened file's own");
  assert.equal(CMD.apply(w, rm, { notes: [] }), 0);
  assert.match(CMD.GUIDE || CMD.guide || read("photolab/commands.js"), /meta: the picture information/);
  const long = CMD.check([{ op: "meta", creator: "x".repeat(300) }]);
  if (long.ok) { CMD.apply(w, long.steps[0], { notes: [] }); assert.ok(PC.normDoc(w).meta.creator.length <= 200); }
});

test("wiring: Files has «Picture information…», Photo Lab writes it into every export after the AI mark", () => {
  const f = read("files/files.js");
  assert.match(f, /mkItem\("", "menu\.meta", metaDialog\)/);
  assert.match(f, /cleanScript\("\.\.\/imgmeta\.js"/);
  assert.match(f, /r\.how === "xmp"/);
  const io = read("photolab/io.js");
  assert.match(io, /function finish\(blob\) \{ return Promise\.resolve\(aiMark\(blob\)\)\.then\(metaPut\); \}/);
  assert.match(io, /renderOut\(fmt, q, scale\)\)\.then/);
  assert.doesNotMatch(io, /render\(fmt, q, scale\)\.then\(aiMark\)/);
  assert.match(read("photolab/assist.js"), /PL\.io\.renderOut\(s\.fmt/, "the Gate's export gets the AI mark and the information too");
  assert.match(read("photolab/recipes.js"), /PL\.io\.renderOut\(s\.fmt/);
  assert.match(io, /return metaFrom\(file\)/);
  assert.match(read("photolab/panels.js"), /\{ id: "meta", run: metaDialog, on: has \}/);
  assert.match(read("photolab/package.js"), /out\.meta = copy\(doc\.meta\)/);
  for (const k of ["menu.meta", "dlg.meta", "f.meta.creator", "f.metaMine", "hint.meta", "step.meta"]) {
    assert.ok(read("photolab/strings.js").split('"' + k + '"').length >= 3, k + " EN+EL");
    assert.ok(read("i18n/de/photolab.js").includes('"' + k + '"'), k + " DE");
  }
  for (const k of ["menu.meta", "meta.title1", "meta.save", "meta.c2pa", "meta.failed"]) {
    assert.ok(f.split('"' + k + '"').length >= 3, k + " EN+EL");
    assert.ok(read("i18n/de/files.js").includes('"' + k + '"'), k + " DE");
  }
});
