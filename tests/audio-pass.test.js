// AUDIO-1 K7b (Chris 2026-12-05): stations through the installed orOS
// (oros-portable launcher stream.go): readable for the light show, the
// wallpaper's beat, song titles and Music's equalizer. Never on the web.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
// AUDIO-1 K7b: stations through the launcher (oros-portable stream.go)
const RADIO = fs.readFileSync(path.join(__dirname, "..", "radio", "radio.js"), "utf8");
test("Radio plays through the launcher only in the installed orOS, with the station's own address", () => {
  assert.match(RADIO, /if\(!\/\^http:\\\/\\\/\(localhost\|127\\\.0\\\.0\\\.1\):47800\$\/\.test\(o\)/);
  assert.match(RADIO, /if\(st\.insecure && \/\^https:\\\/\\\/\/i\.test\(u\)\) u = "http:\/\/" \+ u\.slice\(8\);/);
  assert.match(RADIO, /w\.location\.origin \+ "\/__oros\/stream\?u=" \+ encodeURIComponent\(u\)/);
  // A station the launcher cannot pass on plays straight once more, unless the equalizer holds the sound
  assert.match(RADIO, /if\(passRetry\(\)\) return;\n[\s\S]*if\(vizRetry\(\)\) return;/);
  assert.match(RADIO, /if\(pass\.src\) return false;/);
  // Music's equalizer reaches stations; the song titles are read through the launcher too
  assert.match(fs.readFileSync(path.join(__dirname, "..", "music", "host.js"), "utf8"), /R\.api\.eqSync\(\)/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "radio", "tools.js"), "utf8"), /icy\(pu \|\| url\)/);
});
