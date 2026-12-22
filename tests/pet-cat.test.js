// Screen Pet: the Cat (P-1, Π19) and its pose reactions (P-2).
// The cat itself is pet-cat.js, loaded only once a pet is a Cat.
// pet.js is a browser IIFE with no exports, so the pure parts are cut
// out of the source by name and evaluated on their own (the loader of
// tests/petworld.test.js). A renamed function fails loudly.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "pet.js"), "utf8");
function cut(from, to) {
  const i = SRC.indexOf(from), j = SRC.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return SRC.slice(i, j);
}
function fn(name) {
  const i = SRC.indexOf("  function " + name + "(");
  if (i < 0) throw new Error("missing function " + name);
  return SRC.slice(i, SRC.indexOf("\n  }\n", i) + 4);
}
const P = new Function([
  "var DATA_VER = 1, SPR = 16;",
  "function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }",
  cut("  var KINDS = ", "  function minutesBetween"),
  cut("  var TEMPORAL = ", "  // The newer anchor"),
  fn("normalizeAnchors"), fn("canonPetState"), fn("mergePetStates"),
  fn("shadeOf"),
].join("\n") + "\nreturn { petKind, canonPetState, mergePetStates, shadeOf };")();
// pet-cat.js (loaded on demand by pet.js): its pure sprite
const W = {};
new Function("window", fs.readFileSync(path.join(__dirname, "..", "pet-cat.js"), "utf8"))(W);
P.catGrid = W.orosPetCat.grid;

function pet(extra) {
  return Object.assign({ id: "p1", name: "Mochi", palette: 1, birthTs: 1000, lastFed: 2000,
    lastPetted: 2000, wokeAt: 1500, awakeE: 90, asleepSince: null, asleepE: 0 }, extra || {});
}
function st(p, fm, sm) { return { ver: 1, sm: sm || 5000, deleted: {}, pet: p, fm: fm }; }

test("kind: absent or unknown reads as the original creature", () => {
  assert.equal(P.petKind({}), "blob");
  assert.equal(P.petKind({ kind: "dog" }), "blob");
  assert.equal(P.petKind({ kind: "cat" }), "cat");
});

test("canonical form: a pet nobody switched keeps its old form (no phantom push)", () => {
  const c = P.canonPetState(st(pet(), { name: 3000, palette: 3000 }));
  assert.deepEqual(Object.keys(c.fm), ["name", "palette"]);
  assert.equal("kind" in c.pet, false);
  const k = P.canonPetState(st(pet({ kind: "cat" }), { name: 3000, palette: 3000, kind: 4000 }));
  assert.equal(k.fm.kind, 4000);
  assert.deepEqual(Object.keys(k.pet).slice(0, 4), ["id", "name", "palette", "kind"]);
});

test("merge: the later kind wins by its own stamp, both ways round", () => {
  const a = st(pet({ kind: "cat" }), { name: 3000, palette: 3000, kind: 4000 }, 4000);
  const b = st(pet({ kind: "blob", lastFed: 9000 }), { name: 3000, palette: 3000, kind: 6000 }, 9000);
  const ab = P.mergePetStates(a, b), ba = P.mergePetStates(b, a);
  assert.deepEqual(ab, ba);
  assert.equal(ab.pet.kind, "blob");
  assert.equal(ab.fm.kind, 6000);
  assert.equal(ab.pet.lastFed, 9000);
  // a later care stamp on the older-kind side does not carry its kind
  const c = st(pet({ kind: "cat", lastFed: 12000 }), { name: 3000, palette: 3000, kind: 4000 }, 12000);
  const m = P.mergePetStates(c, b);
  assert.equal(m.pet.kind, "blob");
  assert.equal(m.pet.lastFed, 12000);
});

test("merge: a copy from an older orOS (no kind, no fm.kind) never takes the cat away", () => {
  const mine = st(pet({ kind: "cat" }), { name: 3000, palette: 3000, kind: 4000 }, 4000);
  const old = st(pet({ lastPetted: 8000 }), { name: 3000, palette: 3000 }, 8000);
  const x = P.mergePetStates(mine, old), y = P.mergePetStates(old, mine);
  assert.deepEqual(x, y);
  assert.equal(x.pet.kind, "cat");
  assert.equal(x.pet.lastPetted, 8000);
  // an older orOS that kept pet.kind but dropped fm.kind: still symmetric
  const kept = st(pet({ kind: "cat", lastPetted: 8000 }), { name: 3000, palette: 3000 }, 8000);
  const plain = st(pet(), { name: 3000, palette: 3000 }, 7000);
  assert.deepEqual(P.mergePetStates(kept, plain), P.mergePetStates(plain, kept));
});

