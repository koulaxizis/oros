// Πίνακας W5 (BR-TODAY-26): snoozes, «ξέρω» and mutes follow the
// person through the synced "today" slice; the Android widget is the
// Dashboard with a «ΤΩΡΑ» count; the Dashboard comes first in the
// desktop menu.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const T = (iso) => Date.parse(iso);

test("an older slice keeps its exact bytes; att/mute appear only once used", () => {
  const old = A.normData({ on: { v: false, m: 5 } });
  assert.equal(JSON.stringify(Object.keys(old)), JSON.stringify(["ver", "on", "hour", "absorb", "apps"]));
  assert.deepEqual(A.attnOf(old), { s: {}, mute: {} });
  const same = A.setAttn(old, {}, {}, T("2026-12-20T10:00:00Z"));
  assert.equal(JSON.stringify(same), JSON.stringify(old), "nothing to say → no change, no upload");
});

test("a snooze on one device hides the item on the other after the merge", () => {
  const base = A.normData(null);
  const pc = A.setAttn(base, { "todo:1": { d: "2026-12-20", u: "2026-12-21" } }, { Shop: 1 }, T("2026-12-20T09:00:00Z"));
  const phone = A.merge(base, pc);
  assert.deepEqual(A.attnOf(phone), { s: { "todo:1": { d: "2026-12-20", u: "2026-12-21" } }, mute: { Shop: 1 } });
  assert.equal(JSON.stringify(A.merge(pc, phone)), JSON.stringify(phone), "merge is stable");
});

test("taking a snooze or a mute back wins over the older one (tombstones), per key", () => {
  const t0 = A.setAttn(null, { a: { d: "2026-12-20", g: "now|Pay|" }, b: { d: "2026-12-20", u: "2026-12-28" } }, { Shop: 1 }, T("2026-12-20T09:00:00Z"));
  const pc = A.setAttn(t0, { b: { d: "2026-12-20", u: "2026-12-28" } }, {}, T("2026-12-20T10:00:00Z"));      // a back, unmute
  const phone = A.setAttn(t0, { a: { d: "2026-12-20", g: "now|Pay|" }, b: { d: "2026-12-20", u: "2026-12-28" }, c: { d: "2026-12-20", u: "2026-12-22" } },
    { Shop: 1 }, T("2026-12-20T11:00:00Z"));                                                                   // c added
  const m = A.merge(pc, phone);
  assert.deepEqual(Object.keys(A.attnOf(m).s).sort(), ["b", "c"]);
  assert.deepEqual(A.attnOf(m).mute, {});
  assert.equal(m.att.a.v, 0);
  assert.equal(JSON.stringify(A.merge(phone, pc)), JSON.stringify(m), "same result in either order");
});

test("an ended snooze is left as it is (no device keeps writing it away); old entries go with a real change", () => {
  const t0 = A.setAttn(null, { a: { d: "2026-12-20", u: "2026-12-21" } }, {}, T("2026-12-20T09:00:00Z"));
  const later = A.setAttn(t0, {}, {}, T("2026-12-22T09:00:00Z"));
  assert.equal(JSON.stringify(later), JSON.stringify(t0));
  const much = A.setAttn(t0, { z: { d: "2027-03-01", u: "2027-03-02" } }, {}, T("2027-03-01T09:00:00Z"));
  assert.deepEqual(Object.keys(much.att), ["z"], "61+ days old: dropped with the next change");
});

test("bad input never reaches the slice; caps hold", () => {
  const d = A.normData({ att: { "": { v: { u: "2026-12-21" }, m: 1 }, x: { v: { u: "<b>" }, m: 1 }, y: { v: "str", m: 1 },
    ok: { v: { u: "2026-12-21", junk: 1 }, m: 2 } }, mute: { [ "s".repeat(81) ]: { v: 1, m: 1 }, Fine: { v: 2, m: 1 } } });
  assert.deepEqual(d.att, { ok: { v: { u: "2026-12-21" }, m: 2 } });
  assert.equal(d.mute, undefined);
  const s = {};
  for (let i = 0; i < 400; i++) s["k" + i] = { d: "2026-12-20", u: "2026-12-30" };
  const big = A.setAttn(null, s, {}, T("2026-12-20T09:00:00Z"));
  assert.equal(Object.keys(big.att).length, A.ATT_MAX);
});

test("the Dashboard keeps snoozes in the shell slice, the rest on the device, and hands old ones over once", () => {
  const attn = read("today/attn.js"), host = read("today/host.js");
  assert.match(host, /attn: attn,\s*\n\s*setAttn: setAttn,/);
  assert.match(attn, /MOVED_KEY = "oros-today-attn-moved"/);
  assert.match(attn, /local\.s = \{\}; local\.mute = \{\};/, "the device copy no longer keeps them once handed over");
  assert.match(attn, /state = S\.prune\(load\(\), today\);/, "every draw reads what came from the other devices");
});

test("Android: the widget is the Dashboard with a «ΤΩΡΑ» count, in EN/EL/DE", () => {
  const res = "android/app/src/main/res/";
  assert.match(read(res + "values/strings.xml"), /name="widget_today">orOS Dashboard</);
  assert.match(read(res + "values-el/strings.xml"), /name="widget_today">orOS Πίνακας</);
  assert.match(read(res + "values-de/strings.xml"), /name="widget_today">orOS Übersicht</);
  for (const v of ["values", "values-el", "values-de"]) assert.match(read(res + v + "/strings.xml"), /name="widget_now">[^<]+%d</);
  assert.match(read(res + "layout/widget_today.xml"), /@\+id\/w_now/);
  assert.match(read("android/app/src/main/java/online/useoros/twa/Widgets.java"), /R\.id\.w_now/);
});

test("the Dashboard is the desktop menu's first item, and the shortcut says Dashboard", () => {
  const q = read("quickmenu.js");
  const i = q.indexOf('var dash = appById("today")'), j = q.indexOf('item(tr("ask"), IC_ASK');
  assert.ok(i > 0 && i < j, "before the Assistant");
  assert.match(read("translations.js"), /"sc\.desc\.today":\s+"Open the Dashboard/);
  assert.match(read("translations.js"), /"sc\.desc\.today":\s+"Άνοιγμα του «Πίνακα»/);
  assert.match(read("i18n/de/shell.js"), /"sc\.desc\.today": "Die Übersicht öffnen/);
});
