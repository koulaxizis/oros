// Passwords PW-K2 kinds (passwords/pmkinds.js 1.2.0): Wi-Fi networks,
// ID cards, passports, driving licences, health cards, bank accounts,
// membership cards, software licences, crypto wallets, SSH keys and
// own types. They are reserved fields like the PW-K1 kinds, so an
// older orOS keeps them whole; checked here with the shipped pmcore of
// 4.96.00 and with this build's merge. Also: the Wi-Fi QR text, the
// identity split, the Bitwarden round trip, the barcodes (Code 128 and
// EAN-13 vectors from python-barcode 0.16.1) and the OpenSSH key form.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const nodeCrypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "passwords");
const K = require(path.join(DIR, "pmkinds.js"));
const PC = require(path.join(DIR, "pmcore.js"));
const A = require(path.join(DIR, "afindex.js"));

const NOW = Date.UTC(2026, 11, 12, 12);

function oldCore() {
  const src = fs.readFileSync(path.join(__dirname, "fixtures", "pmcore-4.96.00.js"), "utf8");
  const sandbox = { module: { exports: {} }, Uint8Array, Math, JSON, Date, String, Number, Object, Array, isFinite, parseInt, Promise };
  sandbox.globalThis = sandbox; sandbox.crypto = globalThis.crypto;
  vm.runInNewContext(src, sandbox);
  return sandbox.module.exports;
}
function blank(title) {
  const e = PC.blankEntry(NOW);
  e.title = title || "";
  return e;
}

const SAMPLES = {
  wifi: { ssid: "Home;Net", pw: "p:a\\ss,1", sec: "SAE", hidden: "1" },
  idcard: { last: "Papadopoulou", first: "Maria", num: "AK 123456", birth: "1990-02-03", issued: "2020-01-01", exp: "2035-01-01", auth: "Τ.Α. Αθηνών", country: "GR" },
  passport: { last: "Papadopoulou", first: "Maria", num: "AB1234567", nat: "GR", birth: "1990-02-03", place: "Athina", sex: "F", issued: "2021-05-05", exp: "2031-05-04", auth: "Αρχηγείο", country: "GR" },
  license: { last: "P", first: "M", num: "L-77", birth: "1990-02-03", cats: "AM, B", issued: "2010-01-01", exp: "2027-01-01", auth: "Περιφέρεια", country: "GR" },
  health: { holder: "Maria P", num: "03029012345", insurer: "e-ΕΦΚΑ", card: "8030000000", exp: "2028-12-31", country: "GR" },
  bank: { holder: "Maria P", bank: "Bank", iban: "GR16 0110 1250 0000 0001 2300 695", bic: "ETHNGRAA", acct: "123/456", phone: "2100000000" },
  member: { holder: "Maria P", num: "5901234123457", code: "ean13", pin: "1234", exp: "2027-06-30" },
  software: { ver: "6", key: "AAAA-BBBB\nCCCC-DDDD", email: "m@example.org", order: "R-1", bought: "2024-02-02", exp: "" },
  crypto: { net: "Bitcoin", addr: "bc1qexampleexampleexample", seed: "abandon ability able about above absent", pass: "x" },
  ssh: { priv: "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----", pub: "ssh-ed25519 AAAA m@pc", fp: "SHA256:x", pass: "" },
  custom: { type: "Library card" }
};

test("every PW-K2 kind is a kind with its own prefix and spec", () => {
  assert.equal(K.version, "1.2.0");
  for (const k of K.K2) {
    assert.ok(K.KINDS.includes(k), k);
    assert.ok(/^[a-z]{2}$/.test(K.PRE[k]), k);
    assert.ok(K.specOf(k).length, k);
    for (const s of K.specOf(k)) assert.ok(K.EN[K.PRE[k] + "." + s.k], k + "." + s.k + " has an English export name");
  }
  const pres = Object.values(K.PRE);
  assert.equal(new Set(pres).size, pres.length, "prefixes are unique");
  assert.deepEqual(Object.keys(SAMPLES).sort(), K.K2.slice().sort());
});

