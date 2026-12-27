// ============================================================
// orOS Assistant — Claude's proposal for the routines (RT-PLAN, AI-1,
// Chris 2026-12-27: «μπες στο orOS και ρύθμισε όλες τις ρουτίνες
// σωστά»). Pure, node-tested (tests/assistant-rtplan.test.js).
//
// Claude cannot see or change the Assistant (Gate never list). It
// writes a proposal on the orOS disk instead, in Claude's shared
// folder (Gate path, /internal/<path> on the disk):
//
//   Claude/Κοινό/routines/assistant-plan.json
//   { v: 1, id: "ai1-2026-12-27", at: ISO, note: "one line",
//     set: { "<template key>": { on: 0|1, nm?: 0|1, word?: "Work" } } }
//
// The Assistant's Routines window reads it and shows what would change
// (only routines made from a template, by their id rtpl<key>); nothing
// changes until the person presses Apply, and then only on, nm (no AI,
// needs a "Run only when" check) and the check's label word. The file
// says nothing about prompts, chats or results, and nothing goes back.
// ============================================================
(function (root) {
  "use strict";

  var DIR = "Claude/Κοινό/routines";   // i18n-inline-ok: the shared folder's real name on the orOS disk, never shown as text
  var PATH = DIR + "/assistant-plan.json";
  var KEY_RE = /^[a-z][a-z0-9-]{0,39}$/;
  var ID_RE = /^[a-z0-9][a-z0-9-]{3,39}$/;
  var MAX = 40, FILE_MAX = 32 * 1024;

  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function line(v, max) {
    if (typeof v !== "string") return "";
    var s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }
  function tplId(key) { return "rtpl" + String(key || "").replace(/[^a-z0-9]/g, ""); }

  // The file's text → a clean plan, or null.
  function parse(text) {
    var o;
    if (typeof text !== "string" || !text || text.length > FILE_MAX) return null;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!isObj(o) || o.v !== 1 || typeof o.id !== "string" || !ID_RE.test(o.id) || !isObj(o.set)) return null;
    var set = {};
    Object.keys(o.set).sort().slice(0, MAX).forEach(function (k) {
      var x = o.set[k];
      if (!KEY_RE.test(k) || !isObj(x) || (x.on !== 0 && x.on !== 1)) return;
      var s = { on: x.on };
      if (x.nm === 0 || x.nm === 1) s.nm = x.nm;
      var w = line(x.word, 60);
      if (w) s.word = w;
      set[k] = s;
    });
    if (!Object.keys(set).length) return null;
    return { id: o.id, at: typeof o.at === "string" ? line(o.at, 40) : "", note: line(o.note, 300), set: set };
  }

  function knowsNm(norm, raw, id) {
    try { var x = JSON.parse(JSON.stringify(raw)); x.nm = 1; var r = norm(x, id); return !!r && r.nm === 1; } catch (e) { return false; }
  }
  // What the plan would change in rt (the synced routines, raw), each
  // { key, id, name, on: [from, to], nm?: [from, to], word?: [from, to] }
  // plus what it leaves: { key, why: "gone" | "nocheck" | "later" (this
  // Assistant does not know «no AI» yet) }. norm is
  // the routines' normRoutine (names and checks as the Assistant sees
  // them); nm and the word are read from the raw record, so a field this
  // version does not know yet still counts as set.
  function diff(rt, plan, norm) {
    var out = { change: [], skip: [] };
    if (!plan) return out;
    rt = isObj(rt) ? rt : {};
    Object.keys(plan.set).forEach(function (key) {
      var s = plan.set[key], id = tplId(key), raw = rt[id];
      var r = raw && typeof norm === "function" ? norm(raw, id) : null;
      if (!raw || !r || r.del || raw.del) { out.skip.push({ key: key, why: "gone" }); return; }
      var w = r.w || null;
      // A routine meant to run without AI is left as it is when it cannot:
      // no check, or an Assistant that does not know «no AI» yet (it would
      // run with a model instead).
      if (s.nm === 1 && !w) { out.skip.push({ key: key, why: "nocheck" }); return; }
      if (s.nm === 1 && !knowsNm(norm, raw, id)) { out.skip.push({ key: key, why: "later" }); return; }
      var c = { key: key, id: id, name: r.name }, any = false;
      if ((raw.on === 0 ? 0 : 1) !== s.on) { c.on = [raw.on === 0 ? 0 : 1, s.on]; any = true; }
      if (s.nm !== undefined && (raw.nm === 1 ? 1 : 0) !== s.nm) { c.nm = [raw.nm === 1 ? 1 : 0, s.nm]; any = true; }
      if (s.word && w && w.k === "event" && line(w.word, 60) !== s.word) { c.word = [line(w.word, 60), s.word]; any = true; }
      if (any) out.change.push(c);
    });
    return out;
  }

  // The changed records (raw, newer m), to save with the Assistant's
  // own save; nothing else in a routine changes.
  function apply(rt, changes, now) {
    var out = {};
    rt = isObj(rt) ? rt : {};
    (Array.isArray(changes) ? changes : []).forEach(function (c) {
      var raw = rt[c.id];
      if (!isObj(raw) || raw.del) return;
      var r = JSON.parse(JSON.stringify(raw));
      if (c.on) r.on = c.on[1];
      if (c.nm) r.nm = c.nm[1];
      if (c.word && isObj(r.w)) r.w.word = c.word[1];
      r.m = Math.max(typeof now === "number" ? Math.floor(now) : 0, (typeof raw.m === "number" ? raw.m : 0) + 1);
      out[c.id] = r;
    });
    return out;
  }

  var api = { DIR: DIR, PATH: PATH, parse: parse, diff: diff, apply: apply, tplId: tplId };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosRoutinePlan = api;
})(typeof self !== "undefined" ? self : this);
