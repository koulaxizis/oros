// LITE-1 (Chris 2026-12-21, «Παραμόρφωση ήχου Studio στο Android»): a
// device that cannot keep up with the effects loses blocks and the song
// sounds distorted. Studio watches the dropouts and the chains' load while
// a song plays and offers light playback: the heaviest tracks rendered once
// on this device, in memory only, played like a frozen track. Nothing goes
// into the song or onto the disk; exports keep every chain.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = read("studio/studio.js");
const fn = (name) => { const i = S.indexOf("function " + name + "("); assert.ok(i > 0, name); return S.slice(i, S.indexOf("\n  }\n", i) + 4); };

test("LITE-1: live playback plays prepared tracks like frozen ones, exports never do", () => {
  assert.match(fn("brFx"), /if \(offline \? fzBuf\(tr\) : liveFz\(tr\)\) return \[\];/);
  const bt = fn("buildTracks");
  assert.match(bt, /if \(!offline\) return liveFz\(tr\); var b = fzBuf\(tr\); return b \? \{ buf: b, fz: tr\.fz \} : null;/);
  assert.match(bt, /if \(lf && lf\.lz\) nodes\[tr\.id\]\.lz = lf\.lz;/);
  assert.match(bt, /else if \(lf\) \{ nodes\[tr\.id\]\.fz = lf\.buf; nodes\[tr\.id\]\.fzr = lf\.fz; \}/);
  assert.match(fn("tick"), /if \(n\.lz\) schedLite\(a, n, ps, horizon, p\.sources\);/);
  assert.equal((S.match(/if \(n\.fz && n\.fzr\) schedFrozen\(/g) || []).length, 2, "playback and export schedule the range the node carries");
  assert.match(fn("play"), /if \(liveFz\(tr\)\) fzIds\[tr\.id\] = 1;/);
  assert.match(fn("play"), /liteWatch\(true\);/);
  assert.match(fn("stopNodes"), /if \(liteW\) liteWatch\(false\);/);
});

test("LITE-1: nothing is written: no setTrack, no disk, only memory on this device", () => {
  const run = fn("liteRun") + fn("litePrepare");
  assert.ok(!/setTrack|writeBlob|put\(|save\(\)/.test(run), "the song and the disk stay as they are");
  assert.match(run, /var pk = litePack\(ch\[0\], ch\[1\], sr\);/);
  assert.match(run, /lite\[id\] = \{ pc: pk\.pc, bytes: pk\.bytes,/);
  assert.match(run, /fzSig\(now\) !== sig\) return false;/, "a track changed while rendering stays live");
  assert.match(run, /liteBytes\(\) > liteCap\(\)/);
  assert.match(fn("liteBuf"), /x\.sr === actx\.sampleRate && x\.pid === proj\.id && x\.sig === fzSig\(tr\)/);
  assert.ok(!/rppOff/.test(run), "a song linked to REAPER can play light");
});

test("LITE-1: the watch counts dropouts after the first moments and asks once per song", () => {
  const tick = fn("liteTick");
  assert.match(tick, /Date\.now\(\) - w\.t0 < 1500/);
  assert.match(tick, /w\.drops >= 3 \|\| w\.hot >= 4/);
  assert.match(fn("underruns"), /fallbackFramesEvents/);
  const b = fn("liteBehind");
  assert.match(b, /if \(!proj \|\| liteAsked\[proj\.id\]\) return;/);
  assert.match(b, /if \(prefs\.lite\) \{ liteRun\(ids\); return; \}/);
  assert.match(b, /\$\("lite-msg"\)\.textContent = t\("lite\.ask"/, "app text only through textContent");
  assert.match(fn("litePick"), /!C\.freezeBlock\(trs, tr, cl\)/, "folders, sidechains and Bridge tracks stay live");
  assert.match(fn("perfHub"), /FX\.perf\(pf \|\| liteW \?/);
});

test("PHONE-1: phone mode keeps every worklet out of the live context and prepares the effects first", () => {
  assert.match(fn("audio"), /pmOn = phoneMode\(\);/);
  assert.match(fn("phoneMode"), /prefs\.pm === true \|\| \(prefs\.pm !== false && touchOnly\(\)\)/);
  const play = fn("play");
  assert.match(play, /if \(pmOn && !opts\.pm\) \{/);
  assert.match(play, /pmPrep\(need\.ids, function \(\) \{ play\(fromSec, go\); \}\);/);
  assert.match(play, /if \(!pmOn && !FX\.isReady\(a, chains\) && !fxFail\)/, "FX.ensure never runs on the live context");
  assert.match(fn("ldNode"), /if \(pmOn\) return Promise\.resolve\(null\);/, "nor the live loudness meter");
  assert.match(fn("stopNodes"), /pmJob\+\+;/, "Stop cancels a preparation that waits to play");
  const need = fn("pmNeed");
  assert.match(need, /if \(!aud\[tr\.id\] \|\| liveFz\(tr\)\) return;/);
  assert.match(need, /if \(hasFx\(proj\.fx\)\) dry\.push\(t\("f\.master"\)\);/);
  assert.ok(!/setTrack|writeBlob/.test(fn("pmPrep")), "nothing written");
  assert.match(S, /pm: p\.pm === true \|\| p\.pm === false \? p\.pm : null,/);
  assert.match(S, /lite: p\.lite === true,/);
  assert.ok(read("studio/index.html").includes('id="pm-in"'));
  ["pm.label", "pm.hint", "pm.next", "pm.busy", "pm.fail", "pm.dry"].forEach((k) => {
    assert.equal(S.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(read("i18n/de/studio.js").includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/help.en.txt"), /Phone mode:/);
  assert.match(read("studio/help.el.txt"), /Λειτουργία κινητού:/);
  assert.match(read("i18n/de/help/studio.txt"), /Handymodus:/);
});

test("LITE-1: strings in EN, EL and DE, the bar in the page, the help in three languages", () => {
  const keys = ["lite.ask", "lite.go", "lite.always", "lite.no", "lite.btn", "lite.off", "lite.busy", "lite.done", "lite.fail", "lite.mem", "lite.none", "lite.badge", "lite.liveAgain", "lite.ready", "ac.lite"];
  const de = read("i18n/de/studio.js");
  keys.forEach((k) => {
    assert.equal(S.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  const html = read("studio/index.html");
  ["lite-bar", "lite-msg", "lite-go", "lite-always", "lite-no", "pf-lite", "pf-live"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(read("studio/help.en.txt"), /Light playback/);
  assert.match(read("studio/help.el.txt"), /Ελαφρύ παίξιμο/);
  assert.match(read("i18n/de/help/studio.txt"), /Leichte Wiedergabe/);
});

// PHONE-2 (Chris's phone test 2026-12-22): the last tracks of a 38-track
// song found no memory left and played dry. Prepared sound is kept as
// 16-bit pieces without the silence, one channel when both match, and made
// into sound a few seconds at a time just before it plays.
test("PHONE-2: prepared sound is packed small and played back whole", () => {
  const sr = 1000;
  const vm = require("vm");
  const ctx = {};
  vm.runInNewContext("var LITE_GAP = 0.5, LITE_CHUNK = 2;" + fn("litePack") + fn("schedLite") + ";this.litePack = litePack; this.schedLite = schedLite;", ctx);
  const n = 10 * sr, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 1000; i < 3500; i++) { L[i] = 1.2 + 0.3 * Math.sin(i / 7); R[i] = L[i]; }        // louder than 0 dB, mono
  for (let i = 6000; i < 9000; i++) { L[i] = 0.5 + 0.2 * Math.sin(i / 5); R[i] = -L[i]; }        // stereo
  const pk = ctx.litePack(L, R, sr);
  assert.equal(pk.pc.length, 2, "the silence between is not kept");
  assert.equal(pk.pc[0].ch.length, 1, "the same in both channels: one channel");
  assert.equal(pk.pc[1].ch.length, 2);
  assert.equal(pk.bytes, (2500 * 1 + 3000 * 2) * 2);
  assert.ok(pk.bytes < n * 2 * 4 / 4, "a quarter of the float copy or less");
  // the pieces play back where they were, a few seconds at a time
  const out = new Float32Array(n), made = [];
  const a = { currentTime: 0, createBuffer: (c, len) => { const ch = []; for (let k = 0; k < c; k++) ch.push(new Float32Array(len)); return { length: len, numberOfChannels: c, getChannelData: (k) => ch[k] }; },
    createBufferSource: () => ({ connect() {}, start(when, off, dur) { made.push({ when, off, dur, buf: this.buffer }); } }) };
  const node = { id: "t1", lz: { pc: pk.pc, sr }, shift: 0, input: {} }, ps = { from: 0, to: 10, start: 0 };
  for (let h = 1; h <= 11; h++) { a.currentTime = h - 1; ctx.schedLite(a, node, ps, h, []); }
  made.forEach((m) => { const s0 = Math.round(m.when * sr); for (let i = 0; i < m.buf.length; i++) out[s0 + i] = m.buf.getChannelData(0)[i]; });
  assert.ok(made.every((m) => m.buf.length <= 2 * sr), "no piece bigger than the chunk");
  let err = 0;
  for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(out[i] - L[i]));
  assert.ok(err < 1.5 / 32767 * 1.5, "16-bit: the sound comes back within one step (" + err + ")");
  assert.equal(made.reduce((x, m) => x + m.buf.length, 0), 5500, "only the sound is scheduled, never the silence");
});

test("PHONE-2: a phone plays with a larger buffer and names what memory left dry", () => {
  assert.match(S, /latencyHint: pmOn \? "playback" : "interactive"/);
  assert.match(fn("pmPrep"), /showToast\(t\("pm\.mem", \{ list: ids\.slice\(i\)/);
  assert.match(fn("audioBytes"), /n \+= lite\[k\]\.bytes;/);
  for (const f of ["studio/studio.js", "i18n/de/studio.js"]) assert.match(read(f), /"pm\.mem": "[^"]*\{list\}/, f);
  assert.equal((S.match(/"pm\.mem": /g) || []).length, 2, "EN and EL");
});
