// Πίνακας no-gaps + P1–P7 (BR-TODAY-54, Chris 2026-12-21 «Να είναι solid ο πίνακας, χωρίς κενά» and «Ναι σε όλα»).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), css = read("today/today.css"), de = read("i18n/de/today.js");
const L = require("../today/layout.js");
const D = require("../today/dayline.js");

// Every cell of the board's rectangle belongs to exactly one card.
function solid(r, n) {
  const grid = [];
  r.places.forEach((p, i) => {
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
      grid[y] = grid[y] || [];
      assert.equal(grid[y][x], undefined, "two cards on one cell");
      grid[y][x] = i;
    }
  });
  for (let y = 0; y < r.rows; y++) for (let x = 0; x < n; x++) if (grid[y] === undefined || grid[y][x] === undefined) return false;
  return true;
}

test("pack: the screenshot's board is solid; short cards fill the hole beside a tall one", () => {
  // kpi F, Your day M short, Coming up M tall, Money L, Weather S, Water S, Best titles M
  const r = L.pack([{ w: 12, h: 20 }, { w: 6, h: 30 }, { w: 6, h: 85 }, { w: 9, h: 90 }, { w: 3, h: 22 }, { w: 3, h: 20 }, { w: 6, h: 60 }], 12);
  assert.equal(r.gaps, 0);
  assert.ok(solid(r, 12));
  // Weather and Water go under Your day, one under the other, not below Money
  assert.deepEqual([r.places[4].x, r.places[4].y, r.places[4].w], [0, 50, 6]);
  assert.deepEqual([r.places[5].x, r.places[5].y], [0, 72]);
  assert.ok(r.places[5].y + r.places[5].h === 105, "the last one reaches Coming up's bottom");
});

test("pack: rows reach 12 columns, four small tiles share a row, order kept", () => {
  const r = L.pack([{ w: 3, h: 10 }, { w: 3, h: 10 }, { w: 3, h: 10 }, { w: 3, h: 10 }], 12);
  assert.deepEqual(r.places.map((p) => [p.x, p.y, p.w]), [[0, 0, 3], [3, 0, 3], [6, 0, 3], [9, 0, 3]]);
  const two = L.pack([{ w: 9, h: 40 }, { w: 6, h: 10 }], 12);
  assert.deepEqual(two.places.map((p) => [p.x, p.y, p.w]), [[0, 0, 12], [0, 40, 12]]);
  assert.ok(solid(two, 12));
  for (let k = 0; k < 40; k++) {                                    // any mix stays solid
    const cards = Array.from({ length: 3 + (k % 7) }, (_, i) => ({ w: [3, 6, 9, 12][(i * 7 + k) % 4], h: 5 + ((i * 13 + k * 3) % 50) }));
    const r2 = L.pack(cards, 12);
    assert.ok(solid(r2, 12) || r2.gaps > 0, "gaps are counted");
    assert.equal(r2.places.length, cards.length);
  }
});

test("pack: a group starts under everything before it; gaps and the cards beside them are told", () => {
  const r = L.pack([{ w: 6, h: 10, seg: "" }, { w: 12, h: 2, seg: "g1" }, { w: 3, h: 5, seg: "g1" }], 12);
  assert.equal(r.places[1].y, 10);
  assert.ok(r.places[2].y >= 12);
  assert.deepEqual(L.pack([], 12), { places: [], rows: 0, gaps: 0, near: [] });
});

test("tidy (P3): rows of 12 from the order, lead cards and groups stay", () => {
  let l = L.norm({ v: 3, items: [{ id: "cmd", size: "F" }, { id: "attn", size: "F" }, { id: "flow", size: "L" }, { id: "agenda", size: "M" }, { id: "weather", size: "S" }, { id: "soon", size: "M" }] });
  const widths = { cmd: 12, attn: 12, flow: 9, agenda: 6, weather: 3, soon: 6 };
  const t = L.tidy(l, widths, 12);
  assert.deepEqual(L.ids(t), ["cmd", "attn", "flow", "weather", "agenda", "soon"]);
  assert.deepEqual(L.ids(L.tidy(t, widths, 12)), L.ids(t), "tidy twice changes nothing");
});

