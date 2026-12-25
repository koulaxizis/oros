// Desktop menu (quickmenu.js): the synced task list — merge, order,
// examples, tombstones and the {date}/{clipboard} text. Pure logic only.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../quickmenu.js");

const ids = (d) => Q.list(d).map((it) => it.id);
const task = (id, extra) => Object.assign({ id, k: "ask", n: "N " + id, p: "Text " + id, app: "", send: 0 }, extra || {});

test("a fresh device shows the three examples and stores nothing", () => {
  const d = Q.normalize(null);
  assert.deepEqual(d, { ver: 1, items: [] });
  assert.deepEqual(ids(d), ["d-brief", "d-today", "d-week"]);
  assert.equal(Q.list(d)[0].k, "brief");
});

test("put adds at the end, changes in place, and is a no-op without a change", () => {
  let d = Q.put(null, task("qa"), 1000);
  assert.deepEqual(ids(d), ["d-brief", "d-today", "d-week", "qa"]);
  const same = Q.put(d, task("qa"), 2000);
  assert.deepEqual(same, d);
  d = Q.put(d, task("qa", { p: "Other" }), 3000);
  assert.equal(Q.list(d)[3].p, "Other");
  assert.equal(d.items.find((x) => x.id === "qa").m, 3000);
});

test("an app item needs a valid app id; ask-only fields are dropped elsewhere", () => {
  assert.deepEqual(Q.put(null, { id: "qb", k: "app", app: "Bad Id" }, 1).items, []);
  const d = Q.put(null, { id: "qb", k: "app", app: "notes", p: "x", send: 1 }, 1);
  const it = d.items[0];
  assert.equal(it.app, "notes");
  assert.equal(it.p, "");
  assert.equal(it.send, 0);
});

test("removing an example stores a tombstone that wins the merge", () => {
  const d = Q.remove(null, "d-today", 500);
  assert.deepEqual(ids(d), ["d-brief", "d-week"]);
  const other = Q.normalize(null);
  assert.deepEqual(ids(Q.merge(other, d)), ["d-brief", "d-week"]);
  assert.deepEqual(ids(Q.merge(d, other)), ["d-brief", "d-week"]);
});

test("reset brings the examples back and keeps the user's own items", () => {
  let d = Q.put(null, task("qa"), 10);
  d = Q.remove(d, "d-brief", 20);
  d = Q.put(d, { id: "d-week", k: "ask", n: "Mine", p: "Mine too" }, 30);
  d = Q.reset(d, 40);
  assert.deepEqual(ids(d), ["d-brief", "d-today", "d-week", "qa"]);
  const wk = Q.list(d).find((x) => x.id === "d-week");
  assert.equal(wk.n, "");
  assert.equal(wk.p, "");
});

test("move changes one item's order key and keeps others untouched", () => {
  let d = Q.put(null, task("qa"), 10);
  const before = JSON.stringify(d.items.find((x) => x.id === "qa"));
  d = Q.move(d, "d-week", -1, 20);
  assert.deepEqual(ids(d), ["d-brief", "d-week", "d-today", "qa"]);
  assert.equal(JSON.stringify(d.items.find((x) => x.id === "qa")), before);
  assert.deepEqual(Q.move(d, "d-brief", -1, 30), d);   // already first
  d = Q.move(d, "d-brief", 1, 40);
  assert.deepEqual(ids(d), ["d-week", "d-brief", "d-today", "qa"]);
});

test("many moves between two items renumber instead of losing the order", () => {
  let d = Q.put(null, task("qa"), 1);
  d = Q.put(d, task("qb"), 2);
  for (let i = 0; i < 80; i++) d = Q.move(d, i % 2 ? "qa" : "qb", -1, 10 + i);
  const shown = ids(d);
  assert.equal(shown.length, 5);
  assert.equal(new Set(Q.list(d).map((x) => x.o)).size, 5);
});

test("merge is symmetric and idempotent; the newer change of an item wins", () => {
  const a = Q.put(Q.put(null, task("qa"), 10), task("qb"), 20);
  const b = Q.put(Q.put(null, task("qa", { p: "Newer" }), 30), task("qc"), 25);
  const ab = Q.merge(a, b), ba = Q.merge(b, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(Q.merge(ab, ab), ab);
  assert.equal(Q.list(ab).find((x) => x.id === "qa").p, "Newer");
  assert.deepEqual(ids(ab).filter((x) => x[0] === "q"), ["qa", "qb", "qc"].filter((x) => ids(ab).includes(x)));
  assert.ok(ids(ab).includes("qb") && ids(ab).includes("qc"));
});

test("bad input is dropped, text is capped and control characters removed", () => {
  const d0 = Q.normalize({ items: [null, { id: "X" }, { id: "qb", k: "No pe!" }, { id: "qa", k: "nope", n: "x", m: 3 },
    { id: "qz", k: "ask", n: "a\u0001b".padEnd(200, "n"), p: "p".repeat(5000), m: -4 }] });
  // FWD-1: a kind of a newer orOS ("nope") is kept as it came, never shown
  assert.deepEqual(d0.items.map((i) => i.id), ["qa", "qz"]);
  assert.equal(JSON.stringify(d0.items[0]), JSON.stringify({ id: "qa", k: "nope", n: "x", m: 3, o: 0, d: 0 }));
  assert.ok(!Q.list(d0).some((i) => i.id === "qa"));
  const d = { items: d0.items.slice(1) };
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].n.length, Q.MAX_NAME);
  assert.ok(!/\u0001/.test(d.items[0].n));
  assert.equal(d.items[0].p.length, Q.MAX_TEXT);
  assert.equal(d.items[0].m, 0);
});

