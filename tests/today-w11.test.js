// Πίνακας W11 (BR-TODAY-32, DASH-READ): orOS Gate and the Assistant read
// the whole Dashboard (app_summary app "dashboard"), only rows of the
// apps they may read, only while orOS is open.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

// The shell side, with two providers and the real agg.js / signal.js / cash.js.
function shell(store) {
  const ctx = { console, Promise, Date, Math, JSON, setTimeout, clearTimeout, navigator: { onLine: true } };
  ctx.window = ctx;
  ctx.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  ctx.document = { createElement: () => ({}), head: { appendChild(el) { setTimeout(() => { if (el.onload) el.onload(); }, 0); } } };
  ctx.orosSync = { registerSlice() {}, onAutoSync() {} };
  vm.createContext(ctx);
  ["today/agg.js", "today/signal.js", "today/cash.js"].forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.orosTodayProviders = [
    { id: "todo", collect: (c) => [{ id: "t1", due: c.addDays(c.today, -1), kind: "task", title: "Late task", target: {} },
                                   { id: "t2", due: c.today, kind: "task", title: "Today task", target: {} }] },
    { id: "diary", collect: (c) => [{ id: "d1", due: c.today, kind: "task", title: "Secret diary line", target: {} }] },
    { id: "budget", collect: () => [], cash: () => ({ cur: "EUR", start: 10000, other: 0, moves: [{ d: ctx.OrosTodayAgg.addDays(ctx.OrosTodayAgg.ymdOf(new Date()), 3), a: -25000, t: "Rent", app: "budget" }] }) }
  ];
  const apps = [{ id: "todo", name: "To-Do", type: "internal", url: "todo/", today: "today.js" }, { id: "diary", name: "Diary", type: "internal", url: "diary/", today: "today.js" }, { id: "budget", name: "Budget", type: "internal", url: "budget/", today: "today.js" }];
  ctx.orosTodayEnv = { apps: () => apps, lang: () => "en", version: "" };
  vm.runInContext(read("today/host.js"), ctx, { filename: "today/host.js" });
  return ctx;
}

test("board: only the reader's apps, «ΤΩΡΑ» ranked, cash with or without amounts", async () => {
  const store = {};
  const ctx = shell(store);
  const out = JSON.parse(JSON.stringify(await ctx.orosToday.board(["todo", "budget"])));
  const titles = JSON.stringify(out);
  assert.ok(!titles.includes("Secret diary"), "an app the reader may not read is left out");
  assert.deepEqual(out.now.map((x) => x.title), ["Late task", "Today task"]);
  assert.equal(out.late.length, 1);
  assert.equal(out.cash.now, 100);
  assert.equal(out.cash.in_30_days, -150);
  assert.ok(out.cash.below_zero_on);
  store["oros-today-attn"] = JSON.stringify({ hide: 1 });
  const hid = await ctx.orosToday.board(["todo", "budget"]);
  assert.equal(hid.cash.hidden_amounts, true);
  assert.ok(!("now" in hid.cash) && !("next" in hid.cash), "Hide amounts: no amounts");
  const noCash = await ctx.orosToday.board(["todo"]);
  assert.equal(noCash.cash, undefined, "Budget not readable: no cash");
});

test("host.js: board keeps only allowed rows, Hide amounts, cash only for Budget/Billing readers", () => {
  const h = read("today/host.js");
  assert.match(h, /function board\(ids\)/);
  assert.match(h, /function keep\(r\) \{ return r && allow\[r\.app\]; \}/);
  assert.match(h, /var wantCash = allow\.budget \|\| allow\.invoices;/);
  assert.match(h, /cash\(30, Object\.keys\(allow\)\)/);
  assert.match(h, /if \(f && hide\) out\.cash = \{ hidden_amounts: true/);
  assert.match(h, /\(!Array\.isArray\(only\) \|\| only\.indexOf\(a\.id\) >= 0\)/);
  assert.match(h, /board: board,/);
});

test("orOS Gate: app_summary dashboard on the device only, okIds only, list_apps note", () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(name === "app_summary" && args\.app === "dashboard"\) return dashRun\(okIds\);/);
  assert.match(g, /T\.board\(okIds\)/);
  assert.match(g, /dashboard: dashHost\(\) && ok\.length \? DASH_NOTE : undefined/);
  assert.match(g, /args\.app === "cards" \|\| args\.app === "dashboard"\);/, "answered by the gate itself, not the app frame");
  const r = read("relay/gate.js");
  assert.match(r, /dashboard \(when list_apps names it\): the owner's whole Dashboard now/);
  assert.match(r, /only while orOS is open\."/);
});

test("Assistant parity: list_apps and app_summary dashboard with the consent card; strings EN/EL/DE", () => {
  const a = read("assistant/assistant.js");
  assert.match(a, /dashHost\(\) \? \[\{ id: "dashboard", name: t\("dash\.name"\), summary: true \}\]/);
  assert.match(a, /if \(args && args\.app === "dashboard"\) return dashSummary\(apps\);/);
  assert.match(a, /\(always \? Promise\.resolve\(true\) : askSummary\(name, lines\)\)[\s\S]{0,300}"dashboard"/);
  ["dash.name", "dash.counts"].forEach((k) => {
    assert.equal(a.split('"' + k + '":').length - 1, 2, k);
    assert.ok(read("i18n/de/assistant.js").includes('"' + k + '":'), k + " DE");
  });
  assert.match(read("today/help.en.txt"), /Claude through orOS Gate can read the whole Dashboard/);
  assert.match(read("today/help.el.txt"), /το Claude μέσω του orOS Gate μπορούν να διαβάσουν όλο τον Πίνακα/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-32 · Πίνακας W11/);
});
