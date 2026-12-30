// RT-LOG (Chris 2026-12-27): one technical line a routine run, in a
// Claude folder on the orOS disk, never the routine's text, data or answer.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const RT = require("../assistant/routines.js");

const SRC = fs.readFileSync(path.join(__dirname, "..", "assistant", "assistant.js"), "utf8");

test("rt-log: the folder is the one named orOS, else the first", () => {
  assert.equal(RT.logFolder(["/internal/Claude/Audio Works", "/internal/Claude/orOS", "/internal/Drive"]), "/internal/Claude/orOS");
  assert.equal(RT.logFolder(["/internal/Work/OROS"]), "/internal/Work/OROS");
  assert.equal(RT.logFolder(["/internal/Claude/Notes", "/internal/Drive"]), "/internal/Claude/Notes");
  assert.equal(RT.logFolder(["/internal/Claude/orOS-old"]), "/internal/Claude/orOS-old");
  assert.equal(RT.logFolder([]), "");
  assert.equal(RT.logFolder(null), "");
});

test("rt-log: one file a month and device", () => {
  const at = new Date(2026, 11, 27, 21, 0, 3).getTime();
  assert.equal(RT.logPath("/internal/Claude/orOS", at, "ab12cd34ef56"), "/internal/Claude/orOS/Logs/routines-2026-12-ab12cd34.log");
  assert.equal(RT.logPath("/internal/Claude/orOS/", new Date(2027, 0, 1, 0, 1).getTime(), ""), "/internal/Claude/orOS/Logs/routines-2027-01-device.log");
  assert.equal(RT.logPath("/internal/Claude/orOS", at, "../x"), "/internal/Claude/orOS/Logs/routines-2026-12-x.log");
  assert.equal(RT.logPath("", at, "ab12"), "");
});

test("rt-log: the line holds the technical fields only, one line, no pipes", () => {
  const at = new Date(2026, 11, 27, 21, 0, 3).getTime();
  const l = RT.logLine({ at, id: "rtplevening", name: "End of the day", dev: "ab12cd34", prov: "cfai",
    model: "@cf/mistralai/mistral-small-3.1-24b-instruct", st: "ok", tok: 12345, ms: 41250, why: "", man: false });
  const f = l.split(" | ");
  assert.equal(f.length, 11);
  assert.match(f[0], /^2026-12-27T21:00:03[+-]\d\d:\d\d$/);
  assert.deepEqual(f.slice(1), ["End of the day", "rtplevening", "scheduled", "ab12cd34", "cfai",
    "@cf/mistralai/mistral-small-3.1-24b-instruct", "ok", "tok=12345", "41.3s", "-"]);
  const bad = RT.logLine({ at, id: "not an id!", name: "A | B\nC", st: "weird", why: "HTTP 401: bad | token\r\nmore", man: true, ms: -1 });
  const g = bad.split(" | ");
  assert.equal(g.length, 11);
  assert.equal(g[1], "A / B C");
  assert.equal(g[2], "-");
  assert.equal(g[3], "manual");
  assert.equal(g[7], "fail");
  assert.equal(g[9], "-");
  assert.equal(g[10], "HTTP 401: bad / token more");
  assert.ok(!/\n/.test(bad));
  assert.equal(RT.logLine({ at, st: "skip", why: "x".repeat(900) }).split(" | ")[10].length, 300);
});

test("rt-log: append keeps the file and starts a new one with a header", () => {
  const a = RT.logAppend("", "L1");
  assert.match(a, /^# orOS routines log: /);
  assert.ok(a.endsWith("\nL1\n"));
  assert.equal(RT.logAppend("# h\nL1", "L2"), "# h\nL1\nL2\n");
  assert.equal(RT.logAppend(null, "L1").split("\n").length, 3);
});

test("rt-log: assistant.js logs skips and finished runs, never the prompt or answer", () => {
  assert.match(SRC, /RT\.skip\(run, now, "month"\);\s*saveData\(\);\s*rtLog\(r, \{ at: now, st: "skip", why: "month" \}\);/);
  assert.match(SRC, /RT\.skip\(run, now, "nothing"\);\s*saveData\(\);\s*rtLog\(r, \{ at: now, st: "skip", why: "nothing" \}\);/);
  const end = SRC.slice(SRC.indexOf("function rtEnd(c)"), SRC.indexOf("// ---------- GATE: Claude's tools"));
  assert.match(end, /rtLog\(x\.r, \{ at: now, st: ok \? "ok" : "fail", tok: x\.tok, ms: now - \(x\.t0 \|\| now\), why: why/);
  const fn = SRC.slice(SRC.indexOf("function rtLog(r, o)"), SRC.indexOf("function rtLogLocal(l)"));
  assert.ok(!/text|msgs|answer/.test(fn.replace(/RT\.logLine/g, "")), "rtLog never passes the routine's text or messages");
  const file = SRC.slice(SRC.indexOf("function rtLogFile(l)"), SRC.indexOf("// The turn ended (runTurnNow"));
  assert.match(file, /CF\.reach\(path, folders\)/, "writes only inside Claude's folders");
  assert.match(SRC, /localStorage\.setItem\(RT_LOG_KEY, JSON\.stringify\(a\.slice\(-RT\.LOG_LOCAL\)\)\)/);
});