test("typed values round trip through withData / dataOf, hidden where secret", () => {
  for (const [kind, data] of Object.entries(SAMPLES)) {
    const e = PC.normEntry(K.withData(blank("T " + kind), kind, data, [{ h: 0, n: "Note", v: "x" }]));
    assert.equal(K.kindOf(e), kind);
    const want = {};
    for (const [k, v] of Object.entries(data)) if (v) want[k] = v;
    assert.deepEqual(K.dataOf(e), want, kind);
    for (const s of K.specOf(kind)) {
      const f = e.fields.find((x) => x.n === "oros:" + K.PRE[kind] + "." + s.k);
      if (f) assert.equal(f.h, s.h ? 1 : 0, kind + "." + s.k);
    }
    assert.deepEqual(K.visibleFields(e), [{ h: 0, n: "Note", v: "x" }]);
    assert.ok(K.hasContent(e));
  }
});

test("opt, bool and multi fields are cleaned", () => {
  const w = K.dataOf(K.withData(blank(), "wifi", { ssid: " a ", pw: "p", sec: "WPA9", hidden: "false" }));
  assert.deepEqual(w, { ssid: "a", pw: "p" });
  assert.equal(K.dataOf(K.withData(blank(), "wifi", { ssid: "a", hidden: "yes" })).hidden, "1");
  const s = K.dataOf(K.withData(blank(), "ssh", { priv: "\r\nline1\r\nline2\n" }));
  assert.equal(s.priv, "line1\nline2", "a key keeps its lines");
  assert.equal(K.dataOf(K.withData(blank(), "crypto", { addr: "a\nb" })).addr, "a b", "text fields stay one line");
});

test("only login, card, otp, bank, member and software keep websites", () => {
  for (const kind of K.KINDS) {
    const base = blank("x"); base.urls = ["https://x.example"];
    const e = K.withData(base, kind, kind === "custom" ? { type: "T" } : {});
    assert.equal(e.urls.length, K.URL_KINDS.includes(kind) ? 1 : 0, kind);
  }
  assert.deepEqual(K.URL_KINDS, ["login", "card", "otp", "bank", "member", "software"]);
});

test("an older orOS (4.96.00) and this merge keep every PW-K2 value", () => {
  const OLD = oldCore();
  const list = Object.entries(SAMPLES).map(([kind, data], i) => {
    const e = K.withData(blank("T" + i), kind, data, []);
    e.id = (i + 10).toString(16).padStart(16, "a");
    return PC.normEntry(e);
  });
  const snap = { d: {}, e: list, v: 1 };
  const viaOld = OLD.normSnap(JSON.parse(JSON.stringify(snap)));
  const merged = PC.mergeSnap(viaOld, PC.emptySnap());
  for (const e of list) {
    const back = merged.e.find((x) => x.id === e.id);
    assert.deepEqual(back.fields, e.fields, K.kindOf(e));
  }
});

test("own types: content is the title or a field; the type name survives", () => {
  const e = K.withData(blank(""), "custom", { type: "Gym" }, [{ h: 1, n: "Locker code", v: "42" }]);
  assert.ok(K.hasContent(e));
  assert.equal(K.summary(e), "Gym");
  assert.ok(!K.hasContent(K.withData(blank(""), "custom", { type: "" }, [])));
});

test("expiry status and dates: documents, cards, membership cards", () => {
  const p = K.withData(blank(), "passport", { exp: "2027-01-10" });
  assert.equal(K.status(p, Date.UTC(2026, 11, 1)), "soon");
  assert.equal(K.status(p, Date.UTC(2027, 0, 11)), "expired");
  assert.equal(K.status(p, Date.UTC(2026, 0, 1)), "ok" === "ok" ? "" : "", "far away: no status");
  assert.deepEqual(K.expiries(p), [{ key: "exp", date: "2027-01-10" }]);
  const c = K.withData(blank(), "card", { num: "4111111111111111", exp: "02/28" });
  assert.deepEqual(K.expiries(c), [{ key: "exp", date: "2028-02-29" }], "a card runs to the end of its month");
  const id = K.withData(blank(), "identity", { first: "M", idexp: "2026-12-20", passexp: "2030-01-01" });
  assert.equal(K.status(id, NOW), "soon");
  assert.deepEqual(K.expiries(id).map((x) => x.key), ["idexp", "passexp"]);
  // issue and purchase dates are no expiry
  const sw = K.withData(blank(), "software", { bought: "2020-01-01" });
  assert.equal(K.status(sw, NOW), "");
});

