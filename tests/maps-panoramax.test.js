// Maps wave E8: Panoramax street photos (maps/panoramax-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../maps/panoramax-core.js");

const U = "0b3f6c2e-1d4a-4f5b-9a8c-7e6d5c4b3a21";
const U2 = "aa3f6c2e-1d4a-4f5b-9a8c-7e6d5c4b3a22";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";

test("panoramax: instance is an https origin only", () => {
  assert.equal(X.normInstance(""), X.DEFAULT);
  assert.equal(X.normInstance("panoramax.ign.fr"), "https://panoramax.ign.fr");
  assert.equal(X.normInstance("http://Panoramax.example.org/x/y"), "https://panoramax.example.org");
  assert.equal(X.normInstance("https://user@evil.example"), "");
  assert.equal(X.normInstance("https://localhost:8080"), "");
  assert.equal(X.normInstance("javascript:alert(1)"), "");
  assert.equal(X.api("", "/users/me"), "https://panoramax.openstreetmap.fr/api/users/me");
});

test("panoramax: token answer needs a JWT and a claim link on the same server", () => {
  const ok = { id: U.toUpperCase(), jwt_token: JWT, links: [{ rel: "claim", href: X.DEFAULT + "/api/auth/tokens/" + U + "/claim" }] };
  assert.deepEqual(X.parseGenerate(ok, ""), { id: U, jwt: JWT, claim: X.DEFAULT + "/api/auth/tokens/" + U + "/claim" });
  assert.equal(X.parseGenerate(Object.assign({}, ok, { links: [{ rel: "claim", href: "https://evil.example/claim" }] }), ""), null);
  assert.equal(X.parseGenerate(Object.assign({}, ok, { links: [{ rel: "claim", href: "https://panoramax.openstreetmap.fr.evil.example/x" }] }), ""), null);
  assert.equal(X.parseGenerate(Object.assign({}, ok, { jwt_token: "not a jwt" }), ""), null);
  assert.equal(X.parseGenerate(Object.assign({}, ok, { id: "../x" }), ""), null);
  assert.equal(X.parseGenerate(null, ""), null);
});

test("panoramax: prefs keep a token only for its own server, step from the list", () => {
  const p = X.normPrefs({ inst: "", tok: { id: U, jwt: JWT, ok: true, inst: X.DEFAULT }, step: 10 });
  assert.equal(p.tok.ok, true);
  assert.equal(p.step, 10);
  assert.equal(X.normPrefs({ inst: "panoramax.ign.fr", tok: { id: U, jwt: JWT, ok: true, inst: X.DEFAULT } }).tok, null);
  assert.equal(X.normPrefs({ step: 7 }).step, 5);
  assert.equal(X.normPrefs({ tok: { id: U, jwt: "x", ok: true } }).tok, null);
  assert.equal(X.normPrefs({ tok: { id: U, jwt: JWT, ok: "yes" } }).tok.ok, false);
  assert.equal(X.normPrefs({ tok: { id: U, jwt: JWT, claim: "https://evil.example/c" } }).tok.claim, undefined);
});

test("panoramax: queue items are strict, sorted, deduplicated and capped", () => {
  const it = (id, at, extra) => Object.assign({ id, at, lat: 37.98, lon: 23.72, bytes: 1000 }, extra || {});
  assert.equal(X.normItem(it("../a", 1)), null);
  assert.equal(X.normItem(it("abcdef1", 1, { lat: 99 })), null);
  assert.equal(X.normItem(it("abcdef1", 1, { bytes: X.LIM.bytes + 1 })), null);
  assert.equal(X.normItem(it("abcdef1", 1, { key: "x1", name: "Kiosk" })).key, undefined, "key must be n/w/r + id");
  const n = X.normItem(it("abcdef1", 1, { key: "n42", name: " Kiosk\u0007 1 ", acc: 4.6 }));
  assert.equal(n.key, "n42"); assert.equal(n.name, "Kiosk 1"); assert.equal(n.acc, 5);
  const q = X.normQueue({ list: [it("bbbbbb1", 5), it("aaaaaa1", 2), it("bbbbbb1", 9), null] });
  assert.deepEqual(q.list.map((x) => x.id), ["aaaaaa1", "bbbbbb1"]);
  const many = []; for (let i = 0; i < X.LIM.queue + 5; i++) many.push(it("p" + String(i).padStart(6, "0"), i + 1));
  assert.equal(X.normQueue({ list: many }).list.length, X.LIM.queue);
});

test("panoramax: upload requests and answers", () => {
  assert.deepEqual(X.uploadSetBody("  orOS\u0000 walk ", 0), { title: "orOS walk", estimated_nb_files: 1, sort_method: "time-asc" });
  assert.equal(X.uploadSetBody("", 5).title, "orOS Maps");
  assert.equal(X.uploadSetBody("x", 9999).estimated_nb_files, X.LIM.queue);
  const f = X.fileFields({ lat: 37.5, lon: 23.25, at: Date.UTC(2026, 11, 21, 10, 0, 0) });
  assert.deepEqual(f, { override_latitude: "37.5", override_longitude: "23.25", override_capture_time: "2026-12-21T10:00:00.000Z" });
  assert.equal(X.pictureId({ picture_id: U.toUpperCase() }), U);
  assert.equal(X.pictureId({ picture_id: "<img>" }), "");
  assert.equal(X.uploadSetId({ id: U }), U);
  assert.equal(X.uploadSetId({}), "");
});

test("panoramax: place tag uses panoramax, then panoramax:1…9, never twice", () => {
  assert.deepEqual(X.placeTag({}, U), { panoramax: U });
  assert.deepEqual(X.placeTag({ panoramax: U2 }, U), { "panoramax:1": U });
  assert.equal(X.placeTag({ panoramax: U }, U.toUpperCase()), null);
  assert.equal(X.placeTag({}, "x"), null);
  const full = { panoramax: "a" }; for (let i = 1; i <= 9; i++) full["panoramax:" + i] = "b";
  assert.equal(X.placeTag(full, U), null);
});

test("panoramax: photo walk takes the next photo after the step, never on a poor fix", () => {
  const a = { lat: 37.98, lon: 23.72, acc: 5 };
  assert.equal(X.due(null, a, 5), true);
  assert.equal(X.due(null, { lat: 37.98, lon: 23.72, acc: 40 }, 5), false);
  assert.equal(X.due(a, { lat: 37.98003, lon: 23.72, acc: 5 }, 5), false, "≈3 m");
  assert.equal(X.due(a, { lat: 37.98006, lon: 23.72, acc: 5 }, 5), true, "≈6.7 m");
  assert.equal(X.due(a, { lat: 37.98006, lon: 23.72, acc: 5 }, 10), false);
  assert.equal(X.due(a, { lat: NaN, lon: 1 }, 5), false);
});
