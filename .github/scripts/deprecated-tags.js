#!/usr/bin/env node
// ============================================================
// orOS Maps — deprecated tags for the checks before upload (maps wave E4).
//
// Copies the iD tagging schema's list of replaced tags
// (https://github.com/openstreetmap/id-tagging-schema, data/deprecated.json,
// ISC licence) into maps/deprecated-tags.json:
//   node .github/scripts/deprecated-tags.js <deprecated.json> [out.json]
// Only string keys and values are kept; the order is the schema's.
// Deterministic: the same input writes the same bytes.
// ============================================================
"use strict";
const fs = require("fs");
const path = require("path");

function build(raw) {
  const list = [];
  (Array.isArray(raw) ? raw : []).forEach((x) => {
    if (!x || !x.old || typeof x.old !== "object") return;
    const old = {};
    Object.keys(x.old).forEach((k) => { if (typeof x.old[k] === "string") old[k] = x.old[k]; });
    if (!Object.keys(old).length) return;
    const e = { old };
    if (x.replace && typeof x.replace === "object") {
      const rep = {};
      Object.keys(x.replace).forEach((k) => { if (typeof x.replace[k] === "string") rep[k] = x.replace[k]; });
      if (Object.keys(rep).length) e.replace = rep;
    }
    list.push(e);
  });
  return { source: "https://github.com/openstreetmap/id-tagging-schema (data/deprecated.json)", license: "ISC, iD contributors", list };
}

if (require.main === module) {
  const src = process.argv[2];
  const out = process.argv[3] || path.join(__dirname, "../../maps/deprecated-tags.json");
  if (!src) { console.error("usage: deprecated-tags.js <deprecated.json> [out.json]"); process.exit(2); }
  const j = build(JSON.parse(fs.readFileSync(src, "utf8")));
  if (j.list.length < 100) { console.error("only " + j.list.length + " entries: refusing to write"); process.exit(1); }
  fs.writeFileSync(out, JSON.stringify(j) + "\n");
  console.log(out + ": " + j.list.length + " entries");
}
module.exports = { build };
