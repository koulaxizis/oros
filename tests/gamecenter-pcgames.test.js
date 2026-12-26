// orOS Game Center: Computer games (PCGAMES-1, gamecenter/pcgames.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const P = require("../gamecenter/pcgames.js");

test("PCGAMES-1 asks the launcher only on localhost over http", () => {
  assert.equal(P.local({ hostname: "localhost", protocol: "http:" }), true);
  assert.equal(P.local({ hostname: "127.0.0.1", protocol: "http:" }), true);
  assert.equal(P.local({ hostname: "useoros.online", protocol: "https:" }), false);
  assert.equal(P.local({ hostname: "localhost.evil", protocol: "http:" }), false);
  assert.equal(P.local(null), false);
});

test("PCGAMES-1 keeps only well-formed games from the launcher", () => {
  assert.equal(P.clean(null), null);
  assert.equal(P.clean({ ok: false, games: [] }), null);
  const g = P.clean({ ok: true, games: [
    { id: "steam:620", name: "Portal 2", from: "steam", cover: true },
    { id: "steam:620", name: "Again", from: "steam" },
    { id: "heroic:gog:1207659723", name: " Beneath\u0000a Steel Sky ", from: "heroic" },
    { id: "lutris:celeste", name: "Celeste", from: "lutris", cover: "yes" },
    { id: "file:/etc/passwd", name: "x", from: "steam" },
    { id: "steam:1", name: "", from: "steam" },
    { id: "steam:2", name: "Two", from: "epic" },
    "nope"
  ] });
  assert.deepEqual(g, [
    { id: "steam:620", name: "Portal 2", from: "steam", cover: true },
    { id: "heroic:gog:1207659723", name: "Beneath a Steel Sky", from: "heroic", cover: false },
    { id: "lutris:celeste", name: "Celeste", from: "lutris", cover: false }
  ]);
  assert.equal(P.coverURL("heroic:gog:1"), "/__oros/games?cover=heroic%3Agog%3A1");
});

function fakeFetch(res, calls) {
  return (url, opt) => { calls.push([url, opt]); return Promise.resolve(res); };
}

test("PCGAMES-1 lists and starts through the launcher, with its header", async () => {
  const calls = [];
  const ok = { ok: true, status: 200, headers: { get: () => "application/json" }, json: () => Promise.resolve({ ok: true, games: [{ id: "steam:620", name: "Portal 2", from: "steam" }] }) };
  assert.equal((await P.list(fakeFetch(ok, calls)))[0].name, "Portal 2");
  // GitHub Pages' 404 page, or HTML from anything else: no launcher
  const html = { ok: true, status: 200, headers: { get: () => "text/html" }, json: () => Promise.reject(new Error("x")) };
  assert.equal(await P.list(fakeFetch(html, calls)), null);
  assert.equal(await P.list(() => Promise.reject(new Error("offline"))), null);
  assert.equal(await P.start(fakeFetch({ ok: true, status: 200 }, calls), "steam:620"), "ok");
  const post = calls[calls.length - 1];
  assert.equal(post[1].method, "POST");
  assert.equal(post[1].headers["X-Oros-Games"], "1");
  assert.equal(post[1].body, '{"id":"steam:620"}');
  assert.equal(await P.start(fakeFetch({ ok: false, status: 429 }, calls), "steam:620"), "busy");
  assert.equal(await P.start(fakeFetch({ ok: false, status: 404 }, calls), "steam:620"), "gone");
  assert.equal(await P.start(fakeFetch({ ok: false, status: 502 }, calls), "steam:620"), "fail");
  const n = calls.length;
  assert.equal(await P.start(fakeFetch({ ok: true }, calls), "steam:620;x"), "gone");
  assert.equal(calls.length, n, "a bad id asks nothing");
});

test("PCGAMES-1 the Game Center loads it and has its strings in EN and EL", () => {
  const html = fs.readFileSync(path.join(__dirname, "../gamecenter/index.html"), "utf8");
  assert.match(html, /<script src="pcgames\.js\?v=[0-9.]+"><\/script>/);
  assert.match(html, /id="pc-block"/);
  const js = fs.readFileSync(path.join(__dirname, "../gamecenter/gamecenter.js"), "utf8");
  for (const k of ["pc.title", "pc.note", "pc.note1", "pc.none", "pc.web", "pc.from", "pc.starting", "pc.busy", "pc.gone", "pc.fail"]) {
    assert.equal(js.split('"' + k + '": ').length - 1, 2, k);
  }
});
