// orOS Gate NL-GROUPS (Γλαρόλυκοι inbox gl-20261214-newsletter-groups):
// newsletter_groups reads Newsletter's recipient groups (segments) with
// counts only, makes or changes them by name (all or none), refuses a
// group a scheduled issue uses, undoes while unchanged since; the relay
// offers it, answers the read from the copy with orOS closed and queues
// changes; the Assistant has the same tool (GATE-PAR).
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const G = require("../gate/gate.js");
const C = require("../newsletter/core.js");
const A = require("../assistant/core.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
let n = 0;
const newId = (pre) => pre + "t" + (++n).toString(36).padStart(6, "0");
const sub = (id, tags, extra) => Object.assign({ id, m: 1, list: "lst1", email: id + "@example.org", tags, at: 1, conf: 2 }, extra || {});
function data(more) {
  return C.normalize(Object.assign({
    lists: [{ id: "lst1", m: 1, name: "Γλαρόλυκοι", salt: "abcdefghijk" }],
    subs: [sub("sa1", ["Πελάτες"]), sub("sa2", ["Πελάτες", "Τύπος"]), sub("sa3", ["Ομάδα"]), sub("sa4", ["Τύπος"], { off: 5 })]
  }, more || {}));
}

test("reading: lists, groups and tags with active counts, never an address", () => {
  const d = data({ segs: [{ id: "gold1", m: 1, list: "lst1", name: "Πελάτες", tags: ["Πελάτες"], match: "any", lang: "" }] });
  const r = G.nlGroupsRead(C, d, {});
  assert.equal(r.ok, true, r.err);
  const l = r.data.lists[0];
  assert.equal(l.name, "Γλαρόλυκοι");
  assert.equal(l.active, 3, "the unsubscribed one does not count");
  assert.deepEqual(l.groups, [{ name: "Πελάτες", tags: ["Πελάτες"], match: "any", language: "any", active: 2 }]);
  assert.deepEqual(l.tags.find((t) => t.tag === "Τύπος"), { tag: "Τύπος", active: 1 });
  assert.doesNotMatch(JSON.stringify(r.data), /@example\.org|sa1/);
  assert.equal(G.nlGroupsRead(C, null, {}).data.lists.length, 0);
  assert.match(G.nlGroupsRead(C, d, { list: "Άλλη" }).err, /no list called/);
});

test("making the four groups: each takes the tag of its own name; again changes nothing", () => {
  const d = data();
  const r = G.nlGroups(C, d, { groups: [{ name: "Πελάτες" }, { name: "Τύπος" }, { name: "Ομάδα" }, { name: "Καταστήματα" }] }, NOW, newId);
  assert.equal(r.ok, true, r.err);
  assert.equal(r.n, 4);
  assert.deepEqual(r.rows.map((x) => x.st), ["made", "made", "made", "made"]);
  const after = G.nlGroupsAfter(C, r.data, r.list, r.rows);
  assert.deepEqual(after.map((g) => [g.name, g.tags, g.active]), [["Πελάτες", ["Πελάτες"], 2], ["Τύπος", ["Τύπος"], 1], ["Ομάδα", ["Ομάδα"], 1], ["Καταστήματα", ["Καταστήματα"], 0]]);
  assert.equal(C.segsOf(r.data, "lst1").length, 4);
  assert.ok(r.data.segs.every((g) => /^[a-z0-9][a-z0-9-]{2,39}$/.test(g.id) && g.m === NOW));
  // the app's own merge keeps them (another device's copy without them)
  assert.equal(C.segsOf(C.mergeNewsletter(d, r.data), "lst1").length, 4);
  const again = G.nlGroups(C, r.data, { groups: [{ name: "πελατες" }] }, NOW + 1, newId);
  assert.equal(again.ok, true);
  assert.equal(again.data, null);
  assert.equal(again.rows[0].st, "same");
});

test("changing: tags, match, language and new_name by name; other fields stay", () => {
  const d = data({ segs: [{ id: "gold1", m: 1, list: "lst1", name: "Πελάτες", tags: ["Πελάτες"], match: "any", lang: "", buy: "ever" }] });
  const r = G.nlGroups(C, d, { groups: [{ name: "ΠΕΛΑΤΕΣ", new_name: "Αναγνώστες", tags: ["Πελάτες", "Τύπος"], match: "all", language: "el" }] }, NOW, newId);
  assert.equal(r.ok, true, r.err);
  const g = C.seg(r.data, "gold1");
  assert.deepEqual([g.name, g.tags, g.match, g.lang, g.buy], ["Αναγνώστες", ["Πελάτες", "Τύπος"], "all", "el", "ever"]);
  assert.equal(g.m, NOW);
  assert.equal(r.rows[0].st, "changed");
});

test("refusals, all or none", () => {
  const d = data({ segs: [{ id: "gold1", m: 1, list: "lst1", name: "Πελάτες", tags: ["Πελάτες"] }, { id: "gold2", m: 1, list: "lst1", name: "Τύπος", tags: ["Τύπος"] }] });
  const bad = (args, re, raw) => { const r = G.nlGroups(C, raw || d, args, NOW, newId); assert.equal(r.ok, false); assert.match(r.err, re); };
  bad({ groups: [] }, /1 to 20/);
  bad({ groups: [{}] }, /name is required/);
  bad({ groups: [{ name: "A" }, { name: "a" }] }, /same group as groups\[0\]/);
  bad({ groups: [{ name: "Νέα", new_name: "Χ" }] }, /no group "Νέα"/);
  bad({ groups: [{ name: "Πελάτες", new_name: "Τύπος" }] }, /two groups called "Τύπος"/);
  bad({ groups: [{ name: "A", tags: [] }] }, /tags must be 1 to 20/);
  bad({ groups: [{ name: "A", match: "some" }] }, /match must be/);
  bad({ groups: [{ name: "A", language: "de" }] }, /language must be/);
  bad({ groups: [{ name: "A" }] }, /no list yet/, {});
  const two = data({ lists: [{ id: "lst1", m: 1, name: "Γλαρόλυκοι", salt: "abcdefghijk" }, { id: "lst2", m: 1, name: "orOS", salt: "bcdefghijkl" }] });
  bad({ groups: [{ name: "A" }] }, /2 lists .*name one with list/, two);
  assert.equal(G.nlGroups(C, two, { list: "orOS", groups: [{ name: "A" }] }, NOW, newId).rows[0].rec.list, "lst2");
  // renaming one away frees its name for another in the same call
  const sw = G.nlGroups(C, d, { groups: [{ name: "Τύπος", new_name: "Δημοσιογράφοι" }, { name: "Πελάτες", new_name: "Τύπος" }] }, NOW, newId);
  assert.equal(sw.ok, true, sw.err);
  // a group a scheduled issue uses stays as it is
  const busy = data({ segs: d.segs, issues: [{ id: "iss1", m: 1, list: "lst1", subj: "Δεκέμβριος", st: "sched", when: NOW + 3600000, seg: "gold1" }] });
  bad({ groups: [{ name: "Πελάτες", tags: ["Άλλο"] }] }, /scheduled or being sent/, busy);
  assert.equal(G.nlGroups(C, busy, { groups: [{ name: "Πελάτες" }, { name: "Καταστήματα" }] }, NOW, newId).n, 1, "unchanged it may be named, a new one made");
});

test("undo: new groups go, changed ones come back, each only while unchanged since", () => {
  const d = data({ segs: [{ id: "gold1", m: 1, list: "lst1", name: "Πελάτες", tags: ["Πελάτες"] }] });
  const r = G.nlGroups(C, d, { groups: [{ name: "Πελάτες", tags: ["Πελάτες", "Τύπος"] }, { name: "Ομάδα" }] }, NOW, newId);
  const u = G.nlGroupsUndo(C, r.data, r.undo, NOW + 1000);
  assert.equal(u.ok, true);
  assert.equal(u.n, 2);
  assert.deepEqual(C.segsOf(u.data, "lst1").map((g) => [g.name, g.tags]), [["Πελάτες", ["Πελάτες"]]]);
  // the owner changed the new group meanwhile: it stays
  const mine = JSON.parse(JSON.stringify(r.data));
  const g2 = mine.segs.find((g) => g.name === "Ομάδα");
  g2.tags = ["Ομάδα", "Συνεργάτες"]; g2.m = NOW + 500;
  const u2 = G.nlGroupsUndo(C, mine, r.undo, NOW + 1000);
  assert.equal(u2.n, 1);
  assert.equal(u2.kept, 1);
  assert.ok(C.segsOf(u2.data, "lst1").some((g) => g.name === "Ομάδα"));
  assert.equal(G.nlGroupsUndo(C, r.data, { app: "stock" }, NOW).ok, false);
});

test("wiring: Newsletter may be changed, list_apps offers the tool, queued closed, notice words, relay schema = Assistant's", () => {
  assert.deepEqual(G.WRITES.newsletter, ["newsletter_groups", "newsletter_subscribers", "newsletter_series", "newsletter_issues"]);
  assert.equal(G.writable("newsletter"), true);
  assert.ok(G.toolsOf("newsletter").indexOf("newsletter_groups") >= 0);
  assert.ok(G.QUEUED.indexOf("newsletter_groups") >= 0);
  const src = read("gate/gate.js");
  assert.match(src, /name === "newsletter_groups"\) return nlGroupsChange/);
  assert.match(src, /calls\.push\(\["newsletter_groups", \{\}\]/);
  ["made or changed recipient groups in Newsletter", "ομάδες παραληπτών στο Newsletter"].forEach((w) => assert.ok(src.indexOf(w) >= 0, w));
  const rt = R.TOOLS.find((t) => t.name === "newsletter_groups");
  assert.ok(rt);
  assert.equal(R.pendApp("newsletter_groups", {}), "newsletter");
  assert.equal(R.NEW_TOOLS.indexOf("newsletter_groups"), -1);   // SX3 studio_export (2026-12-25) pushed it out of NEW_TOOLS (8 at most); gate_tools still lists it
  assert.ok(R.minVer("newsletter_groups", {}) > 102700);
  const at = A.toolsFor({ nlGroups: 1 }).find((t) => t.name === "newsletter_groups");
  assert.deepEqual(at.params, rt.inputSchema);
  const as = read("assistant/assistant.js");
  assert.match(as, /call\.name === "newsletter_groups"\) return nlGroupsTool/);
  assert.match(as, /if \(mem\.ng\)/);
});

