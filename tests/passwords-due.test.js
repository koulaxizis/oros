// Passwords PW-K4: expiry dates for Calendar and Today, only when
// turned on (passwords/pmdue.js, passwords/today.js, calendar feed
// lbl-feed-pass). The list holds the entry id, the kind and the date,
// never a title, a number or a name; it is a device-local key, never a
// sync slice; Today's agenda never hands it to the Assistant or Gate;
// the Passwords list has an "Expiring" filter.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const K = require(path.join(ROOT, "passwords", "pmkinds.js"));
const D = require(path.join(ROOT, "passwords", "pmdue.js"));
const P = require(path.join(ROOT, "passwords", "today.js"));

function entry(id, kind, data, title) {
  const pre = "oros:" + K.PRE[kind] + ".";
  return { id, title: title || "Secret title", urls: [], tags: [], notes: "",
    fields: [{ n: "oros:k", v: kind }].concat(Object.keys(data).map((k) => ({ n: pre + k, v: data[k] }))) };
}

const LIST = [
  entry("p1", "passport", { last: "PAPADOPOULOU", num: "AB1234567", exp: "2027-01-20" }, "Maria passport"),
  entry("c1", "card", { holder: "MARIA P", num: "4111111111111111", exp: "01/27" }, "Visa gold"),
  entry("i1", "identity", { first: "Maria", idexp: "2026-12-30", passexp: "2031-05-04", tax: "123456789" }),
  entry("w1", "wifi", { ssid: "Home", pw: "x" }),
  entry("l1", "login", {})
];
const TODAY = "2026-12-12";

test("rows: id, kind and date only; identity documents by their field", () => {
  const raw = D.rowsOf(LIST, K, 1);
  assert.equal(raw.v, 1);
  assert.deepEqual(raw.rows, [
    { id: "i1", k: "idcard", d: "2026-12-30" },
    { id: "p1", k: "passport", d: "2027-01-20" },
    { id: "c1", k: "card", d: "2027-01-31" },
    { id: "i1", k: "passport", d: "2031-05-04" }
  ]);
  const text = JSON.stringify(raw);
  for (const secret of ["Maria", "MARIA", "PAPADOPOULOU", "AB1234567", "4111", "123456789", "Visa", "Secret", "Home"]) {
    assert.ok(!text.includes(secret), secret + " must not be in the list");
  }
});

test("alerts: 60 days ahead to 7 days late, nearest first; lines in EN, EL, DE", () => {
  const raw = D.rowsOf(LIST, K, 1);
  const a = D.alerts(raw, TODAY);
  assert.deepEqual(a.map((x) => [x.k, x.left]), [["idcard", 18], ["passport", 39], ["card", 50]]);
  assert.equal(D.line(a[0], "en"), "ID card expires in 18 days");
  assert.equal(D.line(a[1], "el"), "Διαβατήριο: λήγει σε 39 μέρες");
  assert.equal(D.line(a[2], "de"), "Zahlungskarte läuft in 50 Tagen ab");
  assert.equal(D.line({ k: "passport", left: 0 }, "en"), "Passport expires today");
  assert.equal(D.line({ k: "passport", left: -1 }, "en"), "Passport expired yesterday");
  assert.equal(D.alerts(raw, "2027-02-05").map((x) => x.k + x.left).join(), "card-5", "the card, 5 days late");
  assert.equal(D.alerts(raw, "2027-02-08").length, 0, "8 days late is gone");
  assert.deepEqual(D.alerts({ v: 1, rows: [{ id: "x", k: "evil", d: "2026-12-13" }, { id: 3, k: "card", d: "2026-12-13" }] }, TODAY), []);
  assert.deepEqual(D.alerts(null, TODAY), []);
});

test("Calendar rows and the Today provider", () => {
  const raw = D.rowsOf(LIST, K, 1);
  const f = D.feedRows(raw, "en");
  assert.deepEqual(f[0], { key: "i1-2026-12-30", id: "i1", day: "2026-12-30", title: "ID card expires" });
  assert.equal(D.feedRows(raw, "el")[1].title, "Διαβατήριο: λήξη");
  global.OrosPassDue = D;
  try {
    const rows = P.collect({ today: TODAY, horizon: 30, lang: "en", readJSON: (k) => (k === D.KEY ? raw : null) });
    assert.deepEqual(rows.map((r) => [r.due, r.title, r.kind]), [["2026-12-30", "ID card expires in 18 days", "task"]]);
    assert.deepEqual(P.collect({ today: TODAY, horizon: 30, lang: "en", readJSON: () => null }), []);
  } finally { delete global.OrosPassDue; }
  assert.equal(P.id, "passwords");
  assert.deepEqual(P.keys, ["oros-passwords-due"]);
});

test("Passwords writes the list only when turned on, removes it when off, never syncs it", () => {
  const src = fs.readFileSync(path.join(ROOT, "passwords", "pmapp.js"), "utf8");
  assert.match(src, /var DUE_KEY = "oros-passwords-due"/);
  assert.match(src, /function dueSoon\(\) \{\s*if \(!dueOn\(\)\) return;/);
  assert.match(src, /if \(!on\) \{ try \{ localStorage\.removeItem\(DUE_KEY\); \} catch \(e\) \{\} return; \}/);
  assert.match(src, /done\(true\); dueSet\(false\);/, "deleting the vault removes the list");
  assert.ok(!/registerSlice\([^)]*passwords-due/.test(src));
  for (const f of ["sync.js", "shell.js", "i18n.js"]) assert.ok(!fs.readFileSync(path.join(ROOT, f), "utf8").includes("oros-passwords-due"), f);
  // the "Expiring" chip, and strings in EN, EL and DE
  assert.match(src, /\["all", "fav", "totp", "weak", "reused", "exp"\]/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "passwords.js"), "utf8");
  for (const k of ["set.due", "set.dueHint", "set.dueOn", "f.exp"]) {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  }
});

test("Calendar shows the feed from the same file; Today's agenda leaves Passwords out", () => {
  const cal = fs.readFileSync(path.join(ROOT, "calendar", "calendar.js"), "utf8");
  assert.match(cal, /\{ id: "lbl-feed-pass",\s+color: "#d4a72c" \}/);
  assert.match(cal, /"lbl-feed-pass": "passwords"/);
  assert.match(cal, /\.concat\(passFeedOn\(dateStr\)\)/);
  assert.match(cal, /_openAt: \{ app: "passwords", target: \{\} \}/);
  assert.match(fs.readFileSync(path.join(ROOT, "calendar", "index.html"), "utf8"), /<script src="\.\.\/passwords\/pmdue\.js\?v=[^"]+"><\/script>/);
  assert.ok(fs.readFileSync(path.join(ROOT, "i18n", "de", "calendar.js"), "utf8").includes('"lbl.feed.pass"'));
  const host = fs.readFileSync(path.join(ROOT, "today", "host.js"), "utf8");
  assert.match(host, /NEVER_AGENDA = \{ passwords: 1, assistant: 1 \}/);
});
