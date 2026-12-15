// STUDIO-TH TH-1: the score check (studio/theory.js) and the Studio
// command `review`, plus the check after `compose` and `part`.
// Run: node --test tests/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const TH = require(path.join(ROOT, "studio/theory.js"));
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));

const part = (id, name, inst, notes) => ({ id, name, inst, notes });
const ids = (r, k) => r.findings.filter((f) => f.id === k);

test("clashes: a held minor 2nd or 9th between parts; on the downbeat it is exposed", () => {
  const keys = part("k", "Keys", "epiano", [[60, 0, 4, 90], [64, 0, 4, 90], [67, 0, 4, 90]]);
  const r = TH.check({ parts: [keys, part("m", "Lead", "lead", [[61, 0, 2, 90], [73, 2, 2, 90]])] });
  const c = ids(r, "C");
  assert.equal(c.length, 2);
  assert.equal(c[0].sev, "clash"); assert.ok(c[0].exposed); assert.equal(c[0].iv, "m2"); assert.equal(c[0].bar, 1);
  assert.equal(c[1].sev, "warn"); assert.equal(c[1].iv, "m9"); assert.equal(c[1].beat, 3);
  // short notes passing by do not count
  const s = TH.check({ parts: [keys, part("m", "Lead", "lead", [[61, 0.5, 0.25, 90], [62, 0.75, 0.25, 90]])] });
  assert.equal(ids(s, "C").length, 0);
  // a major 7th is not a clash
  assert.equal(ids(TH.check({ parts: [keys, part("m", "Lead", "lead", [[71, 0, 4, 90]])] }), "C").length, 0);
  // drums never clash
  assert.equal(ids(TH.check({ parts: [keys, part("d", "Drums", "drums", [[61, 0, 4, 90]])] }), "C").length, 0);
});

test("parallels: 5ths between two lines are found, a line doubled at the octave is left out", () => {
  const a = part("a", "Violin", "strings", [[72, 0, 1], [74, 1, 1], [76, 2, 1], [77, 3, 1]]);
  const b = part("b", "Viola", "strings", [[65, 0, 1], [67, 1, 1], [69, 2, 1], [70, 3, 1]]);
  const r = TH.check({ parts: [a, b], chords: [] });
  assert.equal(ids(r, "P").length, 3);
  assert.equal(ids(r, "P")[0].kind, "5");
  const o = TH.check({ parts: [a, part("c", "Cello", "strings", [[60, 0, 1], [62, 1, 1], [64, 2, 1], [65, 3, 1]])], chords: [] });
  assert.equal(ids(o, "P").length, 0);
  assert.ok(o.doubled >= 1, "counted as a doubled line");
  // contrary motion is fine
  const c = TH.check({ parts: [a, part("d", "Bass", "bass", [[48, 0, 1], [43, 1, 1], [41, 2, 1], [38, 3, 1]])], chords: [] });
  assert.equal(ids(c, "P").length, 0);
});

test("notes outside the chord: embellishments pass, an unresolved one is asked about", () => {
  const C = [{ beat: 0, len: 4, root: 0, q: "maj" }, { beat: 4, len: 4, root: 7, q: "maj" }];
  // C D E: D is a passing note on beat 2
  assert.equal(ids(TH.check({ parts: [part("m", "Melody", "lead", [[60, 0, 1], [62, 1, 1], [64, 2, 2]])], chords: C }), "N").length, 0);
  // E F C5: F, on the beat and long, goes on with a leap the same way → asked
  const r = TH.check({ parts: [part("m", "Melody", "lead", [[64, 0, 1], [65, 1, 2], [72, 3, 1]])], chords: C });
  const n = ids(r, "N");
  assert.equal(n.length, 1, JSON.stringify(n)); assert.equal(n[0].note, "F4"); assert.equal(n[0].chord, "C"); assert.equal(n[0].left, "leap");
  // E F A3: a step up then a leap down is an escape tone
  assert.equal(ids(TH.check({ parts: [part("m", "Melody", "lead", [[64, 0, 1], [65, 1, 2], [57, 3, 1]])], chords: C }), "N").filter((f) => f.note === "F4").length, 0);
  // a short off-beat note is accepted
  assert.equal(ids(TH.check({ parts: [part("m", "Melody", "lead", [[64, 0, 1], [66, 1.5, 0.25], [55, 2, 2]])], chords: C }), "N").length, 0);
  assert.equal(TH.embellishment(0, -1, false, false), "suspension");
  assert.equal(TH.embellishment(1, -1, false, false), "neighbour");
  assert.equal(TH.embellishment(2, -1, false, false), "appoggiatura");
  assert.equal(TH.embellishment(1, -2, false, false), "escape");
  assert.equal(TH.embellishment(1, 2, false, false), null);
});

