// Πίνακας W1a (today/signal.js): attention signals, contract v1
// (OROS_BIBLE.md «Πίνακας contract (PIN)», shared copy
// Claude/Κοινό/shared/pinakas/CONTRACT-v1.md). The fields, the feed,
// the local rules from every app's Today rows, snooze / «ξέρω», mutes,
// privacy areas and the ΤΩΡΑ limit.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const S = require("../today/signal.js");
const P = { id: "example.com", name: "My shop" };

test("norm: the example of the contract reads as written", () => {
  const s = S.norm({ id: "orc-order-88801-stuck", title: "Παραγγελία #88801 σε επεξεργασία 4 ημέρες", level: "now", due: "2026-12-19",
    source: "WooCommerce", area: "shop", amount: { value: 34.9, currency: "EUR" },
    link: "https://example.com/wp-admin/post.php?post=88801&action=edit", action: { label: "Άνοιγμα", kind: "open" },
    why: "Σε επεξεργασία > 3 ημέρες" }, P);
  assert.equal(s.key, "example.com/orc-order-88801-stuck");
  assert.equal(s.level, "now");
  assert.equal(s.source, "WooCommerce");
  assert.deepEqual(s.amount, { value: 34.9, currency: "EUR" });
  assert.deepEqual(s.action, { label: "Άνοιγμα", kind: "open" });
  assert.equal(s.area, "shop");
});

test("norm: required fields, unknown level → fyi, unknown fields dropped", () => {
  assert.equal(S.norm({ title: "x", level: "now" }, P), null);                 // no id
  assert.equal(S.norm({ id: "a b", title: "x" }, P), null);                    // bad id
  assert.equal(S.norm({ id: "a", title: "   " }, P), null);                  // empty title
  assert.equal(S.norm({ id: "a", title: "x" }, { id: "Bad Host" }), null);    // bad producer
  const s = S.norm({ id: "a", title: "x", level: "urgent", html: "<b>", area: "secret" }, P);
  assert.equal(s.level, "fyi");
  assert.equal(s.html, undefined);
  assert.equal(s.area, undefined);
  assert.equal(s.source, "My shop");                                          // falls back to the producer's name
});

test("norm: plain text only, cut to its length, never split inside a letter", () => {
  const s = S.norm({ id: "a", title: "α\u0000β\nγ<script>" + "δ".repeat(200), why: "w".repeat(300) }, P);
  assert.ok(!/[\u0000\n]/.test(s.title));
  assert.equal(Array.from(s.title).length, S.LEN.title);
  assert.ok(s.title.endsWith("…"));
  assert.equal(Array.from(s.why).length, S.LEN.why);
  assert.equal(S.plain("😀".repeat(50), 10), "😀".repeat(9) + "…");
});

test("due: a date, or a date-time WITH offset; anything else is ignored", () => {
  assert.equal(S.normDue("2026-12-20"), "2026-12-20");
  assert.equal(S.normDue("2026-12-20T14:00:00+02:00"), "2026-12-20T14:00:00+02:00");
  assert.equal(S.normDue("2026-12-20T14:00Z"), "2026-12-20T14:00Z");
  assert.equal(S.normDue("2026-12-20T14:00:00"), null);   // no offset
  assert.equal(S.normDue("2026-02-30"), null);
  assert.equal(S.normDue("20/12/2026"), null);
  assert.equal(S.dueDay("2026-12-20"), "2026-12-20");
});

test("amount: a number in major units, optional ISO currency; a bare number is read", () => {
  assert.deepEqual(S.normAmount(12.5), { value: 12.5 });
  assert.deepEqual(S.normAmount({ value: -3, currency: "EUR" }), { value: -3, currency: "EUR" });
  assert.deepEqual(S.normAmount({ value: 3, currency: "eur" }), { value: 3 });
  assert.equal(S.normAmount({ value: "3" }), null);
  assert.equal(S.normAmount(Infinity), null);
  assert.equal(S.normAmount(1e12), null);
});

