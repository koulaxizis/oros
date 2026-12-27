// Tests for gamecenter/core.js (Wave 49): per-game summaries read from
// the games' own synced data, Daily streaks and the computed
// achievements. The core only reads; nothing is stored.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../gamecenter/core.js");
const D = require("../gamekit/daily.js");

const TODAY = 286;
function reader(store) {
  return (key) => (Object.prototype.hasOwnProperty.call(store, key) ? JSON.parse(JSON.stringify(store[key])) : null);
}
function sum(store) { return C.summarize(reader(store), TODAY); }
function ach(s, id) { return C.achievements(s).find((a) => a.id === id); }

test("gamecenter: no data → everything empty, nothing done, no crash on junk", () => {
  const s = sum({});
  assert.equal(s.tot.p, 0);
  assert.equal(s.tot.w, 0);
  C.GAMES.forEach((id) => assert.equal(s.games[id].p, 0, id));
  C.DAILY.forEach((id) => {
    assert.equal(s.games[id].dn, 0);
    assert.equal(s.games[id].today, 0);
  });
  assert.ok(C.achievements(s).every((a) => !a.done && a.have === 0));
  const junk = {};
  C.GAMES.forEach((id, i) => {
    junk[C.keyOf(id)] = [null, 5, "x", [], { rows: 3 }, { rows: { a: { b: "x", s: 1 } }, days: [1] },
      { br: 9, rows: { a: { b: 1, s: { e: { n: 1, t: 1 } } } } }][i % 7];
  });
  const sj = sum(junk);
  assert.equal(sj.tot.p, 0, "junk and rows older than the reset count nothing");
  assert.equal(C.summarize(() => { throw new Error("x"); }, TODAY).tot.p, 0, "a failing read counts as no data");
});