// NL-LIST (Γλαρόλυκοι inbox gl-20261215-newsletter-list): new_list makes
// the list when Newsletter has none by that name, then its groups.
test("new_list: makes the list and its groups in one call; the same name again uses it as it is", () => {
  const nl = { from: "news@example.org", from_name: "Γλαρόλυκοι", address: "Οδός 1, 10000 Αθήνα", language: "el" };
  const r = G.nlGroups(C, {}, { list: "Γλαρόλυκοι", new_list: nl, groups: [{ name: "Πελάτες" }, { name: "Τύπος" }, { name: "Ομάδα" }, { name: "Καταστήματα" }] }, NOW, newId);
  assert.equal(r.ok, true, r.err);
  assert.equal(r.listMade, true);
  assert.equal(r.n, 5);
  const l = C.normalize(r.data).lists[0];
  assert.deepEqual([l.name, l.from, l.fromName, l.lang, l.addr, l.chan], ["Γλαρόλυκοι", "news@example.org", "Γλαρόλυκοι", "el", "Οδός 1, 10000 Αθήνα", ""]);
  assert.match(l.salt, /^[a-z0-9]{8,32}$/);
  assert.equal(C.segsOf(r.data, l.id).length, 4);
  const ans = G.nlAnswer(C, r);
  assert.equal(ans.list_made.name, "Γλαρόλυκοι");
  assert.match(ans.list_made.sending_account, /none yet/);
  // the only sending account is taken
  const one = G.nlGroups(C, { chans: [{ id: "chan1", m: 1, name: "Mail", kind: "mail" }] }, { new_list: Object.assign({ name: "Λίστα" }, nl) }, NOW, newId);
  assert.equal(one.ok, true, one.err);
  assert.equal(C.normalize(one.data).lists[0].chan, "chan1");
  assert.deepEqual(one.rows, []);
  // again: the list is there, used as it is (its sender is not changed)
  const again = G.nlGroups(C, r.data, { list: "γλαρολυκοι", new_list: { from: "other@example.org", address: "Άλλη" }, groups: [{ name: "Πελάτες" }] }, NOW + 1, newId);
  assert.equal(again.ok, true, again.err);
  assert.equal(again.data, null);
  assert.equal(again.listMade, false);
  const more = G.nlGroups(C, r.data, { list: "Γλαρόλυκοι", new_list: nl, groups: [{ name: "Συνεργάτες" }] }, NOW + 1, newId);
  assert.equal(more.n, 1);
  assert.equal(C.normalize(more.data).lists.length, 1);
  assert.equal(C.normalize(more.data).lists[0].from, "news@example.org");
});

