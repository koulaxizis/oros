// STUDIO-DAW E2: SoundFont (.sf2) instruments and instruments made from
// your own sounds. A small SoundFont is written here byte by byte.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const F = require(path.join(ROOT, "studio/sf2.js"));
const SFZ = require(path.join(ROOT, "studio/sfz.js"));

function chunk(id, body) {
  const b = Buffer.alloc(8 + body.length + (body.length & 1));
  b.write(id, 0, "latin1"); b.writeUInt32LE(body.length, 4); body.copy(b, 8);
  return b;
}
const list = (type, parts) => chunk("LIST", Buffer.concat([Buffer.from(type, "latin1")].concat(parts)));
const name20 = (s) => { const b = Buffer.alloc(20); b.write(s, 0, "latin1"); return b; };
function recs(size, rows, fill) { const b = Buffer.alloc(size * rows.length); rows.forEach((r, i) => fill(b, i * size, r)); return b; }
// gens: [oper, amount] or [oper, lo, hi] for ranges
const gens = (rows) => recs(4, rows, (b, a, r) => { b.writeUInt16LE(r[0], a); if (r.length === 3) { b.writeUInt8(r[1], a + 2); b.writeUInt8(r[2], a + 3); } else b.writeInt16LE(r[1], a + 2); });
const bags = (rows) => recs(4, rows, (b, a, r) => { b.writeUInt16LE(r, a); b.writeUInt16LE(0, a + 2); });
function soundFont() {
  // samples: A (100 frames, root 60, loop 20..80), L and R of a pair (50 frames each)
  const smpl = Buffer.alloc((100 + 46 + 50 + 46 + 50 + 46) * 2);
  for (let i = 0; i < 100; i++) smpl.writeInt16LE(i * 100, i * 2);
  for (let i = 0; i < 50; i++) { smpl.writeInt16LE(-1000, (146 + i) * 2); smpl.writeInt16LE(2000, (242 + i) * 2); }
  const G = F.G;
  // preset 0 "Keys" (bank 0, program 5): zone 0 global (pan +100 = 20 % right), zone 1 -> instrument 0
  // preset 1 "Kit" (bank 128, program 0): zone 2 -> instrument 0 with keyRange 36-40
  const phdr = recs(38, [["Keys", 5, 0, 0], ["Kit", 0, 128, 2], ["EOP", 0, 0, 3]], (b, a, r) => { name20(r[0]).copy(b, a); b.writeUInt16LE(r[1], a + 20); b.writeUInt16LE(r[2], a + 22); b.writeUInt16LE(r[3], a + 24); });
  const pbag = bags([0, 1, 2, 4]);
  const pgen = gens([[G.pan, 100], [G.instrument, 0], [G.keyRange, 36, 40], [G.instrument, 0]]);
  // instrument 0: global zone (attack 0 tc = 1 s, attenuation 60 cB), zone A (keys 0-63, loop), zone L, zone R (keys 64-127)
  const inst = recs(22, [["Inst", 0], ["EOI", 4]], (b, a, r) => { name20(r[0]).copy(b, a); b.writeUInt16LE(r[1], a + 20); });
  const ibag = bags([0, 2, 6, 8, 10]);
  const igen = gens([[G.attackVol, 0], [G.atten, 60],
    [G.keyRange, 0, 63], [G.sampleModes, 1], [G.fineTune, 10], [G.sampleID, 0],
    [G.keyRange, 64, 127], [G.sampleID, 1],
    [G.keyRange, 64, 127], [G.sampleID, 2]]);
  const shdr = recs(46, [["A", 0, 100, 20, 80, 44100, 60, -5, 0, 1], ["L", 146, 196, 0, 0, 22050, 72, 0, 2, 4], ["R", 242, 292, 0, 0, 22050, 72, 0, 1, 2], ["EOS", 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    (b, a, r) => { name20(r[0]).copy(b, a); [r[1], r[2], r[3], r[4], r[5]].forEach((v, k) => b.writeUInt32LE(v, a + 20 + k * 4)); b.writeUInt8(r[6], a + 40); b.writeInt8(r[7], a + 41); b.writeUInt16LE(r[8], a + 42); b.writeUInt16LE(r[9], a + 44); });
  const body = Buffer.concat([Buffer.from("sfbk", "latin1"), list("INFO", [chunk("ifil", Buffer.from([2, 0, 4, 0]))]), list("sdta", [chunk("smpl", smpl)]),
    list("pdta", [chunk("phdr", phdr), chunk("pbag", pbag), chunk("pmod", Buffer.alloc(10)), chunk("pgen", pgen), chunk("inst", inst), chunk("ibag", ibag),
      chunk("imod", Buffer.alloc(10)), chunk("igen", igen), chunk("shdr", shdr)])]);
  const riff = chunk("RIFF", body);
  return riff.buffer.slice(riff.byteOffset, riff.byteOffset + riff.length);
}

test("a SoundFont's presets are listed, by bank and program", () => {
  const sf = F.parse(soundFont());
  assert.deepEqual(sf.presets.map((p) => [p.i, p.name, p.bank, p.prog]), [[0, "Keys", 0, 5], [1, "Kit", 128, 0]]);
  assert.throws(() => F.parse(new ArrayBuffer(16)), /notsf2/);
  const bad = new Uint8Array(soundFont()); bad.set([0x41, 0x42, 0x43, 0x44], 8);    // RIFF but not sfbk
  assert.throws(() => F.parse(bad.buffer));
});

test("a preset becomes regions Studio's SFZ player reads, and mono WAV samples", () => {
  const sf = F.parse(soundFont());
  const b = F.build(sf, 0);
  assert.equal(b.name, "Keys");
  assert.equal(b.files.length, 3);
  assert.deepEqual(b.files.map((f) => [f.name, f.data.length, f.rate]), [["s0001.wav", 100, 44100], ["s0002.wav", 50, 22050], ["s0003.wav", 50, 22050]]);
  assert.equal(b.files[0].data[3], 300);
  assert.equal(b.files[2].data[0], 2000);
  const p = SFZ.parse(b.sfz);
  assert.equal(p.regions.length, 3);
  const [a, l, r] = p.regions;
  assert.equal(a.sample, "s0001.wav"); assert.equal(a.lokey, 0); assert.equal(a.hikey, 63); assert.equal(a.center, 60);
  assert.equal(a.tune, 5, "fine tune 10 plus the sample's -5 cents");
  assert.equal(a.volume, -2.4, "60 cB with the 0.4 most players use");
  assert.equal(a.pan, 20, "the preset's pan adds to the instrument's");
  assert.equal(a.attack, 1, "0 timecents = 1 s");
  assert.equal(a.loop, "loop_continuous"); assert.equal(a.loopStart, 20); assert.equal(a.loopEnd, 79);
  assert.equal(l.center, 72); assert.equal(l.pan, -80, "the left of a pair"); assert.equal(r.pan, 100, "the right of a pair (capped)");
  assert.equal(l.lokey, 64);
  // the kit: the preset's key range narrows the instrument's
  const k = SFZ.parse(F.build(sf, 1).sfz).regions;
  assert.deepEqual(k.map((x) => [x.lokey, x.hikey]), [[36, 40]], "64-127 and 36-40 do not meet; 0-63 and 36-40 do");
  // a WAV of 16-bit mono
  const w = F.wav(Int16Array.from([1, -2, 3]), 22050);
  assert.equal(Buffer.from(w.slice(0, 4)).toString("latin1"), "RIFF");
  assert.equal(new DataView(w.buffer).getUint32(24, true), 22050);
  assert.equal(new DataView(w.buffer).getInt16(46, true), -2);
  assert.equal(w.length, 50);
});

test("Studio: SoundFont import and an instrument from your own sounds", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html");
  assert.match(html, /<input type="file" id="sf2-file" accept="\.sf2,audio\/x-soundfont" hidden>/);
  assert.match(html, /<dialog id="sf2-dlg" aria-labelledby="sf2-title">/);
  assert.match(html, /<button type="button" id="smk-btn" class="chip" data-i18n="smk.btn" hidden>/);
  assert.match(js, /Promise\.all\(\[lazyScript\("sf2\.js", "StudioSf2"\), file\.arrayBuffer\(\)\]\)/);
  assert.match(js, /kind = p\.bank === 128 \? "drums"/, "a drum kit (bank 128) is a drum instrument");
  assert.match(js, /SND\.save\(name, kind, b\.sfz/);
  assert.match(js, /lazyScript\("tunedsp\.js", "StudioTuneDsp"\)/);
  assert.match(js, /"<region> sample=s0001\.wav lokey=0 hikey=127 pitch_keycenter=" \+ root/);
  assert.match(js, /" key=" \+ \(SMK_KEY \+ k\) \+ " pitch_keycenter=" \+ \(SMK_KEY \+ k\) \+ " loop_mode=one_shot/);
  // the clip's sound as heard: gain and fades baked in, reversed clips read backwards
  assert.match(js, /d\[i\] = \(k >= 0 && k < src\.length \? src\[k\] : 0\) \* g \* C\.fadeGainAt\(c, i \/ sr \/ r\);/);
  const de = read("i18n/de/studio.js");
  (js.match(/t\("(sf|smk)\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1)).concat(["sf.import", "sf.title", "sf.preset", "sf.go", "smk.btn"]).forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /\.sf2/, f));
});
