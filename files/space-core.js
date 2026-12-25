// ============================================================
// orOS Files — space-core.js: the pure part of "Space" (SPACE-1,
// Soffitta tool 5 + 2 = orOS proposal P2, Chris 2026-12-19 «Ναι, Χώρος
// + καθαρισμός»). No DOM, no storage: files/space.js draws it, tests
// load it in Node. MIT, shared with Soffitta (Gate Claude/Κοινό/shared/
// soffitta-oros/).
//
//   tally(files, at)     the children of folder `at` (a folder sums the
//                        files under it) → { bytes, files, rows: [{ name,
//                        path, dir, bytes, files }] }, biggest first
//   biggest(files, at, n) the n biggest files under `at`
//   share(bytes, max)    a bar's width in percent (at least 1 when > 0)
//   without(files, path) the list without a path and what is under it
//
// Free up space (the System extension's "oros-clean" event, answered
// by orOS USB / Portable / installed orOS with a fixed list of
// categories; Soffitta's native-clean.md):
//   CATS                 the category ids, in their order
//   ask(op, cats, id)    the event's JSON string; only known ids pass
//   answer(detail, id)   the reply for request id, checked, or null
//   defaults(ids)        the ticks a scan starts with (spec "Default")
//   picked(rows, ticks)  { files, bytes } of the ticked rows
// ============================================================
(function (root) {
  "use strict";

  var CATS = ["temp", "thumbs", "trash", "crash", "shader", "browser"];
  var ON = { temp: true, thumbs: true, crash: true };
  var BUSY = ["firefox", "chrome", "chromium", "edge"];

  function num(v) { return typeof v === "number" && isFinite(v) && v >= 0 ? Math.floor(v) : 0; }

  function tally(files, at) {
    var pre = at === "/" ? "/" : String(at).replace(/\/+$/, "") + "/";
    var map = {}, rows = [], bytes = 0, n = 0;
    (files || []).forEach(function (f) {
      if (!f || typeof f.p !== "string" || f.p.indexOf(pre) !== 0) return;
      var rest = f.p.slice(pre.length);
      if (!rest) return;
      var i = rest.indexOf("/"), name = i < 0 ? rest : rest.slice(0, i);
      var r = map["k" + name];
      if (!r) { r = map["k" + name] = { name: name, path: pre + name, dir: false, bytes: 0, files: 0 }; rows.push(r); }
      if (i >= 0) r.dir = true;
      var s = num(f.s);
      r.bytes += s; r.files++;
      bytes += s; n++;
    });
    rows.sort(function (a, b) { return b.bytes - a.bytes || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    return { bytes: bytes, files: n, rows: rows };
  }

  function biggest(files, at, n) {
    var pre = at === "/" ? "/" : String(at).replace(/\/+$/, "") + "/";
    return (files || []).filter(function (f) { return f && typeof f.p === "string" && f.p.indexOf(pre) === 0; })
      .sort(function (a, b) { return num(b.s) - num(a.s) || (a.p < b.p ? -1 : 1); })
      .slice(0, n > 0 ? n : 20);
  }

  function share(bytes, max) {
    if (!(bytes > 0) || !(max > 0)) return 0;
    return Math.max(1, Math.min(100, Math.round(bytes / max * 100)));
  }

  function without(files, path) {
    var pre = path + "/";
    return (files || []).filter(function (f) { return f.p !== path && f.p.indexOf(pre) !== 0; });
  }

  // ---------- Free up space ----------
  function ask(op, cats, id) {
    var q = { op: op, id: String(id || "") };
    if (op !== "cats") {
      var seen = {};
      q.cats = (cats || []).filter(function (c) {
        if (CATS.indexOf(c) < 0 || seen[c]) return false;
        seen[c] = true;
        return true;
      });
    }
    return JSON.stringify(q);
  }

  function answer(detail, id) {
    var r;
    try { r = JSON.parse(typeof detail === "string" ? detail : ""); } catch (e) { return null; }
    if (!r || typeof r !== "object" || r.id !== id) return null;
    var out = { ok: r.ok === true, error: typeof r.error === "string" ? r.error : "" };
    if (!Array.isArray(r.cats)) { out.cats = []; return out; }
    if (r.cats.every(function (c) { return typeof c === "string"; })) {
      out.cats = CATS.filter(function (c) { return r.cats.indexOf(c) >= 0; });
      return out;
    }
    out.cats = r.cats.filter(function (c) { return c && CATS.indexOf(c.id) >= 0; }).map(function (c) {
      return {
        id: c.id, files: num(c.files), bytes: num(c.bytes), skipped: num(c.skipped),
        busy: Array.isArray(c.busy) ? c.busy.filter(function (b) { return BUSY.indexOf(b) >= 0; }) : [],
        error: !!c.error
      };
    });
    return out;
  }

  function defaults(ids) {
    var t = {};
    (ids || []).forEach(function (id) { if (CATS.indexOf(id) >= 0) t[id] = !!ON[id]; });
    return t;
  }

  function picked(rows, ticks) {
    var f = 0, b = 0;
    (rows || []).forEach(function (r) {
      if (r && ticks && ticks[r.id] && !r.error) { f += num(r.files); b += num(r.bytes); }
    });
    return { files: f, bytes: b };
  }

  // SPACE-GROW (Soffitta round 2, Chris 2026-12-22): what a finished
  // count looked like, to show the growth on the next one.
  // snapshot(files, base) → { total, d: { "rel/folder": bytes } }: the
  // SNAP_DIRS biggest folders at any depth under base ("" = base).
  var SNAP_DIRS = 300, SNAP_SCOPES = 3;
  function snapshot(files, base) {
    var pre = base === "/" ? "/" : String(base).replace(/\/+$/, "") + "/";
    var sums = {}, total = 0;
    (files || []).forEach(function (f) {
      if (!f || typeof f.p !== "string" || f.p.indexOf(pre) !== 0) return;
      var s = num(f.s), parts = f.p.slice(pre.length).split("/");
      total += s;
      for (var i = 1; i < parts.length; i++) {
        var k = parts.slice(0, i).join("/");
        sums[k] = (sums[k] || 0) + s;
      }
    });
    var keys = Object.keys(sums).sort(function (a, b) { return sums[b] - sums[a] || (a < b ? -1 : 1); }).slice(0, SNAP_DIRS);
    var d = {};
    keys.forEach(function (k) { d[k] = sums[k]; });
    return { total: total, d: d };
  }
  // The bytes a folder had in a snapshot (rel "" = the whole count),
  // or null when it was not kept.
  function before(snap, rel) {
    if (!snap || typeof snap !== "object") return null;
    if (!rel) return typeof snap.total === "number" ? snap.total : null;
    var v = snap.d && Object.prototype.hasOwnProperty.call(snap.d, rel) ? snap.d[rel] : null;
    return typeof v === "number" && isFinite(v) ? v : null;
  }
  // The stored snapshots (device-local JSON) with key's replaced; the
  // SNAP_SCOPES most recent are kept, junk dropped.
  function keep(raw, key, snap, now) {
    var all = {};
    try { all = JSON.parse(raw || "{}") || {}; } catch (e) { all = {}; }
    if (typeof all !== "object" || Array.isArray(all)) all = {};
    all[key] = { at: now, total: snap.total, d: snap.d };
    var ks = Object.keys(all).filter(function (k) { return all[k] && typeof all[k].at === "number"; })
      .sort(function (a, b) { return all[b].at - all[a].at; }).slice(0, SNAP_SCOPES);
    var out = {};
    ks.forEach(function (k) { out[k] = all[k]; });
    return out;
  }
  // The free-space line's disk: C:\\ on Windows, else the one holding
  // /home, else /, else the first; null without one.
  function systemDisk(disks, win) {
    var list = (Array.isArray(disks) ? disks : []).filter(function (d) { return d && typeof d.name === "string" && num(d.totalMB) > 0; });
    var by = function (n) { return list.filter(function (d) { return d.name.toLowerCase() === n; })[0] || null; };
    return (win ? by("c:\\") : by("/home") || by("/")) || list[0] || null;
  }

  var api = {
    VER: "1.1.0", CATS: CATS, BUSY: BUSY,
    tally: tally, biggest: biggest, share: share, without: without,
    ask: ask, answer: answer, defaults: defaults, picked: picked,
    SNAP_DIRS: SNAP_DIRS, SNAP_SCOPES: SNAP_SCOPES, snapshot: snapshot, before: before, keep: keep, systemDisk: systemDisk
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosSpaceCore = api;
})(typeof window !== "undefined" ? window : globalThis);