test("new_list refusals and undo", () => {
  const bad = (args, re, raw) => { const r = G.nlGroups(C, raw || {}, args, NOW, newId); assert.equal(r.ok, false, JSON.stringify(r)); assert.match(r.err, re); };
  bad({ new_list: "x" }, /new_list must be an object/);
  bad({ new_list: { from: "a@example.org", address: "Α" } }, /name the list/);
  bad({ list: "Α", new_list: { name: "Β", from: "a@example.org", address: "Α" } }, /two lists/);
  bad({ list: "Α", new_list: { from: "no", address: "Α" } }, /from must be/);
  bad({ list: "Α", new_list: { from: "a@example.org" } }, /postal address/);
  bad({ list: "Α", new_list: { from: "a@example.org", address: "Α", language: "de" } }, /language must be en or el/);
  bad({ list: "Α", new_list: { from: "a@example.org", address: "Α", reply_to: "x" } }, /reply_to/);
  bad({ list: "Α", new_list: { from: "a@example.org", address: "Α" }, groups: [] }, /1 to 20/);
  // undo: the list and its groups go while it is unused
  const r = G.nlGroups(C, {}, { list: "Α", new_list: { from: "a@example.org", address: "Α" }, groups: [{ name: "Πελάτες" }] }, NOW, newId);
  const u = G.nlGroupsUndo(C, r.data, r.undo, NOW + 1000);
  assert.equal(u.ok, true);
  assert.equal(u.n, 2);
  assert.equal(C.normalize(u.data).lists.filter((l) => !l.del).length, 0);
  // a subscriber joined meanwhile: the list stays, the group still goes
  const lid = r.list.id, d2 = JSON.parse(JSON.stringify(r.data));
  d2.subs = [{ id: "sz1", m: NOW + 5, list: lid, email: "z@example.org", tags: [], at: 1, conf: 2 }];
  const u2 = G.nlGroupsUndo(C, d2, r.undo, NOW + 1000);
  assert.equal(u2.n, 1);
  assert.equal(u2.kept, 1);
  assert.equal(C.normalize(u2.data).lists.filter((l) => !l.del).length, 1);
  // relay: new_list is a change, waits for an orOS that knows it, schema = Assistant's
  assert.ok(R.minVer("newsletter_groups", { new_list: {} }) > R.minVer("newsletter_groups", {}));
  const rt = R.TOOLS.find((t) => t.name === "newsletter_groups");
  assert.deepEqual(rt.inputSchema.properties.new_list.required, ["from", "address"]);
  assert.match(read("relay/gate.js"), /args\.groups !== undefined \|\| args\.new_list !== undefined/);
});

