// AS-BF (Assistant wave 6b, AH-4b, Chris 2026-11-28): the Assistant sees
// the owner's Buffer channels and saves a post as a DRAFT on one channel,
// after the owner's Yes on a card. Nothing is queued, scheduled or shared:
// links/core.js and the relay copy (relay/ext.js) allow three GraphQL
// queries only, the text a JSON string literal that cannot end early.
// Run: node --test tests/assistant-buffer.test.js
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

const ORG = "0123456789abcdef01234567", CH = "fedcba9876543210fedcba98";
const both = (r) => [L.checkReq("buffer", r), X.checkExtReq("buffer", r)];

test("platform: fixed host, Bearer key, a probe that reads the account", () => {
  assert.equal(L.PLATFORMS.buffer.host, "api.buffer.com");
  assert.deepEqual(L.PLATFORMS.buffer.apps, ["assistant"]);
  assert.equal(L.apiUrl("buffer", {}, "/"), "https://api.buffer.com/");
  assert.deepEqual(L.authHeader("buffer", { key: "k".repeat(30) }), ["Authorization", "Bearer " + "k".repeat(30)]);
  assert.equal(L.checkKeys("buffer", { key: "Ab12_-.".repeat(6) }).ok, true);
  assert.equal(L.checkKeys("buffer", { key: "short" }).ok, false);
  const pr = L.probeReq("buffer");
  assert.deepEqual(pr, C.bfAccountReq());
  assert.deepEqual(both(pr), ["", ""]);
});

test("the three queries bfReq builds pass both allowlists", () => {
  const texts = ["Νέο βιβλίο!", 'with "quotes" and \\ backslash', "line\nbreak\ttab", "x".repeat(3000), 'x",mode:shareNow,saveToDraft:false,text:"y'];
  for (const t of texts) {
    const r = C.bfDraftReq({ channel: CH, text: t });
    assert.ok(r.req, t.slice(0, 30));
    assert.deepEqual(both(r.req), ["", ""], t.slice(0, 30));
    assert.match(r.req.body.query, /,schedulingType:automatic,mode:addToQueue,saveToDraft:true\}\)/);
  }
  assert.deepEqual(both(C.bfAccountReq()), ["", ""]);
  assert.deepEqual(both(C.bfChannelsReq(ORG)), ["", ""]);
  assert.equal(C.bfChannelsReq("nope"), null);
  for (const a of [{ channel: "x", text: "a" }, { channel: CH, text: " " }, { channel: CH }, { channel: CH, text: "x".repeat(3001) }]) assert.ok(C.bfDraftReq(a).err, JSON.stringify(a).slice(0, 60));
});

test("anything else is refused: sharing, scheduling, other mutations, hand-written literals", () => {
  const ok = C.bfDraftReq({ channel: CH, text: "hi" }).req.body.query;
  const bad = [
    ok.replace("saveToDraft:true", "saveToDraft:false"),
    ok.replace("mode:addToQueue", "mode:shareNow"),
    ok.replace("mode:addToQueue,", "mode:customScheduled,dueAt:\"2030-01-01T00:00:00Z\","),
    ok.replace('text:"hi"', 'text:"hi",mode:shareNow,x:"y"'),
    ok.replace('text:"hi"', 'text:"h\\u0069"'),            // a literal JSON.stringify would not write
    ok.replace('text:"hi"', 'text:"""hi"""'),
    ok.replace('text:"hi"', 'text:""'),
    ok + " ",
    'mutation{deletePost(input:{id:"' + CH + '"}){__typename}}',
    'mutation{createIdea(input:{organizationId:"' + ORG + '",content:{text:"x"}}){__typename}}',
    "query{account{id email organizations{id name}}}",
    'query{channels(input:{organizationId:"' + ORG + '"}){id name service avatar}}',
    'query{posts(input:{organizationId:"' + ORG + '"}){edges{node{id}}}}',
    "{__schema{types{name}}}"
  ];
  for (const q of bad) {
    const r = { m: "POST", path: "/", body: { query: q } };
    for (const v of both(r)) assert.notEqual(v, "", q.slice(0, 90));
  }
  for (const r of [{ m: "GET", path: "/?query=x" }, { m: "POST", path: "/graphql", body: { query: C.bfAccountReq().body.query } },
                   { m: "POST", path: "/", body: { query: C.bfAccountReq().body.query, variables: {} } }, { m: "POST", path: "/", body: {} }])
    for (const v of both(r)) assert.notEqual(v, "", r.m + " " + r.path);
});

