// STUDIO-DAW E9: every preset of an instrument plugin sampled, unattended.
// orOS Bridge (0.13.0 presets / presetLoad) is faked here.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require(path.join(ROOT, "studio/autosample.js"));

function fakeBridge(o) {
  o = o || {};
  const log = [];
  let level = 0.5;
  return {
    log,
    open(p, sr, block) { log.push(["open", p]); return Promise.resolve({ h: 3, latency: 0 }); },
    presets(h) { log.push(["presets", h]); return Promise.resolve(o.list || []); },
    presetLoad(h, i) {
      log.push(["load", i]);
      if (o.gone === i) { const e = new Error("closed"); e.bridge = true; return Promise.reject(e); }
      if (o.refuse === i) { const e = new Error("the plugin refused the preset"); e.bridge = true; return Promise.reject(e); }
      level = o.silent === i ? 0 : 0.1 * (i + 1);
      return Promise.resolve({ ok: true });
    },
    setState() { return Promise.resolve(); },
    reset() { return Promise.resolve(); },
    renderAll(h, ins, ev, len) {
      const L = new Float32Array(len);
      for (let k = 0; k < ev[1][0]; k++) L[k] = level * Math.sin(k / 3);
      return Promise.resolve([L, L]);
    },
    close(h) { log.push(["close", h]); }
  };
}

test("presets are cleaned, grouped and named", () => {
  const l = A.cleanPresets([{ name: "Grand\nPiano", group: "Keys" }, { name: "", group: "" }, { name: "x".repeat(200), group: "Pads/Warm" }, null]);
  assert.deepEqual(l.slice(0, 2), [{ i: 0, name: "Grand Piano", group: "Keys" }, { i: 1, name: "Preset 2", group: "" }]);
  assert.equal(l[2].name.length, 80);
  assert.equal(l[3].name, "Preset 4");
  assert.equal(A.cleanPresets(new Array(5000).fill({ name: "a" })).length, 4000);
  assert.deepEqual(A.groups(l), [{ group: "Keys", n: 1 }, { group: "", n: 2 }, { group: "Pads/Warm", n: 1 }]);
  assert.equal(A.presetName("Trap Lab", { name: "Grand", group: "Default Bank/Keys" }), "Trap Lab · Keys - Grand");
  assert.equal(A.presetName("Trap Lab", { name: "Grand", group: "" }), "Trap Lab · Grand");
  assert.ok(A.presetName("P".repeat(80), { name: "N".repeat(80), group: "" }).length <= 60);
  assert.equal(A.cleanPresets(undefined).length, 0);
});

test("listPresets opens the plugin, asks and closes it", async () => {
  const BR = fakeBridge({ list: [{ name: "A", group: "G" }] });
  const l = await A.listPresets(BR, "vst3:X", 48000);
  assert.deepEqual(l, [{ i: 0, name: "A", group: "G" }]);
  assert.deepEqual(BR.log.map((x) => x[0]), ["open", "presets", "close"]);
});

test("runPresets samples each preset in turn, skips silent and refused ones", async () => {
  const BR = fakeBridge({ silent: 1, refuse: 2 }), saved = [], skipped = [], steps = [];
  const presets = A.cleanPresets([{ name: "One" }, { name: "Quiet" }, { name: "Bad" }, { name: "Four" }]);
  const items = A.plan({ lo: 60, hi: 64, step: 4, layers: 1 });
  const r = await A.runPresets(BR, { plugin: "p", sr: 1000, hold: 0.2, tail: 0.2, items, presets }, {
    preset: (k, n, p) => steps.push(k + "/" + n + " " + p.name),
    save: (p, res) => { saved.push([p.name, res.notes.length, res.notes[0].chans[0].length > 0]); return Promise.resolve(); },
    skip: (p, why) => skipped.push(p.name + ":" + why)
  });
  assert.equal(r.made, 2);
  assert.deepEqual(saved, [["One", 2, true], ["Four", 2, true]]);
  assert.deepEqual(skipped, ["Quiet:silent", "Bad:refused"]);
  assert.deepEqual(steps, ["1/4 One", "2/4 Quiet", "3/4 Bad", "4/4 Four"]);
  assert.deepEqual(BR.log.filter((x) => x[0] === "open").length, 1, "one open plugin for all presets");
  assert.deepEqual(BR.log[BR.log.length - 1], ["close", 3]);
});

test("runPresets stops when the bridge goes and when cancelled; the save is waited for", async () => {
  const presets = A.cleanPresets([{ name: "A" }, { name: "B" }, { name: "C" }]);
  const items = A.plan({ lo: 60, hi: 60, step: 1, layers: 1 });
  const BR = fakeBridge({ gone: 1 }), saved = [];
  await assert.rejects(A.runPresets(BR, { plugin: "p", sr: 1000, hold: 0.1, tail: 0.1, items, presets }, { save: (p) => { saved.push(p.name); } }), /closed/);
  assert.deepEqual(saved, ["A"]);
  assert.deepEqual(BR.log[BR.log.length - 1], ["close", 3]);
  let stop = false;
  const BR2 = fakeBridge({}), saved2 = [];
  await assert.rejects(A.runPresets(BR2, { plugin: "p", sr: 1000, hold: 0.1, tail: 0.1, items, presets, cancelled: () => stop }, {
    save: (p) => new Promise((res) => setTimeout(() => { saved2.push(p.name); stop = true; res(); }, 5))
  }), /cancelled/);
  assert.deepEqual(saved2, ["A"]);
  // a failed save stops the run (nothing is marked done for that preset)
  const BR3 = fakeBridge({});
  await assert.rejects(A.runPresets(BR3, { plugin: "p", sr: 1000, hold: 0.1, tail: 0.1, items, presets }, { save: () => Promise.reject(new Error("save")) }), /save/);
});

test("Studio: the bridge client, the dialog, the job kept on this device, help", () => {
  const br = read("studio/bridge.js"), html = read("studio/index.html"), js = read("studio/studio.js");
  assert.ok(/function presets\(h\) \{ return cmd\(\{ op: "presets"/.test(br));
  assert.ok(/function presetLoad\(h, i\) \{ return cmd\(\{ op: "presetLoad", h: h, i: i \}/.test(br));
  assert.ok(/presets: presets, presetLoad: presetLoad/.test(br));
  for (const id of ["as-what", "as-group", "as-group-l", "as-name-l", "as-cont"]) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(js.includes('AS_KEY = "oros-studio-asjob"'));
  assert.ok(/navigator\.wakeLock\.request\("screen"\)/.test(js));
  // the job is written after each preset (mark) and kept when it stops
  const run = js.slice(js.indexOf("function runAllPresets"), js.indexOf("function startAllPresets"));
  assert.ok(/var mark = function \(pr\) \{ j\.done\.push\(pr\.i\); j\.cur = ""; asKeep\(j\); \}/.test(run));
  assert.ok(/asKeep\(null\)/.test(run) && /asKeep\(j\);\s+asContinueBtn\(b\)/.test(run));
  assert.ok(read("studio/help.en.txt").includes("`Every preset of the plugin`"));
  assert.ok(read("studio/help.el.txt").includes("`Όλα τα presets του plugin`"));
  assert.ok(read("i18n/de/help/studio.txt").includes("`Jedes Preset des Plugins`"));
});
