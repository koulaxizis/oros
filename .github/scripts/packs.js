// Writes the size and SHA-256 of every local file in packs.json
// (PACKS-1). Run after a vendor/ file of a pack changes:
//   node .github/scripts/packs.js
// tests/packs.test.js fails until packs.json matches the files.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..", "..");
const file = path.join(ROOT, "packs.json");
const d = JSON.parse(fs.readFileSync(file, "utf8"));
function info(p) {
  const b = fs.readFileSync(path.join(ROOT, p));
  return { p, size: b.length, sha: crypto.createHash("sha256").update(b).digest("hex") };
}
for (const pack of d.packs) pack.local = (pack.local || []).map((l) => info(l.p));
fs.writeFileSync(file, JSON.stringify(d, null, 1) + "\n");
console.log("packs.json: " + d.packs.length + " packs");
