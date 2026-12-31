// Pure logic of the Sound Mixer: mix normalization, ready mixes, the
// saved-mix merge (sync slice "mixer"), level and sleep-timer math.
// Run: node --test tests/
//
// The app is a browser IIFE with no exports, so the constants and
// sections 2–3 are cut out of the source and evaluated on their own.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "mixer/mixer.js"), "utf8");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}
const MX = new Function(
  block("  var STORAGE_KEY", "  // ---------- 1.") +
  block("  function cmpStr(", "  function newId(") +
  block("  // ---------- 2. Mix model", "  // ---------- 4. Storage") +
  "\nreturn { breathAt, BREATHS, BREATH_IDS, okTimer, normTone, toneOn, mixToHash, hashToMix, randomMix, BANDS, dayBand, CATS, CHANNELS, NOISE_COLORS, FADE_MS, PRESETS, PRESET_IDS, normMix, mixOf, sameMix, anyOn," +
  " levelGain, fadeFactor, fmtClock, normSaved, mergeMixer };")();

const ID = "abc123def";
function saved(id, m, name, levels) { return { id, m, name, mix: MX.mixOf(levels || { rain: 50 }) }; }
function data(mixes, tombs) { return { ver: 1, mixes: mixes || [], tombs: tombs || {} }; }

test("normMix fills every channel in order and clamps", () => {
  const m = MX.normMix({ ch: { rain: { o: true, v: 140 }, wind: { o: 1, v: -5 }, "Bad id": { o: 1, v: 3 }, bogus: 7 }, nc: "green" });
  assert.deepEqual(Object.keys(m.ch), MX.CHANNELS);
  assert.deepEqual(m.ch.rain, { o: 1, v: 100 });
  assert.deepEqual(m.ch.wind, { o: 1, v: 0 });
  assert.deepEqual(m.ch.birds, { o: 0, v: 50 });
  assert.equal(m.nc, "pink");
  assert.deepEqual(MX.normMix(m), m);                       // idempotent
  assert.deepEqual(MX.normMix(null), MX.normMix({}));
  assert.equal(MX.anyOn(MX.normMix(null)), false);
});

test("ready mixes are valid, distinct and each has a sound on", () => {
  assert.equal(MX.PRESET_IDS.length, 11);
  MX.PRESET_IDS.forEach((id) => {
    const p = MX.PRESETS[id];
    assert.deepEqual(MX.normMix(p), p, id);
    assert.ok(MX.anyOn(p), id);
  });
  for (let i = 0; i < MX.PRESET_IDS.length; i++)
    for (let j = i + 1; j < MX.PRESET_IDS.length; j++)
      assert.ok(!MX.sameMix(MX.PRESETS[MX.PRESET_IDS[i]], MX.PRESETS[MX.PRESET_IDS[j]]));
  assert.equal(MX.PRESETS.focus.nc, "brown");
});

test("sameMix compares normalized mixes", () => {
  const a = MX.mixOf({ rain: 60 });
  assert.ok(MX.sameMix(a, { ch: { rain: { o: 1, v: 60 } } }));
  assert.ok(!MX.sameMix(a, MX.mixOf({ rain: 61 })));
  assert.ok(!MX.sameMix(MX.mixOf({ noise: 40 }, "white"), MX.mixOf({ noise: 40 }, "brown")));
});

test("levelGain is squared and clamped", () => {
  assert.equal(MX.levelGain(0), 0);
  assert.equal(MX.levelGain(100), 1);
  assert.equal(MX.levelGain(50), 0.25);
  assert.equal(MX.levelGain(250), 1);
  assert.equal(MX.levelGain(NaN), 0);
});

test("fadeFactor holds at 1, then fades linearly over the last 30 s", () => {
  assert.equal(MX.FADE_MS, 30000);
  assert.equal(MX.fadeFactor(60 * 60000), 1);
  assert.equal(MX.fadeFactor(30000), 1);
  assert.equal(MX.fadeFactor(15000), 0.5);
  assert.equal(MX.fadeFactor(0), 0);
  assert.equal(MX.fadeFactor(-5), 0);
  assert.equal(MX.fadeFactor(NaN), 0);
});

