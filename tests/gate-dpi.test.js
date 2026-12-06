// GATE-DPI + GATE-IMG2 (Chris 2026-12-05, gaps 1 and 3 of the shared
// inbox): files_read of a picture names the dpi the file says and the size
// it prints at; Atelier's read_in_app gives a picture's pixels and the dpi
// it prints at as placed, Photo Lab's the size at 300 dpi; a picture the
// device made but could not send is counted, so the relay says so instead
// of the answer claiming a picture that never came.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const CF = require(path.join(ROOT, "assistant/claudefiles.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const CMD = require(path.join(ROOT, "atelier/commands.js"));
const PL = require(path.join(ROOT, "photolab/commands.js"));
const B = (s) => new Uint8Array(Buffer.from(s, "base64"));

// First bytes of real files (written by Pillow): enough to hold the resolution.
const PNG300 = "iVBORw0KGgoAAAANSUhEUgAAAxoAAASnCAIAAADt0ZkgAAAACXBIWXMAAC4jAAAuIwF4pT92AAAUfklEQVR4nA==";
const PNG_NONE = "iVBORw0KGgoAAAANSUhEUgAAAxoAAASnCAIAAADt0ZkgAAAUfklEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const JPG150 = "/9j/4AAQSkZJRgABAQEAlgCWAAD/2wBDAAgGBgcGBQg=";
const JPG_EXIF300 = "/9j/4AAQSkZJRgABAQEASABIAAD/4QBKRXhpZgAATU0AKgAAAAgAAwEaAAUAAAABAAAAMgEbAAUAAAABAAAAOgEoAAMAAAABAAIAAAAAAAAAAAEsAAAAAQAAASwAAAAB/9sAQwAIBgY=";
const WEBP = "UklGRuYBAABXRUJQVlA4INoBAABQNgCd";

test("the dpi a picture file names: PNG pHYs, JPEG JFIF, JPEG EXIF over JFIF, TIFF; none is null", () => {
  assert.deepEqual(CF.imageDpi(B(PNG300)), { x: 300, y: 300, from: "png pHYs" });
  assert.equal(CF.imageDpi(B(PNG_NONE)), null, "IDAT before any pHYs");
  assert.deepEqual(CF.imageDpi(B(JPG150)), { x: 150, y: 150, from: "jpeg jfif" });
  assert.deepEqual(CF.imageDpi(B(JPG_EXIF300)), { x: 300, y: 300, from: "jpeg exif" }, "EXIF 300 wins over JFIF 72");
  assert.equal(CF.imageDpi(B(WEBP)), null);
  // a little-endian TIFF in centimetres: 118.11 px/cm = 300 dpi
  const t = Buffer.alloc(80);
  t.write("II", 0); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4); t.writeUInt16LE(3, 8);
  const ent = (i, tag, type, val) => { const e = 10 + i * 12; t.writeUInt16LE(tag, e); t.writeUInt16LE(type, e + 2); t.writeUInt32LE(1, e + 4); t.writeUInt32LE(val, e + 8); };
  ent(0, 0x011A, 5, 50); ent(1, 0x011B, 5, 58); ent(2, 0x0128, 3, 3);
  t.writeUInt32LE(11811, 50); t.writeUInt32LE(100, 54); t.writeUInt32LE(11811, 58); t.writeUInt32LE(100, 62);
  assert.deepEqual(CF.imageDpi(new Uint8Array(t)), { x: 300, y: 300, from: "tiff" });
  t.writeUInt16LE(1, 10 + 2 * 12 + 8);   // unit 1 = no absolute unit
  assert.equal(CF.imageDpi(new Uint8Array(t)), null);
  // damaged or cut files never throw
  for (const s of [PNG300.slice(0, 40), JPG_EXIF300.slice(0, 60), "", "AAAA"]) assert.doesNotThrow(() => CF.imageDpi(B(s)));
  assert.equal(CF.imageDpi(null), null);
});

test("the size a picture prints at", () => {
  assert.equal(CF.printMm(794, 1191, 300), "67.2 × 100.8 mm");
  assert.equal(CF.printMm(2480, 3508, 300), "210 × 297 mm");
  assert.equal(CF.printMm(0, 10, 300), "");
});

