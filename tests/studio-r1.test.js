// STUDIO-DAW R1 + R2: REAPER-style keys and quick actions on clips, muted
// and locked clips, the clip menu, and the action list where every action
// runs by name and gets the person's own keys.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("keyCombo: physical letters (a Greek layout gives the same keys), symbols carry their Shift", () => {
  assert.equal(C.keyCombo({ key: "σ", code: "KeyS", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+S");
  assert.equal(C.keyCombo({ key: "s", code: "KeyS" }), "S");
  assert.equal(C.keyCombo({ key: "Σ", code: "KeyS", shiftKey: true }), "Shift+S");
  assert.equal(C.keyCombo({ key: "s", code: "KeyS", metaKey: true }), "Ctrl+S", "⌘ counts as Ctrl");
  assert.equal(C.keyCombo({ key: "?", code: "Slash", shiftKey: true }), "?");
  assert.equal(C.keyCombo({ key: "{", code: "BracketLeft", shiftKey: true }), "{");
  assert.equal(C.keyCombo({ key: " ", code: "Space" }), "Space");
  assert.equal(C.keyCombo({ key: "F2", code: "F2" }), "F2");
  assert.equal(C.keyCombo({ key: "F10", code: "F10", shiftKey: true }), "Shift+F10");
  assert.equal(C.keyCombo({ key: "ArrowUp", code: "ArrowUp", shiftKey: true }), "Shift+ArrowUp");
  assert.equal(C.keyCombo({ key: "s", code: "KeyS", altKey: true }), "", "Alt is the shell's");
  assert.equal(C.keyCombo({ key: "Shift", code: "ShiftLeft", shiftKey: true }), "");
  assert.equal(C.keyCombo({ key: "AudioVolumeUp", code: "AudioVolumeUp" }), "");
});

test("keymap: only known actions and real keys; a key the person gave wins over a default", () => {
  const ids = ["play", "split", "zoomSel"];
  assert.deepEqual(C.normKeymap({ play: "P", split: "", zoomSel: "Ctrl+Alt+Q", nope: "X", __proto__x: "Y" }, ids), { play: "P", split: "" });
  assert.deepEqual(C.normKeymap(null, ids), {});
  assert.deepEqual(C.normKeymap([1], ids), {});
  const acts = [{ id: "play", k: ["Space"] }, { id: "split", k: ["S"] }, { id: "zoomSel", k: ["Z"] }];
  assert.deepEqual(C.keyTable(acts, {}), { Space: "play", S: "split", Z: "zoomSel" });
  const t = C.keyTable(acts, { zoomSel: "S", play: "" });
  assert.equal(t.S, "zoomSel", "the person's key wins");
  assert.equal(t.Space, undefined, "no key");
  assert.deepEqual(C.keysOfAction(t, "zoomSel"), ["S"]);
  assert.deepEqual(C.keysOfAction(t, "split"), []);
});

test("navPoint, fitZoom", () => {
  const pts = [0, 30, 4, 12.5, 12.5, -1, NaN];
  assert.equal(C.navPoint(pts, 0, 1), 4);
  assert.equal(C.navPoint(pts, 4, 1), 12.5);
  assert.equal(C.navPoint(pts, 30, 1), null);
  assert.equal(C.navPoint(pts, 12.5, -1), 4);
  assert.equal(C.navPoint(pts, 0, -1), null);
  const Z = [1, 2, 4, 6, 10, 16, 25, 40, 60, 100, 160, 250, 400];
  assert.equal(C.fitZoom(Z, 10, 20, 1000), 100);
  assert.equal(C.fitZoom(Z, 0, 600, 1000), 1);
  assert.equal(C.fitZoom(Z, 0, 0.1, 1000), 400);
  assert.equal(C.fitZoom(Z, 5, 5, 1000), 1);
});

test("clips: muted and locked travel through normClip; copy and paste keep times and track places", () => {
  const base = { id: "cabc0001", m: 1, p: "pabc0001", t: "taaa0001", s: "sabc0001", at: 2, off: 0, len: 1, gain: 0 };
  const n = C.normClip(Object.assign({}, base, { mu: 1, lk: 1 }));
  assert.equal(n.mu, 1); assert.equal(n.lk, 1);
  const o = C.normClip(Object.assign({}, base, { mu: true, lk: 2 }));
  assert.ok(!("mu" in o) && !("lk" in o));
  const trs = [{ id: "taaa0001" }, { id: "tbbb0001", inst: "piano" }, { id: "tccc0001" }];
  const isInst = (t) => !!t.inst;
  const list = [Object.assign({}, base, { lk: 1, ln: 2, grp: "g1" }), Object.assign({}, base, { id: "cabc0002", at: 3.5, t: "tccc0001", grp: "g1" }),
    { id: "cmid0001", m: 1, p: "pabc0001", t: "tbbb0001", at: 4, off: 0, len: 1, gain: 0, n: [[60, 0, 0.5, 100]] }];
  const board = C.clipboardOf(list, trs.map((x) => x.id));
  assert.deepEqual(board.map((x) => [x.at, x.dt, x.lk, x.ln]), [[0, 0, undefined, undefined], [1.5, 2, undefined, undefined], [2, 1, undefined, undefined]]);
  let k = 0;
  const out = C.pasteClips(board, 10, "taaa0001", trs, "pabc0001", () => "cnew000" + (++k), isInst);
  assert.deepEqual(out.map((c) => [c.id, c.t, c.at]), [["cnew0001", "taaa0001", 10], ["cnew0002", "tccc0001", 11.5], ["cnew0003", "tbbb0001", 12]]);
  assert.equal(out[0].grp, out[1].grp, "a group stays a group");
  assert.notEqual(out[0].grp, "g1", "with a new id");
  // from the last track down: an audio clip goes to the nearest audio track, the MIDI one to the instrument track
  const low = C.pasteClips(board, 0, "tccc0001", trs, "pabc0001", () => "cnew000" + (++k), isInst);
  assert.deepEqual(low.map((c) => c.t), ["tccc0001", "tccc0001", "tbbb0001"]);
  // no instrument track: the MIDI clip is left out
  assert.equal(C.pasteClips(board, 0, "taaa0001", [trs[0], trs[2]], "pabc0001", () => "cnew000" + (++k), isInst).length, 2);
});

const PID = "pabcdef1";
function data() {
  return C.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }],
    sources: [{ id: "svox0001", m: 1, p: PID, name: "Take 1", path: "/internal/Studio/audio/take1.wav", dur: 20 }],
    clips: [{ id: "cvox0001", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 2, off: 0, len: 8 }],
    tombs: {}
  }, null);
}
function run(steps, d) {
  const chk = CMD.check(steps);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(d || data(), PID), env = { notes: [], now: 5000, newId: (k) => k + "new0001" };
  chk.steps.forEach((st) => { CMD.apply(w, st, env); });
  return { w, notes: env.notes, c: (id) => C.find(w.data, "clips", id) };
}

