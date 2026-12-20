// MUSIC-RHY (NULL JSFX inbox nulljsfx-20261216-rhythms and -20261218-bands,
// Chris approved): the orOS Assistant and orOS Gate read NULL JSFX's rhythm
// reference (studio/nullfx/rhythms.json, copied by the nullfx sync from
// null-jsfx tools/rhythms.json) with one read-only tool, music_rhythms.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const C = require("../assistant/core.js");

const style = (name, name_el) => ({ name, name_el, region: "Greece", instruments: ["lyra (lead)"], roles: "r", melody: "m", null_jsfx: "n", sources: [] });
const rh = (id, name, name_el, meter, st) => ({ id, name, name_el, region: "Greece: " + id, meter, grouping: "2+2", steps: 8, steps_per_beat: 4, tempo: [60, 90],
  confidence: "high", tracks: { conga: "x...x..." }, kit: { kick: "X...x..." }, parts: { bass: "r...l...", strum: "D.U.d.U." }, style: st });
const DATA = {
  about: "test", part_codes: { bass: "b", strum: "s" },
  styles: { laiko: style("Laiko band", "Λαϊκή κομπανία"), crete: style("Cretan band", "Κρητική κομπανία") },
  rhythms: [rh("zeibekiko", "Zeibekiko", "Ζεϊμπέκικο", "9/4", "laiko"), rh("chasapiko", "Chasapiko", "Χασάπικο", "4/4", "laiko"),
    rh("pentozali", "Pentozali", "Πεντοζάλι", "2/4", "crete"), rh("siganos", "Siganos", "Σιγανός", "2/4", "crete")]
};
const ans = (a) => JSON.parse(C.rhythmsAnswer(DATA, a).text);

test("music_rhythms: a closed, read-only schema with short strings", () => {
  const t = C.TOOL_RHYTHMS;
  assert.equal(t.name, "music_rhythms");
  assert.equal(t.params.additionalProperties, false);
  assert.deepEqual(Object.keys(t.params.properties).sort(), ["meter", "query", "style"]);
  Object.values(t.params.properties).forEach((p) => { assert.equal(p.type, "string"); assert.equal(p.maxLength, 80); });
  assert.ok(C.toolsFor({ music: true }).some((x) => x.name === "music_rhythms"));
  assert.ok(!C.toolsFor({}).some((x) => x.name === "music_rhythms"));
  const g = C.gateTools(C.toolsFor({ music: true })).find((x) => x.name === "music_rhythms");
  assert.ok(g, "offered through orOS Gate");
  assert.equal(g.annotations.readOnlyHint, true);
  assert.equal(g.annotations.destructiveHint, false);
});

test("music_rhythms: the list, full entries for a few matches, briefs for many", () => {
  const all = ans({});
  assert.equal(all.matches, 4);
  assert.deepEqual(all.rhythms.map((r) => r.id), ["zeibekiko", "chasapiko", "pentozali", "siganos"]);
  assert.equal(all.rhythms[0].tracks, undefined, "the list is brief");
  assert.deepEqual(all.styles.map((s) => s.id), ["laiko", "crete"]);
  const z = ans({ query: "ζεϊμπεκικο" });   // Greek without accents finds it
  assert.equal(z.matches, 1);
  assert.equal(z.rhythms[0].tracks.conga, "x...x...");
  assert.deepEqual(z.rhythms[0].parts, { bass: "r...l...", strum: "D.U.d.U." });
  assert.equal(z.styles.laiko.name, "Laiko band", "its band comes with it");
  assert.ok(z.codes && z.codes.parts, "the step codes come with full entries");
  assert.equal(ans({ style: "Κρητική" }).matches, 2);
  assert.equal(ans({ meter: "2/4" }).rhythms.length, 2);
  assert.equal(ans({ query: "nothing" }).matches, 0);
  assert.match(ans({ query: "nothing" }).hint, /without arguments/);
});

