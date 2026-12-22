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
  assert.match(bt, /if \(lf\) \{ nodes\[tr\.id\]\.fz = lf\.buf; nodes\[tr\.id\]\.fzr = lf\.fz; \}/);
  assert.equal((S.match(/if \(n\.fz && n\.fzr\) schedFrozen\(/g) || []).length, 2, "playback and export schedule the range the node carries");
  assert.match(fn("play"), /if \(liveFz\(tr\)\) fzIds\[tr\.id\] = 1;/);
  assert.match(fn("play"), /liteWatch\(true\);/);
  assert.match(fn("stopNodes"), /if \(liteW\) liteWatch\(false\);/);
});

test("LITE-1: nothing is written: no setTrack, no disk, only memory on this device", () => {
  const run = fn("liteRun") + fn("litePrepare");
  assert.ok(!/setTrack|writeBlob|put\(|save\(\)/.test(run), "the song and the disk stay as they are");
  assert.match(run, /lite\[id\] = \{ buf: buf, a: s0 \/ sr, b: L\.length \/ sr, sig: sig, sr: sr, pid: pid \};/);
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
