// Layout E1 (Chris 2026-11-29): comments with replies (comment add,
// reply, resolve, reopen), tracked changes (changes accept or reject
// per story and paragraph range), named versions (versions list,
// compare, restore with fresh stamps) and spelling, each read back by
// read_in_app (outline).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const CM = require(path.join(ROOT, "layout/comments.js"));
const TRK = require(path.join(ROOT, "layout/track.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function book() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 3 }])[0], 10);
  const [fr] = steps([{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 80, lines: ["Πρώτη παράγραφος.", "Δεύτερη παράγραφος.", "Τρίτη."] }]);
  CMD.apply(d, fr, { now: 20 });
  return d;
}
function frameOf(d) { return d.items.filter((x) => x.t === "text").pop(); }
function storyOf(d) { const f = frameOf(d); return d.stories.filter((s) => s.id === f.story)[0]; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }

test("E1 comment: add, reply, resolve, reopen; read back with page, place, author, replies", () => {
  const d = book();
  const [add] = steps([{ op: "comment", page: 2, x: 30, y: 40, text: "Λείπει εικόνα εδώ." }]);
  assert.equal(CMD.apply(d, add, { now: 100 }), 1);
  let o = CMD.outline(d);
  assert.equal(o.comments.length, 1);
  const c0 = o.comments[0];
  assert.match(c0.id, /^c[a-z0-9]{4,16}$/);
  assert.deepEqual([c0.page, c0.x_mm, c0.y_mm, c0.text, c0.by, c0.resolved, c0.replies.length], [2, 30, 40, "Λείπει εικόνα εδώ.", "Claude", false, 0]);
  assert.deepEqual([o.review.comments_open, o.review.comments_resolved], [1, 0]);
  const [rp] = steps([{ op: "comment", act: "reply", id: c0.id, text: "Μπήκε στη σελίδα 3.", by: "Χρήστος" }]);
  assert.equal(CMD.apply(d, rp, { now: 110 }), 1);
  const [rs] = steps([{ op: "comment", act: "resolve", id: c0.id }]);
  assert.equal(CMD.apply(d, rs, { now: 120 }), 1);
  assert.equal(CMD.apply(d, rs, { now: 121 }), 0, "already resolved: nothing changes");
  o = CMD.outline(d);
  assert.equal(o.comments[0].resolved, true);
  assert.deepEqual(o.comments[0].replies.map((r) => [r.text, r.by]), [["Μπήκε στη σελίδα 3.", "Χρήστος"]]);
  assert.deepEqual([o.review.comments_open, o.review.comments_resolved], [0, 1]);
  const [ro] = steps([{ op: "comment", act: "reopen", id: c0.id }]);
  assert.equal(CMD.apply(d, ro, { now: 130 }), 1);
  assert.equal(CMD.outline(d).comments[0].resolved, false);
  // the page carries it (it syncs with the page) and is stamped
  const pg = PRO.commentsOf(d)[0];
  assert.equal(d.pages.filter((p) => p.id === pg.pg)[0].m, 130);
  // an unknown id is a note, not a change
  const notes = [];
  const [gone] = steps([{ op: "comment", act: "resolve", id: "czzzzzz" }]);
  assert.equal(CMD.apply(d, gone, { now: 140, notes }), 0);
  assert.deepEqual(notes, ["noComment"]);
  // a frame with an open comment on it is counted
  const [onFrame] = steps([{ op: "comment", page: 1, x: 20, y: 30, text: "Κοίτα τον τίτλο." }]);
  CMD.apply(d, onFrame, { now: 150 });
  assert.equal(CMD.outline(d).review.frames_with_open_comments, 1);
});

test("E1 comment: the checks", () => {
  bad([{ op: "comment", act: "reply", text: "x" }], /need id/);
  bad([{ op: "comment", act: "resolve", id: "nope" }], /need id/);
  bad([{ op: "comment", page: 1 }], /need text/);
  bad([{ op: "comment", act: "reply", id: "cabcd12" }], /need text/);
  // replies survive norm, at most 20, clean
  const n = CM.norm([{ id: "cabcd12", x: 1, y: 1, t: "a", by: "b", at: 1, re: [{ t: " ok ", by: "C", at: 2 }, { t: "" }, null] }], 100, 100);
  assert.deepEqual(n[0].re, [{ t: "ok", by: "C", at: 2 }]);
  const many = Array.from({ length: 25 }, (_, i) => ({ t: "r" + i, by: "", at: i }));
  assert.equal(CM.norm([{ id: "cabcd12", x: 1, y: 1, t: "a", re: many }], 100, 100)[0].re.length, 20);
  assert.match(CM.withReplies({ t: "a", re: [{ t: "b", by: "C" }] }), /a\n— C: b/);
});

function tracked(d) {
  const st = storyOf(d);
  st.paras[0].runs = [{ t: "Πρώτη " }, { t: "νέα ", ext: { ins: { by: "Ελένη", at: 5 } } }, { t: "παράγραφος." }];
  st.paras[1].runs = [{ t: "Δεύτερη " }, { t: "παλιά ", ext: { del: { by: "Ελένη", at: 6 } } }, { t: "παράγραφος." }];
  st.paras[2].runs = [{ t: "Τρίτη" }, { t: " και τέλος.", ext: { ins: { by: "Claude", at: 7 } } }];
  d.setup.ext = Object.assign({}, d.setup.ext || {}, { trk: 1 });
  return st;
}

test("E1 changes: read back per story, accept a range, reject the rest", () => {
  const d = book(), st = tracked(d);
  let o = CMD.outline(d);
  const e = o.stories.filter((s) => s.id === st.id)[0];
  assert.deepEqual(e.tracked_changes.map((c) => [c.paragraph, c.kind, c.text, c.by]),
    [[1, "insertion", "νέα ", "Ελένη"], [2, "deletion", "παλιά ", "Ελένη"], [3, "insertion", " και τέλος.", "Claude"]]);
  assert.equal(o.track_changes, true);
  assert.deepEqual([o.review.tracked_changes, o.review.stories_with_changes, o.review.frames_with_changes], [3, 1, 1]);
  const [acc] = steps([{ op: "changes", act: "accept", frame: frameOf(d).id, from_para: 1, to_para: 2 }]);
  assert.equal(CMD.apply(d, acc, { now: 200 }), 2);
  assert.equal(st.m, 200);
  assert.equal(st.paras[0].runs.map((r) => r.t).join(""), "Πρώτη νέα παράγραφος.");
  assert.equal(st.paras[1].runs.map((r) => r.t).join(""), "Δεύτερη παράγραφος.", "an accepted deletion goes");
  assert.ok(!st.paras[0].runs.some((r) => r.ext && r.ext.ins), "the mark is gone");
  const [rej] = steps([{ op: "changes", act: "reject" }]);
  assert.equal(CMD.apply(d, rej, { now: 210 }), 1);
  assert.equal(st.paras[2].runs.map((r) => r.t).join(""), "Τρίτη", "a rejected insertion goes");
  o = CMD.outline(d);
  assert.equal(o.review.tracked_changes, 0);
  assert.equal(CMD.apply(d, rej, { now: 220 }), 0, "nothing left: nothing changes");
  bad([{ op: "changes", from_para: 3, to_para: 2 }], /to_para/);
  // an unknown frame changes nothing (never every story)
  const d2 = book(); tracked(d2);
  const [nf] = steps([{ op: "changes", frame: "it-none" }]);
  assert.equal(CMD.apply(d2, nf, { now: 300 }), 0);
});

test("E1 versions: list and compare answer in the Assistant, restore puts a version back with fresh stamps", () => {
  bad([{ op: "versions", act: "compare" }], /need version/);
  bad([{ op: "versions", act: "list" }, { op: "rename", title: "x" }], /versions goes alone/);
  const then = book(), now = JSON.parse(JSON.stringify(then));
  storyOf(now).paras[1].runs = [{ t: "Άλλη δεύτερη παράγραφος." }];
  now.items.push({ id: "it-new1", t: "rect", pg: now.pages[0].id, x: 1, y: 1, w: 5, h: 5, m: 50, z: 9 });
  now.m = 60;
  const recs = [{ name: "Πριν το εξώφυλλο", at: 2000, by: "claude", st: { pages: 3, words: 5 }, data: JSON.stringify(then) },
    { name: "Αρχικό", at: 1000, by: "", st: { pages: 3, words: 5 } }];
  assert.deepEqual(PRO.versionsList(recs).map((v) => [v.n, v.name, v.by]), [[1, "Πριν το εξώφυλλο", "Claude"], [2, "Αρχικό", "owner"]]);
  assert.equal(PRO.versionPick(recs, "2").name, "Αρχικό");
  assert.equal(PRO.versionPick(recs, "πριν το").name, "Πριν το εξώφυλλο");
  assert.equal(PRO.versionPick(recs, "9"), null);
  const cmp = PRO.versionCompare(then, now);
  assert.equal(cmp.frames.add, 1);
  assert.deepEqual(cmp.paragraphs.map((p) => [p.paragraph, p.change, p.was, p.now]), [[2, "changed", "Δεύτερη παράγραφος.", "Άλλη δεύτερη παράγραφος."]]);
  // preview counts a restore as one change; Layout gives env.vdoc (false = not found)
  const [rs] = steps([{ op: "versions", act: "restore", version: "1" }]);
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(now)), rs, { now: 1 }), 1);
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(now)), rs, { now: 1, vdoc: false }), 0);
  const [ls] = steps([{ op: "versions" }]);
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(now)), ls, { now: 1 }), 0, "list changes nothing");
  const w = JSON.parse(JSON.stringify(now));
  assert.equal(CMD.apply(w, rs, { now: 500, vdoc: then }), 1);
  assert.equal(w.id, now.id);
  assert.equal(storyOf(w).paras[1].runs.map((r) => r.t).join(""), "Δεύτερη παράγραφος.");
  assert.ok(!w.items.some((x) => x.id === "it-new1"), "the frame made after the version goes");
  assert.ok(w.tombs["it-new1"] >= 500, "with a tomb, so it goes on every device");
  assert.ok(storyOf(w).m >= 500, "the changed story gets a fresh stamp, so it syncs");
  assert.ok(w.m >= 500);
});