test("link and action: https only (http only for this computer); only url/open from outside", () => {
  assert.equal(S.normUrl("javascript:alert(1)"), null);
  assert.equal(S.normUrl("data:text/html,x"), null);
  assert.equal(S.normUrl("http://example.com/"), null);
  assert.equal(S.normUrl("https://user:pw@example.com/"), null);
  assert.equal(S.normUrl("http://localhost:8080/x"), "http://localhost:8080/x");
  assert.equal(S.normUrl("https://example.com/a b"), "https://example.com/a%20b");
  const a = S.norm({ id: "a", title: "x", action: { label: "Pay", kind: "url", url: "https://pay.example/1" } }, P);
  assert.deepEqual(a.action, { label: "Pay", kind: "url", url: "https://pay.example/1" });
  assert.equal(S.norm({ id: "a", title: "x", action: { label: "Go", kind: "url", url: "javascript:x" } }, P).action, undefined);
  assert.equal(S.norm({ id: "a", title: "x", action: { label: "Open", kind: "open" } }, P).action, undefined);   // open needs a link
  // "app" (orOS writes / opens its own apps) never from outside
  assert.equal(S.norm({ id: "a", title: "x", action: { label: "Pay", kind: "app", app: "budget" } }, P).action, undefined);
  assert.equal(S.norm({ id: "a", title: "x", action: { label: "Pay", kind: "app", app: "budget" } }, { id: "oros" }, true).action.kind, "app");
});

test("parseFeed: version 1 only, producer and updated required, at most 200 items, most urgent kept", () => {
  const items = [];
  for (let i = 0; i < 250; i++) items.push({ id: "f" + i, title: "t" + i, level: i < 10 ? "now" : "fyi" });
  const f = S.parseFeed(JSON.stringify({ version: 1, producer: "routine-a", updated: "2026-12-19T10:00:00Z", ttl: 5, items }));
  assert.equal(f.ok, true);
  assert.equal(f.items.length, S.MAX_ITEMS);
  assert.equal(f.items.filter((x) => x.level === "now").length, 10);
  assert.equal(f.ttl, 60);                                                   // clamped
  assert.equal(S.parseFeed("{").err, "json");
  assert.equal(S.parseFeed({ version: 2, producer: "a", updated: "2026-12-19T10:00:00Z", items: [] }).err, "version");
  assert.equal(S.parseFeed({ version: 1, producer: "A!", updated: "2026-12-19T10:00:00Z", items: [] }).err, "producer");
  assert.equal(S.parseFeed({ version: 1, producer: "a", updated: "2026-12-19", items: [] }).err, "updated");
  assert.equal(S.parseFeed({ version: 1, producer: "a", updated: "2026-12-19T10:00:00Z" }).err, "shape");
  assert.equal(S.parseFeed("x".repeat(S.FEED_MAX_BYTES + 1)).err, "size");
  assert.equal(S.parseFeed("\ufeff" + JSON.stringify({ version: 1, producer: "a", updated: "2026-12-19T10:00:00Z", items: [] })).ok, true);
});

test("stale: ttl, else 24 h for files and 1 h for URLs; a setting wins", () => {
  const f = S.parseFeed({ version: 1, producer: "a", updated: "2026-12-19T10:00:00Z", items: [] });
  const t0 = Date.parse("2026-12-19T10:00:00Z");
  assert.equal(S.stale(f, t0 + 2 * 3600e3, "file"), false);
  assert.equal(S.stale(f, t0 + 25 * 3600e3, "file"), true);
  assert.equal(S.stale(f, t0 + 2 * 3600e3, "url"), true);
  assert.equal(S.stale(f, t0 + 2 * 3600e3, "file", 3600), true);
});

const RES = {
  today: "2026-12-19",
  apps: [{ id: "todo", name: "To-Do" }, { id: "budget", name: "Budget" }, { id: "health", name: "Health" }],
  groups: {
    info: [{ id: "w", app: "weather", kind: "info", title: "Sun" }],
    overdue: [{ id: "t1", app: "todo", kind: "task", title: "Call", due: "2026-12-16", target: { id: 1 } }],
    today: [{ id: "b1", app: "budget", kind: "task", title: "Pay rent", text: "€400", due: "2026-12-19" },
            { id: "e1", app: "calendar", kind: "event", title: "Meeting", due: "2026-12-19" },
            { id: "h1", app: "health", kind: "task", title: "Pill", due: "2026-12-19" }],
    soon: [{ day: "2026-12-20", rows: [{ id: "t2", app: "todo", kind: "task", title: "Buy", due: "2026-12-20" }] }]
  }
};
const TR = { late1: "1 day late", lateN: "{n} days late", today: "Due today", soon: "In the next days", open: "Open" };

test("fromRows: every app's task rows become signals (local rules, no AI); events and top lines stay out", () => {
  const list = S.fromRows(RES, TR);
  const keys = list.map((s) => s.key);
  assert.deepEqual(keys.sort(), ["oros/budget:b1", "oros/health:h1", "oros/todo:t1", "oros/todo:t2"]);
  const late = list.find((s) => s.key === "oros/todo:t1");
  assert.equal(late.level, "now");
  assert.equal(late.why, "3 days late");
  assert.equal(late.source, "To-Do");
  assert.deepEqual(late.action, { label: "Open", kind: "app", app: "todo", target: { id: 1 } });
  assert.equal(list.find((s) => s.key === "oros/budget:b1").title, "Pay rent · €400");
  assert.equal(list.find((s) => s.key === "oros/budget:b1").area, "money");
  assert.equal(list.find((s) => s.key === "oros/todo:t2").level, "soon");
});