test("gamecenter: per-game numbers from each schema; rows sum over devices", () => {
  const store = {
    "oros-sudoku-data": { ver: 1, br: 0, rows: {
      d1: { b: 0, s: { e: { t: 400000, ts: 1, n: 3, c: 2 }, k: { t: 0, ts: 0, n: 1, c: 0 } } },
      d2: { b: 0, s: { m: { t: 250000, ts: 1, n: 2, c: 1 } } } },
      days: { 284: { b: 0, t: 900000, h: 0, m: 0 }, 285: { b: 0, t: 1, h: 2, m: 3 }, 286: { b: 0, t: 1, h: 1, m: 1 } } },
    "oros-connect4-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { e: [3, 1, 1], h: [1, 2, 0] } }, b: { b: 0, s: { m: [0, 4, 0] } } } },
    "oros-chess-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { m: [2, 1, 5] } } } },
    "oros-g2048-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { n4: { s: 9000, ts: 1, v: 1024, g: 4, w: 0 }, t4: { s: 12000, ts: 1, v: 2048, g: 1, w: 1 } } } } },
    "oros-minesweeper-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { i: { t: 90000, ts: 1, w: 1, g: 3 } } } },
      days: { 286: { b: 0, w: 0, t: 5000, f: 12 }, 285: { b: 0, w: 1, t: 80000, f: 40 } } },
    "oros-wordle-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { en: { g: 3, w: 2, h: [0, 1, 1, 0, 0, 0] } } } },
      days: { "en:285": { b: 0, r: 2 }, "el:285": { b: 0, r: 4 }, "en:286": { b: 0, r: 7 } } },
    "oros-crossword-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { "en:m": { n: 2, t: 300, d: 1 } } } },
      days: { "en:286": { b: 0, t: 200, h: 1 } } },
    "oros-memory-data": { ver: 1, br: 5, best: { e: { id: "x", ts: 9, moves: 10, ms: 30000 } },
      games: [{ id: "a", ts: 4, lv: "e", mode: "solo", set: "a", moves: 9, ms: 1000 },
              { id: "b", ts: 9, lv: "e", mode: "solo", set: "a", moves: 10, ms: 30000 },
              { id: "c", ts: 10, lv: "e", mode: "duo", set: "a", moves: 10, ms: 9, s: [3, 2] }] },
    "oros-solitaire-data": { ver: 1, br: 0, rows: { a: { b: 0, s: {
      k1c: { p: 5, w: 2, k: 1, t: 200000, tt: 1 }, s2: { p: 2, w: 1, k: 1, t: 400000, tt: 1 }, p: { p: 3, w: 0, k: 0 } } } } },
    "oros-pong-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { h: { w: 1, l: 2, m: 3, ts: 1 }, p2: { g: 4 } } } } },
    "oros-tetris-data": { ver: 1, br: 2, rows: { old: { b: 1, s: { 1: { n: 99999, ts: 1, l: 5, g: 9 } } }, a: { b: 2, s: { 1: { n: 500, ts: 1, l: 5, g: 2 } } } } }
  };
  const s = sum(store), g = s.games;
  assert.deepEqual([g.sudoku.p, g.sudoku.w, g.sudoku.t], [6, 6, 250000]);
  assert.deepEqual([g.sudoku.dn, g.sudoku.cur, g.sudoku.best, g.sudoku.today], [3, 3, 3, 1]);
  assert.deepEqual([g.connect4.p, g.connect4.w], [12, 4]);
  assert.deepEqual([g.chess.p, g.chess.w], [8, 2]);
  assert.deepEqual([g.g2048.p, g.g2048.w, g.g2048.sc], [5, 1, 12000]);
  // Minesweeper: today's daily was lost; yesterday's won → streak 1
  assert.deepEqual([g.minesweeper.p, g.minesweeper.w, g.minesweeper.t, g.minesweeper.dn, g.minesweeper.cur, g.minesweeper.today],
    [3, 1, 90000, 1, 1, 2]);
  // Wordle: free 3/2 + daily 3 played (2 days in 2 languages, 1 lost), 2 won; streak counts days
  assert.deepEqual([g.wordle.p, g.wordle.w, g.wordle.dn, g.wordle.cur, g.wordle.today], [6, 4, 1, 1, 2]);
  // Crossword: times in seconds → ms
  assert.deepEqual([g.crossword.p, g.crossword.w, g.crossword.t, g.crossword.today], [3, 3, 200000, 1]);
  // Memory: games at or before br are gone; duo games are played, not solved
  assert.deepEqual([g.memory.p, g.memory.w, g.memory.t], [2, 1, 30000]);
  assert.deepEqual([g.solitaire.p, g.solitaire.w, g.solitaire.t], [10, 3, 200000]);
  assert.deepEqual([g.pong.p, g.pong.w], [7, 1]);
  assert.deepEqual([g.tetris.p, g.tetris.w, g.tetris.sc], [2, -1, 500], "a row older than the reset is skipped");
  assert.equal(s.tot.p, Object.values(g).reduce((a, x) => a + x.p, 0));
  // Daily overview: days with any Daily solved
  assert.equal(s.perDay[286], 2);     // sudoku + crossword (wordle lost, minesweeper lost)
  assert.equal(s.perDay[285], 3);     // sudoku + minesweeper + wordle
  assert.deepEqual([s.daily.cur, s.daily.best, s.daily.todayDone], [3, 3, 2]);
  // achievements
  assert.ok(ach(s, "first").done);
  assert.ok(ach(s, "daily1").done);
  assert.ok(ach(s, "clean").done, "Sudoku day 284 without hints");
  assert.ok(ach(s, "wordle2").done);
  assert.ok(ach(s, "killer").done);
  assert.ok(ach(s, "hard").done, "Connect 4 won on Hard, Pong lost and won on Hard");
  assert.ok(ach(s, "speedy").done, "Sudoku in 4:10");
  assert.equal(ach(s, "expert").done, false);
  assert.deepEqual([ach(s, "cards").have, ach(s, "cards").need], [2, 4]);
  assert.deepEqual([ach(s, "sweep").have, ach(s, "sweep").need], [3, 6]);
  assert.deepEqual([ach(s, "streak7").have, ach(s, "streak7").done], [3, false]);
});

