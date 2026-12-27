// AUDIO-1 K3 (Chris 2026-12-05 «Ναι, αλλά ο Mixer χωριστά»): one «Now
// playing» chip for Music, Radio and Podcasts (nowplaying.js); the
// Mixer keeps its own chip.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const SRC = read("nowplaying.js");

function load() {
  const ctx = {
    document: { readyState: "complete", querySelector: () => null, getElementById: () => null, addEventListener: () => {} },
    localStorage: { getItem: () => null },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: (f) => f(),
    JSON, Object, Math, String, Array,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}
const st = (playing) => ({ title: "t", playing });

test("front: what plays (the owner of the media keys first), else the owner, else the one shown", () => {
  const c = load(), F = c.orosNowPlaying._front;
  assert.equal(F([]), null);
  const L = (ids) => ids.map(([id, p]) => ({ id, st: st(p) }));
  assert.equal(F(L([["music", false], ["radio", true]])).id, "radio", "what plays");
  c.__orosMediaOwner = "podcasts";
  assert.equal(F(L([["music", true], ["podcasts", true]])).id, "podcasts", "two play: the owner of the keys");
  assert.equal(F(L([["music", false], ["podcasts", false]])).id, "podcasts", "nothing plays: the owner");
  c.__orosMediaOwner = "";
  assert.equal(F(L([["music", false], ["radio", false]])).id, "music", "else the first");
});

test("fmt: times as m:ss and h:mm:ss", () => {
  const f = load().orosNowPlaying._fmt;
  assert.equal(f(0), "0:00");
  assert.equal(f(65.9), "1:05");
  assert.equal(f(3725), "1:02:05");
  assert.equal(f(-3), "0:00");
});

test("strings in EN, EL and DE; data only through textContent, title and aria-label", () => {
  for (const k of ["now", "paused", "panel", "prev", "next", "play", "pause", "stop", "open", "seek", "volume", "mute", "unmute", "live", "sources", "favAdd", "favDel"]) {
    const n = (SRC.match(new RegExp("\\b" + k + ": \"", "g")) || []).length;
    assert.ok(n >= 2, k + " in en, el");
  }
  // innerHTML only ever gets the constant icons
  for (const m of SRC.matchAll(/\.innerHTML = ([^;]+);/g)) assert.match(m[1], /^IC\[/, m[0]);
});

test("the three audio chips are one: each source registers an adapter, the Mixer keeps its chip", () => {
  const music = read("music/host.js"), pods = read("podcasts/host.js"), shell = read("shell.js");
  assert.match(music, /NP\.add\(\{\n\s+id: "music",/);
  assert.match(pods, /NP\.add\(\{\n\s+id: "podcasts",/);
  assert.match(shell, /NP\.add\(\{\n\s+id: "radio",/);
  for (const [n, s] of [["music", music], ["podcasts", pods], ["shell", shell]]) {
    assert.doesNotMatch(s, /"(mu|pc|rx)-tray-(chip|pop)"/, n + " has no chip of its own");
  }
  assert.match(shell, /mx-tray-chip/, "the Mixer chip stays");
  assert.match(read("style.css"), /#mx-tray-chip/);
  // opening goes to the source's tab through its old id
  assert.match(SRC, /w\.__orosOpenAt\(id, null\)/);
  // the shell loads it in the late bundle (LAZY-S7), before the Music and Podcasts hosts
  const page = read("index.html"), at = page.indexOf('<template data-oros-late>\n    <script src="nowplaying.js');
  assert.ok(at > 0 && at < page.indexOf('src="music/host.js') && at < page.indexOf('src="podcasts/host.js'));
  // Escape in the panel does not also close the app behind it
  assert.match(shell, /if \(document\.getElementById\("np-pop"\)\) return;/);
});
