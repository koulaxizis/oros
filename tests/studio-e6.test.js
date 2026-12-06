// STUDIO-DAW E6: track and project templates, macros. Templates and macros
// are rows of data.tpl; a template's tracks come in with new ids, keeping
// folders, sends and sidechain keys among them; a macro is a row of
// commands.js commands run as one step.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const PID = "pe6song01";

function ids() { let n = 0; return (k) => k + "new" + String(++n).padStart(6, "0"); }
function song() {
  return S.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 96, sig: 3, vol: -2, key: { k: 9, s: "minor" }, rg: [{ a: 0, b: 4, n: "Intro" }],
      fx: [{ u: "fmaster001", id: "compressor", on: true, s: {}, sc: "tkick0001" }] }],
    tracks: [{ id: "tdrum0001", m: 1, p: PID, name: "Drums", ord: 0, bus: 1 },
      { id: "tkick0001", m: 1, p: PID, name: "Kick", ord: 1, par: "tdrum0001", snd: [{ to: "trev00001", vol: -6 }] },
      { id: "tbass0001", m: 1, p: PID, name: "Bass", ord: 2, solo: true, inst: "bass",
        fx: [{ u: "fbass00001", id: "compressor", on: true, s: { 1: -20 }, sc: "tkick0001", km: { i: 1, d: -40 } }],
        auto: [{ k: "vol", p: [[0, 0], [4, -6]] }] },
      { id: "trev00001", m: 1, p: PID, name: "Reverb", ord: 3 }],
    sources: [], clips: [{ id: "cbass0001", m: 1, p: PID, t: "tbass0001", n: [[40, 0, 1, 100]], at: 0, off: 0, len: 4 }], tombs: {}
  }, null);
}

test("tpl rows: optional, merged by id and stamp, tombstones delete, bounded", () => {
  assert.equal(song().tpl, undefined, "no list until there is a template");
  const a = { id: "ytpl000001", m: 5, k: "macro", n: "Mix", d: '{"steps":[]}' };
  const m = S.mergeStudio(Object.assign(song(), { tpl: [a] }), { tpl: [Object.assign({}, a, { m: 7, n: "Mix 2" }), { id: "bad", m: 1, k: "macro", d: "{}" }] });
  assert.deepEqual(m.tpl.map((x) => [x.id, x.n]), [["ytpl000001", "Mix 2"]]);
  assert.equal(S.mergeStudio(m, { tombs: { ytpl000001: 9 } }).tpl, undefined);
  assert.equal(S.normTpl({ id: "ytpl000002", m: 1, k: "other", n: "x", d: "{}" }), null);
  assert.equal(S.normTpl({ id: "ytpl000002", m: 1, k: "track", n: "x", d: "{" + "x".repeat(S.MAX_TPL_D) }), null);
  assert.equal(S.tplRow("track", "big", { tracks: [{ name: "x".repeat(S.MAX_TPL_D) }] }, "ytpl000003"), null, "too big");
  // a Studio before E6 keeps the row as one of a list it does not know (wave A0)
  assert.ok(S.ANY_ID_RE.test("ytpl000001"));
});

test("track template: a folder with its tracks, sends and keys among them, new ids", () => {
  const d = song(), row = S.trackTpl(d, ["tdrum0001"], "Drum bus", "ydrums0001");
  const b = S.tplBody(row);
  assert.deepEqual(b.tracks.map((x) => x.name), ["Drums", "Kick"], "the folder's tracks come with it");
  assert.ok(b.tracks.every((x) => x.p === undefined && x.m === undefined));
  const made = S.tplInsert(b.tracks, "pother0001", 10, ids());
  assert.equal(made.length, 2);
  assert.ok(made.every((x) => x.p === "pother0001" && /new/.test(x.id)));
  assert.equal(made[1].par, made[0].id, "the kick stays in its folder");
  assert.equal(made[1].snd, undefined, "a send to a track outside the template goes");
  assert.deepEqual(made.map((x) => x.ord), [10, 11]);
  // bass alone: no automation, no solo, its key (kick) outside: the key and its follower go
  const bb = S.tplBody(S.trackTpl(d, ["tbass0001"], "Bass", "ybass00001"));
  assert.equal(bb.tracks[0].auto, undefined); assert.equal(bb.tracks[0].solo, undefined);
  const nb = S.tplInsert(bb.tracks, PID, 0, ids())[0];
  assert.equal(nb.fx[0].sc, undefined); assert.equal(nb.fx[0].km, undefined); assert.equal(nb.inst, "bass");
  // kick and bass together: the key follows the new kick
  const kb = S.tplInsert(S.tplBody(S.trackTpl(d, ["tkick0001", "tbass0001"], "KB", "ykb0000001")).tracks, PID, 0, ids());
  assert.equal(kb[1].fx[0].sc, kb[0].id); assert.equal(kb[1].fx[0].km.d, -40);
});

