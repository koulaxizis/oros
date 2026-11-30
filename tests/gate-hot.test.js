// GATE-HOT (Chris 2026-11-28): with orOS closed the copy keeps the folders
// a routine reads. A granted Drive is grouped per computer folder's
// subfolder, and the folders Claude listed or read lately go first.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
const body = src.slice(src.indexOf("  // GATE-PC: { …, files: [{ p, … }] }"), src.indexOf("  function fcBytes(r) {"));

function load() {
  const store = {};
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const f = new Function("localStorage",
    "function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }\n" +
    "function readJSON(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }\n" +
    "function writeJSON(k, v) { localStorage.setItem(k, JSON.stringify(v)); }\n" +
    body + "\nreturn { fcOrder, fcTops, fcTop, fcHotAdd, fcHot };")(localStorage);
  f.store = store;
  return f;
}

const R = "/internal/Drive", P = R + "/ckDesktop";

function tree() {
  const files = [];
  for (let i = 0; i < 40; i++) files.push({ p: P + "/Documents/ComfyUI/m/" + i + ".py" });
  for (let i = 0; i < 20; i++) files.push({ p: P + "/Documents/Τιμολόγια/Έσοδα/" + i + ".pdf" });
  for (let i = 0; i < 5; i++) files.push({ p: P + "/Documents/Fax/" + i + ".tif" });
  for (let i = 0; i < 3; i++) files.push({ p: R + "/ckMobile/Camera backup/" + i + ".jpg" });
  return files;
}

test("GATE-HOT: a granted Drive is grouped by each computer folder's subfolder", () => {
  const f = load();
  assert.equal(f.fcTop(P + "/Documents/Τιμολόγια/Έσοδα/1.pdf", [R]), P + "/Documents/Τιμολόγια");
  assert.equal(f.fcTop(P + "/Documents/a.pdf", [R]), P + "/Documents");
  assert.equal(f.fcTop(P + "/Documents/Τιμολόγια/1.pdf", [P]), P + "/Documents/Τιμολόγια");
  assert.equal(f.fcTop("/internal/Claude/orOS/a/b.md", ["/internal/Claude/orOS"]), "/internal/Claude/orOS/a");
  const files = tree();
  f.fcOrder(files, [R]);
  assert.match(files[0].p, /Camera backup/);
  assert.match(files[3].p, /Fax/);
  assert.match(files[8].p, /Τιμολόγια/);
  assert.match(files[files.length - 1].p, /ComfyUI/);
  assert.deepEqual(Array.from(f.fcTops(files.slice(28), [R])), [P + "/Documents/ComfyUI"], "a cut names ComfyUI, not the whole computer");
});

test("GATE-HOT: folders Claude used lately go first", () => {
  const f = load();
  f.fcHotAdd("files_list", { path: "Drive/ckDesktop/Documents/ComfyUI/" });
  f.fcHotAdd("files_read", { path: "/internal/Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα/3.pdf" });
  f.fcHotAdd("files_list", { path: "../etc" });
  f.fcHotAdd("files_list", {});
  assert.deepEqual(Array.from(f.fcHot()).sort(), [P + "/Documents/ComfyUI", P + "/Documents/Τιμολόγια/Έσοδα"].sort());
  const files = tree();
  f.fcOrder(files, [R], f.fcHot());
  assert.ok(files.slice(0, 60).every((e) => /ComfyUI|Τιμολόγια/.test(e.p)), "used folders first");
  assert.ok(files.every((e) => !("__h" in e) && !("__t" in e)), "no helper fields left");
});

test("GATE-HOT: old and extra entries drop", () => {
  const f = load();
  const old = Date.now() - 61 * 864e5, h = { [P + "/Old"]: old };
  for (let i = 0; i < 60; i++) h[P + "/F" + i] = Date.now() - i * 1000;
  f.store["oros-gate-fhot"] = JSON.stringify(h);
  assert.ok(!f.fcHot().includes(P + "/Old"));
  f.fcHotAdd("files_list", { path: "Drive/ckDesktop/New" });
  const kept = JSON.parse(f.store["oros-gate-fhot"]);
  assert.equal(Object.keys(kept).length, 50);
  assert.ok(P + "/New" in kept && !(P + "/Old" in kept));
});

test("GATE-HOT: onCall records successful file reads and the cut uses them", () => {
  assert.match(src, /FILE_READ\.indexOf\(q\.n\) >= 0\) fcHotAdd\(q\.n, q\.a\)/);
  assert.match(src, /fcShards\(idx, fcHot\(\)\)/);   // FSH-1: the cut is per subfolder now
});