test("Wi-Fi QR text: escapes, security, hidden networks, and back", () => {
  assert.equal(K.wifiQr(SAMPLES.wifi), "WIFI:T:SAE;S:Home\\;Net;P:p\\:a\\\\ss\\,1;H:true;;");
  assert.deepEqual(K.parseWifiQr(K.wifiQr(SAMPLES.wifi)), { ssid: "Home;Net", pw: "p:a\\ss,1", sec: "SAE", hidden: "1" });
  assert.equal(K.wifiQr({ ssid: "Cafe", sec: "WPA" }), "WIFI:T:nopass;S:Cafe;;", "no password: an open network");
  assert.equal(K.wifiQr({ ssid: "Home", pw: "secret12" }), "WIFI:T:WPA;S:Home;P:secret12;;");
  assert.equal(K.wifiQr({}), "");
  assert.deepEqual(K.parseWifiQr("WIFI:S:My net;T:WPA;P:abc;;"), { ssid: "My net", pw: "abc", sec: "WPA", hidden: "" });
  assert.deepEqual(K.parseWifiQr("wifi:T:nopass;S:Open;;"), { ssid: "Open", pw: "", sec: "nopass", hidden: "" });
  assert.equal(K.parseWifiQr("WIFI:T:WEP;S:Old;P:12345;H:true;;").sec, "WEP");
  assert.equal(K.parseWifiQr("otpauth://totp/x?secret=AAAA"), null);
  assert.equal(K.parseWifiQr("WIFI:T:WPA;P:x;;"), null, "a network needs a name");
});

test("an identity's documents and IBAN move to entries of their own", () => {
  const id = PC.normEntry(K.withData(Object.assign(blank("Me"), { tags: ["family"] }), "identity", {
    first: "Maria", middle: "G", last: "P", birth: "1990-02-03", tax: "123456789", ssn: "99",
    idno: "AK 1", idexp: "2030-01-01", pass: "AB2", passexp: "2031-01-01", lic: "L3", iban: "GR16 0110 1250 0000 0001 2300 695"
  }, [{ h: 0, n: "Blood type", v: "0+" }]));
  let n = 0;
  const r = K.splitIdentity(id, { idcard: "ID", passport: "PP", license: "DL", bank: "Bank" }, () => (++n).toString(16).padStart(16, "0"), NOW);
  assert.deepEqual(K.dataOf(r.person), { first: "Maria", middle: "G", last: "P", birth: "1990-02-03", tax: "123456789", ssn: "99" });
  assert.deepEqual(K.visibleFields(r.person), [{ h: 0, n: "Blood type", v: "0+" }]);
  assert.ok(r.person.m > id.m);
  assert.deepEqual(r.docs.map((d) => [K.kindOf(d), d.title, d.tags]), [
    ["idcard", "ID", ["family"]], ["passport", "PP", ["family"]], ["license", "DL", ["family"]], ["bank", "Bank", ["family"]]]);
  assert.deepEqual(K.dataOf(r.docs[0]), { last: "P", first: "Maria G", num: "AK 1", birth: "1990-02-03", exp: "2030-01-01" });
  assert.deepEqual(K.dataOf(r.docs[3]), { holder: "Maria G P", iban: "GR16 0110 1250 0000 0001 2300 695" });
  assert.equal(K.splitIdentity(r.person, {}, () => "0", NOW), null, "nothing left to move");
  assert.equal(K.splitIdentity(K.withData(blank(), "card", {}), {}, () => "0", NOW), null);
});

