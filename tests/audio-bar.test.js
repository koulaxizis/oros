// AUDIO-1 K3b (Chris 2026-12-05, proposal 1: «Μία μπάρα αναπαραγωγής
// κάτω … ένας χρονοδιακόπτης ύπνου»): one player bar across Music, Radio
// and Podcasts (audiotabs.js shows what plays in another tab, through
// nowplaying.js list/act) and one sleep timer (nowplaying.js slept).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function nowPlaying() {
  const ctx = {
    document: { readyState: "complete", querySelector: () => null, getElementById: () => null, addEventListener: () => {} },
    localStorage: { getItem: () => null },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: (f) => f(),
    JSON, Object, Math, String, Array,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("nowplaying.js"), ctx);
  return ctx.orosNowPlaying;
}
function source(id, s, log) {
  return {
    id,
    state: () => s,
    toggle: () => { log.push(id + ":toggle"); s.playing = !s.playing; },
    next: () => log.push(id + ":next"),
    prev: () => log.push(id + ":prev"),
    stop: () => log.push(id + ":stop"),
  };
}

test("list: copies of what each tab has loaded; act: only the four commands", () => {
  const NP = nowPlaying(), log = [];
  NP.add(source("music", { title: "Song", sub: "Band", playing: false, canNext: true }, log));
  NP.add(source("radio", { title: "Station", playing: true }, log));
  const l = NP.list();
  assert.deepEqual(JSON.parse(JSON.stringify(l)), [
    { id: "music", title: "Song", sub: "Band", playing: false, canPrev: false, canNext: true },
    { id: "radio", title: "Station", sub: "", playing: true, canPrev: false, canNext: false },
  ]);
  NP.act("radio", "stop");
  NP.act("music", "next");
  NP.act("music", "eval");
  NP.act("nobody", "toggle");
  assert.deepEqual(log, ["radio:stop", "music:next"]);
});

test("slept: one sleep timer pauses what plays in the other tabs, never stops", () => {
  const NP = nowPlaying(), log = [];
  NP.add(source("music", { title: "a", playing: true }, log));
  NP.add(source("radio", { title: "b", playing: true }, log));
  NP.add(source("podcasts", { title: "c", playing: false }, log));
  NP.slept("radio");
  assert.deepEqual(log, ["music:toggle"]);
});

test("each host's sleep timer ends all sound", () => {
  const m = read("music/host.js");
  assert.match(m, /function sleepDone\(\) \{\n    sleepSet\(0\);\n    pause\(\);\n    try \{ if \(w\.orosNowPlaying && w\.orosNowPlaying\.slept\) w\.orosNowPlaying\.slept\("music"\); \} catch \(e\) \{\}/);
  assert.match(m, /function sleepAtEnd\(\) \{\n    sleepSet\(0\);\n    try \{ if \(w\.orosNowPlaying/);
  assert.match(read("radio/radio.js"), /host\.lastEvent = "sleep-expired";\n          try\{ if\(w\.orosNowPlaying && w\.orosNowPlaying\.slept\) w\.orosNowPlaying\.slept\("radio"\); \}catch\(e\)\{\}/);
  const p = read("podcasts/host.js");
  assert.match(p, /cancelSleep\(\); pause\(\); npSlept\(\);/);
  assert.match(p, /if \(sleep\.end\) \{ cancelSleep\(\); stop\(\); npSlept\(\); return; \}/);
});

test("the bar picks another tab's entry, what plays first", () => {
  const ctx = {
    location: { pathname: "/music/", href: "http://x/music/?standalone", replace: () => {} },
    URL, JSON, Date, Object, Array,
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null },
    document: { readyState: "loading", addEventListener: () => {}, getElementById: () => null, querySelector: () => null },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("audiotabs.js"), ctx);
  const pick = ctx.OrosAudioTabs.npPick;
  const L = [{ id: "music", playing: true }, { id: "radio", playing: false }, { id: "podcasts", playing: true }];
  assert.equal(pick(L, "music").id, "podcasts");
  assert.equal(pick(L, "podcasts").id, "music");
  assert.equal(pick([{ id: "radio", playing: false }], "music").id, "radio");
  assert.equal(pick([{ id: "music", playing: true }], "music"), null);
  assert.equal(pick([{ id: "mixer", playing: true }], "music"), null);
  assert.equal(pick(null, "music"), null);
});

test("the bar: data through textContent, icons built as nodes, shown only while this tab's own player is empty", () => {
  const s = read("audiotabs.js");
  assert.match(s, /var x = P && !ownBar\(\) \? npPick\(P\.list\(\), here\) : null;/);
  assert.match(s, /if \(tl\.textContent !== t\) tl\.textContent = t;/);
  assert.match(s, /npIcon\(pp, st\);/);
  assert.doesNotMatch(s.slice(s.indexOf("One player bar")), /innerHTML/);
  assert.match(s, /npStart\(\);   \/\/ AUDIO-1 K3b/);
  for (const l of ["en", "el", "de"]) assert.match(s, new RegExp(l + ": \\{[^}]*npIn: \"[^\"]+\""));
});
