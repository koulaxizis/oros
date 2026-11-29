// GATE-FAST (2026-11-28): with tens of thousands of files (a computer's
// mirror in orOS Drive) the names go first. When the walk finds paths the
// last index did not list, an index of names goes at once; a file keeps
// the content links the last index had, a new one is "pending". Contents
// follow in the full index.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "../gate/gate.js"), "utf8");
function grab(re) { const m = re.exec(src); assert.ok(m, "found " + re); return m[0]; }

function load() {
  const code = [
    grab(/function fcQuick\(rows, known\) \{[\s\S]*?\n  \}\n/),
    grab(/var FC_PATHS = [^\n]*\n/),
    grab(/function fcSig\(rows\) \{[\s\S]*?\n  \}\n/),
    grab(/function fcPaths\(rows\) \{[^\n]*\n/),
    grab(/function fcNewPaths\(st, rows\) \{[\s\S]*?\n  \}\n/),
    "this.api = { quick: fcQuick, sig: fcSig, paths: fcPaths, isNew: fcNewPaths };"
  ].join("\n");
  const store = new Map();
  const box = { localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) } };
  vm.createContext(box);
  vm.runInContext(code, box);
  return box;
}
const rowsOf = (n, pre) => Array.from({ length: n }, (_, i) => ({ p: (pre || "/internal/Drive/ckDesktop/Documents/a") + "/f" + i + ".pdf", s: i, m: 1, kind: "pdf", h: i % 2 ? "ab".repeat(32) : "" }));

test("names first only for a big walk with paths the last index did not list", () => {
  const b = load(), A = b.api;
  assert.equal(A.isNew({}, rowsOf(50)), false, "a small copy is quick anyway");
  const r = rowsOf(500);
  assert.equal(A.isNew({}, r), true, "never sent");
  A.paths(r);
  assert.equal(A.isNew({}, rowsOf(500)), false, "the same paths");
  assert.equal(A.isNew({}, rowsOf(501)), true, "one more file");
  assert.equal(A.isNew({}, rowsOf(500, "/internal/Drive/ckDesktop/Documents/b")), true, "other names, same count");
});

test("a quick row keeps the last index's content links, a new one is pending", () => {
  const A = load().api, h = "cd".repeat(32);
  const q = A.quick([{ p: "/internal/Claude/a.md", s: 3, m: 9, kind: "text", h }, { p: "/internal/Drive/x/b.pdf", s: 5, m: 8, kind: "pdf", h: "" }],
    { [h + "|c"]: ["https://dl.example/1"], [h + "|t"]: ["https://dl.example/2"] });
  assert.deepEqual(JSON.parse(JSON.stringify(q[0])), { p: "/internal/Claude/a.md", s: 3, m: 9, k: "text", v: h.slice(0, 16), h, c: ["https://dl.example/1"], t: ["https://dl.example/2"] });
  assert.deepEqual(JSON.parse(JSON.stringify(q[1])), { p: "/internal/Drive/x/b.pdf", s: 5, m: 8, k: "pdf", x: "pending" });
});

test("fileCopy sends the names before it lists or uploads pieces, and keeps only linked rows in localStorage", () => {
  const body = grab(/function fileCopy\(\) \{[\s\S]*?\n  \}\n/);
  const q = body.indexOf("fcSend(k, fcIndex(CF, FC, eff, fr, quick, 0), true)"), l = body.indexOf("D.list(gid)");
  assert.ok(q > 0 && l > q, "names go before the Dropbox listing and uploads");
  assert.match(body, /filter\(function \(e\) \{ return e\.h && \(e\.c \|\| e\.t\); \}\)/);
});
