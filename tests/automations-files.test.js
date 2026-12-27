// Automations file rules (FILES-1, Chris 2026-12-25): move / copy /
// verify after a new file in a folder orOS Bridge watches, archive on a
// clock, carried out by Bridge 0.19.0 with no tap; the seven ready-made
// file rules (off), the folder names that work on every computer, the
// shell's queue and the Moves list with Undo.
// Run: node --test tests/automations-files.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../automations/core.js");
const B = require("../automations/bridge.js");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const rule = (when, acts) => C.cleanRule({ id: "r1", name: "R", on: true, when, do: acts });
const ev = (e, extra) => Object.assign({ t: "event", ev: e }, extra || {});

test("move, verify and archive are steps; move and verify only after a new file, archive only on a clock", () => {
  ["move", "verify", "archive"].forEach((a) => { assert.ok(C.ACTIONS.includes(a)); assert.ok(C.TIDY[a]); });
  assert.ok(C.FILE_ACTS.move && C.FILE_ACTS.verify && !C.FILE_ACTS.archive);
  const r = rule(ev("bridge.file"), [{ a: "move", dir: "", sub: "{kind}" }, { a: "verify" }, { a: "archive", dir: "Downloads", days: 90 }]);
  assert.deepEqual(r.do.map((x) => x.a), ["move", "verify"], "archive is dropped from an event rule");
  const day = rule({ t: "day", at: "03:30", wd: [] }, [{ a: "archive", dir: "Downloads", days: 90 }, { a: "move", dir: "x", sub: "y" }]);
  assert.deepEqual(day.do.map((x) => x.a), ["archive"], "move needs a file");
  assert.equal(rule(ev("todo.done"), [{ a: "move", dir: "", sub: "a" }]), null);
});

test("a move step is cleaned: folder, folder below, copy, kinds, words, top, language", () => {
  const m = C.cleanAction({ a: "move", dir: " C:\\Users\\k\\Documents ", sub: "\\Invoices\\{yyyy}-{mm}\\", copy: true,
    kinds: ["doc", "doc", "nope", "img"], words: ["  invoice ", "", "receipt", "invoice"], top: true, lang: "el", extra: 1 });
  assert.deepEqual(m, { a: "move", dir: "C:\\Users\\k\\Documents", sub: "Invoices/{yyyy}-{mm}", copy: true,
    kinds: ["doc", "img"], words: ["invoice", "receipt"], top: true, lang: "el" });
  assert.equal(C.cleanAction({ a: "move", dir: "", sub: "" }), null, "into the folder it is in: nothing to do");
  for (const sub of ["../x", "a/../../b", ".hidden", "a:b", "a/b/c/d/e", "x*", "trailing.", "con\u0001"])
    assert.equal(C.cleanAction({ a: "move", dir: "D", sub }), null, sub);
  assert.deepEqual(C.cleanAction({ a: "move", dir: "D", kinds: C.KINDS }), { a: "move", dir: "D" }, "every kind = no filter");
  assert.equal(C.cleanAction({ a: "move", dir: "D", words: new Array(30).fill(0).map((_, i) => "w" + i) }).words.length, 12);
  assert.equal(C.cleanAction({ a: "move", dir: "D", copy: "yes" }).copy, undefined);
});

test("an archive step is cleaned: days in range, its own folder, one level down", () => {
  assert.deepEqual(C.cleanAction({ a: "archive", dir: "Downloads|Λήψεις" }), { a: "archive", dir: "Downloads|Λήψεις", days: 90, sub: "{archive}/{yyyy}" });
  const a = C.cleanAction({ a: "archive", dir: "D", days: 3, depth: 1, from: "Docs", sub: "{archive}/{yyyy}/{from}" });
  assert.equal(a.days, 90, "under 7 days falls back to 90");
  assert.deepEqual([a.depth, a.from, a.sub], [1, "Docs", "{archive}/{yyyy}/{from}"]);
  assert.equal(C.cleanAction({ a: "archive", dir: "" }), null);
  assert.equal(C.cleanAction({ a: "archive", dir: "D", sub: "" }), null, "an archive needs a folder of its own");
  assert.equal(C.cleanAction({ a: "archive", dir: "D", from: "../x" }), null);
});

