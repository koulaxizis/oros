// TS-DEL (Gate gap glarolykoi-20261207-tsdel, Chris 2026-12-07):
// change_item delete for a Timesheet entry, as Timesheet's own Delete
// (a tombstone with a newer stamp), refused while the entry is on an
// invoice, undoable while nobody changed it since; by refs too. Gate
// sends it through the owner's Delete question (relay isDeletion,
// device delCount), so a queued one waits for their yes.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const E = require("../assistant/edits.js");
require("../assistant/edits2.js");
const TS = require("../timesheet/core.js");

const NOW = 1790000000000;
const T0 = NOW - 5 * 86400000;
const clone = (x) => JSON.parse(JSON.stringify(x));
const J = (x) => JSON.stringify(x);
const src = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
function tsData() {
  const s = new Date(2026, 10, 16, 8, 0).getTime();
  return TS.normalize({ ver: 1, clients: [], projects: [{ id: "proj01", name: "Wave", client: "", color: 0, rate: 0, bill: 1, arch: 0, m: T0 }],
    entries: [{ id: "dup0001", p: "proj01", desc: "ΔΙΠΛΟ (σβήσε) — Wave Νιάρχος 1/2", s: s, e: s + 4 * 3600000, billed: 0, m: T0 },
              { id: "dup0002", p: "proj01", desc: "ΔΙΠΛΟ (σβήσε) — Wave Νιάρχος 2/2", s: s + 86400000, e: s + 86400000 + 3600000, billed: 0, m: T0 },
              { id: "real001", p: "proj01", desc: "Wave — Ηχοληψία, Νιάρχος", s: s, e: s + 17.5 * 3600000, billed: 1, iv: "inv0153", m: T0 }], prefs: {}, pm: 0 });
}
function run(data, entry, now) {
  const ch = E.normArgs({ ref: "r1", action: "delete" });
  assert.equal(ch.ok, true, ch.err);
  const p = E.plan("timesheet", data, { entry: entry }, ch, now || NOW);
  if (!p.ok) return p;
  const a = E.apply("timesheet", data, { entry: entry }, ch, now || NOW, p.before);
  assert.equal(a.ok, true, a.err);
  return Object.assign(a, { plan: p });
}

test("timesheet takes delete: a tombstone as the app's own Delete, canonical, shown as a deletion", () => {
  assert.ok(E.actionsFor("timesheet").includes("delete"));
  const d = tsData(), r = run(d, "dup0001");
  assert.equal(r.plan.del, true);
  const x = r.data.entries.find((e) => e.id === "dup0001");
  assert.deepEqual(x, { id: "dup0001", m: NOW, del: 1 });
  assert.equal(J(TS.normalize(clone(r.data))), J(r.data), "what the app's merge makes of it: nothing to rewrite");
  assert.equal(r.data.entries.find((e) => e.id === "dup0002").desc, "ΔΙΠΛΟ (σβήσε) — Wave Νιάρχος 2/2", "the others stay");
  // The tombstone wins a merge with an older copy that still has the entry.
  const merged = TS.mergeTimesheet(d, r.data);
  assert.equal(merged.entries.find((e) => e.id === "dup0001").del, 1);
  assert.match(run(r.data, "dup0001").err, /no longer in Timesheet/);
});

test("an entry on an invoice is refused until its invoice is cleared", () => {
  const d = tsData();
  const r = run(d, "real001");
  assert.equal(r.ok, false);
  assert.match(r.err, /billed on an invoice/);
  const ch = E.normArgs({ ref: "r1", action: "update", invoice: "" });
  const c = E.apply("timesheet", d, { entry: "real001" }, ch, NOW, null);
  assert.equal(c.ok, true, c.err);
  const r2 = run(c.data, "real001", NOW + 5);
  assert.equal(r2.ok, true, r2.err);
});

test("Undo brings the entry back with a newer stamp, only while the tombstone is untouched", () => {
  const d = tsData(), r = run(d, "dup0002");
  const u = E.undo("timesheet", r.data, r.undo, NOW + 10);
  assert.equal(u.ok, true, u.err);
  const x = u.data.entries.find((e) => e.id === "dup0002");
  assert.equal(x.desc, "ΔΙΠΛΟ (σβήσε) — Wave Νιάρχος 2/2");
  assert.equal(x.m, NOW + 10);
  assert.equal(TS.mergeTimesheet(r.data, u.data).entries.find((e) => e.id === "dup0002").del, undefined, "back wins over the tombstone");
  assert.equal(J(TS.normalize(clone(u.data))), J(u.data));
  assert.match(E.undo("timesheet", u.data, r.undo, NOW + 20).err, /back already/);
  // Changed since (another device deleted it again later): nothing undone.
  const other = clone(r.data);
  other.entries.find((e) => e.id === "dup0002").m = NOW + 50;
  assert.match(E.undo("timesheet", other, r.undo, NOW + 60).err, /changed since/);
  // The ordinary update undo still works.
  const ch = E.normArgs({ ref: "r1", action: "update", title: "x" });
  const a = E.apply("timesheet", d, { entry: "dup0001" }, ch, NOW, null);
  assert.equal(E.undo("timesheet", a.data, a.undo, NOW + 1).ok, true);
});

test("both duplicates in one call (refs), one card, one question on Gate", () => {
  const a = src("assistant/assistant.js"), c = src("assistant/core.js"), g = src("gate/gate.js"), rl = src("relay/gate.js");
  assert.match(a, /MANY_DEL_APPS = \{[^}]*timesheet: 1/);
  assert.match(c, /delete: several items of one app at once \(Kanban, To-Do, Calendar, Notes, Bookmarks, Contacts, Timesheet;/);
  assert.match(c, /timesheet \(an entry,[^·]*delete: refused while it is on an invoice/);
  // Gate: a change_item delete is a deletion (asked on the device, queued while closed).
  assert.match(rl, /name === "change_item" && \(o\.action === "delete"/);
  assert.match(g, /if \(a\.action !== "delete"\) return 0;/);
  let d = tsData();
  ["dup0001", "dup0002"].forEach((id) => { d = run(d, id).data; });
  assert.equal(d.entries.filter((e) => e.del).length, 2);
});
