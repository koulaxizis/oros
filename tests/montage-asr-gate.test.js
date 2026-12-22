// MT-ASR (inbox glarolykoi-20261214-montage-asr, Chris's card 2026-12-14
// «Προχώρα, όλο το σχέδιο»): Montage's speech to text through the Gate.
//   - edit_in_app montage subtitles: speech of a stretch or the picked
//     clips → titles on the Text row, one Undo
//   - export fmt srt | vtt | json: the Text row's subtitles as a file
//   - transcribe (montage op + relay tool): a file of Claude's folders →
//     .srt, .vtt, .transcript.json; Undo removes them
//   - SPEECH-LONG: up to 3 hours, in pieces of 10 minutes
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const C = require("../montage/core.js");
const K = require("../montage/commands.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const NOW = Date.parse("2026-12-14T18:00:00Z");
// a project: a 60 s video on the main row, a voice clip at 10-40 s, one subtitle at 12-14 s
function project() {
  const V = "a".repeat(64) + ".mp4", S = "b".repeat(64) + ".m4a";
  const v = { id: "v1", k: "video", tr: "main", o: 1, src: V, len: 60, "in": 0, out: 60, m: 1 };
  const a = { id: "a1", k: "audio", tr: "a2", at: 10, src: S, len: 30, "in": 0, out: 30, m: 1 };
  const s = { id: "t1", k: "title", tr: "tt", at: 12, d: 2, m: 1, text: { t: "Καλησπέρα", f: "sans", sz: 5.5, col: "#ffffff", al: "c", an: "none" } };
  return C.merge({ projects: { p1: { id: "p1", name: "Άνθρωποι", items: { v1: v, a1: a, t1: s }, tombs: {} } }, tombs: {} }, null);
}

test("cues as SRT, WebVTT and JSON; the Text row as cues", () => {
  const cues = [{ start: 1, end: 2.5, text: "Γεια σου\n\nκόσμε" }, { start: 3, end: 4, text: "a <b> --> c & d" }, { start: 5, end: 6, text: "  " }];
  assert.equal(C.cuesSrt(cues), "1\n00:00:01,000 --> 00:00:02,500\nΓεια σου\nκόσμε\n\n2\n00:00:03,000 --> 00:00:04,000\na <b> --> c & d\n");
  const vtt = C.cuesVtt(cues);
  assert.ok(vtt.startsWith("WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nΓεια σου\nκόσμε\n"));
  assert.match(vtt, /a &lt;b&gt; -&gt; c &amp; d/, "no markup and no cue arrow in a cue's text");
  const js = JSON.parse(C.cuesJson(cues, { lang: "el", model: "small", empty: "" }));
  assert.equal(js.v, 1);
  assert.equal(js.lang, "el");
  assert.equal(js.empty, undefined);
  assert.deepEqual(js.cues, [{ start: 1, end: 2.5, text: "Γεια σου\nκόσμε" }, { start: 3, end: 4, text: "a <b> --> c & d" }]);
  const p = project().projects.p1;
  assert.deepEqual(C.subCues(p), [{ start: 12, end: 14, text: "Καλησπέρα" }]);
  assert.equal(C.toSrt(p), "1\n00:00:12,000 --> 00:00:14,000\nΚαλησπέρα\n");
  assert.equal(C.exportName("Άνθρωποι", "transcript.json"), "Άνθρωποι.transcript.json");
  assert.equal(C.exportName("talk", "vtt"), "talk.vtt");
});

test("clear on: the old subtitles of the stretch go in one edit, with tombstones", () => {
  const d = project();
  assert.deepEqual(C.subsIn(d.projects.p1, 0, 11), []);
  assert.deepEqual(C.subsIn(d.projects.p1, 13, 20), ["t1"]);
  const n = C.clearSubs(d, "p1", 13, 20, NOW);
  assert.equal(n.projects.p1.items.t1, undefined);
  assert.ok(n.projects.p1.tombs.t1, "the deletion syncs");
  assert.equal(C.clearSubs(d, "p1", 30, 40, NOW), d, "nothing there: nothing changes");
});

test("SPEECH-LONG: pieces of 10 minutes never cut a phrase nor write one twice", () => {
  const L = 600;
  // a phrase that starts before the piece's end is kept whole; the next piece starts after it
  let pc = C.speechPiece([{ start: 5, end: 20 }, { start: 590, end: 612.5 }, { start: 615, end: 620 }], 1200, false, 3000, L);
  assert.deepEqual(pc.spans, [{ start: 5, end: 20 }, { start: 590, end: 612.5 }]);
  assert.equal(pc.next, 1812.5);
  // the phrases end early: the next piece starts at start + len (what was dropped starts there)
  pc = C.speechPiece([{ start: 5, end: 20 }, { start: 605, end: 610 }], 0, false, 3000, L);
  assert.deepEqual(pc.spans, [{ start: 5, end: 20 }]);
  assert.equal(pc.next, 600);
  // silence: nothing to write, go on
  pc = C.speechPiece([], 0, false, 3000, L);
  assert.deepEqual(pc.spans, []);
  assert.equal(pc.next, 600);
  // no speech detector: exactly len seconds are written, no overlap
  pc = C.speechPiece(null, 600, false, 3000, L);
  assert.equal(pc.spans, null);
  assert.equal(pc.cut, 600);
  assert.equal(pc.next, 1200);
  // the last piece takes everything up to the end
  pc = C.speechPiece([{ start: 1, end: 2 }], 2400, true, 2638, L);
  assert.equal(pc.next, 2638);
  assert.equal(pc.cut, 0);
  // a 38-minute talk is 4 pieces
  let at = 0, n = 0;
  while (at < 2280 - 0.2) { const end = Math.min(2280, at + L + 30); at = C.speechPiece(null, at, end >= 2280, 2280, L).next; n++; }
  assert.equal(n, 4);
});

test("commands: subtitles and transcribe are checked, alone in their list", () => {
  let c = K.check([{ op: "subtitles", row: "voice", begin: 10, end: 30, model: "small", lang: "el", clear: "on" }]);
  assert.equal(c.ok, true);
  assert.equal(c.steps[0].model, "small");
  assert.equal(K.check([{ op: "subtitles", model: "large" }]).ok, false);
  assert.equal(K.check([{ op: "subtitles", lang: "fr" }]).ok, false);
  assert.match(K.check([{ op: "subtitles", begin: 30, end: 10 }]).err, /end must come after begin/);
  assert.match(K.check([{ op: "subtitles", begin: 0, end: 4 * 3600 }]).err, /at most 3 hours/);
  assert.match(K.check([{ op: "subtitles" }, { op: "rename", title: "x" }]).err, /subtitles is the only command/);
  c = K.check([{ op: "transcribe", from: "/internal/Claude/Γλαρόλυκοι/ομιλία.m4a", out: "Claude/Γλαρόλυκοι/reel", lang: "el" }]);
  assert.equal(c.ok, true);
  ["/internal/Claude/a.txt", "Claude/a.m4a", "/internal/Claude/../a.m4a", "/internal/a\\b.mp3"].forEach((f) =>
    assert.equal(K.check([{ op: "transcribe", from: f, out: "Claude/x" }]).ok, false, f));
  ["wav", "mp3", "m4a", "aac", "flac", "ogg", "opus", "webm", "mp4", "mov", "m4v", "mkv"].forEach((x) =>
    assert.equal(K.check([{ op: "transcribe", from: "/internal/Claude/a." + x, out: "Claude/x" }]).ok, true, x));
  assert.equal(K.check([{ op: "transcribe", from: "/internal/Claude/a.m4a" }]).ok, false, "out is required");
  assert.equal(K.check([{ op: "transcribe", from: "/internal/Claude/a.m4a", out: "local:PC/x" }]).ok, false);
  assert.match(K.check([{ op: "transcribe", from: "/internal/Claude/a.m4a", out: "Claude/x" }, { op: "rename", title: "x" }]).err, /transcribe is the only command/);
  assert.equal(K.check([{ op: "export", fmt: "srt", out: "Claude/x" }]).ok, true);
  assert.deepEqual(K.NEW_OPS, { create: 1, transcribe: 1 }, "the Assistant's normEdit makes transcribe designs new");
  // every op and field is named for the model
  ["subtitles:", "transcribe:", "begin", "end", "model", "lang", "clear", "srt", "vtt", "json"].forEach((w) => assert.ok(K.GUIDE.indexOf(w) >= 0, w));
});

test("what subtitles listens to: the picked clips' sound between begin and end", () => {
  const p = project().projects.p1;
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles" }]).steps[0]), { from: 0, to: 60, only: null });
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles", row: "voice" }]).steps[0]), { from: 10, to: 40, only: { a1: 1 } });
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles", row: "voice", begin: 15, end: 33 }]).steps[0]), { from: 15, to: 33, only: { a1: 1 } });
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles", begin: 50 }]).steps[0]), { from: 50, to: 60, only: null });
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles", row: "text" }]).steps[0]), { err: "nosound" }, "titles have no sound");
  assert.deepEqual(K.speechRange(p, K.check([{ op: "subtitles", begin: 70 }]).steps[0]), { err: "nosound" });
  // the job changes nothing by itself: Montage writes the titles when the speech is heard
  const w = K.work(p);
  assert.equal(K.apply(w, K.check([{ op: "subtitles" }]).steps[0], { notes: [] }), 0);
  const data = { docs: [{ id: "p1", name: p.name, store: p }] };
  let pv = K.preview(data, ["p1"], K.check([{ op: "subtitles", row: "voice" }]).steps);
  assert.equal(pv.d, 1);
  assert.match(pv.notes[0], /subtitles from 10 s to 40 s/);
  pv = K.preview(data, [], K.check([{ op: "transcribe", from: "/internal/Claude/a.m4a", out: "Claude/x" }]).steps);
  assert.equal(pv.files, 3);
});

test("the relay's transcribe is edit_in_app's Montage transcribe, checked first", () => {
  const t = R.TOOLS.find((x) => x.name === "transcribe");
  assert.ok(t, "a gate tool");
  assert.deepEqual(t.inputSchema.required, ["path"]);
  assert.deepEqual(Object.keys(t.inputSchema.properties).sort(), ["begin", "end", "lang", "model", "out", "path"]);
  assert.equal(t.annotations.readOnlyHint, false);
  assert.match(t.description, /\.srt.*\.vtt.*\.transcript\.json/);
  assert.match(t.description, /Nothing is uploaded anywhere/);
  assert.ok(R.NEW_TOOLS.indexOf("transcribe") >= 0);
  assert.deepEqual(R.aiCall({ name: "transcribe", arguments: { path: "/internal/Claude/Γλαρόλυκοι/ομιλία.m4a", model: "small", lang: "el", begin: 60, end: 80, out: "Claude/Γλαρόλυκοι/reel" } }),
    { name: "edit_in_app", arguments: { app: "montage", designs: "new", steps: [{ op: "transcribe", from: "/internal/Claude/Γλαρόλυκοι/ομιλία.m4a", out: "Claude/Γλαρόλυκοι/reel", model: "small", lang: "el", begin: 60, end: 80 }] } });
  assert.deepEqual(R.aiCall({ name: "transcribe", arguments: { path: "/internal/Claude/v/talk.mp4" } }).arguments.steps[0], { op: "transcribe", from: "/internal/Claude/v/talk.mp4", out: "/internal/Claude/v" });
  [{ path: "/internal/Claude/a.txt" }, { path: "Claude/a.m4a" }, { path: "/internal/Claude/../a.m4a" }, { path: "/internal/a.m4a", model: "large" },
   { path: "/internal/a.m4a", lang: "fr" }, { path: "/internal/a.m4a", begin: -1 }, { path: "/internal/a.m4a", begin: 9, end: 3 }, { path: "/internal/a.m4a", out: "local:PC/x" }, { path: "/internal/a.m4a", out: "../x" }]
    .forEach((a) => assert.match(R.aiCall({ name: "transcribe", arguments: a }).err, /Nothing was started/, JSON.stringify(a)));
  // what the relay builds, the device accepts
  const step = R.aiCall({ name: "transcribe", arguments: { path: "/internal/Claude/a.wav", begin: 1, end: 9, out: "Claude/x" } }).arguments.steps;
  assert.equal(K.check(step).ok, true);
  // Studio's aliases are unchanged
  assert.equal(R.aiCall({ name: "studio_stems", arguments: { path: "/internal/a.wav" } }).arguments.app, "studio");
  // a queued job waits for an orOS that knows the ops
  assert.equal(R.minVer("edit_in_app", { app: "montage", steps: [{ op: "subtitles" }] }), R.MT_ASR_MV);
  assert.equal(R.minVer("edit_in_app", { app: "montage", steps: [{ op: "transcribe" }] }), R.MT_ASR_MV);
  assert.equal(R.minVer("edit_in_app", { app: "montage", steps: [{ op: "export", fmt: "vtt" }] }), R.MT_ASR_MV);
  assert.equal(R.minVer("edit_in_app", { app: "montage", steps: [{ op: "export", fmt: "video" }] }), 0);
});

test("Montage: reads only Claude's folders, shows progress and Cancel, Undo takes the subtitles or files away", () => {
  const js = read("montage/montage.js"), as = read("montage/assist.js"), ex = read("montage/export.js"), ast = read("assistant/assistant.js");
  assert.match(js, /if \(why\) throw asrErr\(why === "outside" \? "outside" : "notAllowed"\);   \/\/ only a file of Claude's folders/, "the gate's readOk first");
  assert.match(js, /speech: function \(o\) \{ return asrRun\(o, ""\); \},/);
  assert.match(js, /if \(asrJob \|\| exportBusyNow\) return Promise\.reject\(asrErr\("busy"\)\);/, "one job at a time");
  assert.match(js, /navigator\.wakeLock\.request\("screen"\)/);
  assert.match(js, /busy\(head \+ t\(key, \{ p: Math\.round\(q \* 100\) \}\), q, cancel\)/, "progress with Cancel");
  assert.match(js, /if \(what === "srt" \|\| what === "vtt" \|\| what === "json"\) return Promise\.resolve\(window\.MontageAssistHost\.subsFile\(what\)\);/);
  assert.match(js, /var PIECE_SEC = 600, PIECE_OVER = 30/);
  assert.match(js, /var pc = C\.speechPiece\(spans, start, last, b, PIECE_SEC\)/);
  assert.match(ex, /var SPEECH_MAX_SEC = 30 \* 60, LONG_MAX_SEC = 3 \* 3600;/);
  assert.match(ex, /if \(opts\.only\) sound = sound\.filter/);
  assert.match(ex, /for \(var w0 = from; w0 < from \+ length - 1e-6; w0 \+= WIN\)/, "the mix starts at from");
  assert.match(as, /if \(chk\.ok && chk\.steps\[0\]\.op === "transcribe"\) \{/);
  assert.match(as, /subsJob\(key, chk\.steps\[0\], ids\[0\]\);/);
  assert.match(as, /var rec = \{ tok: newTok\(\), at: Date\.now\(\), projects: \[\{ id: id, before: before \}\] \};/, "subtitles: one Undo back to the project as it was");
  assert.match(as, /var rec = \{ tok: newTok\(\), at: Date\.now\(\), projects: \[\], files: ex\.saved\.slice\(0, 10\) \};/, "transcribe: Undo removes the saved files");
  assert.match(as, /if \(rec\.files && rec\.files\.length && !rec\.projects\.length && H\.rm\) H\.rm\(rec\.files\);/);
  assert.match(ast, /var longer = p\.app === "montage" && p\.steps\.some\(function \(x\) \{ return x\.op === "subtitles" \|\| x\.op === "transcribe" \|\| x\.op === "silences"; \}\);/);
  assert.match(ast, /\}, longer \? 14400000 : long \? 1800000 : 120000\);/, "a job of hours is waited for");
  assert.match(ast, /j\.state === "running" \|\| now - \(j\.ended \|\| 0\) < 3600000/, "change_history lists a long job while it runs");
  // strings
  const de = read("i18n/de/montage.js"), dea = read("i18n/de/assistant.js");
  ["asr.file", "as.files"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  ["ed.op.subtitles", "ed.op.transcribe", "ed.f.model", "ed.v.model.small", "ed.v.lang.de", "ed.v.fmt.srt", "ed.v.fmt.vtt", "ed.f.clear.montage"].forEach((k) => {
    assert.equal(ast.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(dea.includes('"' + k + '":'), k + " DE");
  });
  // help in EN, EL, DE
  assert.match(read("montage/help.en.txt"), /`\.transcript\.json`/);
  assert.match(read("montage/help.el.txt"), /`\.transcript\.json`/);
  assert.match(read("i18n/de/help/montage.txt"), /`\.transcript\.json`/);
  assert.match(read("montage/help.en.txt"), /listens to the first 3 hours of a project, ten minutes at a time/);
});
