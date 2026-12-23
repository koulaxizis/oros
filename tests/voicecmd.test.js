// VCMD-1 (ΠΡΦ-7 wave C): voice commands (voicecmd.js) and their wiring.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const V = require("../voicecmd.js");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("the spoken line is cleaned for the command bar", () => {
  assert.strictEqual(V.clean(" Open Budget. "), "Open Budget");
  assert.strictEqual(V.clean("Οδοντίατρος αύριο 10…"), "Οδοντίατρος αύριο 10");
  assert.strictEqual(V.clean("[Music] buy milk (laughs)"), "buy milk");
  assert.strictEqual(V.clean("spent 12€ coffee?"), "spent 12€ coffee?", "a question mark stays");
  assert.strictEqual(V.clean("a\nb"), "a b");
  assert.strictEqual(V.clean("x".repeat(400)).length, 300);
  assert.strictEqual(V.clean(null), "");
});

test("panel states", () => {
  assert.strictEqual(V.stateKey("load"), "vcmd.loading");
  assert.strictEqual(V.stateKey("listen", false), "vcmd.listen");
  assert.strictEqual(V.stateKey("listen", true), "vcmd.more");
  assert.strictEqual(V.stateKey("speak"), "vcmd.hear");
  assert.strictEqual(V.stateKey("write"), "vcmd.write");
  // short waits: one command, not a dictation
  assert.ok(V.OPTS.waitAfter <= 1500 && V.OPTS.maxMs <= 20000);
});

test("wiring: nothing runs by voice alone, no speech API, loaded on demand", () => {
  const src = read("voicecmd.js");
  assert.ok(!/SpeechRecognition|webkitSpeech/.test(src), "rule 30");
  assert.ok(/h\.bar\(line\)/.test(src), "the line goes to the bar");
  assert.ok(!/\.run\(|cmdRun/.test(src), "never runs a command itself");
  const sh = read("shell.js");
  assert.ok(/id: "voice", code: "Slash"/.test(sh));
  assert.ok(/vcmdLoad\("voicecmd\.js"/.test(sh) && /vcmdLoad\("montage\/listen\.js"/.test(sh));
  assert.ok(!/<script[^>]+voicecmd\.js/.test(read("index.html")));
  assert.ok(/voice: function \(\) \{ voiceCmd\(\); \}/.test(sh));
  assert.ok(/host\.voice\(\)/.test(read("commands/bar.js")));
  const tr = read("translations.js");
  for (const k of ["sc.desc.voice", "vcmd.title", "vcmd.loading0", "vcmd.loading", "vcmd.listen", "vcmd.more", "vcmd.hear", "vcmd.write", "vcmd.stop", "vcmd.cancel", "vcmd.go", "vcmd.need", "vcmd.none", "vcmd.nomic", "vcmd.denied", "vcmd.net", "vcmd.fail"])
    assert.strictEqual(tr.split('"' + k + '":').length - 1, 2, k + " EN + EL");
  for (const l of ["en", "el"]) {
    assert.ok(read("help/topics/shortcuts." + l + ".txt").includes("[[Ctrl+Alt+Shift+/]]"));
    assert.ok(read("help/topics/menu." + l + ".txt").includes("[[Ctrl+Alt+Shift+/]]"));
  }
});
