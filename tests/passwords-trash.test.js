// Passwords: trash (PW-K7), breach check (PW-K8), security check (PW-K9).
// pmcore's trash merges like an edit and older builds keep it; every
// list reads live(); the breach check sends only a 5-character SHA-1
// prefix, with padding, and only when turned on.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const PC = require(path.join(ROOT, "passwords", "pmcore.js"));
const DAY = 86400000;

function one(m) {
  const s = PC.upsert(PC.emptySnap(), { id: "00000000000000aa", title: "Bank", pw: "x", m: m || 1000 });
  return s;
}

test("PW-K7 trash: moveToTrash keeps the entry, live() leaves it out, restore brings it back", () => {
  let s = one();
  s = PC.moveToTrash(s, "00000000000000aa", 5000);
  assert.equal(s.e.length, 1);
  assert.equal(PC.live(s.e).length, 0);
  assert.equal(PC.trashed(s.e).length, 1);
  assert.equal(PC.trashedAt(s.e[0]), 5000);
  assert.equal(s.e[0].m, 5000);
  assert.equal(PC.moveToTrash(s, "00000000000000aa", 6000), s, "twice changes nothing");
  const r = PC.restore(s, "00000000000000aa", 7000);
  assert.equal(PC.live(r.e).length, 1);
  assert.equal(r.e[0].x, undefined, "no empty x left");
  assert.equal(r.e[0].m, 7000);
  // a time before the entry's m still moves it forward
  const late = PC.moveToTrash(one(9000), "00000000000000aa", 100);
  assert.equal(late.e[0].m, 9001);
});

test("PW-K7 trash: merges like an edit, both ways the same; an older entry loses, a newer edit wins", () => {
  const base = one(1000);
  const tr = PC.moveToTrash(base, "00000000000000aa", 5000);
  const a = PC.mergeSnap(tr, base), b = PC.mergeSnap(base, tr);
  assert.equal(PC.canon(a), PC.canon(b));
  assert.equal(PC.trashed(a.e).length, 1);
  const edited = PC.upsert(base, Object.assign({}, base.e[0], { title: "Bank 2", m: 8000 }));
  const m = PC.mergeSnap(tr, edited);
  assert.equal(PC.live(m.e).length, 1, "an edit after the delete wins");
  // other x keys stay
  const withX = PC.upsert(PC.emptySnap(), { id: "00000000000000bb", m: 1000, x: { future: 1 } });
  const t2 = PC.restore(PC.moveToTrash(withX, "00000000000000bb", 2000), "00000000000000bb", 3000);
  assert.deepEqual(t2.e[0].x, { future: 1 });
});

test("PW-K7 trash: due after 30 days, then a tomb", () => {
  let s = PC.moveToTrash(one(), "00000000000000aa", 10 * DAY);
  assert.equal(PC.TRASH_DAYS, 30);
  assert.deepEqual(PC.trashDue(s, 39 * DAY), []);
  assert.deepEqual(PC.trashDue(s, 40 * DAY), ["00000000000000aa"]);
  s = PC.remove(s, "00000000000000aa", 40 * DAY);
  assert.equal(s.e.length, 0);
  assert.ok(s.d["00000000000000aa"] >= 10 * DAY);
});

test("PW-K7 pages: lists read live(), delete goes to the trash, the sweep waits for a settle, the add-on fills live only", () => {
  const pm = read("passwords", "pmapp.js");
  assert.match(pm, /function entries\(\) \{ return snap \? PC\.live\(snap\.e\) : \[\]; \}/);
  assert.match(pm, /save\(function \(s\) \{ return PC\.moveToTrash\(s, e\.id\); \}\)/);
  assert.match(pm, /enqueue\(settle\)\.then\(function \(\) \{ render\(\); dueSoon\(\); trashSweep\(\); \}/);
  assert.match(pm, /afSoon\(\); dueSoon\(\); trashSweep\(\);/);
  assert.match(pm, /st\.mtime < limit/, "only old unnamed photo files go");
  assert.match(read("extension", "pmvault.js"), /entries: PC\.live\(PC\.normSnap\(snap\)\.e\)/);
  assert.equal(read("extension", "pm", "pmcore.js"), read("passwords", "pmcore.js"), "the add-on's copy is current");
});

test("PW-K8 breach check: off by default, 5 hex of SHA-1 with padding, no cookies, forgotten at Lock", () => {
  const pm = read("passwords", "pmapp.js");
  assert.match(pm, /var HIBP_KEY = "oros-passwords-hibp", HIBP_URL = "https:\/\/api\.pwnedpasswords\.com\/range\/";/);
  assert.match(pm, /function hibpOn\(\) \{ try \{ return localStorage\.getItem\(HIBP_KEY\) === "1"; \}/);
  assert.match(pm, /hibpRange\(h\.slice\(0, 5\)\)/);
  assert.match(pm, /map\[h\.slice\(5\)\]/);
  assert.match(pm, /headers: \{ "Add-Padding": "true" \}, credentials: "omit", referrerPolicy: "no-referrer"/);
  assert.match(pm, /pending = null; pwned = \{\}; pwnRange = \{\};/);
  // nothing but the range URL ever sees a password-derived value
  const fetches = pm.match(/fetch\(/g) || [];
  assert.equal(fetches.length, 1);
  assert.match(pm, /if \(hibpOn\(\)\) run\(\);/, "the check runs only when on");
  for (const f of ["CREDITS.md"]) assert.match(read(f), /pwnedpasswords|Pwned Passwords/);
  assert.match(read("shell.js"), /k: "cr\.hibp"/);
});

test("PW-K7…K9 strings in EN, EL and DE; help in all three", () => {
  const pm = read("passwords", "pmapp.js"), de = read("i18n", "de", "passwords.js");
  const keys = ["v.trashConfirm", "v.trashed", "m.check", "m.trash", "tr.title", "tr.hint", "tr.restore", "tr.now", "tr.emptyAll",
                "set.hibp", "set.hibpHint", "ck.title", "ck.pwned", "ck.reused", "ck.weak", "ck.http", "ck.exp", "ck.checking", "ck.offline"];
  for (const k of keys) {
    assert.equal(pm.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  }
  assert.match(read("passwords", "help.en.txt"), /## Security check/);
  assert.match(read("passwords", "help.el.txt"), /## Έλεγχος ασφάλειας/);
  assert.match(read("i18n", "de", "help", "passwords.txt"), /## Sicherheitscheck/);
});
