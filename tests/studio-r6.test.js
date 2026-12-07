// STUDIO-DAW R6: the render queue.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("normQueue: valid jobs only, stems are WAV with tracks, unknown values fall back", () => {
  const q = C.normQueue([
    { id: "qabcd00001", p: "pabcdef1", n: "Song", k: "mix", w: "region", rn: "Chorus", a: 4, b: 12, fmt: "mp3", bits: 24, rate: 44100, kbps: 320 },
    { id: "qabcd00002", p: "pabcdef1", k: "stems", t: ["tvocal01", "bad"], dry: true, a: 0, b: 10, fmt: "mp3" },
    { id: "qabcd00003", p: "pabcdef1", k: "stems", t: [], a: 0, b: 10 },
    { id: "qabcd00001", p: "pabcdef1", a: 0, b: 10 },
    { id: "nope", p: "pabcdef1", a: 0, b: 10 },
    { id: "qabcd00004", p: "pabcdef1", a: 5, b: 5 },
    { id: "qabcd00005", p: "pabcdef1", a: 0, b: 3, fmt: "flac", bits: 32, rate: 96000, err: true }
  ]);
  assert.deepEqual(q.map((j) => j.id), ["qabcd00001", "qabcd00002", "qabcd00005"]);
  assert.deepEqual([q[0].w, q[0].rn, q[0].fmt, q[0].bits, q[0].rate, q[0].kbps], ["region", "Chorus", "mp3", 24, 44100, 320]);
  assert.deepEqual([q[1].fmt, q[1].t, q[1].dry], ["wav", ["tvocal01"], true]);
  assert.deepEqual([q[2].fmt, q[2].bits, q[2].rate, q[2].err], ["wav", 16, 48000, true]);
  assert.equal(C.normQueue(Array.from({ length: 150 }, (_, i) => ({ id: "q" + String(i).padStart(6, "0"), p: "pabcdef1", a: 0, b: 1 }))).length, C.MAX_RQ);
});

test("queueOrder: song by song, each song's jobs as queued", () => {
  const j = (id, p) => ({ id, p });
  assert.deepEqual(C.queueOrder([j(1, "a"), j(2, "b"), j(3, "a"), j(4, "c"), j(5, "b")]).map((x) => x.id), [1, 3, 2, 5, 4]);
});

test("Studio: queue buttons, dialog, the run writes into Renders and Stems, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  for (const id of ["export-rq", "export-rq-open", "sx-rq", "rq-dlg", "rq-list", "rq-none", "rq-status", "rq-go", "rq-stop", "rq-clear", "rq-close"])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(js, /var RQ_KEY = "oros-studio-rq"/);
  assert.match(js, /rqWrite\("\/internal\/Studio\/Renders"/);
  assert.match(js, /var list = C\.queueOrder\(rqList\(\)\)/);
  assert.match(js, /\{ id: "renderQueue", g: "vw", k: \[\], run: function \(\) \{ openRq\(\); \} \}/);
  assert.match(js, /var back = function \(x\) \{ Object\.assign\(prefs, keep\); return x; \};/, "the person's export settings come back");
  const keys = [...new Set((js.match(/"rq\.[a-zA-Z]+"/g) || []).map((s) => s.slice(1, -1)))].concat(["rq.title", "rq.hint", "rq.none", "rq.add", "rq.clear", "rq.stop", "rq.go", "ac.renderQueue"]);
  for (const k of new Set(keys)) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Render queue"));
  assert.ok(read("studio/help.el.txt").includes("## Ουρά εξαγωγών"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Render-Warteschlange"));
});
