// OFFICE-1 (ΑΥΤ-8, Chris 2026-12-22): exact layout with LibreOffice as
// an optional pack on computers only, in a window of its own.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require("../converter/anyformat.js");
const O = require("../converter/office.js");
const D = JSON.parse(read("packs.json"));

test("plan: LibreOffice only where Pandoc and the picture engine cannot", () => {
  assert.equal(A.plan("a.docx", ".odt").engine, "doc");              // Pandoc keeps what it did
  assert.equal(A.plan("a.png", ".pdf").engine, "pic");                // a picture stays a picture
  assert.deepEqual(A.plan("Report.DOCX", ".pdf"), { engine: "office", inExt: "docx", to: "pdf", mime: "application/pdf", max: A.MAX });
  assert.equal(A.plan("old.doc", ".docx").to, "docx");
  assert.equal(A.plan("old.xls", ".xlsx").engine, "office");
  assert.equal(A.plan("a.ods", ".xlsx").engine, "office");
  assert.equal(A.plan("a.ppt", ".odp").engine, "office");
  assert.equal(A.plan("a.xls", ".docx"), null);                       // a sheet never becomes a text
  assert.equal(A.plan("a.ods", ".pptx"), null);
  assert.equal(A.plan("a.xlsx", ".xlsx"), null);
  assert.equal(A.plan("a.exe", ".pdf"), null);
  assert.deepEqual(A.officeTo, [".pdf", ".xlsx", ".ods", ".odp"]);
  assert.equal(A.suggest("old.doc"), ".docx");
  assert.equal(A.suggest("old.xls"), ".xlsx");
  assert.equal(A.suggest("b.xlsx"), ".ods");
  assert.equal(A.suggest("old.ppt"), ".pptx");
  for (const e of Object.keys(A.OFFICE_READ)) assert.ok(A.from.includes(e), e);
  assert.ok(A.fromFor(".pdf").includes(".docx") && A.fromFor(".pdf").includes(".png"));
});

test("only a computer: a fine pointer that can hover and 4 GB or more where the browser says", () => {
  const win = (fine, mem) => ({ matchMedia: () => ({ matches: fine }), navigator: { deviceMemory: mem } });
  assert.equal(A.computer(win(true, 8)), true);
  assert.equal(A.computer(win(true, undefined)), true);
  assert.equal(A.computer(win(true, 2)), false);
  assert.equal(A.computer(win(false, 16)), false);
  assert.equal(A.computer({}), false);
  assert.match(A.jobId(3), /^j3-[a-z0-9]+$/);
});

test("the window takes only clean jobs", () => {
  const buf = new ArrayBuffer(10);
  assert.deepEqual(O.cleanJob({ t: "job", id: "j1-abc", inExt: "DOCX", to: "pdf", bytes: buf, name: "x.docx" }),
    { id: "j1-abc", inExt: "docx", to: "pdf", bytes: buf, name: "x.docx" });
  assert.equal(O.cleanJob({ t: "job", id: "j1-abc", inExt: "exe", to: "pdf", bytes: buf }), null);
  assert.equal(O.cleanJob({ t: "job", id: "j1-abc", inExt: "docx", to: "png", bytes: buf }), null);
  assert.equal(O.cleanJob({ t: "job", id: "<x>", inExt: "docx", to: "pdf", bytes: buf }), null);
  assert.equal(O.cleanJob({ t: "job", id: "j1-abc", inExt: "docx", to: "pdf", bytes: new ArrayBuffer(0) }), null);
  assert.equal(O.cleanJob({ t: "job", id: "j1-abc", inExt: "docx", to: "pdf", bytes: "x" }), null);
  assert.equal(O.cleanJob({ t: "hello" }), null);
  assert.equal(O.cleanJob({ t: "job", id: "j1-abc", inExt: "docx", to: "pdf", bytes: buf, name: "n".repeat(500) }).name.length, 200);
  assert.deepEqual(O.bigFiles([{ url: "https://l.test/libreoffice/assets/soffice.wasm.gz" }, { url: "https://l.test/libreoffice/assets/soffice.data.gz" }]),
    { wasm: "https://l.test/libreoffice/assets/soffice.wasm.gz", data: "https://l.test/libreoffice/assets/soffice.data.gz" });
  assert.equal(O.bigFiles([{ url: "https://l.test/libreoffice/assets/soffice.wasm.gz" }]), null);
});

test("the pack: computers only, LibreOffice from oros-models-large, orOS's own scripts unchanged with the licence", () => {
  const p = D.packs.find((x) => x.id === "office");
  assert.ok(p);
  assert.equal(p.computers, true);
  assert.deepEqual(p.large, ["libreoffice"]);
  assert.deepEqual(p.apps, ["converter"]);
  assert.deepEqual(p.local.map((l) => l.p).sort(), ["vendor/libreoffice/browser.worker.global.js", "vendor/libreoffice/soffice.js", "vendor/libreoffice/soffice.worker.js"]);
  for (const l of p.local) assert.equal(l.sha, crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, l.p))).digest("hex"));
  assert.match(read("vendor/libreoffice/LICENSE"), /Mozilla Public License Version 2\.0/);
  // No address of its own: everything it loads is given by office.js.
  for (const f of ["browser.worker.global.js", "soffice.js", "soffice.worker.js"]) {
    assert.ok(!/https?:\/\/(?!emscripten\.org)[a-z]/.test(read("vendor/libreoffice/" + f)), f);
  }
  // Settings offers it only on a computer.
  assert.match(read("settings/tools.js"), /!p\.computers \|\| computer/);
});

test("sw.js isolates the window and its scripts only", () => {
  const s = read("sw.js");
  assert.match(s, /var ISO_PAGE = "\/converter\/office\.html", ISO_DIR = "\/vendor\/libreoffice\/";/);
  assert.match(s, /Cross-Origin-Opener-Policy", "same-origin"/);
  assert.match(s, /Cross-Origin-Embedder-Policy", "require-corp"/);
  assert.match(s, /if \(isoWanted\(url\)\) \{ isoFetch\(event, request, url\); return; \}/);
  assert.ok(s.indexOf("if (isoWanted(url))") < s.indexOf("if (packFetch(event, request, url)) return;"));
  assert.match(s, /bergamot\|libreoffice\)/);
});

test("the window: no network of its own, no inline script, the Converter's strings in English and Greek", () => {
  const h = read("converter/office.html");
  assert.ok(!/<script>/.test(h));
  assert.match(h, /Content-Security-Policy/);
  const js = read("converter/office.js");
  assert.ok(!/eval\(|new Function|innerHTML/.test(js));
  // Its only request: the pack's two files, kept on this device.
  assert.deepEqual([...js.matchAll(/\bfetch\(([a-z.]+)/g)].map((m) => m[1]), ["url"]);
  const keys = [...js.matchAll(/"(office\.[a-z.]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length >= 30, "every string twice: en and el");
  for (const k of new Set(keys)) assert.equal(keys.filter((x) => x === k).length, 2, "en + el " + k);
});