test("gamecenter: streaks match gamekit; sweep, streak7 and the counters complete", () => {
  for (let i = 0; i < 300; i++) {
    const on = {};
    for (let d = TODAY - 20; d <= TODAY; d++) if (Math.random() < 0.6) on[d] = true;
    assert.deepEqual(C.streaks(on, TODAY), D.streaks(on, TODAY));
  }
  const days = {};
  for (let d = TODAY - 6; d <= TODAY; d++) days[d] = { b: 0, t: 1000, h: 0, m: 0, k: 6 };
  const store = {
    "oros-flow-data": { ver: 1, br: 0, rows: {}, days },
    "oros-sudoku-data": { ver: 1, br: 0, rows: {}, days: { [TODAY]: { b: 0, t: 1, h: 0, m: 0 } } },
    "oros-nonogram-data": { ver: 1, br: 0, rows: {}, days: { [TODAY]: { b: 0, t: 1, h: 3, m: 7 } } },
    "oros-minesweeper-data": { ver: 1, br: 0, rows: {}, days: { [TODAY]: { b: 0, w: 1, t: 1, f: 40 } } },
    "oros-wordle-data": { ver: 1, br: 0, rows: {}, days: { ["el:" + TODAY]: { b: 0, r: 5 } } },
    "oros-crossword-data": { ver: 1, br: 0, rows: {}, days: { ["en:" + TODAY]: { b: 0, t: 99, h: 1 } } },
    "oros-solitaire-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { k3n: { p: 1, w: 1, k: 1 }, f: { p: 1, w: 1, k: 1 }, s4: { p: 1, w: 1, k: 1 }, p: { p: 1, w: 1, k: 1 } } } } },
    "oros-minesweeper-data-x": null
  };
  store["oros-minesweeper-data"].rows = { a: { b: 0, s: { e: { t: 99000, ts: 1, w: 1, g: 1 } } } };
  const s = sum(store);
  assert.equal(s.games.flow.cur, 7);
  assert.ok(ach(s, "streak7").done);
  assert.ok(ach(s, "sweep").done);
  assert.ok(ach(s, "cards").done);
  assert.ok(ach(s, "expert").done);
  assert.equal(s.daily.todayDone, 6);
  // a reset (br newer than the days) clears the dailies
  store["oros-flow-data"].br = 5;
  assert.equal(sum(store).games.flow.dn, 0);
  // counters
  const many = { "oros-tictactoe-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { e: [260, 0, 0] } } } } };
  const sm = sum(many);
  assert.ok(ach(sm, "played100").done);
  assert.ok(ach(sm, "wins250").done);
  assert.equal(ach(sm, "variety").have, 1);
  assert.ok(C.achievements(sm).every((a) => a.have <= a.need));
});

test("gamecenter: the core never writes what it reads", () => {
  const store = { "oros-sudoku-data": { ver: 1, br: 0, rows: { a: { b: 0, s: { e: { t: 1, ts: 1, n: 1, c: 1 } } } }, days: { 1: { b: 0, t: 1, h: 0, m: 0 } } } };
  const before = JSON.stringify(store);
  C.summarize((k) => store[k] || null, TODAY);
  assert.equal(JSON.stringify(store), before);
});

test("gamecenter: All games groups list every game exactly once, every Games app is known", () => {
  const seen = [];
  C.GROUPS.forEach((g) => { assert.ok(g.games.length > 0, g.id); seen.push(...g.games); });
  assert.deepEqual([...seen].sort(), [...C.GAMES].sort());
  assert.equal(new Set(seen).size, seen.length);
  const fs = require("fs"), path = require("path");
  const apps = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "apps.json"), "utf8")).apps;
  const games = apps.filter((a) => a.category === "Games" && a.id !== "gamecenter").map((a) => a.id);
  assert.deepEqual([...games].sort(), [...C.GAMES].sort());
  // Each group's heading has words in both languages.
  const src = fs.readFileSync(path.join(__dirname, "..", "gamecenter", "gamecenter.js"), "utf8");
  C.GROUPS.forEach((g) => assert.equal(src.split('"all.g.' + g.id + '"').length - 1, 2, g.id));
});

