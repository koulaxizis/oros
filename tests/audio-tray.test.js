// AUDIO-1 K7 (Chris 2026-12-05): what plays, in the tray menu of the
// installed orOS (oros-portable launcher media.go). nowplaying.js tells
// the launcher at /__oros/media and takes its commands; never on the web.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "nowplaying.js"), "utf8");

function load(origin, locked) {
  const calls = [];
  const ctx = {
    document: { readyState: "complete", querySelector: () => null, getElementById: () => null, addEventListener: () => {} },
    localStorage: { getItem: () => null },
    location: { origin },
    crypto: { getRandomValues: (b) => { b.fill(171); return b; } },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: () => 0,
    fetch: (url, o) => { calls.push([url, o || {}]); return new Promise(() => {}); },
    orosLock: locked ? { apps: { state: (ns) => (ns === "music" ? "lock" : "") } } : undefined,
    JSON, Object, Math, String, Array, Uint8Array, Date, Promise,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, calls };
}
const adapter = (id, s) => ({ id, state: () => s, toggle() {}, prev() {}, next() {}, stop() {} });

test("never on the web: no /__oros/media request outside the launcher's origin", () => {
  for (const o of ["https://useoros.online", "http://localhost:8080", "http://127.0.0.1:47801"]) {
    const { ctx, calls } = load(o);
    ctx.orosNowPlaying.add(adapter("music", { title: "Song", playing: true }));
    assert.equal(calls.length, 0, o);
  }
  const { ctx, calls } = load("http://localhost:47800");
  ctx.orosNowPlaying.add(adapter("music", { title: "Song", playing: true }));
  assert.deepEqual(calls.map((c) => c[0]), ["/__oros/media"], "asks the launcher once");
  assert.equal(calls[0][1].method, undefined);
});

test("what the tray gets: title, line, playing, previous and next; a locked app only its name", () => {
  const b = load("http://localhost:47800").ctx.orosNowPlaying._deskBody;
  const f = { id: "radio", st: { title: "Station", sub: "Artist - Song", playing: true, canPrev: false, canNext: true } };
  const x = b(f);
  assert.deepEqual([x.app, x.title, x.sub, x.playing, x.prev, x.next], ["radio", "Station", "Artist - Song", true, false, true]);
  assert.deepEqual(JSON.parse(JSON.stringify(b(null))), { id: "", title: "" }, "nothing loaded clears");
  const l = load("http://localhost:47800", true).ctx.orosNowPlaying._deskBody(f);
  assert.equal(l.title, "orOS Radio");
  assert.equal(l.sub, "");
});

test("posts carry the launcher's header, the commands are the four the tray sends", () => {
  assert.match(SRC, /headers: \{ "Content-Type": "application\/json", "X-Oros-Media": "1" \}/);
  assert.match(SRC, /"\/__oros\/media\?id=" \+ desk\.id \+ "&after=" \+ desk\.seq/);
  for (const c of ["toggle", "prev", "next", "stop"]) assert.match(SRC, new RegExp('o\\.cmd === "' + c + '"'));
});