test("fmtClock rounds up and shows hours only when needed", () => {
  assert.equal(MX.fmtClock(0), "0:00");
  assert.equal(MX.fmtClock(1), "0:01");
  assert.equal(MX.fmtClock(59001), "1:00");
  assert.equal(MX.fmtClock(15 * 60000), "15:00");
  assert.equal(MX.fmtClock(90 * 60000), "1:30:00");
  assert.equal(MX.fmtClock(-100), "0:00");
});

test("normSaved drops bad rows and trims names", () => {
  assert.equal(MX.normSaved({ id: "x", m: 1, name: "a" }), null);         // short id
  assert.equal(MX.normSaved({ id: ID, m: 1.5, name: "a" }), null);
  assert.equal(MX.normSaved({ id: ID, m: 1, name: "   " }), null);
  const x = MX.normSaved({ id: ID, m: 1, name: "  Late   night  " + "x".repeat(60), mix: null });
  assert.equal(x.name.length, 40);
  assert.ok(x.name.startsWith("Late night x"));
  assert.deepEqual(x.mix, MX.normMix(null));
});

test("mergeMixer: symmetric, associative, idempotent, canonical, inputs untouched", () => {
  const A = data([saved("aaaaaa1", 10, "One"), saved("bbbbbb2", 20, "Two")]);
  const B = data([saved("aaaaaa1", 15, "One renamed"), saved("cccccc3", 5, "Three")], { bbbbbb2: 19 });
  const C = data([saved("dddddd4", 7, "Four")], { cccccc3: 6 });
  const snapA = JSON.stringify(A), snapB = JSON.stringify(B);
  const ab = MX.mergeMixer(A, B);
  assert.deepEqual(ab, MX.mergeMixer(B, A));
  assert.deepEqual(MX.mergeMixer(MX.mergeMixer(A, B), C), MX.mergeMixer(A, MX.mergeMixer(B, C)));
  assert.deepEqual(MX.mergeMixer(ab, ab), ab);
  assert.equal(JSON.stringify(A), snapA);
  assert.equal(JSON.stringify(B), snapB);
  assert.deepEqual(ab.mixes.map((x) => x.id), ["aaaaaa1", "bbbbbb2", "cccccc3"]);   // sorted by id
  assert.equal(ab.mixes[0].name, "One renamed");                                    // newer m wins
  assert.equal(ab.mixes[1].name, "Two");                                            // edit after the tomb
});

test("mergeMixer: tombstones win ties, a newer edit resurrects", () => {
  const live = data([saved(ID, 100, "Night")]);
  assert.deepEqual(MX.mergeMixer(live, data([], { [ID]: 100 })).mixes, []);
  assert.equal(MX.mergeMixer(live, data([], { [ID]: 99 })).mixes.length, 1);
  const t = MX.mergeMixer(data([], { [ID]: 50 }), data([], { [ID]: 80 }));
  assert.equal(t.tombs[ID], 80);
});

test("mergeMixer: equal mtime picks the same winner on both sides", () => {
  const A = data([saved(ID, 10, "Alpha")]), B = data([saved(ID, 10, "Beta")]);
  assert.deepEqual(MX.mergeMixer(A, B), MX.mergeMixer(B, A));
});

test("mergeMixer survives junk", () => {
  const out = MX.mergeMixer({ mixes: [null, 5, { id: ID }], tombs: { "BAD ID": 3, [ID]: -1 } }, undefined);
  assert.deepEqual(out, { ver: 1, mixes: [], tombs: {} });
});

// ---------- Engine in the shell window (mixer/engine.js) ----------
const ROOT = path.join(__dirname, "..");
const eng = fs.readFileSync(path.join(ROOT, "mixer/engine.js"), "utf8");

// Runs engine.js against a fake window with no audio: the host API
// must still answer, and play() reports "noaudio" instead of throwing.
function fakeHost() {
  const w = { navigator: {}, setInterval, clearInterval, setTimeout, clearTimeout };
  new Function("window", eng)(w);
  return w;
}

