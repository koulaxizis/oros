// STUDIO-DAW wave ACE-1 (design Gate Claude/Κοινό/shared/studio-ace-design-2026-12-07.md,
// Chris 2026-12-14 «Ξεκίνα τα»): Studio writes ACE-Step 1.5 job folders and
// places what a runner on the computer made. ace.js is pure; the dialog,
// strings (EN/EL/DE), help and lazy loading are checked here too.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require("../studio/ace.js");

const base = { task: "lego", track: "bass", a: 4, b: 20, caption: "bass part, 96 BPM", bpm: 96, key: { k: 9, s: "minor" }, ts: 4, seed: 7 };

test("ACE-1: a lego job uses ACE-Step's own field names and the base model", () => {
  const j = A.job(base);
  assert.ok(!j.err);
  const e = j.entry;
  assert.equal(e.task_type, "lego");
  assert.equal(e.model, "base");
  assert.equal(e.instruction, "Generate the bass track based on the audio context:");
  assert.equal(e.keyscale, "A minor");
  assert.equal(e.bpm, 96);
  assert.equal(e.timesignature, "4");
  assert.equal(e.duration, 16);
  assert.equal(e.seed, 7);
  assert.equal(e.name, "lego-bass-s7");
  assert.equal(e.src_audio, "src/lego-bass-s7.wav");
  assert.equal(e.instrumental, true);
  assert.equal(e.lyrics, "");
  assert.equal(e.repainting_start, 0);
  assert.equal(e.repainting_end, -1);
  assert.equal(e.audio_format, "wav");
  assert.equal(e.thinking, true);
  assert.deepEqual(j.ctx, { task: "lego", track: "bass", at: 4, dur: 16, seed: 7 });
  ["task_type", "instruction", "caption", "lyrics", "instrumental", "vocal_language", "bpm", "keyscale", "timesignature",
    "duration", "seed", "src_audio", "repainting_start", "repainting_end", "thinking", "audio_format"].forEach((k) => assert.ok(k in e, k));
});

test("ACE-1: extract, text2music and repaint", () => {
  const x = A.job(Object.assign({}, base, { task: "extract", track: "backing_vocals", caption: "" })).entry;
  assert.equal(x.instruction, "Extract the backing vocals track from the audio:");
  assert.equal(x.model, "base");
  assert.equal(x.thinking, false);
  const t = A.job({ task: "text2music", a: 0, b: 180, caption: "laiko, bouzouki", lyrics: "στίχοι", lang: "el", seed: 1 }).entry;
  assert.equal(t.model, "turbo");
  assert.equal(t.src_audio, null);
  assert.equal(t.instrumental, false);
  assert.equal(t.vocal_language, "el");
  assert.equal(t.lyrics, "στίχοι");
  const ti = A.job({ task: "text2music", a: 0, b: 30, caption: "ambient", lm: false }).entry;
  assert.equal(ti.instrumental, true);
  assert.equal(ti.vocal_language, "unknown");
  assert.equal(ti.thinking, false);
  const r = A.job(Object.assign({}, base, { task: "repaint", track: "" })).entry;
  assert.equal(r.model, "turbo");
  assert.equal(r.src_audio, "src/repaint-s7.wav");
});

test("ACE-1: refusals", () => {
  assert.equal(A.job({}).err, "task");
  assert.equal(A.job(Object.assign({}, base, { track: "kazoo" })).err, "track");
  assert.equal(A.job(Object.assign({}, base, { b: 10 })).err, "short");
  assert.equal(A.job(Object.assign({}, base, { b: 70 })).err, "long");
  assert.ok(!A.job({ task: "text2music", a: 0, b: 240, caption: "x" }).err, "a song may be 4 minutes");
  assert.equal(A.job({ task: "text2music", a: 0, b: 241, caption: "x" }).err, "long");
  assert.equal(A.job(Object.assign({}, base, { caption: "  " })).err, "caption");
  const ctl = A.job(Object.assign({}, base, { caption: "a\u0000b\u001fc" })).entry;
  assert.equal(ctl.caption, "abc", "control characters are dropped");
});