test("Bitwarden: PW-K2 kinds export as notes (SSH keys as SSH keys) and come back", () => {
  const list = Object.entries(SAMPLES).map(([kind, data], i) => {
    const e = K.withData(blank("T " + kind), kind, data, [{ h: 1, n: "Extra", v: "e" + i }]);
    e.id = (i + 1).toString(16).padStart(16, "0");
    return PC.normEntry(e);
  });
  const json = JSON.parse(PC.toBitwarden(list));
  const ssh = json.items.find((x) => x.name === "T ssh");
  assert.equal(ssh.type, 5);
  assert.deepEqual(ssh.sshKey, { privateKey: SAMPLES.ssh.priv, publicKey: SAMPLES.ssh.pub, keyFingerprint: SAMPLES.ssh.fp });
  const wifi = json.items.find((x) => x.name === "T wifi");
  assert.equal(wifi.type, 2);
  assert.deepEqual(wifi.fields.slice(0, 2).map((f) => [f.name, f.value]), [["orOS type", "wifi"], ["Network name (SSID)", "Home;Net"]]);
  assert.equal(wifi.fields.find((f) => f.name === "Wi-Fi password").type, 1, "secrets stay hidden fields");
  const back = PC.fromBitwarden(JSON.stringify(json), NOW).entries;
  for (const e of list) {
    const b = back.find((x) => x.title === e.title);
    assert.equal(K.kindOf(b), K.kindOf(e), e.title);
    assert.deepEqual(K.dataOf(b), K.dataOf(e), e.title);
    assert.deepEqual(K.visibleFields(b), K.visibleFields(e), e.title);
  }
});

test("Bitwarden SSH key items from Bitwarden itself become SSH keys", () => {
  const json = { items: [{ type: 5, name: "Server", sshKey: { privateKey: "-----BEGIN…", publicKey: "ssh-ed25519 AAAA", keyFingerprint: "SHA256:abc" } }] };
  const e = PC.fromBitwarden(JSON.stringify(json), NOW).entries[0];
  assert.equal(K.kindOf(e), "ssh");
  assert.deepEqual(K.dataOf(e), { priv: "-----BEGIN…", pub: "ssh-ed25519 AAAA", fp: "SHA256:abc" });
});

// python-barcode 0.16.1: Code128("Hi12"), Code128("12345678"), EAN13("590123412345")
test("barcodes: Code 128 (sets B and C) and EAN-13 match a reference encoder", () => {
  assert.equal(K.code128("Hi12").join(""),
    "1101001000011000101000100001101001001110011011001110010110011011001100011101011");
  assert.equal(K.code128("12345678").join(""),
    "1101001110010110011100100010110001110001011011000010100100011101101100011101011");
  assert.equal(K.ean13("590123412345").join(""),
    "10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101");
  assert.equal(K.ean13("5901234123457").join(""), K.ean13("590123412345").join(""));
  assert.equal(K.ean13("5901234123458"), null, "a wrong check digit");
  assert.equal(K.code128("Ωmega"), null, "outside printable ASCII");
  assert.equal(K.memberCode({ num: "5901234123457" }).code, "ean13");
  assert.equal(K.memberCode({ num: "5901234123458" }).code, "c128", "digits that are no EAN-13 still draw");
  assert.equal(K.memberCode({ num: "AB-12", code: "ean13" }), null);
  assert.equal(K.memberCode({ num: "AB-12", code: "qr" }), null, "the app draws QR codes");
  assert.equal(K.memberCode({ num: "AB-12" }).code, "c128");
});