test("gamecenter: Hive is in the Idle group, played once something was done, never won", () => {
  assert.ok(C.GROUPS.find((g) => g.id === "idle").games.includes("hive"));
  assert.ok(C.GAMES.includes("hive"));
  assert.equal(sum({ "oros-hive-data": { v: 1, acts: 0 } }).games.hive.p, 0);
  const s = sum({ "oros-hive-data": { v: 1, acts: 4, life: 900 } });
  assert.equal(s.games.hive.p, 1);
  assert.equal(s.games.hive.w, -1, "an idle game has no wins");
});

test("gamecenter: Lighthouse Island is in the Idle group after Hive, played once something was done, never won", () => {
  assert.deepEqual(C.GROUPS.find((g) => g.id === "idle").games.slice(0, 2), ["hive", "lighthouse"]);
  assert.ok(C.GAMES.includes("lighthouse"));
  assert.equal(sum({ "oros-lighthouse-data": { v: 1, acts: 0 } }).games.lighthouse.p, 0);
  const s = sum({ "oros-lighthouse-data": { v: 1, acts: 2, life: 500 } });
  assert.equal(s.games.lighthouse.p, 1);
  assert.equal(s.games.lighthouse.w, -1, "an idle game has no wins");
});

test("gamecenter: Star Chart is in the Idle group after Lighthouse Island, played once something was done, never won", () => {
  assert.deepEqual(C.GROUPS.find((g) => g.id === "idle").games.slice(0, 3), ["hive", "lighthouse", "starchart"]);
  assert.ok(C.GAMES.includes("starchart"));
  assert.equal(sum({ "oros-starchart-data": { v: 1, acts: 0 } }).games.starchart.p, 0);
  const s = sum({ "oros-starchart-data": { v: 1, acts: 3, life: 700 } });
  assert.equal(s.games.starchart.p, 1);
  assert.equal(s.games.starchart.w, -1, "an idle game has no wins");
});

test("gamecenter: Clockwork Workshop is in the Idle group after Star Chart, played once something was done, never won", () => {
  assert.deepEqual(C.GROUPS.find((g) => g.id === "idle").games, ["hive", "lighthouse", "starchart", "clockwork"]);
  assert.ok(C.GAMES.includes("clockwork"));
  assert.equal(sum({ "oros-clockwork-data": { v: 1, acts: 0 } }).games.clockwork.p, 0);
  const s = sum({ "oros-clockwork-data": { v: 1, acts: 4, life: 900 } });
  assert.equal(s.games.clockwork.p, 1);
  assert.equal(s.games.clockwork.w, -1, "an idle game has no wins");
});

test("gamecenter: Realm's Daily island counts in Today and the streak, never in Clean sweep", () => {
  const realm = { ver: 1, br: 0, rows: { a: { b: 0, s: { "m:m": [2, 1] } } },
    days: { [TODAY]: { b: 0, w: 1, r: 18, p: 80 }, [TODAY - 1]: { b: 0, w: 1, r: 25, p: 77 }, [TODAY - 2]: { b: 0, w: 0, r: 9, p: 12 } } };
  const s = sum({ "oros-realm-data": realm });
  assert.ok(C.DAILY.includes("realm"));
  assert.deepEqual([s.games.realm.p, s.games.realm.w, s.games.realm.dn, s.games.realm.cur, s.games.realm.today], [3, 2, 2, 2, 1]);
  assert.equal(s.daily.todayDone, 1);
  assert.equal(s.daily.cur, 2);
  assert.ok(ach(s, "daily1").done);
  assert.deepEqual([ach(s, "sweep").have, ach(s, "sweep").need], [0, 6], "Realm is not one of the six daily puzzles");
  // a lost Daily island today: tried, not won
  realm.days[TODAY] = { b: 0, w: 0, r: 7, p: 5 };
  assert.equal(sum({ "oros-realm-data": realm }).games.realm.today, 2);
  // data from before the Daily island
  assert.equal(sum({ "oros-realm-data": { ver: 1, br: 0, rows: {} } }).games.realm.dn, 0);
});