test("kinds come from the name, filters pick files, the folder below is filled in", () => {
  assert.deepEqual(["a.PDF", "b.jpeg", "c.flac", "d.mkv", "e.7z", "f.exe", "g", "h.xyz"].map(C.kindOf),
    ["doc", "img", "audio", "video", "zip", "app", "other", "other"]);
  const m = C.cleanAction({ a: "move", dir: "", sub: "{kind}", kinds: ["doc"], words: ["τιμολόγιο"], top: true });
  assert.ok(C.fits(m, { name: "Τιμολογιο 12.pdf", sub: "" }), "accents and case do not matter");
  assert.ok(!C.fits(m, { name: "Τιμολόγιο.pdf", sub: "2026" }), "top: not from a folder below");
  assert.ok(!C.fits(m, { name: "photo.jpg", sub: "" }));
  assert.ok(!C.fits(m, { name: "notes.pdf", sub: "" }));
  const t = Date.UTC(2026, 11, 3, 12);
  assert.equal(C.destSub({ sub: "{kind}" }, { name: "x.pdf", mtime: t }, 0), "Documents");
  assert.equal(C.destSub({ sub: "{kind}", lang: "el" }, { name: "x.png", mtime: t }, 0), "Εικόνες");
  assert.equal(C.destSub({ sub: "{invoices}/{yyyy}-{mm}", lang: "el" }, { name: "x.pdf", mtime: t }, 0), "Τιμολόγια/2026-12");
  assert.equal(C.destSub({ sub: "{archive}/{yyyy}/{from}" }, { name: "x", mtime: t, sub: "Documents" }, 0), "Archive/2026/Documents");
  assert.equal(C.destSub({ sub: "{archive}/{yyyy}/{from}" }, { name: "x", mtime: t, sub: "" }, 0), "Archive/2026", "an empty {from} leaves no empty folder");
  assert.equal(C.destSub({ sub: "{yyyy}" }, { name: "x" }, t), "2026", "no file time: now");
});

test("folder names find the watched folder on every computer; a path must be a watched folder", () => {
  const win = ["C:\\Users\\k\\Downloads", "C:\\Users\\k\\Documents", "C:\\Users\\k\\Music"];
  const lin = ["/home/oros/Λήψεις", "/home/oros/Έγγραφα"];
  assert.equal(C.pickDir("Documents|Έγγραφα", win, "T"), "C:\\Users\\k\\Documents");
  assert.equal(C.pickDir("Documents|Έγγραφα", lin, "T"), "/home/oros/Έγγραφα");
  assert.equal(C.pickDir("documents|εγγραφα", lin, "T"), "/home/oros/Έγγραφα", "case and accents ignored");
  assert.equal(C.pickDir("Videos", win, "T"), "", "not watched here");
  assert.equal(C.pickDir("", win, "C:\\Users\\k\\Downloads"), "C:\\Users\\k\\Downloads", "empty = the folder the file is in");
  assert.equal(C.pickDir("c:/users/k/music/", win, ""), "C:\\Users\\k\\Music");
  assert.equal(C.pickDir("C:\\Elsewhere", win, ""), "", "a path that is not watched is refused here too");
  // when.dir with names: a folder on the way has one of them (DIR-1 paths unchanged)
  assert.ok(C.inDir("C:\\Users\\k\\Downloads", "Downloads|Λήψεις"));
  assert.ok(C.inDir("/home/oros/Λήψεις/2026", "Downloads|Λήψεις"));
  assert.ok(!C.inDir("/home/oros/Downloads stuff", "Downloads|Λήψεις"));
  assert.ok(C.inDir("C:/Users/k/Documents/Τιμολόγια/2026", "C:\\Users\\k\\Documents\\Τιμολόγια"));
  assert.ok(!C.inDir("C:/Users/k/Documents", "C:\\Users\\k\\Documents\\Τιμολόγια"));
  const r = rule(ev("bridge.pdf", { dir: "Downloads|Λήψεις" }), [{ a: "move", dir: "", sub: "x" }]);
  const sig = (dir) => ({ kind: "event", name: "bridge.pdf", key: "bridge:0123456789abcdef", text: "a.pdf", dir });
  assert.ok(C.matches(r, sig("D:\\Λήψεις"), Date.now()));
  assert.equal(C.matches(r, sig("D:\\Docs"), Date.now()), null);
});

