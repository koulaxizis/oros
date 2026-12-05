// AUDIO-1 K8 (Chris 2026-12-05): the Light show on the lock screen,
// off until switched on (lock-screen info "lt"), with vizkit's rules.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const LOCK = read("lock.js"), SHELL = read("shell.js");

test("lt is one of the lock-screen info switches, off by default, gone under Sensitive work and on a till", () => {
  assert.match(LOCK, /var INFO_KEYS = \["ev", "mu", "nc", "lt"\];/);
  assert.match(LOCK, /var out = \{ ev: false, mu: false, nc: false, lt: false \};/);
  assert.match(LOCK, /return \(i\.ev \|\| i\.mu \|\| i\.nc \|\| i\.lt\) \? i : null;/);
  // infoShown already gives null under Sensitive work and on a till
  assert.match(LOCK, /if \(!c \|\| till \|\| \(level && level !== "off"\)\) return null;/);
  assert.match(LOCK, /paintLight\(!!\(on && on\.lt && P\), P\);/);
});

test("the light listens passively as \"lock\", never to a locked app, and stops with the lock", () => {
  assert.match(SHELL, /if \(p && appLockSet\(p\.id\)\) p = null;/);
  assert.match(SHELL, /p\.h\.viz\(true, "lock"\)/);
  for (const f of ["music/host.js", "podcasts/host.js", "radio/radio.js"]) assert.match(read(f), /who === "lock"/, f);
  assert.match(LOCK, /lightOff\(\);\s+\/\/ AUDIO-1 K8/);
  assert.match(LOCK, /P\.light\.tap\(false\)/);
  // vizkit draws it (its rules: reduced motion, saver, battery, 30 fps), transparent over the lock
  assert.match(LOCK, /return \{ a: a, bg: "transparent" \};/);
  assert.match(LOCK, /rest: true/);
});

test("the switch and its words in EN, EL, DE", () => {
  assert.match(read("settings/settings.js"), /\["lt", "l\.info\.lt"\]/);
  assert.equal((read("settings/core.js").match(/"l\.info\.lt":/g) || []).length, 2);
  assert.match(read("i18n/de/settings.js"), /"l\.info\.lt":/);
  for (const f of ["settings/help.en.txt", "settings/help.el.txt", "i18n/de/help/settings.txt"]) assert.match(read(f), /`[^`]+` \((off|κλειστό|aus)/, f);
});
