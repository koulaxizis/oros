// L2 OPERATIONS (Chris 2026-12-12, «L1–L9 after F1–F4»): copies, moves,
// moves to the Trash and Drive downloads show in one list with
// progress, Pause/Resume and Cancel, acting between two files.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");
const DRIVE = fs.readFileSync(path.join(ROOT, "files", "drive.js"), "utf8");
function fnSource(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let depth = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error("unterminated " + name);
}
function engine() {
  const sb = { ops: [], opSeq: 0, OPS_SHOW_MS: 700, OPS_KEEP_MS: 8000, Date, Promise, painted: 0,
    setTimeout: () => 0, opsPaint: () => { sb.painted++; }, opsPaintSoon: () => {} };
  vm.createContext(sb);
  vm.runInContext(["opStart", "opGate", "opStep", "opSet", "opEnd"].map((f) => fnSource(SRC, f)).join("\n"), sb);
  return sb;
}

test("an operation runs, pauses until resumed, and stops on Cancel", async () => {
  const E = engine();
  const op = E.opStart("copy", 3);
  assert.equal(await E.opGate(op), true);
  E.opStep(op);
  E.opSet(op, "pause");
  let went = null;
  const waiting = E.opGate(op).then((g) => { went = g; });
  await new Promise((r) => setImmediate(r));
  assert.equal(went, null, "paused: the next file waits");
  E.opSet(op, "run");
  await waiting;
  assert.equal(went, true);
  let cancelled = 0;
  op.onCancel = () => cancelled++;
  E.opSet(op, "pause");
  const w2 = E.opGate(op);
  E.opSet(op, "cancel");
  assert.equal(await w2, false, "a paused operation that is cancelled stops");
  assert.equal(await E.opGate(op), false);
  assert.equal(cancelled, 1, "a download hears the Cancel");
  E.opEnd(op);
  assert.equal(op.state, "cancelled");
  E.opSet(op, "run");
  assert.equal(op.state, "cancelled", "a finished operation does not restart");
  const ok = E.opStart("move", 1);
  E.opEnd(ok);
  assert.equal(ok.state, "done");
  assert.equal(E.opGate(null) instanceof Promise, true);
});

test("copy, move, Trash and Drive downloads report to the list", () => {
  assert.match(fnSource(SRC, "performCopy"), /opStart\("copy"/);
  assert.match(fnSource(SRC, "performMove"), /opStart\("move"/);
  assert.match(fnSource(SRC, "performDelete"), /opStart\("trash"/);
  assert.match(fnSource(SRC, "copyEntry"), /opGate\(op\)/);
  assert.match(SRC, /ops: \{ start: opStart, step: opStep, end: opEnd \}/);
  assert.match(fnSource(DRIVE, "runFetch"), /OPS\.start\("fetch"/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  for (const k of ["ops.title", "ops.copy", "ops.move", "ops.trash", "ops.fetch", "ops.of", "ops.files", "ops.running", "ops.paused", "ops.pause", "ops.resume", "ops.cancel", "ops.doneLine", "ops.cancelledLine", "ops.none"]) assert.ok(de.includes('"' + k + '"'), k);
});