test("ACE-1: folder files, folder name, estimate", () => {
  const j = A.job(base);
  const f = A.folderFiles({ id: "p1", name: "Γκρίνια" }, [j]);
  const job = JSON.parse(f["job.json"]), ctx = JSON.parse(f["context.json"]);
  assert.equal(job.v, 1);
  assert.equal(job.jobs[0].name, "lego-bass-s7");
  assert.deepEqual(ctx.project, { id: "p1", name: "Γκρίνια" });
  assert.equal(ctx.jobs["lego-bass-s7"].at, 4);
  assert.match(A.folderName("Γκρίνια και κακό", new Date(2026, 11, 14, 9, 5, 3)), /^γκρινια-και-κακο-20261214-090503$/);
  assert.equal(A.estimate(j.entry), 16 * 11 + 60 + 20);
  assert.equal(A.safeName("../../x"), "x");
});

test("ACE-1: results from the files alone, from report.json, failures named", () => {
  const ctx = A.readContext(JSON.stringify({ v: 1, project: { id: "p" }, jobs: {
    "lego-bass-s7": { task: "lego", track: "bass", at: 4, dur: 16, seed: 7 },
    "lego-drums-s8": { task: "lego", track: "drums", at: 4, dur: 16, seed: 8 },
    bad: { task: "nope", at: 0, dur: 1 } } }));
  assert.deepEqual(Object.keys(ctx.jobs), ["lego-bass-s7", "lego-drums-s8"]);
  assert.equal(A.readContext("{"), null);
  assert.equal(A.readContext('{"v":2,"jobs":{}}'), null);
  let r = A.results(ctx, null, ["lego-bass-s7.flac", "notes.txt"]);
  assert.deepEqual(r.map((x) => [x.name, x.ok, x.file, x.error]), [["lego-bass-s7", true, "lego-bass-s7.flac", ""], ["lego-drums-s8", false, "", "missing"]]);
  const rep = JSON.stringify({ jobs: [{ name: "lego-bass-s7", file: "out/lego-bass-s7.wav", ok: true, seed: 99 }, { name: "lego-drums-s8", ok: false, error: "out of memory" }] });
  r = A.results(ctx, rep, ["lego-bass-s7.wav", "lego-drums-s8.wav"]);
  assert.equal(r[0].file, "lego-bass-s7.wav");
  assert.equal(r[0].seed, 99);
  assert.equal(r[1].ok, false, "the report's failure wins over a stray file");
  assert.equal(r[1].error, "out of memory");
  r = A.results(ctx, "not json", ["lego-drums-s8.wav"]);
  assert.equal(r[1].ok, true, "a broken report: the files decide");
  assert.deepEqual(A.lic("lego", "backing_vocals", 3), { k: "other", by: "ACE-Step 1.5 (local)", title: "lego backing vocals · seed 3" });
});