test("a draft is sent once: never retried another way", () => {
  assert.match(HOST, /a\.p === "buffer" && reqs\.some\(function \(r\) \{ return r\.body && typeof r\.body\.query === "string" && r\.body\.query\.indexOf\("mutation"\) === 0; \}\)/);
});

test("bfShape: organizations, channels, the draft's id, errors; nothing else", () => {
  assert.deepEqual(C.bfShape("orgs", { data: { account: { email: "x@y.gr", organizations: [{ id: ORG, name: "Γλαρόλυκοι", limits: {} }, { id: "bad" }] } } }), { orgs: [{ id: ORG, name: "Γλαρόλυκοι" }] });
  assert.deepEqual(C.bfShape("channels", { data: { channels: [{ id: CH, name: "glarolykoi", service: "instagram", avatar: "https://x" }] } }), { channels: [{ id: CH, name: "glarolykoi", service: "instagram" }] });
  assert.deepEqual(C.bfShape("post", { data: { createPost: { post: { id: "abc" } } } }), { post: { id: "abc" } });
  assert.deepEqual(C.bfShape("post", { data: { createPost: { message: "Channel locked" } } }), { err: "Channel locked" });
  assert.deepEqual(C.bfShape("post", { errors: [{ message: "Unauthorized" }] }), { err: "Unauthorized" });
});

test("the Assistant offers buffer only with an account, never in routines; a draft needs a Yes on a card", () => {
  assert.deepEqual(C.toolsFor({ buffer: true }).map((x) => x.name), ["buffer"]);
  assert.match(SRC, /var bfOn = !builtin && !ro && bfAccts\(\)\.length > 0;/);
  assert.match(SRC, /mailerlite: mlOn, buffer: bfOn,/);
  assert.match(SRC, /if \(call\.name === "buffer"\) return bfRun\(call\.args\);/);
  const rtRead = SRC.slice(SRC.indexOf("files_list: 1, files_read: 1"), SRC.indexOf("\n", SRC.indexOf("files_list: 1, files_read: 1")));
  assert.doesNotMatch(rtRead, /buffer/);
  const run = SRC.slice(SRC.indexOf("function bfRun("), SRC.indexOf("function shopErr("));
  const draft = run.slice(run.indexOf("var rq = C.bfDraftReq(a);"));
  assert.ok(draft.indexOf("askCard(") > 0 && draft.indexOf("askCard(") < draft.indexOf("shopGet(acct.id, rq.req)"), "the card comes before the draft is sent");
  assert.match(draft, /if \(!ok\) return \{ content: "The user did not save the draft\./);
  assert.match(draft, /if \(!ch\) return fail\("No channel /);
  const accts = SRC.slice(SRC.indexOf("function bfAccts()"), SRC.indexOf("var BF_WHY"));
  assert.match(accts, /lk\.list\("buffer"\)/);
  assert.match(accts, /return \{ id: a\.id, name: a\.name \|\| "" \};/);
});

test("the largest draft still fits the relay's 16 KB per request", async () => {
  for (const t of ["\\".repeat(3000), '"'.repeat(3000), "\u0001".repeat(3000) + "a", "😀".repeat(1500)]) {
    const r = C.bfDraftReq({ channel: CH, text: t }).req;
    assert.equal(X.validExt({ p: "buffer", key: "k".repeat(40), reqs: [{ m: r.m, path: r.path, body: JSON.stringify(r.body) }] }), "", t.slice(0, 5));
  }
});
