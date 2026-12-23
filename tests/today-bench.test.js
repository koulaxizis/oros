// BENCH-1 (village list Λ16): the project bench, one read-only list of
// Studio, Montage and Layout work for the Dashboard and orOS Gate.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const B = require("../today/bench.js");
const MC = require("../montage/core.js");
const C = require("../assistant/core.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const NOW = Date.UTC(2026, 11, 23, 12);
const DAY = 86400000;
const studio = {
  projects: [
    { id: "psong001", m: NOW - DAY, name: "Song one", bpm: 96, key: { k: 2, s: "minor" } },
    { id: "pchap001", m: NOW - 30 * DAY, name: "Chapter 1", bk: "bbook001", kind: "chapter" },
    { id: "pempty01", m: NOW - 2 * DAY, name: "Idea" },
    { id: "pgone001", m: NOW - DAY, name: "Gone" }
  ],
  tracks: [{ id: "t1", p: "psong001", m: 1 }, { id: "t2", p: "psong001", m: 1 }, { id: "t3", p: "pchap001", m: 1 }],
  clips: [
    { id: "c1", p: "psong001", t: "t1", m: 1, at: 0, len: 100 },
    { id: "c2", p: "psong001", t: "t2", m: 1, at: 150, len: 30.25, n: [{ secret: "notes" }] },
    { id: "c3", p: "pchap001", t: "t3", m: 1, at: 0, len: 600 },
    { id: "cx", p: "psong001", t: "t1", m: 1, at: 900, len: 10 }
  ],
  books: [{ id: "bbook001", m: NOW - 40 * DAY, name: "My audiobook", ch: ["pchap001"] }],
  tombs: { pgone001: NOW, cx: 5 }
};
const H = "a".repeat(64);
const montage = { ver: 1, projects: { v1: { id: "v1", name: "Trailer", m: NOW - 3 * DAY, ar: "9:16", fps: 30, items: {
  i1: { id: "i1", k: "title", tr: "main", m: NOW - 3 * DAY, o: 1, d: 5, text: { t: "secret words" } },
  i2: { id: "i2", k: "audio", tr: "a1", m: NOW - 3 * DAY, src: H + ".mp3", len: 60, in: 0, out: 20, at: 0 },
  i3: { id: "i3", k: "audio", tr: "a2", m: NOW - 3 * DAY, src: H + ".mp3", len: 60, in: 0, out: 3, at: 1 }
}, tombs: {} } }, tombs: {} };
const layoutIx = { docs: [{ id: "doc001", name: "Book", tx: "secret text", m: NOW - 20 * DAY, pages: 212, ly: { k: "doc", bn: "My book", eds: [{ n: "Print", k: "print" }] } }] };
const store = { "oros-studio-data": studio, "oros-montage": montage, "oros-layout-index": layoutIx };
const ctx = (apps) => ({ readJSON: (k) => JSON.parse(JSON.stringify(store[k] || null)), now: NOW, apps, montage: MC });

test("one list of names, times, lengths and counts, newest first, no contents", () => {
  const r = B.bench(ctx());
  assert.deepEqual(r.projects.map((x) => [x.app, x.name, x.state]), [
    ["studio", "Song one", "active"], ["studio", "Idea", "empty"], ["montage", "Trailer", "active"],
    ["layout", "Book", "resting"], ["studio", "Chapter 1", "resting"]]);
  const song = r.projects[0];
  assert.equal(song.sec, 180.3, "to the end of the last clip; a deleted clip does not count");
  assert.deepEqual(song.more, { tracks: 2, clips: 2, bpm: 96, key: "D minor" });
  assert.deepEqual(song.target, { project: "psong001" });
  assert.equal(r.projects[4].kind, "audiobook");
  assert.equal(r.projects[4].more.book, "My audiobook");
  const v = r.projects[2];
  assert.equal(v.sec, 20, "Montage's own length (MontageCore.duration)");
  assert.deepEqual(v.more, { items: 3, music: 1, voice: 1, aspect: "9:16" });
  const doc = r.projects[3];
  assert.equal(doc.pages, 212);
  assert.deepEqual(doc.more, { book: "My book", editions: 1 });
  assert.deepEqual(r.n, { studio: 3, montage: 1, layout: 1, writer: 0 });
  const txt = JSON.stringify(r);
  assert.doesNotMatch(txt, /secret|notes/);
  assert.doesNotMatch(txt, /Gone/);
});

test("the shelf: each audiobook, the songs together, each video with music", () => {
  const r = B.bench(ctx());
  assert.deepEqual(r.shelf.map((s) => [s.app, s.kind, s.name, s.parts, s.sec]), [
    ["studio", "songs", "", 2, 180.3], ["montage", "video", "Trailer", 1, 20], ["studio", "audiobook", "My audiobook", 1, 600]]);
  assert.deepEqual(r.shelf[0].target, { project: "psong001" });
});

test("only the apps that may be read; nothing readable is an empty list", () => {
  const r = B.bench(ctx(["layout", "passwords"]));
  assert.deepEqual(r.projects.map((x) => x.app), ["layout"]);
  assert.deepEqual(r.shelf, []);
  assert.deepEqual(B.bench({ readJSON: () => { throw new Error("x"); }, now: NOW }).projects, []);
  assert.deepEqual(B.bench({ readJSON: () => "junk", now: NOW }).projects, []);
});

test("Gate's answer: checked arguments, a limit, refs, ISO dates", () => {
  const r = B.bench(ctx());
  r.projects.forEach((x, i) => { x.ref = "r" + (i + 1); });
  const a = JSON.parse(B.answer(r, {}).text);
  assert.equal(a.matches, 5);
  assert.equal(a.projects[0].ref, "r1");
  assert.equal(a.projects[0].edited, new Date(NOW - DAY).toISOString());
  assert.equal(a.projects[0].key, "D minor");
  const one = JSON.parse(B.answer(r, { app: "studio", state: "resting", limit: 1 }).text);
  assert.deepEqual(one.projects.map((x) => x.name), ["Chapter 1"]);
  assert.ok(one.shelf.every((s) => s.app === "studio"));
  assert.equal(JSON.parse(B.answer(r, { app: "layout" }).text).shelf.length, 0);
  assert.equal(JSON.parse(B.answer(r, { limit: 2 }).text).more, 3);
  assert.ok(B.answer(r, { app: "passwords" }).err);
  assert.ok(B.answer(r, { state: "done" }).err);
  assert.ok(B.answer(r, { limit: 99 }).err);
});

test("the tool: closed schema, read only, in the Assistant, the gate and the closed copy", () => {
  const t = C.TOOL_BENCH;
  assert.equal(t.name, "projects_bench");
  assert.equal(t.params.additionalProperties, false);
  assert.ok(C.toolsFor({ bench: true }).some((x) => x.name === "projects_bench"));
  assert.ok(!C.toolsFor({}).some((x) => x.name === "projects_bench"));
  const g = C.gateTools(C.toolsFor({ bench: true })).find((x) => x.name === "projects_bench");
  assert.equal(g.annotations.readOnlyHint, true);
  assert.equal(g.annotations.destructiveHint, false);
  const as = read("assistant/assistant.js"), gate = read("gate/gate.js");
  assert.match(as, /if \(call\.name === "projects_bench"\) return benchTool\(c, call\.args, apps\);/);
  assert.match(as, /projects_bench: 1 \};/, "a routine may read it");
  assert.equal((as.match(/bench: (benchOn\(apps\)|!!\(rd\.studio \|\| rd\.montage \|\| rd\.layout \|\| rd\.writer\))/g) || []).length, 2, "the chat and the gate");
  assert.match(gate, /calls\.push\(\["projects_bench", \{\}\]\)/, "kept in the copy for orOS closed");
  const by = JSON.parse(read("byhand.json"));
  assert.equal(by.tools.projects_bench.app, "today");
  assert.doesNotMatch(read("relay/gate.js"), /projects_bench/, "a device tool: no relay change");
});

