// AS-LOCAL-CTX (2026-11-29): a model on the user's computer gets a
// request it can read whole: the tools of the apps the conversation
// names (else the everyday ones), trimmed to those apps. Chris's report:
// Ollama on a processor read 2,050 of 60,117 tokens and answered nothing.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const APPS = ["kanban", "todo", "notes", "calendar", "budget", "contacts", "crm", "library", "files", "bookmarks"]
  .map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));
const MSG = "Στο Kanban \"Βιβλία\", βάλε όλες τις κάρτες της στήλης \"Επικοινωνία\" στο label \"Εντυπο\".";

test("localctx: the apps a message names, by id, name or a Greek word", () => {
  assert.deepEqual(C.localFocus([MSG], APPS), ["kanban"]);
  assert.deepEqual(C.localFocus(["Τι έχω στο ημερολόγιο αύριο;"], APPS), ["calendar"]);
  assert.deepEqual(C.localFocus(["Πρόσθεσε στα to-do ένα πακέτο"], APPS), ["todo"]);
  assert.deepEqual(C.localFocus(["πόσα ΈΞΟΔΑ είχα;"], APPS), ["budget"]);
  // a word inside another word is not a name
  assert.deepEqual(C.localFocus(["superkanbanx"], APPS), []);
  // nothing named: the everyday apps the user lets it read
  assert.deepEqual(C.localApps(["γεια σου"], APPS), ["kanban", "todo", "notes", "calendar", "budget", "contacts"]);
  assert.deepEqual(C.localApps(["γεια σου"], [{ id: "crm", name: "CRM" }]), []);
});

function full() {
  return C.toolsFor({ data: true, summary: true, changes: true, creates: ["kanban", "todo", "contacts", "crm", "calendar"],
    history: true, calc: true, kbCols: true });
}

test("localctx: change_item, create_items and app_summary keep only the named apps", () => {
  const lean = C.leanTools(full(), ["kanban"]);
  const ch = lean.find((t) => t.name === "change_item");
  assert.match(ch.description, /Apps and actions: kanban \(/);
  assert.doesNotMatch(ch.description, /contacts \(update/);
  assert.match(ch.description, /Never guess a ref\.$/);
  const p = ch.params.properties;
  ["ref", "refs", "action", "title", "date", "labels", "column", "board", "changes"].forEach((k) => assert.ok(p[k], k));
  ["old_phone", "tax_id", "front", "playlist"].forEach((k) => assert.equal(p[k], undefined, k));
  assert.equal(p.changes.items.properties.front, undefined);
  const cr = lean.find((t) => t.name === "create_items");
  assert.deepEqual(cr.params.properties.app.enum, ["kanban"]);
  assert.equal(cr.params.properties.items.items.properties.emails, undefined);
  assert.ok(cr.params.properties.items.items.properties.column);
  const sm = lean.find((t) => t.name === "app_summary");
  assert.match(sm.description, /kanban \(EVERY board/);
  assert.doesNotMatch(sm.description, /budget \(income/);
  assert.doesNotMatch(sm.description, /\bcalendar also lists/);
  assert.ok(sm.params.properties.board);
  assert.equal(sm.params.properties.notebook, undefined);
  // fonts only for Layout
  const withFonts = C.toolsFor({ data: true, fonts: true });
  assert.ok(!C.leanTools(withFonts, ["kanban"]).some((t) => t.name === "list_fonts"));
  assert.ok(C.leanTools(withFonts, ["layout"]).some((t) => t.name === "list_fonts"));
  // the full tools are untouched
  assert.match(full().find((t) => t.name === "change_item").description, /contacts \(update/);
});

test("localctx: the lean request is a fraction of the full one", () => {
  const big = C.estTokens(full()), small = C.estTokens(C.leanTools(full(), ["kanban"]));
  assert.ok(small < big / 3, small + " vs " + big);
  assert.ok(small < 9000, String(small));
});

test("localctx: a cut request is told apart", () => {
  assert.equal(C.localCut(60117, 2050), true);
  assert.equal(C.localCut(9000, 8800), false);
  assert.equal(C.localCut(9000, 0), false);   // the server said nothing
});

test("localctx: Ollama is asked how much it read", () => {
  const m = [{ r: "user", text: "hi" }];
  const o = C.buildRequest("local", { base: "http://localhost:11434/v1", model: "qwen3:8b" }, m, {});
  assert.deepEqual(o.body.stream_options, { include_usage: true });
  const lm = C.buildRequest("local", { base: "http://localhost:1234/v1", model: "x" }, m, {});
  assert.equal(lm.body.stream_options, undefined);
});

test("localctx: the Assistant sends a local model the lean tools and says when it read too little", () => {
  const src = read("assistant/assistant.js");
  assert.match(src, /var lean = !builtin && !!C\.PROVIDERS\[pid\] && !!C\.PROVIDERS\[pid\]\.local;/);
  assert.match(src, /if \(lean\) tools = C\.leanTools\(tools, focus\);/);
  assert.match(src, /C\.localCut\(sent, res\.usage && res\.usage\.i\)\) note\("err", t\("note\.localCut"/);
  assert.match(src, /note\("err", t\("note\.localEmpty"\)\)/);
  ["note.localCut", "note.localEmpty"].forEach((k) => {
    assert.equal(src.split('"' + k + '"').length - 1, 3, k + " in EN and EL (plus the use)");
    assert.ok(read("i18n/de/assistant.js").includes('"' + k + '"'), k + " in DE");
  });
});

test("localctx: Greek actions go to the model for actions, with or without accents", () => {
  ["Βάλε τις κάρτες στο label Εντυπο", "βαλε τις καρτες στο label", "ΠΡΟΣΘΕΣΕ γάλα", "αλλαξε την ημερομηνια",
   "Μετέφερε την κάρτα στη στήλη Τέλος", "διέγραψε το ραντεβού", "ολοκληρωσε την εργασια", "Αρχειοθέτησε τον πίνακα"]
    .forEach((x) => assert.equal(C.needsTools(x), true, x));
  ["Τι έχω αύριο;", "πες μου ένα ανέκδοτο", "Ποιες κάρτες έχει η στήλη Επικοινωνία;"]
    .forEach((x) => assert.equal(C.needsTools(x), false, x));
});

test("localctx: a follow-up to the model for actions stays with it", () => {
  const src = read("assistant/assistant.js");
  assert.match(src, /prev = !!c\.msgs\[j\]\.tools \|\| \(tmAnswered\(c\.msgs\[j\]\) && C\.needsTools\(askedBefore\(c, j\)\)\)/);
  assert.match(src, /return !!\(pc\.nt && pc\.tm && m\.model === pc\.tm && m\.prov === pid\);/);
});