test("order of a file's steps: checks, copies, moves with filters, plain moves; quiet rules post no notice", () => {
  const steps = [{ a: "move", sub: "x" }, { a: "move", sub: "y", words: ["a"] }, { a: "move", sub: "z", copy: true }, { a: "verify" }];
  assert.deepEqual(steps.map(C.tidyRank), [3, 2, 1, 0]);
  const q = rule(ev("bridge.file"), [{ a: "move", dir: "", sub: "{kind}" }, { a: "sound" }]);
  assert.ok(C.quiet(q));
  assert.deepEqual(C.pending(q), [], "nothing waits for a tap (AUTO-2 exception, FILES-1)");
  assert.equal(C.call(q.do[0], Date.now(), "en"), null);
  const loud = rule(ev("bridge.file"), [{ a: "notify", text: "{text}" }, { a: "move", dir: "", sub: "a" }]);
  assert.ok(!C.quiet(loud));
  assert.match(C.notice(loud, Date.now(), "en").body, /move the file to the same folder\/a/);
  assert.match(C.notice(loud, Date.now(), "el").body, /μετακίνηση του αρχείου σε: ίδιος φάκελος\/a/);
});

test("the seven ready-made file rules: valid in EN and EL, off, folder names in the person's language", () => {
  const ids = ["sort-downloads", "sort-desktop", "receipts", "archive-old", "checksum", "screenshots", "renders"];
  ["en", "el"].forEach((l) => {
    const tps = C.templates(l).filter((t) => t.files);
    assert.deepEqual(tps.map((t) => t.id), ids, l);
    tps.forEach((t) => {
      assert.equal(t.rule.on, false, t.id + " starts off");
      const r = C.put(C.empty(), t.rule, Date.now()).rule;
      assert.ok(r, t.id + " " + l + " is a valid rule");
      assert.ok(C.quiet(r), t.id + " needs no tap");
      assert.ok(C.STRINGS[l]["tpl." + t.id], l + " tpl." + t.id);
      r.do.forEach((a) => { if (a.a !== "verify") assert.equal(a.lang, l === "el" ? "el" : undefined, t.id); });
    });
  });
  assert.equal(C.templates("en").find((t) => t.id === "scan-in").rule.on, true, "other ready-made rules unchanged");
  const rc = C.fromTemplate("receipts", "el");
  assert.ok(rc.do[0].words.includes("τιμολόγιο") && rc.do[0].words.includes("invoice"));
  const r = C.cleanRule(Object.assign({ id: "x" }, rc));
  assert.ok(C.fits(r.do[0], { name: "Απόδειξη ΔΕΗ.pdf", sub: "" }));
  assert.equal(C.destSub(r.do[0], { name: "a.pdf", mtime: Date.UTC(2026, 11, 3, 12) }, 0), "Τιμολόγια/2026-12");
});

