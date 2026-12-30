// QR-WIFI: a scanned WIFI: code joins the network on orOS USB /
// Portable (qr/qr.js joinWifi ↔ oros-usb system/extension/content.js
// "oros-wifi-join" / "oros-wifi-join-done").
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "qr", "qr.js"), "utf8");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}
function fakeDoc(attr, answer) {
  const ls = {}, sent = [];
  const doc = {
    documentElement: { getAttribute: (k) => (k === "data-oros-wifi" ? attr : null) },
    addEventListener: (n, f) => { (ls[n] = ls[n] || []).push(f); },
    removeEventListener: (n, f) => { ls[n] = (ls[n] || []).filter((x) => x !== f); },
    dispatchEvent: (e) => {
      sent.push(e);
      if (answer !== undefined) setTimeout(() => (ls["oros-wifi-join-done"] || []).slice().forEach((f) => f({ detail: answer })), 1);
    },
    defaultView: { CustomEvent: function (type, o) { this.type = type; this.detail = o.detail; } }
  };
  return { doc, sent };
}
const make = (win) => new Function("window",
  block("  function shellWin()", "  // ---------- 8c. Scanner") + "return { wifiDoc, joinWifi };")(win);

test("Connect shows only where the system marks the shell", () => {
  const on = fakeDoc("1"), off = fakeDoc(null);
  const top = { document: on.doc };
  assert.equal(make({ parent: top }).wifiDoc(), on.doc);
  assert.equal(make({ parent: { document: off.doc } }).wifiDoc(), null);
});

test("join sends the name and password and reads the answer; no password for an open network", async () => {
  const a = fakeDoc("1", JSON.stringify({ ok: true }));
  const R = make({ parent: { document: a.doc } });
  const o = await R.joinWifi(a.doc, { ssid: "Σπίτι", pass: "secret123", sec: "WPA" });
  assert.deepEqual(o, { ok: true, error: "" });
  assert.equal(a.sent[0].type, "oros-wifi-join");
  assert.deepEqual(JSON.parse(a.sent[0].detail), { ssid: "Σπίτι", pass: "secret123" });
  const b = fakeDoc("1", JSON.stringify({ ok: false, error: "busy" }));
  const o2 = await R.joinWifi(b.doc, { ssid: "Cafe", pass: "x", sec: "nopass" });
  assert.deepEqual(JSON.parse(b.sent[0].detail), { ssid: "Cafe", pass: "" });
  assert.deepEqual(o2, { ok: false, error: "busy" });
  const c = fakeDoc("1", "not json");
  assert.deepEqual(await R.joinWifi(c.doc, { ssid: "A", pass: "", sec: "nopass" }), { ok: false, error: "timeout" });
});

test("strings in EN and EL", () => {
  ["res.join", "res.joining", "res.joined", "res.joinFail", "res.joinBusy", "res.joinBad", "res.joinNone"].forEach((k) =>
    assert.equal(src.split('"' + k + '":').length - 1, 2, k));
});
