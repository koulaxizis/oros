// AUTO-GATE (Chris 2026-12-27 «Κάνε το εσύ, σβήσ' τους εσύ»): change_item
// on an Automations rule from app_summary: rename (update title), turn on
// (complete), turn off (reopen), delete; Undo puts it back. A rule whose
// steps act without a tap or send outward is turned on only by the owner.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const E = require("../assistant/edits.js");
require("../assistant/edits4.js");
const C = require("../automations/core.js");

const NOW = 1790000000000;
function ok(args) { const r = E.normArgs(Object.assign({ ref: "r1" }, args)); assert.equal(r.ok, true, r.err); return r; }
function run(data, id, args, now) {
  const ch = ok(args), t = { rule: id };
  const p = E.plan("automations", data, t, ch, now || NOW);
  if (!p.ok) return p;
  const a = E.apply("automations", data, t, ch, now || NOW, p.before);
  assert.equal(a.ok, true, a.err);
  return Object.assign(a, { plan: p });
}
function base() {
  let d = C.empty();
  d = C.put(d, { id: "rkanban01", name: "NULL JSFX: release", on: true, when: { t: "notice", app: "", word: "[NULL JSFX]" },
    do: [{ a: "notify", text: "{text}" }, { a: "card", title: "{text}" }] }, NOW - 9000).data;
  d = C.put(d, { id: "rtodo0001", name: "Release (todo)", on: false, when: { t: "notice", app: "", word: "[NULL JSFX]" },
    do: [{ a: "notify", text: "{text}" }, { a: "todo", items: ["Approve"] }] }, NOW - 8000).data;
  d = C.put(d, { id: "rmove0001", name: "Sort downloads", on: false, when: { t: "event", ev: "bridge.file" },
    do: [{ a: "move", dir: "Downloads", sub: "{kind}" }] }, NOW - 7000).data;
  return JSON.parse(C.serialize(d));
}

test("AUTO-GATE: Automations takes change_item with complete, reopen, update and delete", () => {
  assert.ok(E.LAZY_IDS.includes("automations"));
  assert.equal(E.storageKey("automations"), "oros-automations-data");
  assert.deepEqual(E.actionsFor("automations"), ["complete", "reopen", "update", "delete"]);
  assert.deepEqual(E.editableApps(["automations"]), ["automations"]);
  const src = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
  assert.match(src, /"automations"\];\s+\/\/ AUTO-GATE/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "assistant", "core.js"), "utf8"), /automations \(a rule from app_summary automations: update: title = rename, complete = turn it on/);
});

test("AUTO-GATE: rename, on, off, delete and their undo", () => {
  const d0 = base();
  const ren = run(d0, "rkanban01", { action: "update", title: "DELETE: NULL JSFX: release" });
  assert.equal(C.find(ren.data, "rkanban01").name, "DELETE: NULL JSFX: release");
  assert.equal(C.find(ren.data, "rkanban01")["do"].length, 2);              // steps kept
  const on = run(d0, "rtodo0001", { action: "complete" });
  assert.equal(C.find(on.data, "rtodo0001").on, true);
  assert.equal(run(on.data, "rtodo0001", { action: "complete" }).ok, false); // already on
  const off = run(on.data, "rtodo0001", { action: "reopen" });
  assert.equal(C.find(off.data, "rtodo0001").on, false);
  const del = run(d0, "rkanban01", { action: "delete" });
  assert.equal(C.find(del.data, "rkanban01"), null);
  assert.equal(del.plan.del, true);
  assert.ok(C.normalize(del.data).tombs.rkanban01 >= NOW - 9000);
  // a merge with an older copy keeps it deleted (the tombstone wins)
  assert.equal(C.find(C.merge(del.data, d0), "rkanban01"), null);
  // undo brings the rule back and beats its tombstone, also after a merge
  const u = E.undo("automations", del.data, del.undo, NOW + 10);
  assert.equal(u.ok, true, u.err);
  const back = C.find(C.merge(u.data, del.data), "rkanban01");
  assert.ok(back && back.on === true && back.name === "NULL JSFX: release");
  const u2 = E.undo("automations", on.data, on.undo, NOW + 10);
  assert.equal(C.find(u2.data, "rtodo0001").on, false);
  // undo after another change is refused
  assert.equal(E.undo("automations", off.data, on.undo, NOW + 20).ok, false);
});

test("AUTO-GATE: a rule that moves files or sends outward is turned on only by the owner", () => {
  const d0 = base();
  const r = run(d0, "rmove0001", { action: "complete" });
  assert.equal(r.ok, false);
  assert.match(r.err, /only the owner turns it on/);
  assert.equal(run(d0, "rmove0001", { action: "update", title: "Sort my downloads" }).ok, true);   // renaming is fine
  assert.equal(run(d0, "rmove0001", { action: "update", title: "x".repeat(81) }).ok, false);
  assert.equal(run(d0, "nope", { action: "complete" }).ok, false);
  assert.equal(run(d0, "rkanban01", { action: "update", note: "x" }).ok, false);
});