test("project template: tracks, master, tempo, key and regions, no music", () => {
  const b = S.tplBody(S.projectTpl(song(), PID, "Band", "yband00001"));
  assert.equal(b.tracks.length, 4);
  const r = S.tplProject(b, "Band", ids());
  assert.equal(r.project.name, "Band"); assert.equal(r.project.bpm, 96); assert.equal(r.project.sig, 3);
  assert.deepEqual(r.project.key, { k: 9, s: "minor" }); assert.equal(r.project.rg[0].n, "Intro");
  assert.ok(r.tracks.every((x) => x.p === r.project.id));
  const kick = r.tracks.find((x) => x.name === "Kick"), rev = r.tracks.find((x) => x.name === "Reverb");
  assert.equal(r.project.fx[0].sc, kick.id, "the master's key is the new kick");
  assert.deepEqual(kick.snd.map((q) => q.to), [rev.id]);
});

test("macros: commands as one run, @sel, Gate's addtrack template and macro", () => {
  const steps = [{ op: "track", tracks: "@sel", vol: -3, pan: 20 }, { op: "clip", tracks: "@sel", fi: 0.01 }];
  assert.deepEqual(S.macroSteps(steps, ["tbass0001"], []).map((s) => s.tracks), ["tbass0001", "tbass0001"]);
  assert.equal(S.macroSteps(steps, [], [])[0].tracks, "@sel", "nothing selected picks nothing, never every track");
  const d = song();
  d.tpl = [S.tplRow("macro", "Bass level", { steps: [{ op: "track", tracks: "Bass", vol: -3 }, { op: "macro", name: "Bass level" }] }, "ymac000001"),
    S.trackTpl(d, ["tdrum0001"], "Drum bus", "ydrums0001")].map((x) => Object.assign(x, { m: 2 }));
  const data = S.mergeStudio(d, null);
  const run = (cmds) => { const w = CMD.work(data, PID), env = { notes: [], now: 5000 }; const c = CMD.check(cmds); assert.ok(c.ok, c.err); let k = 0; c.steps.forEach((st) => { k += CMD.apply(w, st, env); }); return { w, env, k }; };
  let r = run([{ op: "macro", name: "bass LEVEL" }]);
  assert.equal(S.find(r.w.data, "tracks", "tbass0001").vol, -3, "a macro inside a macro does not run again");
  r = run([{ op: "addtrack", template: "Drum bus" }]);
  const trs = S.tracksOf(r.w.data, PID);
  assert.deepEqual(trs.map((x) => x.name), ["Drums", "Kick", "Bass", "Reverb", "Drums", "Kick"]);
  assert.equal(trs[5].par, trs[4].id);
  r = run([{ op: "macro", name: "nope" }]); assert.ok(r.env.notes.includes("noMacro"));
  r = run([{ op: "addtrack", template: "nope" }]); assert.ok(r.env.notes.includes("noTemplate"));
  const o = CMD.outline({ store: data, id: PID });
  assert.deepEqual(o.trackTemplates, ["Drum bus"]); assert.deepEqual(o.macros, [{ name: "Bass level", steps: 2 }]);
  assert.match(CMD.GUIDE, /macro: \(E6\)/);
});

test("Studio: templates in the track, add and projects dialogs, Macros, strings and help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html");
  ["mc-btn", "track-tpl", "add-tpl-sec", "proj-tpls", "proj-tpl-save", "mc-dlg", "mce-dlg", "mce-op", "mce-fields"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  const ids = (html.match(/id="[^"]+"/g) || []);
  assert.equal(ids.length, new Set(ids).size, "no id twice in Studio's page");
  assert.match(js, /H\.set\(C\.mergeStudio\(data, w\.data\), true\);/, "a macro is one step of Undo");
  assert.match(js, /var chk = K\.check\(C\.macroSteps\(b\.steps, selTrackIds\(\), selIds\(\)\)\);/);
  assert.match(read("studio/studio.css"), /\.mce-fields \{/);
  const de = read("i18n/de/studio.js");
  const K = CMD.CATALOG, ops = CMD.ORDER.filter((op) => K[op].kind === "doc"), args = new Set();
  ops.forEach((op) => Object.keys(K[op].args).forEach((a) => args.add(a)));
  const vals = new Set(["all"]);
  ops.forEach((op) => Object.values(K[op].args).forEach((a) => (a.v || []).forEach((v) => { if (v && !["inst"].includes(v) && !/^(lin|exp|log|s|piano|epiano|organ|strings|lead|bass|drums)$/.test(v)) vals.add(v); })));
  (js.match(/t\("(tp|mc)\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1))
    .concat(ops.map((op) => "mc.op." + op), [...args].map((a) => "mc.a." + a), [...vals].map((v) => "mc.v." + v)).forEach((k) => {
      assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
      assert.ok(de.includes('"' + k + '":'), k + " in DE");
    });
  [["studio/help.en.txt", "Templates and macros"], ["studio/help.el.txt", "Πρότυπα και μακροεντολές"], ["i18n/de/help/studio.txt", "Vorlagen und Makros"]]
    .forEach(([f, h]) => assert.match(read(f), new RegExp("^## " + h + "$", "m"), f));
});