test("gamecenter: Banner counts battles and wins from every device; two-player battles are never wins", () => {
  const banner = { ver: 1, br: 1, rows: {
    a: { b: 1, s: { m: [4, 3], p: [2, 0], a: [5, 8] } },
    b: { b: 1, s: { e: [3, 1] } },
    old: { b: 0, s: { h: [9, 9] } } } };
  const s = sum({ "oros-banner-data": banner });
  assert.ok(C.GROUPS.find((g) => g.id === "strategy").games.includes("banner"));
  assert.deepEqual([s.games.banner.p, s.games.banner.w], [9, 4], "rows from before the reset and March rows do not count");
  assert.ok(!ach(s, "hard").done, "no win against Hard yet");
  banner.rows.b.s.h = [1, 1];
  assert.ok(ach(sum({ "oros-banner-data": banner }), "hard").done);
});

test("gamecenter: the Daily battle counts in Today and the streak when won, never in battles or Clean sweep", () => {
  const banner = { ver: 1, br: 0, rows: { a: { b: 0, s: { m: [2, 1] } } },
    days: { [TODAY]: { b: 0, w: 1, t: 9, k: 6 }, [TODAY - 1]: { b: 0, w: 1, t: 11, k: 2 }, [TODAY - 2]: { b: 0, w: 0, t: 7, k: 0 } } };
  const s = sum({ "oros-banner-data": banner });
  assert.ok(C.DAILY.includes("banner"));
  assert.deepEqual([s.games.banner.p, s.games.banner.w, s.games.banner.dn, s.games.banner.cur, s.games.banner.today], [2, 1, 2, 2, 1]);
  assert.deepEqual([ach(s, "sweep").have, ach(s, "sweep").need], [0, 6]);
  banner.days[TODAY] = { b: 0, w: 0, t: 8, k: 0 };
  assert.equal(sum({ "oros-banner-data": banner }).games.banner.today, 2, "a loss today: tried, not won");
});

test("gamecenter: Wayfarers counts journeys and wins from every device; a Hardy win is a hard win", () => {
  const wf = { ver: 1, br: 1, rows: {
    aaaaaa: { b: 1, s: { g: [4, 2, 1] }, c: { knight: 2 } },
    bbbbbb: { b: 1, s: { h: [3, 0, 0] } },
    oldold: { b: 0, s: { h: [9, 9, 1] } } } };
  const s = sum({ "oros-wayfarers-data": wf });
  assert.ok(C.GROUPS.find((g) => g.id === "rpg").games.includes("wayfarers"));
  assert.deepEqual([s.games.wayfarers.p, s.games.wayfarers.w], [7, 2], "rows from before the reset do not count");
  assert.ok(!ach(s, "hard").done, "no Hardy win yet");
  wf.rows.bbbbbb.s.h = [4, 1, 1];
  assert.ok(ach(sum({ "oros-wayfarers-data": wf }), "hard").done);
});

test("gamecenter: Roots counts years and finished years from every device; a Hardy finish is a hard win", () => {
  const rt = { ver: 1, br: 1, rows: {
    aaaaaa: { b: 1, s: { m: [5, 2, 31] }, lr: 9 },
    bbbbbb: { b: 1, s: { h: [3, 0, 20] }, lr: 6 },
    oldold: { b: 0, s: { h: [9, 9, 40] }, lr: 12 } } };
  const s = sum({ "oros-roots-data": rt });
  assert.ok(C.GROUPS.find((g) => g.id === "strategy").games.includes("roots"));
  assert.ok(C.GAMES.includes("roots"));
  assert.deepEqual([s.games.roots.p, s.games.roots.w], [8, 2], "rows from before the reset do not count");
  assert.ok(!ach(s, "hard").done, "no Hardy year finished yet");
  rt.rows.bbbbbb.s.h = [4, 1, 30];
  assert.ok(ach(sum({ "oros-roots-data": rt }), "hard").done);
});

