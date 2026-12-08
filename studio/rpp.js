// ============================================================
// orOS Studio — REAPER projects (studio/rpp.js, window.StudioRpp),
// STUDIO-DAW wave D1 (Chris 2026-12-05: «Γκρίνια και κακό», Kithares3.rpp,
// opens in Studio without loss). Pure (no DOM, no Web Audio, no disk),
// so the app and `node --test` run the same code.
//
//   parse(text)            the .rpp text → its tree: { tag, args, lines, kids }
//                          (lines: [tokens] of the plain lines, kids: the
//                          <BLOCK> children, in order in `items`)
//   doc(text) / serialize(doc)   RT0 (1.2.0): lossless, serialize(doc(t)) === t;
//                          setLine(line, vals) changes one line in place,
//                          guids(top) names tracks, items and effects
//   toPackage(text, o)     → { content, report }: the project as an
//                          `.orosstudio` package content (studio/package.js),
//                          which StudioPackage.parse turns into a NEW project
//                          (fresh ids, every field through core.js).
//     o = { base: the orOS folder of the .rpp ("/internal/Drive/…/Song"),
//           fxMeta(id) → { sliders: [{ i, name, path? }], inst? } for a
//           NULL JSFX effect Studio has, else null,
//           name: the project's name (the file's) }
//     report = [{ k, n, x? }]: what was not carried or was carried
//     differently (k a code, n how many, x an example); see REPORT_EN.
//
// What is carried: tempo and time signature (TEMPO; a tempo envelope as
// project.tm), the master's volume and effects, markers (project.mk) and
// regions (project.rg), the loop (LOOP + SELECTION); tracks with name,
// volume, pan, mute, solo, phase, colour (PEAKCOL as rgb), folders
// (ISBUS → bus/par), sends (AUXRECV → the source's snd, mode 0 post-fader,
// else pre-fader), effects (NULL JSFX as CLAP, CLAPi or JS: sliders from
// the DPF state, by order, slider k+1 = parameter k; bypass; automation
// PARMENV → lanes fx.<slot>.<slider>; 1.1.0: a lane REAPER showed, VIS 1,
// comes back in `shown` and Studio opens it); items with position, length,
// offset, loop, fades with their shape, volume and pan, playrate with
// preserve pitch and semitones, take FX; audio sources read in place
// (base + FILE, as the decision of 2026-12-05: no copy), MIDI sources as
// notes (looped MIDI is written out). A frozen track (FREEZE) comes in
// live, as it was before freezing (its instrument, effects and MIDI),
// and its frozen audio goes on a muted track "<name> (frozen)" below it
// (Chris 2026-12-05 «Ζωντανό, με το MIDI»).
// ============================================================
(function (root) {
  "use strict";
  var C = typeof module === "object" && module.exports ? require("./core.js") : root.StudioCore;

  var VOL_MIN = C.VOL_MIN, VOL_MAX = C.VOL_MAX;
  var AUDIO_SRC = /^(WAVE|MP3|FLAC|VORBIS|OGG|OPUS|AIFF?|M4A|AAC)$/;

  // ---------- Tokens and tree ----------
  // REAPER quotes a token with ", ' or ` (no escapes inside).
  function tokens(line) {
    var out = [], i = 0, n = line.length;
    while (i < n) {
      while (i < n && (line[i] === " " || line[i] === "\t")) i++;
      if (i >= n) break;
      var q = line[i];
      if (q === "\"" || q === "'" || q === "`") {
        var j = line.indexOf(q, i + 1);
        if (j < 0) j = n;
        out.push(line.slice(i + 1, j));
        i = j + 1;
      } else {
        var k = i;
        while (k < n && line[k] !== " " && line[k] !== "\t") k++;
        out.push(line.slice(i, k));
        i = k;
      }
    }
    return out;
  }
  // RT0 (RPP-RT, Chris 2026-12-07 «Ναι, όλα με τη σειρά»: the .rpp is the
  // master, nothing is lost): every line keeps its own text (src, with its
  // indentation), its line ending (eol) and the blank lines before it
  // (lead), so serialize(doc(text)) === text, byte for byte.
  function doc(text) {
    var s = String(text || ""), bom = "";
    if (s.charCodeAt(0) === 0xfeff) { bom = "\ufeff"; s = s.slice(1); }
    var rootNode = { tag: "", args: [], lines: [], kids: [], items: [], src: null, close: null }, stack = [rootNode], lead = [];
    var rx = /([^\r\n]*)(\r\n|\n|\r|$)/g, m;
    while ((m = rx.exec(s)) !== null) {
      var raw = m[1], eol = m[2];
      if (!raw && !eol) break;
      var ln = raw.trim();
      if (!ln) { lead.push(raw + eol); continue; }
      var top = stack[stack.length - 1];
      if (ln === ">" && stack.length > 1) {
        top.close = raw; top.closeEol = eol; top.closeLead = lead; lead = [];
        stack.pop();
        continue;
      }
      if (ln[0] === "<") {
        var t = tokens(ln.slice(1)), node = { tag: t[0] || "", args: t.slice(1), lines: [], kids: [], items: [], src: raw, eol: eol, lead: lead, close: null, closeEol: "", closeLead: [] };
        lead = [];
        top.kids.push(node); top.items.push(node);
        stack.push(node);
        continue;
      }
      var tk = tokens(ln);
      tk.raw = ln; tk.src = raw; tk.eol = eol; tk.lead = lead; lead = [];
      top.lines.push(tk); top.items.push(tk);
    }
    rootNode.tail = lead;
    return { bom: bom, root: rootNode, top: rootNode.kids[0] || rootNode };
  }
  function parse(text) { return doc(text).top; }
  function serialize(d) {
    var out = [d.bom || ""];
    function put(node) {
      node.items.forEach(function (it) {
        out.push((it.lead || []).join(""));
        if (Array.isArray(it)) { out.push(it.src !== undefined ? it.src : it.raw, it.eol !== undefined ? it.eol : "\n"); return; }
        out.push(it.src !== undefined && it.src !== null ? it.src : "<" + [it.tag].concat(it.args.map(tok)).join(" "), it.eol !== undefined ? it.eol : "\n");
        put(it);
        out.push((it.closeLead || []).join(""));
        if (it.close !== null) out.push(it.close !== undefined ? it.close : ">", it.closeEol !== undefined && it.closeEol !== "" ? it.closeEol : (it.close === undefined ? "\n" : ""));
      });
    }
    put(d.root);
    out.push((d.root.tail || []).join(""));
    return out.join("");
  }
  // A token as REAPER writes it: bare when it can be, else quoted with the
  // first of " ' ` it does not hold (a value holding all three cannot be
  // written and is refused).
  function tok(v) {
    var x = String(v);
    if (x && !/[\s"'`]/.test(x)) return x;
    var q = ["\"", "'", "`"].filter(function (c) { return x.indexOf(c) < 0; })[0];
    if (!q) throw new Error("rpptoken");
    return q + x + q;
  }
  // RT0: change one plain line in place: its tokens become vals, its
  // indentation and line ending stay. Only the lines Studio owns are ever
  // changed (RT1); everything else is written back as it was.
  function setLine(tk, vals) {
    var ind = /^\s*/.exec(tk.src !== undefined ? tk.src : "")[0];
    var nl = vals.map(tok).join(" ");
    tk.length = 0;
    vals.forEach(function (v) { tk.push(String(v)); });
    tk.raw = nl; tk.src = ind + nl;
    return tk;
  }
  // RT0: REAPER's GUIDs, the identity of tracks, items and effects
  // across saves on both sides: { tracks: [{ g, node }], items: [...], fx: [...] }
  function guids(top) {
    var out = { tracks: [], items: [], fx: [] };
    (function walk(node) {
      node.kids.forEach(function (k) {
        if (k.tag === "TRACK") { var g = k.args[0] || ((line(k, "TRACKID") || [])[1]); out.tracks.push({ g: g || "", node: k }); }
        else if (k.tag === "ITEM") { var ig = line(k, "IGUID"); out.items.push({ g: ig ? ig[1] : "", node: k }); }
        walk(k);
      });
      // an effect's FXID line follows its block in the chain
      node.lines.forEach(function (l) { if (l[0] === "FXID") out.fx.push({ g: l[1] || "", line: l }); });
    })(top);
    return out;
  }
  function line(node, key) {
    for (var i = 0; i < node.lines.length; i++) if (node.lines[i][0] === key) return node.lines[i];
    return null;
  }
  function kid(node, tag) {
    for (var i = 0; i < node.kids.length; i++) if (node.kids[i].tag === tag) return node.kids[i];
    return null;
  }
  function kids(node, tag) { return node.kids.filter(function (k) { return k.tag === tag; }); }
  function num(x, d) { var v = parseFloat(x); return isFinite(v) ? v : d; }
  function linToDb(v) { return v > 0 ? Math.max(VOL_MIN, Math.min(VOL_MAX, Math.round(20 * Math.log10(v) * 10) / 10)) : VOL_MIN; }
  function linToGain(v) { return v > 0 ? Math.max(C.GAIN_MIN, Math.min(C.GAIN_MAX, Math.round(20 * Math.log10(v) * 10) / 10)) : C.GAIN_MIN; }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }

  // ---------- Base64 and the DPF state of a NULL JSFX plugin ----------
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function b64bytes(s) {
    s = String(s).replace(/[^A-Za-z0-9+/]/g, "");
    var out = [], buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      buf = (buf << 6) | B64.indexOf(s[i]); bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }
  // "__dpf_parameters_begin__\0sym\0value\0…__dpf_parameters_end__\0" → [{ sym, v }]
  function dpfParams(b64) {
    var bytes = b64bytes(b64), parts = [], cur = "";
    for (var i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) { parts.push(cur); cur = ""; } else cur += String.fromCharCode(bytes[i]);
    }
    var at = parts.indexOf("__dpf_parameters_begin__"), out = [];
    if (at < 0) return null;
    for (var j = at + 1; j + 1 < parts.length && parts[j] !== "__dpf_parameters_end__"; j += 2) out.push({ sym: parts[j], v: parseFloat(parts[j + 1]) });
    return out;
  }
  function slug(s) { return String(s || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }

  // ---------- toPackage ----------
  function toPackage(text, o) {
    o = o || {};
    var P = parse(text), rep = {}, uid = 0;
    var note = function (k, x) { var r = rep[k] = rep[k] || { k: k, n: 0 }; r.n++; if (x !== undefined && r.x === undefined) r.x = String(x).slice(0, 120); };
    if (P.tag !== "REAPER_PROJECT") throw new Error("notrpp");
    var fxMeta = typeof o.fxMeta === "function" ? o.fxMeta : function () { return null; };
    var base = String(o.base || "").replace(/\/+$/, "");

    var tp = line(P, "TEMPO") || ["TEMPO", "120", "4", "4"];
    var bpm = Math.max(C.MIN_BPM, Math.min(C.MAX_BPM, num(tp[1], 120))), sigN = Math.round(num(tp[2], 4)), sigD = Math.round(num(tp[3], 4));
    var sig = sigD === 4 && C.SIGS.indexOf(sigN) >= 0 ? sigN : 4;
    if (sig !== sigN || sigD !== 4) note("sig", sigN + "/" + sigD);
    var beat = 60 / bpm;

    // ---- effects ----
    function fxChain(node, lanesOut, max, where) {
      var out = [], bypass = false;
      if (!node) return out;
      node.items.forEach(function (it) {
        if (Array.isArray(it)) { if (it[0] === "BYPASS") bypass = it[1] === "1"; return; }
        if (it.tag === "PARMENV") { if (out.length && lanesOut) envLane(it, out[out.length - 1], lanesOut); return; }
        if (it.tag !== "CLAP" && it.tag !== "CLAPi" && it.tag !== "JS" && it.tag !== "VST" && it.tag !== "VST3" && it.tag !== "LV2") return;
        var on = !bypass;
        bypass = false;
        var id = null;
        if (it.tag === "CLAP" || it.tag === "CLAPi") { var m = /^tech\.nulljsfx\.([a-z0-9_-]+)$/.exec(it.args[1] || ""); id = m && m[1].replace(/-/g, "_"); }
        else if (it.tag === "JS") { var mj = /([a-z0-9_]+)(?:_gfx)?\.jsfx$/i.exec(it.args[0] || ""); id = mj && /null/i.test(it.args[0] || "") ? mj[1].replace(/_gfx$/, "") : null; }
        var meta = id ? fxMeta(id) : null;
        if (!meta) { note("plugin", it.args[0] || it.tag); return; }
        if (out.length >= max) { note("fxmax", where); return; }
        var slot = { u: "frpp" + String(++uid).padStart(6, "0"), id: id, on: on, s: {} };
        var sliders = (meta.sliders || []).filter(function (s) { return !s.path; });
        var byI = {};
        sliders.forEach(function (s) { byI[s.i] = s; });
        if (it.tag === "JS") {
          var vals = it.lines[0] || [];
          vals.forEach(function (v, k) { if (byI[k + 1] && v !== "-" && isFinite(parseFloat(v))) slot.s[String(k + 1)] = parseFloat(v); });
        } else {
          var st = kid(it, "STATE"), ps = st ? dpfParams(st.lines.map(function (l) { return l.raw; }).join("")) : null;
          if (!ps) note("state", it.args[0]);
          else ps.forEach(function (q, k) {
            var s = byI[k + 1];
            if (!s || slug(s.name).indexOf(slug(q.sym).split("_")[0]) < 0 && slug(q.sym).indexOf(slug(s.name).split("_")[0]) < 0) {
              // not in order: the slider whose name is the symbol
              s = sliders.filter(function (x) { return slug(x.name) === slug(q.sym); })[0] || s;
              if (!s) { note("param", id + "." + q.sym); return; }
            }
            if (isFinite(q.v)) slot.s[String(s.i)] = q.v;
          });
          slot._map = (ps || []).map(function (q, k) { return byI[k + 1] ? k + 1 : 0; });
        }
        out.push(slot);
      });
      return out;
    }
    function envLane(env, slot, lanesOut) {
      var m = /^(\d+)/.exec(env.args[0] || ""), k = m ? +m[1] : -1;
      var i = slot._map ? slot._map[k] : k + 1;
      if (!i) { note("env", env.args[4] || env.args[0]); return; }
      var act = line(env, "ACT");
      var p = env.lines.filter(function (l) { return l[0] === "PT"; }).map(function (l) { return [r6(num(l[1], 0)), num(l[2], 0)]; });
      if (!p.length) return;
      var lane = { k: C.fxLaneKey(slot.u, i), p: p };
      if (act && act[1] === "0") lane.on = false;
      var vis = line(env, "VIS");                 // VIS 1 …: the lane was shown in REAPER
      if (vis && vis[1] === "1") lane._vis = true;
      lanesOut.push(lane);
    }
    function clean(list) { return list.map(function (x) { var y = Object.assign({}, x); delete y._map; return y; }); }

    // ---- sources ----
    var sources = [], srcByPath = {};
    function sourceOf(file) {
      var rel = String(file || "").replace(/\\/g, "/");
      if (/^[a-z]:\//i.test(rel) || rel[0] === "/") { note("abspath", file); return null; }
      if (!base) { note("nobase", file); return null; }
      var path = base + "/" + rel.replace(/^\.\//, "");
      if (path.indexOf("/..") >= 0 || !C.SRC_PATH_RE.test(path)) { note("outside", file); return null; }
      if (srcByPath[path]) return srcByPath[path];
      var s = { id: "srpp" + String(sources.length + 1).padStart(6, "0"), name: rel.replace(/^.*\//, "").slice(0, 80), dur: 0, ch: 2, media: "", drive: path };
      sources.push(s); srcByPath[path] = s;
      return s;
    }

    // ---- MIDI ----
    // ccOut (STUDIO-DAW D5) gets the controller moves: [t, ctl, v] (C.clipCc's)
    function midiNotes(src, off, len, loop, ccOut) {
      var hd = line(src, "HASDATA"), ppq = hd ? num(hd[2], 960) : 960, tick = 0, on = {}, notes = [], cc = [];
      src.lines.forEach(function (l) {
        if (l[0] !== "E" && l[0] !== "e") return;
        tick += num(l[1], 0);
        var st = parseInt(l[2], 16), d1 = parseInt(l[3], 16), d2 = parseInt(l[4], 16), t = tick / ppq * beat, ty = st & 0xf0;
        if (ty === 0x90 && d2 > 0) { (on[d1] = on[d1] || []).push([t, d2]); return; }
        if (ty === 0xB0 && d1 < 120) { cc.push([t, d1, d2]); return; }
        if (ty === 0xE0) { cc.push([t, C.CC_BEND, ((d2 << 7) | d1) - 8192]); return; }
        if (ty === 0xC0) { cc.push([t, C.CC_PROG, d1]); return; }
        if (ty === 0x80 || ty === 0x90) {
          var q = on[d1] && on[d1].shift();
          if (q) notes.push([d1, q[0], Math.max(0.005, t - q[0]), q[1]]);
        }
      });
      var srcLen = tick / ppq * beat;
      if (!loop || srcLen <= 0) { if (ccOut) cc.forEach(function (q) { ccOut.push(q); }); return notes; }
      var out = [];
      for (var k = 0; k * srcLen < off + len && out.length < C.MAX_NOTES; k++) {
        notes.forEach(function (q) { var t = q[1] + k * srcLen; if (t < off + len && t + q[2] > off) out.push([q[0], r6(t), q[2], q[3]]); });
        if (ccOut) cc.forEach(function (q) { var t = q[0] + k * srcLen; if (t < off + len && ccOut.length < C.MAX_CC) ccOut.push([r6(t), q[1], q[2]]); });
      }
      return out;
    }

    // ---- items ----
    var FADE_IN = ["lin", "log", "exp", "log", "exp", "s", "s"], FADE_OUT = ["lin", "exp", "log", "exp", "log", "s", "s"];
    // An item: its active take as the clip that plays and, when it has
    // more takes, every audio take in a take lane of its own (E1: lane k
    // for the item's take k, so comping can go back to any of them).
    function itemClips(item, tid) {
      // R1: a muted item comes in muted, a locked one locked (REAPER's MUTE 1, LOCK with bit 1)
      var mu = line(item, "MUTE"), lk = line(item, "LOCK"), muted = !!(mu && mu[1] === "1"), locked = !!(lk && (parseInt(lk[1], 10) & 1));
      // the active take: the part after "TAKE SEL", else the first
      var parts = [[]], sel = 0;
      item.items.forEach(function (it) {
        if (Array.isArray(it) && it[0] === "TAKE") { parts.push([]); if (it[1] === "SEL") sel = parts.length - 1; return; }
        parts[parts.length - 1].push(it);
      });
      var main = itemClip(item, tid, parts, sel), out = main ? [main] : [];
      if (main && muted) main.mu = 1;
      if (main && locked) main.lk = 1;
      if (parts.length > 1) {
        var lost = false;
        parts.forEach(function (p, i) {
          var c = i < C.MAX_TAKES ? itemClip(item, tid, parts, i) : null;
          if (c && c.s) { c.ln = i + 1; out.push(c); } else lost = true;
        });
        if (lost) note("takes", (line(item, "NAME") || [])[1]);
      }
      return out;
    }
    function itemClip(item, tid, parts, sel) {
      var tk = parts[sel], tl = function (key) { for (var i = 0; i < tk.length; i++) if (Array.isArray(tk[i]) && tk[i][0] === key) return tk[i]; return null; };
      var tkid = function (tag) { for (var i = 0; i < tk.length; i++) if (!Array.isArray(tk[i]) && tk[i].tag === tag) return tk[i]; return null; };
      var src = tkid("SOURCE");
      if (!src) { note("nosource"); return null; }
      var at = num((line(item, "POSITION") || [])[1], 0), len = num((line(item, "LENGTH") || [])[1], 0);
      var off = num((tl("SOFFS") || [])[1], 0), loop = (line(item, "LOOP") || [])[1] === "1";
      var fi = line(item, "FADEIN") || [], fo = line(item, "FADEOUT") || [];
      // VOLPAN: take volume, take pan, item volume; a later take has TAKEVOLPAN pan, volume
      var iv = line(item, "VOLPAN") || [], itemVol = num(iv[3], 1), tv = tl("TAKEVOLPAN");
      var vp = sel > 0 && tv ? ["VOLPAN", tv[2], tv[1]] : iv, pr = tl("PLAYRATE") || [];
      var c = { id: "crpp" + String(++uid).padStart(6, "0"), t: tid, at: r6(at), off: r6(Math.max(0, off)), len: r6(len),
                gain: linToGain(num(vp[1], 1) * itemVol), fi: r6(Math.min(len, num(fi[2], 0))), fo: r6(Math.min(len, num(fo[2], 0))) };
      var fis = FADE_IN[Math.round(num(fi[1], 0))], fos = FADE_OUT[Math.round(num(fo[1], 0))];
      if (c.fi > 0 && fis && fis !== "lin") c.fis = fis;
      if (c.fo > 0 && fos && fos !== "lin") c.fos = fos;
      if (c.fi + c.fo > len) { var k = len / (c.fi + c.fo); c.fi = r6(c.fi * k); c.fo = r6(c.fo * k); }
      var pan = Math.round(num(vp[2], 0) * 100);
      if (pan) c.pan = pan;
      var name = (tl("NAME") || line(item, "NAME") || [])[1];
      if (src.tag === "SOURCE" && src.args[0] === "MIDI") {
        c.name = String(name || "MIDI").slice(0, 80);
        var ccs = [];
        c.n = midiNotes(src, off, len, loop, ccs);
        if (ccs.length) c.cc = ccs;
        if (c.n.length >= C.MAX_NOTES) note("notes", name);
        return c;
      }
      var real = src;
      if (src.args[0] === "SECTION") { note("section", name); real = kid(src, "SOURCE") || src; }
      if (!AUDIO_SRC.test(real.args[0] || "")) { note("srckind", real.args[0]); return null; }
      var s = sourceOf((line(real, "FILE") || [])[1]);
      if (!s) return null;
      c.s = s.id;
      var r = num(pr[1], 1);
      if (r !== 1) { c.r = Math.max(C.MIN_RATE, Math.min(C.MAX_RATE, r)); if (pr[2] === "1") c.pp = 1; }
      var semis = num(pr[3], 0);
      if (semis) c.st = Math.max(-24, Math.min(24, semis));
      if (loop) c.lp = 1;
      var tfx = tkid("TAKEFX");
      if (tfx) { var fx = clean(fxChain(tfx, null, C.MAX_TAKE_FX, name)); if (fx.length) c.fx = fx; }
      var cm = tl("CHANMODE");
      if (cm && cm[1] !== "0") note("chanmode", name);
      // R5: the take's volume (amplitude) and pitch (semitones) envelopes; time from the item's start
      var tenv = function (tag, f) {
        var E = tkid(tag);
        if (!E) return null;
        var pts = E.lines.filter(function (l) { return l[0] === "PT"; }).map(function (l) { return [r6(c.off + num(l[1], 0) * C.clipRate(c)), f(num(l[2], 0))]; });
        return pts.length ? pts : null;
      };
      var vt = tkid("VOLENV") && line(tkid("VOLENV"), "VOLTYPE");
      if (vt && vt[1] === "1") note("takeenv", name);
      else {
        var ev = tenv("VOLENV", function (v) { return v > 0 ? Math.max(-60, 20 * Math.log10(v)) : -60; });
        if (ev) c.ev = ev;
      }
      var ep = tenv("PITCHENV", function (v) { return v; });
      if (ep) c.ep = ep;
      ["PANENV", "MUTEENV"].forEach(function (tag) { var E = tkid(tag); if (E && line(E, "PT")) note("takeenv", name); });
      return c;
    }

    // ---- tracks ----
    var tracks = [], clips = [], stack = [], trackNodes = kids(P, "TRACK"), ids = [];
    trackNodes.forEach(function (T, i) { ids.push("trpp" + String(i + 1).padStart(6, "0")); });
    var sends = [], shown = [];
    trackNodes.forEach(function (T, i) {
      var id = ids[i], vp = line(T, "VOLPAN") || [], ms = line(T, "MUTESOLO") || [], bus = line(T, "ISBUS") || ["ISBUS", "0", "0"];
      var name = String((line(T, "NAME") || [])[1] || "").slice(0, 80);
      var t = { id: id, name: name, color: C.COLORS[i % C.COLORS.length], vol: linToDb(num(vp[1], 1)), pan: Math.round(num(vp[2], 0) * 100),
                mute: ms[1] === "1", solo: !!ms[2] && ms[2] !== "0", ord: tracks.length, fx: [] };
      var pc = num((line(T, "PEAKCOL") || [])[1], 16576);
      if (pc !== 16576 && pc & 0x1000000) t.rgb = "#" + [pc & 255, (pc >> 8) & 255, (pc >> 16) & 255].map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
      if ((line(T, "IPHASE") || [])[1] === "1") t.ph = 1;
      if (stack.length) t.par = stack[stack.length - 1];
      var ms2 = line(T, "MAINSEND");
      if (ms2 && ms2[1] === "0") note("mainsend", name);
      var lanes = [], fz = kid(T, "FREEZE");
      // a frozen track: its chain before the freeze, then the rest
      t.fx = clean(fxChain(fz ? kid(fz, "FXCHAIN") : null, lanes, C.MAX_FX, name).concat(fxChain(kid(T, "FXCHAIN"), lanes, C.MAX_FX, name)));
      if (t.fx.length > C.MAX_FX) { note("fxmax", name); t.fx = t.fx.slice(0, C.MAX_FX); }
      var vis = lanes.filter(function (l) { return l._vis; })[0];
      lanes.forEach(function (l) { delete l._vis; });
      if (lanes.length) t.auto = lanes;
      if (vis) {                                  // shown on import: the track's place, the slot's place and the slider
        var lf = C.laneFx(vis.k), si = lf ? t.fx.map(function (x) { return x.u; }).indexOf(lf.u) : -1;
        if (si >= 0) shown.push({ t: tracks.length, s: si, i: lf.i });
      }
      ["VOLENV2", "PANENV2", "VOLENV", "PANENV", "MUTEENV", "WIDTHENV2"].forEach(function (tag) { if (kid(T, tag) && line(kid(T, tag), "PT")) note("trackenv", name + " " + tag); });
      tracks.push(t);
      (fz ? kids(fz, "ITEM") : []).concat(kids(T, "ITEM").filter(function (it) { return !fz || !line(it, "FREEZE"); })).forEach(function (it) {
        itemClips(it, id).forEach(function (c) { clips.push(c); });
      });
      if (fz) {                                   // the frozen audio, for reference
        var frozen = kids(T, "ITEM").filter(function (it) { return line(it, "FREEZE"); });
        if (frozen.length) {
          var ref = { id: id + "z", name: (name + " (frozen)").slice(0, 80), color: t.color, vol: t.vol, pan: t.pan, mute: true, solo: false, ord: tracks.length, fx: [] };
          if (t.par) ref.par = t.par;
          if (t.rgb) ref.rgb = t.rgb;
          tracks.push(ref);
          frozen.forEach(function (it) { itemClips(it, ref.id).forEach(function (c) { clips.push(c); }); });
        }
      }
      T.lines.filter(function (l) { return l[0] === "AUXRECV"; }).forEach(function (l) {
        var from = ids[+l[1]];
        if (!from) return;
        var q = { from: from, to: id, vol: linToDb(num(l[3], 1)), pan: Math.round(num(l[4], 0) * 100) };
        if (l[2] !== "0") q.pre = true;
        if (l[2] === "1") note("prefx", name);
        sends.push(q);
      });
      // folders: ISBUS 1 1 opens one, ISBUS 2 -n closes n after this track
      if (bus[1] === "1") { t.bus = 1; stack.push(id); }
      else if (bus[1] === "2") { for (var n = -Math.round(num(bus[2], -1)); n > 0 && stack.length; n--) stack.pop(); }
    });
    sends.forEach(function (q) {
      var t = tracks.filter(function (x) { return x.id === q.from; })[0];
      if (!t) return;
      var s = { to: q.to, vol: q.vol, pan: q.pan };
      if (q.pre) s.pre = true;
      (t.snd = t.snd || []).push(s);
    });
    if (tracks.length > C.MAX_TRACKS) note("tracks", tracks.length);
    if (clips.length > C.MAX_CLIPS) note("clips", clips.length);

    // ---- project ----
    var mv = line(P, "MASTER_VOLUME") || [];
    var mlanes = [], mfx = clean(fxChain(kid(P, "MASTERFXLIST"), mlanes, C.MAX_FX, "master"));
    if (mlanes.length) note("masterenv", mlanes.length);
    var lp = line(P, "LOOP"), sel = line(P, "SELECTION") || [];
    var a = num(sel[1], 0), b = num(sel[2], 0);
    var project = { id: "prpp000001", name: String(o.name || (line(P, "TITLE") || [])[1] || "REAPER").slice(0, 200), bpm: bpm, sig: sig,
                    vol: linToDb(num(mv[1], 1)), loop: { on: !!(lp && lp[1] === "1" && b > a), a: r6(a), b: r6(b) }, fx: mfx };
    var te = kid(P, "TEMPOENVEX"), pts = te ? te.lines.filter(function (l) { return l[0] === "PT"; }) : [];
    if (pts.length > 1) {
      project.tm = pts.map(function (l) { return { t: r6(num(l[1], 0)), bpm: num(l[2], bpm) }; });
      note("tempomap", pts.length);
    }
    var mk = [], rg = [], open = {};
    P.lines.filter(function (l) { return l[0] === "MARKER"; }).forEach(function (l) {
      var idx = l[1], t = num(l[2], 0), nm = l[3] || "", fl = Math.round(num(l[4], 0));
      if (fl & 1) {
        if (open[idx] !== undefined) { rg.push({ a: open[idx].t, b: r6(t), n: open[idx].n }); delete open[idx]; }
        else open[idx] = { t: r6(t), n: nm };
      } else mk.push({ id: "k" + String(mk.length + 1).padStart(7, "0"), t: r6(t), n: nm });
    });
    if (mk.length) project.mk = mk;
    if (rg.length) project.rg = rg;

    var report = Object.keys(rep).map(function (k) { return rep[k]; });
    return {
      content: { kind: "oros-studio-package", ver: 1, project: project, tracks: tracks, sources: sources, clips: clips },
      report: report,
      shown: shown,
      counts: { tracks: tracks.length, clips: clips.length, sources: sources.length, fx: tracks.reduce(function (n, t) { return n + t.fx.length; }, 0) + clips.reduce(function (n, c) { return n + (c.fx ? c.fx.length : 0); }, 0) }
    };
  }

  // What each report code means (the import's summary and the Gate's answer).
  var REPORT_EN = {
    sig: "a time signature Studio does not have (4/4 used)", plugin: "an effect that is not a NULL JSFX effect Studio has",
    fxmax: "effects past the limit of a chain", state: "an effect whose settings could not be read (defaults used)",
    param: "an effect setting Studio does not know", env: "an automation lane of a setting Studio does not know",
    abspath: "a media file outside the project folder", nobase: "media while the project is not in an orOS Drive folder",
    outside: "a media file outside orOS Drive", muted: "a muted item (left out)", takes: "an item with MIDI takes or more than 16 (the active one used)",
    nosource: "an item without a source", section: "a section or reversed source (the whole file used)", srckind: "a source kind Studio cannot play",
    notes: "a MIDI item with more notes than a clip holds", chanmode: "an item playing one channel (both used)",
    mainsend: "a track that does not play to its folder or the master (it does in Studio)", trackenv: "a track volume, pan or mute envelope", takeenv: "a take pan or mute envelope, or a fader-scaled take volume envelope",
    prefx: "a pre-effects send (sent after the effects)", tracks: "more tracks than Studio holds", clips: "more items than Studio holds",
    masterenv: "automation on the master's effects", tempomap: "tempo changes (MIDI follows the first tempo)"
  };

  var api = { VERSION: "1.2.0", parse: parse, doc: doc, serialize: serialize, tok: tok, setLine: setLine, guids: guids, tokens: tokens, dpfParams: dpfParams, toPackage: toPackage, REPORT_EN: REPORT_EN };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioRpp = api;
})(typeof window !== "undefined" ? window : this);