test("ACE-1: the dialog, its wiring, lazy loading, strings and help", () => {
  const html = read("studio/index.html"), st = read("studio/studio.js"), de = read("i18n/de/studio.js");
  ["ace-dlg", "ace-close", "ace-task", "ace-track", "ace-from", "ace-to", "ace-seed", "ace-srcs", "ace-cap", "ace-lyr", "ace-lang", "ace-lm",
    "ace-est", "ace-said", "ace-save", "ace-jobs", "ace-import", "add-ace"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.ok(!/<script[^>]+ace\.js/.test(html), "ace.js is loaded lazily, never a script tag");
  assert.match(st, /lazyScript\("ace\.js", "StudioAce"\)/);
  assert.match(st, /ACE_DIR = "\/internal\/Studio\/ACE"/);
  const keys = ["ace.title", "ace.btn", "ace.hint", "ace.addHint", "ace.task", "ace.track", "ace.seed", "ace.src", "ace.cap", "ace.lyr", "ace.lang", "ace.lm",
    "ace.save", "ace.inTitle", "ace.inHint", "ace.jobs", "ace.import", "ace.load", "ace.est", "ace.noSrc", "ace.saving", "ace.saved", "ace.saveFail",
    "ace.placing", "ace.trackName", "ace.placed", "ace.none", "ace.left", "ace.badJob"]
    .concat(A.TASKS.map((k) => "ace.k." + k), A.TRACKS.map((k) => "ace.tr." + k), A.LANGS.map((k) => "ace.lang." + k),
      ["task", "track", "short", "long", "caption"].map((k) => "ace.err." + k));
  keys.forEach((k) => {
    assert.equal(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/help.en.txt"), /## Sound with AI \(ACE-Step\)/);
  assert.match(read("studio/help.el.txt"), /## Ήχος με ΤΝ \(ACE-Step\)/);
  assert.match(read("i18n/de/help/studio.txt"), /## Klang mit KI \(ACE-Step\)/);
});

// ACE-2: bridge.js runs a job through orOS Bridge 0.15.0 (a fake socket that
// answers as the bridge does: events may come before the answer to aceRun)
test("ACE-2: bridge.js sends the source in ORA1 blocks, follows progress and reads the sound back", async () => {
  const sent = [];
  let sock;
  class FakeWS {
    constructor() { sock = this; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); }, 0); }
    reply(o) { setTimeout(() => this.onmessage({ data: JSON.stringify(o) }), 0); }
    send(d) {
      if (typeof d !== "string") { sent.push(d); return; }
      const m = JSON.parse(d);
      if (m.op === "auth") return this.reply({ id: m.id, ok: true });
      if (m.op === "aceRun") {
        assert.equal(m.frames, 70000);
        assert.equal(m.channels, 2);
        this.reply({ event: "aceProgress", job: 9, stage: "start", pct: 0 });   // before the answer
        this.reply({ id: m.id, ok: true, job: 9 });
        setTimeout(() => {
          this.reply({ event: "aceProgress", job: 9, stage: "dit", pct: 50, eta_s: 30 });
          this.reply({ event: "aceProgress", job: 8, stage: "dit", pct: 99 });   // another job: not ours
          this.reply({ event: "aceDone", job: 9, frames: 3, channels: 2, meta: { seed: 4 } });
        }, 5);
        return;
      }
      if (m.op === "aceRead") {
        const b = new ArrayBuffer(20 + 2 * 3 * 4), dv = new DataView(b);
        new Uint8Array(b).set([79, 82, 65, 49]);
        dv.setUint32(4, 9, true); dv.setUint32(8, 0, true); dv.setUint32(12, 3, true); dv.setUint16(16, 2, true);
        new Float32Array(b, 20, 6).set([1, 2, 3, 4, 5, 6]);
        setTimeout(() => { this.onmessage({ data: b }); this.onmessage({ data: JSON.stringify({ id: m.id, ok: true, frames: 3, channels: 2 }) }); }, 0);
        return;
      }
      if (m.op === "aceForget") return this.reply({ id: m.id, ok: true });
    }
    close() {}
  }
  const saved = { window: global.window, WebSocket: global.WebSocket, localStorage: global.localStorage };
  global.window = global; global.WebSocket = FakeWS;
  global.localStorage = { getItem: () => "tok", setItem() {}, removeItem() {} };
  try {
    delete require.cache[require.resolve("../studio/bridge.js")];
    require("../studio/bridge.js");
    const B = global.StudioBridge;
    assert.equal(await B.connect(), "ok");
    const L = new Float32Array(70000).fill(0.25), R = new Float32Array(70000).fill(-0.5), seen = [];
    const r = await B.aceRun({ task_type: "lego" }, [L, R], (ev) => seen.push(ev.event + ":" + (ev.stage || "") + ":" + (ev.pct || 0)));
    assert.deepEqual(seen, ["aceStart::0", "aceProgress:start:0", "aceProgress:dit:50"]);
    assert.deepEqual(Array.from(r.chans[0]), [1, 2, 3]);
    assert.deepEqual(Array.from(r.chans[1]), [4, 5, 6]);
    assert.equal(r.meta.seed, 4);
    assert.equal(sent.length, 2, "65536 + 4464 frames");
    const dv = new DataView(sent[1]);
    assert.equal(String.fromCharCode(...new Uint8Array(sent[1], 0, 4)), "ORA1");
    assert.equal(dv.getUint32(4, true), 9);
    assert.equal(dv.getUint32(8, true), 65536);
    assert.equal(dv.getUint32(12, true), 4464);
    assert.equal(dv.getUint16(16, true), 2);
    assert.equal(new Float32Array(sent[1], 20, 4464)[0], 0.25);
    assert.equal(new Float32Array(sent[1], 20 + 4464 * 4, 4464)[0], -0.5);
  } finally {
    Object.assign(global, saved);
    if (saved.window === undefined) delete global.window;
    delete global.StudioBridge;
  }
});

test("ACE-2: Make it now, Stop, the bridge line and their strings", () => {
  const html = read("studio/index.html"), st = read("studio/studio.js"), de = read("i18n/de/studio.js"), br = read("studio/bridge.js");
  ["ace-run", "ace-cancel", "ace-br"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(br, /aceStatus: aceStatus, aceRun: aceRun, aceCancel: aceCancel/);
  const keys = ["ace.run", "ace.cancel", "ace.stopping", "ace.brOn", "ace.brNo", "ace.brOff", "ace.prog", "ace.eta", "ace.done"]
    .concat(["render", "start", "load", "lm", "dit", "decode"].map((k) => "ace.st." + k),
      ["cancelled", "unapproved", "noace", "nomodel", "stopped", "nostart", "full", "notinstalled", "moved", "other"].map((k) => "ace.f." + k));
  keys.forEach((k) => {
    assert.equal(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
});

// ---------- ACE-3: long selections in parts, «Another version» as a take ----------
const C = require("../studio/core.js");

test("ACE-3: a long stem job is split on bar lines, one bar of overlap, every part 10–60 s", () => {
  const bar = 2.5, bars = [];
  for (let x = 0; x < 400; x += bar) bars.push(x);
  const parts = A.split(10, 160, bars, 60);
  assert.ok(parts.length >= 3);
  assert.equal(parts[0].a, 10);
  assert.equal(parts[parts.length - 1].b, 160);
  parts.forEach((p, i) => {
    assert.ok(p.b - p.a <= 60 + 1e-6 && p.b - p.a >= A.MIN_SEC - 1e-6, "part " + i + " length");
    if (i) {
      assert.ok(bars.some((x) => Math.abs(x - p.a) < 1e-6), "part " + i + " starts on a bar line");
      assert.ok(Math.abs(parts[i - 1].b - p.a - bar) < 1e-6, "one bar of overlap");
    }
    if (i < parts.length - 1) assert.ok(bars.some((x) => Math.abs(x - p.b) < 1e-6), "part " + i + " ends on a bar line");
  });
  assert.deepEqual(A.split(0, 40, bars, 60), [{ a: 0, b: 40 }], "short: one part");
  const nb = A.split(0, 130, [], 60);
  assert.ok(nb.length >= 3 && nb.every((p) => p.b - p.a <= 60 + 1e-6));
  for (let i = 1; i < nb.length; i++) assert.ok(nb[i - 1].b - nb[i].a > 0 && nb[i - 1].b - nb[i].a <= 2 + 1e-6, "2 s overlap without bars");
});

test("ACE-3: plan names the parts, groups them and gives each its crossfade", () => {
  const bars = [];
  for (let x = 0; x < 400; x += 2.5) bars.push(x);
  const one = A.plan(base, bars);
  assert.equal(one.list.length, 1);
  assert.equal(one.list[0].entry.name, "lego-bass-s7");
  assert.ok(!("grp" in one.list[0].ctx));
  const p = A.plan(Object.assign({}, base, { a: 10, b: 160 }), bars);
  assert.ok(!p.err && p.list.length >= 3);
  p.list.forEach((j, i) => {
    assert.equal(j.entry.name, "lego-bass-s7-p" + (i + 1));
    assert.equal(j.entry.src_audio, "src/lego-bass-s7-p" + (i + 1) + ".wav");
    assert.equal(j.ctx.grp, "lego-bass-s7");
    if (i < p.list.length - 1) assert.ok(Math.abs(j.ctx.xf - 2.5) < 1e-3, "crossfade over one bar");
    else assert.equal(j.ctx.xf || 0, 0);
  });
  assert.equal(A.plan(Object.assign({}, base, { a: 0, b: 400 }), bars).err, "long");
  const t = A.plan({ task: "text2music", a: 0, b: 180, caption: "laiko", seed: 1 }, bars);
  assert.equal(t.list.length, 1, "a new song is never split");
  const back = A.readContext(JSON.stringify({ v: 1, jobs: { "x-p1": { task: "lego", track: "bass", at: 1, dur: 20, seed: 3, grp: "x", xf: 2.5 } } }));
  assert.equal(back.jobs["x-p1"].grp, "x");
  assert.equal(back.jobs["x-p1"].xf, 2.5);
});

test("ACE-3: source.ai is normalised and written only when set", () => {
  const S = (x) => Object.assign({ id: "ssource1", m: 5, p: "pproject1", name: "AI Bass", path: "/internal/Studio/audio/a-ssource1.wav", dur: 16, ch: 2 }, x || {});
  assert.ok(!("ai" in C.normSource(S())));
  const ai = C.normSource(S({ ai: { t: "lego", k: "bass", c: "warm\u0000 bass", l: "line 1\nline 2\u0007", g: "el", lm: 1, s: 7.9, a: 4, d: 16, fb: 3, tb: 2,
    src: ["ttrack01", "ttrack01", "bad", "ttrack02"], extra: 1 } })).ai;
  assert.deepEqual(ai, { t: "lego", k: "bass", c: "warm  bass", l: "line 1\nline 2 ", g: "el", lm: 1, s: 7, a: 4, d: 16, fb: 3, tb: 3, src: ["ttrack01", "ttrack02"] });
  assert.ok(!("ai" in C.normSource(S({ ai: { t: "<img>" } }))), "unknown task word dropped");
  assert.equal(C.normSource(S({ ai: { t: "lego", k: "Bass!" } })).ai.k, "");
  assert.equal(C.normSource(S({ ai: { t: "text2music", g: "x".repeat(20) } })).ai.g, "unknown");
  assert.equal(C.normSource(S({ ai: { t: "text2music" } })).ai.t, "text2music", "task names with digits");
});

test("ACE-3: Another version in the clip menu, take lanes, strings and help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  assert.match(js, /id: "aceAgain", g: "cl"/);
  assert.match(js, /function aceAgain\(/);
  assert.match(js, /C\.MAX_TAKES/, "a new take lane never goes past the take limit");
  assert.match(html, /id="ace-again"/);
  ["ace.againHint", "ace.againNone", "ace.part", "ace.parts", "ace.doneTake", "ace.f.takes", "ac.aceAgain"].forEach((k) => {
    const n = js.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/help.en.txt"), /Another version \(Sound with AI\)/);
  assert.match(read("studio/help.el.txt"), /Άλλη εκδοχή \(Ήχος με ΤΝ\)/);
  assert.match(read("i18n/de/help/studio.txt"), /Andere Version \(Klang mit KI\)/);
});

// ---------- ACE-3: the Gate / Assistant step ace ----------
const K = require("../studio/commands.js");

test("ACE-3 Gate: ace is checked, alone in its list, with the same names as ace.js", () => {
  assert.deepEqual(K.ACE_TASKS, A.TASKS);
  assert.deepEqual(K.ACE_STEMS, A.TRACKS);
  assert.deepEqual(K.ACE_LANGS, A.LANGS);
  const ok = K.check([{ op: "ace", task: "lego", stem: "bass", bars: "5-12", listen: "Guitar, 2", seed: 3 }]);
  assert.ok(ok.ok);
  assert.equal(ok.steps[0].stem, "bass");
  assert.match(K.check([{ op: "ace", task: "lego" }]).err, /needs stem/);
  assert.match(K.check([{ op: "ace", task: "extract", stem: "tuba" }]).err, /not allowed/);
  assert.match(K.check([{ op: "ace", task: "text2music", bars: "x" }]).err, /bars/);
  assert.match(K.check([{ op: "ace", task: "repaint", again: "<img>" }]).err, /clip id/);
  assert.ok(K.check([{ op: "ace", task: "repaint", again: "cabc1234" }]).ok, "again needs no stem");
  assert.match(K.check([{ op: "ace", task: "text2music", caption: "x" }, { op: "rename", title: "y" }]).err, /only command/);
  assert.equal(K.CATALOG.ace.kind, "job", "nothing is applied by commands.js: assist.js runs it");
  assert.ok(K.GUIDE.includes("ace: (ACE-3)"));
});

test("ACE-3 Gate: preview, outline ai, assist.js, Studio's host and the Assistant's card", () => {
  const C2 = require("../studio/core.js");
  let d = C2.emptyData();
  const p = { id: "pproject1", m: 1, name: "Song", bpm: 92, sig: 4, vol: 1 };
  d.projects.push(C2.normProject(p));
  d.tracks.push(C2.normTrack({ id: "ttrack01", m: 1, p: "pproject1", name: "AI Bass", ord: 1 }));
  d.sources.push(C2.normSource({ id: "ssource1", m: 1, p: "pproject1", name: "lego-bass-s7.wav", path: "/internal/Studio/audio/a.wav", dur: 16, ch: 2, ai: { t: "lego", k: "bass", s: 7, fb: 5, tb: 12 } }));
  d.clips.push(C2.normClip({ id: "cclip0001", m: 1, p: "pproject1", t: "ttrack01", s: "ssource1", at: 4, off: 0, len: 16 }));
  const o = K.outline({ id: "pproject1", store: d });
  assert.deepEqual(o.clips.find((x) => x.id === "cclip0001").ai, { task: "lego", stem: "bass", seed: 7 }, "read_in_app shows ai");
  const pv = K.preview({ docs: [{ id: "pproject1", store: d }] }, ["pproject1"], K.check([{ op: "ace", task: "lego", stem: "bass" }]).steps);
  assert.equal(pv.n, 1);
  assert.match(pv.notes[0], /ace lego bass/);
  const as = read("studio/assist.js"), js = read("studio/studio.js"), asst = read("assistant/assistant.js"), de = read("i18n/de/assistant.js");
  assert.match(as, /chk\.steps\[0\]\.op === "ace"\) \{ aceJob\(/);
  assert.match(as, /H\.ace\(st\)/);
  assert.match(js, /ace: aceGate,/);
  assert.match(js, /function aceGate\(st\)/);
  assert.match(asst, /x\.op === "ace"/, "the Assistant waits long enough for a CPU job");
  ["ed.op.ace", "ed.f.stem.studio", "ed.f.listen.studio", "ed.f.ace.seed", "ed.v.task.lego", "ed.v.stem.backing_vocals", "ed.v.language.unknown", "ed.v.planner.on"].forEach((k) => {
    assert.equal(asst.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
});

// ---------- ACE-4: the installer through orOS Bridge 0.16.0 ----------
test("ACE-4: bridge.js installs with progress, reports a failure with its code, follows one running", async () => {
  let mode = "ok";
  const asked = [];
  class FakeWS {
    constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); }, 0); }
    reply(o) { setTimeout(() => this.onmessage({ data: JSON.stringify(o) }), 0); }
    send(d) {
      const m = JSON.parse(d);
      asked.push(m.op);
      if (m.op === "auth") return this.reply({ id: m.id, ok: true });
      if (m.op === "aceCheck") return this.reply({ id: m.id, ok: true, supported: true, warnings: ["ram"], install: { state: "idle" } });
      if (m.op === "aceInstall") {
        if (mode === "busy") return this.reply({ id: m.id, ok: false, code: "busy", error: "busy" });
        this.reply({ id: m.id, ok: true });
        setTimeout(() => {
          this.reply({ event: "aceInstallProgress", step: "uv", pct: 100, done: 1, total: 1 });
          this.reply({ event: "aceInstallProgress", step: "models", pct: 40, done: 4e9, total: 1e10 });
          this.reply(mode === "ok" ? { event: "aceInstallDone" } : { event: "aceInstallError", code: "checksum", error: "not the reviewed file" });
        }, 5);
        return;
      }
      if (m.op === "aceInstallCancel" || m.op === "aceUninstall") return this.reply({ id: m.id, ok: true });
    }
    close() {}
  }
  const saved = { window: global.window, WebSocket: global.WebSocket, localStorage: global.localStorage };
  global.window = global; global.WebSocket = FakeWS;
  global.localStorage = { getItem: () => "tok", setItem() {}, removeItem() {} };
  try {
    delete require.cache[require.resolve("../studio/bridge.js")];
    require("../studio/bridge.js");
    const B = global.StudioBridge;
    assert.equal(await B.connect(), "ok");
    assert.deepEqual((await B.aceCheck()).warnings, ["ram"]);
    const seen = [];
    await B.aceInstall((ev) => seen.push(ev.step + ":" + ev.pct));
    assert.deepEqual(seen, ["uv:100", "models:40"]);
    mode = "bad";
    await assert.rejects(B.aceInstall(), (e) => e.code === "checksum" && /reviewed/.test(e.message));
    mode = "busy";
    await assert.rejects(B.aceInstall(), (e) => e.code === "busy");
    // follow: only listens, sends nothing
    const n = asked.length;
    const p = B.aceInstall(null, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(asked.length, n, "follow sends no aceInstall");
    mode = "ok";
    const p2 = B.aceInstall();
    await Promise.all([p, p2]);
    await B.aceInstallCancel();
    await B.aceUninstall();
    assert.deepEqual(asked.slice(-2), ["aceInstallCancel", "aceUninstall"]);
  } finally {
    Object.assign(global, saved);
    if (saved.window === undefined) delete global.window;
    delete global.StudioBridge;
  }
});

test("ACE-4: the install part of the dialog, its strings in three languages and the help", () => {
  const html = read("studio/index.html"), st = read("studio/studio.js"), de = read("i18n/de/studio.js"), br = read("studio/bridge.js");
  ["ace-inst", "ace-inst-say", "ace-inst-warn", "ace-inst-prog", "ace-inst-go", "ace-inst-stop", "ace-inst-rm"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(br, /aceCheck: aceCheck, aceInstall: aceInstall, aceInstallCancel: aceInstallCancel, aceUninstall: aceUninstall/);
  assert.match(st, /function aceInstUi\(B\)/);
  assert.match(st, /if \(!B \|\| ace\.job \|\| ace\.inst\) return;/, "no uninstall while a job or an install runs");
  assert.doesNotMatch(st.slice(st.indexOf("function aceInstUi("), st.indexOf("function aceInstStop(")), /innerHTML\s*=(?!\s*"";)/, "bridge text only through textContent");
  const keys = ["what", "pc", "gpu", "nogpu", "sp.gpu", "sp.apple", "sp.cpu", "w.ram", "w.disk", "unsup", "old", "have", "go", "stop", "rm", "rmSure", "rmDone", "rmFail",
    "starting", "st.uv", "st.python", "st.source", "st.packages", "st.models", "st.check", "pct", "gbOf", "done",
    "f.download", "f.checksum", "f.space", "f.packages", "f.tools", "f.files", "f.cancelled", "f.busy", "f.unsupported", "f.other"].map((k) => "ace.in." + k);
  keys.forEach((k) => {
    assert.equal(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/help.en.txt"), /`Install ACE-Step`/);
  assert.match(read("studio/help.el.txt"), /`Εγκατάσταση ACE-Step`/);
  assert.match(read("i18n/de/help/studio.txt"), /`ACE-Step installieren`/);
});

// ---------- AI-MARK-A: sound made with AI is marked in the file (EU AI Act art. 50(2)) ----------
const has = (bytes, s) => Buffer.from(bytes).includes(Buffer.from(s, "utf8"));
test("AI-MARK-A: a WAV carries the XMP in _PMX before the samples, the samples unchanged", () => {
  const L = new Float32Array([0.5, -0.25, 0]), R = new Float32Array([0, 0.25, -1]);
  const plain = C.wavBytes([L, R], 48000, 24), gen = C.wavBytes([L, R], 48000, 24, "gen"), edit = C.wavBytes([L, R], 48000, 24, "edit");
  assert.equal(has(plain, "_PMX"), false, "nothing without AI");
  const dv = new DataView(gen.buffer);
  assert.equal(Buffer.from(gen.slice(36, 40)).toString(), "_PMX");
  const k = dv.getUint32(40, true), at = 44 + k + (k & 1);
  assert.equal(dv.getUint32(4, true) + 8, gen.length, "the RIFF size counts the chunk");
  assert.equal(Buffer.from(gen.slice(at, at + 4)).toString(), "data");
  assert.deepEqual(Buffer.from(gen.slice(at + 8)), Buffer.from(plain.slice(44)), "the same samples");
  assert.ok(has(gen, "DigitalSourceType=\"http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia\""));
  assert.ok(has(edit, "compositeWithTrainedAlgorithmicMedia"));
  assert.ok(has(gen, "Made with AI (ACE-Step 1.5)"));
  // a long mix: the header with the chunk, then the parts' samples
  const head = C.wavHeader(3, 2, 48000, 24, C.wavAiChunk("edit"));
  assert.deepEqual(Buffer.concat([head, plain.subarray(44)]), Buffer.from(edit));
});

test("AI-MARK-A: which mixes hold AI sound, the source flag, the tags for FLAC, Opus and MP3", () => {
  assert.equal(C.normSource({ id: "ssource1", m: 1, p: "pproject1", path: "/internal/Studio/Audio/a.wav", aig: 1 }).aig, 1);
  assert.equal(C.normSource({ id: "ssource1", m: 1, p: "pproject1", path: "/internal/Studio/Audio/a.wav", aig: "yes" }).aig, undefined);
  const dat = { projects: [{ id: "p1" }], tracks: [], clips: [
      { id: "c1", p: "p1", t: "t1", s: "s1", at: 10, len: 5 },
      { id: "c2", p: "p1", t: "t2", s: "s2", at: 0, len: 30 },
      { id: "c3", p: "p1", t: "t3", s: "s3", at: 40, len: 5, mu: 1 }],
    sources: [{ id: "s1", p: "p1", aig: 1 }, { id: "s2", p: "p1" }, { id: "s3", p: "p1", ai: { t: "lego" } }] };
  assert.equal(C.aiInMix(dat, "p1", 0, 30), "edit");
  assert.equal(C.aiInMix(dat, "p1", 16, 30), null, "the AI clip is not in the range");
  assert.equal(C.aiInMix(dat, "p1", 35, 50), null, "a muted clip is not heard");
  assert.equal(C.aiInMix(dat, "p1", 0, 30, "t2"), null, "a stem of another track");
  assert.equal(C.aiInMix(dat, "p1", 0, 30, { t1: 1 }), "edit");
  assert.equal(C.aiTags(null), null);
  const tg = C.aiTags("edit");
  assert.deepEqual(tg.comments[0], "DIGITALSOURCETYPE=http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia");
  const FL = require("../studio/flac.js"), E = require("../studio/encode.js");
  const flac = new FL.Encoder([new Float32Array(4096), new Float32Array(4096)], 48000, 16, { title: "x", comments: tg.comments.concat(["bad key=1", "X\u0001=y"]) });
  while (!flac.step(24)) { /* encode */ }
  const fb = flac.bytes();
  assert.ok(has(fb, tg.comments[0]) && has(fb, "COMMENT=Contains parts made with AI"));
  assert.equal(has(fb, "bad key"), false, "only KEY=value comments");
  const ogg = E.oggOpus([{ data: new Uint8Array([0xf8, 0xff, 0xfe]), samples: 960 }], { total: 960, title: "x", comments: tg.comments });
  assert.ok(has(ogg, tg.comments[0]));
  const mp3 = new E.Mp3Encoder([new Float32Array(2304)], 44100, 128, { title: "x", tags: { title: "x", txxx: tg.id3.txxx, comment: tg.id3.comment } });
  while (!mp3.step(60)) { /* encode */ }
  const mb = mp3.bytes();
  assert.ok(has(mb, "DigitalSourceType") && has(mb, "compositeWithTrainedAlgorithmicMedia") && has(mb, "Contains parts made with AI"));
});

test("AI-MARK-A: Studio keeps ACE's sound marked and marks every export with it", () => {
  const st = read("studio/studio.js");
  assert.match(st, /takeBlob\(it\.chans, rate, "gen"\)/, "the stored sound itself");
  assert.match(st, /var mark = \{ aig: 1 \}/, "the source is flagged");
  assert.match(st, /var ai = C\.aiInMix\(data, proj\.id, r\.a, r\.b\), aiT = C\.aiTags\(ai\)/, "export: WAV, FLAC, MP3, Opus");
  assert.match(st, /C\.wavBytes\(chans, rate, bits, ai\)/);
  assert.match(st, /C\.wavHeader\(total, 2, rate, bits, mark\)/, "long WAV");
  assert.match(st, /C\.wavBytes\(chans, rate, prefs\.bits, C\.aiInMix\(data, proj\.id, r\.a, r\.b, id\)\)/, "stems");
  assert.match(st, /aiId3\(tagsFor\(/, "audiobook chapters");
  assert.match(read("studio/podcastui.js"), /tags = H\.aiId3\(tags, r\)/, "podcast episodes");
});
