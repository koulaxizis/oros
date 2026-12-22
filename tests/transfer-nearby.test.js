// ΑΥΤ-7 wave 2: transfer/nearby.js pure parts (what the bridge says is made safe, block formats).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const N = require("../transfer/nearby.js");

test("a device from the bridge is made safe, or dropped", () => {
  const d = N.cleanDevice({ id: "0123456789abcdef", alias: "Phone\u0000 <b>x</b>", model: "Pixel", type: "mobile", secure: true, seen: 5 });
  assert.deepStrictEqual(d, { id: "0123456789abcdef", alias: "Phone <b>x</b>", model: "Pixel", type: "mobile", secure: true, seen: 5 });
  assert.strictEqual(N.cleanDevice({ id: "../../x", alias: "a" }), null);
  assert.strictEqual(N.cleanDevice({ id: "0123456789abcdef", alias: "" }), null);
  assert.strictEqual(N.cleanDevice({ id: "0123456789abcdef", alias: "a", type: "toaster" }).type, "desktop");
  assert.strictEqual(N.cleanDevice({ id: "0123456789abcdef", alias: "x".repeat(300) }).alias.length, 64);
});

test("an ask keeps its counts and at most 200 names", () => {
  const files = Array.from({ length: 300 }, (_, i) => ({ name: "f" + i + ".jpg", size: i }));
  const a = N.cleanAsk({ ask: "00112233aabbccdd", from: { alias: "Anna", type: "mobile" }, files, count: 300, total: 9 });
  assert.strictEqual(a.files.length, 200);
  assert.strictEqual(a.count, 300);
  assert.strictEqual(a.alias, "Anna");
  assert.strictEqual(N.cleanAsk({ ask: "zz" }), null);
  assert.strictEqual(N.cleanAsk({ ask: "00112233aabbccdd", files: [{ name: 5 }] }).files.length, 0);
  assert.strictEqual(N.cleanAsk({ ask: "00112233aabbccdd", count: -1, total: NaN }).total, 0);
});

test("a received file needs its 16-hex key and a name", () => {
  assert.ok(N.cleanReceived({ key: "aaaaaaaaaaaaaaaa", name: "a/b.txt", size: 3 }));
  assert.strictEqual(N.cleanReceived({ key: "AAAA", name: "a" }), null);
  assert.strictEqual(N.cleanReceived({ key: "aaaaaaaaaaaaaaaa", name: "" }), null);
});

test("ORN1 and ORF1 blocks match the bridge's layout", () => {
  const b = new Uint8Array(N.orn1(7, 2, 1048576, new Uint8Array([1, 2, 3])));
  assert.deepStrictEqual([...b.slice(0, 4)], [79, 82, 78, 49]);
  const dv = new DataView(b.buffer);
  assert.strictEqual(dv.getUint32(4, true), 7);
  assert.strictEqual(dv.getUint32(8, true), 2);
  assert.strictEqual(dv.getUint32(12, true), 1048576);
  assert.deepStrictEqual([...b.slice(16)], [1, 2, 3]);

  const f = new Uint8Array(15);
  f.set([79, 82, 70, 49]);
  new DataView(f.buffer).setUint32(4, 4194304, true);
  new DataView(f.buffer).setUint32(8, 3, true);
  f.set([9, 8, 7], 12);
  const r = N.parseOrf1(f.buffer);
  assert.strictEqual(r.offset, 4194304);
  assert.deepStrictEqual([...r.data], [9, 8, 7]);
  assert.strictEqual(N.parseOrf1(f.buffer.slice(0, 14)), null);      // length says 3, only 2 came
  assert.strictEqual(N.parseOrf1(new Uint8Array(12).buffer), null);   // not ORF1
});

test("retries back off and stop growing at five minutes", () => {
  assert.strictEqual(N.retryMs(0), 15000);
  assert.strictEqual(N.retryMs(2), 60000);
  assert.strictEqual(N.retryMs(50), 300000);
});

test("every string has EN, EL and DE", () => {
  const de = {};
  global.orosPack = (lang, app, table) => { if (lang === "de" && app === "transfer") Object.assign(de, table); };
  require("../i18n/de/transfer.js");
  delete global.orosPack;
  Object.keys(N.STR.en).forEach((k) => {
    assert.ok(N.STR.el[k], "el " + k);
    assert.ok(de[k], "de " + k);
  });
});

test("the shell loads it, deferred, and the card writes only text", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /<script src="transfer\/nearby\.js\?v=[^"]+" defer><\/script>/);
  const src = fs.readFileSync(path.join(__dirname, "..", "transfer", "nearby.js"), "utf8");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/);
});
