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
    assert.ok(read("i18n/de/device.js").includes('"' + k + '":'), k + " DE");
  }
  assert.match(read("settings/help.en.txt"), /- `Computer` \(only in orOS Portable/);
  assert.match(read("settings/help.el.txt"), /- `Υπολογιστής` \(μόνο στο orOS Portable/);
});
