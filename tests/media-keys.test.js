// AUDIO-1 K2 (Chris 2026-12-05 «Ναι»): full media keys (lock screen,
// headset, keyboard, the Android notification) for Music, Radio and
// Podcasts. Whoever plays last owns the keys and sets every action it
// can do; the play state follows only its owner.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MUSIC = read("music/host.js"), PODS = read("podcasts/host.js"), RADIO = read("radio/radio.js"), SHELL = read("shell.js");

function fnSrc(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name);
  let d = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") d++;
    else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1);
  }
  throw new Error("unclosed " + name);
}

test("every source takes the keys on each play and sets all its actions", () => {
  for (const [name, src, owner, acts] of [
    ["music", MUSIC, "music", ["play", "pause", "stop", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto"]],
    ["podcasts", PODS, "podcasts", ["play", "pause", "stop", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto"]],
    ["radio", SHELL, "radio", ["play", "pause", "stop", "previoustrack", "nexttrack"]],
  ]) {
    const h = fnSrc(src, name === "radio" ? "rxMediaKeys" : "handlers");
    assert.ok(h.includes('__orosMediaOwner = "' + owner + '"'), name + " says it owns the keys");
    for (const a of acts) assert.ok(h.includes('set("' + a + '", '), name + ": " + a);
    assert.ok(/on\("play", handlers\)|a\.addEventListener\("play", rxMediaKeys\)/.test(src), name + " takes them on play");
  }
  // Radio's keys live in the shell: the Radio page may be gone (another
  // tab of Music) and listeners of a page that is gone never run
  assert.match(SHELL, /rxMediaWire\(host\);   \/\/ AUDIO-1 K2/);
  assert.doesNotMatch(RADIO, /setActionHandler/);
  // a live stream cannot seek: Radio clears what another source left
  const r = fnSrc(SHELL, "rxMediaKeys");
  for (const a of ["seekbackward", "seekforward", "seekto"]) assert.ok(r.includes('set("' + a + '", null)'), "radio clears " + a);
  // Podcasts no longer takes the keys at start-up (Music may be playing)
  assert.doesNotMatch(PODS, /\n  handlers\(\);\n/);
});

test("the play state and the cleared lock screen follow only the owner", () => {
  for (const [name, src, fn] of [["music", MUSIC, "msState"], ["podcasts", PODS, "msState"], ["radio", SHELL, "rxMediaState"]]) {
    const st = fnSrc(src, fn);
    assert.ok(st.includes('__orosMediaOwner !== "' + name + '"'), name + " state only as owner");
    assert.ok(st.includes("ms.playbackState = st"), name);
    assert.ok(src.includes(fn + '(x && x.current ? "paused" : "none")') || src.includes(fn + '("none")'), name + " says none when it stops");
  }
  assert.ok(MUSIC.includes('w.__orosMediaOwner === "music") w.navigator.mediaSession.metadata = null'));
  assert.ok(PODS.includes('w.__orosMediaOwner === "podcasts") w.navigator.mediaSession.metadata = null'));
  assert.match(fnSrc(SHELL, "rxMediaState"), /if \(st === "none"\) \{ try \{ ms\.metadata = null; \}/);
  // the song or episode comes back on the lock screen when it plays again
  assert.match(fnSrc(MUSIC, "handlers"), /media\(\);\s+posState\(\);/);
  assert.match(fnSrc(PODS, "handlers"), /media\(\);\s+posState\(\);/);
});

test("radio: previous and next go round the favourites, else the recent stations", () => {
  const nb = new Function(fnSrc(SHELL, "rxNeighbour") + "\nreturn rxNeighbour;")();
  const L = [{ stationuuid: "a" }, { stationuuid: "b" }, { stationuuid: "c" }];
  assert.equal(nb(L, "a", 1).stationuuid, "b");
  assert.equal(nb(L, "c", 1).stationuuid, "a", "round");
  assert.equal(nb(L, "a", -1).stationuuid, "c", "round back");
  assert.equal(nb(L, "x", 1).stationuuid, "a", "not in the list: the first");
  assert.equal(nb(L, "x", -1).stationuuid, "c", "not in the list: the last");
  assert.equal(nb([{ stationuuid: "a" }], "a", 1), null, "nothing else to play");
  assert.equal(nb([], "a", 1), null);

  const store = {};
  const ls = { getItem: (k) => (k in store ? store[k] : null) };
  const fn = new Function("localStorage", fnSrc(SHELL, "rxStepList") + "\nreturn rxStepList;")(ls);
  const list = () => fn();
  const w = null;
  assert.deepEqual(list(w), []);
  store["oros-radio-recents"] = JSON.stringify([{ stationuuid: "r", url_resolved: "https://r" }, { stationuuid: "bad" }]);
  assert.deepEqual(list(w).map((s) => s.stationuuid), ["r"], "recents when there are no favourites; only playable ones");
  store["oros-radio-data"] = JSON.stringify({ favorites: [{ stationuuid: "f", url_resolved: "https://f" }] });
  assert.deepEqual(list(w).map((s) => s.stationuuid), ["f"]);
  store["oros-radio-data"] = "{broken";
  assert.deepEqual(list(w).map((s) => s.stationuuid), ["r"]);
  assert.match(fnSrc(SHELL, "rxMediaStep"), /rxNeighbour\(rxStepList\(\), h\.current && h\.current\.stationuuid, dir\)/);
});