test("engine and app list the same channels, and every channel has a sound", () => {
  const w = fakeHost();
  assert.deepEqual(w.__orosMixerHost.CHANNELS, MX.CHANNELS);
  assert.equal(MX.CHANNELS.length, 46);
  // the first thirteen never move (number keys, older saved mixes)
  assert.deepEqual(MX.CHANNELS.slice(0, 13), ["rain", "thunder", "wind", "waves", "stream", "fire", "cafe",
    "crickets", "birds", "noise", "train", "keyboard", "clock"]);
  MX.CHANNELS.forEach((id) => {
    assert.ok(MX.CHANNELS.includes(id), id);
    assert.match(eng, new RegExp("\\n    " + id + ": function \\(ctx, out, rnd"), "BUILD." + id);
    assert.match(src, new RegExp('"ch\\.' + id + '": "[^"]+"[^]*"ch\\.' + id + '": "[^"]+"'), "strings " + id);
  });
  MX.CHANNELS.forEach((id) => assert.match(eng, new RegExp("\\n    " + id + ": function"), "BUILD." + id));
});

test("engine host: state, update, timer and stop without audio", () => {
  const w = fakeHost();
  const h = w.__orosMixerHost;
  const events = [];
  const unsub = h.subscribe((e) => events.push(e));
  assert.equal(h.state().active, false);
  assert.equal(h.play({ mix: MX.mixOf({}) }), "none");
  assert.equal(h.play({ mix: MX.mixOf({ train: 60 }), vol: 40, timer: 30, label: "Night train" }), "noaudio");
  const st = h.state();
  assert.equal(st.playing, false);
  assert.equal(st.vol, 40);
  assert.equal(st.timer, 30);
  assert.equal(st.label, "Night train");
  assert.deepEqual(st.mix.ch.train, { o: 1, v: 60 });
  h.update({ vol: 140, mute: 1 });
  assert.equal(h.state().vol, 100);
  assert.equal(h.state().mute, 1);
  h.setTimer(17);                                   // own minutes (M3)
  assert.equal(h.state().timer, 17);
  h.setTimer(721);                                  // beyond 12 hours
  assert.equal(h.state().timer, 0);
  h.setTimer(2.5);
  assert.equal(h.state().timer, 0);
  h.stop();
  assert.equal(h.state().active, false);
  assert.ok(events.includes("change"));
  unsub();
  h.update({ vol: 10 });
  assert.equal(events.filter((e) => e === "change").length, 5);
  h.subscribe(() => { throw new Error("closed frame"); });
  h.update({ vol: 20 });                            // a dead listener is dropped, not fatal
  // A second load keeps the first engine (one per shell).
  const first = w.__orosMixerHost;
  new Function("window", eng)(w);
  assert.equal(w.__orosMixerHost, first);
});

