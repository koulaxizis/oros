// AUDIO-1 K4 (Chris 2026-12-05 «Προχώρα!»): one settings page, one
// guide and one search for Music, Radio and Podcasts.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const TABS = read("audiotabs.js"), MUSIC = read("music/music.js"), PODS = read("podcasts/podcasts.js"), RADIO = read("radio/radio.js");

test("each tab's settings start with the row to the other two", () => {
  assert.match(TABS, /function settingsNav\(\)/);
  assert.match(TABS, /go\(p, \{ settings: true \}\)/);
  for (const l of ["Settings for", "Ρυθμίσεις για", "Einstellungen für"]) assert.ok(TABS.includes(l), l);
  // the switcher on top is still mounted once (the settings row is not it)
  assert.match(TABS, /querySelector\("nav\.oat:not\(\.oat-in\)"\)/);
  assert.match(MUSIC, /makeDialog\("mu-settings", "menu-dlg"\);\n.*\n\s+if \(window\.OrosAudioTabs\) dlg\.appendChild\(window\.OrosAudioTabs\.settingsNav\(\)\);/);
  assert.match(PODS, /makeDialog\("pc-set", "form-dlg"\);\n.*\n\s+if \(window\.OrosAudioTabs\) dlg\.appendChild\(window\.OrosAudioTabs\.settingsNav\(\)\);/);
  assert.match(RADIO, /function openSettings\(\)[\s\S]*?OrosAudioTabs\.settingsNav\(\)/);
  // { settings: true } opens them
  assert.match(MUSIC, /if \(tg\.settings === true\) \{ settingsDlg\(\); return; \}/);
  assert.match(PODS, /x\.settings === true\) \{ if \(H && !document\.querySelector\("dialog\[open\]"\)\) settingsDlg\(\);/);
  assert.match(RADIO, /t\.settings === true\) \{ if \(!document\.querySelector\("dialog\[open\]"\)\) openSettings\(\);/);
  // Radio has its gear
  assert.match(read("radio/index.html"), /id="rx-gear"/);
  assert.match(RADIO, /gear\.addEventListener\("click", openSettings\)/);
});

test("radio settings strings in EN, EL and DE", () => {
  const de = read("i18n/de/radio.js");
  for (const k of ["set.btn", "set.title", "set.fav", "set.rec", "set.cache", "set.cacheNote", "set.cacheDone", "set.more"]) {
    const n = (RADIO.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length;
    assert.equal(n, 2, k + " in en and el");
    assert.ok(de.includes('"' + k + '":'), k + " in de");
  }
});

test("Music's search finds stations and podcasts through the shell, and searches their tabs", () => {
  assert.match(MUSIC, /if \(!fOn && q\.length >= 2\) audioResults\(box, q\);/);
  assert.match(MUSIC, /orosAssistSearch[\s\S]*?P\(q, \["radio", "podcasts"\]\)/);
  assert.match(MUSIC, /__orosOpenAt\(\{ tab: "radio", q: q \}\)/);
  assert.match(MUSIC, /__orosOpenAt\(\{ tab: "podcasts", q: q \}\)/);
  assert.match(MUSIC, /__orosOpenAt\(\{ tab: "radio", station: tg \}\)/);
  // results that come late for an older query are dropped
  assert.match(MUSIC, /if \(!sec\.isConnected \|\| searchQ\.trim\(\) !== q/);
  const de = read("i18n/de/music.js");
  for (const k of ["sec.audio", "au.station", "au.show", "au.ep", "au.inRadio", "au.inPods"]) {
    assert.equal((MUSIC.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " in de");
  }
  // the tabs take { q } and { station }
  assert.match(RADIO, /typeof t\.station === "string" && t\.station\) \{ window\.__orosRadioOpen\(t\.station\)/);
  assert.match(RADIO, /typeof t\.q === "string"[\s\S]*?doSearch\(q\)/);
  assert.match(PODS, /typeof x\.q === "string"[\s\S]*?setTab\("find"\)[\s\S]*?search\(qq\)/);
});

test("one guide: the three pages link to each other in EN, EL and DE", () => {
  for (const f of ["music/help.en.txt", "music/help.el.txt", "i18n/de/help/music.txt"]) {
    const s = read(f);
    assert.ok(s.includes("(help:a/radio)") && s.includes("(help:a/podcasts)"), f);
  }
  for (const f of ["radio/help.en.txt", "radio/help.el.txt", "i18n/de/help/radio.txt", "podcasts/help.en.txt", "podcasts/help.el.txt", "i18n/de/help/podcasts.txt"]) {
    assert.ok(read(f).includes("(help:a/music)"), f);
  }
});
