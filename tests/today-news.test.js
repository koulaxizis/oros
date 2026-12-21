// Πίνακας proposal 24 (BR-TODAY-82): Newsletter's next send and new subscribers.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the provider: next send, drafts, new subscribers per list, numbers only", () => {
  const C = require("../newsletter/core.js");
  globalThis.OrosNewsletterCore = C;
  try {
    const P = require("../newsletter/today.js");
    const now = Date.UTC(2026, 11, 21, 12), d = 86400000;
    const raw = JSON.stringify({ ver: 1,
      lists: [{ id: "list01", m: 1, name: "Readers" }, { id: "list02", m: 1, name: "Shop" }, { id: "list03", m: 1, del: 1 }],
      subs: [
        { id: "sub001", m: 1, list: "list01", email: "a@x.gr", name: "Ana", at: now - 2 * d, conf: now - 2 * d },
        { id: "sub002", m: 1, list: "list01", email: "b@x.gr", at: now - 20 * d, conf: now - 20 * d },
        { id: "sub003", m: 1, list: "list01", email: "c@x.gr", at: now - 90 * d, conf: now - 90 * d },
        { id: "sub004", m: 1, list: "list01", email: "d@x.gr", at: now - 1 * d },
        { id: "sub005", m: 1, list: "list01", email: "e@x.gr", at: now - 3 * d, conf: now - 3 * d, off: now - d },
        { id: "sub006", m: 1, list: "list02", email: "f@x.gr", at: now - 40 * d, conf: now - 40 * d }],
      issues: [
        { id: "iss001", m: 1, list: "list01", subj: "Later", st: "sched", when: now + 5 * d },
        { id: "iss002", m: 1, list: "list02", subj: "Sooner {first|friend}", st: "sched", when: now + 2 * d },
        { id: "iss003", m: 1, list: "list01", subj: "Draft", st: "draft" },
        { id: "iss004", m: 1, list: "list03", subj: "Gone list", st: "sched", when: now + d }] });
    const r = P.pulse({ readRaw: () => raw, now, today: "2026-12-21", lang: "en" });
    assert.deepEqual(r.next, { id: "iss002", list: "list02", s: "Sooner friend", when: now + 2 * d });
    assert.equal(r.sending, null);
    assert.equal(r.drafts, 1);
    assert.deepEqual(r.lists, [{ id: "list01", n: "Readers", on: 3, d7: 2, d30: 3 }, { id: "list02", n: "Shop", on: 1, d7: 0, d30: 0 }]);
    assert.doesNotMatch(JSON.stringify(r), /@|Ana/);
    assert.deepEqual(P.pulse({ readRaw: () => "", now, lang: "en" }), { next: null, sending: null, drafts: 0, lists: [] });
  } finally { delete globalThis.OrosNewsletterCore; }
});

test("the widget is on the board, reads only, opens the issue or the list", () => {
  assert.deepEqual(L.WIDGETS.news.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("news"), L.PROFILES.all.indexOf("mailcli") + 1);
  assert.equal(L.PROFILES.shop.indexOf("news"), L.PROFILES.shop.indexOf("returns") + 1);
  assert.ok(L.PROFILES.creator.includes("news"));
  assert.ok(L.inTab("news", "work") && L.inTab("news", "shop") && !L.inTab("news", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 24 (BR-TODAY-82)"), j = tj.indexOf("  // ---------- Πίνακας proposal 23 (BR-TODAY-81)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(|\.email/);
  assert.match(w, /H\.open\("newsletter", x \? \{ issue: x\.id \} : null\)/);
  assert.match(w, /H\.open\("newsletter", \{ list: l\.id \}\)/);
  assert.match(read("today/host.js"), /newsPulse: newsPulse/);
});
