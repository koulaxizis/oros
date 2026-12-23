// ============================================================
// orOS — Project bench (Πάγκος έργων, BENCH-1, village list Λ16)
// One read-only list of the work in progress in Studio, Montage,
// Layout and Writer, for the Dashboard (today.js widget "bench", host benchWork)
// and orOS Gate (tool projects_bench, assistant.js benchTool).
// Only names, times and counts: never a clip, a note, a word of text
// or a file. Reads through ctx.readJSON; never writes.
//
// bench(ctx) → { projects: [row], shelf: [group], n: { studio, montage, layout } }
//   ctx: { readJSON(key), now (ms), apps: ["studio", "montage", "layout"] (the
//          apps that may be read), montage: MontageCore (optional: no
//          length without it) }
//   row: { app, id, name, edited (ms), days (since edited), state:
//          "empty" | "active" (edited ≤ ACTIVE_DAYS ago) | "resting",
//          kind, sec (seconds), pages or words, more {…}, target (the app's
//          deep link) }
//   shelf: the music of each project: every Studio audiobook (its
//          parts and length), the Studio songs, and every Montage
//          video with music (its music clips and their seconds)
// ============================================================
(function (root) {
  "use strict";
  var ACTIVE_DAYS = 14, DAY = 86400000, MAX_NAME = 120;
  var APPS = ["studio", "montage", "layout", "writer"];
  var NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  var SCALES = { major: "major", minor: "minor", harm: "harmonic minor", dorian: "dorian", mixo: "mixolydian", penta: "pentatonic", mpenta: "minor pentatonic", blues: "blues" };

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : 0; }
  function own(o, k) { return isObj(o) && Object.prototype.hasOwnProperty.call(o, k); }
  function name(v) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : ""; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function read(ctx, key) { try { return ctx.readJSON(key); } catch (e) { return null; } }

  function stateOf(edited, now, empty) {
    if (empty) return "empty";
    return edited && now - edited <= ACTIVE_DAYS * DAY ? "active" : "resting";
  }
  function row(ctx, o) {
    o.days = o.edited ? Math.max(0, Math.floor((ctx.now - o.edited) / DAY)) : null;
    o.state = stateOf(o.edited, ctx.now, o.empty);
    delete o.empty;
    return o;
  }

  // ---------- Studio (oros-studio-data) ----------
  function studio(ctx, out, shelf) {
    var d = read(ctx, "oros-studio-data");
    if (!isObj(d) || !Array.isArray(d.projects)) return;
    var tombs = isObj(d.tombs) ? d.tombs : {};
    var gone = function (x) { return own(tombs, x.id) && num(tombs[x.id]) >= num(x.m); };
    var ends = {}, clips = {}, tracks = {};
    arr(d.clips).forEach(function (c) {
      if (!isObj(c) || typeof c.p !== "string" || typeof c.id !== "string" || gone(c)) return;
      var e = num(c.at) + num(c.len);
      clips[c.p] = (clips[c.p] || 0) + 1;
      if (e > (ends[c.p] || 0)) ends[c.p] = e;
    });
    arr(d.tracks).forEach(function (t) {
      if (isObj(t) && typeof t.p === "string" && typeof t.id === "string" && !gone(t)) tracks[t.p] = (tracks[t.p] || 0) + 1;
    });
    var books = {};
    arr(d.books).forEach(function (b) {
      if (isObj(b) && typeof b.id === "string" && !gone(b)) books[b.id] = { name: name(b.name), m: num(b.m), parts: [] };
    });
    var songs = { n: 0, sec: 0, edited: 0, first: null };
    d.projects.forEach(function (p) {
      if (!isObj(p) || typeof p.id !== "string" || !/^p[a-z0-9]{6,20}$/.test(p.id) || gone(p)) return;
      var edited = num(p.m), sec = r1(ends[p.id] || 0), bk = typeof p.bk === "string" && books[p.bk] ? books[p.bk] : null;
      var more = { tracks: tracks[p.id] || 0, clips: clips[p.id] || 0, bpm: num(p.bpm) || null };
      if (isObj(p.key) && NOTES[p.key.k] && SCALES[p.key.s]) more.key = NOTES[p.key.k] + " " + SCALES[p.key.s];
      if (isObj(p.rpp) && typeof p.rpp.path === "string") more.reaper = true;
      if (bk) { more.book = bk.name; more.part = typeof p.kind === "string" ? p.kind : "chapter"; }
      out.push(row(ctx, { app: "studio", id: p.id, name: name(p.name) || "Studio", edited: edited, empty: !clips[p.id],
                          kind: bk ? "audiobook" : "song", sec: sec, more: more, target: { project: p.id } }));
      if (bk) bk.parts.push({ id: p.id, sec: sec, m: edited });
      else { songs.n++; songs.sec += sec; if (edited >= songs.edited) { songs.edited = edited; songs.first = p.id; } }
    });
    Object.keys(books).forEach(function (id) {
      var b = books[id];
      if (!b.parts.length) return;
      b.parts.sort(function (x, y) { return y.m - x.m; });
      shelf.push({ app: "studio", kind: "audiobook", name: b.name || "Studio", parts: b.parts.length,
                   sec: r1(b.parts.reduce(function (s, x) { return s + x.sec; }, 0)), edited: Math.max(b.m, b.parts[0].m),
                   target: { project: b.parts[0].id } });
    });
    if (songs.n) shelf.push({ app: "studio", kind: "songs", name: "", parts: songs.n, sec: r1(songs.sec), edited: songs.edited, target: { project: songs.first } });
  }

  // ---------- Montage (oros-montage) ----------
  function montage(ctx, out, shelf) {
    var raw = read(ctx, "oros-montage"), MC = ctx.montage;
    if (!isObj(raw) || !isObj(raw.projects)) return;
    var d = raw;
    if (MC && typeof MC.merge === "function") { try { d = MC.merge(raw, null); } catch (e) { d = raw; } }
    var ps = isObj(d.projects) ? d.projects : {};
    Object.keys(ps).forEach(function (id) {
      var p = ps[id];
      if (!isObj(p) || !/^[a-z0-9]{1,40}$/.test(id)) return;
      var items = isObj(p.items) ? p.items : {}, keys = Object.keys(items);
      var edited = num(p.m), sec = null, music = 0, musicSec = 0, voice = 0;
      if (MC && typeof MC.lastEdit === "function") { try { edited = MC.lastEdit(p); } catch (e) {} }
      if (MC && typeof MC.duration === "function") { try { sec = r1(MC.duration(p)); } catch (e) { sec = null; } }
      keys.forEach(function (k) {
        var it = items[k];
        if (!isObj(it) || it.k !== "audio") return;
        if (it.tr === "a1") {
          music++;
          if (MC && typeof MC.itemDur === "function") { try { musicSec += MC.itemDur(it); } catch (e) {} }
        } else if (it.tr === "a2") voice++;
      });
      var more = { items: keys.length, music: music, voice: voice };
      if (typeof p.ar === "string" && /^\d{1,2}:\d{1,2}$/.test(p.ar)) more.aspect = p.ar;
      out.push(row(ctx, { app: "montage", id: id, name: name(p.name) || "Montage", edited: edited, empty: !keys.length,
                          kind: "video", sec: sec, more: more, target: { project: id } }));
      if (music) shelf.push({ app: "montage", kind: "video", name: name(p.name) || "Montage", parts: music,
                              sec: MC ? r1(musicSec) : null, edited: edited, target: { project: id } });
    });
  }

  // ---------- Layout (oros-layout-index, else oros-layout-data) ----------
  function layout(ctx, out) {
    var ix = read(ctx, "oros-layout-index");
    var list = isObj(ix) && Array.isArray(ix.docs) ? ix.docs : null;
    if (!list) {
      var d = read(ctx, "oros-layout-data"), dt = isObj(d) && isObj(d.dt) ? d.dt : {};
      list = (isObj(d) ? arr(d.docs) : []).filter(function (x) { return isObj(x) && !(own(dt, x.id) && num(dt[x.id]) >= num(x.m)); }).map(function (x) {
        return { id: x.id, name: x.name, m: x.m, pages: arr(x.pages).length };
      });
    }
    list.forEach(function (e) {
      if (!isObj(e) || typeof e.id !== "string" || !e.id || e.id.length > 64) return;
      var ly = isObj(e.ly) ? e.ly : {}, more = {};
      if (typeof ly.bn === "string" && name(ly.bn)) more.book = name(ly.bn);
      if (typeof ly.f === "string" && name(ly.f)) more.folder = name(ly.f);
      if (Array.isArray(ly.eds)) more.editions = ly.eds.length;
      out.push(row(ctx, { app: "layout", id: e.id, name: name(e.name) || "Layout", edited: num(e.m), empty: !(num(e.pages) > 0),
                          kind: ly.k === "cover" ? "cover" : "document", pages: Math.max(0, Math.round(num(e.pages))), more: more, target: { doc: e.id } }));
    });
  }

  // ---------- Writer (oros-writer-data) ----------
  // Words are counted from the body with its tags stripped; the text
  // itself never leaves this function.
  function words(html) {
    var t = String(html || "").replace(/<sup class="fn-ref"[^>]*>.*?<\/sup>/g, " ").replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;|&#160;/g, " ").replace(/&[a-z#0-9]+;/gi, "x");
    var m = t.match(/[^\s]+/g);
    return m ? m.length : 0;
  }
  function writer(ctx, out) {
    var d = read(ctx, "oros-writer-data");
    if (!isObj(d) || !Array.isArray(d.docs)) return;
    d.docs.forEach(function (doc) {
      if (!isObj(doc) || typeof doc.id !== "string" || !doc.id || doc.id.length > 64 || doc.del) return;
      var n = words(doc.html), more = {};
      if (isObj(doc.goal) && doc.goal.type === "words" && num(doc.goal.target) > 0) more.goal = Math.round(num(doc.goal.target));
      out.push(row(ctx, { app: "writer", id: doc.id, name: name(doc.title) || "Writer", edited: num(doc.mtime), empty: !n,
                          kind: "text", words: n, more: more, target: { doc: doc.id } }));
    });
  }

  function bench(ctx) {
    ctx = isObj(ctx) ? ctx : {};
    var c = { readJSON: typeof ctx.readJSON === "function" ? ctx.readJSON : function () { return null; },
              now: num(ctx.now) || Date.now(), montage: ctx.montage || null };
    var apps = Array.isArray(ctx.apps) ? ctx.apps.filter(function (a) { return APPS.indexOf(a) >= 0; }) : APPS.slice();
    var out = [], shelf = [];
    if (apps.indexOf("studio") >= 0) studio(c, out, shelf);
    if (apps.indexOf("montage") >= 0) montage(c, out, shelf);
    if (apps.indexOf("layout") >= 0) layout(c, out);
    if (apps.indexOf("writer") >= 0) writer(c, out);
    var by = function (x, y) { return (y.edited || 0) - (x.edited || 0) || (x.app + x.id < y.app + y.id ? -1 : 1); };
    out.sort(by);
    shelf.sort(by);
    var n = {};
    apps.forEach(function (a) { n[a] = out.filter(function (x) { return x.app === a; }).length; });
    return { projects: out, shelf: shelf, n: n };
  }

  // Gate's answer: the arguments checked (app, state, limit), newest
  // first, at most LIMIT rows, edited as an ISO date. → { text } | { err }
  var LIMIT = 60, STATES = ["empty", "active", "resting"];
  function answer(res, args) {
    args = isObj(args) ? args : {};
    if (args.app !== undefined && APPS.indexOf(args.app) < 0) return { err: "app must be one of " + APPS.join(", ") + "." };
    if (args.state !== undefined && STATES.indexOf(args.state) < 0) return { err: "state must be one of " + STATES.join(", ") + "." };
    var lim = args.limit === undefined ? 30 : Math.round(Number(args.limit));
    if (!(lim >= 1 && lim <= LIMIT)) return { err: "limit must be 1 to " + LIMIT + "." };
    var iso = function (ms) { return ms ? new Date(ms).toISOString() : null; };
    var rows = res.projects.filter(function (x) { return (!args.app || x.app === args.app) && (!args.state || x.state === args.state); });
    var o = {
      note: "Names, times and counts only (no contents). state: active = edited in the last " + ACTIVE_DAYS + " days, resting = older, empty = nothing in it yet (no clips, items, pages or words). " +
            "sec = length in seconds (Studio: to the end of the last clip; Montage: the video's length), pages = Layout pages, words = Writer words. " +
            "ref opens the project in its app (do_action or the owner's click); shelf = the music of each project.",
      counts: res.n,
      matches: rows.length,
      projects: rows.slice(0, lim).map(function (x) {
        var r = { ref: x.ref, app: x.app, name: x.name, edited: iso(x.edited), days: x.days, state: x.state, kind: x.kind };
        if (x.sec !== undefined) r.sec = x.sec;
        if (x.pages !== undefined) r.pages = x.pages;
        if (x.words !== undefined) r.words = x.words;
        Object.keys(x.more || {}).forEach(function (k) { if (x.more[k] !== null && x.more[k] !== undefined && x.more[k] !== "") r[k] = x.more[k]; });
        return r;
      }),
      shelf: args.app && args.app !== "studio" && args.app !== "montage" ? [] : res.shelf.filter(function (s) { return !args.app || s.app === args.app; }).slice(0, LIMIT).map(function (s) {
        var r = { app: s.app, kind: s.kind, parts: s.parts, sec: s.sec, edited: iso(s.edited) };
        if (s.name) r.name = s.name;
        if (s.ref) r.ref = s.ref;
        return r;
      })
    };
    if (rows.length > lim) o.more = rows.length - lim;
    return { text: JSON.stringify(o) };
  }

  var api = { bench: bench, answer: answer, APPS: APPS, STATES: STATES, ACTIVE_DAYS: ACTIVE_DAYS, LIMIT: LIMIT };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosBench = api;
})(typeof window !== "undefined" ? window : globalThis);