test("heights (P2): auto by default, S/M/L kept, anything else dropped", () => {
  let l = L.setHeight(L.defaults(), "attn", "M");
  assert.equal(l.items.find((x) => x.id === "attn").h, "M");
  assert.equal(L.parse(JSON.stringify(l)).items.find((x) => x.id === "attn").h, "M");
  l = L.setHeight(l, "attn", "huge");
  assert.equal("h" in l.items.find((x) => x.id === "attn"), false);
  assert.equal(L.nextHeight(undefined), "S");
  assert.equal(L.nextHeight("L"), "auto");
  assert.equal(L.isDefault(L.setHeight(L.defaults(), "attn", "auto")), true);
});

test("the board: packed from 600 px, phones as before, FLIP 180 ms off with reduced motion", () => {
  assert.match(js, /if \(!MID \|\| !MID\.matches \|\| cols\.clientWidth < 560\) \{ lastRects = \{\}; packInfo = \{ gaps: 0, near: \[\] \}; return; \}/);
  assert.match(js, /n\.style\.gridRow = \(p\.y \+ 1\) \+ " \/ span " \+ p\.h;/);
  assert.match(js, /duration: 180, easing: "ease-out"/);
  assert.match(js, /var now = \{\}, anim = !reduced\(\)/);
  assert.match(css, /#cols\.packed \{ grid-auto-rows: 4px; row-gap: 0; align-items: stretch; \}/);
  assert.match(js, /if \(gid\) node\.setAttribute\("data-gm", gid\);/);
});

test("P1 quiet strip, P3 tidy button with one Undo, P4 gap note in Customise", () => {
  assert.match(js, /var box = el\("section", "w w-quiet size-F"\);/);
  assert.match(js, /ui\.openEmpty\[x\[1\]\.id\] = true; render\(\);/);
  assert.match(read("today/index.html"), /id="tidy-btn" hidden/);
  assert.match(js, /beforeTidy = null;\s+\/\/ P3: Undo only right after «Τακτοποίηση»/);
  assert.match(js, /if \(!editing \|\| !MID \|\| !MID\.matches\) return null;/);
});

test("P5 only months with money, P6 suggestions on free stretches, P7 the orOS language", () => {
  assert.match(js, /while \(first < ms\.length - 1 && !ms\[first\]\.i && !ms\[first\]\.o\) first\+\+;/);
  const sh = { gaps: [{ from: "10:00", to: "11:30", min: 90 }, { from: "13:00", to: "15:00", min: 120 }], items: [] };
  const s = D.suggest(sh, [{ title: "A" }, { title: "B" }, { title: "C" }]);
  assert.deepEqual(s.map((x) => [x.gap, x.from, x.row.title]), [[0, "10:00", "A"], [1, "13:00", "B"]]);
  assert.equal(D.strip(sh, Date.now(), s).parts.filter((p) => p.k === "sugg").length, 2);
  assert.deepEqual(D.suggest(null, null), []);
  assert.match(js, /window\.addEventListener\("storage", function \(e\) \{ if \(e && e\.key === "oros-lang"\) setTimeout\(followLang, 50\); \}\);/);
  assert.match(js, /function refresh\(\) \{\s+if \(followLang\(\)\) return;/);
});

test("strings EN/EL/DE", () => {
  ["td.btn", "td.done", "td.undo", "td.undone", "td.same", "td.solid", "td.gaps", "td.gapsBy", "q.title", "q.open",
    "hh.auto", "hh.S", "hh.M", "hh.L", "e.height", "fl.all", "fl.data", "ag.sugg", "ag.suggAt", "ag.other"].forEach((k) => {
    assert.equal((js.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("Tidy up") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("Τακτοποίηση") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("Aufräumen") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-54") >= 0);
});
