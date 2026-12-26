// Σ9 (Wave C): .github/qa/soak.js keeps the shell open with five apps
// and fails when the JS heap or the documents keep growing.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const S = require(path.join(__dirname, "..", ".github", "qa", "soak.js"));
const MB = 1048576;
const run = (f, n) => Array.from({ length: n }, (_, i) => ({ min: i, ...f(i) }));

test("soak: a flat run passes, a leaking heap or kept documents fail", () => {
  assert.equal(S.judge(run(() => ({ heap: 300 * MB, docs: 7, nodes: 9000 }), 31)).ok, true);
  const noisy = S.judge(run((i) => ({ heap: (300 + (i % 3) * 20) * MB, docs: 7 }), 31));
  assert.equal(noisy.ok, true, "noise inside the room");
  const leak = S.judge(run((i) => ({ heap: (300 + i * 10) * MB, docs: 7 }), 31));
  assert.equal(leak.ok, false);
  assert.match(leak.why, /JS heap grew/);
  const docs = S.judge(run((i) => ({ heap: 300 * MB, docs: 7 + i }), 31));
  assert.equal(docs.ok, false);
  assert.match(docs.why, /documents grew/);
  assert.equal(S.judge(run(() => ({ heap: 1, docs: 1 }), 4)).short, true);
});

test("soak: weekly, by hand and on PRs that touch the shell's core", () => {
  const wf = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "memory-soak.yml"), "utf8");
  assert.match(wf, /node \.github\/qa\/soak\.js --minutes "\$MINUTES"/);
  assert.match(wf, /schedule:/);
  assert.match(wf, /'shell\.js'/);
  wf.split("\n").filter((l) => /uses: /.test(l)).forEach((l) => assert.match(l, /@[0-9a-f]{40} /, "pinned by SHA: " + l.trim()));
});
