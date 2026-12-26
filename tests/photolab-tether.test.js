// Photo Lab › Take from camera (TETHER-1): photolab/tether.js pure parts
// (what the bridge says, made safe; ORC1 frames into one file) and wiring.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const T = require("../photolab/tether.js");

function frame(shot, off, total, bytes) {
  const b = new Uint8Array(16 + bytes.length), dv = new DataView(b.buffer);
  b.set([79, 82, 67, 49]);
  dv.setUint32(4, shot, true); dv.setUint32(8, off, true); dv.setUint32(12, total, true);
  b.set(bytes, 16);
  return b.buffer;
}

test("cameras and settings from the bridge are made safe", () => {
  const c = T.cleanCameras([{ id: "Canon EOS@usb:001,004", model: "Canon EOS", port: "usb:001,004" }, { id: "" }, { id: 5 }, null, { id: "x".repeat(301) }]);
  assert.deepStrictEqual(c, [{ id: "Canon EOS@usb:001,004", model: "Canon EOS", port: "usb:001,004" }]);
  assert.deepStrictEqual(T.cleanCameras("nope"), []);
  const s = T.cleanSettings([
    { key: "iso", value: "100", choices: ["100", "200", 400, "x".repeat(65)] },
    { key: "aperture", value: "f/4", choices: [] },
    { key: "flash", value: "on", choices: ["on"] },
    { key: "iso", value: "800", choices: ["800"] }]);
  assert.deepStrictEqual(Object.keys(s), ["iso", "aperture"]);
  assert.deepStrictEqual(s.iso.choices, ["100", "200"]);
  assert.strictEqual(s.aperture.readonly, true, "no choices: shown, not set");
});

test("ORC1 frames in any order make the file; a missing or wrong frame gives nothing", () => {
  const data = Uint8Array.from({ length: 2500 }, (_, i) => (i * 7) & 255);
  const A = T.assembler();
  assert.ok(A.add(frame(3, 1000, 2500, data.subarray(1000, 2000))));
  assert.ok(A.add(frame(3, 0, 2500, data.subarray(0, 1000))));
  assert.ok(A.add(frame(3, 2000, 2500, data.subarray(2000))));
  assert.deepStrictEqual(Array.from(A.take(3, 2500)), Array.from(data));
  assert.strictEqual(A.take(3, 2500), null, "taken once");
  const B = T.assembler();
  B.add(frame(4, 0, 2500, data.subarray(0, 1000)));
  assert.strictEqual(B.take(4, 2500), null, "a frame is missing");
  assert.strictEqual(B.add(frame(5, 2000, 2500, data.subarray(0, 1000))), false, "past the end");
  assert.strictEqual(B.add(new Uint8Array([79, 82, 83, 49, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]).buffer), false, "a scan strip is not a photo");
  assert.strictEqual(B.add(frame(6, 0, 500 * 1024 * 1024, new Uint8Array(1))), false, "too big");
});

test("error codes become messages; unknown ones the general one", () => {
  assert.strictEqual(T.errKey("claimed"), "tt.e.claimed");
  assert.strictEqual(T.errKey("windows"), "tt.e.windows");
  assert.strictEqual(T.errKey("<b>"), "tt.e.other");
});

test("wiring: File › Take from camera… loads tether.js; strings EN/EL; help; only text in the page", () => {
  const rd = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const panels = rd("photolab/panels.js");
  assert.match(panels, /id: "tether"/);
  assert.match(panels, /"tether\.js"/);
  const S = rd("photolab/strings.js");
  const keys = ["menu.tether", "tt.title", "tt.camera", "tt.iso", "tt.aperture", "tt.shutter", "tt.shoot", "tt.again", "tt.code", "tt.looking", "tt.ready",
    "tt.taking", "tt.pair", "tt.badCode", "tt.nobridge", "tt.old", "tt.none", "tt.note", "tt.done", "tt.doneNoCopy",
    "tt.e.claimed", "tt.e.busy", "tt.e.gone", "tt.e.unsupported", "tt.e.nogphoto2", "tt.e.windows", "tt.e.other"];
  for (const k of keys) assert.strictEqual(S.split('"' + k + '"').length - 1, 2, k + " in EN and EL");
  const src = rd("photolab/tether.js");
  for (const k of src.match(/"tt\.[\w.]+"/g)) if (k !== '"tt.e."') assert.ok(keys.includes(k.slice(1, -1)), "used key " + k);
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.match(src, /ws:\/\/127\.0\.0\.1:/);
  assert.match(rd("photolab/help.en.txt"), /## Take from camera/);
  assert.match(rd("photolab/help.el.txt"), /## Λήψη από κάμερα/);
  assert.match(rd("photolab/app.js"), /tether: \{ camera: ""/);
});
