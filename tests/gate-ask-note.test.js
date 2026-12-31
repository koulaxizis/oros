"use strict";
// ASK-NOTE (Chris 2026-12-31): "1 approval from Claude is waiting" came
// again every few minutes on Android for one export_epub question. The
// notice's key changed every 15 minutes and the last notice lived only in
// the page, so an orOS reconnecting in the background posted it again.
// Now the key is the newest waiting question's id: one notice per question,
// on every device and after a reload; older ones are marked read.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const DEV = fs.readFileSync(path.join(ROOT, "gate", "gate.js"), "utf8");
const N_SRC = fs.readFileSync(path.join(ROOT, "notifications.js"), "utf8");

function fn() {
  const a = DEV.indexOf("  function waitingNotice() {");
  const b = DEV.indexOf("\n  }\n", a);
  assert.ok(a > 0 && b > a);
  return DEV.slice(a, b + 4);
}
// The inbox as notifications.js keeps it: one item per key, ever (dedup),
// synced between devices, read state kept.
function inbox() {
  const items = [];
  let seq = 0;
  return {
    items,
    emit(c) {
      const k = c.ns + ":" + c.key;
      if (items.some((i) => i.dedupKey === k)) return null;
      const it = { id: "nt_" + (++seq), dedupKey: k, title: c.title, readAt: null };
      items.unshift(it);
      return it.id;
    },
    markAsRead(id) { const it = items.find((i) => i.id === id); if (it && !it.readAt) it.readAt = 1; },
    keyed(ns, prefix) { return items.filter((i) => i.dedupKey.indexOf(ns + ":" + prefix) === 0).map((i) => ({ id: i.id, dedupKey: i.dedupKey, readAt: i.readAt })); }
  };
}
// one orOS page (a fresh one = a reload, or another device)
function page(N) {
  const ctx = { root: { orosNotifs: N }, WQ: { list: [] }, wqNoteId: "", wqNoteKey: "",
    tr: (k) => (k === "gate.wait.note1" ? "1 approval from Claude is waiting" : "{n} approvals from Claude are waiting") };
  vm.createContext(ctx);
  vm.runInContext(fn(), ctx);
  return { set(list) { ctx.WQ.list = list; vm.runInContext("waitingNotice()", ctx); } };
}

test("ASK-NOTE: one notice per waiting question, across reloads and devices", () => {
  const N = inbox();
  const q1 = { id: "oe6TXY9CLTL-Fdpe", asked: 1000 };
  // the phone reconnects again and again, the page reloads, the PC opens too
  for (let i = 0; i < 6; i++) page(N).set([q1]);
  const pc = page(N); pc.set([q1]); pc.set([]); pc.set([q1]);      // a list that was empty for a moment
  assert.equal(N.items.length, 1);
  assert.equal(N.items[0].title, "1 approval from Claude is waiting");
  // a new question: its own notice, the older one is read
  const q2 = { id: "ZZZZZZZZZZZZZZZZ", asked: 2000 };
  page(N).set([q1, q2]);
  page(N).set([q2, q1]);
  assert.equal(N.items.length, 2);
  assert.equal(N.items[0].title, "2 approvals from Claude are waiting");
  assert.equal(N.items[1].readAt, 1);
  assert.equal(N.items[0].readAt, null);
  // answered: nothing waits, the notice is read
  page(N).set([]);
  assert.ok(N.items.every((i) => i.readAt));
});

test("ASK-NOTE: the key is the question, not the clock; the inbox lists a prefix", () => {
  assert.doesNotMatch(DEV, /gate-wait:" \+ Math\.floor/);
  assert.match(DEV, /var key = last \? "gate-wait:" \+ last\.id : "";/);
  assert.match(N_SRC, /keyed: function \(ns, prefix\) \{/);
  // the deep link and the 14-day life (questions expire after 14 days) stay
  assert.match(DEV, /deepLink: "gate:asks", ttlDays: 14 \}\);/);
});
