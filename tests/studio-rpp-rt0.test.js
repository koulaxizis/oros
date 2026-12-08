// RPP-RT wave RT0 (inbox chat-20261207-18, Chris 2026-12-07 «Ναι, όλα με τη
// σειρά»): the .rpp is the master, so studio/rpp.js reads and writes it
// without losing a byte: serialize(doc(text)) === text, a changed line
// changes only that line, REAPER's GUIDs name tracks, items and effects.
// Kithares3.rpp («Γκρίνια και κακό») is checked too when this machine has it.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const R = require("../studio/rpp.js");

const SAMPLE = [
  "<REAPER_PROJECT 0.1 \"7.27/win64\" 1765100000",
  "  RIPPLE 0",
  "  TEMPO 92 4 4",
  "  <NOTES 0 2",
  "  >",
  "  <TRACK {5DF24D9E-026B-4801-9101-F11A04462536}",
  "    NAME \"Κιθάρα 1\"",
  "    VOLPAN 0.5 0 -1 -1 1",
  "    MUTESOLO 0 0 0",
  "    TRACKID {5DF24D9E-026B-4801-9101-F11A04462536}",
  "    <FXCHAIN",
  "      SHOW 0",
  "      <CLAP \"CLAP: Null Gate (NULL JSFX)\" tech.nulljsfx.gate \"\"",
  "        CFG 4 480 380 \"\"",
  "        <STATE",
  "          X19kcGZfcGFyYW1ldGVyc19iZWdpbl9fAA==",
  "        >",
  "      >",
  "      FXID {11111111-2222-3333-4444-555555555555}",
  "      <UNKNOWN_FUTURE_CHUNK a b `c d`",
  "        WHATEVER 'x y' \"z\"",
  "      >",
  "    >",
  "    <ITEM",
  "      POSITION 1.5",
  "      LENGTH 2",
  "      IGUID {A95A02CF-0599-4DED-82E4-5D862F03E7C6}",
  "      <SOURCE WAVE",
  "        FILE \"Media/conga 01.wav\"",
  "      >",
  "    >",
  "  >",
  ">"
];

test("RT0: every byte comes back: line endings, indentation, blank lines, BOM, unknown chunks", () => {
  for (const eol of ["\n", "\r\n", "\r"]) {
    const t = SAMPLE.join(eol) + eol;
    assert.equal(R.serialize(R.doc(t)), t, JSON.stringify(eol));
  }
  const odd = [
    "", "\n", "  \n\n", "﻿<REAPER_PROJECT\r\n  X 1\r\n>\r\n",
    "<A\n<B\n",                       // not closed at the end
    "<A\n>\n>\n  \n",                  // a stray close at the top
    "<A\n\n   B  \"x y\"   \n\t\n>",     // inner blanks, spaces kept, no final line ending
    "<A\r\n  B\n  C\r>\n",             // mixed line endings
    "junk before\n<A\n>\ntrailing words\n"
  ];
  for (const t of odd) assert.equal(R.serialize(R.doc(t)), t, JSON.stringify(t));
});

test("RT0: parse still gives the tree toPackage reads (same tags, lines, kids)", () => {
  const P = R.parse(SAMPLE.join("\r\n"));
  assert.equal(P.tag, "REAPER_PROJECT");
  const T = P.kids.find((k) => k.tag === "TRACK");
  assert.deepEqual([...T.lines.find((l) => l[0] === "NAME")], ["NAME", "Κιθάρα 1"]);
  assert.equal(T.lines.find((l) => l[0] === "NAME").raw, "NAME \"Κιθάρα 1\"");
  // a BOM does not hide the project any more
  assert.equal(R.parse("﻿" + SAMPLE.join("\n")).tag, "REAPER_PROJECT");
});

test("RT0: setLine changes that line only; its indentation and ending stay", () => {
  const t = SAMPLE.join("\r\n") + "\r\n", d = R.doc(t);
  const T = d.top.kids.find((k) => k.tag === "TRACK");
  R.setLine(T.lines.find((l) => l[0] === "VOLPAN"), ["VOLPAN", 0.25, -0.5, -1, -1, 1]);
  R.setLine(T.lines.find((l) => l[0] === "NAME"), ["NAME", "Νέο όνομα"]);
  const a = t.split("\r\n"), b = R.serialize(d).split("\r\n");
  assert.equal(a.length, b.length);
  const diff = a.map((x, i) => x === b[i] ? null : i).filter((i) => i !== null);
  assert.deepEqual(diff, [6, 7]);
  assert.equal(b[6], "    NAME \"Νέο όνομα\"");
  assert.equal(b[7], "    VOLPAN 0.25 -0.5 -1 -1 1");
  // and what it wrote reads back the same
  const back = R.parse(b.join("\r\n")).kids.find((k) => k.tag === "TRACK");
  assert.deepEqual([...back.lines.find((l) => l[0] === "NAME")], ["NAME", "Νέο όνομα"]);
});

test("RT0: tokens are written the way REAPER reads them", () => {
  assert.equal(R.tok("abc"), "abc");
  assert.equal(R.tok(""), "\"\"");
  assert.equal(R.tok("a b"), "\"a b\"");
  assert.equal(R.tok("say \"hi\""), "'say \"hi\"'");
  assert.equal(R.tok("it's \"x\""), "`it's \"x\"`");
  assert.throws(() => R.tok("a\"b'c`d"), /rpptoken/);
  for (const v of ["a b", "", "x\"y", "it's", "Μέσα/κομμάτι 1.wav"]) assert.deepEqual(R.tokens(R.tok(v)), [v]);
});

test("RT0: GUIDs name the tracks, items and effects", () => {
  const g = R.guids(R.doc(SAMPLE.join("\n")).top);
  assert.deepEqual(g.tracks.map((x) => x.g), ["{5DF24D9E-026B-4801-9101-F11A04462536}"]);
  assert.deepEqual(g.items.map((x) => x.g), ["{A95A02CF-0599-4DED-82E4-5D862F03E7C6}"]);
  assert.deepEqual(g.fx.map((x) => x.g), ["{11111111-2222-3333-4444-555555555555}"]);
});

const KITH = "/mnt/user-data/uploads/Γκρίνια και κακό/Kithares3.rpp";
test("RT0: Kithares3.rpp comes back byte for byte (when this machine has it)", { skip: !fs.existsSync(KITH) && "Kithares3.rpp is not on this machine" }, () => {
  const t = fs.readFileSync(KITH, "utf8");
  const d = R.doc(t);
  assert.equal(R.serialize(d), t);
  const g = R.guids(d.top);
  assert.ok(g.tracks.length >= 18 && g.items.length >= 400, g.tracks.length + " tracks, " + g.items.length + " items");
  assert.equal(new Set(g.items.map((x) => x.g)).size, g.items.length, "every item has its own GUID");
});