test("FWD-1: fields of a newer orOS survive a change made here, and the merge", () => {
  const src = { ver: 1, items: [{ id: "u1", k: "ask", n: "N", p: "P", app: "", send: 0, icon: "star", o: 1, d: 0, m: 5 }], pinned: ["u1"] };
  assert.equal(JSON.stringify(Q.normalize(src)), JSON.stringify(src));
  const moved = Q.put(src, { id: "u1", k: "ask", n: "N2", p: "P", app: "", send: 0 }, 9);
  assert.equal(moved.items[0].icon, "star");
  assert.deepEqual(moved.pinned, ["u1"]);
  const other = { ver: 1, items: [{ id: "u2", k: "brief", n: "", p: "", app: "", send: 0, o: 2, d: 0, m: 1 }] };
  assert.equal(JSON.stringify(Q.merge(src, other)), JSON.stringify(Q.merge(other, src)));
  assert.deepEqual(Q.merge(other, src).pinned, ["u1"]);
});

test("expand fills {date}, {clipboard} and {selection}; needsClip sees the clipboard", () => {
  assert.equal(Q.expand("On {date}: {clipboard} / {selection} {other}", { date: "Monday", clip: "copied", sel: "picked" }),
    "On Monday: copied / picked {other}");
  assert.equal(Q.expand("{clipboard}", {}), "");
  assert.equal(Q.needsClip("x {clipboard}"), true);
  assert.equal(Q.needsClip("x {date}"), false);
});

test("ids are short and valid", () => {
  const id = Q.newId(1760000000000, 0.5);
  assert.match(id, /^q[a-z0-9]+$/);
  assert.ok(id.length <= 48);
});

test("selected text: {selection} tasks, cleaning and the size cap", () => {
  assert.equal(Q.needsSel("Explain {selection}"), true);
  assert.equal(Q.needsSel("What do I have {date}?"), false);
  assert.deepEqual(Q.cleanSel("  \r\n a\u0001b\r\nc \n "), { text: "a b\nc", cut: false });
  const long = Q.cleanSel("x".repeat(Q.MAX_SEL + 5));
  assert.equal(long.text.length, Q.MAX_SEL);
  assert.equal(long.cut, true);
  const q = Q.expand("Explain:\n\n{selection}", { sel: long.text });
  assert.equal(q.length, "Explain:\n\n".length + Q.MAX_SEL);
  assert.ok(Q.expand("{selection}{selection}", { sel: long.text }).length <= Q.MAX_ASK);
});

// ---------- ASK-AI: "Ask the AI to…" in every app (Chris 2026-12-21) ----------
test("ASK-AI: the switch is absent (off) until set, synced by its own time", () => {
  assert.equal(Q.normalize(null).ai, undefined);
  const on = Q.aiSet(null, 1, 0, 100);
  assert.deepEqual(on.ai, { on: 1, pers: 0, m: 100 });
  assert.deepEqual(Q.aiSet(on, 1, 0, 200), on, "no change, no new stamp");
  const off = Q.aiSet(on, 0, 0, 150);
  assert.equal(off.ai.m, 150);
  assert.deepEqual(Q.merge(on, off).ai, off.ai);
  assert.deepEqual(Q.merge(off, on).ai, off.ai);
  assert.deepEqual(Q.merge(on, Q.normalize(null)).ai, on.ai, "a device without the switch keeps it");
  const tieA = { ver: 1, items: [], ai: { on: 1, pers: 0, m: 5 } }, tieB = { ver: 1, items: [], ai: { on: 1, pers: 1, m: 5 } };
  assert.deepEqual(Q.merge(tieA, tieB).ai, Q.merge(tieB, tieA).ai);
});