test("the Dashboard card: on the board late, read only, opens the project", () => {
  assert.deepEqual(L.WIDGETS.bench.sizes, ["M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("bench"), L.PROFILES.all.indexOf("sync") - 1);
  assert.ok(L.PROFILES.creator.indexOf("bench") > 0);
  assert.ok(L.inTab("bench", "work") && !L.inTab("bench", "shop"));
  const host = read("today/host.js");
  const k = host.indexOf("function benchWork()"), e = host.indexOf("\n  function ", k + 30);
  const f = host.slice(k, e);
  assert.ok(f.indexOf("strictOn()") > 0 && f.indexOf("strictOn()") < f.indexOf("loadOne("));
  assert.match(host, /benchWork: benchWork/);
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- BENCH-1 (village list Λ16)"), j = tj.indexOf("  // ---------- Πίνακας proposal 25 (BR-TODAY-83)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\(app, target\)/);
  assert.match(w, /k\.strict/);
  ["w.bench", "d.bench", "bn.shelf", "bn.none"].forEach((key) => assert.equal((tj.match(new RegExp('"' + key.replace(".", "\\.") + '": "', "g")) || []).length, 2, key + " in EN and EL"));
});

test("Writer (village Λ49): title, last edit, state, words and the goal, never the text", () => {
  const w = { docs: [
    { id: "w1", title: "Poem", mtime: NOW - DAY, html: "<p>One two <b>three</b></p><p>four&nbsp;five</p><sup class=\"fn-ref\">1</sup>", goal: { type: "words", target: 500 } },
    { id: "w2", title: "", mtime: NOW - 40 * DAY, html: "" },
    { id: "w3", title: "Gone", mtime: NOW, html: "<p>x</p>", del: true }] };
  const r = B.bench({ readJSON: (k) => k === "oros-writer-data" ? w : null, now: NOW, apps: ["writer"] });
  assert.deepEqual(r.projects.map((x) => [x.name, x.state, x.words, x.kind]), [["Poem", "active", 5, "text"], ["Writer", "empty", 0, "text"]]);
  assert.deepEqual(r.projects[0].more, { goal: 500 });
  assert.deepEqual(r.projects[0].target, { doc: "w1" });
  assert.doesNotMatch(JSON.stringify(r), /three|four|Gone/);
  const a = JSON.parse(B.answer(r, { app: "writer" }).text);
  assert.equal(a.projects[0].words, 5);
  assert.deepEqual(a.shelf, []);
  assert.ok(C.TOOL_BENCH.params.properties.app.enum.includes("writer"));
  assert.match(read("today/host.js"), /var BENCH_APPS = \["studio", "montage", "layout", "writer"\]/);
});
