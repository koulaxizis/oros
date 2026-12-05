// orOS Base: a base made from an older template gets the template's new
// fields (BREACH-2, Chris 2026-11-30 «Ναι, αυτόματα»; base/core.js
// upgradeTables, base/app.js TPL_UPGRADES).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../base/core.js");

const EN = { "t.ropaInc": "Breaches (Art. 33(5))", "f.title": "Title", "rf.found": "Found on", "rf.what": "What happened", "rf.toDpa": "Reported to the authority (72 h)",
  "rf.actions": "What was done", "rf.area": "Area", "rf.occurred": "When it happened", "rf.why": "Why not reported, or why late",
  "rf.evidence": "Evidence (where it is kept)", "rf.lessons": "What changes so it does not happen again", "rf.closed": "Closed on" };
const EL = { "t.ropaInc": "Περιστατικά (άρθ. 33(5))", "f.title": "Τίτλος", "rf.found": "Βρέθηκε στις", "rf.what": "Τι έγινε", "rf.toDpa": "Αναφέρθηκε στην Αρχή (72 ώρες)",
  "rf.actions": "Τι έγινε για αντιμετώπιση", "rf.area": "Τομέας", "rf.occurred": "Πότε συνέβη", "rf.why": "Γιατί δεν γνωστοποιήθηκε ή γιατί αργά",
  "rf.evidence": "Τεκμήρια (πού φυλάσσονται)", "rf.lessons": "Τι αλλάζει για να μην ξαναγίνει", "rf.closed": "Έκλεισε στις" };
const PLAN = {
  table: "t.ropaInc", sig: ["rf.found", "rf.what", "rf.toDpa", "rf.actions"],
  add: [["rf.area", "select", { ch: [] }], ["rf.occurred", "text"], ["rf.why", "long"], ["rf.evidence", "text"], ["rf.lessons", "long"], ["rf.closed", "date"]],
  opt: { "rf.found": { time: true } }
};

// the Breaches table as the template made it before 9.65.02
function oldBase(S, tid) {
  let d = C.addBase(C.empty(), "Records of processing (GDPR)", 100, "b1");
  d = C.addTable(d, "b1", S["t.ropaInc"], 110, { field: S["f.title"], grid: "Grid", cards: "Cards" }, { t: tid, f: "ftitle", v1: "v1", v2: "v2" });
  d = C.addField(d, tid, S["rf.found"], "date", {}, 120, "ffound");
  d = C.addField(d, tid, S["rf.what"], "long", {}, 121, "fwhat");
  d = C.addField(d, tid, S["rf.toDpa"], "check", {}, 122, "fdpa");
  d = C.addField(d, tid, S["rf.actions"], "long", {}, 123, "fact");
  d = C.addRecord(d, tid, { ftitle: "Άσκηση 2027", ffound: "2027-01-15", fwhat: "paper exercise" }, 200, "r1").data;
  return d;
}
const fieldsOf = (d, tid) => d.fields.filter((f) => f.tb === tid).sort((a, b) => a.ord - b.ord);

test("an old Breaches table gets the six fields in its own language, and Found on a time", () => {
  const d = oldBase(EL, "tinc");
  const up = C.upgradeTables(d, { en: EN, el: EL }, PLAN, 1000);
  const fs2 = fieldsOf(up, "tinc");
  assert.deepEqual(fs2.slice(5).map((f) => f.name), ["Τομέας", "Πότε συνέβη", "Γιατί δεν γνωστοποιήθηκε ή γιατί αργά", "Τεκμήρια (πού φυλάσσονται)", "Τι αλλάζει για να μην ξαναγίνει", "Έκλεισε στις"]);
  assert.deepEqual(fs2.slice(5).map((f) => f.type), ["select", "text", "long", "text", "long", "date"]);
  assert.equal(fs2.find((f) => f.id === "ffound").opt.time, true);
  // the record and the person's fields stay as they were
  assert.deepEqual(up.recs, d.recs);
  assert.deepEqual(fs2.slice(0, 5).map((f) => [f.id, f.name, f.type]), fieldsOf(d, "tinc").map((f) => [f.id, f.name, f.type]));
});