// NL-SUBS (Chris 2026-12-15 «Ναι σε όλα»): newsletter_subscribers adds
// people through Newsletter's import rules, counts only, undoable.
// real subscriber ids (as Newsletter makes them: from the list and the address)
function realData() {
  const d = JSON.parse(JSON.stringify(data()));
  d.subs.forEach((x) => { x.id = C.subId("lst1", x.email); });
  return C.normalize(d);
}
test("newsletter_subscribers: adds with tags, never brings back who left, keeps unsubscribed out for good; counts only", () => {
  const d = realData();
  const r = G.nlSubs(C, d, { basis: "consent", consent_note: "MailerLite group Customers, confirmed", source: "platform", tags: ["MailerLite"], people: [
    { email: "new1@example.org", name: "Νέος", tags: ["Πελάτες"], language: "el" },
    { email: "SA1@example.org" },                          // already on the list
    { email: "sa4@example.org" },                          // unsubscribed earlier: never again
    { email: "gone@example.org", status: "off" },          // unsubscribed on MailerLite: kept out for good
    { email: "sa3@example.org", status: "off" },           // on the list now, unsubscribed there: marked left
    { email: "not-an-address" }
  ] }, NOW);
  assert.equal(r.ok, true, r.err);
  assert.deepEqual(r.counts, { added: 1, waiting_to_confirm: 0, marked_left: 1, kept_out_for_good: 1, already_on_list: 1, left_earlier_not_added_again: 1, deleted_for_good_not_added: 0, over_limit: 0, not_an_address: 1 });
  const s = C.normalize(r.data).subs.find((x) => x.email === "new1@example.org");
  assert.deepEqual([s.tags.sort(), s.lang, s.basis, s.src, s.cn, C.status(s)], [["MailerLite", "Πελάτες"].sort(), "el", "consent", "platform", "MailerLite group Customers, confirmed", "on"]);
  assert.equal(C.status(C.normalize(r.data).subs.find((x) => x.email === "sa3@example.org")), "off");
  assert.doesNotMatch(JSON.stringify(G.nlSubsAnswer(r)), /@/);
  assert.doesNotMatch(JSON.stringify(r.undo), /@/, "the undo record holds ids and times only");
  // the fingerprint keeps "gone" out of any later call
  const again = G.nlSubs(C, r.data, { basis: "optin", people: [{ email: "gone@example.org" }] }, NOW + 1);
  assert.equal(again.data, null);
  assert.equal(again.counts.deleted_for_good_not_added, 1);
  // optin: waits to confirm (double opt-in)
  const oi = G.nlSubs(C, d, { basis: "optin", people: [{ email: "x@example.org" }] }, NOW);
  assert.equal(oi.counts.waiting_to_confirm, 1);
  assert.equal(C.status(C.normalize(oi.data).subs.find((x) => x.email === "x@example.org")), "pend");
  // undo: the added go, the one marked left comes back
  const u = G.nlGroupsUndo(C, r.data, r.undo, NOW + 1000);
  assert.equal(u.ok, true);
  assert.equal(u.n, 2);
  const ud = C.normalize(u.data);
  assert.equal(ud.subs.filter((x) => !x.del && x.email === "new1@example.org").length, 0);
  assert.equal(C.status(ud.subs.find((x) => x.email === "sa3@example.org")), "on");
});