test("chords: found per bar from the parts that play chords, 7ths included", () => {
  const keys = part("k", "Keys", "epiano", [[57, 0, 4], [60, 0, 4], [64, 0, 4], [67, 0, 4], [55, 4, 4], [59, 4, 4], [62, 4, 4], [65, 4, 4]]);
  const mel = part("m", "Melody", "lead", [[76, 0, 1], [77, 1, 1], [79, 2, 2], [74, 4, 4]]);
  const r = TH.check({ parts: [keys, mel] });
  assert.deepEqual(r.chords.map(TH.chordName), ["Am7", "G7"]);
  assert.equal(TH.chordName(TH.bestChord([[60, 0, 4], [64, 0, 4], [67, 0, 4]], 0, 4)), "C", "a plain triad stays a triad");
});

test("low intervals, ranges and hygiene", () => {
  const r = TH.check({ parts: [part("p", "Pad", "strings", [[40, 0, 2], [43, 0, 2], [64, 0, 2]])] });
  const l = ids(r, "L");
  assert.equal(l.length, 1); assert.equal(l[0].iv, "m3"); assert.equal(l[0].lo, "E2"); assert.equal(l[0].limit, "C3");
  // a part's own low power chord is left out
  assert.equal(ids(TH.check({ parts: [part("g", "Guitar", "", [[40, 0, 2], [47, 0, 2]])] }), "L").length, 0);
  // ranges from the track's name, Greek too
  assert.equal(TH.kindOf({ name: "Μπουζούκι 1" }), "bouzouki");
  assert.equal(TH.kindOf({ name: "Synth", inst: "bass" }), "bass");
  const g = TH.check({ parts: [part("b", "Μπουζούκι", "lead", [[45, 0, 1], [62, 1, 1], [90, 2, 1]])] });
  assert.equal(ids(g, "R")[0].n, 2);
  const top = TH.check({ parts: [part("v", "Tenor", "lead", [[67, 0, 1], [68, 1, 1], [62, 2, 1]])] });
  assert.equal(ids(top, "Rt")[0].sev, "info");
  const h = TH.check({ parts: [part("x", "Keys", "piano", [[60, 0, 1], [60, 0, 1], [60, 0.5, 1], [62, 2, 0.001]])], bpm: 120 });
  assert.equal(ids(h, "H")[0].n, 2); assert.equal(ids(h, "Hs")[0].n, 1);
});

test("dromoi: notes outside a named dromos are information; the guess names the dromos", () => {
  const hijaz = [[62, 0, 1], [63, 1, 1], [66, 2, 1], [67, 3, 1], [69, 4, 1], [70, 5, 1], [72, 6, 1], [74, 7, 2]];
  const g = TH.check({ parts: [part("b", "Bouzouki", "lead", hijaz)], chords: [] }).guess;
  assert.deepEqual([g.k, g.d, g.fit], [2, "hijaz", 1]);
  const r = TH.check({ parts: [part("b", "Bouzouki", "lead", hijaz.concat([[65, 9, 1]]))], chords: [], dromos: { k: 2, d: "hijaz" } });
  const d = ids(r, "D");
  assert.equal(d.length, 1); assert.equal(d[0].sev, "info"); assert.equal(d[0].n, 1); assert.equal(d[0].note, "F4");
  assert.deepEqual(Object.keys(TH.DROMOI).sort(), ["hijaz", "hijazkiar", "major", "minor", "niaventi", "nikriz", "pireotikos", "rast", "sabah", "usak"]);
  assert.equal(TH.guess([part("c", "Piano", "piano", [[60, 0, 1], [62, 1, 1], [64, 2, 1], [65, 3, 1], [67, 4, 1], [69, 5, 1], [71, 6, 1], [72, 7, 2]])], { k: 0, s: "major" }).d, "major");
});