test("rank: personal areas off by default, most urgent first, at most 7 ΤΩΡΑ open", () => {
  const r = S.rank([S.fromRows(RES, TR)], null, "2026-12-19");
  assert.equal(r.off, 1);                                                       // health is off for a new user
  assert.deepEqual(r.now.map((s) => s.key), ["oros/todo:t1", "oros/budget:b1"]);
  assert.deepEqual(r.rest.map((s) => s.key), ["oros/todo:t2"]);
  const on = S.setArea(null, "health", true);
  assert.equal(S.rank([S.fromRows(RES, TR)], on, "2026-12-19").off, 0);
  const many = [];
  for (let i = 0; i < 10; i++) many.push(S.norm({ id: "n" + i, title: "n" + i, level: "now" }, P));
  const r2 = S.rank([many, many], null, "2026-12-19");                       // doubles counted once
  assert.equal(r2.now.length, S.NOW_MAX);
  assert.equal(r2.folded.length, 3);
});

test("snooze: until tomorrow, until Monday, «ξέρω» until it changes; mute a source", () => {
  const s = S.norm({ id: "a", title: "x", level: "now", amount: 5 }, P);
  const today = "2026-12-19";                                                  // a Saturday
  assert.equal(S.nextMonday(today), "2026-12-21");
  assert.equal(S.nextMonday("2026-12-21"), "2026-12-28");
  let st = S.snooze(null, s, "tomorrow", today);
  assert.equal(S.rank([[s]], st, today).hidden, 1);
  assert.equal(S.rank([[s]], st, "2026-12-20").hidden, 0);
  st = S.snooze(null, s, "monday", today);
  assert.equal(S.rank([[s]], st, "2026-12-20").hidden, 1);
  assert.equal(S.rank([[s]], st, "2026-12-21").hidden, 0);
  st = S.snooze(null, s, "change", today);
  assert.equal(S.rank([[s]], st, "2027-01-30").hidden, 1);
  const changed = S.norm({ id: "a", title: "x", level: "now", amount: 6 }, P);
  assert.equal(S.rank([[changed]], st, today).hidden, 0);
  st = S.mute(null, "My shop", true);
  assert.equal(S.rank([[s]], st, today).hidden, 1);
  assert.equal(S.rank([[s]], S.mute(st, "My shop", false), today).hidden, 0);
});

test("state: normalised, ended snoozes pruned, folder kept inside Files", () => {
  const st = S.normState({ s: { k: { u: "2026-12-18" }, j: { g: "x", d: "2026-09-01" }, z: { u: "bad" } }, mute: { a: 1 }, areas: { health: 1, nope: 1 }, hide: 1, folder: "/internal/Claude/X/attention/" });
  assert.deepEqual(Object.keys(st.s).sort(), ["j", "k"]);
  assert.deepEqual(st.areas, { health: 1 });
  assert.equal(st.hide, 1);
  assert.equal(st.folder, "Claude/X/attention");
  assert.deepEqual(Object.keys(S.prune(st, "2026-12-19").s), []);
  assert.equal(S.normFolder("Claude/../secret"), "");
  assert.equal(S.normFolder("C:\\Users\\x"), "C:/Users/x");
});

test("the Today app: signals only through textContent, links open with noopener, state device-local", () => {
  const src = fs.readFileSync(path.join(ROOT, "today/attn.js"), "utf8");
  const sig = fs.readFileSync(path.join(ROOT, "today/signal.js"), "utf8");
  assert.ok(!/innerHTML/.test(sig));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
  assert.ok(!/sessionStorage|orosSync|registerSlice/.test(src));
  assert.match(src, /oros-today-attn/);
  assert.match(src, /noopener/);
  const html = fs.readFileSync(path.join(ROOT, "today/index.html"), "utf8");
  assert.match(html, /<script src="signal\.js\?v=[^"]+"><\/script>\s*<script src="attn\.js\?v=/);
  // the strings exist in EN, EL and DE
  const today = fs.readFileSync(path.join(ROOT, "today/today.js"), "utf8");
  const de = fs.readFileSync(path.join(ROOT, "i18n/de/today.js"), "utf8");
  for (const k of ["w.attn", "a.why", "a.known", "f.eVersion", "ar.personal"]) {
    assert.equal(today.split('"' + k + '"').length - 1, 2, k);
    assert.ok(de.includes('"' + k + '"'), k);
  }
});