test("newsletter_subscribers refusals and wiring", () => {
  const d = data();
  const bad = (args, re) => { const r = G.nlSubs(C, d, args, NOW); assert.equal(r.ok, false); assert.match(r.err, re); };
  bad({ basis: "optin", people: [] }, /1 to 1000/);
  bad({ people: [{ email: "a@example.org" }] }, /basis must be/);
  bad({ basis: "consent", people: [{ email: "a@example.org" }] }, /consent_note is required/);
  bad({ basis: "optin", people: [{ email: "a@example.org", status: "maybe" }] }, /status must be/);
  bad({ basis: "optin", source: "x", people: [{ email: "a@example.org" }] }, /source must be/);
  assert.match(G.nlSubs(C, {}, { basis: "optin", people: [{ email: "a@example.org" }] }, NOW).err, /no list yet/);
  assert.deepEqual(G.WRITES.newsletter, ["newsletter_groups", "newsletter_subscribers", "newsletter_series", "newsletter_issues"]);
  assert.ok(G.toolsOf("newsletter").indexOf("newsletter_subscribers") >= 0);
  assert.ok(G.QUEUED.indexOf("newsletter_subscribers") < 0, "addresses are never kept waiting");
  const rt = R.TOOLS.find((t) => t.name === "newsletter_subscribers");
  assert.equal(R.pendApp("newsletter_subscribers", {}), "newsletter");
  const at = A.toolsFor({ nlGroups: 1 }).find((t) => t.name === "newsletter_subscribers");
  assert.deepEqual(at.params, rt.inputSchema);
  assert.match(read("assistant/assistant.js"), /call\.name === "newsletter_subscribers"\) return nlSubsTool/);
});
