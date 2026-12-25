// Newsletter N1 (2026-12): series of mails. Who enters a series (own
// sign-ups after it was turned on, or a tag), the steps in day order,
// one mail a day per person, leaving stops it, the merge of places, and
// the engine sending each step once on the list's own device
// (newsletter/core.js, newsletter/engine.js).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../newsletter/core.js");

const DAY = 864e5, NOW = Date.UTC(2026, 11, 21, 12);
const LIST = { id: "list-1", m: 1, name: "News", chan: "chan-1", from: "me@example.com", lang: "el", addr: "Street 1", salt: "abcdefgh12" };
const TPLS = [
  { id: "tpl-1", m: 1, name: "Welcome 1", subj: "Καλώς ήρθες", fmt: "md", md: "Ένα" },
  { id: "tpl-2", m: 1, name: "Welcome 2", subj: "Δεύτερο", fmt: "md", md: "Δύο" },
  { id: "tpl-3", m: 1, name: "Welcome 3", subj: "Τρίτο", fmt: "md", md: "Τρία" }
];
const SER = { id: "ser-1", m: 1, list: "list-1", name: "Welcome", on: NOW - 10 * DAY, trig: "join",
  steps: [{ tpl: "tpl-3", d: 7 }, { tpl: "tpl-1", d: 0 }, { tpl: "tpl-2", d: 3 }] };
function sub(email, extra) {
  return Object.assign({ id: C.subId("list-1", email), m: 5, list: "list-1", email, name: "", tags: [], src: "form",
    basis: "optin", at: NOW - 2 * DAY, conf: NOW - DAY, off: 0 }, extra || {});
}
function data(subs, sers, extra) {
  return C.normalize(Object.assign({ ver: 1, chans: [], lists: [LIST], subs, issues: [], tpls: TPLS, supp: [], sers: sers || [SER] }, extra || {}));
}
const id = (e) => C.subId("list-1", e);

test("normSer: steps in day order, at most 10, a tag series needs its tag, new series without steps stay off", () => {
  const d = data([]);
  assert.deepEqual(d.sers[0].steps.map((p) => [p.tpl, p.d]), [["tpl-1", 0], ["tpl-2", 3], ["tpl-3", 7]]);
  assert.equal(C.normSer({ id: "ser-2", list: "list-1", trig: "tag", steps: [{ tpl: "tpl-1", d: 0 }] }), null);
  const many = C.normSer({ id: "ser-3", list: "list-1", on: 5, steps: Array.from({ length: 14 }, (_, i) => ({ tpl: "tpl-1", d: i })) });
  assert.equal(many.steps.length, 10);
  assert.equal(C.normSer({ id: "ser-4", list: "list-1", on: 5, steps: [] }).on, 0);
  assert.equal(C.normSer({ id: "ser-5", list: "list-1", steps: [{ tpl: "tpl-1", d: 9999 }] }).steps[0].d, 0);
  // empty: the key is left out (older data keeps its bytes); a series of a deleted list goes
  assert.equal("sers" in data([], []), false);
  assert.equal("sers" in data([], [SER], { lists: [{ id: "list-1", m: 2, del: 1 }] }), false);
});

test("serMoves: own sign-ups after it was turned on enter; imports, old and pending ones do not; leaving stops", () => {
  const d = data([
    sub("form@x.gr"), sub("chk@x.gr", { src: "chk" }), sub("csv@x.gr", { src: "csv" }), sub("pend@x.gr", { conf: 0 }),
    sub("before@x.gr", { at: NOW - 20 * DAY, conf: NOW - 15 * DAY }),
    sub("gone@x.gr", { off: NOW - 100, offSt: "off", sq: { "ser-1": [1, NOW - DAY, NOW - 2 * DAY] } })
  ]);
  const mv = C.serMoves(d, NOW);
  assert.deepEqual(mv.map((m) => [m.id, m.v[0]]).sort(), [[id("chk@x.gr"), 0], [id("form@x.gr"), 0], [id("gone@x.gr"), -1]].sort());
  assert.equal(mv.find((m) => m.id === id("form@x.gr")).v[2], NOW - DAY, "starts when they confirmed");
  // off: nobody moves
  assert.deepEqual(C.serMoves(data([sub("form@x.gr")], [Object.assign({}, SER, { on: 0 })]), NOW), []);
});

