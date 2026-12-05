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

// Part b: wake up to a playlist or the newest episode, find the song a
// station names in Music, ListenBrainz for Radio.
const TABS = read("audiotabs.js"), SHELL = read("shell.js"), RADIO = read("radio/radio.js"), TOOLS = read("radio/tools.js");

test("wake-up: Time's alarm plays a playlist or the newest episode, kept on this device", () => {
  assert.match(TABS, /var WAKE_KEY = "oros-audio-wake";/);
  assert.match(TABS, /A\.add\(\{ at: at, label: String\(o\.label \|\| ""\)\.slice\(0, 60\), repeat:/);
  assert.match(SHELL, /alarmNotify\(due\); alarmRadio\(due\); alarmAudio\(due\);/);
  assert.match(SHELL, /function alarmAudio\(a\)[\s\S]*?"oros-audio-wake"[\s\S]*?\{ pl: w\.target\.pl, play: true \}[\s\S]*?\{ show: w\.target\.show, latest: true \}/);
  assert.match(MUSIC, /spec: \{ app: "music", target: \{ pl: p\.id \} \}/);
  assert.match(MUSIC, /if \(tg\.play === true\) \{ var wp = C\.findPl\(D\(\), tg\.pl\); playRows\(wp\.it, -1/);
  assert.match(PODS, /spec: \{ app: "podcasts", target: \{ show: sid \} \}/);
  assert.match(PODS, /x\.latest === true && typeof x\.show === "string"\) \{ wakeLatest\(x\.show\); return; \}/);
  // nextAt: today if ahead, else tomorrow
  const nextAt = new Function(TABS.match(/function nextAt\(h, m, now\) \{[\s\S]*?\n  \}/)[0] + "\nreturn nextAt;")();
  const now = new Date(2026, 11, 5, 8, 0).getTime();
  assert.equal(nextAt(9, 30, now), new Date(2026, 11, 5, 9, 30).getTime());
  assert.equal(nextAt(7, 0, now), new Date(2026, 11, 6, 7, 0).getTime());
  assert.equal(nextAt(8, 0, now), new Date(2026, 11, 6, 8, 0).getTime());
});

test("find the song a station names, in Music", () => {
  assert.match(RADIO, /__orosOpenAt\(\{ tab: "music", findSong: \{ q: n\.s\.replace/);
  assert.match(RADIO, /fbn\.disabled = !\(api && api\.now\(\)\)/);
});

test("ListenBrainz for Radio: opt-in, Music's account, a listen after a minute", () => {
  assert.match(TOOLS, /getItem\("oros-radio-lb"\) === "1"/);
  assert.match(TOOLS, /Date\.now\(\) - prev\.t >= 60000/);
  assert.match(TOOLS, /lbSend\("playing_now"/);
  assert.match(MHOST, /lbSend: function \(type, item, at\) \{\s+if \(!lbSet/);
  assert.match(RADIO, /id = "rx-set-lb"/);
  // the hook runs: a song named, another one a minute later
  const ctx = { sent: [], store: { "oros-radio-lb": "1" } };
  const w = { localStorage: { getItem: (k) => ctx.store[k] || null }, __orosMusicHost: { api: { lbSend: (t, it, at) => ctx.sent.push([t, it.a, it.t, at]) } } };
  const src = TOOLS.match(/  var lb = \{ prev: null \};[\s\S]*?\n  function lbRadio\(w, now\) \{[\s\S]*?\n  \}\n/)[0];
  const split = TOOLS.match(/  function splitTitle\(s\) \{[\s\S]*?\n  \}/)[0].replace("clean(s, LIM.title)", "String(s)");
  const lbRadio = new Function(split + src + "\nreturn lbRadio;")();
  const t0 = Date.now() - 120000;
  lbRadio(w, { s: "Artist A - Song A", t: t0 });
  lbRadio(w, { s: "News", t: Date.now() });
  lbRadio(w, null);
  assert.deepEqual(ctx.sent, [["playing_now", "Artist A", "Song A", undefined], ["single", "Artist A", "Song A", t0]]);
  ctx.store = {}; ctx.sent = [];
  lbRadio(w, { s: "B - C", t: t0 }); lbRadio(w, null);
  assert.deepEqual(ctx.sent, [], "off: nothing");
});

test("part b strings in EN, EL and DE", () => {
  const dm = read("i18n/de/music.js"), dp = read("i18n/de/podcasts.js"), dr = read("i18n/de/radio.js");
  for (const [src, de, keys] of [[MUSIC, dm, ["m.wake", "wake.label"]], [PODS, dp, ["show.wake", "wake.label"]], [RADIO, dr, ["set.lb", "set.lbNote", "set.lbNone", "find.btn"]]]) {
    for (const k of keys) {
      assert.equal((src.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
      assert.ok(de.includes('"' + k + '":'), k + " de");
    }
  }
  for (const k of ["wake", "wTime", "wRep", "wOnce", "wDaily", "wSet", "wCancel", "wDone", "wNote", "wNone"]) {
    assert.equal((TABS.match(new RegExp("\\b" + k + ": \"", "g")) || []).length, 3, k);
  }
});
