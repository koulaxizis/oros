// Α5 weekly PC tests (Chris 2026-12-24): the REAPER round trip pack.
// The pack must be made from the real Studio code, the same bytes every
// run, and its way back must catch a value REAPER changed.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const P = require("../tools/pc-tests/reaper-pack.js");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "reaper-pack-"));

test("Α5: the pack is made, the same bytes twice, with every file the PC needs", () => {
  const a = tmp(), b = tmp();
  P.make(a); P.make(b);
  for (const f of ["studio.rpp", "expect.lua", "expect.json", "check.lua"]) {
    assert.ok(fs.existsSync(path.join(a, f)), f);
    assert.equal(fs.readFileSync(path.join(a, f), "utf8"), fs.readFileSync(path.join(b, f), "utf8"), f + " is deterministic");
  }
  const rpp = fs.readFileSync(path.join(a, "studio.rpp"), "utf8");
  assert.ok(rpp.includes("<MASTERFXLIST") && rpp.includes("tech.nulljsfx.maximizer"));
  assert.ok(rpp.includes("<PARMENV 0:0 -100 100 0 \"Filter / DJ Filter / filter\""));
  assert.ok(!/<SOURCE|<JS |<VST/.test(rpp), "CLAP only, no media: REAPER asks nothing");
  P.FILES.forEach((f) => assert.ok(fs.existsSync(path.join(__dirname, "..", f)), f + " exists for the PC download"));
});

test("Α5: expect.lua names every effect as REAPER does and is balanced Lua", () => {
  const d = tmp(); P.make(d);
  const lua = fs.readFileSync(path.join(d, "expect.lua"), "utf8");
  assert.equal((lua.match(/\{/g) || []).length, (lua.match(/\}/g) || []).length);
  for (const n of ["Maximizer", "Delay", "DJ Filter", "Glue Comp", "Reverb"]) assert.ok(lua.includes(`"CLAP: ${n} (NULL JSFX)"`), n);
  assert.match(lua, /name = "Threshold", norm = 0\.4375, v = -22\.5/);
  assert.match(lua, /name = "Drums", depth = -1, sends = 1/);
});

test("Α5: the way back passes on an untouched save and catches a changed value", () => {
  const d = tmp(); P.make(d);
  const rpp = fs.readFileSync(path.join(d, "studio.rpp"), "utf8");
  fs.writeFileSync(path.join(d, "reaper.rpp"), rpp);
  assert.deepEqual(P.back(d), []);
  // REAPER moved the Delay time from 375 to 380 ms: the DPF state says so
  const bad = rpp.replace(/(<CLAP "CLAP: Delay[\s\S]*?<STATE\r\n\s*)(\S+)/, (m, pre, b64) =>
    pre + Buffer.from(Buffer.from(b64, "base64").toString("latin1").replace("time\x00375", "time\x00380"), "latin1").toString("base64"));
  assert.notEqual(bad, rpp);
  fs.writeFileSync(path.join(d, "reaper.rpp"), bad);
  const f = P.back(d);
  assert.ok(f.some((x) => /tracks\.1\.fx\.0\.s\.1: 375 expected, 380 found/.test(x)), f.join("\n"));
  // and a lost send
  fs.writeFileSync(path.join(d, "reaper.rpp"), rpp.replace(/\s*AUXRECV[^\r\n]*/, ""));
  assert.ok(P.back(d).some((x) => /snd/.test(x)));
});
