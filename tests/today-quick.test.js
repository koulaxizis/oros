// Πίνακας P1 (BR-TODAY-56, Chris 2026-12-21): quick entry forms on the
// Dashboard, handed to the shell, which opens the app's own form
// through the command bar's bridge. Nothing is saved before Save.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const shell = read("shell.js");

const i = shell.indexOf("  var QE_KINDS = "), j = shell.indexOf("  window.__orosQuickEntry = function");
const qe = new Function("cmdToday", shell.slice(i, j) + "\nreturn { qeData: qeData, KINDS: QE_KINDS };")(() => "2026-12-21");

test("the widget is in the layout, every tab, «Όλα» under the number row", () => {
  assert.ok(L.WIDGETS.quick);
  assert.equal(L.PROFILES.all.indexOf("quick"), L.PROFILES.all.indexOf("kpi") + 1);
  for (const tab of ["all", "money", "work", "shop", "life"]) assert.ok(L.inTab("quick", tab));
});

test("fields are cleaned into the command bar's own data shapes", () => {
  assert.deepEqual(qe.qeData("expense", { amount: "12,50", note: " Καφές\n", date: "" }), { cents: 1250, note: "Καφές", date: "2026-12-21" });
  assert.deepEqual(qe.qeData("income", { amount: "500", date: "2026-12-01" }), { cents: 50000, note: "", date: "2026-12-01" });
  assert.equal(qe.qeData("expense", { amount: "abc" }), null);
  assert.equal(qe.qeData("expense", { amount: "-3" }), null);
  assert.deepEqual(qe.qeData("todo", { text: "Κάλεσε τον Νίκο" }), { list: "", items: [{ text: "Κάλεσε τον Νίκο" }] });
  assert.equal(qe.qeData("todo", { text: "   " }), null);
  assert.deepEqual(qe.qeData("event", { title: "Οδοντίατρος", date: "2026-12-22", start: "10:30" }), { date: "2026-12-22", title: "Οδοντίατρος", start: "10:30" });
  assert.deepEqual(qe.qeData("event", { title: "X", date: "2026-12-22", start: "25:00" }), { date: "2026-12-22", title: "X" });
  assert.equal(qe.qeData("event", { title: "X", date: "tomorrow" }), null);
  assert.deepEqual(qe.qeData("note", { text: "Πρώτη γραμμή\nδεύτερη" }), { title: "Πρώτη γραμμή", text: "Πρώτη γραμμή\nδεύτερη" });
  assert.deepEqual(qe.qeData("card", { title: "Διόρθωσε την πόρτα" }), { title: "Διόρθωσε την πόρτα" });
  assert.deepEqual(Object.keys(qe.KINDS), ["expense", "income", "todo", "event", "note", "card"]);
});

test("the shell runs it through OrosCommands.call, the Dashboard never writes", () => {
  assert.match(shell, /var cmd = \{ kind: kind, app: QE_KINDS\[kind\], data: d \};\n    cmdModule\(\)\.then\(function \(\) \{ cmdRun\(cmd\); \}, function \(\) \{\}\);/);
  assert.match(shell, /!Object\.prototype\.hasOwnProperty\.call\(QE_KINDS, kind\)/);
  const tj = read("today/today.js");
  const fn = tj.slice(tj.indexOf("function quickWidget"), tj.indexOf("// Πίνακας W7: the shell's command bar"));
  assert.match(fn, /p\.__orosQuickEntry\(qeKind, f\)/);
  assert.doesNotMatch(fn, /innerHTML|fetch\(|setItem\("oros-(?!today)/);
  assert.match(tj, /if \(id === "quick"\) return quickWidget\(it\);/);
  assert.match(tj, /L\.withNew\(layout, \["quick"\], \["kpi", "attn", "cmd", "top"\]\)/);
});

test("strings in three languages, help and Bible", () => {
  const tj = read("today/today.js");
  assert.ok(tj.includes('"w.quick": "Quick entry"') && tj.includes('"w.quick": "Γρήγορη καταχώριση"'));
  assert.ok(read("i18n/de/today.js").includes('"w.quick": "Schnelleingabe"'));
  assert.ok(read("today/help.en.txt").includes("Quick entry"));
  assert.ok(read("today/help.el.txt").includes("Γρήγορη καταχώριση"));
  assert.ok(read("i18n/de/help/today.txt").includes("Schnelleingabe"));
  assert.ok(read("OROS_BIBLE.md").includes("BR-TODAY-56"));
});
