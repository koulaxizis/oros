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
//   patch(text, cur, link, o)    RT1 (1.3.0): Studio's changes back into the .rpp;
//                          1.8.0 (P2): what an effect learnt in Studio
//                          (@serialize: a noise profile, a pattern) is
//                          reported as rt.learnt; REAPER's own state stays.
//                          1.9.0 (C30): a JSFX lane is named after the
//                          plugin's desc: line, as REAPER names it.
//                          1.11.0 (P2 part 2): the learnt state goes both
//                          ways: a JSFX's <JS_SER> (@serialize, float32)
//                          and a CLAP's DPF state keys through NULL JSFX's
//                          NULLState (o.nullState); rt.learnt only where it
//                          cannot (VST3, no NULLState, nothing to carry).
//                          1.12.0 (P3, Spectral Edit): a clip's spectral
//                          edits (clip.sp) are NULL Spectral Edit, first in
//                          the item's take FX (Time Base Source, Playrate =
//                          the clip's rate, the edits as its state), both
//                          ways; anything else stays a take FX.
//                          1.13.0 (P4): a Sample Keys set Studio keeps
//                          (/internal/Studio/keys/<id>.txt) is a CLAP's
//                          setfile "studio/<id>.txt" (resolved by NULL under
//                          Data/null_jsfx_keys), both ways; other file
//                          sliders (an IR, a JSFX's Set File index) are
//                          reported (rt.fxfile).
//                          1.7.0 (P1, orOS-20261208-parity-1): also new NULL
//                          effects (the project's NULL form, else o.nullForm,
//                          else CLAP), their PARMENV lanes, new lanes of
//                          linked effects, chain order, track order, folders
//                          (ISBUS), sends (AUXRECV) and a missing MASTER_VOLUME;
//                          linkOf names its parts by REAPER's GUIDs, hash(text)
//                          setLine(line, vals) changes one line in place,
//                          guids(top) names tracks, items and effects
//   lockPath / lockText / lockState / beatState / conflictName
//                          RT2 (1.4.0): who has the .rpp open (the lock
//                          file beside it, Reaper Daemon's heartbeat) and
//                          the name of a conflict copy
//   studioLockPath / elsewhere
//                          RT-LOCK2 (1.6.0): Studio's own lock file, and
//                          who has the song open from both files
//   toPackage(text, o)     → { content, report }: the project as an
//                          `.orosstudio` package content (studio/package.js),
//                          which StudioPackage.parse turns into a NEW project
//                          (fresh ids, every field through core.js).
//     o = { base: the orOS folder of the .rpp ("/internal/Drive/…/Song"),
//           fxMeta(id) → { sliders: [{ i, name, path? }], inst?, params? } for a
//           (params, 1.5.0 FX-MAP: NULL JSFX's params.json sliders, so a
//           CLAP/VST3 state is read and written by DPF symbol)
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
  // TH-4: UTF-8 both ways, and a lyric text event (FF 05) of a <X block
  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.codePointAt(i);
      if (c > 0xffff) i++;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }
  function utf8Str(b) {
    var s = "";
    for (var i = 0; i < b.length; i++) {
      var c = b[i], k = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : c >= 0xc0 ? 1 : 0, v = k === 3 ? c & 7 : k === 2 ? c & 15 : k === 1 ? c & 31 : c;
      var ok = k && i + k < b.length;
      for (var j = 1; ok && j <= k; j++) if ((b[i + j] & 0xc0) !== 0x80) ok = false;
      if (ok) { for (j = 1; j <= k; j++) v = (v << 6) | (b[i + j] & 63); i += k; } else if (k) v = 0xfffd;
      s += v >= 32 && v !== 127 ? String.fromCodePoint(v) : " ";
    }
    return s;
  }
  // a <X block's text if it is a lyric event, else null
  function xLyric(x) {
    var b = b64bytes(x.lines.map(function (l) { return l.raw !== undefined ? l.raw : l.join(""); }).join(""));
    return b.length >= 2 && b[0] === 0xff && b[1] === 0x05 ? utf8Str(b.slice(2)) : null;
  }
  // the lyric events of a MIDI source, in order
  function lyricEvents(src) {
    var out = [];
    src.kids.forEach(function (x) { if (x.tag === "X" || x.tag === "x") { var y = xLyric(x); if (y !== null) out.push(y); } });
    return out;
  }
  // syllables as karaoke files hold them ("kar-" goes on, "/" a new line) → the clip's lyrics (notes.js lyricsText)
  function lyricsText(list) {
    var out = "";
    list.forEach(function (raw) {
      var x = String(raw), nl = /^\s*[\/\\]/.test(x);
      x = x.replace(/^\s*[\/\\]/, "").trim();
      if (!x) return;
      if (out) out += nl ? "\n" : /-$/.test(out) ? "" : " ";
      out += x;
    });
    return C.normLyrics ? C.normLyrics(out) : out.slice(0, 6000);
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
  // P2 part 2: the DPF state section ("__dpf_state_begin__\0key\0value\0…
  // __dpf_state_end__\0", before the parameters; STATE_FORMATS.md 3) as
  // { key: value } (values UTF-8), or null without one
  function utf8In(bytes) { try { return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes))); } catch (e) { return String.fromCharCode.apply(null, bytes); } }
  function utf8Out(str) { var b = unescape(encodeURIComponent(String(str))), out = []; for (var i = 0; i < b.length; i++) out.push(b.charCodeAt(i)); return out; }
  function dpfSplit(b64) {
    var bytes = b64bytes(b64), parts = [], cur = [];
    for (var i = 0; i < bytes.length; i++) { if (bytes[i] === 0) { parts.push(cur); cur = []; } else cur.push(bytes[i]); }
    return { parts: parts, tail: cur };
  }
  function partIs(p, str) { if (p.length !== str.length) return false; for (var i = 0; i < str.length; i++) if (p[i] !== str.charCodeAt(i)) return false; return true; }
  // P4 (NULL JSFX inbox nulljsfx-20261221-p4-setfile-reply): a Sample Keys
  // set Studio keeps (/internal/Studio/keys/<id>.txt) is the CLAP's
  // `setfile` "studio/<id>.txt", which NULL resolves under REAPER's
  // Data/null_jsfx_keys (orOS-Studio.lua copies the sets there); and back
  var KEYS_SET_RE = /^\/internal\/Studio\/keys\/([a-z0-9][a-z0-9-]{0,39})\.txt$/, SETFILE_RE = /^studio\/([a-z0-9][a-z0-9-]{0,39})\.txt$/;
  function keysSetfile(slot) {
    var m = slot && slot.id === "sample_keys" && slot.f ? KEYS_SET_RE.exec(slot.f["13"] || "") : null;
    return m ? "studio/" + m[1] + ".txt" : null;
  }
  function keysFromSetfile(v) { var m = SETFILE_RE.exec(String(v || "").replace(/\\/g, "/")); return m ? "/internal/Studio/keys/" + m[1] + ".txt" : null; }
  // P5 Print for REAPER (plan orOS-20261208-parity-1): a clip whose sound
  // only Studio's own DSP makes (stretch with the pitch kept, semitones,
  // formants, stretch markers, the pitch envelope, reverse) goes into the
  // item as one more take, the active one: Studio's own copy of the clip
  // as a 32-bit float WAV in "Media/orOS print/<name>-<key>.wav" beside
  // the .rpp, played at rate 1 (pitch kept) or at the clip's rate (pitch
  // moving), so REAPER plays the very samples Studio plays. The take the
  // clip came from stays as it was (REAPER's own stretch, one click
  // away). key = printKey: the source's file name and every field that
  // makes the copy; "<same>.json" beside it keeps the Studio-only fields
  // (sm, ep, fm, rv, sp), which come back on import only when the key
  // they make is the file's (nothing changed the clip in REAPER).
  var PRINT_DIR = "Media/orOS print", PRINT_RE = /(?:^|\/)Media\/orOS print\/([^\/]{1,80})-([0-9a-f]{16})\.wav$/i;
  var PRINT_SIDE = ["sm", "ep", "fm", "rv", "sp"];
  function printKey(c, file) {
    var s = JSON.stringify([String(file || "").replace(/\\/g, "/").replace(/^.*\//, ""), c.rv === 1 ? 1 : 0, c.pp === 1 ? C.clipRate(c) : 1, c.st || 0,
                            c.fm === 1 ? 1 : 0, c.sm || null, c.ep || null, c.sp || null]);
    return hash("p5a|" + s) + hash("p5b|" + s);
  }
  function printName(name, key) {
    var n = String(name || "").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[\\\/:*?"'`<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "clip";
    return PRINT_DIR + "/" + n + "-" + key + ".wav";
  }
  function printSideText(c, key) {
    var o = {};
    PRINT_SIDE.forEach(function (k) { if (c[k] !== undefined && c[k] !== null) o[k] = c[k]; });
    return JSON.stringify({ orOS: "studio-print", v: 1, k: key, c: o });
  }
  // the print takes' WAVs a .rpp names ("Media/orOS print/…", / slashes)
  function printFiles(text) {
    var out = [], rx = /^\s*FILE\s+("[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`|\S+)/gm, m;
    while ((m = rx.exec(String(text || ""))) !== null) {
      var v = m[1].replace(/^["'`]|["'`]$/g, "").replace(/\\/g, "/");
      if (PRINT_RE.test(v) && out.indexOf(v) < 0 && out.length < 4096) out.push(v);
    }
    return out;
  }
  // a part (take) of an item that is a print → { rel, key, src }
  function partPrint(p) {
    for (var i = 0; i < p.length; i++) {
      var x = p[i];
      if (Array.isArray(x) || x.tag !== "SOURCE" || x.args[0] !== "WAVE") continue;
      var f = line(x, "FILE"), rel = f ? String(f[1] || "").replace(/\\/g, "/") : "", m = PRINT_RE.exec(rel);
      if (m) return { rel: rel, key: m[2].toLowerCase(), src: x };
    }
    return null;
  }
  function dpfState(b64) {
    var sp = dpfSplit(b64), parts = sp.parts, at = -1, out = {};
    for (var j = 0; j < parts.length; j++) if (partIs(parts[j], "__dpf_state_begin__")) { at = j; break; }
    if (at < 0) return null;
    for (var q = at + 1; q + 1 < parts.length && !partIs(parts[q], "__dpf_state_end__"); q += 2) out[utf8In(parts[q])] = utf8In(parts[q + 1]);
    return out;
  }
  // a DPF state with its state section's keys set from kv (other keys,
  // the parameters and the closing bytes kept); a section is added before
  // the parameters when there is none
  function dpfStateWrite(b64, kv) {
    var sp = dpfSplit(b64), parts = sp.parts, at = -1, end = -1, pb = -1, j;
    for (j = 0; j < parts.length; j++) {
      if (at < 0 && partIs(parts[j], "__dpf_state_begin__")) at = j;
      else if (at >= 0 && end < 0 && partIs(parts[j], "__dpf_state_end__")) end = j;
      if (pb < 0 && partIs(parts[j], "__dpf_parameters_begin__")) pb = j;
    }
    if (pb < 0) return null;
    var keys = Object.keys(kv);
    if (at < 0) {
      var sec = [utf8Out("__dpf_state_begin__")];
      keys.forEach(function (k) { sec.push(utf8Out(k), utf8Out(kv[k])); });
      sec.push(utf8Out("__dpf_state_end__"));
      parts = parts.slice(0, pb).concat(sec, parts.slice(pb));
    } else {
      if (end < 0) return null;
      var seen = {};
      for (j = at + 1; j + 1 < end; j += 2) { var k0 = utf8In(parts[j]); if (Object.prototype.hasOwnProperty.call(kv, k0)) { parts[j + 1] = utf8Out(kv[k0]); seen[k0] = 1; } }
      var add = [];
      keys.forEach(function (k) { if (!seen[k]) add.push(utf8Out(k), utf8Out(kv[k])); });
      parts = parts.slice(0, end).concat(add, parts.slice(end));
    }
    var outB = [];
    parts.forEach(function (p) { p.forEach(function (x) { outB.push(x); }); outB.push(0); });
    sp.tail.forEach(function (x) { outB.push(x); });
    return b64enc(outB);
  }
  // a JSFX's @serialize numbers as REAPER keeps them in <JS_SER> (base64 of
  // little-endian float32) and back
  function serRead(b64) {
    var b = b64bytes(b64), out = [];
    if (!b.length || b.length % 4) return null;
    var dv = new DataView(new Uint8Array(b).buffer);
    for (var i = 0; i < b.length; i += 4) { var v = dv.getFloat32(i, true); if (!isFinite(v)) return null; out.push(v); }
    return out;
  }
  function serText(arr) {
    var u = new Uint8Array(arr.length * 4), dv = new DataView(u.buffer);
    arr.forEach(function (v, i) { dv.setFloat32(i * 4, +v || 0, true); });
    return b64enc(Array.prototype.slice.call(u));
  }
  function serLines(b64, ind) { var L = []; for (var q = 0; q < b64.length; q += 128) L.push(ind + b64.slice(q, q + 128)); return L; }
  function learnsMeta(m) { return !!(m && (m.serialize || (m.jsfx && m.jsfx.serialize))); }
  // FX-MAP: meta.params (params.json sliders) as symbol → { slider, param, min, max, def, step }
  function symMap(meta) {
    if (!meta || !Array.isArray(meta.params)) return null;
    var m = {}, n = 0;
    meta.params.forEach(function (e) {
      if (e && typeof e.symbol === "string" && e.symbol && typeof e.slider === "number" && !e.file) { m[e.symbol] = e; n++; }
    });
    return n ? m : null;
  }
  // a DPF value as the slider holds it (STATE_FORMATS.md): NaN = the
  // default, clamped, snapped to the step grid from min, 12 digits
  function paramVal(v, e) {
    var lo = typeof e.min === "number" ? e.min : -Infinity, hi = typeof e.max === "number" ? e.max : Infinity;
    if (!isFinite(v)) v = typeof e.def === "number" ? e.def : 0;
    v = Math.max(lo, Math.min(hi, v));
    if (typeof e.step === "number" && e.step > 0 && isFinite(lo)) v = Math.max(lo, Math.min(hi, lo + Math.round((v - lo) / e.step) * e.step));
    return +v.toPrecision(12);
  }
  function slug(s) { return String(s || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }

  // ---------- toPackage ----------
  function toPackage(text, o) {
    o = o || {};
    var P = o.doc ? o.doc.top : parse(text), rep = {}, uid = 0;
    // RT1: with o.doc, where each part came from (for patch): pkg id → { g: REAPER's GUID, n: its node, … }
    var at = { t: {}, c: {}, f: {}, l: {} };
    function fxGuid(chain, it) {
      var i = chain.items.indexOf(it);
      for (var j = i + 1; j < chain.items.length; j++) {
        var x = chain.items[j];
        if (!Array.isArray(x)) { if (x.tag === "PARMENV" || x.tag === "JS_SER") continue; break; }
        if (x[0] === "BYPASS") break;
        if (x[0] === "FXID") return x[1] || "";
      }
      return "";
    }
    var note = function (k, x) { var r = rep[k] = rep[k] || { k: k, n: 0 }; r.n++; if (x !== undefined && r.x === undefined) r.x = String(x).slice(0, 120); };
    if (P.tag !== "REAPER_PROJECT") throw new Error("notrpp");
    var fxMeta = typeof o.fxMeta === "function" ? o.fxMeta : function () { return null; };
    var NS = o.nullState || null;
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
        // P2 part 2: a JSFX's learnt state (@serialize) follows its block
        if (it.tag === "JS_SER") {
          var lastS = out[out.length - 1], la0 = lastS && at.f[lastS.u];
          if (la0 && la0.kind === "JS" && la0.ser === undefined) {
            la0.ser = it;
            var sm = fxMeta(lastS.id), arr = learnsMeta(sm) ? serRead(it.lines.map(function (l) { return l.raw; }).join("")) : null;
            if (arr && arr.length) lastS.st = arr;
          }
          return;
        }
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
        var byI = {}, pi = [];
        sliders.forEach(function (s) { byI[s.i] = s; });
        if (it.tag === "JS") {
          var vals = it.lines[0] || [];
          vals.forEach(function (v, k) { if (byI[k + 1] && v !== "-" && isFinite(parseFloat(v))) slot.s[String(k + 1)] = parseFloat(v); });
        } else {
          var st = kid(it, "STATE"), ps = st ? dpfParams(st.lines.map(function (l) { return l.raw; }).join("")) : null;
          var bySym = symMap(meta);
          if (!ps) note("state", it.args[0]);
          else if (bySym) {                         // FX-MAP: by symbol, exactly (params.json)
            var map = [];
            ps.forEach(function (q, k) {
              var e = bySym[q.sym];
              if (!e || !byI[e.slider]) { note("param", id + "." + q.sym); return; }
              pi[k] = e.slider; map[e.param != null ? e.param : k] = e.slider;
              slot.s[String(e.slider)] = paramVal(q.v, e);
            });
            slot._map = map;
          }
          else ps.forEach(function (q, k) {
            var s = byI[k + 1];
            if (!s || slug(s.name).indexOf(slug(q.sym).split("_")[0]) < 0 && slug(q.sym).indexOf(slug(s.name).split("_")[0]) < 0) {
              // not in order: the slider whose name is the symbol
              s = sliders.filter(function (x) { return slug(x.name) === slug(q.sym); })[0] || s;
              if (!s) { note("param", id + "." + q.sym); return; }
            }
            pi[k] = s.i;
            if (isFinite(q.v)) slot.s[String(s.i)] = q.v;
          });
          if (!bySym) slot._map = (ps || []).map(function (q, k) { return byI[k + 1] ? k + 1 : 0; });
          // P2 part 2: what the effect learnt in REAPER, through NULL JSFX's NULLState
          if (st && NS && learnsMeta(meta) && it.tag !== "VST" && it.tag !== "VST3") {
            var kv = dpfState(st.lines.map(function (l) { return l.raw; }).join("")), arr2 = kv ? NS.fromDpf(id, kv) : null;
            if (Array.isArray(arr2) && arr2.length) slot.st = arr2;
          }
          // P4: Sample Keys' set file, when it is one Studio keeps
          if (st && id === "sample_keys" && (it.tag === "CLAP" || it.tag === "CLAPi")) {
            var kvs = dpfState(st.lines.map(function (l) { return l.raw; }).join("")), kp = kvs ? keysFromSetfile(kvs.setfile) : null;
            if (kp) slot.f = { "13": { keys: kp.replace(/^.*\//, "").replace(/\.txt$/, "") } };   // package form (package.js)
          }
        }
        out.push(slot);
        at.f[slot.u] = { g: fxGuid(node, it), n: it, chain: node, map: slot._map, pi: pi, kind: it.tag, sliders: sliders };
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
      at.l[lane.k] = { n: env, u: slot.u, i: i, k: k };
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
    function midiNotes(src, off, len, loop, ccOut, lyOut) {
      var hd = line(src, "HASDATA"), ppq = hd ? num(hd[2], 960) : 960, tick = 0, on = {}, notes = [], cc = [];
      // TH-4: every event in order, <X blocks too (their delta moves the time on); lyric events (FF 05) to lyOut
      src.items.forEach(function (l) {
        if (!Array.isArray(l)) {
          if (l.tag !== "X" && l.tag !== "x") return;
          tick += num(l.args[0], 0);
          var ly = xLyric(l);
          if (ly !== null && lyOut) lyOut.push(ly);
          return;
        }
        if (l[0] === "X" || l[0] === "x") { tick += num(l[1], 0); return; }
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
      var parts = [[]], sel = 0, heads = [null];
      item.items.forEach(function (it) {
        if (Array.isArray(it) && it[0] === "TAKE") { parts.push([]); heads.push(it); if (it[1] === "SEL") sel = parts.length - 1; return; }
        parts[parts.length - 1].push(it);
      });
      // P5: Studio's print take is not a take of its own: the clip is the
      // take it was printed from (the one before it), and when the print
      // plays, the Studio-only fields come back from its .json
      var pri = -1, pinfo = null;
      if (parts.length > 1) parts.some(function (p, i) { var f = partPrint(p); if (f) { pri = i; pinfo = f; } return !!f; });
      var orig = sel;
      if (pri >= 0 && sel === pri) orig = pri > 0 ? pri - 1 : 1;
      var real = parts.length - (pri >= 0 ? 1 : 0);
      var main = itemClip(item, tid, parts, orig), out = main ? [main] : [], ig = (line(item, "IGUID") || [])[1] || "";
      if (main) at.c[main.id] = { g: ig, n: item, part: parts[orig], sel: orig, takes: real, loop: (line(item, "LOOP") || [])[1] === "1",
                                  heads: heads, parts: parts, pr: pri >= 0 ? { i: pri, part: parts[pri], on: sel === pri, rel: pinfo.rel, key: pinfo.key, src: pinfo.src } : null };
      if (main && pri >= 0 && sel === pri && main.s) {
        var side = o.printSide && o.printSide[pinfo.rel], sc0 = side && side.orOS === "studio-print" && side.k === pinfo.key && side.c && typeof side.c === "object" ? side.c : null;
        var srcNode = null;
        parts[orig].forEach(function (x) { if (!Array.isArray(x) && x.tag === "SOURCE") srcNode = x; });
        var file = srcNode ? (line(kid(srcNode, "SOURCE") || srcNode, "FILE") || [])[1] : "";
        if (sc0) {
          var cand = Object.assign({}, main);
          PRINT_SIDE.forEach(function (k) { delete cand[k]; if (sc0[k] !== undefined) cand[k] = sc0[k]; });
          if (printKey(cand, file) === pinfo.key) { PRINT_SIDE.forEach(function (k) { delete main[k]; if (cand[k] !== undefined) main[k] = cand[k]; }); }
          else note("print", main.name);
        } else note("print", main.name);
      }
      if (main && muted) main.mu = 1;
      if (main && locked) main.lk = 1;
      if (real > 1) {
        var lost = false;
        parts.forEach(function (p, i) {
          if (i === pri) return;
          var c = i < C.MAX_TAKES ? itemClip(item, tid, parts, i) : null;
          if (c && c.s) { c.ln = i + 1; out.push(c); at.c[c.id] = { g: ig + "#" + i, n: item, part: p, sel: i, takes: parts.length, lane: true }; } else lost = true;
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
        var ccs = [], lys = [];
        c.n = midiNotes(src, off, len, loop, ccs, lys);
        if (ccs.length) c.cc = ccs;
        if (lys.length) { var ly = lyricsText(lys); if (ly) c.ly = ly; }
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
      if (tfx) {
        var fx = clean(fxChain(tfx, null, C.MAX_TAKE_FX, name));
        // P3: a NULL Spectral Edit first in the chain is the clip's spectral edits
        var sp0 = fx.length && !loop ? spFrom(fx[0]) : null;
        if (sp0) { c.sp = sp0; fx = fx.slice(1); }
        if (fx.length) c.fx = fx;
      }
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
      at.t[id] = { g: T.args[0] || (line(T, "TRACKID") || [])[1] || "", n: T, frozen: !!fz };
      (fz ? kids(fz, "ITEM") : []).concat(kids(T, "ITEM").filter(function (it) { return !fz || !line(it, "FREEZE"); })).forEach(function (it) {
        itemClips(it, id).forEach(function (c) { clips.push(c); if (fz && at.c[c.id]) at.c[c.id].frozen = true; });
      });
      if (fz) {                                   // the frozen audio, for reference
        var frozen = kids(T, "ITEM").filter(function (it) { return line(it, "FREEZE"); });
        if (frozen.length) {
          var ref = { id: id + "z", name: (name + " (frozen)").slice(0, 80), color: t.color, vol: t.vol, pan: t.pan, mute: true, solo: false, ord: tracks.length, fx: [] };
          if (t.par) ref.par = t.par;
          if (t.rgb) ref.rgb = t.rgb;
          tracks.push(ref);
          at.t[ref.id] = { ref: true };
          frozen.forEach(function (it) { itemClips(it, ref.id).forEach(function (c) { clips.push(c); if (at.c[c.id]) at.c[c.id].frozen = true; }); });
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
      at: o.doc ? at : undefined,
      counts: { tracks: tracks.length, clips: clips.length, sources: sources.length, fx: tracks.reduce(function (n, t) { return n + t.fx.length; }, 0) + clips.reduce(function (n, c) { return n + (c.fx ? c.fx.length : 0); }, 0) }
    };
  }

  // ---------- RT1: save a Studio project back into its .rpp (a patch) ----------
  // patch(text, cur, link, o) → { text, report, link, changed }
  //   text  the .rpp as it is on the disk (the one Studio linked: hash checked by the caller)
  //   cur   { project, tracks, clips, sources }: the Studio project now (Studio ids)
  //   link  { t: { trackGuid: trackId }, c: { itemGuid[#take]: clipId }, f: { fxGuid: slotUid } }
  //   o     toPackage's options, plus guid() (a new "{…}" GUID) for what Studio added
  // Only what Studio changed is written, each on its own line; every other
  // byte stays. What cannot be written yet is reported (report codes rt.*)
  // and stays in Studio's own copy.
  var SRC_KIND = { wav: "WAVE", wave: "WAVE", mp3: "MP3", flac: "FLAC", ogg: "VORBIS", oga: "VORBIS", opus: "OPUS", aif: "AIFF", aiff: "AIFF", m4a: "M4A" };
  var FI_CODE = { lin: 0, log: 1, exp: 2, s: 5 }, FO_CODE = { lin: 0, exp: 1, log: 2, s: 5 };
  function fmt(x) {
    var v = Math.round(x * 1e14) / 1e14;
    if (!isFinite(v) || Math.abs(v) < 5e-15) return "0";
    return v.toFixed(14).replace(/0+$/, "").replace(/\.$/, "");
  }
  function same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }
  function dbLin(db) { return Math.pow(10, db / 20); }
  function rndGuid() {
    var h = "0123456789ABCDEF", s = "";
    for (var i = 0; i < 32; i++) s += h[Math.floor(Math.random() * 16)];
    return "{" + s.slice(0, 8) + "-" + s.slice(8, 12) + "-" + s.slice(12, 16) + "-" + s.slice(16, 20) + "-" + s.slice(20) + "}";
  }
  function indentOf(node) { return /^\s*/.exec(node.src || "")[0]; }
  function mkLine(node, vals) {
    var tk = vals.map(String), nl = vals.map(tok).join(" ");
    tk.raw = nl; tk.src = indentOf(node) + "  " + nl; tk.eol = node.eol || "\n"; tk.lead = [];
    return tk;
  }
  // set the line `key` of node (made, first in the block, when it is not there)
  function putLine(node, key, vals) {
    var l = line(node, key);
    if (l) return setLine(l, vals);
    var tk = mkLine(node, vals);
    node.lines.unshift(tk); node.items.unshift(tk);
    return tk;
  }
  // set some tokens of a line, the others as they are
  function putTokens(l, at) {
    var v = l.slice();
    Object.keys(at).forEach(function (i) { while (v.length < +i) v.push("0"); v[+i] = at[i]; });
    return setLine(l, v);
  }
  function dropItem(parent, it) {
    var i = parent.items.indexOf(it);
    if (i >= 0) parent.items.splice(i, 1);
    var a = Array.isArray(it) ? parent.lines : parent.kids, j = a.indexOf(it);
    if (j >= 0) a.splice(j, 1);
  }
  function parentOf(root, node) {
    var hit = null;
    (function walk(n) { if (hit) return; for (var i = 0; i < n.kids.length; i++) { if (n.kids[i] === node) { hit = n; return; } walk(n.kids[i]); } })(root);
    return hit;
  }
  // text lines → block nodes, indented under parent
  function graft(parent, textLines, before) {
    var ind = indentOf(parent) + "  ", eol = parent.eol || "\n";
    var d = doc(textLines.map(function (l) { return ind + l; }).join(eol) + eol);
    var nodes = d.root.kids;
    nodes.forEach(function (n) {
      var at = before ? parent.items.indexOf(before) : -1;
      if (at < 0) parent.items.push(n); else parent.items.splice(at, 0, n);
      var k2 = before ? parent.kids.indexOf(before) : -1;
      if (k2 < 0) parent.kids.push(n); else parent.kids.splice(k2, 0, n);
    });
    return nodes;
  }
  // text lines → every item (plain lines and blocks), indented under
  // parent; not placed anywhere yet (P1: whole effect units)
  function frag(parent, textLines) {
    var ind = indentOf(parent) + "  ", eol = parent.eol || "\n";
    return doc(textLines.map(function (l) { return ind + l; }).join(eol) + eol).root.items;
  }
  // P1 (orOS-20261208-parity-1): the effect units of a chain, in order:
  // [{ n: the plugin block, items: BYPASS … WAK }]; pre/post: the rest
  var FX_TAGS = { CLAP: 1, CLAPi: 1, JS: 1, VST: 1, VST3: 1, LV2: 1, AU: 1, DX: 1 };
  function fxUnits(chain) {
    var it = chain.items, plugIx = [];
    it.forEach(function (x, i) { if (!Array.isArray(x) && FX_TAGS[x.tag]) plugIx.push(i); });
    var units = [], first = -1, last = -1;
    plugIx.forEach(function (pi, k) {
      var a = pi, b = pi, lim = k + 1 < plugIx.length ? plugIx[k + 1] : it.length;
      if (a > 0 && Array.isArray(it[a - 1]) && it[a - 1][0] === "BYPASS") a--;
      for (var j = pi + 1; j < lim; j++) {
        var x = it[j];
        if (Array.isArray(x) && x[0] === "BYPASS") break;
        b = j;
        if (Array.isArray(x) && x[0] === "WAK") break;
      }
      if (first < 0) first = a;
      last = b;
      units.push({ n: it[pi], items: it.slice(a, b + 1) });
    });
    return { units: units, pre: first < 0 ? it.slice() : it.slice(0, first), post: first < 0 ? [] : it.slice(last + 1) };
  }
  function setItems(node, items) {
    node.items = items;
    node.lines = items.filter(function (x) { return Array.isArray(x); });
    node.kids = items.filter(function (x) { return !Array.isArray(x); });
  }
  // the form new NULL effects take in this project: the one its NULL
  // effects already use (CLAP, JS or GFX JS), else o.nullForm, else CLAP
  function nullForm(top, o) {
    var f = "";
    (function walk(n) {
      if (f) return;
      n.kids.forEach(function (k) {
        if (f) return;
        if ((k.tag === "CLAP" || k.tag === "CLAPi") && /^tech\.nulljsfx\./.test(k.args[1] || "")) f = "clap";
        else if (k.tag === "JS" && /null_jsfx\//i.test(k.args[0] || "")) f = /_gfx\.jsfx$/i.test(k.args[0] || "") ? "gfx" : "js";
        else walk(k);
      });
    })(top);
    return f || (o && (o.nullForm === "js" || o.nullForm === "gfx") ? o.nullForm : "clap");
  }
  // a new NULL effect's unit as text lines, or null when the map (params.json)
  // lacks what the form needs: slot { id, on, s }, meta = fxMeta(id)
  function fxUnitText(slot, meta, form, fxid, NS) {
    if (!meta || !Array.isArray(meta.params)) return null;
    var learnt = learnsMeta(meta) && Array.isArray(slot.st) && slot.st.length ? slot.st : null, lost = !!learnt, fileOk = false;
    var val = function (e) { var v = slot.s && slot.s[String(e.slider)]; return numTxt(typeof v === "number" && isFinite(v) ? v : (typeof e.def === "number" ? e.def : 0)); };
    var body;
    if (form === "js" || form === "gfx") {
      var js = meta.jsfx || {}, pth = form === "gfx" ? js.gfx || js.path : js.path;
      if (!pth) return null;
      var row = [];
      for (var i = 1; i <= 64; i++) row.push("-");
      meta.params.forEach(function (e) { if (typeof e.slider === "number" && e.slider >= 1 && e.slider <= 64 && !e.file) row[e.slider - 1] = val(e); });
      body = ["<JS " + tok(pth) + " \"\"", "  " + row.join(" "), ">"];
      // P2 part 2: the learnt state as REAPER keeps a JSFX's @serialize
      if (learnt) { body = body.concat(["<JS_SER"], serLines(serText(learnt), "  "), [">"]); lost = false; }
    } else {
      var cl = meta.clap || {};
      if (!cl.id || !cl.reaper) return null;
      var ps = meta.params.filter(function (e) { return typeof e.symbol === "string" && e.symbol && typeof e.param === "number" && !e.file; })
        .sort(function (a, b) { return a.param - b.param; });
      var bytes = [], put = function (s) { utf8Out(s).forEach(function (x) { bytes.push(x); }); bytes.push(0); };
      // P2 part 2: the learnt state as the CLAP keeps it (NULLState.toDpf)
      var kv = learnt && NS ? NS.toDpf(slot.id, learnt) : null;
      var sfile = keysSetfile(slot);
      if (sfile) { kv = Object.assign({}, kv || {}, { setfile: sfile }); fileOk = true; }
      if (kv && Object.keys(kv).length) {
        put("__dpf_state_begin__");
        Object.keys(kv).forEach(function (k) { put(k); put(kv[k]); });
        put("__dpf_state_end__");
        lost = false;
      }
      put("__dpf_parameters_begin__");
      ps.forEach(function (e) { put(e.symbol); put(val(e)); });
      put("__dpf_parameters_end__");
      bytes.push(0xfe, 0);
      var b64 = b64enc(bytes), st = [];
      for (var q = 0; q < b64.length; q += 128) st.push("    " + b64.slice(q, q + 128));
      body = ["<CLAP " + tok(cl.reaper) + " " + tok(cl.id) + " \"\"", "  CFG 4 0 0 \"\"", "  <STATE"].concat(st, ["  >", ">"]);
    }
    return { lost: lost, fileOk: fileOk, head: ["BYPASS " + (slot.on === false ? 1 : 0) + " 0 0"], body: body, tail: ["FLOATPOS 0 0 0 0", "FXID " + fxid, "WAK 0 0"] };
  }
  // the plugin name REAPER puts after " / " in a lane's name: a CLAP gets
  // the plugin's name, a JSFX its desc: line, the GFX form with " GFX"
  // (seen in REAPER 7.86: "Ratio / NULL Glue Comp", "Ratio / NULL Glue Comp GFX")
  function laneOwner(meta, id, form, gfx) {
    var js = (meta && meta.jsfx) || {};
    if (form === "js" && js.desc) return js.desc + (gfx ? " GFX" : "");
    return (meta && meta.name) || id || "";
  }
  // a lane of a NULL effect as a PARMENV block (straight lines: shape 0)
  function parmEnvText(lane, e, pluginName, form) {
    var lo = typeof e.min === "number" ? e.min : 0, hi = typeof e.max === "number" ? e.max : 1;
    var idx = form === "clap" ? e.param + ":" + e.param : String(e.slider - 1);
    var L = ["<PARMENV " + idx + " " + numTxt(lo) + " " + numTxt(hi) + " " + numTxt((lo + hi) / 2) + " " + tok((e.name || "") + " / " + pluginName + (form === "clap" && e.symbol ? " / " + e.symbol : "")),
      "  ACT " + (lane.on === false ? 0 : 1) + " -1", "  VIS 1 1 1", "  LANEHEIGHT 0 0", "  ARM 0", "  DEFSHAPE 0 -1 -1"];
    (lane.p || []).forEach(function (q) { L.push("  PT " + fmt(q[0]) + " " + fmt(q[1]) + " 0"); });
    L.push(">");
    return L;
  }
  function b64enc(bytes) {
    var out = "", i;
    for (i = 0; i + 2 < bytes.length; i += 3) { var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]; out += B64[n >> 18 & 63] + B64[n >> 12 & 63] + B64[n >> 6 & 63] + B64[n & 63]; }
    var r = bytes.length - i;
    if (r === 1) { var a = bytes[i] << 16; out += B64[a >> 18 & 63] + B64[a >> 12 & 63] + "=="; }
    else if (r === 2) { var b = (bytes[i] << 16) | (bytes[i + 1] << 8); out += B64[b >> 18 & 63] + B64[b >> 12 & 63] + B64[b >> 6 & 63] + "="; }
    return out;
  }
  // P3 (Spectral Edit, NULL JSFX 4.4+): Studio's clip.sp as the plugin's
  // @serialize data (web/STATE_FORMATS.md): 1313, 1, count, then per edit
  // a and b as whole seconds plus the fraction, lo, hi, g
  var SE_MARK = 1313;
  function spState(sp) {
    var a = [SE_MARK, 1, sp.length];
    sp.forEach(function (e) { var wa = Math.floor(e.a), wb = Math.floor(e.b); a.push(wa, r6(e.a - wa), wb, r6(e.b - wb), e.lo, e.hi, e.g); });
    return a;
  }
  // a Spectral Edit slot → clip.sp, or null when Studio's spectral edits
  // cannot say the same (bypassed, Amount not 100 %, Edits off, Project
  // time, a solo, more or other edits than Studio keeps): it stays a take FX
  function spFrom(x) {
    if (!x || x.id !== "spectral_edit" || x.on === false) return null;
    var s = x.s || {}, v = function (k, d) { var q = s[String(k)]; return typeof q === "number" ? q : d; };
    if (v(1, 100) !== 100 || v(2, 1) !== 1 || v(3, 0) !== 0 || v(5, 0) !== 0) return null;
    var st = x.st;
    if (!Array.isArray(st) || st.length < 3 || +st[0] !== SE_MARK || +st[1] !== 1) return null;
    var n = Math.round(+st[2]), out = [];
    if (!(n >= 1) || st.length < 3 + 7 * n) return null;
    for (var i = 0; i < n; i++) {
      var p = 3 + 7 * i;
      out.push({ a: +st[p] + +st[p + 1], b: +st[p + 2] + +st[p + 3], lo: +st[p + 4], hi: +st[p + 5], g: +st[p + 6] });
    }
    var norm = C.normSp(out);
    if (norm.length !== out.length) return null;
    for (var j = 0; j < out.length; j++) {
      var o = out[j], q2 = norm[j];
      if (Math.abs(o.a - q2.a) > 1e-3 || Math.abs(o.b - q2.b) > 1e-3 || Math.abs(o.lo - q2.lo) > 0.5 || Math.abs(o.hi - q2.hi) > 0.5 || Math.abs(o.g - q2.g) > 0.05) return null;
    }
    return norm;
  }
  function numTxt(v) { var x = +(+v).toPrecision(12); return String(Object.is(x, -0) ? 0 : x); }   // FX-MAP: 12 significant digits (%.12g)
  // a DPF state with new values (vals[k] for parameter k, undefined = as it was); other bytes kept
  function dpfWrite(b64, vals) {
    var bytes = b64bytes(b64), parts = [], cur = [];
    for (var i = 0; i < bytes.length; i++) { if (bytes[i] === 0) { parts.push(cur); cur = []; } else cur.push(bytes[i]); }
    var tail = cur, str = function (p) { return String.fromCharCode.apply(null, p); };
    var at = -1;
    for (var j = 0; j < parts.length; j++) if (str(parts[j]) === "__dpf_parameters_begin__") { at = j; break; }
    if (at < 0) return null;
    for (var k = 0, q = at + 1; q + 1 < parts.length && str(parts[q]) !== "__dpf_parameters_end__"; q += 2, k++) {
      if (vals[k] === undefined) continue;
      var t = numTxt(vals[k]);
      parts[q + 1] = t.split("").map(function (c) { return c.charCodeAt(0); });
    }
    var outB = [];
    parts.forEach(function (p) { p.forEach(function (x) { outB.push(x); }); outB.push(0); });
    tail.forEach(function (x) { outB.push(x); });
    return b64enc(outB);
  }
  function setState(st, b64) {
    var first = st.lines[0], ind = first ? /^\s*/.exec(first.src || "")[0] : indentOf(st) + "  ", eol = first ? first.eol : st.eol || "\n";
    var w = first ? (first.raw || "").length || 128 : 128;
    st.lines.slice().forEach(function (l) { dropItem(st, l); });
    for (var i = 0; i < b64.length; i += w) {
      var x = b64.slice(i, i + w), tk = [x];
      tk.raw = x; tk.src = ind + x; tk.eol = eol; tk.lead = [];
      st.lines.push(tk); st.items.push(tk);
    }
  }
  // MIDI events of a clip's notes and controllers, in ticks (ppq a quarter)
  // texts (TH-4): [[seconds, syllable]] as lyric events; a row of those
  // is ["X", delta, "0", "0", "0", "5", text] with .b64 its data, a <X block
  function midiText(v) { return v.b64 ? ["<X " + v.slice(1, 6).join(" ") + " " + tok(v[6]), "  " + v.b64, ">"] : [v.join(" ")]; }
  function midiLines(notes, cc, ppq, beat, endT, ch, texts) {
    var ev = [], tk = function (t) { return Math.max(0, Math.round(t / beat * ppq)); };
    (texts || []).forEach(function (y) {
      var x = String(y[1]).replace(/[\r\n\t]+/g, " ").replace(/`/g, "'").slice(0, 200);
      if (x) ev.push({ t: tk(y[0]), o: 0.25, x: x });
    });
    (notes || []).forEach(function (n) {
      ev.push({ t: tk(n[1]), o: 1, b: [0x90 | ch, n[0], Math.max(1, Math.min(127, Math.round(n[3])))] });
      ev.push({ t: tk(n[1] + n[2]), o: 0, b: [0x80 | ch, n[0], 0] });
    });
    (cc || []).forEach(function (c) {
      if (c[1] === C.CC_BEND) { var v = Math.max(0, Math.min(16383, Math.round(c[2]) + 8192)); ev.push({ t: tk(c[0]), o: 0.5, b: [0xE0 | ch, v & 127, v >> 7] }); }
      else if (c[1] === C.CC_PROG) ev.push({ t: tk(c[0]), o: 0.5, b: [0xC0 | ch, Math.round(c[2]) & 127, 0] });
      else if (c[1] >= 0 && c[1] < 120) ev.push({ t: tk(c[0]), o: 0.5, b: [0xB0 | ch, c[1], Math.max(0, Math.min(127, Math.round(c[2])))] });
    });
    ev.sort(function (a, b) { return a.t - b.t || a.o - b.o; });
    var out = [], last = 0, hx = function (x) { return ("0" + x.toString(16)).slice(-2); };
    ev.forEach(function (e) {
      if (e.x !== undefined) { var r = ["X", String(e.t - last), "0", "0", "0", "5", e.x]; r.b64 = b64enc([0xff, 0x05].concat(utf8Bytes(e.x))); out.push(r); }
      else out.push(["E", String(e.t - last), hx(e.b[0]), hx(e.b[1]), hx(e.b[2])]);
      last = e.t;
    });
    var end = Math.max(last, tk(endT));
    out.push(["E", String(end - last), hx(0xB0 | ch), "7b", "00"]);
    return out;
  }
  // The package as Studio holds it (every value through core.js, as the
  // import stored it), keeping the package's ids: what patch compares with.
  function normBase(content, o) {
    var SP = o.SP || (typeof module === "object" && module.exports ? require("./package.js") : root.StudioPackage);
    var q = SP.parse(content, { newId: function (k) { return C.newId(k, Math.random); }, now: 1 });
    var inv = function (m) { var r = {}; Object.keys(m).forEach(function (k) { r[m[k]] = k; }); return r; };
    var iT = inv(q.ids.t), iC = inv(q.ids.c), iF = inv(q.ids.f);
    var fxBack = function (list) { return (list || []).map(function (x) { return Object.assign({}, x, { u: iF[x.u] || x.u }); }); };
    var laneBack = function (list) { return list ? list.map(function (l) { var f = C.laneFx(l.k); return f && iF[f.u] ? Object.assign({}, l, { k: C.fxLaneKey(iF[f.u], f.i) }) : l; }) : list; };
    var tracks = q.tracks.map(function (t) {
      var x = Object.assign({}, t, { id: iT[t.id], fx: fxBack(t.fx), auto: laneBack(t.auto) });
      if (t.par) x.par = iT[t.par];
      if (t.snd) x.snd = t.snd.map(function (z) { return Object.assign({}, z, { to: iT[z.to] }); });
      return x;
    });
    // the frozen reference tracks (pkg id + "z") ride along as they were
    content.tracks.forEach(function (t) { if (!q.ids.t[t.id] || !tracks.some(function (x) { return x.id === t.id; })) { if (/z$/.test(t.id)) tracks.push(t); } });
    var clips = q.clips.map(function (c) { var x = Object.assign({}, c, { id: iC[c.id], t: iT[c.t] }); if (c.fx) x.fx = fxBack(c.fx); return x; });
    var project = Object.assign({}, q.project, { fx: fxBack(q.project.fx) });
    return { project: project, tracks: tracks, clips: clips, sources: q.sources };
  }
  function patch(text, cur, link, o) {
    o = o || {};
    var d = doc(text), P = d.top, pk = toPackage(text, Object.assign({}, o, { doc: d })), at = pk.at, pc = normBase(pk.content, o);
    var origTracks = P.kids.filter(function (k) { return k.tag === "TRACK"; });   // AUXRECV counts tracks in this order
    var guid = typeof o.guid === "function" ? o.guid : rndGuid;
    var rep = {}, changed = 0, note = function (k, x) { var r = rep[k] = rep[k] || { k: k, n: 0 }; r.n++; if (x !== undefined && r.x === undefined) r.x = String(x).slice(0, 120); };
    var L = { t: Object.assign({}, link && link.t), c: Object.assign({}, link && link.c), f: Object.assign({}, link && link.f), z: (link && link.z || []).slice() };
    var byId = function (list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; };
    var sT = byId(cur.tracks), sC = byId(cur.clips), sS = byId(cur.sources), sP = cur.project || {};
    var inv = function (m) { var r = {}; Object.keys(m).forEach(function (g) { r[m[g]] = g; }); return r; };
    var tG = inv(L.t), cG = inv(L.c), fG = inv(L.f);
    var bpm = pc.project.bpm, beat = 60 / bpm, base = String(o.base || "").replace(/\/+$/, "");
    var seenT = {}, seenC = {}, seenF = {}, tNode = {};
    var w = function () { changed++; };
    var prints = o.prints || {}, media = o.media || {};           // P5 (studio.js rppPrints / rppMedia)

    // ---- effects (one chain: pkg slots → the Studio chain) ----
    var fxMetaP = typeof o.fxMeta === "function" ? o.fxMeta : function () { return null; }, formP = nullForm(P, o);
    var learns = function (id) { return learnsMeta(fxMetaP(id)); }, NS = o.nullState || null;
    // P2 part 2: Studio's learnt state into the effect's own state in the
    // .rpp: a JSFX's <JS_SER>, a CLAP's DPF state keys (NULLState.toDpf;
    // a key it leaves out keeps REAPER's value); false = cannot (VST3, no
    // NULLState, nothing to carry)
    function writeLearnt(a, ss) {
      var arr = Array.isArray(ss.st) ? ss.st : [];
      if (a.kind === "JS") {
        if (!arr.length) { if (a.ser) { dropItem(a.chain, a.ser); a.ser = undefined; } return true; }
        var b64 = serText(arr);
        if (a.ser) { setState(a.ser, b64); return true; }
        var blk = frag(a.chain, ["<JS_SER"].concat(serLines(b64, "  "), [">"]))[0], items = a.chain.items.slice();
        items.splice(items.indexOf(a.n) + 1, 0, blk);
        setItems(a.chain, items);
        a.ser = blk;
        return true;
      }
      if ((a.kind !== "CLAP" && a.kind !== "CLAPi") || !NS) return false;
      var kv = NS.toDpf(ss.id, arr), st = kid(a.n, "STATE");
      if (!kv || !st || !Object.keys(kv).length) return false;
      var nb = dpfStateWrite(st.lines.map(function (l) { return l.raw; }).join(""), kv);
      if (!nb) return false;
      setState(st, nb);
      return true;
    }
    function chainPatch(pkgFx, stFx, pkgAuto, stAuto, label, ro, host) {
      var stByU = {}, aOfSu = {}, chain = null;
      (stFx || []).forEach(function (x) { stByU[x.u] = x; });
      var kept = [];
      (pkgFx || []).forEach(function (ps) {
        var a = at.f[ps.u];
        if (!a) return;
        var su = a.g ? L.f[a.g] : undefined, ss = su ? stByU[su] : null;
        if (su) seenF[su] = true;
        if (!chain) chain = a.chain;
        if (ro) { if (!ss || !same(ss.s, ps.s) || ss.on !== ps.on) note("rt.frozen", label); return; }
        if (!ss) {                                // removed in Studio: BYPASS … WAK
          var ch = a.chain, i = ch.items.indexOf(a.n), j0 = i, j1 = i;
          while (j0 > 0 && Array.isArray(ch.items[j0 - 1]) && ch.items[j0 - 1][0] === "BYPASS") { j0--; break; }
          for (var j = i + 1; j < ch.items.length; j++) {
            var x = ch.items[j];
            if (!Array.isArray(x) && x.tag !== "PARMENV" && x.tag !== "JS_SER") break;
            if (Array.isArray(x) && x[0] === "BYPASS") break;
            j1 = j;
            if (Array.isArray(x) && x[0] === "WAK") break;
          }
          ch.items.slice(j0, j1 + 1).forEach(function (x) { dropItem(ch, x); });
          if (a.g) delete L.f[a.g];
          w(); return;
        }
        kept.push(ss.u); aOfSu[ss.u] = a;
        if (ss.on !== ps.on) {
          var ix = a.chain.items.indexOf(a.n), by = ix > 0 && Array.isArray(a.chain.items[ix - 1]) && a.chain.items[ix - 1][0] === "BYPASS" ? a.chain.items[ix - 1] : null;
          if (by) { putTokens(by, { 1: ss.on ? "0" : "1" }); w(); } else note("rt.fx", label);
        }
        if (!same(ss.s, ps.s)) {
          if (a.kind === "JS") {
            var l0 = a.n.lines[0];
            if (!l0) note("rt.fx", label);
            else { var chg = {}; Object.keys(ss.s || {}).forEach(function (k) { if (ss.s[k] !== ps.s[k]) chg[+k - 1] = numTxt(ss.s[k]); }); putTokens(l0, chg); w(); }
          } else {
            var st = kid(a.n, "STATE"), vals = [];
            (a.pi || []).forEach(function (si, k) { if (si && ss.s && ss.s[String(si)] !== undefined && ss.s[String(si)] !== ps.s[String(si)]) vals[k] = ss.s[String(si)]; });
            var nb = st ? dpfWrite(st.lines.map(function (l) { return l.raw; }).join(""), vals) : null;
            if (!nb) note("rt.fx", label); else { setState(st, nb); w(); }
          }
        }
        // P2: what the effect learnt in Studio (a noise profile, a pattern) goes
        // into its state in the .rpp (part 2); where it cannot, it is reported
        // and REAPER's own learnt state stays in the file untouched
        if (learns(ss.id) && JSON.stringify(ss.st || null) !== JSON.stringify(ps.st || null)) { if (writeLearnt(a, ss)) w(); else note("rt.learnt", label + ": " + ss.id); }
        // P4: another Sample Keys set on a linked CLAP (its setfile)
        if (ss.id === "sample_keys" && JSON.stringify(ss.f || null) !== JSON.stringify(ps.f || null)) {
          var sf = keysSetfile(ss), stK = kid(a.n, "STATE"), nbK = sf && stK && (a.kind === "CLAP" || a.kind === "CLAPi") ? dpfStateWrite(stK.lines.map(function (l) { return l.raw; }).join(""), { setfile: sf }) : null;
          if (nbK) { setState(stK, nbK); w(); } else note("rt.fxfile", label + ": " + ss.id);
        }
        // its lanes
        Object.keys(at.l).forEach(function (pkKey) {
          var la = at.l[pkKey];
          if (la.u !== ps.u) return;
          var pl = (pkgAuto || []).filter(function (x) { return x.k === pkKey; })[0], sk = C.fxLaneKey(ss.u, la.i);
          var sl = (stAuto || []).filter(function (x) { return x.k === sk; })[0];
          seenF[sk] = true;
          if (!pl) return;
          if (!sl) { var par = a.chain; dropItem(par, la.n); w(); return; }
          if (!same(sl.p, pl.p)) {
            var pts = la.n.lines.filter(function (l) { return l[0] === "PT"; }), first = pts[0], pos = first ? la.n.items.indexOf(first) : la.n.items.length;
            pts.forEach(function (l) { dropItem(la.n, l); });
            sl.p.forEach(function (q, n) {
              var tk = mkLine(la.n, ["PT", fmt(q[0]), fmt(q[1]), "0"]);
              if (first) { tk.src = /^\s*/.exec(first.src)[0] + tk.raw; tk.eol = first.eol; }
              la.n.items.splice(pos + n, 0, tk); la.n.lines.push(tk);
            });
            w();
          }
          if ((sl.on !== false) !== (pl.on !== false)) { putLine(la.n, "ACT", ["ACT", sl.on === false ? "0" : "1", "-1"]); w(); }
        });
      });
      if (ro || !host) {
        (stFx || []).forEach(function (x) { if (!fG[x.u]) note("rt.newfx", label + ": " + x.id); });
        var stOrd0 = (stFx || []).map(function (x) { return x.u; }).filter(function (u) { return kept.indexOf(u) >= 0; });
        if (!same(stOrd0, kept)) note("rt.fxorder", label);
        (stAuto || []).forEach(function (l) { var f = C.laneFx(l.k); if (!f || !fG[f.u]) { if (!seenF[l.k]) note("rt.lane", label); } });
        return;
      }
      // P1: new NULL effects in the project's NULL form, their lanes,
      // new lanes of linked effects, and Studio's order of the chain
      var laneMeta = function (meta, slider) {
        var e = meta && (meta.params || []).filter(function (q) { return q.slider === slider; })[0];
        if (e) return e;
        var s0 = meta && (meta.sliders || []).filter(function (q) { return q.i === slider; })[0];
        return s0 ? { slider: s0.i, name: s0.name, min: s0.min, max: s0.max, param: null } : null;
      };
      var made = [], newU = {};
      (stFx || []).forEach(function (x) {
        if (fG[x.u]) return;
        var meta = fxMetaP(x.id), g = guid(), tx = fxUnitText(x, meta, formP, g, NS);
        if (!tx) { note("rt.newfx", label + ": " + x.id); return; }
        if (tx.lost) note("rt.learnt", label + ": " + x.id);
        // P4: what a file slider opens stays in Studio (an IR; a Sample Keys set in a JSFX,
        // whose Set File slider is an index into REAPER's folder): only a CLAP's set travels
        if (x.f && Object.keys(x.f).length && !tx.fileOk) note("rt.fxfile", label + ": " + x.id);
        made.push({ x: x, meta: meta, g: g, tx: tx });
      });
      if (made.length && !chain) {
        chain = kid(host.node, host.tag);
        if (!chain) {
          chain = frag(host.node, ["<" + host.tag, "  SHOW 0", "  LASTSEL 0", "  DOCKED 0", ">"])[0];
          var hi = host.node.items.slice(), bf = host.before ? host.before(host.node) : null, at0 = bf ? hi.indexOf(bf) : -1;
          if (at0 < 0) hi.push(chain); else hi.splice(at0, 0, chain);
          setItems(host.node, hi);
        }
      }
      made.forEach(function (m) {
        var items = frag(chain, m.tx.head.concat(m.tx.body, m.tx.tail)), plug = items.filter(function (q) { return !Array.isArray(q); })[0];
        var pName = laneOwner(m.meta, m.x.id, formP === "clap" ? "clap" : "js", formP === "gfx");
        (stAuto || []).forEach(function (l) {
          var f = C.laneFx(l.k);
          if (!f || f.u !== m.x.u) return;
          var e = laneMeta(m.meta, f.i);
          if (!e || (formP === "clap" && typeof e.param !== "number")) { note("rt.lane", label); return; }
          var env = frag(chain, parmEnvText(l, e, pName, formP === "clap" ? "clap" : "js"));
          items.splice(items.indexOf(plug) + 1, 0, env[0]);
          seenF[l.k] = true;
        });
        newU[m.x.u] = items;
        L.f[m.g] = m.x.u; fG[m.x.u] = m.g; w();
      });
      // new lanes of linked effects
      (stAuto || []).forEach(function (l) {
        var f = C.laneFx(l.k);
        if (!f || seenF[l.k] || newU[f.u]) { if (!f && !seenF[l.k]) note("rt.lane", label); return; }
        var a = aOfSu[f.u];
        if (!a) { note("rt.lane", label); return; }
        var fm = a.kind === "CLAP" || a.kind === "CLAPi" ? "clap" : a.kind === "JS" ? "js" : "";
        var meta = fxMetaP((stByU[f.u] || {}).id), e = laneMeta(meta, f.i);
        if (!fm || !e || (fm === "clap" && typeof e.param !== "number")) { note("rt.lane", label); return; }
        var env = frag(a.chain, parmEnvText(l, e, laneOwner(meta, (stByU[f.u] || {}).id, fm, fm === "js" && /_gfx\.jsfx$/i.test((a.n.args || [])[0] || "")), fm))[0];
        var ci = a.chain.items.slice(); ci.splice(ci.indexOf(a.n) + 1, 0, env); setItems(a.chain, ci);
        seenF[l.k] = true; w();
      });
      // the order: Studio's, in the places of the effects it knows; foreign
      // plugins keep theirs; new effects after the last effect Studio knows
      if (!chain) return;
      var order = (stFx || []).map(function (x) { return x.u; }).filter(function (u) { return kept.indexOf(u) >= 0 || newU[u]; });
      var U = fxUnits(chain), nodeSu = new Map();
      Object.keys(aOfSu).forEach(function (u) { nodeSu.set(aOfSu[u].n, u); });
      var cur = U.units.map(function (un) { return nodeSu.has(un.n) ? nodeSu.get(un.n) : null; }).filter(function (u) { return u; });
      if (same(cur, order) && !made.length) return;
      var seq = [], oi = 0, lastK = -1;
      U.units.forEach(function (un) {
        if (nodeSu.has(un.n)) { var u = order[oi++]; seq.push(u !== undefined ? (newU[u] || unitItems(u)) : []); lastK = seq.length - 1; }
        else seq.push(un.items);
      });
      var rest = []; while (oi < order.length) { var u2 = order[oi++]; rest = rest.concat(newU[u2] || unitItems(u2)); }
      if (lastK < 0) seq.push(rest); else seq.splice(lastK + 1, 0, rest);
      function unitItems(u) { var n = aOfSu[u].n; return U.units.filter(function (un) { return un.n === n; })[0].items; }
      setItems(chain, U.pre.concat([].concat.apply([], seq), U.post));
      if (!same(cur, order.filter(function (u) { return !newU[u]; }))) w();
    }

    // ---- tracks ----
    var firstItem = function (n) { return kid(n, "ITEM"); };
    var lastTrack = null;
    pc.tracks.forEach(function (pt) {
      var a = at.t[pt.id];
      if (!a || a.ref) return;
      lastTrack = a.n;
      var sid = a.g ? L.t[a.g] : undefined, st = sid ? sT[sid] : null;
      if (sid) seenT[sid] = true;
      tNode[sid || ""] = a.n;
      if (!st) {
        if (!sid) return;
        var bus = line(a.n, "ISBUS");
        dropItem(parentOf(d.root, a.n) || P, a.n);
        delete L.t[a.g]; w();
        return;
      }
      tNode[st.id] = a.n;
      if (a.frozen) {
        if (st.name !== pt.name || st.vol !== pt.vol || st.pan !== pt.pan || st.mute !== pt.mute || st.solo !== pt.solo) note("rt.frozen", pt.name);
      }
      if (st.name !== pt.name) { putLine(a.n, "NAME", ["NAME", st.name]); w(); }
      if (st.vol !== pt.vol || st.pan !== pt.pan) {
        var vp = line(a.n, "VOLPAN"), chg = {};
        if (st.vol !== pt.vol) chg[1] = fmt(dbLin(st.vol));
        if (st.pan !== pt.pan) chg[2] = fmt(st.pan / 100);
        if (vp) putTokens(vp, chg); else putLine(a.n, "VOLPAN", ["VOLPAN", fmt(dbLin(st.vol)), fmt(st.pan / 100), "-1", "-1", "1"]);
        w();
      }
      if (st.mute !== pt.mute || st.solo !== pt.solo) {
        var ms = line(a.n, "MUTESOLO") || putLine(a.n, "MUTESOLO", ["MUTESOLO", "0", "0", "0"]), old = ms[2];
        putTokens(ms, { 1: st.mute ? "1" : "0", 2: st.solo ? (old && old !== "0" ? old : "2") : "0" }); w();
      }
      if (!!st.ph !== !!pt.ph) { putLine(a.n, "IPHASE", ["IPHASE", st.ph ? "1" : "0"]); w(); }
      if ((st.rgb || "") !== (pt.rgb || "") && st.rgb) {
        var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(st.rgb);
        if (m) { putLine(a.n, "PEAKCOL", ["PEAKCOL", String((parseInt(m[3], 16) << 16 | parseInt(m[2], 16) << 8 | parseInt(m[1], 16)) + 0x1000000)]); w(); }
      }
      var ptPar = pt.par ? (at.t[pt.par] && at.t[pt.par].g) : "", stPar = st.par ? tG[st.par] || "new" : "";
      chainPatch(pt.fx, st.fx, pt.auto, st.auto, st.name, a.frozen, { node: a.n, tag: "FXCHAIN", before: firstItem });
      (st.auto || []).forEach(function (l) { if (!C.laneFx(l.k)) { var pl = (pt.auto || []).filter(function (x) { return x.k === l.k; })[0]; if (!pl || !same(pl.p, l.p)) note("rt.lane", st.name); } });
      if (st.inst !== pt.inst || st.smp || st.br) { if (st.inst !== pt.inst || st.smp || (st.br && st.br.length)) note("rt.inst", st.name); }
    });
    // order: the linked tracks in Studio's order against the file's
    var fileOrder = pc.tracks.filter(function (x) { return at.t[x.id] && !at.t[x.id].ref && L.t[at.t[x.id].g]; }).map(function (x) { return L.t[at.t[x.id].g]; });
    var stOrder = cur.tracks.slice().sort(function (a, b) { return a.ord - b.ord; }).map(function (x) { return x.id; }).filter(function (id) { return fileOrder.indexOf(id) >= 0; });
    // tracks Studio added: after the last track, at the top level
    cur.tracks.slice().sort(function (a, b) { return a.ord - b.ord; }).forEach(function (st) {
      if (tG[st.id] || L.z.indexOf(st.id) >= 0) return;   // linked, or the frozen audio's own track
      var g = guid(), Ls = ["<TRACK " + g, "  NAME " + tok(st.name || ""),
        "  VOLPAN " + fmt(dbLin(st.vol || 0)) + " " + fmt((st.pan || 0) / 100) + " -1 -1 1",
        "  MUTESOLO " + (st.mute ? 1 : 0) + " " + (st.solo ? 2 : 0) + " 0", "  IPHASE " + (st.ph ? 1 : 0), "  ISBUS 0 0", "  TRACKID " + g, "  MAINSEND 1 0", ">"];
      var n = graft(P, Ls, null)[0];
      if (lastTrack) {                            // right after the last track
        dropItem(P, n);
        var ii = P.items.indexOf(lastTrack) + 1, kk = P.kids.indexOf(lastTrack) + 1;
        P.items.splice(ii, 0, n); P.kids.splice(kk, 0, n);
      }
      lastTrack = n;
      L.t[g] = st.id; tG[st.id] = g; tNode[st.id] = n; w();
      chainPatch([], st.fx, null, st.auto, st.name, false, { node: n, tag: "FXCHAIN", before: firstItem });
      if (st.inst || st.smp) note("rt.inst", st.name);
    });

    // ---- P1: track order, folders and sends, as Studio has them ----
    (function () {
      var all = P.kids.filter(function (k) { return k.tag === "TRACK"; }), sidOf = new Map(), orig = origTracks;
      Object.keys(tNode).forEach(function (id) { if (id && sT[id] && tNode[id]) sidOf.set(tNode[id], id); });
      var oldIx = new Map(); all.forEach(function (n, i) { oldIx.set(n, i); });
      var want = cur.tracks.filter(function (x) { return tNode[x.id] && L.z.indexOf(x.id) < 0; }).sort(function (a, b) { return a.ord - b.ord; }).map(function (x) { return tNode[x.id]; });
      var known = all.filter(function (n) { return sidOf.has(n); });
      // the order: Studio's, in the places of the tracks it knows
      if (!same(known.map(function (n) { return sidOf.get(n); }), want.map(function (n) { return sidOf.get(n); }))) {
        var k = 0, seq = all.map(function (n) { return sidOf.has(n) ? want[k++] : n; }), items = [], ti = 0;
        P.items.forEach(function (x) { items.push(!Array.isArray(x) && x.tag === "TRACK" ? seq[ti++] : x); });
        setItems(P, items); w();
      }
      var now = P.kids.filter(function (n) { return n.tag === "TRACK"; }), newIx = new Map();
      now.forEach(function (n, i) { newIx.set(n, i); });
      // folders: every track Studio knows; a foreign track in between leaves them as they are
      if (now.every(function (n) { return sidOf.has(n); })) {
        var depth = function (st) { var d0 = 0, q = st; while (q && q.par && sT[q.par] && d0 < 64) { d0++; q = sT[q.par]; } return d0; };
        var ids = now.map(function (n) { return sidOf.get(n); });
        ids.forEach(function (id, i) {
          var st = sT[id], dNext = i + 1 < ids.length ? depth(sT[ids[i + 1]]) : 0, d0 = depth(st);
          var opens = st.bus && i + 1 < ids.length && sT[ids[i + 1]].par === id;
          var v = opens ? ["1", "1"] : d0 > dNext ? ["2", String(dNext - d0)] : ["0", "0"];
          if (st.bus && !opens) note("rt.folder", st.name);       // an empty folder: REAPER has none
          var cb = line(tNode[id], "ISBUS");
          if (!cb && v[0] === "0") return;
          if (!cb || cb[1] !== v[0] || cb[2] !== v[1]) { putLine(tNode[id], "ISBUS", ["ISBUS", v[0], v[1]]); w(); }
        });
      } else if (cur.tracks.some(function (st) { var pt0 = pc.tracks.filter(function (x) { return at.t[x.id] && L.t[at.t[x.id].g] === st.id; })[0]; return pt0 && ((pt0.par ? L.t[at.t[pt0.par] && at.t[pt0.par].g] : undefined) !== st.par || !!pt0.bus !== !!st.bus); })) note("rt.folder");
      // sends: AUXRECV on the receiving track; the source by its place now
      now.forEach(function (n) {
        var rid = sidOf.get(n), lines = n.lines.filter(function (l) { return l[0] === "AUXRECV"; });
        var renum = function (l) {
          var src = orig[+l[1]], ni = src !== undefined ? newIx.get(src) : undefined;
          if (ni === undefined) { if (src !== undefined) { dropItem(n, l); w(); } return; }   // its source was deleted
          if (String(ni) !== l[1]) { putTokens(l, { 1: String(ni) }); w(); }
        };
        if (!rid) { lines.forEach(renum); return; }
        var wantS = [];
        cur.tracks.forEach(function (src) { (src.snd || []).forEach(function (q) { if (q.to === rid && tNode[src.id] && newIx.has(tNode[src.id])) wantS.push({ n: tNode[src.id], q: q }); }); });
        var used = [];
        wantS.forEach(function (ws) {
          var l = lines.filter(function (x) { return used.indexOf(x) < 0 && orig[+x[1]] === ws.n; })[0], ni = String(newIx.get(ws.n));
          var mode = ws.q.pre ? (l && l[2] !== "0" ? l[2] : "3") : "0";
          if (l) {
            used.push(l);
            var chg = {};
            if (l[1] !== ni) chg[1] = ni;
            if (l[2] !== mode) chg[2] = mode;
            if (linToDb(num(l[3], 1)) !== ws.q.vol) chg[3] = fmt(dbLin(ws.q.vol));
            if (Math.round(num(l[4], 0) * 100) !== (ws.q.pan || 0)) chg[4] = fmt((ws.q.pan || 0) / 100);
            if (Object.keys(chg).length) { putTokens(l, chg); w(); }
            return;
          }
          var tk = mkLine(n, ["AUXRECV", ni, mode, fmt(dbLin(ws.q.vol)), fmt((ws.q.pan || 0) / 100), "0", "0", "0", "0", "0", "-1:U", "4136", "-1", "''"]);
          tk.raw = tk.raw.replace(/"''"$/, "''"); tk.src = indentOf(n) + "  " + tk.raw;
          var after = lines.length ? lines[lines.length - 1] : line(n, "MAINSEND") || line(n, "TRACKID");
          var pos = after ? n.items.indexOf(after) + 1 : n.items.length;
          n.items.splice(pos, 0, tk); n.lines.push(tk); lines.push(tk); used.push(tk); w();
        });
        lines.forEach(function (l) { if (used.indexOf(l) < 0) { dropItem(n, l); w(); } });
      });
    })();

    // ---- clips ----
    pc.clips.forEach(function (pcl) {
      var a = at.c[pcl.id];
      if (!a) return;
      var sid = a.g ? L.c[a.g] : undefined, sc = sid ? sC[sid] : null;
      if (sid) seenC[sid] = true;
      var label = pcl.name || (line(a.n, "NAME") || [])[1] || "";
      var trk = at.t[pcl.t];
      if (a.frozen || (trk && trk.frozen)) { if (sid && (!sc || sc.at !== pcl.at || sc.len !== pcl.len)) note("rt.frozen", label); return; }
      if (a.lane) { if (sid && (!sc || !same(sc.n, pcl.n) || sc.at !== pcl.at || sc.len !== pcl.len || sc.off !== pcl.off)) note("rt.take", label); return; }
      if (!sc) {
        if (!sid) return;
        if (a.takes > 1) { note("rt.take", label); return; }
        var par = parentOf(d.root, a.n);
        if (par) { dropItem(par, a.n); delete L.c[a.g]; w(); }
        return;
      }
      var it = a.n, tl = function (key) { for (var i = 0; i < a.part.length; i++) if (Array.isArray(a.part[i]) && a.part[i][0] === key) return a.part[i]; return null; };
      if (sc.at !== pcl.at) { putLine(it, "POSITION", ["POSITION", fmt(sc.at)]); w(); }
      if (sc.len !== pcl.len) { putLine(it, "LENGTH", ["LENGTH", fmt(sc.len)]); w(); }
      if (sc.off !== pcl.off) { var so = tl("SOFFS"); if (so) putTokens(so, { 1: fmt(sc.off) }); else putLine(it, "SOFFS", ["SOFFS", fmt(sc.off)]); w(); }
      if (sc.fi !== pcl.fi || (sc.fis || "lin") !== (pcl.fis || "lin")) {
        var fi = line(it, "FADEIN") || putLine(it, "FADEIN", ["FADEIN", "0", "0", "0"]);
        putTokens(fi, { 1: String(FI_CODE[sc.fis || "lin"] || 0), 2: fmt(sc.fi) }); w();
      }
      if (sc.fo !== pcl.fo || (sc.fos || "lin") !== (pcl.fos || "lin")) {
        var fo = line(it, "FADEOUT") || putLine(it, "FADEOUT", ["FADEOUT", "0", "0", "0"]);
        putTokens(fo, { 1: String(FO_CODE[sc.fos || "lin"] || 0), 2: fmt(sc.fo) }); w();
      }
      if (!!sc.mu !== !!pcl.mu) { var mu = line(it, "MUTE"); if (mu) putTokens(mu, { 1: sc.mu ? "1" : "0" }); else putLine(it, "MUTE", ["MUTE", sc.mu ? "1" : "0", "0"]); w(); }
      if (!!sc.lk !== !!pcl.lk) { var lk = line(it, "LOCK"), lv = lk ? parseInt(lk[1], 10) || 0 : 0; putLine(it, "LOCK", ["LOCK", String(sc.lk ? lv | 1 : lv & ~1)]); w(); }
      if (sc.gain !== pcl.gain || (sc.pan || 0) !== (pcl.pan || 0)) {
        var iv = line(it, "VOLPAN") || putLine(it, "VOLPAN", ["VOLPAN", "1", "0", "1", "-1"]), tv = a.sel > 0 ? tl("TAKEVOLPAN") : null;
        var takeVol = tv ? num(tv[2], 1) : num(iv[1], 1);
        if (sc.gain !== pcl.gain) putTokens(iv, { 3: fmt(dbLin(sc.gain) / (takeVol > 0 ? takeVol : 1)) });
        if ((sc.pan || 0) !== (pcl.pan || 0)) { if (tv) putTokens(tv, { 1: fmt((sc.pan || 0) / 100) }); else putTokens(iv, { 2: fmt((sc.pan || 0) / 100) }); }
        w();
      }
      if ((sc.r || 1) !== (pcl.r || 1) || !!sc.pp !== !!pcl.pp || (sc.st || 0) !== (pcl.st || 0)) {
        var pr = tl("PLAYRATE") || putLine(it, "PLAYRATE", ["PLAYRATE", "1", "1", "0", "-1", "0", "0.0025"]);
        putTokens(pr, { 1: fmt(sc.r || 1), 2: sc.pp ? "1" : "0", 3: fmt(sc.st || 0) }); w();
      }
      if (trk && trk.g && sc.t !== L.t[trk.g]) {                // moved to another track
        var to = tNode[sc.t], from = parentOf(d.root, it);
        if (to && from && to !== from) { dropItem(from, it); var close = to.items.length; to.items.splice(close, 0, it); to.kids.push(it); w(); }
        else if (!to) note("rt.clip", label);
      }
      if (Array.isArray(pcl.n) || Array.isArray(sc.n)) {
        var lyCh = !same(sc.ly || "", pcl.ly || "");
        if (!same(sc.n, pcl.n) || !same(sc.cc, pcl.cc) || lyCh) {
          var src = null;
          a.part.forEach(function (x) { if (!Array.isArray(x) && x.tag === "SOURCE") src = x; });
          var pooled = src && line(src, "POOLEDEVTS"), pid = pooled ? pooled[1] : "", shared = pid && text.split(pid).length > 2;
          // TH-4: lyric events (<X with FF 05) are written again with the notes; any other <X (or X line) stays REAPER's
          var xs = src ? src.kids.filter(function (x) { return x.tag === "X" || x.tag === "x"; }) : [];
          var lyX = xs.filter(function (x) { return xLyric(x) !== null; });
          var hasX = src && (src.lines.some(function (l) { return l[0] === "X" || l[0] === "x"; }) || src.kids.length > lyX.length);
          var evs = src ? src.lines.filter(function (l) { return l[0] === "E" || l[0] === "e"; }) : [];
          var texts = sc.ly && Array.isArray(sc.n) ? (o.lyrics ? o.lyrics(sc) : null) : [];
          var onlyLy = lyCh && same(sc.n, pcl.n) && same(sc.cc, pcl.cc);
          if (!src || a.loop || shared || hasX || !evs.length) note(onlyLy ? "rt.lyrics" : "rt.midi", label);
          else if (!texts) note("rt.lyrics", label);
          else if (onlyLy && same(lyricEvents(src), midiLines([], [], num((line(src, "HASDATA") || [])[2], 960), beat, 0, 0, texts).filter(function (v) { return v.b64; }).map(function (v) { return v[6]; }))) { /* the file already sings these words */ }
          else {
            var hd = line(src, "HASDATA"), ppq = hd ? num(hd[2], 960) : 960, first = evs[0];
            var pos = Math.min.apply(null, evs.concat(lyX).map(function (x) { return src.items.indexOf(x); }));
            var chn = 0, ind = /^\s*/.exec(first.src)[0];
            evs.some(function (l) { var s0 = parseInt(l[2], 16); if ((s0 & 0xf0) === 0x90) { chn = s0 & 15; return true; } return false; });
            evs.forEach(function (l) { dropItem(src, l); });
            lyX.forEach(function (x) { dropItem(src, x); });
            var k = 0;
            midiLines(sc.n, sc.cc, ppq, beat, sc.off + sc.len, chn, texts).forEach(function (vals) {
              if (vals.b64) {
                var nodes = doc(midiText(vals).map(function (l) { return ind + l; }).join(first.eol || "\n") + (first.eol || "\n")).root.kids;
                nodes.forEach(function (nd) { src.items.splice(pos + k++, 0, nd); src.kids.push(nd); });
                return;
              }
              var tk = vals.slice(); tk.raw = vals.join(" "); tk.src = ind + tk.raw; tk.eol = first.eol; tk.lead = [];
              src.items.splice(pos + k++, 0, tk); src.lines.push(tk);
            });
            w();
          }
        }
      }
      // P3: the clip's spectral edits as NULL Spectral Edit, first in the take FX
      var spCh = !same(sc.sp || [], pcl.sp || []), rCh = (sc.r || 1) !== (pcl.r || 1);
      if (spCh || (rCh && pcl.sp && pcl.sp.length)) {
        if (a.takes > 1) note("rt.take", label);
        else if (sc.lp && sc.sp && sc.sp.length) note("rt.clip", label + " (sp)");
        else spWrite(it, a.part, sc, !!(pcl.sp && pcl.sp.length), label);
      }
      // P5: the print take (made, changed, selected or dropped)
      var want = prints[sc.id] || null, printed = false;
      if (!Array.isArray(sc.n) && (want || a.pr)) {
        if (want && a.takes > 1) note("rt.take", label);
        else printed = printPatch(it, a, sc, want, label);
      }
      if (!Array.isArray(sc.n) && !!sc.lp !== !!pcl.lp) { putLine(it, "LOOP", ["LOOP", sc.lp ? "1" : "0"]); w(); }
      ["fx", "ev", "ep", "sm", "rv"].forEach(function (k) {
        if (printed && (k === "ep" || k === "sm" || k === "rv")) return;
        if (k === "fx" ? !same((sc.fx || []).map(function (x) { return [x.id, x.on, x.s]; }), (pcl.fx || []).map(function (x) { return [x.id, x.on, x.s]; })) : !same(sc[k], pcl[k])) note("rt.clip", label + " (" + k + ")");
      });
    });
    // P3: write (or drop) NULL Spectral Edit as the first take FX of an
    // item: Time Base 0 (Source), Playrate = the clip's rate, the edits as
    // its state; had = the item came with it (it is the first unit)
    function isSE(n) {
      if (!n) return false;
      if (n.tag === "CLAP") return n.args[1] === "tech.nulljsfx.spectral_edit";
      return n.tag === "JS" && /null_jsfx\/(?:gfx\/)?spectral_edit(?:_gfx)?\.jsfx$/i.test(n.args[0] || "");
    }
    function flatUnits(pre, units, post) { var out = pre.slice(); units.forEach(function (u) { out = out.concat(u.items); }); return out.concat(post); }
    function spWrite(item, part, sc, had, label) {
      var tfx = null;
      part.forEach(function (x) { if (!Array.isArray(x) && x.tag === "TAKEFX") tfx = x; });
      var U = tfx ? fxUnits(tfx) : null, first = U && U.units[0], old = had && first && isSE(first.n) ? first : null;
      var sp = sc.sp || [];
      if (!sp.length) {
        if (!old) return;
        var rest = U.units.slice(1);
        if (!rest.length) dropItem(item, tfx);
        else setItems(tfx, flatUnits(U.pre, rest, U.post));
        w(); return;
      }
      var form = old ? (old.n.tag === "CLAP" ? "clap" : /_gfx\.jsfx$/i.test(old.n.args[0] || "") ? "gfx" : "js") : formP;
      var fxid = guid();
      if (old) old.items.forEach(function (x) { if (Array.isArray(x) && x[0] === "FXID" && x[1]) fxid = x[1]; });
      var meta = fxMetaP("spectral_edit"), slot = { id: "spectral_edit", on: true, s: { "1": 100, "2": 1, "3": 0, "4": Math.max(0.01, Math.min(100, sc.r || 1)), "5": 0 }, st: spState(sp) };
      var tx = fxUnitText(slot, meta, form, fxid, NS);
      if (!tx || tx.lost) { note(tx ? "rt.learnt" : "rt.newfx", label + ": spectral_edit"); return; }
      if (!tfx) {
        var src = null;
        part.forEach(function (x) { if (!Array.isArray(x) && x.tag === "SOURCE") src = x; });
        tfx = frag(item, ["<TAKEFX", "  SHOW 0", "  LASTSEL 0", "  DOCKED 0", ">"])[0];
        var its = item.items.slice(), at0 = src ? its.indexOf(src) : -1;
        if (at0 < 0) its.push(tfx); else its.splice(at0 + 1, 0, tfx);
        setItems(item, its);
        U = fxUnits(tfx);
      }
      var unit = frag(tfx, tx.head.concat(tx.body, tx.tail));
      setItems(tfx, flatUnits(U.pre.concat(unit), U.units.slice(old ? 1 : 0), U.post));
      w();
    }
    // P5: the print take of an item: want = { rel, key } (o.prints) or
    // null; a = the item as read (a.pr: its print take). Selects the print
    // when there is one; with none, the take it came from plays again.
    // → true when the item plays Studio's print
    function printLines(sc, vol, pan, rel, name) {
      var pp = sc.pp === 1, rate = C.clipRate(sc);
      return ["TAKE SEL", "NAME " + tok(name), "TAKEVOLPAN " + fmt(pan) + " " + fmt(vol) + " -1", "SOFFS " + fmt(pp ? (sc.off || 0) / rate : (sc.off || 0)),
              "PLAYRATE " + fmt(pp ? 1 : rate) + " 0 0 -1 0 0.0025", "CHANMODE 0", "GUID " + guid(), "<SOURCE WAVE", "  FILE " + tok(rel), ">"];
    }
    function takeVolPan(item, a) {
      var tv = null;
      if (a.sel > 0) a.part.forEach(function (x) { if (Array.isArray(x) && x[0] === "TAKEVOLPAN") tv = x; });
      var iv = line(item, "VOLPAN") || [];
      return tv ? { vol: num(tv[2], 1), pan: num(tv[1], 0) } : { vol: num(iv[1], 1), pan: num(iv[2], 0) };
    }
    // heads[i]: the TAKE line of part i (null for the first): SEL on part k's
    function selectTake(heads, k) {
      heads.forEach(function (h, i) {
        if (!h) return;
        var v = h.filter(function (x) { return x !== "SEL"; });
        if (i === k) v.push("SEL");
        if (!same(h.slice(), v)) setLine(h, v);
      });
    }
    function printPatch(item, a, sc, want, label) {
      var have = a.pr;
      if (want && want.keep) return !!have;            // Studio could not make it now: the item stays as it is
      var vp = takeVolPan(item, a), rel = want ? (/FILE "?[^"\n]*\\/.test(text) ? want.rel.replace(/\//g, "\\") : want.rel) : "";
      var name = String(sc.name || label || "clip").replace(/["'`]/g, "").slice(0, 80) + " (orOS)";
      if (!want) {
        if (!have) return false;
        var drop = have.part.slice(), R = [];
        if (a.heads[have.i]) drop.push(a.heads[have.i]);
        else if (a.heads[have.i + 1]) drop.push(a.heads[have.i + 1]);   // the print was first: the next take loses its TAKE line
        setItems(item, item.items.filter(function (x) { return drop.indexOf(x) < 0; }));
        for (var i = 0; i < a.heads.length; i++) if (i !== have.i) R.push(i);
        // the take it came from plays again
        selectTake(R.map(function (i, j) { return j ? a.heads[i] : null; }), R.indexOf(a.sel));
        w();
        return false;
      }
      var L2 = printLines(sc, vp.vol, vp.pan, rel, name);
      if (!have) {
        // after the take it came from (and its take FX, P3 may have just added them): the next TAKE line, else the end
        var its = item.items.slice(), nh = a.heads[a.sel + 1], pos = nh ? its.indexOf(nh) : its.length;
        if (pos < 0) pos = its.length;
        selectTake(a.heads, -1);
        var nodes = frag(item, L2);
        Array.prototype.splice.apply(its, [pos, 0].concat(nodes));
        setItems(item, its);
        w();
        return true;
      }
      // there is one: its file, rate, offset, volume and pan as Studio's now, and it plays
      var ch = 0, tlp = function (key) { for (var i = 0; i < have.part.length; i++) if (Array.isArray(have.part[i]) && have.part[i][0] === key) return have.part[i]; return null; };
      var pp = sc.pp === 1, rate = C.clipRate(sc), so = pp ? (sc.off || 0) / rate : (sc.off || 0);
      var put = function (key, vals) {
        var l = tlp(key);
        if (l && same(l.slice(0, vals.length), vals)) return;
        if (l) putTokens(l, vals.reduce(function (m, v, i) { if (i) m[i] = v; return m; }, {}));
        else { var nl = mkLine(item, vals); nl.src = indentOf(item) + "  " + nl.raw; var its2 = item.items.slice(), at0 = its2.indexOf(have.part[0]); its2.splice(at0 + 1, 0, nl); setItems(item, its2); have.part.splice(1, 0, nl); }
        ch++;
      };
      if (want.key !== have.key) {
        var f = line(have.src, "FILE");
        if (f) setLine(f, ["FILE", rel]); else { var fl = mkLine(have.src, ["FILE", rel]); have.src.lines.push(fl); have.src.items.push(fl); }
        put("NAME", ["NAME", name]);
        ch++;
      }
      put("TAKEVOLPAN", ["TAKEVOLPAN", fmt(vp.pan), fmt(vp.vol)]);
      put("SOFFS", ["SOFFS", fmt(so)]);
      put("PLAYRATE", ["PLAYRATE", fmt(pp ? 1 : rate), "0", "0"]);
      if (!have.on) { selectTake(a.heads, have.i); ch++; }
      if (ch) w();
      return true;
    }
    // clips Studio added
    cur.clips.forEach(function (sc) {
      if (cG[sc.id] || sc.ln || L.z.indexOf(sc.t) >= 0) return;
      var to = tNode[sc.t];
      if (!to) { note("rt.clip", sc.name || ""); return; }
      if (at.t && Object.keys(at.t).some(function (k) { return at.t[k].n === to && at.t[k].frozen; })) { note("rt.frozen", sc.name || ""); return; }
      var g = guid(), g2 = guid(), Ls = ["<ITEM", "  POSITION " + fmt(sc.at), "  SNAPOFFS 0", "  LENGTH " + fmt(sc.len), "  LOOP " + (sc.lp ? 1 : 0), "  ALLTAKES 0",
        "  FADEIN " + (FI_CODE[sc.fis || "lin"] || 0) + " " + fmt(sc.fi || 0) + " 0 1 0 0 0", "  FADEOUT " + (FO_CODE[sc.fos || "lin"] || 0) + " " + fmt(sc.fo || 0) + " 0 1 0 0 0",
        "  MUTE " + (sc.mu ? 1 : 0) + " 0", "  SEL 0", "  IGUID " + g];
      if (Array.isArray(sc.n)) {
        var txs = sc.ly ? (o.lyrics ? o.lyrics(sc) : null) : [];
        if (!txs) { note("rt.lyrics", sc.name || "MIDI"); txs = []; }
        Ls.push("  NAME " + tok(sc.name || "MIDI"), "  VOLPAN 1 " + fmt((sc.pan || 0) / 100) + " " + fmt(dbLin(sc.gain || 0)) + " -1", "  SOFFS " + fmt(sc.off || 0), "  PLAYRATE 1 1 0 -1 0 0.0025", "  CHANMODE 0", "  GUID " + g2,
                "  <SOURCE MIDI", "    HASDATA 1 960 QN");
        midiLines(sc.n, sc.cc, 960, beat, (sc.off || 0) + sc.len, 0, txs).forEach(function (v) { midiText(v).forEach(function (l) { Ls.push("    " + l); }); });
        Ls.push("  >", ">");
      } else {
        var s = sS[sc.s], path = s ? (media[s.id] ? base + "/" + media[s.id] : (s.drive || s.path || "")) : "", ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1];
        var kind = ext && SRC_KIND[ext.toLowerCase()];
        if (!s || !base || path.indexOf(base + "/") !== 0 || !kind) { note("rt.media", (s && s.name) || ""); return; }
        var rel = path.slice(base.length + 1);
        if (/FILE "?[^"\n]*\\/.test(text)) rel = rel.replace(/\//g, "\\");   // the way this project writes its paths
        Ls.push("  NAME " + tok((s.name || rel).replace(/^.*\//, "")), "  VOLPAN 1 " + fmt((sc.pan || 0) / 100) + " " + fmt(dbLin(sc.gain || 0)) + " -1", "  SOFFS " + fmt(sc.off || 0),
                "  PLAYRATE " + fmt(sc.r || 1) + " " + (sc.pp ? 1 : 0) + " " + fmt(sc.st || 0) + " -1 0 0.0025", "  CHANMODE 0", "  GUID " + g2,
                "  <SOURCE " + kind, "    FILE " + tok(rel), "  >");
        var pw = prints[sc.id] && !prints[sc.id].keep ? prints[sc.id] : null;   // P5: Studio's print, the active take
        if (pw) {
          var prl = /\\/.test(rel) ? pw.rel.replace(/\//g, "\\") : pw.rel;
          printLines(sc, 1, (sc.pan || 0) / 100, prl, String(sc.name || s.name || "clip").replace(/["'`]/g, "").slice(0, 80) + " (orOS)").forEach(function (l) { Ls.push("  " + l); });
        }
        Ls.push(">");
        if (sc.fx && sc.fx.length) note("rt.clip", (s.name || "") + " (fx)");
        if (!pw && (sc.sm || sc.ep || sc.rv === 1 || (sc.pp === 1 && C.clipRate(sc) !== 1) || sc.st)) note("rt.clip", (s.name || "") + " (print)");
      }
      var made = graft(to, Ls, null);
      L.c[g] = sc.id; w();
      if (!Array.isArray(sc.n) && sc.sp && sc.sp.length) {          // P3
        if (sc.lp) note("rt.clip", (sc.name || "") + " (sp)");
        else if (made[0]) spWrite(made[0], made[0].items, sc, false, sc.name || "");
      }
    });

    // ---- the project ----
    var tp = line(P, "TEMPO");
    if (sP.bpm !== pc.project.bpm || sP.sig !== pc.project.sig) {
      if (tp) putTokens(tp, { 1: fmt(sP.bpm), 2: String(sP.sig) }); else putLine(P, "TEMPO", ["TEMPO", fmt(sP.bpm), String(sP.sig), "4"]);
      w();
    }
    if (!same(sP.tm, pc.project.tm)) note("rt.tempo");
    if (sP.vol !== pc.project.vol) { var mv = line(P, "MASTER_VOLUME"); if (mv) putTokens(mv, { 1: fmt(dbLin(sP.vol)) }); else putLine(P, "MASTER_VOLUME", ["MASTER_VOLUME", fmt(dbLin(sP.vol)), "0", "-1", "-1", "1"]); w(); }
    if (!same(sP.loop, pc.project.loop)) {
      var lpL = line(P, "LOOP"), sel = line(P, "SELECTION");
      if (lpL) putTokens(lpL, { 1: sP.loop && sP.loop.on ? "1" : "0" }); else putLine(P, "LOOP", ["LOOP", sP.loop && sP.loop.on ? "1" : "0"]);
      if (sP.loop) { if (sel) putTokens(sel, { 1: fmt(sP.loop.a), 2: fmt(sP.loop.b) }); else putLine(P, "SELECTION", ["SELECTION", fmt(sP.loop.a), fmt(sP.loop.b)]); }
      w();
    }
    var mkOf = function (x) { return (x.mk || []).map(function (m) { return [m.t, m.n]; }); };
    if (!same(mkOf(sP), mkOf(pc.project)) || !same(sP.rg || [], pc.project.rg || [])) {
      var old = P.lines.filter(function (l) { return l[0] === "MARKER"; }), firstM = old[0], posM = firstM ? P.items.indexOf(firstM) : -1;
      old.forEach(function (l) { dropItem(P, l); });
      var rows = [], idx = 0;
      (sP.mk || []).forEach(function (m) { rows.push({ t: m.t, v: ["MARKER", String(++idx), fmt(m.t), m.n || "", "0"] }); });
      (sP.rg || []).forEach(function (r) { idx++; rows.push({ t: r.a, v: ["MARKER", String(idx), fmt(r.a), r.n || "", "1"] }); rows.push({ t: r.b, v: ["MARKER", String(idx), fmt(r.b), "", "1"] }); });
      rows.sort(function (a, b) { return a.t - b.t; });
      var ref = firstM || line(P, "TEMPO");
      if (posM < 0) posM = ref ? P.items.indexOf(ref) + 1 : 0;
      rows.forEach(function (r, k) {
        var tk = r.v.slice(); tk.raw = r.v.map(tok).join(" "); tk.src = (ref ? /^\s*/.exec(ref.src)[0] : "  ") + tk.raw; tk.eol = ref ? ref.eol : "\n"; tk.lead = [];
        P.items.splice(posM + k, 0, tk); P.lines.push(tk);
      });
      w();
    }
    chainPatch(pc.project.fx, sP.fx, null, null, "master", false, { node: P, tag: "MASTERFXLIST", before: function (n) { return kid(n, "TRACK"); } });

    var report = Object.keys(rep).map(function (k) { return rep[k]; });
    return { text: changed ? serialize(d) : text, report: report, link: L, changed: changed };
  }
  // RT1: FNV-1a of the text (8 hex): has the file changed since Studio read it?
  function hash(text) {
    var h = 0x811c9dc5, s = String(text || "");
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  // RT1: the link of a project just opened from text: REAPER's GUIDs → the
  // Studio ids its package parts got (ids = StudioPackage.parse's maps)
  function linkOf(text, o, ids) {
    var d = doc(text), at = toPackage(text, Object.assign({}, o, { doc: d })).at, L = { t: {}, c: {}, f: {}, z: [] }, miss = 0;
    Object.keys(at.t).forEach(function (k) { var a = at.t[k]; if (a.ref) { if (ids.t[k]) L.z.push(ids.t[k]); return; } if (!a.g) { miss++; return; } if (ids.t[k]) L.t[a.g] = ids.t[k]; });
    Object.keys(at.c).forEach(function (k) { var a = at.c[k]; if (!a.g || a.g[0] === "#") { miss++; return; } if (ids.c[k]) L.c[a.g] = ids.c[k]; });
    Object.keys(at.f).forEach(function (k) { var a = at.f[k]; if (!a.g) { miss++; return; } if (ids.f[k]) L.f[a.g] = ids.f[k]; });
    return { link: L, missing: miss };
  }

  // ---- RT2 (1.4.0): who has the project open, and conflict copies ----
  // The lock file "<project>.rpp.oros-lock" lies beside the .rpp (an orOS
  // Drive folder, so it reaches REAPER's computer): JSON { by: "studio" |
  // "reaper", device, name, at, beat } (times in ms). Studio refreshes beat
  // every minute while the song is open; the orOS Studio script in REAPER
  // (RT3) does the same. A beat older than 5 minutes is stale (the other
  // side closed or crashed) and is ignored.
  var LOCK_EXT = ".oros-lock", LOCK_FRESH = 5 * 60 * 1000, LOCK_BEAT = 60 * 1000;
  function lockPath(path) { return String(path || "") + LOCK_EXT; }
  // RT-LOCK2 (1.6.0, Chris's PC test 2026-12-12): each side writes its own
  // file, so a sync never puts one side's lock over the other's (both wrote
  // one file, and the device that wrote last won). REAPER (the orOS Studio
  // script) writes lockPath; Studio writes studioLockPath. Both read both.
  function studioLockPath(path) { return String(path || "") + ".oros-studio-lock"; }
  // took (RT-LOCK2): Studio took the song over from REAPER («Take over»),
  // so the orOS Studio script in REAPER yields even though REAPER opened it first
  function lockText(by, device, name, at, now, took) {
    var j = { by: by === "reaper" ? "reaper" : "studio", device: String(device || "").slice(0, 80), name: String(name || "").slice(0, 80), at: at, beat: now };
    if (took) j.took = 1;
    return JSON.stringify(j) + "\n";
  }
  // a time as ms: a number (ms, or s when it is below 1e11) or an ISO text
  function msOf(v) {
    if (typeof v === "number" && isFinite(v)) return v < 1e11 ? v * 1000 : v;
    if (typeof v === "string" && v) { var n = Date.parse(v); return isFinite(n) ? n : NaN; }
    return NaN;
  }
  // the lock's text → { fresh, mine, by, name, age } (null: no lock or not one)
  function lockState(text, me, now) {
    var j;
    try { j = JSON.parse(String(text || "")); } catch (e) { return null; }
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    var by = j.by === "reaper" ? "reaper" : j.by === "studio" ? "studio" : "";
    if (!by) return null;
    var beat = msOf(j.beat !== undefined ? j.beat : j.at), age = now - beat;
    // a beat from the future (another clock) counts as fresh for 5 minutes past it
    var fresh = isFinite(beat) && age < LOCK_FRESH && age > -LOCK_FRESH;
    var dev = typeof j.device === "string" ? j.device.slice(0, 80) : "";
    var at = msOf(j.at);
    return { fresh: fresh, mine: by === "studio" && !!me && dev === me, by: by, device: dev, at: isFinite(at) ? at : null,
             name: typeof j.name === "string" ? j.name.slice(0, 80) : "", age: isFinite(age) ? Math.max(0, age) : null };
  }
  // Who else has the .rpp open now → { by, who } or null. rl: the text of
  // lockPath (REAPER's, or a Studio before 1.6.0), sl: of studioLockPath.
  // took: { since } when this Studio took the song over at `since` (ms):
  // the REAPER session it took it from (opened at or before) no longer
  // counts; a REAPER that opened the song after that does. A REAPER that
  // had it open before this Studio opened it, and that Studio missed (its
  // lock had not reached this device yet), counts: REAPER keeps it.
  function elsewhere(rl, sl, me, now, took) {
    var r = rl ? lockState(rl, me, now) : null, s = sl ? lockState(sl, me, now) : null;
    if (r && r.fresh && r.by === "reaper") {
      if (!(took && took.since && (r.at === null || r.at <= took.since))) return { by: "reaper", who: "REAPER" };
    }
    var o = [r, s].filter(function (x) { return x && x.fresh && x.by === "studio" && !x.mine; })[0];
    return o ? { by: "studio", who: o.name || "" } : null;
  }
  // Reaper Daemon's heartbeat.json { project_name, alive_at, … } (when its
  // bridge folder is an orOS Drive mirrored folder) → fresh when REAPER has
  // this very .rpp open (by its file name) and the beat is under 5 minutes old
  function beatState(text, rppPath, now) {
    var j;
    try { j = JSON.parse(String(text || "")); } catch (e) { return null; }
    if (!j || typeof j !== "object") return null;
    var nm = function (x) { return String(x || "").replace(/^.*[\/\\]/, "").normalize("NFC").toLowerCase(); };
    var pn = j.project_name || j.projectName || j.project || "";
    var t = msOf(j.alive_at !== undefined ? j.alive_at : j.ts !== undefined ? j.ts : j.time);
    var age = now - t;
    return { fresh: !!pn && nm(pn) === nm(rppPath) && isFinite(t) && age < LOCK_FRESH && age > -LOCK_FRESH,
             name: String(pn).slice(0, 120), age: isFinite(age) ? Math.max(0, age) : null };
  }
  // "name (conflict YYYYMMDD-HHMMSS).rpp", as vault.js FILES-V names its copies
  function conflictName(path, d, n) {
    var slash = path.lastIndexOf("/"), dir = path.slice(0, slash), name = path.slice(slash + 1);
    var dot = name.lastIndexOf("."), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    var p2 = function (x) { return (x < 10 ? "0" : "") + x; };
    var stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    return dir + "/" + base + " (conflict " + stamp + (n ? "-" + n : "") + ")" + ext;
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
    masterenv: "automation on the master's effects", print: "a Studio print take whose clip changed in REAPER (the take it was printed from is used)", tempomap: "tempo changes (MIDI follows the first tempo)"
  };

  var api = { VERSION: "1.14.0", printKey: printKey, printName: printName, printSideText: printSideText, printFiles: printFiles, PRINT_DIR: PRINT_DIR, spState: spState, spFrom: spFrom, keysSetfile: keysSetfile, keysFromSetfile: keysFromSetfile, dpfState: dpfState, dpfStateWrite: dpfStateWrite, serRead: serRead, serText: serText, paramVal: paramVal, symMap: symMap, lockPath: lockPath, studioLockPath: studioLockPath, elsewhere: elsewhere, lockText: lockText, lockState: lockState, beatState: beatState, conflictName: conflictName, LOCK_FRESH: LOCK_FRESH, LOCK_BEAT: LOCK_BEAT, parse: parse, doc: doc, serialize: serialize, tok: tok, setLine: setLine, guids: guids, patch: patch, linkOf: linkOf, hash: hash, dpfWrite: dpfWrite, tokens: tokens, dpfParams: dpfParams, toPackage: toPackage, REPORT_EN: REPORT_EN };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioRpp = api;
})(typeof window !== "undefined" ? window : this);