test("gamecenter: Windmill ridge is in the Tower defense group; nights and wins from every device; a Hard win is a hard win", () => {
  const rd = { ver: 1, br: 1, maps: { i1r1: { b: 1, s: 3, e: 0 } }, rows: {
    aaaaaa: { b: 1, s: { m: [4, 2], n: [2, 1] }, f: 90 },
    bbbbbb: { b: 1, s: { h: [3, 0] }, f: 20 },
    oldold: { b: 0, s: { h: [9, 9] }, f: 99 } } };
  assert.ok(C.GROUPS.find((g) => g.id === "defense").games.includes("ridge"));
  assert.ok(C.GAMES.includes("ridge"));
  const s = sum({ "oros-ridge-data": rd });
  assert.deepEqual([s.games.ridge.p, s.games.ridge.w], [9, 3], "rows from before the reset do not count");
  assert.ok(!ach(s, "hard").done, "no Hard night won yet");
  rd.rows.bbbbbb.s.h = [4, 1];
  assert.ok(ach(sum({ "oros-ridge-data": rd }), "hard").done);
});

test("gamecenter: Lantern maze is in the Tower defense group after Windmill ridge; nights and wins from every device", () => {
  const mz = { ver: 1, br: 1, maps: { q1: { b: 1, s: 2, e: 0 } }, rows: {
    aaaaaa: { b: 1, s: { n: [5, 3] }, f: 120 },
    bbbbbb: { b: 1, s: { h: [2, 1] }, f: 40 },
    oldold: { b: 0, s: { m: [9, 9] }, f: 99 } } };
  assert.ok(C.GROUPS.find((g) => g.id === "defense").games.join().startsWith("ridge,maze"));
  assert.ok(C.GAMES.includes("maze"));
  const s = sum({ "oros-maze-data": mz });
  assert.deepEqual([s.games.maze.p, s.games.maze.w], [7, 4], "rows from before the reset do not count");
  assert.ok(ach(s, "hard").done, "a Hard night won");
});

test("gamecenter: Caravan is in the Tower defense group after Lantern maze; routes and wins from every device", () => {
  const cv = { ver: 1, br: 1, maps: { r1: { b: 1, s: 3, e: 0 } }, rows: {
    aaaaaa: { b: 1, s: { m: [3, 2], n: [2, 1] }, f: 150 },
    bbbbbb: { b: 1, s: { h: [1, 1] }, f: 60 },
    oldold: { b: 0, s: { n: [9, 9] }, f: 99 } } };
  assert.ok(C.GROUPS.find((g) => g.id === "defense").games.join().startsWith("ridge,maze,caravan"));
  assert.ok(C.GAMES.includes("caravan"));
  const s = sum({ "oros-caravan-data": cv });
  assert.deepEqual([s.games.caravan.p, s.games.caravan.w], [6, 4], "rows from before the reset do not count");
  assert.ok(ach(s, "hard").done, "a Hard route won");
});

test("gamecenter: Orbit garden is in the Tower defense group after Caravan; nights and wins from every device", () => {
  const og = { ver: 1, br: 1, maps: { g1: { b: 1, s: 2, e: 0 } }, rows: {
    aaaaaa: { b: 1, s: { m: [4, 3], n: [2, 0] }, f: 210 },
    bbbbbb: { b: 1, s: { h: [2, 1] }, f: 80 },
    oldold: { b: 0, s: { n: [9, 9] }, f: 99 } } };
  assert.deepEqual(C.GROUPS.find((g) => g.id === "defense").games, ["ridge", "maze", "caravan", "orbit"]);
  assert.ok(C.GAMES.includes("orbit"));
  const s = sum({ "oros-orbit-data": og });
  assert.deepEqual([s.games.orbit.p, s.games.orbit.w], [8, 4], "rows from before the reset do not count");
  assert.ok(ach(s, "hard").done, "a Hard night won");
});