test("files_read of a picture adds dpi, print_size and print_at_300dpi; through the Gate it says what it sent", () => {
  const a = read("assistant/assistant.js");
  assert.match(a, /function picPrint\(blob, dims, head\)/);
  assert.match(a, /blob\.slice\(0, 65536\)/, "only the first 64 KB are read for it");
  assert.match(a, /head\.print_at_300dpi = CF\.printMm/);
  assert.match(a, /head\.dpi = "none in the file/);
  assert.match(a, /if \(GATE\) \{\s*head\.sent = r\.type/);
  assert.match(a, /If no picture follows this text, it did not reach you: read it again with ocr: true for its text, or files_link for a download link/);
  assert.match(read("assistant/core.js"), /with its pixels, the dpi the file names and the size it prints at \(also at 300 dpi\)/);
});

test("Atelier: a picture's pixels and, on a print design, the dpi it prints at as placed", () => {
  const d = AX.newDesign({ name: "Flyer", w: M.fromUnit(210, "mm"), h: M.fromUnit(297, "mm"), unit: "mm", pages: 1 }, 1000);
  const pg = M.pagesInOrder(d)[0].id;
  // 1600 px across 400 pt (5.56 inches): 288 dpi
  AX.addItem(d, pg, { k: "photo", a: "a".repeat(64) + ".jpg", nm: "a.jpg", iw: 1600, ih: 1200, x: 10, y: 10, w: 400, h: 300 }, 1000);
  // cover (fill) crops: 397×595 px in a 300×300 pt frame → scale max(300/397, 300/595) → 95 dpi
  AX.addItem(d, pg, { k: "photo", a: "b".repeat(64) + ".jpg", nm: "b.jpg", iw: 397, ih: 595, x: 10, y: 400, w: 300, h: 300 }, 1000);
  const els = CMD.outline(d).pages[0].elements;
  assert.equal(els[0].pixels, "1600x1200");
  assert.equal(els[0].dpi, 288);
  assert.equal(els[1].pixels, "397x595");
  assert.equal(els[1].dpi, 95);
  assert.equal(CMD.placedPpi({ iw: 100, ih: 100, w: 72, h: 72, fit: "custom", isc: 0.24 }), 300);
  assert.equal(CMD.placedPpi({ iw: 100, ih: 50, w: 72, h: 72, fit: "fit" }), 100);
  assert.equal(CMD.placedPpi({ iw: 0, ih: 0, w: 72, h: 72 }), 0);
  // a screen design (px) has pixels but no dpi
  const s = AX.newDesign({ name: "Post", w: 1080, h: 1080, unit: "px", pages: 1 }, 1000);
  AX.addItem(s, M.pagesInOrder(s)[0].id, { k: "photo", a: "c".repeat(64) + ".jpg", nm: "c.jpg", iw: 800, ih: 800, x: 0, y: 0, w: 1080, h: 1080 }, 1000);
  const e = CMD.outline(s).pages[0].elements[0];
  assert.equal(e.pixels, "800x800");
  assert.equal(e.dpi, undefined);
});

test("Photo Lab: the size the picture prints at 300 dpi", () => {
  assert.equal(PL.outline({ name: "A4", w: 2480, h: 3508, layers: [] }).print_at_300dpi, "210 × 297 mm");
});

test("GATE-IMG2: a picture the device made but could not send is counted, and the relay says so", async () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(made > \(img \? img\.length : 0\)\) out\.imgx = made - \(img \? img\.length : 0\);/);
  // the frame's answer keeps its pictures on the way to onCall (they were dropped here)
  const runCopy = g.slice(g.indexOf("var out = { ok: !!r.ok, c: r.c || \"\""), g.indexOf("return out;", g.indexOf("var out = { ok: !!r.ok, c: r.c || \"\"")));
  assert.match(runCopy, /if \(r\.ok && name === "files_read" && Array\.isArray\(r\.img\) && r\.img\.length\) out\.img = r\.img;/);
  assert.match(g, /\{ delete out\.img; out\.imgx = \(out\.imgx \|\| 0\) \+ img\.length;/, "the size cap counts what it took out");
  const G = await import("../relay/gate.js");
  assert.equal(G.imgLost(2), 2);
  assert.equal(G.imgLost(99), G.IMG_MAX);
  for (const x of [0, -1, 1.5, "2", null, undefined]) assert.equal(G.imgLost(x), 0);
  const r = read("relay/gate.js");
  assert.match(r, /pics\.dropped \+= imgLost\(ans\.imgx\)/);
  assert.match(r, /if \(ans && ans\.imgx !== undefined\) delete ans\.imgx;/);
  assert.match(G.imgNote(1)[0].text, /could not be passed through orOS Gate/);
});