test("words: EN, EL and DE, the first lines and «and N more»", () => {
  const keys = part("k", "Keys", "epiano", [[60, 0, 4, 90], [64, 0, 4, 90], [67, 0, 4, 90]]);
  const r = TH.check({ parts: [keys, part("m", "Lead", "lead", [[61, 0, 2, 90], [73, 2, 2, 90]])] });
  assert.equal(TH.text(r.findings[0], "en"), "Bar 1, beat 1: C4 and C#4 rub (m2) between «Lead» and «Keys», on the downbeat");
  assert.equal(TH.text(r.findings[0], "el"), "Μέτρο 1, χτύπος 1: τα C4 και C#4 τρίβονται (m2) ανάμεσα σε «Lead» και «Keys», στο πρώτο χτύπο");
  assert.equal(TH.text(r.findings[0], "de"), "Takt 1, Schlag 1: C4 und C#4 reiben sich (m2) zwischen «Lead» und «Keys», auf der Eins");
  assert.deepEqual(TH.lines(r, "el", 1), [TH.text(r.findings[0], "el"), "… και " + (r.findings.length - 1) + " ακόμη"]);
  assert.match(TH.lines(r, "xx", 5)[0], /^Bar 1, beat 1: /, "an unknown language reads English");
  // every kind of finding has words in every language
  const kinds = { C: { parts: ["a", "b"] }, P: { kind: "5" }, N: { left: "step" }, L: {}, R: {}, Rt: {}, H: {}, Hs: {}, D: { dromos: "hijaz" }, R1: { id: "R", n: 1 }, H1: { id: "H", n: 1 }, D1: { id: "D", n: 1, dromos: "sabah" } };
  ["en", "el", "de"].forEach((lg) => Object.keys(kinds).forEach((k) => {
    const s = TH.text(Object.assign({ id: k, parts: ["a"], names: ["A"], bar: 1, beat: 1, n: 2, lo: "C2", hi: "E2", iv: "M3", limit: "Bb2", pct: 30, top: "A4",
      note: "F4", chord: "C", root: "D", from: "C4/F3", to: "D4/G3" }, kinds[k]), lg);
    assert.ok(!/\{\w+\}|undefined/.test(s), lg + " " + k + ": " + s);
  }));
  assert.match(TH.guessLine({ k: 2, d: "hijaz", fit: 0.96 }, "el"), /χιτζάζ στο D \(96 %\)/);
});

// ---------- the commands ----------
const PID = "ptheory01";
function song() {
  const d = S.emptyData();
  d.projects.push(S.normProject({ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [], key: { k: 0, s: "major" } }));
  d.tracks.push(S.normTrack({ id: "tkeys0001", m: 1, p: PID, name: "Keys", color: S.COLORS[0], ord: 0, inst: "epiano", fx: [] }));
  d.tracks.push(S.normTrack({ id: "tlead0001", m: 1, p: PID, name: "Lead", color: S.COLORS[1], ord: 1, inst: "lead", fx: [] }));
  // C for 2 bars at 120 bpm (a bar = 2 s); the lead holds C#4 against the keys' C4 on bar 2's downbeat
  d.clips.push(S.normClip({ id: "ckeys0001", m: 1, p: PID, t: "tkeys0001", at: 0, off: 0, len: 4, gain: 0, fi: 0, fo: 0, n: [[60, 0, 4, 90], [64, 0, 4, 90], [67, 0, 4, 90]] }));
  d.clips.push(S.normClip({ id: "clead0001", m: 1, p: PID, t: "tlead0001", at: 0, off: 0, len: 4, gain: 0, fi: 0, fo: 0, n: [[72, 0, 2, 90], [61, 2, 1, 90], [72, 3, 1, 90]] }));
  return d;
}
function run(d, steps, env) {
  const c = CMD.check(steps);
  if (!c.ok) return { err: c.err };
  const w = CMD.work(d, PID), e = Object.assign({ notes: [], now: 5 }, env || {});
  let k = 0;
  c.steps.forEach((s) => { k += CMD.apply(w, s, e); });
  return { k, notes: e.notes, w };
}

test("review: reads the song, changes nothing, answers in the user's language", () => {
  const d = song(), was = JSON.stringify(d);
  const r = run(d, [{ op: "review" }], { lang: "el" });
  assert.equal(r.k, 0, "nothing changed");
  assert.equal(JSON.stringify(d), was);
  assert.equal(r.notes[0], "Μέτρο 2, χτύπος 1: τα C4 και C#4 τρίβονται (m2) ανάμεσα σε «Lead» και «Keys», στο πρώτο χτύπο");
  assert.match(r.notes[r.notes.length - 1], /ταιριάζουν/, "the fitting scale last");
  // only bar 1: nothing to question
  assert.deepEqual(run(song(), [{ op: "review", bars: "1" }]).notes.slice(0, 1), ["The score check found nothing to question."]);
  // a dromos lists outside notes as information
  const dr = run(song(), [{ op: "review", dromos: "minor", tonic: "C" }]);
  assert.ok(dr.notes.some((x) => /«Keys»: 1 note outside natural minor on C \(information: E4\)/.test(x)), dr.notes.join("\n"));
  // one track
  assert.ok(run(song(), [{ op: "review", tracks: "Lead" }]).notes.every((x) => !/Keys/.test(x)));
});

test("review: checked before it runs", () => {
  const bad = (st, rx) => assert.match(CMD.check([st]).err || "", rx);
  bad({ op: "review", bars: "x" }, /bars must be like/);
  bad({ op: "review", dromos: "houzam" }, /not allowed/);
  bad({ op: "review", dromos: "hijaz", tonic: "H" }, /tonic is a note name/);
  bad({ op: "review", tonic: "D" }, /tonic goes with dromos/);
  assert.ok(CMD.check([{ op: "review", dromos: "rast", tonic: "Bb", all: "on" }]).ok);
  assert.match(CMD.GUIDE, /review: \(TH-1\)/);
  assert.match(CMD.GUIDE, /fix your own findings/);
});

