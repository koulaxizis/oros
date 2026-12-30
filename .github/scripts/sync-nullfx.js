#!/usr/bin/env node
// Copies the web version of NULL JSFX (koulaxizis/null-jsfx, web/) into
// studio/nullfx/ and rewrites the studio/nullfx block of sw.js PRECACHE_URLS.
// Only the runtime and fx/index.json are precached. The effect files
// (fx/<id>.js, several MB together) are lazy: sw.js keeps each one in its
// "oros-nullfx" cache the first time Studio loads it, across releases, so
// an effect opened once stays available offline without growing the
// precache with every new effect.
//
//   node .github/scripts/sync-nullfx.js <path to a null-jsfx checkout>
//
// Only generated files are copied: web/runtime/*.js, web/fx/*.js and
// web/fx/index.json (and web/fx/params.json, the parameter map; tools/rhythms.json, the rhythm reference), for the effects, the instruments ("instruments"
// in index.json, played by MIDI on instrument tracks) and the MIDI effects
// ("midi", which sit above an instrument and change its notes). A plugin that left
// index.json is removed. Prints a summary line per added, changed and
// removed file; exits 1 on bad input.
// Used by .github/workflows/sync-nullfx.yml.
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const DEST = path.join(ROOT, "studio", "nullfx");
const ID_RE = /^[a-z0-9_]{1,40}$/;

function fail(msg) { console.error("sync-nullfx: " + msg); process.exit(1); }

const src = process.argv[2];
if (!src) fail("usage: sync-nullfx.js <null-jsfx checkout>");
const web = path.join(path.resolve(src), "web");
let index;
try { index = JSON.parse(fs.readFileSync(path.join(web, "fx", "index.json"), "utf8")); }
catch (e) { fail("cannot read web/fx/index.json: " + e.message); }
if (!index || !Array.isArray(index.effects) || !index.effects.length) fail("index.json has no effects");
if (index.instruments != null && !Array.isArray(index.instruments)) fail("index.json instruments is not a list");
if (index.midi != null && !Array.isArray(index.midi)) fail("index.json midi is not a list");
const ids = index.effects.concat(index.instruments || [], index.midi || []).map((e) => e && e.id);
ids.forEach((id) => { if (typeof id !== "string" || !ID_RE.test(id)) fail("bad effect id " + JSON.stringify(id)); });
if (new Set(ids).size !== ids.length) fail("duplicate plugin ids");

const runtime = fs.readdirSync(path.join(web, "runtime")).filter((f) => /^[a-z0-9-]+\.js$/.test(f)).sort();
if (runtime.indexOf("null-worklet.js") < 0 || runtime.indexOf("eel-rt.js") < 0) fail("web/runtime is incomplete");

// Wanted files, relative to studio/nullfx/; the precached ones in the
// order sw.js lists them.
const precached = runtime.map((f) => "runtime/" + f).concat(["fx/index.json"]);
// FX-MAP: fx/params.json (the parameter map, NULL JSFX 4.2.2+), lazy:
// Studio reads it with the first REAPER project
const wanted = precached.concat(ids.slice().sort().map((id) => "fx/" + id + ".js"),
  fs.existsSync(path.join(web, "fx", "params.json")) ? ["fx/params.json"] : []);

const log = [];
wanted.forEach((rel) => {
  const from = path.join(web, rel), to = path.join(DEST, rel);
  if (!fs.existsSync(from)) fail("missing " + rel);
  const data = fs.readFileSync(from);
  const old = fs.existsSync(to) ? fs.readFileSync(to) : null;
  if (old && old.equals(data)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, data);
  log.push((old ? "changed " : "added   ") + rel);
});
["runtime", "fx"].forEach((dir) => {
  const abs = path.join(DEST, dir);
  if (!fs.existsSync(abs)) return;
  fs.readdirSync(abs).forEach((f) => {
    const rel = dir + "/" + f;
    if (wanted.indexOf(rel) < 0 && /\.(js|json)$/.test(f)) { fs.unlinkSync(path.join(abs, f)); log.push("removed " + rel); }
  });
});

// MUSIC-RHY: NULL JSFX's rhythm reference (null-jsfx tools/rhythms.json,
// NULL JSFX 4.5+), lazy: the Assistant's music_rhythms reads it. Only a
// JSON object with a rhythms list is copied.
const rhySrc = path.join(path.resolve(src), "tools", "rhythms.json"), rhyDst = path.join(DEST, "rhythms.json");
if (fs.existsSync(rhySrc)) {
  const data = fs.readFileSync(rhySrc);
  let j = null;
  try { j = JSON.parse(data.toString("utf8")); } catch (e) { fail("tools/rhythms.json is not JSON: " + e.message); }
  if (!j || !Array.isArray(j.rhythms) || !j.styles || typeof j.styles !== "object") fail("tools/rhythms.json has no rhythms or styles");
  const old = fs.existsSync(rhyDst) ? fs.readFileSync(rhyDst) : null;
  if (!old || !old.equals(data)) { fs.writeFileSync(rhyDst, data); log.push((old ? "changed " : "added   ") + "rhythms.json"); }
} else if (fs.existsSync(rhyDst)) { fs.unlinkSync(rhyDst); log.push("removed rhythms.json"); }

// sw.js: replace the contiguous run of "studio/nullfx/..." precache lines.
// "studio/nullfx/rhythms.json" is not this script's: the sync never adds it
// (lazy), but sw.js lists it among the Studio files so Studio's rhythm panel
// works offline (#1616); it stays where it stands (NFX-RHY, a 4.8 sync
// stopped on "not contiguous" because of it).
const swPath = path.join(ROOT, "sw.js");
const lines = fs.readFileSync(swPath, "utf8").split("\n");
const isFx = (l) => /^\s*"studio\/nullfx\//.test(l) && !/^\s*"studio\/nullfx\/rhythms\.json"/.test(l);
const first = lines.findIndex(isFx);
if (first < 0) fail("sw.js has no studio/nullfx precache lines");
let last = first;
while (last + 1 < lines.length && isFx(lines[last + 1])) last++;
if (lines.slice(last + 1).some(isFx)) fail("sw.js studio/nullfx lines are not contiguous");
const indent = lines[first].match(/^\s*/)[0];
const block = precached.map((rel) => indent + '"studio/nullfx/' + rel + '",');
const before = lines.slice(first, last + 1).join("\n");
if (before !== block.join("\n")) {
  lines.splice(first, last - first + 1, ...block);
  fs.writeFileSync(swPath, lines.join("\n"));
  log.push("changed sw.js precache (" + block.length + " studio/nullfx files; effects load on first use)");
}

console.log(log.length ? log.join("\n") : "studio/nullfx is up to date");
console.log("effects: " + index.effects.length + ", instruments: " + (index.instruments || []).length + ", MIDI effects: " + (index.midi || []).length);