test("serDue: step by step on its day, one a day, the left ones and a lost tag get nothing", () => {
  const d = data([sub("a@x.gr")]);
  C.applyMoves(d, C.serMoves(d, NOW));
  let due = C.serDue(d, "list-1", NOW);
  assert.deepEqual(due.map((q) => [q.sub.email, q.i]), [["a@x.gr", 0]]);
  assert.equal(C.serIssue(d, d.sers[0], 0).subj, "Καλώς ήρθες");
  // step 1 went: the next one is due 3 days after the start, not before
  const s = C.sub(d, id("a@x.gr"));
  s.sq["ser-1"] = [1, NOW, NOW - DAY];
  assert.deepEqual(C.serDue(d, "list-1", NOW + DAY), []);
  assert.deepEqual(C.serDue(d, "list-1", NOW + 2 * DAY + 1).map((q) => q.i), [1]);
  // late (orOS was closed): still one a day
  s.sq["ser-1"] = [1, NOW + 20 * DAY, NOW - DAY];
  assert.deepEqual(C.serDue(d, "list-1", NOW + 20 * DAY + 3600e3), []);
  assert.deepEqual(C.serDue(d, "list-1", NOW + 21 * DAY).map((q) => q.i), [1]);
  // finished or left: nothing
  s.sq["ser-1"] = [3, NOW, NOW - DAY];
  assert.deepEqual(C.serDue(d, "list-1", NOW + 30 * DAY), []);
  s.sq["ser-1"] = [-1, NOW, NOW - DAY];
  assert.deepEqual(C.serDue(d, "list-1", NOW + 30 * DAY), []);
  // the step's template deleted: that step waits
  const g = data([sub("b@x.gr", { sq: { "ser-1": [0, 0, NOW - DAY] } })], null, { tpls: [{ id: "tpl-1", m: 2, del: 1 }, TPLS[1], TPLS[2]] });
  assert.deepEqual(C.serDue(g, "list-1", NOW), []);
});

test("tag series: turning on leaves out who has the tag already (unless old), a new tag enters, losing it stops", () => {
  const TAG = { id: "ser-2", m: 1, list: "list-1", name: "Customers", trig: "tag", tag: "Πελάτες", steps: [{ tpl: "tpl-1", d: 0 }] };
  const d = data([sub("old@x.gr", { src: "csv", tags: ["πελάτες"] }), sub("other@x.gr", { src: "csv" })], [TAG]);
  const r = C.serTurnOn(d, d.sers[0], NOW);
  assert.equal(r.ser.on, NOW);
  assert.deepEqual(r.marks.map((m) => [m.id, m.v[0]]), [[id("old@x.gr"), -1]]);
  C.applyMoves(d, r.marks);
  d.sers[0] = r.ser;
  assert.deepEqual(C.serMoves(d, NOW), []);
  C.sub(d, id("other@x.gr")).tags = ["Πελάτες"];
  const mv = C.serMoves(d, NOW + 1000);
  assert.deepEqual(mv.map((m) => [m.id, m.v]), [[id("other@x.gr"), [0, 0, NOW + 1000]]]);
  C.applyMoves(d, mv);
  assert.deepEqual(C.serDue(d, "list-1", NOW + 2000).map((q) => q.sub.email), ["other@x.gr"]);
  C.sub(d, id("other@x.gr")).tags = [];
  assert.deepEqual(C.serDue(d, "list-1", NOW + 3000), []);
  assert.deepEqual(C.serMoves(d, NOW + 3000).map((m) => m.v[0]), [-1]);
  // with old: those who have the tag enter too
  const d2 = data([sub("old@x.gr", { src: "csv", tags: ["Πελάτες"] })], [Object.assign({}, TAG, { old: 1 })]);
  assert.deepEqual(C.serTurnOn(d2, d2.sers[0], NOW).marks, []);
});

