// Command bar prefixes (Π15, commands/bar.js 1.5.0): the first
// character picks what the bar looks in; "@" shows a zone's time and
// its difference to this device.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const B = require(path.join(ROOT, "commands", "bar.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const L = { same: "same time as here", zAhead: "{d} ahead", zBehind: "{d} behind", h: "h", min: "min" };

test("prefixOf: six prefixes, the rest without leading spaces", () => {
  assert.deepEqual(B.prefixOf("@tokyo"), { p: "@", mode: "time", rest: "tokyo" });
  assert.deepEqual(B.prefixOf("/ invoice"), { p: "/", mode: "files", rest: "invoice" });
  assert.equal(B.prefixOf(">").mode, "settings");
  assert.equal(B.prefixOf(":cat").mode, "emoji");
  assert.equal(B.prefixOf("=12*3").rest, "12*3");
  assert.equal(B.prefixOf("?sync").mode, "help");
  assert.equal(B.prefixOf("buy milk"), null);
  assert.equal(B.prefixOf(""), null);
  assert.equal(B.prefixOf(null), null);
  assert.equal(B.prefixOf(" /x"), null, "only the very first character counts");
  assert.deepEqual(B.PREFIX_ORDER.map((p) => B.PREFIX[p]), ["files", "settings", "emoji", "time", "calc", "help"]);
});

test("zoneOffset and diffText: Intl offsets, words for the difference", () => {
  const jan = Date.UTC(2026, 0, 15, 12, 0), jul = Date.UTC(2026, 6, 15, 12, 0);
  assert.equal(B.zoneOffset("Asia/Tokyo", jan), 540);
  assert.equal(B.zoneOffset("Europe/Athens", jan), 120);
  assert.equal(B.zoneOffset("Europe/Athens", jul), 180);
  assert.equal(B.zoneOffset("Asia/Kolkata", jan), 330);
  assert.equal(B.zoneOffset("UTC", jan), 0);
  assert.equal(B.diffText(0, L), "same time as here");
  assert.equal(B.diffText(420, L), "7 h ahead");
  assert.equal(B.diffText(-150, L), "2 h 30 min behind");
  assert.equal(B.diffText(30, L), "30 min ahead");
});

test("zoneLine: time there, the day only when it differs, difference to here", () => {
  const at = Date.UTC(2026, 11, 22, 20, 30);   // 22:30 in Athens, 05:30 next day in Tokyo
  const tk = B.zoneLine("Asia/Tokyo", at, 120, "en", L);
  assert.equal(tk.time, "05:30");
  assert.match(tk.day, /23/);
  assert.equal(tk.diff, "7 h ahead");
  const ld = B.zoneLine("Europe/London", at, 120, "en", L);
  assert.deepEqual([ld.time, ld.day, ld.diff], ["20:30", "", "2 h behind"]);
  const ny = B.zoneLine("America/New_York", at, 120, "el", L);
  assert.equal(ny.time, "15:30");
  assert.equal(ny.diff, "7 h behind");
});

test("the bar wires the prefixes safely (text only, chip, hint row)", () => {
  const src = read("commands/bar.js");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.match(src, /function takePrefix\(\)/);
  assert.match(src, /e\.key !== "Backspace" \|\| !mode/);
  assert.match(src, /el\("div", "cb-hint"\)/);
  for (const k of ["m_files", "m_settings", "m_emoji", "m_time", "m_calc", "m_help", "ph_files", "ph_time", "nocalc"]) {
    assert.equal((src.match(new RegExp("\\b" + k + ":", "g")) || []).length, 2, k + " in EN and EL");
  }
});

test("shell host parts: scoped search, switches, emoji, zones, copy", () => {
  const sh = read("shell.js");
  assert.match(sh, /scoped: cmdScoped/);
  assert.match(sh, /window\.orosQS\.switches\(\)/);
  assert.match(sh, /window\.orosEmoji\.find\(q, 20\)/);
  assert.match(sh, /zones: cmdZones/);
  assert.match(sh, /return x === id && searchEnabled\(x\)/, "a scoped search keeps the menu's Search in switch");
  const qs = read("qsettings.js");
  assert.match(qs, /switches: switches/);
  assert.match(read("emoji.js"), /find: function \(q, max\)/);
  const tr = read("translations.js");
  assert.equal((tr.match(/"qs\.motion":/g) || []).length, 2);
});
