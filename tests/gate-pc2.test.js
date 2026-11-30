// GATE-PC2 (2026-11-28): a Drive folder that holds only subfolders whose
// files are all in the cloud (Τιμολόγια/Έξοδα/<supplier>/…) listed empty
// at depth 1; its subfolders show down to the depth asked.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "../assistant/assistant.js"), "utf8");
function grab(re) { const m = re.exec(src); assert.ok(m, "found " + re); return m[0]; }

function walk(cloud, local) {
  const box = { V: { remoteOnly: (p) => cloud.filter((e) => e.path.indexOf(p + "/") === 0) } };
  vm.createContext(box);
  vm.runInContext("function cfVault() { return V; }\nfunction cfStat(fs, p) { return Promise.resolve({ size: 1, mtime: 1 }); }\n" + grab(/function cfWalk\(fs, path, depth\) \{[\s\S]*?\n  \}\n/) + "\nthis.walk = cfWalk;", box);
  const FS = { ls: (d) => Promise.resolve((local || {})[d] || []) };
  return (p, d) => box.walk(FS, p, d);
}
const T = "/internal/Drive/ckDesktop/Documents/Τιμολόγια";
const cloud = [
  { path: T + "/Έξοδα/Alpha Bank/ALPHA BANK 01-08-25.pdf", s: 3, m: 1 },
  { path: T + "/Έξοδα/Box Now/2026/BOX NOW 01-04-26.pdf", s: 3, m: 1 },
  { path: T + "/Έσοδα/ΤΙΜ156.pdf", s: 3, m: 1 }
];

test("depth 1 lists the cloud-only subfolders", async () => {
  const r = await walk(cloud)(T, 1);
  assert.deepEqual(Array.from(r, (x) => x.path.slice(T.length + 1) + (x.dir ? "/" : "")).sort(), ["Έξοδα/", "Έσοδα/"]);
});

test("depth 2 adds the next folders and the files at that depth, not deeper ones", async () => {
  const r = Array.from(await walk(cloud)(T, 2), (x) => x.path.slice(T.length + 1) + (x.dir ? "/" : "")).sort();
  assert.deepEqual(r, ["Έξοδα/", "Έξοδα/Alpha Bank/", "Έξοδα/Box Now/", "Έσοδα/", "Έσοδα/ΤΙΜ156.pdf"]);
});

test("a folder on the disk is listed once", async () => {
  const r = await walk(cloud, { [T]: [{ name: "Έσοδα", dir: true }] })(T, 1);
  assert.equal(r.filter((x) => x.path === T + "/Έσοδα").length, 1);
});
