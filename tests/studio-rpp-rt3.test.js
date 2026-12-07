// RPP-RT wave RT3: the orOS Studio scripts for REAPER (studio/reaper/*.lua)
// speak the lock Studio reads (rpp.js lockState), run nothing outside
// REAPER, and the Studio help links them.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("../studio/rpp.js");

const dir = path.join(__dirname, "..", "studio", "reaper");
const lock = fs.readFileSync(path.join(dir, "orOS-Studio-lock.lua"), "utf8");
const menu = fs.readFileSync(path.join(dir, "orOS-Studio.lua"), "utf8");

test("RT3: both scripts are MIT, need no extension and start no program", () => {
  for (const s of [lock, menu]) {
    assert.match(s.split("\n").slice(0, 3).join("\n"), /MIT License/);
    assert.doesNotMatch(s, /os\.execute|io\.popen|ExecProcess|CF_|BR_|SNM_|JS_/);
  }
});

test("RT3: REAPER's lock is one Studio reads as REAPER's", () => {
  const m = lock.match(/f:write\('(\{"by":"reaper".*?)\\n'\)/);
  assert.ok(m, "the lock line");
  const now = Date.parse("2026-12-07T20:00:00Z"), s = Math.floor(now / 1000) - 30;
  const text = m[1].replace(/' \.\. esc\(me\) \.\. '/, "ckDesktop").replace(/' \.\. open\[path\] \.\. '/, String(s - 600)).replace(/' \.\. os\.time\(\) \.\. '/, String(s));
  const st = R.lockState(text, "studio-device", now);
  assert.equal(st.by, "reaper"); assert.equal(st.fresh, true); assert.equal(st.mine, false); assert.equal(st.device, "ckDesktop");
  // REAPER reads Studio's lock (ms) and keeps the same 5 minutes
  assert.match(lock, /local BEAT, FRESH = 60, 300/);
  assert.equal(R.LOCK_FRESH, 300000); assert.equal(R.LOCK_BEAT, 60000);
  assert.match(lock, /beat > 1e11 then beat = beat \/ 1000/);
  // the lock lies where Studio looks for it
  assert.match(lock, /path \.\. "\.oros-lock"/);
  assert.equal(R.lockPath("x.rpp"), "x.rpp.oros-lock");
});

test("RT3: the menu asks before it changes the project", () => {
  for (const fn of ["collect", "freeze", "startup"]) {
    const body = menu.slice(menu.indexOf("local function " + fn + "()"));
    const end = body.indexOf("\nend\n");
    const f = body.slice(0, end);
    const askAt = f.indexOf("ask("), changeAt = Math.min(...["SetMediaItemTake_Source", "Main_OnCommand(cmd", "io.open(st, \"ab\")"].map(x => { const i = f.indexOf(x); return i < 0 ? Infinity : i; }));
    assert.ok(askAt > 0 && askAt < changeAt, fn + " asks first");
  }
  // NULL JSFX is told apart as Studio's rppEffects does
  assert.match(menu, /tech\.nulljsfx\./);
});

test("RT3: the Studio help links both scripts", () => {
  for (const f of ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"]) {
    const h = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.match(h, /useoros\.online\/studio\/reaper\/orOS-Studio\.lua/, f);
    assert.match(h, /useoros\.online\/studio\/reaper\/orOS-Studio-lock\.lua/, f);
  }
});