test("gamecenter: Fieldwarden counts years and finished years from every device; a Harsh finish is a hard win", () => {
  const fw = { ver: 1, br: 1, rows: {
    aaaaaa: { b: 1, s: { m: [5, 2, 4] }, c: { smith: 2 } },
    bbbbbb: { b: 1, s: { h: [3, 0, 2] } },
    oldold: { b: 0, s: { h: [9, 9, 4] } } } };
  const s = sum({ "oros-fieldwarden-data": fw });
  assert.ok(C.GROUPS.find((g) => g.id === "strategy").games.includes("fieldwarden"));
  assert.ok(C.GAMES.includes("fieldwarden"));
  assert.deepEqual([s.games.fieldwarden.p, s.games.fieldwarden.w], [8, 2], "rows from before the reset do not count");
  assert.ok(!ach(s, "hard").done, "no Harsh year finished yet");
  fw.rows.bbbbbb.s.h = [4, 1, 4];
  assert.ok(ach(sum({ "oros-fieldwarden-data": fw }), "hard").done);
});

test("gamecenter: Crypt counts runs and wins from every device; a Grim win is a hard win", () => {
  const crypt = { ver: 1, br: 1, rows: {
    a: { b: 1, s: { g: [4, 1, 10], r: [2, 0, 5] } },
    b: { b: 1, s: { g: [3, 0, 6] } },
    old: { b: 0, s: { g: [9, 9, 10] } } } };
  const s = sum({ "oros-crypt-data": crypt });
  assert.ok(C.GROUPS.find((g) => g.id === "rpg").games.includes("crypt"));
  assert.deepEqual([s.games.crypt.p, s.games.crypt.w], [9, 1], "rows from before the reset do not count");
  assert.ok(!ach(s, "hard").done, "a Gentle win is not a hard win");
  crypt.rows.b.s.r = [1, 1, 10];
  assert.ok(ach(sum({ "oros-crypt-data": crypt }), "hard").done);
});

test("gamecenter: the Daily crypt counts in Today and the streak when you get out, never in Clean sweep", () => {
  const crypt = { ver: 1, br: 0, rows: { a: { b: 0, s: { g: [2, 0, 6] } } },
    days: { [TODAY]: { b: 0, w: 1, f: 5, t: 300 }, [TODAY - 1]: { b: 0, w: 1, f: 5, t: 280 }, [TODAY - 2]: { b: 0, w: 0, f: 2, t: 90 } } };
  const s = sum({ "oros-crypt-data": crypt });
  assert.ok(C.DAILY.includes("crypt"));
  assert.deepEqual([s.games.crypt.p, s.games.crypt.w, s.games.crypt.dn, s.games.crypt.cur, s.games.crypt.today], [2, 0, 2, 2, 1]);
  assert.deepEqual([ach(s, "sweep").have, ach(s, "sweep").need], [0, 6]);
  crypt.days[TODAY] = { b: 0, w: 0, f: 3, t: 120 };
  assert.equal(sum({ "oros-crypt-data": crypt }).games.crypt.today, 2, "a fall today: tried, not out");
});

test("gamecenter: the Wayfarers Daily trial counts in Today and the streak when you pass it, never in journeys", () => {
  const wf = { ver: 1, br: 0, rows: { aaaaaa: { b: 0, s: { h: [2, 1, 1] }, c: {} } },
    days: { [TODAY]: { b: 0, w: 1, c: 7, t: 210 }, [TODAY - 1]: { b: 0, w: 0, c: 4, t: 90 } }, last: [] };
  const s = sum({ "oros-wayfarers-data": wf });
  assert.ok(C.DAILY.includes("wayfarers"));
  assert.deepEqual([s.games.wayfarers.p, s.games.wayfarers.w, s.games.wayfarers.dn, s.games.wayfarers.cur, s.games.wayfarers.today], [2, 1, 1, 1, 1]);
  wf.days[TODAY] = { b: 0, w: 0, c: 3, t: 50 };
  assert.equal(sum({ "oros-wayfarers-data": wf }).games.wayfarers.today, 2, "a fall today: tried, not through");
});