test("Gate: clip mute and lock; a locked clip keeps its other fields; the outline shows both", () => {
  let r = run([{ op: "clip", ids: "cvox0001", mute: "on", lock: "on", gain: -6 }]);
  assert.equal(r.c("cvox0001").mu, 1);
  assert.equal(r.c("cvox0001").lk, 1);
  assert.equal(r.c("cvox0001").gain, 0, "locked: the gain stays");
  assert.deepEqual(r.notes, ["locked"]);
  const d = r.w.data;
  r = run([{ op: "clip", ids: "cvox0001", time: 5 }], d);
  assert.equal(r.c("cvox0001").at, 2);
  r = run([{ op: "clip", ids: "cvox0001", lock: "off", mute: "off", time: 5 }], d);
  assert.equal(r.c("cvox0001").at, 5);
  assert.ok(!("lk" in r.c("cvox0001")) && !("mu" in r.c("cvox0001")));
  const o = CMD.outline(CMD.view(run([{ op: "clip", ids: "cvox0001", mute: "on", lock: "on" }]).w.data).docs[0]);
  const e = JSON.stringify(o);
  assert.ok(/"muted":true/.test(e) && /"locked":true/.test(e));
});

test("Studio: the keys go through the actions; a muted clip is not heard; a locked one stays", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), css = read("studio/studio.css"), de = read("i18n/de/studio.js");
  const kb = js.slice(js.indexOf("function wireKeyboard"), js.indexOf("// ---------- 13. Sync slice"));
  assert.ok(/onActionKey\(e\);/.test(kb));
  assert.ok(!/lk === "/.test(kb), "no key is wired outside the action table");
  const acts = js.slice(js.indexOf("function ACTS()"), js.indexOf("function hasTrack()"));
  const ids = [...acts.matchAll(/\{ id: "([a-zA-Z]+)", g: "(tr|ed|cl|tk|vw)", k: \[([^\]]*)\]/g)];
  assert.ok(ids.length >= 50, String(ids.length));
  const seen = {};
  for (const m of ids) {
    for (const k of (m[3].match(/"[^"]+"/g) || []).map((s) => s.slice(1, -1))) {
      if (/^rk/.test(k)) continue;
      assert.ok(C.KEY_RE.test(k), m[1] + " " + k);
    }
    seen[m[1]] = 1;
  }
  for (const id of ["selAll", "copy", "cut", "paste", "props", "menu", "cmute", "clock", "reverse", "normalize", "pitchUp", "pitchDown", "rateUp", "rateDown",
    "tSolo", "tMute", "tArm", "tDup", "markNext", "markPrev", "zoomSel", "zoomFit", "actions"]) assert.ok(seen[id], id);
  // the default keys of different actions never meet (REAPER keys off; Ctrl+D/D both duplicate with them on)
  const own = {};
  for (const m of ids) for (const k of (m[3].match(/"[^"]+"/g) || []).map((s) => s.slice(1, -1))) {
    if (["R", "L", "Ctrl+R"].includes(k)) continue;                         // record/loop swap with REAPER keys
    assert.ok(!own[k] || own[k] === m[1], k + ": " + own[k] + " and " + m[1]);
    own[k] = m[1];
  }
  assert.ok(/if \(!buf \|\| c\.mu === 1\) return;/.test(js), "scheduleClip skips a muted clip");
  assert.equal((js.match(/!C\.isMidi\(c\) \|\| c\.mu === 1/g) || []).length, 2, "notes and controllers of a muted MIDI clip are not played");
  assert.ok(/if \(drag\.lk && !drag\.copy\)/.test(js));
  assert.ok(/list = list\.filter\(function \(c\) \{ return c\.lk !== 1; \}\);/.test(js), "a locked clip is not split");
  assert.ok(/c\.lk !== 1 && c\.at < lp\.b/.test(js), "nor cut by a time selection");
  assert.ok(/\.clip\.mu \{/.test(css) && /\.clip\.lk::before/.test(css) && /\.cx-menu \{/.test(css));
  for (const id of ["act-dlg", "act-q", "act-list", "act-none", "act-reset", "act-close", "act-btn", "cmu-btn", "clk-btn"]) assert.ok(html.includes('id="' + id + '"'), id);
  // strings: every ac.* key once in EN, once in EL, and in DE
  const keys = [...new Set((js.match(/"ac\.[a-zA-Z.]+"/g) || []).map((s) => s.slice(1, -1)))].filter((k) => !k.endsWith("."));
  const groups = ["tr", "ed", "cl", "tk", "vw", "mc"].map((g) => "ac.g." + g);
  const all = [...new Set(keys.concat(groups).concat(ids.map((m) => "ac." + m[1])))];
  for (const k of all) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  for (const [f, s] of [["studio/help.en.txt", "[[Shift+L]] locks it"], ["studio/help.el.txt", "[[Shift+L]] κλείδωμα"], ["i18n/de/help/studio.txt", "[[Umschalt+L]] sperrt ihn"]])
    assert.ok(read(f).includes(s), f);
  // REAPER: a muted item comes in muted, a locked one locked
  assert.ok(/if \(main && muted\) main\.mu = 1;/.test(read("studio/rpp.js")));
});