test("every new word is in EN and EL", () => {
  const keys = ["act.move", "act.copy", "act.verify", "act.archive", "dir.invoices", "dir.archive", "dir.renders", "dir.same",
    "file.moveErr", "file.pick", "file.limit", "file.sumOk", "file.sumBad", "file.sumNo", "ph.kind", "ph.yyyy"]
    .concat(C.KINDS.map((k) => "kind." + k));
  keys.forEach((k) => ["en", "el"].forEach((l) => assert.ok(C.STRINGS[l][k], l + " " + k)));
  const app = read("automations/app.js");
  ["a.move", "a.verify", "a.archive", "x.mvHint", "x.arHint", "x.vfHint", "mv.title", "mv.undo", "mv.why.changed", "log.moved", "log.pick", "tpl.files", "err.archive"]
    .forEach((k) => assert.equal((app.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k + " in EN and EL"));
  ["help.en.txt", "help.el.txt"].forEach((h) => {
    const t = read("automations/" + h);
    assert.match(t, /\.sha256/);
    assert.match(t, /Downloads\|Λήψεις/);
  });
});

test("the bridge client: a file report keeps its time, file rules need Bridge 0.19 (hello.files)", () => {
  const f = B.cleanFile({ key: "0123456789abcdef", name: "a.pdf", kind: "pdf", size: 3, folder: "/d", sub: "x", mtime: 1700000000123.4 });
  assert.equal(f.mtime, 1700000000123);
  assert.equal(B.cleanFile({ key: "0123456789abcdef", name: "a.pdf", mtime: -5 }).mtime, 0);
  const src = read("automations/bridge.js");
  ["fileMove", "fileMoves", "fileUndo", "fileList", "fileCheck"].forEach((op) => assert.ok(src.includes('"' + op + '"'), op));
  assert.match(src, /hello\.files === true/);
  assert.match(src, /e\.wait = Math\.min\(60000, j\.wait\)/, "the cap's wait reaches the queue");
});

test("the shell runs file steps by itself on this computer, waits out the cap, and never deletes", () => {
  const host = read("automations/host.js");
  assert.match(host, /tidyJobs\(rule, rk, ref\)/, "a bridge run queues its file steps");
  assert.match(host, /if \(C\.quiet\(rule\)\)/);
  assert.match(host, /c === "limit"\) \{ again\(job, e\.wait\)/);
  assert.match(host, /spent\[job\.f\.key\]/, "a file moved by one rule is not moved again by the next");
  assert.ok(!/fileDelete|unlink|op: "fileRemove"/.test(host + read("automations/bridge.js")), "no delete anywhere");
  const html = read("automations/index.html");
  assert.match(html, /id="pc-moves"/);
  assert.match(html, /<datalist id="dir-list">/);
});

test("Gate's propose_rule can write file rules (FILES-1)", () => {
  global.OrosAutomationsCore = require("../automations/core.js");
  const A = require("../assistant/core.js");
  const m = A.normRule({ name: "Λήψεις ανά είδος", when: { type: "event", event: "bridge.file", folder: "Downloads|Λήψεις" },
    steps: [{ "do": "move", subfolder: "{kind}", kinds: ["doc", "img", "nope"], words: ["invoice"], top_only: true }, { "do": "verify" }] });
  assert.ok(m.ok, m.err);
  assert.equal(m.rule.on, false);
  assert.deepEqual(m.rule["do"][0], { a: "move", dir: "", sub: "{kind}", kinds: ["doc", "img"], words: ["invoice"], top: true, lang: "el" });
  assert.deepEqual(m.rule["do"][1], { a: "verify" });
  const c = A.normRule({ name: "Copy renders", when: { type: "event", event: "bridge.file", folder: "Renders" },
    steps: [{ "do": "move", folder: "Music", subfolder: "{renders}", copy: true }] });
  assert.ok(c.ok, c.err);
  assert.equal(c.rule["do"][0].copy, true);
  // a move needs a bridge event; archive needs a clock; a move nowhere is refused
  assert.equal(A.normRule({ name: "x", when: { type: "day", at: "03:30" }, steps: [{ "do": "move", folder: "A", subfolder: "B" }] }).ok, false);
  assert.match(A.normRule({ name: "x", when: { type: "event", event: "bridge.file" }, steps: [{ "do": "archive", folder: "Downloads" }] }).err, /timed rule/);
  assert.equal(A.normRule({ name: "x", when: { type: "event", event: "bridge.file" }, steps: [{ "do": "move" }] }).ok, false);
  assert.equal(A.normRule({ name: "x", when: { type: "event", event: "bridge.file" }, steps: [{ "do": "move", subfolder: "../up" }] }).ok, false);
  const ar = A.normRule({ name: "Archive", when: { type: "day", at: "03:30" }, steps: [{ "do": "archive", folder: "Downloads|Λήψεις", days: 2 }] });
  assert.ok(ar.ok, ar.err);
  assert.deepEqual(ar.rule["do"][0], { a: "archive", dir: "Downloads|Λήψεις", days: 90, sub: "{archive}/{yyyy}" });
});
