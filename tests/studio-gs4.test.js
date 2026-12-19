// G-S4 (inbox chat-20261207-7, Chris's cards 2026-12-07): Gate's
// studio_stems / studio_to_midi run as edit_in_app's stems / tomidi:
// Studio's own Demucs and Basic Pitch on an audio file of Claude's
// folders, on the owner's screen with progress and Stop; the files go
// into out, Undo removes them.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const K = require(path.join(ROOT, "studio/commands.js"));
const AC = require(path.join(ROOT, "assistant/core.js"));

test("stems and tomidi: checked, the one command of their list, files only", () => {
  let c = K.check([{ op: "stems", from: "/internal/Claude/Μουσική/Πού.mp3", out: "Claude/Μουσική/stems", pieces: 2 }]);
  assert.ok(c.ok, c.err);
  assert.equal(c.steps[0].pieces, 2);
  c = K.check([{ op: "tomidi", from: "/internal/Claude/a.flac", out: "Claude/x", chords: "off", sens: 4, quant: 16, bpm: 96 }]);
  assert.ok(c.ok, c.err);
  assert.match(K.check([{ op: "tomidi", from: "/internal/Claude/a.txt", out: "x" }]).err, /audio file/);
  assert.match(K.check([{ op: "stems", from: "/internal/../a.wav", out: "x" }]).err, /audio file/);
  assert.match(K.check([{ op: "stems", from: "/internal/a.wav" }]).err, /out is missing/);
  assert.match(K.check([{ op: "stems", from: "/internal/a.wav", out: "local:pc/x" }]).err, /folder of Claude's/);
  assert.match(K.check([{ op: "stems", from: "/internal/a.wav", out: "x", pieces: 3 }]).err, /4 or 2/);
  assert.match(K.check([{ op: "tomidi", from: "/internal/a.wav", out: "x", quant: 4 }]).err, /0, 8 or 16/);
  assert.match(K.check([{ op: "stems", from: "/internal/a.wav", out: "x" }, { op: "rename", title: "x" }]).err, /only command/);
  assert.deepEqual(K.preview({ docs: [] }, [""], c.steps), { n: 0, d: 0, per: [], cut: 0, notes: [], files: 2 });
  assert.equal(K.preview({ docs: [] }, [""], K.check([{ op: "stems", from: "/internal/a.wav", out: "x" }]).steps).files, 4);
  // the guide names every op and field (the Assistant and Gate read it)
  ["stems:", "tomidi:", "pieces", "chords", "sens", "quant", "bpm"].forEach((w) => assert.ok(K.GUIDE.indexOf(w) >= 0, w));
});

test("edit_in_app: stems and tomidi are designs new, like create", () => {
  const cats = { studio: K };
  const n = AC.normEdit({ app: "studio", steps: [{ op: "tomidi", from: "/internal/a.wav", out: "x" }] }, cats);
  assert.ok(n.ok, n.err);
  assert.equal(n.designs, "new");
  assert.equal(K.targets({ docs: [] }, [], "", "new", "").fresh, 1, "no project is picked");
});

test("the relay runs studio_stems / studio_to_midi as edit_in_app (screen, switch, notice, Undo are its own)", async () => {
  const R = await import(path.join(ROOT, "relay/gate.js"));
  assert.deepEqual(R.aiCall({ name: "studio_stems", arguments: { path: "/internal/Claude/Music/Πού.mp3" } }),
    { name: "edit_in_app", arguments: { app: "studio", designs: "new", steps: [{ op: "stems", from: "/internal/Claude/Music/Πού.mp3", out: "/internal/Claude/Music" }] } }, "out defaults to the file's folder");
  assert.deepEqual(R.aiCall({ name: "studio_to_midi", arguments: { path: "/internal/a.wav", polyphonic: false, sensitivity: 4, quantize: 16, bpm: 96, out: "Claude/M" } }).arguments.steps,
    [{ op: "tomidi", from: "/internal/a.wav", out: "Claude/M", chords: "off", sens: 4, quant: 16, bpm: 96 }]);
  assert.equal(R.aiCall({ name: "studio_stems", arguments: { path: "/internal/a.wav", parts: 2 } }).arguments.steps[0].pieces, 2);
  [{ path: "/internal/../a.wav" }, { path: "/internal/a.txt" }, { path: "a.wav" }, { path: "/internal/a.wav", parts: 3 }, { path: "/internal/a.wav", out: "local:pc/x" }, { path: "/internal/Mail/a.wav" }, { path: "/internal/a.wav", out: "Passwords/x" }, { path: "/internal/a.wav", out: "/internal/assistant" }].forEach((a) =>
    assert.match(R.aiCall({ name: "studio_stems", arguments: a }).err, /Nothing was started/, JSON.stringify(a)));
  [{ sensitivity: 9 }, { quantize: 4 }, { bpm: 10 }, { polyphonic: "no" }].forEach((x) =>
    assert.match(R.aiCall({ name: "studio_to_midi", arguments: Object.assign({ path: "/internal/a.wav" }, x) }).err, /Nothing was started/, JSON.stringify(x)));
  assert.equal(R.aiCall({ name: "studio_import", arguments: {} }), null);
  // relay owner: a queued job waits for an orOS that knows the steps
  assert.equal(R.minVer("edit_in_app", R.aiCall({ name: "studio_stems", arguments: { path: "/internal/a.wav" } }).arguments), R.STUDIO_AI_MV);
  assert.equal(R.minVer("edit_in_app", { app: "studio", steps: [{ op: "create" }] }), 0);
  // every call the relay makes is one Studio accepts
  const st = R.aiCall({ name: "studio_to_midi", arguments: { path: "/internal/Claude/a.wav", polyphonic: false, quantize: 8, bpm: 100 } }).arguments.steps;
  assert.ok(K.check(st).ok);
  assert.ok(K.check(R.aiCall({ name: "studio_stems", arguments: { path: "/internal/Claude/a.wav", parts: 2 } }).arguments.steps).ok);
  assert.ok(R.TOOLS.some((t) => t.name === "studio_stems") && R.TOOLS.some((t) => t.name === "studio_to_midi"));
  // KB-LINK2 / KB-PORTAL (2026-12-14): the two newest gate tools pushed them out of NEW_TOOLS (8 at most); they stay gate tools
  assert.ok(R.NEW_TOOLS.length <= 8);
  assert.equal(R.isScreenTool("edit_in_app", R.aiCall({ name: "studio_stems", arguments: { path: "/internal/a.wav" } }).arguments), true, "on the owner's screen (Chris: «Ναι, με πρόοδο και Stop»)");
});

test("Studio: reads only Claude's folders, shows progress and Stop, Undo takes the files away", () => {
  const js = read("studio/studio.js"), as = read("studio/assist.js"), gate = read("gate/gate.js"), ast = read("assistant/assistant.js");
  assert.match(js, /if \(why\) throw ajErr\(why === "outside" \? "outside" : "notAllowed"\);/, "the gate's readOk first");
  assert.match(gate, /readOk: function \(path\) \{/);
  assert.match(gate, /CF\.reach\(f, CF\.cleanFolders\(foldersEff\(\)\)\) \? "outside" : ""/);
  assert.match(js, /\$\("aj-stop"\)\.addEventListener\("click", function \(\) \{ if \(aj\.ctrl\) aj\.ctrl\.abort\(\); \}\);/);
  assert.match(read("studio/index.html"), /<dialog id="aj-dlg"/);
  assert.match(js, /aiFile: aiFile,/);
  assert.match(as, /if \(chk\.ok && \(chk\.steps\[0\]\.op === "stems" \|\| chk\.steps\[0\]\.op === "tomidi"\)\) \{ aiJob\(key, chk\.steps\[0\]\); return; \}/);
  assert.match(as, /var rec = \{ tok: newTok\(\), at: Date\.now\(\), projects: \[\], files: ex\.saved\.slice\(0, 60\) \};/, "Undo removes the saved files");
  assert.match(ast, /jobEnd\(job, \{ ok: false, c: name \+ " gave no answer in " \+ \(longer \? "4 hours" : ace \? "3 hours" : long \? "30 minutes" : "2 minutes"\)/, "a job of minutes is waited for");   // ACE-3: hours for Sound with AI; MT-ASR: 4 hours for speech to text
  // strings
  const de = read("i18n/de/studio.js"), dea = read("i18n/de/assistant.js");
  ["aj.stems", "aj.midi", "aj.hint", "aj.stop", "as.files"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  ["ed.op.stems.studio", "ed.op.tomidi.studio", "ed.f.pieces", "ed.f.chords", "ed.f.sens", "ed.f.quant"].forEach((k) => {
    assert.equal(ast.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(dea.includes('"' + k + '":'), k + " DE");
  });
});
