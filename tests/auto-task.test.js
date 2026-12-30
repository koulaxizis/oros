"use strict";
// NOTIF-TASK K2 (Chris 2026-12-27): «Where tasks go». The step "task"
// goes to To-Do, a Kanban board or a new note, as the person chose
// (dest, synced with the rules, LWW by m); ready-made rules turn the
// reminders and events of every app into tasks.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../automations/core.js");

test("a task step is cleaned and needs a text", () => {
  assert.deepEqual(C.cleanAction({ a: "task", text: "  Call\nthe printer " }), { a: "task", text: "Call the printer" });
  assert.equal(C.cleanAction({ a: "task", text: "  " }), null);
  assert.equal(C.cleanAction({ a: "task" }), null);
});

test("dest is cleaned: only the three places, fields of its kind only", () => {
  assert.equal(C.cleanDest({ to: "mail" }), null);
  assert.equal(C.cleanDest(null), null);
  assert.deepEqual(C.cleanDest({ to: "todo", list: " Δουλειά ", board: "x", m: 5 }), { to: "todo", m: 5, list: "Δουλειά" });
  assert.deepEqual(C.cleanDest({ to: "card", board: "Βιβλία", column: "Νέα", list: "x", m: 2 }), { to: "card", m: 2, board: "Βιβλία", column: "Νέα" });
  assert.deepEqual(C.cleanDest({ to: "note", board: "x", m: 1 }), { to: "note", m: 1 });
  assert.deepEqual(C.destOf(C.empty()), { to: "todo", m: 0 });
});

test("a task opens the app dest names, prefilled, with {text}", () => {
  const at = new Date(2026, 11, 27, 10).getTime();
  const step = { a: "task", text: "Order: {text}" };
  assert.deepEqual(C.call(step, at, "en", "Automations", "Paper A4"),
    { fn: "openAt", app: "todo", arg: { addItems: { from: "Automations", items: [{ text: "Order: Paper A4" }] } } });
  assert.deepEqual(C.call(step, at, "en", "Automations", "Paper A4", "", { to: "todo", list: "Shop", m: 1 }).arg.addItems.newList, "Shop");
  assert.deepEqual(C.call(step, at, "en", "A", "Paper A4", "", { to: "card", board: "Βιβλία", column: "Νέα", m: 1 }),
    { fn: "openAt", app: "kanban", arg: { asNew: { title: "Order: Paper A4", board: "Βιβλία", column: "Νέα" } } });
  assert.deepEqual(C.call(step, at, "en", "A", "Paper A4", "", { to: "note", m: 1 }),
    { fn: "openAt", app: "notes", arg: { add: { title: "Order: Paper A4", text: "Order: Paper A4" } } });
  assert.equal(C.needs(step), "todo");
  assert.equal(C.needs(step, { to: "card" }), "kanban");
  assert.equal(C.needs(step, { to: "note" }), "notes");
  const rule = C.cleanRule({ id: "r1", m: 1, on: true, when: { t: "open" }, "do": [step] });
  assert.equal(C.runnable(rule, ["todo"]), true);
  assert.equal(C.runnable(rule, ["todo"], { to: "card" }), false);
  assert.deepEqual(C.pending(rule), rule["do"]);
  assert.equal(C.actText(step, "el"), "νέα εργασία");
});

test("dest syncs: newest wins, merge is symmetric, rules untouched", () => {
  const a = C.setDest(C.put(C.empty(), { name: "x", on: true, when: { t: "open" }, "do": [{ a: "task", text: "t" }] }, 10).data, { to: "card", board: "B" }, 100);
  const b = C.setDest(C.empty(), { to: "note" }, 200);
  const ab = C.merge(a, b), ba = C.merge(b, a);
  assert.equal(C.serialize(ab), C.serialize(ba));
  assert.equal(ab.dest.to, "note");
  assert.equal(ab.rules.length, 1);
  // a tie goes to the larger JSON on both sides
  const t1 = C.setDest(C.empty(), { to: "todo" }, 300), t2 = C.setDest(C.empty(), { to: "card" }, 300);
  assert.equal(C.serialize(C.merge(t1, t2)), C.serialize(C.merge(t2, t1)));
  // a list without dest keeps the other's
  assert.equal(C.merge(C.empty(), a).dest.board, "B");
  // a bad dest clears it
  assert.equal(C.setDest(a, { to: "bad" }, 400).dest, undefined);
});