test("merge: the further place wins, leaving wins over any, an older orOS without sq loses nothing", () => {
  const a = data([sub("a@x.gr", { m: 9, sq: { "ser-1": [1, 100, 50] } })]);
  const b = data([sub("a@x.gr", { m: 10, sq: { "ser-1": [2, 200, 50] } })]);
  assert.deepEqual(C.mergeNewsletter(a, b).subs[0].sq, { "ser-1": [2, 200, 50] });
  const c = data([sub("a@x.gr", { m: 11, sq: { "ser-1": [-1, 0, 50] } })]);
  assert.deepEqual(C.mergeNewsletter(b, c).subs[0].sq, { "ser-1": [-1, 0, 50] });
  const older = data([sub("a@x.gr", { m: 20 })]);     // saved by an orOS that drops sq
  assert.deepEqual(C.mergeNewsletter(older, b).subs[0].sq, { "ser-1": [2, 200, 50] });
  // and an older orOS that drops `sers` gets them back from the other side
  const noSer = data([], []);
  assert.equal(C.mergeNewsletter(noSer, a).sers.length, 1);
  // bad places are dropped
  assert.equal(C.normSq({ "ser-1": [99, 1, 1], "__proto__": [1, 1, 1], bad: "x" }), null);
});

test("serStats: in it, finished, late by more than a day", () => {
  const d = data([
    sub("a@x.gr", { sq: { "ser-1": [1, NOW - 5 * DAY, NOW - 6 * DAY] } }),     // step 2 due at -3 days: late
    sub("b@x.gr", { sq: { "ser-1": [3, NOW, NOW - 8 * DAY] } }),
    sub("c@x.gr", { sq: { "ser-1": [-1, NOW - DAY, NOW - 2 * DAY] } })
  ]);
  assert.deepEqual(C.serStats(d, d.sers[0], NOW), { now: 1, done: 1, left: 1, late: 1 });
});

test("engine: the list's sending device sends each step once, in order, on its day", async () => {
  const { sandbox } = require("./newsletter-sandbox.js");
  const T = Date.now();
  const CHAN = { id: "chan-1", m: 1, name: "My mail", kind: "mail", acct: "acct01", rate: 1, cap: 300 };
  const L = Object.assign({}, LIST, { clnDev: "devaaa1" });
  const S1 = Object.assign({}, SER, { on: T - 5 * DAY, steps: [{ tpl: "tpl-1", d: 0 }, { tpl: "tpl-2", d: 3 }] });
  const s = (email, extra) => Object.assign({ id: C.subId("list-1", email), m: T - DAY, list: "list-1", email, name: "Ann Lee", tags: [],
    src: "form", basis: "optin", at: T - 2 * DAY, conf: T - DAY, off: 0 }, extra || {});
  const model = (lists, subs) => C.normalize({ ver: 1, chans: [CHAN], lists, issues: [], tpls: TPLS, supp: [], sers: [S1],
    subs: subs || [s("new@x.gr"), s("csv@x.gr", { src: "csv", basis: "consent" })] });
  const S = await sandbox(model([L]));
  await S.run(10);
  assert.deepEqual(S.sent.map((m) => m.to), ["new@x.gr"]);
  const out = C.normalize(S.read());
  const q = C.sub(out, C.subId("list-1", "new@x.gr")).sq["ser-1"];
  assert.equal(q[0], 1);
  assert.equal(q[2], T - DAY);
  assert.equal("sq" in C.sub(out, C.subId("list-1", "csv@x.gr")), false);
  await S.run(6);
  assert.equal(S.sent.length, 1, "step 2 waits for its day");
  S.engine.stop();
  // step 2 due (started 4 days ago, step 1 went 2 days ago)
  const S2 = await sandbox(model([L], [s("new@x.gr", { conf: T - 4 * DAY, at: T - 4 * DAY, sq: { "ser-1": [1, T - 2 * DAY, T - 4 * DAY] } })]));
  await S2.run(10);
  assert.deepEqual(S2.sent.map((m) => m.to), ["new@x.gr"]);
  assert.match(S2.sent[0].raw, /Subject: /);
  assert.equal(C.sub(C.normalize(S2.read()), C.subId("list-1", "new@x.gr")).sq["ser-1"][0], 2);
  S2.engine.stop();
  // another device sends this list: nothing from here
  const S3 = await sandbox(model([Object.assign({}, L, { clnDev: "devzzz9" })]));
  await S3.run(8);
  assert.equal(S3.sent.length, 0);
  S3.engine.stop();
});

