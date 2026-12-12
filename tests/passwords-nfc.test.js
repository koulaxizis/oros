// Passwords: a contactless card's number and expiry read by NFC in the
// Android apps (PW-K6, BR-PHONE v15). phone.js runs in a VM with a fake
// app port: the read starts only after the app said nfc "ok", answers
// count only for the announced nonce and are checked; solo.js relays
// nfc for orOS Passwords; pmapp.js offers it only on payment cards;
// the Android side never sends GENERATE AC and only BIO apps get NFC.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const JAVA = ["android", "app", "src", "main", "java", "online", "useoros", "twa"];

function boot() {
  const handlers = {}, timers = [];
  const store = {};
  const root = {
    document: { hidden: false, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, documentElement: { lang: "en" } },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    location: { origin: "https://useoros.online", href: "" },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    crypto: require("crypto").webcrypto,
    console: { warn() {}, log() {} },
    setInterval: () => 0, clearInterval() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].fn = null; },
    JSON, Math, Date, Promise, Array, Object, String, Number, RegExp, Error, Intl, Uint8Array
  };
  root.window = root;
  root.parent = root;
  const ctx = vm.createContext(root);
  vm.runInContext(read("phone.js"), ctx, { filename: "phone.js" });
  const sent = [];
  const port = { postMessage: (s) => sent.push(JSON.parse(s)), close() {}, onmessage: null };
  handlers.message.forEach((fn) => fn({ ports: [port], source: null, origin: "https://useoros.online" }));
  const fromApp = (m) => port.onmessage({ data: JSON.stringify(m) });
  return { P: root.orosPhone, sent, fromApp, timers, root };
}

const rejects = (p) => p.then(() => { throw new Error("resolved"); }, (e) => e.message);

test("PW-K6 phone.js: no read before the app says nfc ok", async () => {
  const { P, sent, fromApp } = boot();
  assert.equal(P.nfc(), "");
  assert.equal(await rejects(P.nfcRead()), "nfc-unavailable");
  fromApp({ t: "af-state", af: {}, pkg: "online.useoros.passwords", nfc: "off" });
  assert.equal(P.nfc(), "off");
  assert.equal(await rejects(P.nfcRead()), "nfc-off");
  fromApp({ t: "af-state", af: {}, pkg: "online.useoros.passwords", nfc: "maybe" });
  assert.equal(P.nfc(), "", "an unknown value counts as no app");
  assert.ok(!sent.some((m) => m.t === "nfc"));
});

test("PW-K6 phone.js: announce, open the reader, take only the matching answer", async () => {
  const { P, sent, fromApp, root } = boot();
  fromApp({ t: "af-state", af: {}, pkg: "online.useoros.passwords", nfc: "ok" });
  const p = P.nfcRead();
  const want = sent.filter((m) => m.t === "nfc").pop();
  assert.equal(want.op, "want");
  assert.match(want.n, /^[0-9a-f]{32}$/);
  assert.equal(root.location.href, "intent://card?n=" + want.n + "#Intent;scheme=oros-nfc;package=online.useoros.passwords;end");
  fromApp({ t: "nfc", op: "card", n: "0".repeat(32), num: "4111111111111111", exp: "12/29" });   // not ours
  fromApp({ t: "nfc", op: "card", n: want.n, num: "4111111111111111", exp: "12/29", name: "JANE DOE" });
  assert.deepEqual({ ...(await p) }, { num: "4111111111111111", exp: "12/29", name: "JANE DOE" });
});

test("PW-K6 phone.js: bad fields are dropped, failures and the 90 s wait reject", async () => {
  const { P, sent, fromApp, timers } = boot();
  fromApp({ t: "state", contacts: "ask", calendar: "ask", nfc: "ok" });
  fromApp({ t: "af-state", af: {}, pkg: "online.useoros.twa", nfc: "ok" });
  let p = P.nfcRead(), n = sent.filter((m) => m.t === "nfc").pop().n;
  fromApp({ t: "nfc", op: "card", n, num: "4111111111111111", exp: "13/29", name: "<img src=x>" });
  assert.deepEqual({ ...(await p) }, { num: "4111111111111111", exp: "", name: "" });
  p = P.nfcRead(); n = sent.filter((m) => m.t === "nfc").pop().n;
  fromApp({ t: "nfc", op: "card", n, num: "41111" });
  assert.equal(await rejects(p), "nfc-unread", "a short number is no card");
  p = P.nfcRead(); n = sent.filter((m) => m.t === "nfc").pop().n;
  fromApp({ t: "nfc", op: "fail", n, code: "cancel" });
  assert.equal(await rejects(p), "nfc-cancel");
  p = P.nfcRead();
  timers.filter((x) => x.fn && x.ms === 90000).pop().fn();
  assert.equal(await rejects(p), "nfc-timeout");
});

test("PW-K6 solo.js relays nfc and opens only the card reader link", () => {
  const so = read("solo.js");
  assert.match(so, /var TO_APP = \{[^}]*"nfc": 1 \};/);
  assert.match(so, /var TO_PAGE = \{[^}]*"nfc": 1 \};/);
  assert.match(so, /\^intent:\\\/\\\/card\\\?n=\[0-9a-f\]\{32\}#Intent;scheme=oros-nfc;package=online\\\.useoros\\\.\(twa\|passwords\);end\$/);
});

test("PW-K6 pmapp.js: only payment cards, CVV never filled, strings in EN/EL/DE", () => {
  const pm = read("passwords", "pmapp.js");
  assert.match(pm, /if \(kind === "card" && phone\(\) && phone\(\)\.nfc && phone\(\)\.nfc\(\) && phone\(\)\.nfc\(\) !== "none"\)/);
  const ui = pm.slice(pm.indexOf('t("nf.read")'), pm.indexOf('card.appendChild(nfcRow)'));
  assert.ok(ui.length > 0);
  assert.doesNotMatch(ui, /inputs\.(cvv|pin)/, "the security code and PIN are never filled");
  const de = read("i18n", "de", "passwords.js");
  for (const k of ["nf.read", "nf.done", "nf.off", "nf.timeout", "nf.unread", "nf.unavailable"]) {
    assert.equal(pm.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.match(de, new RegExp('"' + k.replace(".", "\\.") + '":'), k + " DE");
  }
  for (const f of ["help.en.txt", "help.el.txt"]) assert.match(read("passwords", f), /NFC/, f);
});

test("PW-K6 Android: read only, nonce-bound, NFC only in the BIO apps", () => {
  const emv = read(...JAVA, "Emv.java");
  assert.doesNotMatch(emv, /0x80,\s*\(byte\)\s*0xAE|GENERATE AC\s*=|\(byte\) 0xAE/, "never GENERATE AC");
  assert.match(emv, /0x5F20|0x5F24|0x5A/);
  const act = read(...JAVA, "NfcActivity.java");
  assert.match(act, /Pattern\.compile\("\[0-9a-f\]\{32\}"\)/);
  assert.match(act, /enableReaderMode/);
  assert.doesNotMatch(act, /Log\.[dewiv]\(/, "nothing is logged");
  const br = read(...JAVA, "PhoneBridge.java");
  assert.match(br, /case "nfc"/);
  assert.match(br, /NfcActivity\.announce\(/);
  const gen = read("android", "tools", "gen.js");
  assert.match(gen, /NfcActivity/);
  assert.match(gen, /android\.hardware\.nfc/);
  assert.match(read("android", "app", "build.gradle"), /oros-nfc/);
  for (const v of ["values", "values-el", "values-de"]) assert.match(read("android", "app", "src", "main", "res", v, "strings.xml"), /name="nfc_hold"/, v);
});
