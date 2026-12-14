// Studio recording through the sound card with orOS Bridge 0.3.0
// (Studio v1.12.0): the sound card part of studio/bridge.js against a
// stand-in bridge (audioDevices, audioOpen, audioPlay + ORP1 blocks,
// audioStart/Stop, takeRead + ORT1 blocks), and the wiring in studio.js,
// index.html and the EN/EL/DE strings and help.
// Run: node --test tests/*.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// The stand-in: a card with 4 inputs; what was played comes back on
// input 1/2 LAT frames later, input 3/4 at half the level.
function fakeBridge() {
  const token = "ab".repeat(32), seen = [], LAT = 7;
  let play = null, take = null;
  class WS {
    constructor() {
      this.readyState = 0;
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen({}); }, 0);
    }
    reply(j) { setTimeout(() => this.onmessage && this.onmessage({ data: j instanceof ArrayBuffer ? j : JSON.stringify(j) }), 0); }
    close() { this.readyState = 3; setTimeout(() => this.onclose && this.onclose({}), 0); }
    send(d) {
      if (typeof d !== "string") {
        const dv = new DataView(d), tag = String.fromCharCode(...new Uint8Array(d, 0, 4));
        const at = dv.getUint32(4, true), n = dv.getUint32(8, true), ch = dv.getUint16(12, true);
        seen.push({ tag, at, n, ch });
        for (let c = 0; c < ch; c++) play[c].set(new Float32Array(d.slice(16 + c * n * 4, 16 + (c + 1) * n * 4)), at);
        return;
      }
      const m = JSON.parse(d);
      seen.push(m);
      const ok = (x) => this.reply(Object.assign({ id: m.id, ok: true }, x || {}));
      if (m.op === "auth") return ok();
      if (m.op === "audioDevices") return ok({ backends: [
        { id: "wasapi", label: "Windows Audio (WASAPI)", exclusive: true, ok: true,
          inputs: [{ name: "Line (EIE)", channels: 4, default: false }, { name: "Mic", channels: 1, default: true }, { name: 7 }],
          outputs: [{ name: "Speakers", channels: 2, default: true }] },
        { id: "jack", label: "JACK", ok: false, error: "JACK is not running" },
        { id: "Bad Id!", label: "x", ok: true }] });
      if (m.op === "audioOpen") { this.rec = m.record; return ok({ sr: 44100, period: 256, inputs: 4, outputs: 2, latency: LAT, record: m.record }); }
      if (m.op === "audioPlay") { play = Array.from({ length: m.channels }, () => new Float32Array(m.frames)); return ok(); }
      if (m.op === "audioStart") return ok();
      if (m.op === "midiDevices") return ok({ inputs: ["AKAI EIE", "", 7, "x".repeat(201)] });
      if (m.op === "midiTake") return ok({ events: [[480, 0x90, 60, 100], [960, 0x80, 60, 0], [1000, 0xf8, 0, 0], ["x", 0x90, 1, 1], [5, 0x90, 1]] });
      if (m.op === "liveOpen") return ok({ h: 9, latency: 32, monitor: 32 + LAT, inputs: 2, outputs: 2, editor: true, on: m.on, record: m.record || "dry" });
      if (m.op === "audioStop") {
        const n = (play && play[0] ? play[0].length : 0) + LAT + 10;
        take = this.rec.map((ch) => {
          const x = new Float32Array(n);
          for (let i = LAT; i < n; i++) { const v = play[ch & 1] && i - LAT < play[ch & 1].length ? play[ch & 1][i - LAT] : 0; x[i] = ch < 2 ? v : v * 0.5; }
          return x;
        });
        return ok({ frames: n, lost: 0 });
      }
      if (m.op === "takeRead") {
        const got = Math.max(0, Math.min(m.frames, take[0].length - m.offset)), nch = take.length;
        const b = new ArrayBuffer(16 + nch * got * 4), dv = new DataView(b);
        new Uint8Array(b).set([79, 82, 84, 49]);
        dv.setUint32(4, m.offset, true); dv.setUint32(8, got, true); dv.setUint16(12, nch, true);
        take.forEach((x, c) => new Float32Array(b, 16 + c * got * 4, got).set(x.subarray(m.offset, m.offset + got)));
        this.reply(b);
        return ok({ frames: got });
      }
      return ok();
    }
  }
  return { WS, seen, token, LAT };
}
function load(f) {
  global.WebSocket = f.WS;
  const p = require.resolve(path.join(ROOT, "studio", "bridge.js"));
  delete require.cache[p];
  const mod = require(p);
  const store = { "oros-studio-bridge": f.token };
  mod.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  return mod.StudioBridge;
}

