// ============================================================
// orOS Studio — sound made with AI, as ACE-Step job folders (v1.0.0)
// STUDIO-DAW D12 paths 2-3, wave ACE-1 (design Gate
// Claude/Κοινό/shared/studio-ace-design-2026-12-07.md, Chris 2026-12-14
// «Ξεκίνα τα»). Optional for every user; nothing leaves the device.
//
// Studio writes a job folder that any ACE-Step 1.5 runner can do (Claude's
// ace-step skill today, orOS Bridge's ACE worker from wave ACE-2):
//   <folder>/job.json      { v: 1, app, jobs: [entry] }, each entry named
//                          with ACE-Step's own GenerationParams fields
//                          (task_type, instruction, caption, lyrics,
//                          instrumental, vocal_language, bpm, keyscale,
//                          timesignature, duration, seed, src_audio,
//                          repainting_start, repainting_end, thinking,
//                          audio_format) plus `name` and `model`
//   <folder>/context.json  where each result goes back in the song:
//                          { v: 1, project, jobs: { name: { task, track,
//                          at, dur, after, seed } } }
//   <folder>/src/<name>.wav  the source audio a job reads (48 kHz stereo)
// and reads back what the runner wrote:
//   <folder>/results/<name>.wav  (or .flac)
//   <folder>/results/report.json { jobs: [{ name, file, ok, seed, error,
//                          gen_s }] } (optional: without it, every job
//                          whose file is there counts as done)
// Pure code, no DOM: studio.js draws the dialog and places the clips.
// ============================================================
(function (root) {
  "use strict";

  var VERSION = "1.1.0";
  var TASKS = ["lego", "extract", "text2music", "repaint"];
  // the stems ACE-Step's lego and extract know (its docs: Available Tracks)
  var TRACKS = ["vocals", "backing_vocals", "drums", "bass", "guitar", "keyboard", "percussion", "strings", "synth", "fx", "brass", "woodwinds"];
  var LANGS = ["el", "en", "de", "unknown"];
  var MIN_SEC = 10, MAX_SEC = 60, MAX_TEXT_SEC = 240, MAX_LONG = 300, MAX_CAPTION = 400, MAX_LYRICS = 4000, RATE = 48000;
  // measured on a Ryzen 7 5700G, CPU only, float32 (design §1): turbo
  // text2music ×3 real time, base lego ×11, the planner (LM) about +60 s,
  // loading the model once about +20 s
  var RTF = { turbo: 3, base: 11 }, LM_S = 60, LOAD_S = 20;

  function str(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max); }
  function num(v, lo, hi, dflt) { v = +v; return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt; }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  // the model a task needs (lego, extract and complete run on the base model only)
  function modelOf(task) { return task === "text2music" || task === "repaint" ? "turbo" : "base"; }
  // ACE-Step's own instruction for the stem tasks
  function instructionOf(task, track) {
    var name = String(track || "").replace(/_/g, " ");
    if (task === "lego") return "Generate the " + name + " track based on the audio context:";
    if (task === "extract") return "Extract the " + name + " track from the audio:";
    return "Fill the audio semantic mask based on the given conditions:";
  }
  // a project key { k: 0..11, s: "major"|"minor" } → "A minor" (ACE's keyscale)
  var NOTE = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  function keyscale(key) {
    if (!key || !(key.k >= 0 && key.k < 12)) return "";
    return NOTE[key.k | 0] + " " + (key.s === "minor" ? "minor" : "major");
  }
  // a short English description from what the song says about itself
  function caption(o) {
    var bits = [];
    if (o.track) bits.push(String(o.track).replace(/_/g, " ") + " part");
    if (o.bpm) bits.push(Math.round(o.bpm) + " BPM");
    var ks = keyscale(o.key);
    if (ks) bits.push("in " + ks);
    if (o.task === "lego") bits.push("following the chords of the song");
    return bits.join(", ");
  }
  function safeName(s) {
    return str(s, 60).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9Ͱ-Ͽ]+/g, "-").replace(/^-+|-+$/g, "") || "job";
  }

  // → { entry, ctx } or { err } — the one job of the dialog
  // o: { task, track, a, b (song seconds), caption, lyrics, lang, lm, seed,
  //      bpm, key, ts (beats per bar), name, after (track id) }
  function job(o) {
    o = o || {};
    var task = TASKS.indexOf(o.task) >= 0 ? o.task : "";
    if (!task) return { err: "task" };
    var stem = task === "lego" || task === "extract";
    var track = TRACKS.indexOf(o.track) >= 0 ? o.track : "";
    if (stem && !track) return { err: "track" };
    var a = num(o.a, 0, 36000, 0), b = num(o.b, 0, 36000, 0), dur = round3(b - a);
    var max = task === "text2music" ? MAX_TEXT_SEC : MAX_SEC;
    if (!(dur >= MIN_SEC)) return { err: "short" };
    if (dur > max) return { err: "long" };
    var cap = str(o.caption, MAX_CAPTION), lyr = str(o.lyrics, MAX_LYRICS);
    if (task !== "extract" && !cap) return { err: "caption" };
    var seed = Math.floor(num(o.seed, 0, 2147483647, 1));
    var name = safeName(o.name || (task + (track ? "-" + track : "")) ) + "-s" + seed + (o.part ? "-p" + (o.part | 0) : "");
    var lang = LANGS.indexOf(o.lang) >= 0 ? o.lang : "unknown";
    var entry = {
      name: name, task_type: task, model: modelOf(task), instruction: instructionOf(task, track),
      caption: cap, lyrics: task === "text2music" ? lyr : "", instrumental: task === "text2music" ? !lyr : true,
      vocal_language: task === "text2music" && lyr ? lang : "unknown",
      bpm: o.bpm > 0 ? Math.round(num(o.bpm, 20, 400, 120)) : null, keyscale: keyscale(o.key),
      timesignature: o.ts > 0 ? String(Math.round(num(o.ts, 1, 16, 4))) : "",
      duration: dur, seed: seed,
      src_audio: task === "text2music" ? null : "src/" + name + ".wav",
      repainting_start: 0, repainting_end: -1,
      thinking: task === "text2music" || task === "lego" ? o.lm !== false : false,
      audio_format: "wav"
    };
    var ctx = { task: task, track: track, at: round3(a), dur: dur, seed: seed };
    if (typeof o.after === "string" && o.after) ctx.after = o.after.slice(0, 40);
    if (o.grp) { ctx.grp = safeName(o.grp); ctx.xf = round3(num(o.xf, 0, 10, 0)); }
    return { entry: entry, ctx: ctx };
  }
  // ACE-3: a stem job longer than MAX_SEC in parts of at most MAX_SEC that
  // start and end on bar lines (bars: the song times of the bar lines) and
  // overlap by one bar, crossfaded when they are placed. → [{ a, b }]
  function split(a, b, bars, max) {
    max = max || MAX_SEC;
    if (b - a <= max + 1e-6) return [{ a: a, b: b }];
    var lines = (bars || []).filter(function (x) { return x > a + 1e-6 && x < b - 1e-6; }).sort(function (x, y) { return x - y; });
    var n = Math.ceil((b - a) / (max * 0.9)), out = [], s = a, guard = 0;
    while (s < b - 1e-6 && guard++ < 64) {
      var want = s + (b - s) / Math.max(1, n - out.length);
      if (b - s <= max + 1e-6) { out.push({ a: s, b: b }); break; }
      var e = Math.min(s + max, want), best = -1;
      lines.forEach(function (x) { if (x <= Math.min(s + max, e + 4) + 1e-6 && x >= s + MIN_SEC + 2) best = Math.abs(x - e) < Math.abs(best - e) || best < 0 ? x : best; });
      if (best < 0) best = Math.min(s + max, b);            // no bar line there: cut on time
      if (b - best < MIN_SEC) best = Math.min(s + max, b - MIN_SEC);   // the last part stays long enough
      out.push({ a: s, b: best });
      var back = lines.filter(function (x) { return x < best - 1e-6 && x > s + 1e-6; }).pop();
      var ns = back !== undefined && best - back <= 8 ? back : best - Math.min(2, (best - s) / 4);   // one bar back (2 s without bars)
      s = ns > s + 1e-6 ? ns : best;
    }
    return out;
  }
  // the dialog's job(s): one, or the parts of a long stem job → { list } or { err }
  function plan(o, bars) {
    var stem = o.task === "lego" || o.task === "extract" || o.task === "repaint";
    var dur = (+o.b || 0) - (+o.a || 0);
    if (!stem || dur <= MAX_SEC + 1e-6) { var one = job(o); return one.err ? one : { list: [one] }; }
    if (dur > MAX_LONG) return { err: "long" };
    var parts = split(+o.a, +o.b, bars, MAX_SEC), list = [], base = safeName(o.name || (o.task + (o.track ? "-" + o.track : ""))) + "-s" + Math.floor(num(o.seed, 0, 2147483647, 1));
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], next = parts[i + 1];
      var j = job(Object.assign({}, o, { a: p.a, b: p.b, part: i + 1, grp: base, xf: next ? p.b - next.a : 0 }));
      if (j.err) return j;
      list.push(j);
    }
    return { list: list };
  }
  // the files of a job folder (texts; the source audio comes from studio.js)
  function folderFiles(project, made) {
    var jobs = [], ctx = {};
    made.forEach(function (m) { jobs.push(m.entry); ctx[m.entry.name] = m.ctx; });
    return {
      "job.json": JSON.stringify({ v: 1, app: "orOS Studio", jobs: jobs }, null, 2),
      "context.json": JSON.stringify({ v: 1, project: { id: str(project.id, 40), name: str(project.name, 120) }, jobs: ctx }, null, 2)
    };
  }
  // a folder name for a new job: "<song>-<YYYYMMDD-HHMMSS>"
  function folderName(projName, now) {
    var d = new Date(now || Date.now()), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return safeName(projName || "song") + "-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  // seconds a job takes on a CPU like the measured one (an estimate)
  function estimate(entry) {
    if (!entry) return 0;
    return Math.round(entry.duration * RTF[entry.model] + (entry.thinking ? LM_S : 0) + LOAD_S);
  }
  // context.json text → { project, jobs } or null
  function readContext(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || o.v !== 1 || !o.jobs || typeof o.jobs !== "object") return null;
    var jobs = {};
    Object.keys(o.jobs).slice(0, 64).forEach(function (k) {
      var c = o.jobs[k];
      if (!c || TASKS.indexOf(c.task) < 0 || !(c.dur > 0) || !(c.at >= 0)) return;
      var x = { task: c.task, track: TRACKS.indexOf(c.track) >= 0 ? c.track : "", at: +c.at, dur: +c.dur,
        seed: Math.floor(num(c.seed, 0, 2147483647, 0)), after: typeof c.after === "string" ? c.after.slice(0, 40) : "" };
      if (typeof c.grp === "string" && c.grp) { x.grp = safeName(c.grp); x.xf = round3(num(c.xf, 0, 10, 0)); }
      jobs[safeName(k) === k ? k : safeName(k)] = x;
    });
    return { project: o.project && typeof o.project === "object" ? { id: str(o.project.id, 40), name: str(o.project.name, 120) } : {}, jobs: jobs };
  }
  // what the runner says (report.json text or null) + the names in results/
  // → [{ name, file, ok, seed, error }] for the jobs of the context
  function results(ctx, reportText, files) {
    var rep = {}, have = {};
    (files || []).forEach(function (f) { var m = /^([^\/]+)\.(wav|flac)$/i.exec(f); if (m) have[m[1]] = f; });
    if (reportText) {
      try {
        var r = JSON.parse(reportText), list = r && Array.isArray(r.jobs) ? r.jobs : Array.isArray(r) ? r : [];
        list.slice(0, 64).forEach(function (x) { if (x && typeof x.name === "string") rep[x.name] = x; });
      } catch (e) { /* a broken report: the files decide */ }
    }
    return Object.keys(ctx.jobs).map(function (name) {
      var x = rep[name], f = have[name] || "";
      if (x && typeof x.file === "string") { var base = x.file.replace(/^.*[\/\\]/, ""); if (/\.(wav|flac)$/i.test(base) && (!files || files.indexOf(base) >= 0)) f = base; }
      var ok = !!f && !(x && x.ok === false);
      return { name: name, file: ok ? f : "", ok: ok, seed: x && x.seed >= 0 ? Math.floor(x.seed) : ctx.jobs[name].seed,
               error: !ok ? str(x && (x.error || x.msg) || (f ? "" : "missing"), 200) : "" };
    });
  }
  // the clip's licence card: the engine and the seed, for the song's credits
  function lic(task, track, seed, engine) {
    return { k: "other", by: "ACE-Step 1.5 (" + (engine || "local") + ")", title: task + (track ? " " + track.replace(/_/g, " ") : "") + " · seed " + seed };
  }

  var api = { VERSION: VERSION, TASKS: TASKS, TRACKS: TRACKS, LANGS: LANGS, MIN_SEC: MIN_SEC, MAX_SEC: MAX_SEC, MAX_TEXT_SEC: MAX_TEXT_SEC, MAX_LONG: MAX_LONG, RATE: RATE, split: split, plan: plan,
              modelOf: modelOf, instructionOf: instructionOf, keyscale: keyscale, caption: caption, safeName: safeName, job: job,
              folderFiles: folderFiles, folderName: folderName, estimate: estimate, readContext: readContext, results: results, lic: lic };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioAce = api;
})(typeof self !== "undefined" ? self : this);