test("two devices write the same rows; running again changes nothing", () => {
  const a = C.upgradeTables(oldBase(EN, "tinc"), { en: EN, el: EL }, PLAN, 1000);
  const b = C.upgradeTables(oldBase(EN, "tinc"), { en: EN, el: EL }, PLAN, 2000);
  assert.deepEqual(a.fields.map((f) => f.id).sort(), b.fields.map((f) => f.id).sort());
  assert.equal(C.tplFid("tinc", "rf.why"), C.tplFid("tinc", "rf.why"));
  assert.notEqual(C.tplFid("tinc", "rf.why"), C.tplFid("tother", "rf.why"));
  assert.match(C.tplFid("tinc", "rf.why"), /^f[0-9a-z]{7}$/);
  const merged = C.merge(a, b);
  assert.equal(fieldsOf(merged, "tinc").length, 11);
  assert.equal(C.serialize(C.upgradeTables(a, { en: EN, el: EL }, PLAN, 3000)), C.serialize(a));
});

test("a field the person deleted, renamed or already made is not added again", () => {
  let d = C.upgradeTables(oldBase(EN, "tinc"), { en: EN }, PLAN, 1000);
  const why = C.tplFid("tinc", "rf.why"), ev = C.tplFid("tinc", "rf.evidence");
  d = C.remove(d, why, 1100);
  d = C.putRow(d, "fields", Object.assign({}, d.fields.find((f) => f.id === ev), { name: "Proof" }), 1200);
  const again = C.upgradeTables(d, { en: EN }, PLAN, 1300);
  assert.equal(again.fields.some((f) => f.id === why), false);
  assert.equal(again.fields.filter((f) => f.tb === "tinc" && /Evidence|Proof/.test(f.name)).length, 1);
  // a table where the person made "Closed on" by hand keeps only theirs
  let own = oldBase(EN, "t2");
  own = C.addField(own, "t2", "closed on", "date", {}, 130, "fmine");
  const up = C.upgradeTables(own, { en: EN }, PLAN, 1000);
  assert.equal(up.fields.filter((f) => f.tb === "t2" && C.fold(f.name) === "closed on").length, 1);
});

test("other tables, and a table that only shares the name, are left alone", () => {
  let d = C.addBase(C.empty(), "Mine", 100, "b1");
  d = C.addTable(d, "b1", "Breaches (Art. 33(5))", 110, { field: "Title", grid: "Grid", cards: "Cards" }, { t: "tx", f: "fx", v1: "v1", v2: "v2" });
  d = C.addTable(d, "b1", "Books", 111, { field: "Name", grid: "Grid", cards: "Cards" }, { t: "ty", f: "fy", v1: "v3", v2: "v4" });
  assert.equal(C.serialize(C.upgradeTables(d, { en: EN, el: EL }, PLAN, 1000)), C.serialize(d));
});

test("the app runs the plan on start and after a pull, with the template's own keys", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "base", "app.js"), "utf8");
  assert.match(src, /load\(\);\s*\n\s*upgradeOld\(\);/);
  assert.match(src, /noteFiles\(\);\s*\n\s*upgradeOld\(\);/);
  const plan = src.slice(src.indexOf("var TPL_UPGRADES"), src.indexOf("function upgradeOld"));
  // every key the plan adds is a field of the ROPA template's Breaches table
  const tpl = src.slice(src.indexOf("{ name: t(\"t.ropaInc\"), fields: ["), src.indexOf("{ name: t(\"t.ropaReq\")"));
  for (const k of ["rf.area", "rf.occurred", "rf.why", "rf.evidence", "rf.lessons", "rf.closed", "rf.found", "rf.what", "rf.toDpa", "rf.actions"]) {
    assert.ok(plan.includes('"' + k + '"'), k + " in the plan");
    assert.ok(tpl.includes('"' + k + '"'), k + " in the template");
  }
});
