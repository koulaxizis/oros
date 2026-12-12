// Passwords PW-K5: encrypted photos of cards and documents. A photo is
// a file on the orOS disk (PmKinds.PHOTO_DIR), sealed on the device
// with its own AES-256-GCM key that only the entry holds (hidden
// reserved field "oros:ph.<id>"); the id is the additional data. The
// field format, the file format (round trip through WebCrypto here),
// older builds keeping the field, and the app's rules (picture drawn
// again, files written before the entry, nothing kept on close).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { webcrypto } = require("crypto");

const ROOT = path.join(__dirname, "..");
const K = require(path.join(ROOT, "passwords", "pmkinds.js"));
const PC = require(path.join(ROOT, "passwords", "pmcore.js"));
const KEY = Buffer.alloc(32, 7).toString("base64");

test("photo field: hidden, reserved, checked on the way in and out", () => {
  const f = K.photoField("0123456789abcdef", KEY, "image/jpeg");
  assert.deepEqual(f, { h: 1, n: "oros:ph.0123456789abcdef", v: "1|" + KEY + "|image/jpeg" });
  assert.ok(K.isReserved(f.n) && K.isPhotoField(f.n));
  assert.equal(K.photoField("../etc", KEY, "image/jpeg"), null);
  assert.equal(K.photoField("0123456789abcdef", "short", "image/jpeg"), null);
  assert.equal(K.photoField("0123456789abcdef", KEY, "text/html"), null);
  const e = { fields: [f, { n: "oros:ph.0123456789abcdef", v: f.v }, { n: "oros:ph.ffff", v: f.v },
    { n: "oros:ph.1111111111111111", v: "1|" + KEY + "|image/svg+xml" }, { n: "Note", v: "x" }] };
  assert.deepEqual(K.photosOf(e), [{ id: "0123456789abcdef", path: "/internal/Passwords/Photos/0123456789abcdef.enc", key: KEY, type: "image/jpeg" }]);
  assert.equal(K.photoPath("0123456789abcdef/../x"), null);
  // not a visible field, not exported to Bitwarden
  const entry = PC.normEntry({ id: "00000000000000aa", m: 1, c: 1, title: "ID", fields: [{ n: "oros:k", v: "idcard" }, f] });
  assert.equal(K.visibleFields(entry).length, 0);
  assert.ok(!JSON.stringify(K.toBitwardenItem ? K.toBitwardenItem(entry) : {}).includes(KEY));
});

test("file format: OPWP v1 + IV + AES-GCM with the id as additional data", async () => {
  const id = "00112233445566aa", raw = Buffer.from(KEY, "base64"), iv = new Uint8Array(12).fill(3);
  const pic = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const k = await webcrypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) }, k, pic));
  const file = K.photoPack(iv, ct);
  assert.deepEqual(Array.from(file.slice(0, 5)), [79, 80, 87, 80, 1]);
  const x = K.photoUnpack(file);
  const pt = new Uint8Array(await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: x.iv, additionalData: new TextEncoder().encode(id) }, k, x.ct));
  assert.deepEqual(Array.from(pt), Array.from(pic));
  // another photo's id does not open it
  await assert.rejects(webcrypto.subtle.decrypt({ name: "AES-GCM", iv: x.iv, additionalData: new TextEncoder().encode("ffffffffffffffff") }, k, x.ct));
  assert.equal(K.photoUnpack(new Uint8Array(10)), null);
  assert.equal(K.photoUnpack(new Uint8Array([1, 2, 3, 4, 5].concat(new Array(40).fill(0)))), null);
});

test("the app: picture drawn again, files before the entry, nothing kept, only with the orOS disk", () => {
  const src = fs.readFileSync(path.join(ROOT, "passwords", "pmapp.js"), "utf8");
  assert.match(src, /cv\.toBlob\(function \(b\) \{\s*wipeCanvas\(cv\);/);
  assert.match(src, /"image\/jpeg", 0\.88\);/);
  assert.match(src, /\(ph \? ph\.write\(\) : Promise\.resolve\(\)\)\.then\(function \(\) \{\s*return save\(/);
  assert.match(src, /additionalData: new TextEncoder\(\)\.encode\(id\)/);
  assert.match(src, /d\.onClose\(function \(\) \{ urls\.forEach\(function \(u\) \{ URL\.revokeObjectURL\(u\); \}\)/);
  assert.match(src, /var ph = PK\.PHOTO_KINDS\.indexOf\(kind\) >= 0 && photoFs\(\) \?/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "passwords.js"), "utf8");
  for (const k of ["ph.title", "ph.hint", "ph.add", "ph.remove", "ph.alt", "ph.missing", "ph.bad", "ph.readFail", "ph.writeFail", "ph.show"]) {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  }
});