test("the app drives the shell engine and never makes its own sound", () => {
  assert.doesNotMatch(src, /AudioContext/);
  assert.match(src, /data-oros-mixer/);
  assert.match(src, /"engine\.js"/);
  assert.match(src, /eng\.setTimer\(/);
  // Leaving the app only unsubscribes: the sound keeps playing.
  const ph = src.slice(src.indexOf('"pagehide"'), src.indexOf('"pagehide"') + 200);
  assert.match(ph, /unsub/);
  assert.doesNotMatch(ph, /pause\(/);
});

test("shell: taskbar chip for the Mixer engine", () => {
  const sh = fs.readFileSync(path.join(ROOT, "shell.js"), "utf8");
  assert.match(sh, /tickSafe\("mixerTrayTick", mixerTrayTick\)/);
  const fn = sh.slice(sh.indexOf("function mixerTrayTick"), sh.indexOf("// Radio deep-link bridge"));
  assert.match(fn, /window\.__orosMixerHost|mxHost\(\)/);
  assert.match(fn, /!st\.active/);                  // stopped → no chip
  assert.match(sh, /x\.setTimer\(m\)/);
  assert.match(sh, /x\.update\(\{ vol: v, mute: 0 \}\)/);
  assert.match(sh, /x\.stop\(\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "style.css"), "utf8"), /#mx-tray-chip/);
});

test("through the day: the hour picks a ready mix", () => {
  const want = { 0: "rainnight", 5: "rainnight", 6: "forest", 11: "forest", 12: "cafe", 16: "cafe", 17: "seaside", 20: "seaside", 21: "rainnight", 23: "rainnight", 24: "rainnight", "-1": "rainnight" };
  for (const h of Object.keys(want)) assert.equal(MX.dayBand(+h), want[h], h);
  for (let h = 0; h < 24; h++) assert.ok(MX.PRESETS[MX.dayBand(h)], h);
});

test("M1: every sound sits in exactly one group, with an icon and names in both languages", () => {
  const seen = [];
  MX.CATS.forEach(([cat, ids]) => {
    assert.match(src, new RegExp('"cat\\.' + cat + '": "[^"]+"[^]*"cat\\.' + cat + '": "[^"]+"'), "cat " + cat);
    ids.forEach((id) => seen.push(id));
  });
  assert.deepEqual(seen.slice().sort(), MX.CHANNELS.slice().sort());
  assert.equal(new Set(seen).size, seen.length);
  MX.CHANNELS.forEach((id) => assert.match(src, new RegExp("\\n    " + id + ":\\s+'<"), "icon " + id));
});

test("M1: a sound from a newer orOS stays in a mix, so sync never drops it", () => {
  const m = MX.normMix({ ch: { rain: { o: 1, v: 40 }, zz9future: { o: 1, v: 70 }, "Bad id": { o: 1, v: 3 } } });
  assert.deepEqual(m.ch.zz9future, { o: 1, v: 70 });
  assert.equal(m.ch["Bad id"], undefined);
  assert.deepEqual(Object.keys(m.ch).slice(0, MX.CHANNELS.length), MX.CHANNELS);
  assert.deepEqual(MX.normMix(m), m);
  const a = data([{ id: ID, m: 5, name: "Mine", mix: m }]);
  const merged = MX.mergeMixer(a, data());
  assert.deepEqual(merged.mixes[0].mix.ch.zz9future, { o: 1, v: 70 });
  const many = { ch: {} };
  for (let i = 0; i < 60; i++) many.ch["x" + String(i).padStart(2, "0")] = { o: 1, v: 10 };
  assert.equal(Object.keys(MX.normMix(many).ch).length, MX.CHANNELS.length + 40);
});

test("M1: an older copy of a mix with the new sounds stripped does not win a tie", () => {
  const full = saved(ID, 9, "Summer", { cicadas: 55, waves: 35 });
  const old = { id: ID, m: 9, name: "Summer", mix: { ch: { waves: { o: 1, v: 35 } }, nc: "pink" } };
  const r1 = MX.mergeMixer(data([full]), data([old])), r2 = MX.mergeMixer(data([old]), data([full]));
  assert.deepEqual(r1, r2);
  assert.deepEqual(r1.mixes[0].mix.ch.cicadas, { o: 1, v: 55 });
});

test("M3: a tone is kept in shape and needs a level to count", () => {
  assert.deepEqual(MX.normTone(null), { mode: "off", beat: 10, car: 200, v: 40 });
  assert.deepEqual(MX.normTone({ mode: "iso", beat: 99, car: 5, v: 200 }), { mode: "iso", beat: 45, car: 60, v: 100 });
  assert.equal(MX.normTone({ beat: 0.04 }).beat, 0.5);
  assert.equal(MX.normTone({ beat: 7.25 }).beat, 7.3);
  assert.equal(MX.normTone({ mode: "loud" }).mode, "off");
  assert.ok(MX.toneOn(MX.normTone({ mode: "binaural" })));
  assert.ok(!MX.toneOn(MX.normTone({ mode: "binaural", v: 0 })));
  MX.BANDS.forEach(([, hz]) => assert.ok(hz >= 0.5 && hz <= 45));
  const w = fakeHost(), h = w.__orosMixerHost;
  assert.equal(h.play({ mix: MX.mixOf({}), tone: { mode: "binaural", beat: 6 } }), "noaudio");   // a tone alone may play
  assert.deepEqual(h.state().tone, { mode: "binaural", beat: 6, car: 200, v: 40 });
});

test("M3: own sleep-timer minutes", () => {
  assert.equal(MX.okTimer(45), 45);
  assert.equal(MX.okTimer(0), 0);
  assert.equal(MX.okTimer(720), 720);
  assert.equal(MX.okTimer(721), 0);
  assert.equal(MX.okTimer(-3), 0);
  assert.equal(MX.okTimer("30"), 0);
});

test("M3: a share link holds the mix and reads back only known sounds", () => {
  const m = MX.mixOf({ rain: 65, thunder: 30, noise: 40 }, "brown");
  const h = MX.mixToHash(m, "Night & rain");
  assert.match(h, /^#mix=rain_65\.thunder_30\.noise_40&nc=brown&n=Night%20%26%20rain$/);
  const back = MX.hashToMix(h);
  assert.ok(MX.sameMix(back.mix, m));
  assert.equal(back.name, "Night & rain");
  assert.equal(MX.hashToMix("#mix=bogus_50"), null);
  assert.equal(MX.hashToMix("#other=1"), null);
  assert.equal(MX.hashToMix("#mix=rain_0"), null);
  assert.equal(MX.hashToMix("#mix=rain_101"), null);
  const odd = MX.hashToMix("#mix=rain_20.rain_90.<script>_1.waves_40&nc=green&n=%E0%A4%A");
  assert.deepEqual(odd.mix.ch.rain, { o: 1, v: 20 });              // first wins
  assert.deepEqual(odd.mix.ch.waves, { o: 1, v: 40 });
  assert.equal(odd.mix.nc, "pink");
  assert.equal(odd.name, "");
  assert.equal(MX.hashToMix("#mix=" + "rain_5.".repeat(400)), null);  // too long
});

test("M3: a random mix has two to four sounds from different groups", () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 200; i++) {
    const m = MX.randomMix(rnd);
    const on = MX.CHANNELS.filter((id) => m.ch[id].o === 1);
    assert.ok(on.length >= 2 && on.length <= 4, on.join());
    assert.ok(!on.includes("noise"));
    const groups = on.map((id) => MX.CATS.find((c) => c[1].includes(id))[0]);
    assert.equal(new Set(groups).size, groups.length);
    on.forEach((id) => assert.ok(m.ch[id].v >= 30 && m.ch[id].v <= 70));
  }
});

test("M3: a shared link asks before it plays and the page never sends it anywhere", () => {
  const fn = src.slice(src.indexOf("function takeSharedLink"), src.indexOf("function fillTimer"));
  assert.match(fn, /history\.replaceState/);
  assert.doesNotMatch(fn.slice(0, fn.indexOf("function renderShared")), /applyMix/);
  assert.doesNotMatch(fn, /innerHTML\s*=\s*[^\s"]/);
  assert.doesNotMatch(src, /fetch\(/);
});

test("M4: breathing follows its pattern step by step", () => {
  const b = (id, s) => MX.breathAt(id, s * 1000);
  assert.deepEqual([b("box", 0).phase, b("box", 4).phase, b("box", 8).phase, b("box", 12).phase, b("box", 16).phase],
    ["in", "hold", "out", "hold", "in"]);
  assert.equal(b("box", 16).n, 1);
  assert.equal(b("box", 0.2).left, 4);
  assert.equal(b("478", 4.5).phase, "hold");
  assert.equal(b("478", 11.5).phase, "out");
  assert.equal(b("478", 19).n, 1);
  assert.equal(b("calm", 7).phase, "out");
  assert.equal(b("nope", 5).phase, "hold");                 // unknown → box
  MX.BREATH_IDS.forEach((id) => assert.ok(MX.BREATHS[id]));
  assert.match(src, /"br\.478": "[^"]+"[^]*"br\.478": "[^"]+"/);
});

test("M4: the search provider lists ready mixes, saved mixes and sounds with the app's own names", () => {
  const P = require(path.join(ROOT, "mixer/search.js"));
  ["en", "el"].forEach((lang) => {
    const L = P.NAMES[lang];
    assert.deepEqual(Object.keys(L.p), MX.PRESET_IDS);
    assert.deepEqual(Object.keys(L.ch), MX.CHANNELS);
    const tbl = src.slice(src.indexOf(lang === "en" ? "    en: {" : "    el: {"));
    Object.keys(L.ch).forEach((id) => assert.ok(tbl.includes('"ch.' + id + '": "' + L.ch[id] + '"'), lang + " " + id));
    Object.keys(L.p).forEach((id) => assert.ok(tbl.includes('"pr.' + id + '": "' + L.p[id] + '"'), lang + " " + id));
  });
  const saved = { ver: 1, mixes: [{ id: "abc123def", m: 5, name: " Night ", mix: {} }, { id: "zzz999zzz", m: 2, name: "Gone", mix: {} }],
                  tombs: { zzz999zzz: 3 } };
  const hits = P.search({ lang: "el", readJSON: () => saved });
  assert.equal(hits.length, MX.PRESET_IDS.length + 1 + MX.CHANNELS.length);
  assert.deepEqual(hits.find((h) => h.id === "s-abc123def").target, { s: "abc123def" });
  assert.ok(!hits.some((h) => h.id === "s-zzz999zzz"));
  assert.deepEqual(hits.find((h) => h.id === "p-summer").target, { p: "summer" });
  assert.equal(hits.find((h) => h.id === "c-cicadas").title, "Τζιτζίκια");
  assert.equal(P.search({ lang: "en", readJSON: () => null }).length, MX.PRESET_IDS.length + MX.CHANNELS.length);
  const apps = JSON.parse(fs.readFileSync(path.join(ROOT, "apps.json"), "utf8"));
  const row = (apps.apps || apps).find((a) => a.id === "mixer");
  assert.equal(row.search, "search.js");
});

test("M4: opened at a target, the app plays it; Time plays a mix during focus", () => {
  const fn = src.slice(src.indexOf("function openTarget"), src.indexOf("window.__orosOpenAt = openTarget"));
  assert.match(fn, /PRESETS\[tg\.p\]/);
  assert.match(fn, /applyMix\(m\)/);
  assert.match(src, /__orosTakeTarget\("mixer"\)/);
  const tm = fs.readFileSync(path.join(ROOT, "time/time.js"), "utf8");
  assert.match(tm, /by: "pomodoro"/);
  assert.match(tm, /until: until/);
  assert.match(tm, /h\.state\(\)\.by === "pomodoro"\) h\.pause\(\)/);   // stops only its own sound
  assert.match(tm, /pmLogStart\(\);\n    pmSoundStart\(\);/);
  assert.doesNotMatch(tm.slice(tm.indexOf("var PMSOUND_KEY"), tm.indexOf("POMO-TASK")), /setItem\("oros-mixer/);
  const w = fakeHost(), h = w.__orosMixerHost;
  assert.equal(h.play({ mix: MX.mixOf({ rain: 50 }), until: Date.now() + 25 * 60000, by: "pomodoro" }), "noaudio");
  assert.equal(h.state().playing, false);                  // no audio: nothing claims to play
  assert.match(eng, /o\.until < Date\.now\(\) \+ 720 \* 60000/);
  assert.equal(h.cue("in", 40), false);                    // no audio here: answers, never throws
});

test("M2: recordings come only from Commons, CC0 or public domain, for a known sound", () => {
  const h = fakeHost().__orosMixerHost;
  const ok = { id: "rain", file: "rain.mp3", bytes: 500000, lic: "CC0 1.0", by: "Someone", title: "Rain on leaves",
               src: "https://commons.wikimedia.org/wiki/File:Rain_on_leaves.ogg", g: 1.2 };
  assert.deepEqual(h.recClean(ok), ok);
  assert.equal(h.recClean(Object.assign({}, ok, { id: "nope" })), null);
  assert.equal(h.recClean(Object.assign({}, ok, { file: "../x.mp3" })), null);
  assert.equal(h.recClean(Object.assign({}, ok, { lic: "CC BY-SA 4.0" })), null);
  assert.equal(h.recClean(Object.assign({}, ok, { src: "https://example.com/File:x" })), null);
  assert.equal(h.recClean(Object.assign({}, ok, { bytes: 7e6 })), null);
  assert.equal(h.recClean(Object.assign({}, ok, { g: 9 })).g, 1);
  assert.equal(h.recClean(Object.assign({}, ok, { lic: "Public domain" })).lic, "Public domain");
  const info = h.recInfo();
  assert.equal(info.on, false);
  assert.deepEqual(info.list, []);
  // the synthesis stays the fallback: a recording replaces it only once decoded
  assert.match(eng, /function recWant\(id\) \{ return !!\(rec\.on && rec\.bufs\[id\]\); \}/);
  assert.match(eng, /live\[id\]\.rec !== recWant\(id\)/);
  assert.match(eng, /caches\.open\("oros-sounds"\)/);
  // the app keeps the choice on this device and shows credits through the DOM only
  assert.match(src, /rec: p\.rec === 1 \? 1 : 0/);
  const cr = src.slice(src.indexOf("function recCredits"), src.indexOf("function renderChannels"));
  assert.doesNotMatch(cr, /innerHTML/);
  assert.match(cr, /rel = "noopener noreferrer"/);
  ["rec.on", "rec.credits", "rec.hint", "rec.none", "rec.title", "rec.text", "rec.by", "rec.open", "rec.close", "rec.badge"].forEach((k) =>
    assert.equal(src.split('"' + k + '": "').length, 3, k));
});