test("Today (N9): a series with mails late by more than a day is a task for today", () => {
  const P = require("../newsletter/today.js");
  const d = data([sub("a@x.gr", { sq: { "ser-1": [1, NOW - 5 * DAY, NOW - 6 * DAY] } })]);
  const ctx = { lang: "el", today: "2026-12-21", horizon: 7, now: NOW, readRaw: () => JSON.stringify(d), addDays: (a) => a };
  const rows = P.collect(ctx).filter((r) => /^serlate-/.test(r.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "task");
  assert.equal(rows[0].title, "Σειρά «Welcome»: 1 email καθυστερούν");
  assert.deepEqual(rows[0].target, { list: "list-1" });
  const ok = data([sub("a@x.gr", { sq: { "ser-1": [1, NOW - DAY, NOW - 2 * DAY] } })]);
  assert.equal(P.collect(Object.assign({}, ctx, { readRaw: () => JSON.stringify(ok) })).filter((r) => /^serlate-/.test(r.id)).length, 0);
});

test("buy series (N2): orders after it was turned on start it on the order day; first only; again after N months", () => {
  const L = Object.assign({}, LIST, { buyAt: NOW - 3600e3, buyAcct: "woo00001" });
  const BUY = { id: "ser-3", m: 1, list: "list-1", name: "Thanks", on: NOW - 10 * DAY, trig: "buy", again: 6, steps: [{ tpl: "tpl-1", d: 2 }] };
  const d = data([
    sub("new@x.gr", { src: "csv", bn: 1, bs: 1500, bf: NOW - DAY, bl: NOW - DAY }),
    sub("old@x.gr", { src: "csv", bn: 3, bs: 4500, bf: NOW - 400 * DAY, bl: NOW - 5 * DAY }),
    sub("before@x.gr", { src: "csv", bn: 1, bs: 900, bf: NOW - 15 * DAY, bl: NOW - 15 * DAY }),
    sub("none@x.gr", { src: "csv" })
  ], [BUY], { lists: [L] });
  assert.deepEqual(C.serMoves(d, NOW).map((m) => [m.id, m.v]).sort(),
    [[id("new@x.gr"), [0, 0, NOW - DAY]], [id("old@x.gr"), [0, 0, NOW - 5 * DAY]]].sort());
  // first only: the returning customer is left out
  const first = data(d.subs, [Object.assign({}, BUY, { first: 1 })], { lists: [L] });
  assert.deepEqual(C.serMoves(first, NOW).map((m) => m.id), [id("new@x.gr")]);
  // purchases not read in the last 3 days: nobody
  const stale = data(d.subs, [BUY], { lists: [Object.assign({}, L, { buyAt: NOW - 4 * DAY })] });
  assert.deepEqual(C.serMoves(stale, NOW), []);
  // finished; a new order 7 months later starts it again, one 2 months later does not
  const done = (bl) => data([sub("new@x.gr", { src: "csv", bn: 2, bs: 3000, bf: NOW - 300 * DAY, bl, sq: { "ser-3": [1, NOW - 200 * DAY, NOW - 210 * DAY] } })], [BUY], { lists: [L] });
  assert.deepEqual(C.serMoves(done(NOW - DAY), NOW).map((m) => m.v), [[0, NOW - 200 * DAY, NOW - DAY]]);
  assert.deepEqual(C.serMoves(done(NOW - 150 * DAY), NOW), []);
  assert.equal(C.normSer(Object.assign({}, BUY, { first: 1 })).again, undefined);
});

test("win-back series (N3): no order for N months, once each, at most `day` a day, ordering again stops it", () => {
  const L = Object.assign({}, LIST, { buyAt: NOW - 3600e3, buyAcct: "woo00001" });
  const IDLE = { id: "ser-4", m: 1, list: "list-1", name: "Back", on: NOW - DAY, trig: "idle", months: 12, day: 2, steps: [{ tpl: "tpl-1", d: 0 }, { tpl: "tpl-2", d: 7 }] };
  const subs = ["a", "b", "c"].map((k, i) => sub(k + "@x.gr", { src: "csv", bn: 1, bs: 100, bf: NOW - (400 + i) * DAY, bl: NOW - (400 + i) * DAY }))
    .concat([sub("recent@x.gr", { src: "csv", bn: 1, bs: 100, bf: NOW - 30 * DAY, bl: NOW - 30 * DAY }), sub("never@x.gr", { src: "csv" })]);
  const d = data(subs, [IDLE], { lists: [L] });
  const mv = C.serMoves(d, NOW);
  assert.deepEqual(mv.map((m) => m.id), [id("c@x.gr"), id("b@x.gr")], "the longest gone first, 2 a day");
  C.applyMoves(d, mv);
  assert.deepEqual(C.serMoves(d, NOW + 3600e3), [], "today's room is used");
  assert.deepEqual(C.serMoves(d, NOW + DAY + 1).map((m) => m.id), [id("a@x.gr")]);
  // c orders again: no more of the series
  C.sub(d, id("c@x.gr")).bl = NOW + 1000;
  assert.deepEqual(C.serMoves(d, NOW + 2000).filter((m) => m.id === id("c@x.gr")).map((m) => m.v[0]), [-1]);
  assert.deepEqual(C.normSer({ id: "ser-5", list: "list-1", trig: "idle", months: 1, day: 9999, steps: [{ tpl: "tpl-1", d: 0 }] }).months, 12);
});

test("refreshBuys: the sending device reads the shop's orders once a day for lists with order series", async () => {
  const { sandbox } = require("./newsletter-sandbox.js");
  const T = Date.now();
  const L = Object.assign({}, LIST, { clnDev: "devaaa1", buyAt: T - 2 * DAY, buyAcct: "woo00001", buyCur: "EUR" });
  const BUY = { id: "ser-3", m: 1, list: "list-1", name: "Thanks", on: T - 10 * DAY, trig: "buy", steps: [{ tpl: "tpl-1", d: 2 }] };
  const S = await sandbox(C.normalize({ ver: 1, chans: [], lists: [L], issues: [], tpls: TPLS, supp: [], sers: [BUY],
    subs: [{ id: C.subId("list-1", "a@x.gr"), m: 1, list: "list-1", email: "a@x.gr", tags: [], src: "csv", at: 1, conf: 1 }] }));
  const calls = [];
  const Lk = {
    list: () => [{ id: "woo00001", p: "woo" }],
    statusCode: (r) => (r && r.status === 200 ? "" : "server"),
    call: (acct, reqs) => { calls.push(reqs.map((q) => q.path)); return Promise.resolve(reqs.map((q) => q.path.startsWith("/data") ? { status: 200, data: { code: "EUR" } }
      : { status: 200, data: [{ status: "completed", billing: { email: "A@x.gr" }, total: "12.50", date_created_gmt: new Date(T - DAY).toISOString().slice(0, 19) }] })); }
  };
  const res = await S.E.refreshBuys(Lk, T);
  assert.equal(JSON.stringify(res.map((o) => [o.n, o.ch])), "[[1,1]]");
  const out = C.normalize(S.read());
  assert.equal(C.sub(out, C.subId("list-1", "a@x.gr")).bn, 1);
  assert.equal(C.list(out, "list-1").buyAt, T);
  assert.equal((await S.E.refreshBuys(Lk, T + 3600e3)).length, 0, "once a day");
  assert.equal(calls.length, 1);
  S.engine.stop();
});
