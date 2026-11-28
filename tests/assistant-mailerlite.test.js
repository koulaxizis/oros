// AS-ML (Assistant wave 6b, AH-4b, Chris 2026-11-28): the Assistant reads
// the owner's MailerLite groups and makes a campaign DRAFT through the
// account in Connected services, after the owner's Yes on a card. It never
// schedules, sends, deletes or touches subscribers: links/core.js and the
// relay copy (relay/ext.js) allow no such request from it.
// Run: node --test tests/assistant-mailerlite.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../assistant/core.js");
const L = require("../links/core.js");
const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const HOST = fs.readFileSync(path.join(ROOT, "links/host.js"), "utf8");

let X;
test.before(async () => { X = await import("../relay/ext.js"); });

const DRAFT = { what: "draft", name: "December", subject: "Νέα βιβλία", from_name: "Γλαρόλυκοι", from: "news@example.gr", html: "<p>Γεια</p>", groups: ["123", 456, "123"] };

test("mlReq: groups is a fixed GET; draft is one POST /campaigns, regular, one email", () => {
  assert.deepEqual(C.mlReq({ what: "groups" }).req, { m: "GET", path: "/groups?limit=100&page=1" });
  const r = C.mlReq(DRAFT).req;
  assert.equal(r.m, "POST");
  assert.equal(r.path, "/campaigns");
  assert.deepEqual(r.body, { name: "December", type: "regular", emails: [{ subject: "Νέα βιβλία", from_name: "Γλαρόλυκοι", from: "news@example.gr", content: "<p>Γεια</p>" }], groups: ["123", "456"] });
  assert.equal(C.mlReq(Object.assign({}, DRAFT, { name: "" })).req.body.name, "Νέα βιβλία");
  for (const bad of [{ what: "send" }, { what: "schedule" }, Object.assign({}, DRAFT, { subject: " " }), Object.assign({}, DRAFT, { from_name: "" }),
                     Object.assign({}, DRAFT, { from: "not an address" }), Object.assign({}, DRAFT, { html: "" }), Object.assign({}, DRAFT, { html: "x".repeat(100001) }),
                     Object.assign({}, DRAFT, { groups: [] }), Object.assign({}, DRAFT, { groups: ["abc"] }), Object.assign({}, DRAFT, { groups: Array.from({ length: 21 }, (_, i) => String(i + 1)) })])
    assert.ok(C.mlReq(bad).err, JSON.stringify(bad).slice(0, 80));
});

test("every request mlReq makes passes links/core.js and the relay copy; schedule, send, delete and others do not", () => {
  for (const a of [{ what: "groups" }, DRAFT, Object.assign({}, DRAFT, { html: "<p>" + "a".repeat(99000) + "</p>" })]) {
    const r = C.mlReq(a).req;
    assert.equal(L.checkReq("mlite", r), "", r.path);
    assert.equal(X.checkExtReq("mlite", r), "", "relay " + r.path);
  }
  const ok = C.mlReq(DRAFT).req;
  const deny = [
    { m: "POST", path: "/campaigns/1/schedule", body: { delivery: "instant" } },
    { m: "POST", path: "/campaigns/1/cancel", body: {} },
    { m: "DELETE", path: "/campaigns/1" },
    { m: "PUT", path: "/campaigns/1", body: ok.body },
    { m: "GET", path: "/campaigns" },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { type: "ab" }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { emails: [] }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { emails: [ok.body.emails[0], ok.body.emails[0]] }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { groups: ["x"] }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { segments: ["1"] }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { emails: [Object.assign({}, ok.body.emails[0], { from: "nope" })] }) },
    { m: "POST", path: "/campaigns", body: Object.assign({}, ok.body, { emails: [Object.assign({}, ok.body.emails[0], { content: "x".repeat(100001) })] }) },
    { m: "POST", path: "/campaigns", body: { name: "x", type: "regular", groups: ["1"] } },
    { m: "POST", path: "/subscribers", body: { email: "a@b.gr" } }
  ];
  for (const r of deny) {
    assert.notEqual(L.checkReq("mlite", r), "", r.m + " " + r.path + " " + JSON.stringify(r.body || {}).slice(0, 60));
    assert.notEqual(X.checkExtReq("mlite", r), "", "relay " + r.m + " " + r.path);
  }
});

test("a draft is sent once: never retried another way (it may have arrived)", () => {
  assert.match(HOST, /a\.p === "mlite" && reqs\.some\(function \(r\) \{ return r\.m === "POST" && r\.path === "\/campaigns"; \}\)/);
});

test("mlShape: groups with counts, a draft's id/name/status, nothing about subscribers", () => {
  assert.deepEqual(C.mlShape("groups", { data: [{ id: 9, name: "Readers", active_count: 120, unsubscribed_count: 3, subscribers: [{ email: "a@b.gr" }] }] }),
    [{ id: "9", name: "Readers", subscribers: 120 }]);
  assert.deepEqual(C.mlShape("draft", { data: { id: 77, name: "December", status: "draft", emails: [{ content: "<p>" }] } }), { id: "77", name: "December", status: "draft" });
  assert.deepEqual(C.mlShape("groups", { data: null }), []);
});

test("the Assistant offers mailerlite only with an account, never in routines; a draft needs a Yes on a card", () => {
  assert.deepEqual(C.toolsFor({ mailerlite: true }).map((x) => x.name), ["mailerlite"]);
  assert.deepEqual(C.toolsFor({}).map((x) => x.name).filter((n) => n === "mailerlite"), []);
  assert.match(SRC, /var mlOn = !builtin && !ro && mlAccts\(\)\.length > 0;/);
  assert.match(SRC, /printful: pfOn, mailerlite: mlOn,/);
  assert.match(SRC, /if \(call\.name === "mailerlite"\) return mlRun\(call\.args\);/);
  const rtRead = SRC.slice(SRC.indexOf("files_list: 1, files_read: 1"), SRC.indexOf("\n", SRC.indexOf("files_list: 1, files_read: 1")));
  assert.doesNotMatch(rtRead, /mailerlite/);
  const run = SRC.slice(SRC.indexOf("function mlRun("), SRC.indexOf("function shopErr("));
  assert.match(run, /if \(what !== "draft"\) return Promise\.resolve\(true\);/);
  assert.match(run, /return askCard\(t\("ml\.title"/);
  assert.match(run, /if \(!ok\) return \{ content: "The user did not make the draft\./);
  assert.ok(run.indexOf("askCard(") < run.indexOf("shopGet("), "the card comes before the request");
  // the key never reaches the Assistant: only id and name of the account
  const accts = SRC.slice(SRC.indexOf("function mlAccts()"), SRC.indexOf("var ML_WHY"));
  assert.match(accts, /lk\.list\("mlite"\)/);
  assert.match(accts, /return \{ id: a\.id, name: a\.name \|\| "" \};/);
});

test("the relay gives 256 KB only to a single draft call; subscriber batches stay at 64 KB", () => {
  const big = C.mlReq(Object.assign({}, DRAFT, { html: "<p>" + "a".repeat(99000) + "</p>" })).req;
  assert.ok(X.extCap({ p: "mlite", reqs: [big] }) >= 2 * X.RS_RELAY_BYTES);
  assert.ok(X.extCap({ p: "mlite", reqs: [{ m: "POST", path: "/batch", body: {} }] }) < 2 * X.RS_RELAY_BYTES);
  assert.ok(X.extCap({ p: "mlite", reqs: [big, big] }) < 2 * X.RS_RELAY_BYTES);
});
