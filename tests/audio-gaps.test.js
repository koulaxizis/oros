// AUDIO-1 K5 (Chris 2026-12-05 card 6 «Ναι»): the gaps between Music,
// Radio and Podcasts. Part a: speed in Music, Music's equalizer on
// podcast episodes.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const { OrosMusicCore: C } = require("../music/core.js");
const MHOST = read("music/host.js"), PHOST = read("podcasts/host.js"), MUSIC = read("music/music.js"), PODS = read("podcasts/podcasts.js");

test("speed: only the listed rates, anything else is 1", () => {
  assert.deepEqual(C.RATES, [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]);
  for (const r of C.RATES) assert.equal(C.normRate(r), r);
  for (const r of [0, -1, 3, "x", null, undefined, NaN, 1.3]) assert.equal(C.normRate(r), 1, String(r));
  assert.equal(C.normRate("1.5"), 1.5);
});

test("speed: every deck, kept on this device, in the full player", () => {
  assert.match(MHOST, /rate: C\.normRate\(o\.rate\)/);
  assert.match(MHOST, /el\.defaultPlaybackRate = local\.rate; el\.playbackRate = local\.rate;/);
  assert.match(MHOST, /setRate: function \(r\) \{[\s\S]*?decks\.forEach[\s\S]*?saveLocal\(\);[\s\S]*?host\.notify\("rate"\)/);
  assert.match(MHOST, /eq: sound\.eq\.on && !!audio\._node, rate: local\.rate,/);
  assert.match(MUSIC, /pillBtn\(t\("rate\.btn"\), speedDlg, I\.speed\)/);
  assert.match(MUSIC, /function speedDlg\(\)[\s\S]*?C\.RATES\.map/);
});

test("equalizer: Music's sound settings play on podcast episodes too", () => {
  assert.match(PHOST, /function eqGains\(\)[\s\S]*?"oros-music-sound"/);
  assert.match(PHOST, /\|\| eqGains\(\)\); \}/, "the equalizer wires the episode like the effects");
  assert.match(PHOST, /gain\.connect\(fx\.eqPre\)/, "voice boost goes through it");
  assert.match(PHOST, /fx\.src\.connect\(vb \? fx\.chain : fx\.eqPre\)/, "and the plain path too");
  assert.match(PHOST, /last\.connect\(ctx\.destination\)/);
  assert.match(PHOST, /eqSync: function \(\) \{ fxPaintEq\(\); fxSync\(\); \}/);
  assert.match(MHOST, /__orosPodcastsHost;[^\n]*P\.api\.eqSync\(\)/, "Music tells Podcasts when it changes");
  assert.match(PODS, /OrosAudioTabs\.go\("music", \{ sound: true \}\)/);
  assert.match(MUSIC, /if \(tg\.sound === true\) \{ soundDlg\(\); return; \}/);
  // a flat or switched-off equalizer wires nothing
  const g = (o) => { const n = C.normSound(o); return n.eq.on && n.eq.g.some((x) => x !== 0) ? n.eq.g : null; };
  assert.equal(g(null), null);
  assert.equal(g({ eq: { on: 1, p: "flat" } }), null);
  assert.equal(g({ eq: { on: 0, p: "bass" } }), null);
  assert.ok(g({ eq: { on: 1, p: "bass" } }));
});

test("strings in EN, EL and DE", () => {
  const dm = read("i18n/de/music.js"), dp = read("i18n/de/podcasts.js");
  for (const k of ["rate.btn", "rate.title", "rate.note", "snd.pods"]) {
    assert.equal((MUSIC.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(dm.includes('"' + k + '":'), k + " de");
  }
  for (const k of ["s.eq", "s.eqNote"]) {
    assert.equal((PODS.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(dp.includes('"' + k + '":'), k + " de");
  }
});