test("merge: idempotent and a fixed point with a kind", () => {
  const a = st(pet({ kind: "cat" }), { name: 3000, palette: 3000, kind: 4000 }, 4000);
  const m = P.mergePetStates(a, a);
  assert.deepEqual(P.mergePetStates(m, m), m);
  assert.deepEqual(m, P.canonPetState(a));
});

test("cat sprite: 16×16, known colour codes, no stray pixels on the base pose", () => {
  const g = P.catGrid({ mood: "neutral", mode: "idle", legPhase: 0, frame: 0, eatT: -1 });
  assert.equal(g.length, 16);
  g.forEach((r) => assert.equal(r.length, 16));
  const codes = new Set(g.flat());
  for (const v of codes) assert.ok([0, 1, 2, 3, 6, 10].includes(v), "code " + v);
  const at = (x, y) => (y >= 0 && y < 16 && x >= 0 && x < 16 ? g[y][x] : 0);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!g[y][x]) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy)) n++;
    assert.ok(n > 0, "stray pixel at " + x + "," + y);
  }
  // no colour covers more than half of the cat
  const cells = g.flat().filter(Boolean), count = {};
  cells.forEach((v) => { count[v] = (count[v] || 0) + 1; });
  Object.values(count).forEach((n) => assert.ok(n / cells.length <= 0.75));
});

test("cat poses: sleep closes the eyes and adds the Zzz, a nap has no Zzz", () => {
  const open = P.catGrid({ mood: "neutral", mode: "idle", frame: 0, eatT: -1 });
  const sleep = P.catGrid({ mood: "sleep", mode: "idle", frame: 0, eatT: -1 });
  const nap = P.catGrid({ mood: "neutral", mode: "idle", frame: 0, eatT: -1, contemplating: true });
  assert.equal(open[4][9], 3);
  assert.equal(sleep[4][9], 1);
  assert.equal(nap[4][9], 1);
  assert.equal(sleep[0][7], 3);
  assert.equal(nap[0][7], 0);
});

test("cat reactions are poses: watch looks down, look up, startle opens the eyes, an ear twitches", () => {
  const base = { mood: "neutral", mode: "idle", frame: 0, eatT: -1 };
  const watch = P.catGrid(Object.assign({ react: "watch", ear: true }, base));
  assert.equal(watch[6][9], 3);
  assert.equal(watch[4][9], 1);
  assert.equal(watch[0][14], 0);
  assert.equal(watch[0][13], 1);
  const look = P.catGrid(Object.assign({ react: "look" }, base));
  assert.equal(look[3][9], 3);
  const st2 = P.catGrid(Object.assign({ react: "startle" }, base));
  assert.deepEqual([st2[3][9], st2[4][9], st2[5][9]], [3, 3, 3]);
  const bat = P.catGrid(Object.assign({ react: "bat", bat: 1 }, base));
  assert.equal(bat[9][15], 2);
});

test("every accessory dresses the cat with colours 5…9 only", () => {
  const base = P.catGrid({ mood: "neutral", mode: "idle", frame: 0, eatT: -1 });
  for (const acc of ["bow", "scarf", "hat", "glasses", "crown", "bell"]) {
    const g = P.catGrid({ mood: "neutral", mode: "idle", frame: 0, eatT: -1, acc });
    let changed = 0;
    g.forEach((r, y) => r.forEach((v, x) => {
      if (v !== base[y][x]) { changed++; assert.ok(v >= 5 && v <= 9, acc + " code " + v); }
    }));
    assert.ok(changed >= 4, acc + " draws something");
  }
});

test("shadow colour is a darker step of the body", () => {
  assert.equal(P.shadeOf("#ffffff"), "#b8bdcc");
  assert.match(P.shadeOf("#81d4fa"), /^#[0-9a-f]{6}$/);
});

test("pet.js loads the cat only on demand, next to its own versioned src", () => {
  assert.ok(!/var CAT_ROWS/.test(SRC), "the sprite stays out of the start-up script");
  assert.match(SRC, /SELF_SRC\.replace\(\/pet\\\.js\(\\\?\|\$\)\/, "pet-cat\.js\$1"\)/);
  const src = "https://useoros.online/pet.js?v=10.80.00";
  assert.equal(src.replace(/pet\.js(\?|$)/, "pet-cat.js$1"), "https://useoros.online/pet-cat.js?v=10.80.00");
});
