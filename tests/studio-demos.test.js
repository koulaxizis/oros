// Studio demo songs (DEMO-1): three .orosstudio projects in studio/demos/
// that open from Projects › Demo songs. They are CC BY-NC-SA 4.0, not
// MIT, so the licence file, the credits and the EN/EL strings must stay.
// Run: node --test tests/*.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const B = require(path.join(ROOT, "bundle.js"));
const P = require(path.join(ROOT, "studio", "package.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const DEMOS = ["studio-trap", "studio-laiko", "studio-ambient"];
const CREDIT = "Music made in orOS Studio with NULL JSFX";

test("every demo song is an .orosstudio bundle that parses into a project", async () => {
  let n = 0;
  const newId = (k) => k + "demo" + (++n).toString(36).padStart(8, "0");
  for (const f of DEMOS) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, "studio", "demos", f + ".orosstudio")));
    assert.ok(bytes.length < 64 * 1024, f + " stays small (MIDI only)");
    const r = await B.read(bytes, { mime: "application/x-oros-studio", big: true });
    const p = P.parse(r.content, { newId, now: 1000 });
    assert.ok(p.project && p.tracks.length >= 5 && p.tracks.length <= 7, f + " tracks");
    assert.equal(p.files.length, 0, f + " needs no audio files");
    assert.ok(p.clips.length > 0, f + " clips");
  }
});

test("licence, credits and strings say CC BY-NC-SA 4.0 and the credit line", () => {
  const lic = read("studio/demos/LICENCE.txt");
  assert.ok(lic.includes(CREDIT) && lic.includes("CC BY-NC-SA 4.0") && lic.includes("NOT under the MIT"));
  assert.ok(/Studio demo songs.*CC BY-NC-SA 4\.0/.test(read("CREDITS.md")));
  assert.ok(read("shell.js").includes('by: "' + CREDIT + '", lic: "CC BY-NC-SA 4.0"'));
  assert.equal((read("translations.js").match(/"cr\.demos":/g) || []).length, 2, "cr.demos EN + EL");
  const js = read("studio/studio.js");
  for (const k of ["demo.label", "demo.trap", "demo.laiko", "demo.ambient", "demo.title", "demo.credit", "demo.fail"])
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  assert.ok(js.includes('"demo.credit": "' + CREDIT));
  DEMOS.forEach((f) => assert.ok(js.includes('"' + f + '.orosstudio"'), f + " listed"));
  assert.ok(read("studio/index.html").includes('id="proj-demos"'));
  assert.ok(read("studio/help.en.txt").includes("Demo songs") && read("studio/help.el.txt").includes("Demo τραγούδια"));
});