test("ready-made task rules for every app's reminders, in both languages", () => {
  for (const lang of ["en", "el"]) {
    const ts = C.templates(lang).filter((x) => /-task$/.test(x.id));
    assert.ok(ts.length >= 16, "task templates " + ts.length);
    ts.forEach((x) => {
      const r = C.cleanRule(Object.assign({}, x.rule, { id: "x", m: 1 }));
      assert.ok(r, x.id);
      assert.equal(r["do"][0].a, "task");
      assert.ok(x.name && !/^tpl\./.test(x.name), x.id + " has a name in " + lang);
      assert.ok(!/@tpl/.test(r["do"][0].text), x.id + " text");
    });
    const claude = ts.find((x) => x.id === "claude-task").rule;
    const sig = { kind: "notice", name: "programs", key: "k1", text: "Claude: thread done" };
    assert.ok(C.matches(C.cleanRule(Object.assign({}, claude, { id: "c", m: 1, on: true })), sig, Date.now()));
    assert.equal(C.matches(C.cleanRule(Object.assign({}, claude, { id: "c", m: 1, on: true })), Object.assign({}, sig, { text: "Steam: update" }), Date.now()), null);
  }
});

test("K3: every app that posts reminders from the shell has a task rule (personal apps aside)", () => {
  const fs = require("fs"), path = require("path");
  const src = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  const ns = new Set();
  const re = /ns: "([a-z]+)",[\s\S]{0,120}?type: "reminder"/g;
  let m;
  while ((m = re.exec(src))) ns.add(m[1]);
  // personal apps (Gate's list), orOS itself, apps whose reminder is the thing to do already,
  // and those that have their own task rule under another name
  const skip = new Set(["baby", "diary", "habits", "health", "together", "water", "mood", "cycle", "system",
    "calendar", "weather", "typing", "minimalism", "maps", "todo"]);
  const own = { files: "doc-renew", stock: "stock-low" };
  const ids = new Set(C.templates("en").map((x) => x.id));
  const missing = [...ns].filter((k) => !skip.has(k) && !ids.has(k + "-task") && !ids.has(own[k]));
  assert.deepEqual(missing, []);
  assert.ok(ns.size >= 20, "found " + ns.size);
});

test("K4: a webhook's claude.ai link (url, thread_url, open.claude) and the claude.run event", () => {
  const H = require("../automations/hookin.js");
  assert.equal(H.linkOf({ text: "x", url: "https://claude.ai/code/session_1" }), "https://claude.ai/code/session_1");
  assert.equal(H.linkOf({ thread_url: " https://claude.ai/code/project/p?thread=t " }), "https://claude.ai/code/project/p?thread=t");
  assert.equal(H.linkOf({ open: { claude: "https://claude.ai/chat/abc" } }), "https://claude.ai/chat/abc");
  assert.equal(H.linkOf({ url: "https://evil.example/x" }), "");
  assert.equal(H.linkOf({ url: "javascript:alert(1)" }), "");
  assert.equal(H.linkOf({ url: "https://claude.ai/<script>" }), "");
  assert.equal(H.linkOf(null), "");
  assert.ok(C.EVENTS.includes("claude.run"));
  const w = C.cleanWhen({ t: "event", ev: "claude.run" });
  assert.deepEqual(w, { t: "event", ev: "claude.run" });
  assert.match(C.whenText(w, "el"), /ρουτίνα του Claude/);
});
