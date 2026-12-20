// OPEN-ALL V1: Files' Preview plays video and sound (files/viewer.js),
// the editors stay under "Open with…" unless chosen in Settings.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const V = require(path.join(ROOT, "files/viewer.js"));
const F = require(path.join(ROOT, "fileopen.js"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("kind: video and sound by extension, case does not matter", () => {
  assert.equal(V.kind("Holiday.MP4"), "video");
  assert.equal(V.kind("clip.webm"), "video");
  assert.equal(V.kind("film.mkv"), "video");
  assert.equal(V.kind("song.mp3"), "audio");
  assert.equal(V.kind("take.FLAC"), "audio");
  assert.equal(V.kind("notes.txt"), "");
  assert.equal(V.kind("app.ts"), "", "TypeScript, not MPEG-TS");
  assert.equal(V.kind("mp4"), "");
  assert.equal(V.kind(""), "");
});

test("fileopen's Preview types are viewer.js's", () => {
  assert.deepEqual(F.VIEW.video, V.VIDEO.map((x) => "." + x));
  assert.deepEqual(F.VIEW.audio, V.AUDIO.map((x) => "." + x));
  V.VIDEO.forEach((x) => assert.equal(F.viewKind("." + x), "video"));
  V.AUDIO.forEach((x) => assert.equal(F.viewKind("." + x), "audio"));
});

test("a saved 'view' or Music choice survives, 'view' only where a Preview exists", () => {
  const p = F.normPrefs({ map: { ".mp4": "view", ".mp3": "music", ".txt": "view", ".mov": "montage", ".flac": "montage", ".pdf": "view" } });
  assert.deepEqual(p.map, { ".mp4": "view", ".mp3": "music", ".mov": "montage" });
  // a file from the system never goes to "view": the first app takes it
  assert.deepEqual(F.choose("a.mp4", { map: { ".mp4": "view" } }), { app: "montage", ext: ".mp4" });
});

test("Settings rows: videos with Montage, sounds with Music", () => {
  const g = F.viewGroups();
  const vid = g.find((x) => x.kind === "video"), aud = g.find((x) => x.kind === "audio");
  assert.ok(vid.exts.includes(".mp4") && vid.apps.includes("montage"));
  assert.ok(aud.exts.includes(".mp3") && aud.apps.includes("music"));
  assert.ok(!vid.exts.includes(".mkv"), "no app opens .mkv: no row for it");
});

test("subsFor: same stem first, .vtt before .srt, language tags after", () => {
  const names = ["Movie.mkv", "movie.el.srt", "Movie.srt", "Movie.vtt", "Movie.en.vtt", "Other.srt", "Movie.mkv.txt", "Movie.too long tag.srt"];
  assert.deepEqual(V.subsFor("Movie.mkv", names), [
    { name: "Movie.vtt", lang: "" }, { name: "Movie.srt", lang: "" },
    { name: "Movie.en.vtt", lang: "en" }, { name: "movie.el.srt", lang: "el" }
  ]);
  assert.deepEqual(V.subsFor("x.mp4", ["y.srt"]), []);
});

test("toVtt: SubRip times and tags become WebVTT", () => {
  const srt = "\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<font color=\"red\">Γεια</font> <i>σου</i>\r\n{\\an8}Πάνω\r\n";
  const vtt = V.toVtt(srt, "srt");
  assert.match(vtt, /^WEBVTT\n\n1\n00:00:01\.500 --> 00:00:03\.000\nΓεια <i>σου<\/i>\nΠάνω\n$/);
  assert.equal(V.toVtt("WEBVTT\n\nx", "vtt"), "WEBVTT\n\nx");
  assert.equal(V.toVtt("00:01.000 --> 00:02.000\nhi", "vtt"), "WEBVTT\n\n00:01.000 --> 00:02.000\nhi");
});

test("decodeSubs: UTF-8, else the Greek or Western code page", () => {
  const utf = new TextEncoder().encode("Καλημέρα");
  assert.equal(V.decodeSubs(utf, "el"), "Καλημέρα");
  // "Καλη" in Windows-1253
  assert.equal(V.decodeSubs(new Uint8Array([0xCA, 0xE1, 0xEB, 0xE7]), "el"), "Καλη");
  // "café" in Windows-1252
  assert.equal(V.decodeSubs(new Uint8Array([0x63, 0x61, 0x66, 0xE9]), "en"), "café");
  assert.equal(V.decodeSubs(new Uint8Array([0xFF, 0xFE, 0x41, 0x00]), "en"), "A");
});

test("playlist: the folder's sound files in natural order", () => {
  const r = V.playlist(["10 b.mp3", "2 a.mp3", "cover.jpg", "1 c.flac", "clip.mp4"], "2 a.mp3");
  assert.deepEqual(r.list, ["1 c.flac", "2 a.mp3", "10 b.mp3"]);
  assert.equal(r.at, 1);
  assert.equal(V.playlist(["a.mp3"], "b.mp4").at, -1);
});

test("clock", () => {
  assert.equal(V.clock(0), "0:00");
  assert.equal(V.clock(65.9), "1:05");
  assert.equal(V.clock(3723), "1:02:03");
  assert.equal(V.clock(NaN), "0:00");
});

test("Files: video and sound open the Preview, an app only when chosen", () => {
  const src = read("files/files.js");
  assert.match(src, /function opensInApp\(name\) \{\n\s+if \(viewKindOf\(name\)\) return !!chosenApp\(name\);/);
  assert.match(src, /vk === "video" \|\| vk === "audio"/);
  const html = read("files/index.html");
  assert.ok(html.indexOf('src="viewer.js') !== -1 && html.indexOf('src="viewer.js') < html.indexOf('src="files.js'));
  // the player builds its DOM without HTML from the file (names via textContent)
  const vsrc = read("files/viewer.js");
  const sets = vsrc.match(/innerHTML\s*=\s*[^;]+;/g) || [];
  assert.ok(sets.length >= 3);
  sets.forEach((x) => assert.match(x, /innerHTML\s*=\s*(SVG\.[a-z]+|svg|'<svg[^']*');$/, x));
});

test("every vw.* string has EN, EL and DE", () => {
  const src = read("files/files.js");
  const used = new Set();
  (read("files/viewer.js") + src).replace(/t\("(vw\.[a-zA-Z.]*[a-zA-Z])"/g, (m, k) => used.add(k));
  ["vw.repeat.off", "vw.repeat.all", "vw.repeat.one"].forEach((k) => used.add(k));
  const de = read("i18n/de/files.js");
  const enBlock = src.slice(src.indexOf("en: {"), src.indexOf("el: {"));
  const elBlock = src.slice(src.indexOf("el: {"));
  used.forEach((k) => {
    assert.ok(enBlock.includes('"' + k + '":'), "en " + k);
    assert.ok(elBlock.includes('"' + k + '":'), "el " + k);
    assert.ok(de.includes('"' + k + '":'), "de " + k);
  });
});
