// Writes the PACKS table of designkit/packs.js from the mirror's
// index (koulaxizis/oros-models assets/index.json), so the sizes and
// SHA-256 sums orOS checks are the mirror's own.
//   node designkit/make-packs.js <oros-models checkout>
"use strict";
var fs = require("fs"), path = require("path");

var dir = process.argv[2];
if (!dir) { console.error("usage: node designkit/make-packs.js <oros-models checkout>"); process.exit(2); }
var idx = JSON.parse(fs.readFileSync(path.join(dir, "assets", "index.json"), "utf8"));
var FIELDS = ["file", "size", "sha", "count", "kind", "set", "name", "lic", "by", "url", "ver"];
var lines = Object.keys(idx.packs).map(function (id) {
  var p = idx.packs[id];
  var f = FIELDS.map(function (k) { return k + ": " + JSON.stringify(p[k]); });
  // search-by-meaning vectors (assets/make-e5.js), when the mirror has them
  if (p.e5) f.push("e5: { file: " + JSON.stringify(p.e5.file) + ", size: " + p.e5.size + ", sha: " + JSON.stringify(p.e5.sha) + " }");
  return "    " + JSON.stringify(id) + ": { " + f.join(", ") + " }";
});
var file = path.join(__dirname, "packs.js");
var src = fs.readFileSync(file, "utf8");
var block = "  // PACKS-BEGIN\n  var PACKS = {\n" + lines.join(",\n") + "\n  };\n  // PACKS-END";
var out = src.replace(/ {2}\/\/ PACKS-BEGIN[\s\S]*?\/\/ PACKS-END/, block);
if (out === src && src.indexOf(block) < 0) { console.error("PACKS block not found"); process.exit(1); }
fs.writeFileSync(file, out);
console.log("packs:", lines.length);
