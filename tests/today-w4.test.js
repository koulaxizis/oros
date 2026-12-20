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
  assert.deepStrictEqual(C.BRIEF_KINDS, ["day", "evening", "week", "ask"]);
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
  assert.deepStrictEqual(L.PROFILES.all.slice(0, 3), ["top", "attn", "ask"]);
  assert.deepStrictEqual(L.ids(L.defaults()).slice(0, 3), ["top", "attn", "ask"]);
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
