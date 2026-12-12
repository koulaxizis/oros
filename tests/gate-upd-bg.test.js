"use strict";
// GATE-UPD-BG (Chris 2026-12-12): an update asked through orOS Gate restarts a
// window that is out of sight even with apps open, never while a Gate job runs.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const m = html.match(/function safeToReload\(\) \{[\s\S]*?\n  \}\n/);

function run(o) {
  const running = { classList: { contains: (c) => c === "active" && o.app } };
  const window = { location: { search: "" }, __orosUpdAsked: o.asked, __orosGateBusy: o.busy };
  const document = {
    visibilityState: o.hidden ? "hidden" : "visible",
    getElementById: (id) => (id === "oros-running" ? running : null),
    querySelector: () => null,
    body: { classList: { contains: () => false } }
  };
  const fn = new Function("window", "document", "sessionStorage", "navigator", "Date", m[0] + "\nreturn safeToReload();");
  return fn(window, document, { getItem: () => null }, { onLine: true }, { now: () => 1e12 });
}

test("safeToReload found", () => assert.ok(m));

test("an app open still blocks an update nobody asked for through the gate", () => {
  assert.equal(run({ app: true, hidden: true }), false);
});

test("a gate-asked update goes ahead with an app open while the window is hidden", () => {
  assert.equal(run({ app: true, hidden: true, asked: 1e12 - 60000 }), true);
});

test("a gate-asked update waits on screen, while a gate job runs, and after an hour", () => {
  assert.equal(run({ app: true, hidden: false, asked: 1e12 - 60000 }), false, "on screen");
  assert.equal(run({ app: true, hidden: true, asked: 1e12 - 60000, busy: () => true }), false, "job running");
  assert.equal(run({ app: false, hidden: true, asked: 1e12 - 60000, busy: () => true }), false, "job running, no app");
  assert.equal(run({ app: true, hidden: true, asked: 1e12 - 3700000 }), false, "asked over an hour ago");
  assert.equal(run({ app: true, hidden: true, asked: 1e12 - 60000, busy: () => { throw new Error("gone"); } }), true, "a frame that is gone holds nothing");
});

test("the gate marks the ask and the Assistant frame tells whether a job runs", () => {
  const g = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
  assert.match(g, /root\.__orosUpdAsked = now;/);
  const a = fs.readFileSync(path.join(__dirname, "..", "assistant", "assistant.js"), "utf8");
  assert.match(a, /__orosGateBusy = function \(\) \{ return gateJobs\.some/);
});