test("E1 spelling: words with their places, deleted text left out, the document's dictionary", () => {
  const d = book(), st = tracked(d);
  st.paras[0].runs = [{ t: "Λάθοςς λέξη, Λάθοςς." }];
  d.setup.ext.dict = ["λέξη"];
  const WS = {
    tokens: (s) => { const out = []; const re = /[\p{L}]+/gu; let m; while ((m = re.exec(s))) out.push({ w: m[0], s: m.index, e: m.index + m[0].length }); return out; },
    shouldCheck: (w) => w.length > 1, scriptOf: (w) => /[α-ωά-ώ]/i.test(w) ? "el" : "en"
  };
  const words = PRO.spellWords(d, WS);
  assert.equal(words["Λάθοςς"].n, 2);
  assert.deepEqual(words["Λάθοςς"].at[0], { story: st.id, paragraph: 1 });
  assert.ok(!words["παλιά"], "tracked deleted text is not checked");
  assert.deepEqual(PRO.docDict(d), ["λέξη"]);
  const o = CMD.outline(d, null, { spelling: { checked: 3, flagged: 1, words: [{ word: "Λάθοςς" }] } });
  assert.equal(o.spelling.flagged, 1);
});

test("E1 wiring: read_in_app spelling, versions answered at once, restore in Layout, replies on screen, words", () => {
  const core = read("assistant/core.js"), a = read("assistant/assistant.js"), as = read("layout/assist.js"), cm = read("layout/comments.js");
  assert.match(core, /spelling: \{ type: "boolean", description: "Layout: also check the spelling/);
  assert.match(core, /if \(a\.spelling === true && app === "layout"\) r\.spelling = true;/);
  assert.match(a, /if \(n\.spelling && n\.app === "layout"\) \{\n\s+return lySpelling\(doc\)/);
  assert.match(a, /new Worker\("\.\.\/writer\/spell-worker\.js"\)/);
  assert.match(a, /indexedDB\.open\("oros-layout-versions", 1\)/);
  // edit_in_app (card) and Gate both answer list / compare without a change
  assert.equal((a.match(/var vr = lyVersionsRead\(args, apps\);/g) || []).length, 2);
  assert.match(as, /LY\.versions\.save\(LY\.findDoc\(id\), t\("ver\.beforeRestore", \{ name: r\.name \}\), "claude"\)/);
  assert.match(as, /e\.vdoc = vdoc \|\| false;/);
  assert.match(cm, /t\("cm\.reply"\)/);
  const html = read("assistant/index.html");
  ["comments", "track", "versions"].forEach((f) => assert.match(html, new RegExp('<script src="\\.\\./layout/' + f + '\\.js\\?v=')));
  const ly = read("layout/layout.js"), de = read("i18n/de/layout.js");
  ["cm.reply", "cm.replyTitle"].forEach((k) => { assert.equal((ly.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k); assert.ok(de.indexOf('"' + k + '":') > 0, k); });
  assert.ok(CMD.GUIDE.indexOf("\ncomment:") > 0 && CMD.GUIDE.indexOf("\nchanges:") > 0 && CMD.GUIDE.indexOf("\nversions:") > 0);
  assert.equal(typeof TRK.accept, "function");
});
