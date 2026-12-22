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

test("the shell loads it in the late bundle (BOOT-L1, not before the desktop), and the card writes only text", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const late = html.split("<template data-oros-late>").slice(1).map((x) => x.split("</template>")[0]).join("");
  assert.match(late, /<script src="transfer\/nearby\.js\?v=[^"]+"><\/script>/);
  assert.equal(html.split("transfer/nearby.js").length, 2, "loaded once, never before the desktop");
  const src = fs.readFileSync(path.join(__dirname, "..", "transfer", "nearby.js"), "utf8");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/);
});

test("the orOS Android app has its own Files nearby screen; single apps never do (NEAR-A)", () => {
  const G = require("../android/tools/gen.js");
  const web = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.webmanifest"), "utf8"));
  const xml = G.build(web)["AndroidManifest.xml"];
  assert.match(xml, /android:name="\.NearbyActivity"[\s\S]*?android:scheme="oros-near"/);
  assert.match(xml, /CHANGE_WIFI_MULTICAST_STATE/);
  assert.ok(G.REMOVE_NODES.some((n) => n[0] === "activity" && n[1] === ".NearbyActivity"), "removed from single and page apps");
  const java = fs.readFileSync(path.join(__dirname, "..", "android/app/src/main/java/online/useoros/twa/PhoneBridge.java"), "utf8");
  assert.match(java, /o\.put\("near", FULL\)/);
  const phone = fs.readFileSync(path.join(__dirname, "..", "phone.js"), "utf8");
  assert.match(phone, /scheme=oros-near;package=online\.useoros\.twa;end/);
  const nb = fs.readFileSync(path.join(__dirname, "..", "android/app/src/main/java/online/useoros/twa/Nearby.java"), "utf8");
  assert.match(nb, /if \(!got\.equals\(want\)\) throw new java\.security\.cert\.CertificateException\("fingerprint"\)/, "https only to the announced certificate");
  assert.match(nb, /respond\(out, 403, null\)/, "no answer is no");
  for (const d of ["values", "values-el", "values-de"]) {
    const s = fs.readFileSync(path.join(__dirname, "..", "android/app/src/main/res", d, "strings.xml"), "utf8");
    for (const k of ["nb_title", "nb_accept", "nb_decline", "nb_fail_fp"]) assert.match(s, new RegExp('name="' + k + '"'), d + " " + k);
  }
});

test("no internet: QR texts parse only as what they are (OFF-1)", () => {
  const O = require("../transfer/offline.js");
  const sig = "A".repeat(60);
  assert.deepStrictEqual(O.parse(O.offerText("7K2M9QXH4RTB", sig)), { kind: "offer", code: "7K2M9QXH4RTB", sig });
  assert.deepStrictEqual(O.parse(" " + O.answerText(sig) + "\n"), { kind: "answer", sig });
  assert.strictEqual(O.parse("OROST1.7K2M9QXH4RTB.<script>"), null);
  assert.strictEqual(O.parse("OROST1.short." + sig), null);
  assert.strictEqual(O.parse("https://evil.test/" + sig), null);
  assert.strictEqual(O.parse("OROST2." + "A".repeat(9000)), null);
  const html = fs.readFileSync(path.join(__dirname, "..", "transfer", "index.html"), "utf8");
  assert.match(html, /<script src="offline\.js\?v=[^"]+"><\/script>/);
});
