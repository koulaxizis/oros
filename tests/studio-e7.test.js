// STUDIO-DAW E7: the reference track. A project keeps a finished song to
// compare with; it is never a track (no export, stems or measurement), it
// plays in time with the song for A/B at the song's loudness, and its
// tonal balance stands next to the mix's.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));

test("ref on a project: normalised, bounded, optional", () => {
  const p = (ref) => S.normProject({ id: "pe7song01", m: 1, name: "S", ref });
  assert.deepEqual(p({ path: "/internal/Studio/audio/rabc-Ref.mp3", name: "Ref", dur: 212.5, i: -8.71, off: 1.25 }).ref,
    { path: "/internal/Studio/audio/rabc-Ref.mp3", name: "Ref", dur: 212.5, off: 1.25, i: -8.71 });
  assert.equal(p(undefined).ref, undefined);
  assert.equal(p({ path: "/internal/Studio/../x.mp3" }).ref, undefined, "no step up");
  assert.equal(p({ path: "/internal/Other/x.mp3" }).ref, undefined, "only Studio's folder");
  assert.equal(p({ path: "/internal/Studio/a.wav", i: -300 }).ref.i, undefined, "silence has no loudness");
  assert.equal(p({ path: "/internal/Studio/a.wav" }).ref.off, 0);
});

test("loudness match, time and tonal balance", () => {
  assert.equal(S.refGainDb(-14, -8), -6, "a louder reference is turned down");
  assert.equal(S.refGainDb(-14, -60), 24, "at most 24 dB up");
  assert.equal(S.refGainDb(null, -8), 0, "unknown: its own level");
  assert.equal(S.refAt({ off: 2 }, 10), 12);
  assert.equal(S.refAt(null, 10), 10);
  const flat = [[31.5, -30], [40, -20], [1000, -20], [16000, -20], [20000, -90]];
  assert.deepEqual(S.tonalBalance(flat), [[40, 0], [1000, 0], [16000, 0]]);
  assert.deepEqual(S.tonalBalance([[100, -10], [1000, -20], [10000, -30]]), [[100, 10], [1000, 0], [10000, -10]], "against the mean, at any loudness");
});

test("never in the mix: Studio plays it past the master, the outline says it is for listening", () => {
  const js = read("studio/studio.js");
  assert.match(js, /analyser\.connect\(abOut\); abOut\.connect\(actx\.destination\);/, "A/B silences the mix after the meter");
  assert.match(js, /if \(!rf\.g\) \{ rf\.g = a\.createGain\(\); rf\.g\.connect\(a\.destination\); \}/, "the reference goes straight to the speakers");
  assert.ok(!/rf\.(src|buf)[^\n]*oc\./.test(js), "no offline render touches it");
  const fn = js.slice(js.indexOf("  function renderMix("), js.indexOf("  function mixParts("));
  assert.ok(!/ref/.test(fn), "renderMix knows no reference");
  const o = CMD.outline({ store: S.mergeStudio({ projects: [{ id: "pe7song01", m: 1, name: "S", ref: { path: "/internal/Studio/a.mp3", name: "Hit", i: -9 } }] }, null), id: "pe7song01" });
  assert.deepEqual(o.reference, { name: "Hit", lufsI: -9 });
});

test("Studio: A/B on the transport, the panel in Loudness, strings and help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html");
  ["ab-btn", "ld-refbox", "ld-refoff", "ld-tbsec", "ld-tb", "ld-tbline"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  const ids = (html.match(/id="[^"]+"/g) || []);
  assert.equal(ids.length, new Set(ids).size, "no id twice in Studio's page");
  const de = read("i18n/de/studio.js");
  (js.match(/t\("rf\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1)).concat(["rf.ab", "rf.hint", "rf.offset", "rf.tb"]).forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  [["studio/help.en.txt", "Reference track"], ["studio/help.el.txt", "Κομμάτι αναφοράς"], ["i18n/de/help/studio.txt", "Referenzspur"]]
    .forEach(([f, h]) => assert.match(read(f), new RegExp("^## " + h + "$", "m"), f));
});