test("bridge.js: the sound cards are cleaned (ids, names, channels)", async () => {
  const f = fakeBridge(), B = load(f);
  await B.connect();
  const list = await B.devices();
  assert.deepEqual(list.map((b) => [b.id, b.ok, b.exclusive]), [["wasapi", true, true], ["jack", false, false]]);
  assert.deepEqual(list[0].inputs, [{ name: "Line (EIE)", channels: 4, def: false }, { name: "Mic", channels: 1, def: true }]);
  assert.deepEqual(list[1].inputs, []);
});

test("bridge.js: the song goes ahead in blocks, the take comes back whole and in step", async () => {
  const f = fakeBridge(), B = load(f);
  await B.connect();
  const j = await B.audioOpen({ backend: "wasapi", input: "Line (EIE)", record: [0, 3] });
  assert.equal(f.seen.find((m) => m.op === "audioOpen").period, 256);
  const N = 150000, L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) { L[i] = Math.fround(((i % 101) - 50) / 100); R[i] = -L[i]; }
  await B.play([L, R], 0);
  const blocks = f.seen.filter((m) => m.tag === "ORP1");
  assert.deepEqual(blocks.map((b) => [b.at, b.n, b.ch]), [[0, 65536, 2], [65536, 65536, 2], [131072, N - 131072, 2]]);
  await B.start();
  const s = await B.stop();
  const steps = [];
  const take = await B.take(s.frames, 2, (x) => steps.push(x));
  assert.equal(take.length, 2);
  assert.equal(take[0].length, s.frames);
  for (let i = 0; i < N; i += 997) {
    assert.equal(take[0][i + j.latency], L[i], "input 1 at " + i);
    assert.equal(take[1][i + j.latency], Math.fround(R[i] * 0.5), "input 4 at " + i);
  }
  assert.equal(f.seen.filter((m) => m.op === "takeRead").length, 3);
  assert.equal(steps[steps.length - 1], 1);
  // nothing to play: an empty play, no blocks
  const before = f.seen.filter((m) => m.tag === "ORP1").length;
  await B.play([], 0);
  const last = f.seen.filter((m) => m.op === "audioPlay").pop();
  assert.deepEqual([last.frames, last.channels], [0, 0]);
  assert.equal(f.seen.filter((m) => m.tag === "ORP1").length, before);
});

test("wiring: settings, recording path, every string in EN/EL/DE and the help", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  ["io-mode", "io-sec", "io-pair", "io-code", "io-pair-go", "io-on", "io-be", "io-in", "io-ch", "io-out", "io-ex", "io-ex-sec",
    "io-meters", "io-test", "io-refresh", "io-status", "io-off", "io-connect"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  // the take: rendered at the card's rate, played and recorded by the bridge, placed minus its round trip and the offset
  assert.match(js, /renderMix\(\{ a: from, b: from \+ songSec \}, j\.sr\)/);      // at most one take long (projects run to three hours)
  assert.match(js, /ioRec\.lat = \(j\.latency \| 0\) \/ j\.sr \+ prefs\.lat \/ 1000;/);
  assert.match(js, /if \(ioOn\(\) && !keysOpen\(\)\) \{/);
  assert.match(js, /if \(recording && ioRec\) \{ stopIoRec\(\); return; \}/);
  assert.match(js, /renderMix\(r, rate\)\.then\(function \(chans\) \{ done\(chans\); \}, fail\);/, "the export uses the same mix");
  assert.match(js, /takeBlob\(g, r\.sr\)/);                                   // a song take: 24-bit WAV, a book take: 24-bit FLAC (A2)
  assert.match(js, /new Blob\(\[C\.wavBytes\(chans, rate, 24(, ai)?\)\]/);
  // prefs.io stays on this device: normalized, never in the synced data
  assert.match(js, /io: normIo\(p\.io\),/);
  const keys = Array.from(new Set(js.match(/"io\.[a-zA-Z]+"/g)));
  assert.ok(keys.length >= 25);
  keys.forEach((k) => {
    assert.equal(js.split(k + ":").length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes(k + ":"), k + " in DE");
  });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => {
    const h = read(f);
    assert.ok(/orOS Bridge\)/.test(h) && /JACK/.test(h) && /PipeWire/.test(h) && /ASIO®/.test(h), f);
  });
});