test("SSH: an Ed25519 key in OpenSSH form that Node's crypto signs with", () => {
  const kp = nodeCrypto.generateKeyPairSync("ed25519");
  const pub = new Uint8Array(kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const seed = new Uint8Array(kp.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32));
  const k = K.sshEd25519(pub, seed.slice(), "maria@pc", 0x01020304);
  assert.match(k.priv, /^-----BEGIN OPENSSH PRIVATE KEY-----\n([A-Za-z0-9+/=]{1,70}\n)+-----END OPENSSH PRIVATE KEY-----\n$/);
  assert.match(k.pub, /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]+=* maria@pc$/);
  // parse the file back: magic, none/none, one key, the public blob, then
  // the private section with its two check numbers, seed‖public, comment
  const raw = Buffer.from(k.priv.split("\n").slice(1, -2).join(""), "base64");
  let o = 0;
  const u32 = () => { const v = raw.readUInt32BE(o); o += 4; return v; };
  const str = () => { const n = u32(); const b = raw.subarray(o, o + n); o += n; return b; };
  assert.equal(raw.subarray(0, 15).toString("binary"), "openssh-key-v1\0"); o = 15;
  assert.equal(str().toString(), "none"); assert.equal(str().toString(), "none"); assert.equal(str().length, 0);
  assert.equal(u32(), 1);
  assert.deepEqual(new Uint8Array(str()), k.blob);
  const priv = str();
  assert.equal(priv.length % 8, 0);
  let p = 0;
  const pu32 = () => { const v = priv.readUInt32BE(p); p += 4; return v; };
  const pstr = () => { const n = pu32(); const b = priv.subarray(p, p + n); p += n; return b; };
  assert.equal(pu32(), 0x01020304); assert.equal(pu32(), 0x01020304);
  assert.equal(pstr().toString(), "ssh-ed25519");
  assert.deepEqual(new Uint8Array(pstr()), pub);
  const both = pstr();
  assert.deepEqual(new Uint8Array(both.subarray(0, 32)), seed);
  assert.equal(pstr().toString(), "maria@pc");
  for (let i = 1; p < priv.length; i++, p++) assert.equal(priv[p], i, "padding 1, 2, 3…");
  // the seed signs like the original key
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(both.subarray(0, 32))]);
  const again = nodeCrypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const sig = nodeCrypto.sign(null, Buffer.from("hi"), again);
  assert.ok(nodeCrypto.verify(null, Buffer.from("hi"), kp.publicKey, sig));
  // fingerprint of the public line
  const blob = K.sshBlob(k.pub);
  assert.deepEqual(blob, k.blob);
  const fp = K.sshFingerprint(new Uint8Array(nodeCrypto.createHash("sha256").update(blob).digest()));
  assert.match(fp, /^SHA256:[A-Za-z0-9+/]{43}$/);
  assert.equal(K.sshBlob("not a key"), null);
  assert.equal(K.sshEd25519(new Uint8Array(31), seed, "", 1), null);
});

test("autofill on the phone: document numbers of PW-K2 entries only as a pick by hand", () => {
  const ic = K.withData(blank("ID"), "idcard", { first: "Maria", last: "P", num: "AK 123456" });
  ic.id = "aaaaaaaaaaaaaaa1";
  const bk = K.withData(blank("Bank"), "bank", { holder: "Maria P", iban: "GR16 0110" });
  bk.id = "aaaaaaaaaaaaaaa2";
  const wf = K.withData(blank("Home"), "wifi", { ssid: "Home", pw: "secret" });
  wf.id = "aaaaaaaaaaaaaaa3";
  const empty = K.withData(blank("No number"), "passport", { first: "M" });
  empty.id = "aaaaaaaaaaaaaaa4";
  const l = A.lists([ic, bk, wf, empty], K, PC);
  assert.deepEqual(l.names.map((n) => [n.i, n.k]), [["aaaaaaaaaaaaaaa1", "doc"], ["aaaaaaaaaaaaaaa2", "doc"]]);
  assert.deepEqual(l.index.map((x) => [x.k, x.x]), [["identity", { idno: "AK 123456" }], ["identity", { iban: "GR16 0110" }]]);
  const names = JSON.stringify(l.names);
  for (const s of ["AK 123456", "GR16", "secret"]) assert.ok(!names.includes(s), s);
  assert.ok(!JSON.stringify(l.index).includes("secret"), "Wi-Fi passwords are never in the phone's fill lists");
});

test("every PW-K2 string exists in English, Greek and German", () => {
  const src = fs.readFileSync(path.join(DIR, "pmapp.js"), "utf8");
  const de = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "i18n/de/passwords.js"), "utf8"), { orosPack: (l, a, o) => Object.assign(de, o) });
  const need = [];
  for (const k of K.K2) need.push("k." + k, "k." + k + "Hint", "kf." + k);
  need.push("kg.acc", "kg.pay", "kg.docs", "kg.home", "kg.other", "kg.yours", "wf.qr", "wf.scan", "mb.show", "sh.gen", "id.split", "id.splitDone");
  for (const key of need) {
    const n = src.split(JSON.stringify(key) + ":").length - 1;
    assert.equal(n, 2, key + " in English and Greek");
    assert.ok(de[key], key + " in German");
  }
});
