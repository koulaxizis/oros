// Πίνακας W4a (BR-TODAY-24): «Ρώτα τον Πίνακα», evening briefing,
// weekly review (through the Assistant), the day read aloud (local).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../assistant/core.js");
const L = require("../today/layout.js");

test("W4a: briefing kinds and how far they look", () => {
  assert.deepStrictEqual(C.BRIEF_KINDS, ["day", "evening", "week", "ask", "plan", "meet", "weekplan", "cook"]);
  assert.strictEqual(C.briefKind("nope"), "day");
  const ids = ["todo", "calendar", "contacts", "budget", "timesheet"];
  assert.deepStrictEqual(C.briefPlan(ids), C.briefPlan(ids, "day"));          // the Briefing button stays as it was
  assert.deepStrictEqual(C.briefPlan(ids).map((x) => x.days), [2, 1, 7, 1]);
  assert.deepStrictEqual(C.briefPlan(ids, "evening").map((x) => x.days), [2, 2, 7, 2]);
  assert.deepStrictEqual(C.briefPlan(ids, "week").map((x) => x.days), [7, 7, 7, 7]);
  assert.deepStrictEqual(C.briefPlan(ids, "ask").map((x) => x.app), ["calendar", "todo", "contacts", "budget"]);
});

test("W4a: the question is plain, bounded, and answered from the shared summaries only", () => {
  assert.strictEqual(C.briefQ("  What\u0000 first?\n\n "), "What first?");
  assert.strictEqual(Array.from(C.briefQ("α".repeat(900))).length, 500);
  const data = [{ app: "todo", open: 2, items: [{ title: "Call the printer" }] }];
  const ask = C.briefText({ date: "2026-12-20", kind: "ask", q: "Τι \"πρώτα\";", data, held: ["Mail"] });
  assert.match(ask, /^\[Ask the Dashboard\]/);
  assert.ok(ask.includes(JSON.stringify("Τι \"πρώτα\";")));
  assert.match(ask, /Never change or delete anything/);
  assert.match(ask, /held back: Mail/);
  assert.match(C.briefText({ kind: "evening", data }), /^\[Evening briefing\][^\n]*at most 5 short lines/);
  assert.match(C.briefText({ kind: "week", data }), /^\[Weekly review\]/);
  assert.match(C.briefText({ kind: "ask", q: "  ", data }), /^\[Briefing\]/);   // an empty question is a briefing
  assert.match(C.briefText({ data }), /^\[Briefing\] The user pressed Briefing/);
});

test("W4a: the Ask widget is in the layout and in «Όλα»", () => {
  assert.ok(L.WIDGETS.ask);
  assert.deepStrictEqual(L.PROFILES.all.slice(0, 9), ["top", "cmd", "attn", "kpi", "quick", "btns", "focus", "goals", "ask"], "W7 puts the command bar after the top lines, W26 the number row under Attention, P1 quick entry under it, proposal 3 Focus and proposal 7 Goals after the own buttons");
  assert.deepStrictEqual(L.ids(L.defaults()).slice(0, 9), ["top", "cmd", "attn", "kpi", "quick", "btns", "focus", "goals", "ask"]);
});

test("W4a: wiring (Assistant deep link, local read aloud)", () => {
  const root = path.join(__dirname, "..");
  const as = fs.readFileSync(path.join(root, "assistant/assistant.js"), "utf8");
  assert.match(as, /startBriefing\(\{ kind: tg\.kind, q: tg\.q \}\)/);
  assert.match(as, /C\.briefPlan\(summaryIds\(apps\), kind\)/);
  const td = fs.readFileSync(path.join(root, "today/today.js"), "utf8");
  assert.match(td, /p\.__orosOpenAt\("assistant", tg\)/);
  assert.match(td, /R\.read\(\{ text: speakLines\(res\)\.join\("\\n"\), lang: LANG, app: "today" \}\)/);
  assert.ok(!/speechSynthesis/.test(td), "reading aloud goes through the shell's Read aloud (local voices only)");
});

const S = require("../today/signal.js");

test("W4b: day plan and next meeting briefings", () => {
  const ids = ["todo", "calendar", "contacts", "crm", "budget"];
  assert.deepStrictEqual(C.briefPlan(ids, "meet").map((x) => x.app), ["calendar", "crm", "contacts", "todo", "budget"]);
  assert.ok(C.briefPlan(ids, "meet").every((x) => x.days >= 2));
  assert.deepStrictEqual(C.briefPlan(ids, "plan"), C.briefPlan(ids, "day"));
  const data = [{ app: "calendar", items: [{ title: "Meeting with Eleni", time: "11:00" }] }];
  assert.match(C.briefText({ kind: "plan", data }), /^\[Day plan\]/);
  assert.match(C.briefText({ kind: "meet", data }), /^\[Next meeting\]/);
  assert.match(C.briefText({ kind: "meet", data }), /Never change or delete anything/);
});

test("W4b: «Ξεχασμένα»: own rows late two weeks or more leave Now", () => {
  const res = { today: "2026-12-20", apps: [{ id: "todo", name: "To-Do" }], groups: {
    overdue: [{ app: "todo", id: "a", kind: "task", title: "Old one", due: "2026-11-30" }, { app: "todo", id: "b", kind: "task", title: "New one", due: "2026-12-18" }],
    today: [], soon: [] } };
  const own = S.fromRows(res, {});
  assert.strictEqual(own.find((s) => s.id === "todo:a").late, 20);
  const r = S.rank([own], S.normState(null), "2026-12-20");
  assert.deepStrictEqual(r.forgotten.map((s) => s.id), ["todo:a"]);
  assert.deepStrictEqual(r.now.map((s) => s.id), ["todo:b"]);
  assert.strictEqual(r.total, 2);
  // an outside producer cannot mark something forgotten
  const ext = S.cleanList([{ id: "x", title: "X", level: "now", late: 99 }], { id: "site.example" }, false);
  assert.strictEqual(ext[0].late, undefined);
});

test("W4b: the Ask widget hands a note to the Assistant (its cards ask first)", () => {
  const td = fs.readFileSync(path.join(__dirname, "..", "today/today.js"), "utf8");
  assert.match(td, /p\.__orosOpenAt\("assistant", \{ ask: t\("k\.capPre"\) \+ q\.slice\(0, ASK_MAX\), send: 1 \}\)/);
  // the prefix makes the Assistant use its tools (needsTools)
  assert.ok(C.needsTools("Add this to the right orOS app: milk"));
  assert.ok(C.needsTools("Πρόσθεσε αυτό στη σωστή εφαρμογή του orOS: γάλα"));
  assert.ok(C.needsTools("Füge das in die richtige orOS-App ein: Milch"));
});