test("part: the answer carries the new part's check against the song", () => {
  const r = run(song(), [{ op: "part", notes: "C#5:0:2, D5:2:2", inst: "strings", title: "Strings" }], { lang: "en" });
  assert.equal(r.k, 2);
  assert.ok(r.notes.some((x) => /C4 and C#5 rub \(m9\) between «Strings» and «Keys», on the downbeat/.test(x)), r.notes.join("\n"));
  assert.ok(r.notes.every((x) => !/«Lead» and «Keys»/.test(x)), "only what involves the new part");
});

test("wiring: loaded with the commands, credited, helped", () => {
  assert.match(read("studio/studio.js"), /load\("theory\.js"\)/);
  assert.match(read("assistant/assistant.js"), /"\.\.\/studio\/theory\.js", "\.\.\/studio\/commands\.js"/);
  assert.match(read("studio/assist.js"), /lang: \(typeof document !== "undefined" && document\.documentElement && document\.documentElement\.lang\) \|\| "en"/);
  assert.match(read("CREDITS.md"), /owoevan-dev\/music-skill/);
  assert.match(read("shell.js"), /k: "cr\.music-skill"/);
  ["translations.js", "i18n/de/shell.js"].forEach((f) => assert.match(read(f), /"cr\.music-skill":/));
  assert.match(read("studio/help.en.txt"), /## Score check/);
  assert.match(read("studio/help.el.txt"), /## Έλεγχος παρτιτούρας/);
});

// ---------- TH-2: the check button and the song's dromos ----------
test("TH-2: the key keeps a dromos; review and compose follow it", () => {
  assert.deepEqual(S.normKey({ k: 2, s: "minor", d: "hijaz" }), { k: 2, s: "minor", d: "hijaz" });
  assert.deepEqual(S.normKey({ k: 2, s: "minor", d: "houzam" }), { k: 2, s: "minor" }, "an unknown dromos is dropped");
  assert.deepEqual(S.DROMOI, TH.D_ORDER);
  // the project command sets it, the outline shows it
  const r = run(song(), [{ op: "project", key: "C major hijaz" }]);
  assert.deepEqual(S.find(r.w.data, "projects", PID).key, { k: 0, s: "major", d: "hijaz" });
  assert.equal(CMD.outline({ store: r.w.data, id: PID }).key, "C major hijaz");
  assert.match(CMD.check([{ op: "project", key: "C major houzam" }]).err || "", /D minor hijaz/);
  // review without a dromos uses the song's
  const d = song();
  d.projects[0] = S.normProject(Object.assign({}, d.projects[0], { key: { k: 0, s: "minor", d: "minor" } }));
  assert.ok(run(d, [{ op: "review" }]).notes.some((x) => /outside natural minor on C/.test(x)));
});

test("TH-2: Studio's Score check dialog, the menu and piano roll buttons, the dromos in the Key dialog", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  ["th-dlg", "th-title", "th-close", "th-sum", "th-list", "th-guess", "th-again", "pr-check", "key-d", "key-dfind"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  const ids = html.match(/id="[^"]+"/g) || [];
  assert.equal(ids.length, new Set(ids).size, "no id twice");
  assert.match(js, /if \(isInst\(tr\) && tr\.bus !== 1\) item\(t\("th\.btn"\), "", function \(\) \{ openCheck\(tid\); \}\);/);
  assert.match(js, /b\.addEventListener\("click", function \(\) \{ seek\(C\.secAtBeat\(map, f\.at\)\); \}\);/);
  assert.match(js, /el\("button", "th-item th-" \+ f\.sev, TH\.text\(f, lang\)\)/, "findings as text, never HTML");
  const keys = new Set((js.match(/t\("(th|tu)\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1)).filter((k) => /^th\.|Dromos|dromos/.test(k)));
  S.DROMOI.forEach((x) => keys.add("dr." + x));
  ["th.btn", "th.title", "th.again", "th.hint", "tu.dromos", "tu.dromosHint", "tu.findDromos"].forEach((k) => keys.add(k));
  keys.forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  [["studio/help.en.txt", "Score check"], ["studio/help.el.txt", "Έλεγχος παρτιτούρας"], ["i18n/de/help/studio.txt", "Partiturprüfung"]]
    .forEach(([f, h]) => { assert.match(read(f), new RegExp("^## " + h + "$", "m"), f); assert.match(read(f), /th\.|Score check…|Έλεγχος παρτιτούρας…|Partiturprüfung…/); });
});