test("ASIO: one card records and plays, the logo wherever ASIO is offered", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  assert.match(js, /function ioOutName\(\) \{ return prefs\.io\.be === "asio" \? prefs\.io\.inp : prefs\.io\.out; \}/);
  assert.equal(js.split("output: ioOutName()").length - 1, 2, "the check and the take");
  assert.ok(!/output: prefs\.io\.out/.test(js));
  assert.match(js, /\$\("io-out-sec"\)\.hidden = prefs\.io\.be === "asio";/);
  assert.match(js, /\$\("io-asio"\)\.hidden = !ioDevs\.some\(function \(x\) \{ return x\.id === "asio"; \}\);/);
  assert.match(html, /<p id="io-asio" class="io-asio" hidden><img src="\.\.\/help\/asio-compatible\.svg" alt="ASIO is a registered trademark of Steinberg Media Technologies GmbH\."/);
  assert.equal((js.match(/"io\.hint": "[^"]*ASIO®/g) || []).length, 2, "EN and EL");
  assert.match(de, /"io\.hint": "[^"]*ASIO®/);
  const dl = read("download/index.html");
  assert.equal(dl.split('src="../help/asio-compatible.svg"').length - 1, 2, "EN and EL bridge cards");
  assert.equal(dl.split("releases/latest/download/oros-bridge-windows-x64.zip").length - 1, 2);
});

// ---- a plugin live on the inputs (orOS Bridge 0.5.0) ----
test("bridge.js: liveOpen, liveSet and liveClose reach the bridge as they are", async () => {
  const f = fakeBridge(), B = load(f);
  await B.connect();
  await B.audioOpen({ backend: "wasapi", record: [0, 1] });
  const j = await B.liveOpen({ plugin: "clap:amp", inputs: [0, 1], out: 0, gain: 0.8, on: true, record: "wet", state: "AAAA" });
  assert.deepEqual([j.h, j.latency, j.monitor], [9, 32, 32 + f.LAT]);
  const sent = f.seen.find((m) => m.op === "liveOpen");
  assert.deepEqual([sent.plugin, sent.inputs, sent.out, sent.gain, sent.on, sent.record, sent.state], ["clap:amp", [0, 1], 0, 0.8, true, "wet", "AAAA"]);
  await B.liveSet({ gain: 1.5 });
  assert.equal(f.seen.find((m) => m.op === "liveSet").gain, 1.5);
  await B.liveClose();
  assert.ok(f.seen.some((m) => m.op === "liveClose"));
});