test("ASK-AI: never in the Assistant or Passwords; personal apps only with pers, read only", () => {
  const off = { on: 0, pers: 1, m: 1 }, on = { on: 1, pers: 0, m: 1 }, both = { on: 1, pers: 1, m: 1 };
  assert.equal(Q.aiMode(off, "layout"), "");
  assert.equal(Q.aiMode(null, "layout"), "");
  assert.equal(Q.aiMode(on, "layout"), "rw");
  assert.equal(Q.aiMode(both, "passwords"), "");
  assert.equal(Q.aiMode(both, "assistant"), "");
  assert.equal(Q.aiMode(on, "diary"), "");
  assert.equal(Q.aiMode(both, "diary"), "ro");
  assert.equal(Q.aiMode(both, "mail"), "ro");
  assert.equal(Q.aiMode(on, "Bad App"), "");
  for (const id of ["mail", "diary", "mood", "cycle", "health", "baby", "fitness", "together", "familytree", "petcare", "water", "zen"]) assert.ok(Q.AI_PERSONAL[id], id);
});

test("ASK-AI: what an app says it was clicked is cleaned; the app id is the shell's", () => {
  const c = Q.aiCtx({ app: "passwords", kind: "clip", label: "  Vocals\n take\u0007 2 ", ids: ["c1", "c1", "bad id", 7, "<x>"], doc: "Song", ref: "todo:t1", hints: ["x"] }, "studio");
  assert.deepEqual(c, { app: "studio", kind: "clip", label: "Vocals take 2", ids: ["c1", "7"], doc: "Song", ref: "todo:t1", page: 0 });
  assert.equal(Q.aiCtx({ page: 3.7 }, "layout").page, 3);
  assert.equal(Q.aiWhat(Q.aiCtx({ kind: "image", label: "kapaki.jpg", page: 3 }, "layout"), { kinds: { image: "picture" }, page: "page {n}" }), "picture “kapaki.jpg”, page 3");
  assert.equal(Q.aiCtx({ kind: "weird" }, "layout").kind, "");
  assert.equal(Q.aiCtx({ ids: Array.from({ length: 60 }, (_, i) => "e" + i) }, "layout").ids.length, 40);
  assert.equal(Q.aiCtx(null, "x y").app, "");
});

test("ASK-AI: the question names the app and what was clicked, then the person's own words", () => {
  const L = { head: "Right-click in {app}, on {what}", ids: " (ids {ids})", doc: ", document “{doc}”", ref: ", item {ref}", ro: "Read only.", whole: "the app" };
  const ctx = Q.aiCtx({ label: "Picture kapaki.jpg, page 3", ids: ["f12"], doc: "Issue 5" }, "layout");
  assert.equal(Q.aiCompose(ctx, "  rotate it 180°  ", L, "Layout", false),
    "[Right-click in Layout, on Picture kapaki.jpg, page 3 (ids f12), document “Issue 5”]\nrotate it 180°");
  assert.equal(Q.aiCompose(ctx, "   ", L, "Layout", false), "", "nothing typed, nothing sent");
  assert.equal(Q.aiCompose(Q.aiCtx({}, "diary"), "what is this?", L, "Diary", true), "[Right-click in Diary, on the app]\nRead only.\nwhat is this?");
});

// ASK-AI W5: requests kept for Claude (synced asks, Gate list_apps)
test("ASK-AI W5: requests for Claude merge by id, keep the later done, never Passwords, go after 7 days", () => {
  const now = 1.8e12, day = 864e5;
  let d = Q.aiSet(Q.normalize(null), true, false, now, "claude");
  assert.equal(d.ai.who, "claude");
  assert.equal(Q.aiSet(d, true, false, now + 1, "").ai.who, undefined, "back to the Assistant");
  d = Q.asksAdd(d, "a000000001", "kanban", "[Kanban · card “x”]\nmove it", now);
  d = Q.asksAdd(d, "a000000002", "passwords", "show my keys", now);
  d = Q.asksAdd(d, "bad id", "todo", "x", now);
  assert.deepEqual(Q.asksOpen(d, now).map((a) => a.id), ["a000000001"]);
  assert.equal(Q.asksOpen(d, now)[0].q, "[Kanban · card “x”]\nmove it", "the line break stays");
  const other = Q.asksAdd(Q.normalize(null), "a000000003", "todo", "tidy", now + 5);
  const done = Q.asksMark(d, "a000000001", "done", now + 9);
  const m1 = Q.merge(done, other), m2 = Q.merge(other, done);
  assert.deepEqual(m1, m2, "the same both ways");
  assert.deepEqual(Q.asksOpen(m1, now + 10).map((a) => a.id), ["a000000003"]);
  assert.deepEqual(Q.asksOpen(Q.merge(m1, d), now + 10).map((a) => a.id), ["a000000003"], "a done mark is never lost");
  assert.deepEqual(Q.asksOpen(m1, now + 8 * day), [], "after 7 days they go");
  let many = Q.normalize(null);
  for (let i = 0; i < 30; i++) many = Q.asksAdd(many, "a" + String(1e9 + i), "notes", "q" + i, now + i);
  assert.equal(Object.keys(many.asks).length, Q.ASK_MAX);
  assert.equal(Q.asksOpen(many, now + 40)[0].q, "q10", "the newest stay");
});
