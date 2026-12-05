// MU-CHIP: the music tray chip shows only after a song played in this
// page. The song restored paused from last session must not put a music
// icon on an idle bar. Source checks on music/host.js (the browser run
// lives in the project's e2e-chip.js).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "music/host.js"), "utf8");

function body(name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let d = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") d++;
    else if (src[k] === "}" && --d === 0) return src.slice(j, k + 1);
  }
  throw new Error("unbalanced " + name);
}

test("MU-CHIP: chip needs a song that played in this page", () => {
  // AUDIO-1 K3: Music's part of the one Now playing chip (nowplaying.js)
  assert.match(body("npState"), /if \(!cur \|\| !live\) return null;/);
});
test("MU-CHIP: playing sets live, stop and end of list clear it", () => {
  assert.match(src, /on\("playing", function \(\) \{ live = true;/);
  assert.match(body("stop"), /live = false;/);
  assert.match(body("stopAtEnd"), /live = false;/);
});
test("MU-CHIP: restore loads paused and never sets live", () => {
  const i = src.indexOf("(function restore()");
  const r = src.slice(i, src.indexOf("})();", i));
  assert.match(r, /load\(q\.cur, local\.pos, false\)/);
  assert.doesNotMatch(r, /live\s*=/);
});

// MU-PANEL, since AUDIO-1 K3: the one Now playing panel (nowplaying.js)
// shows Music through its adapter; tests/nowplaying.test.js covers the panel.
const np = fs.readFileSync(path.join(__dirname, "..", "nowplaying.js"), "utf8");
function npBody(name) {
  const i = np.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let d = 0, j = np.indexOf("{", i);
  for (let k = j; k < np.length; k++) {
    if (np[k] === "{") d++;
    else if (np[k] === "}" && --d === 0) return np.slice(j, k + 1);
  }
  throw new Error("unbalanced " + name);
}
test("MU-PANEL: chip click opens the panel, never plays or pauses", () => {
  assert.match(np, /addEventListener\("click", function \(e\) \{ e\.stopPropagation\(\); popToggle\(\); \}\)/);
  assert.match(npBody("paint"), /if \(!f \|\| !bar\) \{ if \(el\) el\.remove\(\); popClose\(\);/);    // no chip, no panel
});
test("MU-PANEL: panel has the song, seek, prev/play/next/stop/open, volume and mute", () => {
  const p = npBody("popToggle");
  for (const cls of ["np-t", "np-a", "np-seek", "prv", "pp", "nxt", "stp", "opn", "mut", "np-vol"]) {
    assert.ok(p.includes('"' + cls + '"') || p.includes('"' + cls + ' '), cls);
  }
  assert.match(p, /w\.__orosOpenAt\(id, null\)/);
  assert.match(p, /act\("setVol", 0\)/);
  const a = body("chip");
  for (const k of ["toggle:", "prev: prev", "next:", "stop: stop", "seek: seekTo", "fav:", "setVol:"]) assert.ok(a.includes(k), k);
  assert.match(a, /host\.api\.setVolume\(v\)/);
});
test("MU-PANEL: song text goes in as text only", () => {
  const p = npBody("popPaint");
  assert.match(p, /t\.textContent = tt/);
  assert.match(p, /ar\.textContent = aa/);
  assert.doesNotMatch(p, /innerHTML = (?!IC\[)/);
});
test("MU-PANEL: Music's labels for the chip and the heart in EN, EL and the German pack", () => {
  const de = fs.readFileSync(path.join(__dirname, "..", "i18n/de/music.js"), "utf8");
  for (const k of ["host.like", "host.unlike"]) {
    assert.equal(src.split('"' + k + '"').length - 1, 3, k + " in en + el + use");
    assert.ok(de.includes('"' + k + '"'), k + " in de");
  }
});
// MU-FAV: the panel's heart likes the playing song through the synced slice.
test("MU-FAV: heart in the panel uses the app's like (setLike via mutate)", () => {
  const a = body("chip");
  assert.match(a, /mutate\(function \(d, now\) \{ return C\.setLike\(d, ref, on, now\); \}\)/);
  assert.match(body("npState"), /fav: ref \? C\.isLiked\(data, ref\.k\) : undefined/);
  const q = npBody("popPaint");
  assert.match(q, /aria-pressed/);
  assert.match(q, /fv\.hidden = typeof s\.fav !== "boolean"/);
});
