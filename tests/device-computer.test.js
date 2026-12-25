// Settings › Device: the Computer card (Q3, Soffitta wave 2 tool 10,
// Chris 2026-12-20). orOS Portable / USB answer through the System
// extension (oros-sysinfo → oros-sysinfo-done).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("the card asks only where the extension said it can, and shows checked values with textContent", () => {
  const v = read("device/view.js");
  assert.match(v, /var CARDS = \["running", "computer", "storage",/);
  assert.match(v, /var ORDER = \["running", "computer", "storage",/);
  assert.match(v, /getAttribute\("data-oros-sysinfo"\) === "1"/);
  assert.match(v, /if \(card\) card\.hidden = !P;\s+if \(!P\) \{ report\.computer = null;/);
  assert.match(v, /doc\.dispatchEvent\(new P\.CustomEvent\("oros-sysinfo", \{ detail: "get" \}\)\)/);
  assert.match(v, /doc\.addEventListener\("oros-sysinfo-done", on\);\s+setTimeout\(function \(\) \{ on\(\{ detail: "" \}\); \}, 8000\);/);
  assert.match(v, /\/\^\[0-9a-fA-F:\.\]\{2,45\}\$\/\.test\(a\)/, "only address-shaped strings");
  const sec = v.slice(v.indexOf("// ---------- 6b. Computer"), v.indexOf("// ---------- 7. Sync"));
  assert.ok(!/innerHTML/.test(sec), "no innerHTML in the card");
  for (const k of ["c.computer", "pc.os", "pc.model", "pc.cpu", "pc.cores", "pc.ram", "pc.disk", "pc.ips", "pc.up", "pc.days", "pc.copy", "pc.save", "pc.wait", "pc.fail", "pc.hint", "pc.copied", "pc.file"]) {
    assert.equal(v.split('"' + k + '":').length - 1, 2, k);
  }
  assert.match(read("settings/help.en.txt"), /- `Computer` \(only in orOS Portable/);
  assert.match(read("settings/help.el.txt"), /- `Υπολογιστής` \(μόνο στο orOS Portable/);
});

// PC-BAT (Soffitta round 2, Chris 2026-12-25): battery health and cycles.
test("the battery row shows health and cycles, and leaves junk out", () => {
  const v = read("device/view.js");
  const src = v.slice(v.indexOf("  function pcStr(v)"), v.indexOf("  function pcPlain(rows)"));
  const rowsOf = new Function("t", "bytes", "fmtDuration", src + "\nreturn pcRows;")(
    (k, o) => k + (o ? JSON.stringify(o) : ""), (n) => n + "B", (s) => s + "s");
  const bat = (b) => (rowsOf({ battery: b }).find((r) => r[0] === "pc.bat") || [])[1];
  assert.equal(bat({ healthPct: 87.6, cycles: 312 }), 'pc.batHealth{"p":87} · pc.batCycles{"n":312}');
  assert.equal(bat({ healthPct: 91 }), 'pc.batHealth{"p":91}');
  assert.equal(bat({ cycles: 40 }), 'pc.batCycles{"n":40}');
  assert.equal(bat({ healthPct: 0, cycles: 0 }), undefined, "a battery that says nothing gives no row");
  assert.equal(bat({ healthPct: 900, cycles: -3 }), undefined);
  assert.equal(bat("87"), undefined);
  assert.equal(rowsOf({}).length, 0);
  for (const k of ["pc.bat", "pc.batHealth", "pc.batCycles"]) assert.equal(v.split('"' + k + '":').length - 1, 2, k);
});
