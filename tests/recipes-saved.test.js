// RC-LIST + RC-SAVED (Glarolykoi inbox 2026-12-22): Claude (orOS Gate)
// and the Assistant see the automations saved in Atelier, Layout and
// Photo Lab (app_summary), and change_history lists each one the owner
// saved from a propose_automation draft, from every device.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const R = require("../recipes/core.js");
const SH = require("../recipes/share.js");
const S = require("../assistant/summary.js");
const A = require("../assistant/core.js");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const T = Date.UTC(2026, 11, 21, 23, 5);
function slice() {
  return R.merge({ ver: 1, list: [
    { id: "rc-social00001", m: T, app: "atelier", nm: "Social sizes + PNG", pos: 1,
      steps: [{ op: "resize", sizes: [{ w: 1080, h: 1080 }, { w: 1080, h: 1920 }], copies: 1 }, { op: "export", fmt: "png" }],
      sv: { by: "claude", t: T } },
    { id: "rc-photo000001", m: T + 1000, app: "photolab", nm: "Photo for social", pos: 1,
      steps: [{ op: "tone", bright: 10 }, { op: "newerStep", x: 1 }], sv: { by: "assistant", t: T + 1000 } },
    { id: "rc-mine0000001", m: T + 2000, app: "atelier", nm: "Mine", pos: 2, steps: [{ op: "center", what: "all" }] },
    { id: "rc-layout00001", m: T + 3000, app: "layout", nm: "Proof", pos: 1, steps: [{ op: "fit" }] }
  ], dt: {} });
}

test("a saved draft keeps who proposed it; a bad mark is dropped, and an older device's copy never wins over it", () => {
  const d = slice();
  const a = d.list.find((r) => r.id === "rc-social00001");
  assert.deepEqual(a.sv, { by: "claude", t: T });
  assert.equal(Object.keys(a)[0], "sv");
  assert.equal(R.normRecipe({ id: "rc-x000001", m: 5, app: "atelier", nm: "x", steps: [], sv: { by: "someone", t: 5 } }).sv, undefined);
  assert.equal(R.normRecipe({ id: "rc-x000001", m: 5, app: "atelier", nm: "x", steps: [], sv: { by: "claude", t: 0 } }).sv, undefined);
  // a device on recipes 1.0.0 drops sv but keeps m: at an equal m the copy with sv wins
  const old = JSON.parse(JSON.stringify(a)); delete old.sv;
  const m = R.merge({ ver: 1, list: [old], dt: {} }, d);
  assert.deepEqual(m.list.find((r) => r.id === a.id).sv, a.sv);
  const m2 = R.merge(d, { ver: 1, list: [old], dt: {} });
  assert.deepEqual(m2.list.find((r) => r.id === a.id).sv, a.sv);
  assert.equal(R.draftBy({ by: "claude" }), "claude");
  assert.equal(R.draftBy({ by: "file" }), "");
  // a .orosrecipe file can never claim to be Claude's draft
  const un = SH.unpack(JSON.stringify({ format: "orosrecipe", ver: 1, app: "atelier", name: "x", by: "claude", steps: [{ op: "center" }] }));
  assert.equal(un.ok, true);
  assert.equal(R.draftBy(un.draft), "");
});

test("app_summary atelier / photolab lists the saved automations with their steps; layout's come under automations", () => {
  const at = S.recipesList(R, SH, slice(), "atelier");
  assert.equal(at.app, "atelier");
  assert.equal(at.automations_total, 2);
  assert.deepEqual(at.automations.map((x) => x.name), ["Social sizes + PNG", "Mine"]);
  const s0 = at.automations[0];
  assert.equal(s0.saved_from_draft_of, "Claude (orOS Gate)");
  assert.match(s0.saved_at, /^2026-12-2[12] \d\d:\d\d$/);
  assert.equal(s0.steps.length, 2);
  assert.equal(s0.steps[0].op, "resize");
  assert.equal(s0.steps[0].sizes.length, 2);
  assert.equal(typeof s0.steps[0].step, "string");
  assert.equal(s0.steps[1].fmt, "png");
  assert.equal(at.automations[1].saved_from_draft_of, undefined);
  assert.match(at.note, /no on\/off/);
  const pl = S.recipesList(R, SH, slice(), "photolab");
  assert.equal(pl.automations[0].saved_from_draft_of, "the Assistant");
  assert.equal(pl.automations[0].steps_skipped_here, 1);
  assert.equal(pl.automations[0].steps[1].needs_newer_orOS, true);
  const ly = S.recipesList(R, SH, slice(), "layout", { inner: true });
  assert.equal(ly.app, undefined);
  assert.equal(ly.automations[0].name, "Proof");
  assert.equal(S.recipesList(R, SH, null, "atelier").automations_total, 0);
  assert.equal(S.recipesList(R, SH, slice(), "todo").ok, false);
  assert.equal(S.recipesList(null, SH, slice(), "atelier").ok, false);
  assert.equal(S.OWN.atelier, "automations");
  assert.equal(S.OWN.photolab, "automations");
  // the owner's consent card
  const lines = S.preview(at, "el");
  assert.equal(lines[0], "Αυτοματισμοί: 2");
  assert.match(lines[1], /^Social sizes \+ PNG: /);
});

test("change_history lists each automation saved from a draft, with who proposed it and nothing to undo", () => {
  const h = A.histSaved(slice(), R);
  assert.equal(h.length, 2);
  const now = T + 86400000;
  const q = A.histQuery(h, { app: "atelier" }, now, () => true);
  assert.equal(q.list.length, 1);
  const m = A.histForModel(q.list, now)[0];
  assert.equal(m.app, "atelier");
  assert.equal(m.what, "automation saved by the owner");
  assert.deepEqual(m.items, ["Social sizes + PNG"]);
  assert.match(m.proposed_by, /^Claude/);
  assert.equal(m.can_undo, false);
  assert.equal(m.id, undefined);
  assert.equal(A.undoPick(h, { last: true }, now, () => true).ok, false);
  // older than 30 days: gone, as every change_history entry
  assert.equal(A.histQuery(h, {}, T + 31 * 86400000, () => true).list.length, 0);
  assert.deepEqual(A.histSaved(slice(), null), []);
});

test("the apps mark a draft by who proposed it, the Gate offers app_summary and keeps it in the closed copy", () => {
  const at = read("atelier/recipes.js"), ui = read("recipes/ui.js"), as = read("assistant/assistant.js"), g = read("gate/gate.js");
  for (const src of [at, ui]) {
    assert.match(src, /_by: R\.draftBy\(x\)/);
    assert.match(src, /if \(work\._by\) work\.sv = \{ by: work\._by, t: Date\.now\(\) \};/);
    assert.match(src, /delete c\.sv;/);
  }
  assert.match(as, /newRecipe: \{ by: "claude", app: a\.app/);
  assert.match(as, /by: GATE \? "claude" : "assistant"/);
  assert.match(as, /S\.recipesList\(window\.orosRecipes, window\.orosRecipeShare, readStore\("oros-recipes"\), a\.app\)/);
  assert.match(as, /histList\(\)\.concat\(savedHist\(\)\)/);
  assert.match(g, /var RC_APPS = \["atelier", "layout", "photolab"\];/);
  assert.match(g, /RC_APPS\.indexOf\(id\) >= 0\) t\.push\("app_summary"\)/);
  assert.match(g, /id === "atelier" \|\| id === "photolab"\) calls\.push\(\["app_summary", \{ app: id \}\]\)/);
  assert.match(read("relay/gate.js"), /atelier, photolab \(RC-LIST\)/);
});
