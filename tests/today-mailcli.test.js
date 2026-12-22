// Πίνακας proposal 23 (BR-TODAY-81): mail from clients, counts only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const P = require("../mail/today.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("client emails come from CRM customers, their people and Billing clients", () => {
  const set = P.clientEmails(
    { cust: [{ id: "c1", email: " Ana@Example.org " }, { id: "c2", del: 1, email: "gone@x.gr" }, { id: "c3", people: [{ email: "p@x.gr" }, null, { email: "bad" }] }, "junk"] },
    { clients: [{ id: "i1", email: "bill@y.gr" }, { id: "i2", del: 1, email: "old@y.gr" }] });
  assert.deepEqual(Object.keys(set).sort(), ["ana@example.org", "bill@y.gr", "p@x.gr"]);
  assert.deepEqual(P.clientEmails(null, "x"), {});
});

test("counts unread and 2+ days without a reply, only from clients, never who or what", () => {
  const now = Date.UTC(2026, 11, 21, 12);
  const day = 86400000;
  const set = { "ana@example.org": 1 };
  const heads = {
    a1: { at: now - 60000, msgs: [
      { uid: 1, flags: [], date: now - 3 * day, from: { name: "Ana", addr: "ANA@example.org" }, subj: "secret" },
      { uid: 2, flags: ["\\Seen"], date: now - 5 * day, from: { addr: "ana@example.org" } },
      { uid: 3, flags: ["\\Seen", "\\Answered"], date: now - 5 * day, from: { addr: "ana@example.org" } },
      { uid: 4, flags: [], date: now - day, from: { addr: "ana@example.org" } },
      { uid: 5, flags: [], date: now - 9 * day, from: { addr: "spam@else.com" } },
      { uid: 6, flags: [] }, null] },
    a2: { msgs: [{ uid: 1, flags: ["\\Seen", "\\Answered"], date: now - 9 * day, from: { addr: "ana@example.org" } }] }
  };
  const r = P.clientCounts([{ id: "a1", name: "Work", email: "me@w.gr" }, { id: "a2", email: "me2@w.gr" }, { id: "a3", email: "x@w.gr" }], heads, set, now);
  assert.deepEqual(r, [{ acct: "a1", who: "Work", unread: 2, wait: 2, at: now - 60000 }]);
  assert.doesNotMatch(JSON.stringify(r), /Ana|secret|ana@/);
});

test("the provider needs accounts and clients before it reads the cache", async () => {
  const none = (k) => null;
  assert.deepEqual(await P.clients({ readJSON: none, now: 1, today: "2026-12-21", lang: "en" }), []);
});

test("the widget is on the board, hidden under Sensitive work, opens that Inbox", () => {
  assert.deepEqual(L.WIDGETS.mailcli.sizes, ["S", "M"]);
  assert.equal(L.PROFILES.all.indexOf("mailcli"), L.PROFILES.all.indexOf("tax") + 1);
  assert.equal(L.PROFILES.freelancer.indexOf("mailcli"), L.PROFILES.freelancer.indexOf("tax") + 1);
  assert.ok(L.inTab("mailcli", "work") && !L.inTab("mailcli", "shop"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 23 (BR-TODAY-81)"), j = tj.indexOf("  // ---------- Πίνακας proposal 22 (BR-TODAY-80)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(|\.subj|\.addr|\.from/);
  assert.match(w, /H\.open\("mail", \{ acct: x\.acct, folder: "INBOX" \}\)/);
  assert.match(w, /k\.strict/);
  const host = read("today/host.js");
  const k = host.indexOf("function mailClients()"), e = host.indexOf("\n  function ", k + 30);
  const f = host.slice(k, e);
  assert.ok(f.indexOf("strictOn()") > 0 && f.indexOf("strictOn()") < f.indexOf("loadApp("));
});
