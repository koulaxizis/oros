// B4 (automations survey, Glarolykoi + BabyLand; Mail thread OK
// 2026-12-25): mail.in and mail.noreply.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../automations/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const DAY = 86400000, T = 1.8e12;

test("mail.in: a word on sender and subject, and only with an attachment", () => {
  assert.deepEqual(C.cleanWhen({ t: "event", ev: "mail.in", att: true, word: "lexifly" }), { t: "event", ev: "mail.in", word: "lexifly", att: true });
  assert.equal(C.cleanWhen({ t: "event", ev: "mail.in", att: "yes" }).att, undefined);
  const r = C.cleanRule({ id: "m1", name: "x", on: true, m: 1, when: { t: "event", ev: "mail.in", att: true, word: "χειρόγραφο" }, "do": [{ a: "notify", text: "{text}" }] });
  const sig = (att, text) => ({ kind: "event", name: "mail.in", key: "mailin:a:1:7", text, att });
  assert.equal(C.matches(r, sig(false, "Ann · Χειρόγραφο"), T), null, "no attachment");
  assert.ok(C.matches(r, sig(true, "Ann · Χειρόγραφο"), T));
  assert.equal(C.matches(r, sig(true, "Ann · Προσφορά"), T), null);
  assert.match(C.whenText(r.when, "en"), /^When a new e-mail arrives in Mail \(with an attachment\)/);
});

test("mailText: sender and subject only, codes hidden, at most 200", () => {
  assert.equal(C.mailText({ name: "Ann", addr: "ann@lexifly.com" }, "Προσφορά"), "Ann <ann@lexifly.com> \u00b7 Προσφορά");
  assert.equal(C.mailText({ name: "", addr: "no@x.gr" }, ""), "no@x.gr");
  assert.equal(C.mailText({ addr: "bank@x" }, "Your verification code is 482913"), "bank@x \u00b7 Your verification code is \u2022\u2022\u2022\u2022");
  assert.equal(C.mailText("x", "κωδικός επαλήθευσης: 1234"), "x \u00b7 κωδικός επαλήθευσης: \u2022\u2022\u2022\u2022");
  assert.ok(C.mailText("a", "b".repeat(500)).length <= 200);
});

test("mail.noreply: sent messages wait, a reply ends the wait, old ones go", () => {
  let d = C.awaitAdd(null, "<a@x>", "Ann <ann@x.gr>", "Προσφορά", T);
  d = C.awaitAdd(d, "not-an-id", "B", "s", T);
  d = C.awaitAdd(d, "<b@x>", "Bob", "Τιμές", T + 2 * DAY);
  assert.deepEqual(Object.keys(d).sort(), ["<a@x>", "<b@x>"]);
  assert.deepEqual(C.noReplyList(d, T + 3 * DAY), [
    { key: "noreply:<a@x>", text: "Ann <ann@x.gr> \u00b7 Προσφορά", n: 3 },
    { key: "noreply:<b@x>", text: "Bob \u00b7 Τιμές", n: 1 }
  ]);
  let r = C.awaitReply(d, "", "<zzz@y> <a@x>");
  assert.equal(r.hit, true);
  assert.deepEqual(C.noReplyList(r.d, T + 3 * DAY).map((x) => x.key), ["noreply:<b@x>"]);
  assert.equal(C.awaitReply(r.d, "<a@x>", "").hit, false, "already answered");
  assert.deepEqual(C.noReplyList(r.d, T + 63 * DAY), [], "older than 60 days");
  let many = null;
  for (let i = 0; i < 210; i++) many = C.awaitAdd(many, "<m" + i + "@x>", "", "", T + i);
  assert.equal(Object.keys(many).length, 200);
  assert.ok(!many["<m0@x>"] && many["<m209@x>"], "the oldest go first");
  const rule = C.cleanRule({ id: "n1", name: "x", on: true, m: 1, when: { t: "event", ev: "mail.noreply", days: 5 }, "do": [{ a: "mail", subject: "Re: {text}", body: "" }] });
  assert.equal(rule.when.days, 5);
  assert.equal(C.matches(rule, { kind: "event", name: "mail.noreply", key: "noreply:<a@x>", text: "", n: 4 }, T), null);
  assert.ok(C.matches(rule, { kind: "event", name: "mail.noreply", key: "noreply:<a@x>", text: "", n: 5 }, T));
  assert.equal(C.cleanWhen({ t: "event", ev: "mail.noreply" }).days, 3);
});

test("Mail fills the list and tells Automations, never from the Gate frame", () => {
  const mail = read("mail/mail.js");
  assert.match(mail, /if \(GATE_MODE \|\| !mid\) return;/);
  assert.match(mail, /awaitReply\(msg\.messageId, firstTo\(d\), d\.subject\)/);
  assert.match(mail, /awaitReply\(rec\.job\.mid, rec\.job\.to, rec\.job\.subj\)/);
  assert.match(mail, /mid: b\.msg\.messageId \|\| "", to: firstTo\(d\)/);
  const nt = read("mail/notify.js");
  assert.match(nt, /autoFor\(acct, out\.newer, out\.fresh\.filter/);
  assert.match(nt, /E\.emit\("mail\.in", "mailin:" \+ acct\.id/);
  assert.match(nt, /awaitSent\(j\);/);
  assert.doesNotMatch(nt.slice(nt.indexOf("function autoFor"), nt.indexOf("function emitFor")), /relay\(|fetch\(/, "nothing leaves the device");
  assert.match(read("mail/mime.js"), /references: h1\(hm, "references"\)/);
  const host = read("automations/host.js");
  assert.match(host, /C\.noReplyList\(readJSON\(C\.AWAIT_KEY\), now\)/);
  assert.match(host, /if \(ref && ref\.att === true\) sig\.att = true;/);
  const app = read("automations/app.js");
  assert.equal((app.match(/"f\.daysWait": /g) || []).length, 2);
  assert.match(read("automations/index.html"), /id="f-att"/);
  const as = read("assistant/core.js");
  assert.match(as, /"mail\.in", "mail\.noreply"\]/);
  assert.match(as, /wn\.event === "mail\.in" && wn\.attachment_only === true/);
});