test("live plugin: settings, the take path, the track keeps the plugin, EN/EL/DE and the help", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  ["io-fx-sec", "io-fx", "io-fx-on", "io-fx-gain", "io-fx-gout", "io-fx-wet", "io-fx-win"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  // the check and the take both put the plugin live on the open card, wet only for a take
  assert.match(js, /return ioLiveOpen\(ioChannels\(dev \? dev\.channels : 2\), false, /);
  assert.match(js, /return ioLiveOpen\(ioRec\.record, wet, tr\)/);
  // its sound is kept before the card closes, and both waits for a closing card
  assert.match(js, /return ioLiveDone\(\)\.then\(function \(st\) \{ if \(r\.live && st\) r\.live\.b64 = st\.b64; return chans; \}\);/);
  assert.match(js, /ioClosing = ioLiveDone\(\)\.then\(function \(\) \{ return BRG\.audioClose\(\); \}\)/);
  assert.equal(js.split("Promise.resolve(ioClosing)").length - 1, 2);
  // a wet take is moved back by the plugin's latency; a dry one keeps the plugin on the track
  assert.match(js, /x\.set\(d\.subarray\(Math\.min\(d\.length, r\.live\.latency\)\)\);/);
  assert.match(js, /if \(i === 0 && r\.live && !r\.live\.wet && !dest\.br\) return ioKeepLive\(dest, r\.live\)/);
  assert.match(js, /var want = tr && tr\.br \? tr\.br\.id : tr && tr\.lv \? tr\.lv\.id :/, "the freeze picks the track's live plugin");
  // a plugin too slow or broken is said once
  assert.match(js, /lv\.slow \? t\("io\.fxSlow"/);
  // prefs: plugin id checked, level 0..200 %
  assert.match(js, /gain: isFinite\(gain\) \? clamp\(gain, 0, 200\) : 100, wet: fx\.wet === true/);
  ["io.fx", "io.fxNone", "io.fxHint", "io.fxGain", "io.fxRec", "io.fxDry", "io.fxWet", "io.fxTesting", "io.fxOld", "io.fxFail", "io.fxSlow", "io.fxFailed", "io.fxWinFirst"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  // the bridge runs on Linux too
  assert.ok(!/small free program for Windows that/.test(js) && !/πρόγραμμα για Windows που/.test(js) && !/Programm für Windows,/.test(de));
  [["studio/help.en.txt", "`Listen through a plugin`"], ["studio/help.el.txt", "`Ακρόαση μέσα από plugin`"], ["i18n/de/help/studio.txt", "`Über ein Plugin hören`"]].forEach(([f, k]) => {
    assert.ok(read(f).split(k).length - 1 >= 2, f);
  });
});

test("core: track.lv (recorded through a live plugin) is checked", () => {
  const C = require(path.join(ROOT, "studio", "core.js"));
  const base = { id: "tabcdef12", m: 1, p: "pabcdef12", name: "Guitar" };
  const ok = C.normTrack(Object.assign({}, base, { lv: { id: "clap:com.amp", name: "Amp", st: "/internal/Studio/bridge/tabcdef12.live.txt" } }));
  assert.deepEqual(ok.lv, { id: "clap:com.amp", name: "Amp", st: "/internal/Studio/bridge/tabcdef12.live.txt" });
  assert.equal(C.normTrack(Object.assign({}, base, { lv: { id: "vst2:x" } })).lv, undefined);
  assert.equal(C.normTrack(Object.assign({}, base, { lv: { id: "clap:x", st: "/internal/Studio/../Music/a" } })).lv.st, "");
  assert.equal(C.normTrack(base).lv, undefined);
});

// ---- an instrument plugin live from a MIDI keyboard the bridge reads (0.6.0) ----
test("bridge.js: the keyboards and the take's notes are cleaned", async () => {
  const f = fakeBridge(), B = load(f);
  await B.connect();
  assert.deepEqual(await B.midiDevices(), ["AKAI EIE"]);
  assert.deepEqual(await B.midiTake(), [[480, 0x90, 60, 100], [960, 0x80, 60, 0]]);
});

test("live instrument: the notes it got become Studio notes (sustain, held notes, latency)", () => {
  const js = read("studio/studio.js");
  const src = /\n  function ioNotes\(ev, sr, lat, endSec\) \{[\s\S]*?\n  \}\n/.exec(js)[0];
  const ioNotes = new Function("C", src + "; return ioNotes;")({ MAX_NOTES: 100, MIN_NOTE: 0.01 });
  const sr = 1000, near = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  const out = ioNotes([
    [1000, 0x90, 60, 100], [1500, 0x80, 60, 0],          // a note
    [2000, 0xb0, 64, 127], [2100, 0x90, 62, 90], [2200, 0x90, 62, 0], [2600, 0xb0, 64, 0],   // held by the pedal
    [3000, 0x91, 64, 70],                                 // still held at the end
  ], sr, 0.1, 4);
  assert.equal(out.length, 3);
  assert.ok(near(out[0], [60, 0.9, 0.5, 100]), JSON.stringify(out[0]));
  assert.ok(near(out[1], [62, 2.0, 0.5, 90]), JSON.stringify(out[1]));
  assert.ok(near(out[2], [64, 2.9, 1.1, 70]), JSON.stringify(out[2]));
  assert.deepEqual(ioNotes([[0, 0x80, 60, 0]], sr, 0, 1), []);
});

test("live instrument: settings, the record path, the browser keyboard quiet, EN/EL/DE and the help", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  ["io-midi-sec", "io-midi", "io-fx-hint", "io-fx-wet-sec"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(js, /if \(ioOn\(\) && prefs\.io\.fx\.id && prefs\.io\.fx\.inst\) \{ prefs\.arm = target\.id; savePrefs\(\); startIoRec\(target\); return; \}/);
  assert.match(js, /ioRec\.record = ioRec\.inst \? \[\] : ioChannels/);
  assert.match(js, /if \(fx\.inst\) o\.midi = fx\.midi;/);
  assert.match(js, /return BRG\.midiTake\(\)\.then\(function \(ev\) \{ r\.midi = ev; return \[\]; \}\);/);
  assert.match(js, /if \(r\.live && r\.live\.inst\) return ioKeepNotes\(r\);/);
  assert.match(js, /if \(ioLive && ioLive\.inst\) return;/, "Web MIDI stays quiet while the bridge plays the keyboard");
  assert.match(js, /gain: isFinite\(gain\) \? clamp\(gain, 0, 200\) : 100, wet: fx\.wet === true, inst: fx\.inst === true, midi: str\(fx\.midi, 200\)/);
  ["io.midi", "io.noKeys", "io.fxInstHint", "io.fxInstTesting", "io.fxNoKeys"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  [["studio/help.en.txt", "`MIDI keyboard`"], ["studio/help.el.txt", "`Πληκτρολόγιο MIDI`"], ["i18n/de/help/studio.txt", "`MIDI-Keyboard`"]].forEach(([f, k]) => assert.ok(read(f).includes(k), f));
});
