// IMG-JFIF / IMG-CONV / CANDO-1 (Chris 2026-12-26): Layout refused the
// picture «cc6dd119-….jfif» for the book «Στην καρδιά του βυθού», and the
// Assistant then said it could not convert or write pictures. Now Layout
// takes .jfif (and .jpe, .pjpeg, .pjp) as the JPEG it is, files_write with
// from makes a .jpg/.png/.webp copy of a picture, and the Assistant is told
// to use its tools before it says it can't.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const F = require(path.join(ROOT, "assistant/claudefiles.js"));
const C = require(path.join(ROOT, "assistant/core.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const BOOK = "Drive/ckDesktop/Documents/Εκδόσεις/Σε εξέλιξη/Ελένη Κολιού - Στην καρδιά του βυθού/";
const FOLDERS = ["/internal/Drive/ckDesktop/Documents"];

test("IMG-JFIF: Layout's picture and place take .jfif and the other JPEG names", () => {
  ["a.jfif", "a.JFIF", "a.jpe", "a.pjpeg", "a.pjp", "a.jpg", "a.jpeg"].forEach((n) => assert.ok(PRO.PIC.test(n), n));
  assert.ok(!PRO.PIC.test("a.jfi"));
  const c = CMD.check([{ op: "picture", frame: "it-501h4b4c002", path: BOOK + "cc6dd119-2f34-43d4-9a7d-d64b9af253ff.jfif" }]);
  assert.ok(c.ok, c.err);
  const p = CMD.check([{ op: "place", page: 1, path: BOOK + "x.jfif" }]);
  assert.ok(p.ok, p.err);
  assert.equal(PRO.pathOk(BOOK + "x.jfif", FOLDERS), "");
  assert.match(PRO.pathOk(BOOK + "x.heic", FOLDERS), /files_write with from/, "a kind it refuses names the way out");
  assert.match(CMD.check([{ op: "picture", frame: "f", path: BOOK + "x.heic" }]).err, /files_write from/);
  // every picture test of Layout's own windows (Open, Rebuild, Send to, covers, merges)
  ["layout/io.js", "layout/layout.js", "layout/port.js", "layout/rebuild.js", "layout/cover.js", "layout/mergeui.js"].forEach((f) => assert.match(read(f), /jfif/, f));
  assert.ok(F.kindOf("a.jfif") === "image", "files_read shows a .jfif as the picture it is");
});

test("IMG-CONV: planConvert makes a new .jpg/.png/.webp from a picture, never over one", () => {
  const ok = F.planConvert({ from: BOOK + "cc6dd119.jfif", path: BOOK + "cc6dd119.jpg" }, FOLDERS);
  assert.ok(ok.ok, ok.err);
  assert.equal(ok.type, "image/jpeg");
  assert.equal(ok.q, 0.92);
  assert.equal(F.planConvert({ from: BOOK + "a.avif", path: BOOK + "a.png" }, FOLDERS).type, "image/png");
  assert.equal(F.planConvert({ from: BOOK + "a.png", path: BOOK + "a.webp", quality: 80 }, FOLDERS).q, 0.8);
  assert.match(F.planConvert({ from: BOOK + "a.jfif", path: BOOK + "a.gif" }, FOLDERS).err, /\.jpg, \.png or \.webp/);
  assert.match(F.planConvert({ from: BOOK + "a.pdf", path: BOOK + "a.jpg" }, FOLDERS).err, /not a picture orOS can convert/);
  assert.match(F.planConvert({ from: BOOK + "a.jpg", path: BOOK + "a.jpg" }, FOLDERS).err, /new name/);
  assert.match(F.planConvert({ from: BOOK + "a.jfif", path: BOOK + "a.jpg", mode: "replace" }, FOLDERS).err, /new file/);
  assert.match(F.planConvert({ from: BOOK + "a.jfif", path: BOOK + "a.jpg", text: "x" }, FOLDERS).err, /only one/);
  assert.match(F.planConvert({ from: "/internal/Notes/a.jfif", path: BOOK + "a.jpg" }, FOLDERS).err, /./, "the source must be in Claude's folders too");
  // the device writes it as a new file (an upload's make step)
  const blob = { size: 10, arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)) };
  assert.equal(F.planWrite({ path: BOOK + "a.jpg", blob, mode: "create" }, { st: null }, FOLDERS, 1).step.k, "make");
  assert.match(F.planWrite({ path: BOOK + "a.jpg", blob, mode: "create" }, { st: { size: 3 }, v: "a" }, FOLDERS, 1).err, /already exists/);
  const src = read("assistant/assistant.js");
  assert.match(src, /if \(a\.from !== undefined && !a\.blob\) return cfConvert\(c, a, apps\);/);
  assert.match(src, /g\.fillStyle = "#ffffff"/, "a JPEG gets white where the picture was see-through");
});

test("IMG-CONV: files_write offers from (Assistant and orOS Gate), and the relay checks it with orOS closed", async () => {
  const fw = C.toolsFor({ files: "write" }).find((t) => t.name === "files_write");
  assert.ok(fw.params.properties.from && fw.params.properties.quality);
  assert.match(fw.description, /from instead of text converts a picture/);
  const G = await import("../relay/gate.js");
  const idx = { f: FOLDERS, w: 1, files: [{ p: "/internal/" + BOOK + "a.jfif", v: "0bd977ef1dbbf91c" }, { p: "/internal/" + BOOK + "b.jpg", v: "1bd977ef1dbbf91c" }] };
  assert.equal(G.fileChangeCheck(idx, "files_write", { from: BOOK + "a.jfif", path: BOOK + "a.jpg" }), null);
  assert.match(G.fileChangeCheck(idx, "files_write", { from: BOOK + "a.jfif", path: BOOK + "b.jpg" }), /already exists/);
  assert.match(G.fileChangeCheck(idx, "files_write", { from: BOOK + "none.jfif", path: BOOK + "c.jpg" }), /not in the copy/);
  assert.match(G.fileChangeCheck(idx, "files_write", { from: BOOK + "a.jfif", path: BOOK + "c.gif" }), /\.jpg, \.png or \.webp/);
});

test("CANDO-1: the Assistant uses its tools before it says it can't", () => {
  const sp = C.systemPrompt({ lang: "el", now: 1, apps: ["Layout (layout)"], diskWrite: true });
  assert.match(sp, /Before you tell the user you can't do something/);
  assert.match(sp, /files_write from/);
  assert.match(sp, /Never tell the user that you can't write pictures or convert them/);
  assert.doesNotMatch(C.systemPrompt({ lang: "el", now: 1, apps: ["Layout (layout)"] }), /files_write from/, "only where it may write files");
});

test("IMG-CONV: a queued conversion waits for an orOS that knows from", async () => {
  const G = await import("../relay/gate.js");
  assert.equal(G.minVer("files_write", { from: "a.jfif", path: "a.jpg" }), G.CONV_MV);
  assert.equal(G.minVer("files_write", { path: "a.md", text: "x" }), 0);
});