test("music_rhythms: at most 50 briefs and 100 KB, whatever the file holds", () => {
  const many = Object.assign({}, DATA, { rhythms: [] });
  for (let i = 0; i < 300; i++) many.rhythms.push(Object.assign(rh("r" + i, "Rhythm " + i, "Ρυθμός " + i, "7/8", "laiko"), { note: "x".repeat(2000) }));
  const r = JSON.parse(C.rhythmsAnswer(many, { meter: "7/8" }).text);
  assert.equal(r.rhythms.length, C.RHY_MAX);
  assert.equal(r.more, 250);
  const big = Object.assign({}, DATA, { rhythms: DATA.rhythms.map((x) => Object.assign({}, x, { note: "y".repeat(60000) })) });
  assert.ok(C.rhythmsAnswer(big, { style: "laiko" }).text.length <= C.RHY_BYTES);
  assert.ok(C.rhythmsAnswer({}, {}).err, "not the reference: an error, nothing guessed");
  assert.ok(C.rhythmsAnswer(DATA, { query: 5, style: null }).text, "bad arguments are ignored");
});

test("music_rhythms: the Assistant reads studio/nullfx/rhythms.json, the gate runs it in the frame, the prompt names it", () => {
  const as = read("assistant/assistant.js"), g = read("gate/gate.js");
  assert.match(as, /if \(call\.name === "music_rhythms"\) return musicRhythms\(call\.args\);/);
  assert.match(as, /fetch\("\.\.\/studio\/nullfx\/rhythms\.json"/);
  assert.equal((as.match(/music: true/g) || []).length, 2, "the Assistant's chat and the gate's frame");
  assert.ok(C.GATE_TOOLS.indexOf("music_rhythms") >= 0);
  assert.match(g, /\["mockup_render", "music_rhythms"\]/);
  assert.match(C.systemPrompt({ lang: "en", now: 0, apps: [] }), /music_rhythms gives NULL JSFX's rhythm reference/);
});

test("music_rhythms: the nullfx sync copies tools/rhythms.json, checked, and drops it when it goes", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rhy-")), src = path.join(tmp, "nj"), dst = path.join(tmp, "oros");
  fs.mkdirSync(path.join(src, "web", "runtime"), { recursive: true });
  fs.mkdirSync(path.join(src, "web", "fx"), { recursive: true });
  fs.mkdirSync(path.join(src, "tools"), { recursive: true });
  ["null-worklet.js", "eel-rt.js"].forEach((f) => fs.writeFileSync(path.join(src, "web", "runtime", f), "//"));
  fs.writeFileSync(path.join(src, "web", "fx", "index.json"), JSON.stringify({ effects: [{ id: "glue" }] }));
  fs.writeFileSync(path.join(src, "web", "fx", "glue.js"), "//");
  fs.mkdirSync(path.join(dst, ".github", "scripts"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, ".github/scripts/sync-nullfx.js"), path.join(dst, ".github/scripts/sync-nullfx.js"));
  fs.writeFileSync(path.join(dst, "sw.js"), 'const P = [\n  "studio/nullfx/runtime/eel-rt.js",\n];\n');
  const run = () => execFileSync(process.execPath, [path.join(dst, ".github/scripts/sync-nullfx.js"), src], { encoding: "utf8" });
  fs.writeFileSync(path.join(src, "tools", "rhythms.json"), JSON.stringify(DATA));
  assert.match(run(), /added   rhythms\.json/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dst, "studio/nullfx/rhythms.json"), "utf8")), DATA);
  assert.doesNotMatch(fs.readFileSync(path.join(dst, "sw.js"), "utf8"), /rhythms/, "lazy, never precached");
  fs.writeFileSync(path.join(src, "tools", "rhythms.json"), "{\"no\":1}");
  assert.throws(run, "not a rhythm reference: the sync stops");
  fs.unlinkSync(path.join(src, "tools", "rhythms.json"));
  assert.match(run(), /removed rhythms\.json/);
  fs.rmSync(tmp, { recursive: true, force: true });
});