test("gamecenter: the Fieldwarden Daily season counts in Today and the streak when the quota is met, never in years", () => {
  const fw = { ver: 1, br: 0, rows: { aaaaaa: { b: 0, s: { m: [3, 1, 12] }, hb: 30, c: {} } },
    days: { [TODAY]: { b: 0, w: 1, h: 26, t: 40, f: [0, 1, 2, 7] }, [TODAY - 1]: { b: 0, w: 1, h: 20, t: 35, f: [1, 1, 2, 5] } }, last: [] };
  const s = sum({ "oros-fieldwarden-data": fw });
  assert.ok(C.DAILY.includes("fieldwarden"));
  assert.deepEqual([s.games.fieldwarden.p, s.games.fieldwarden.w, s.games.fieldwarden.dn, s.games.fieldwarden.cur, s.games.fieldwarden.today], [3, 1, 2, 2, 1]);
  fw.days[TODAY] = { b: 0, w: 0, h: 9, t: 20, f: [3, 3, 2, 1] };
  assert.equal(sum({ "oros-fieldwarden-data": fw }).games.fieldwarden.today, 2, "quota missed today: tried, not solved");
});

test("gamecenter: the Roots Daily glade counts in Today and the streak when the quota is met, never in years", () => {
  const rt = { ver: 1, br: 0, rows: { aaaaaa: { b: 0, s: { m: [3, 1, 30] }, lr: 9 } },
    days: { [TODAY]: { b: 0, w: 1, h: 26, t: 40, n: 3, q: 2 }, [TODAY - 1]: { b: 0, w: 1, h: 20, t: 35, n: 2, q: 2 } }, last: [] };
  const s = sum({ "oros-roots-data": rt });
  assert.ok(C.DAILY.includes("roots"));
  assert.deepEqual([s.games.roots.p, s.games.roots.w, s.games.roots.dn, s.games.roots.cur, s.games.roots.today], [3, 1, 2, 2, 1]);
  rt.days[TODAY] = { b: 0, w: 0, h: 9, t: 20, n: 1, q: 2 };
  assert.equal(sum({ "oros-roots-data": rt }).games.roots.today, 2, "quota missed today: tried, not solved");
});

test("week: Monday start, played and won since the week's first look, exact dailies", () => {
  const C = require("../gamecenter/core.js");
  assert.equal(C.weekStart(0), -3);          // Thu 1 Jan 2026 → Mon 29 Dec 2025
  assert.equal(C.weekStart(4), 4);           // Mon 5 Jan
  assert.equal(C.weekStart(10), 4);          // Sun 11 Jan
  assert.equal(C.weekStart(11), 11);
  const games = {};
  C.GAMES.forEach((id) => { games[id] = { p: 0, w: 0 }; });
  games.sudoku = { p: 10, w: 8 }; games.chess = { p: 5, w: 2 };
  const sum = { tot: { p: 15, w: 10 }, games, today: 6, perDay: { 3: 2, 4: 1, 6: 2 }, daily: { cur: 1 } };
  const first = C.week(sum, null, 6);
  assert.deepEqual([first.p, first.w, first.dailies, first.days, first.top], [0, 0, 3, 2, ""]);
  assert.ok(first.snap && first.snap.wk === 4);
  games.chess = { p: 9, w: 3 };
  const later = C.week({ ...sum, tot: { p: 19, w: 11 } }, first.snap, 6);
  assert.deepEqual([later.p, later.w, later.top, later.snap], [4, 1, "chess", null]);
  // next week: a new snap
  assert.equal(C.week(sum, first.snap, 11).snap.wk, 11);
});
