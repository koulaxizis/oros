// Wave D (speed): LAZY-S7 shell modules in the late bundle and
// STUDIO-LAZY parts of Studio loaded on first use.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const P = require("../.github/scripts/preload.js");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function lateOf(html) {
  return [...html.matchAll(/<template data-oros-late>([\s\S]*?)<\/template>/g)]
    .flatMap((t) => [...t[1].matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]));
}

test("LAZY-S7: pet, seasonal, clipboard history and Now playing are late, not at start-up", () => {
  const page = read("index.html");
  const early = P.scriptsOf(page).map((s) => s.split("?")[0]);
  const late = lateOf(page);
  for (const f of ["pet.js", "seasonal.js", "cliphist.js", "nowplaying.js"]) {
    assert.ok(late.includes(f), f + " is in the late bundle");
    assert.ok(!early.includes(f), f + " is not a start-up script");
  }
  // Now playing comes before the Music and Podcasts hosts that call it
  assert.ok(late.indexOf("nowplaying.js") < late.indexOf("music/host.js"));
  assert.ok(late.indexOf("nowplaying.js") < late.indexOf("podcasts/host.js"));
  // the on-screen keyboard stays: the lock screen may need it at once
  assert.ok(early.includes("osk.js"));
});

test("LAZY-S7: the shell attaches them when the bundle is in, once", () => {
  const shell = read("shell.js");
  assert.match(shell, /if \(!SOLO\) lateWhen\(function \(\) \{\n\s*if \(!window\.orosSeasonal\) return;\n\s*window\.orosSeasonal\.attach\(/);
  assert.match(shell, /if \(!window\.orosClip \|\| clipAttached\) return;\n\s*clipAttached = true;/);
  assert.match(shell, /appFrames\(\)\.forEach\(window\.orosClip\.wire\);\n\s*\}\);/);
  // every other use is guarded (a missing module is skipped)
  for (const line of shell.split("\n").filter((l) => /window\.(orosClip|orosSeasonal|orosPet|orosNowPlaying)\b/.test(l))) {
    const ok = /(if \(|!!\(|\? |&& |\|\| )?window\.(orosClip|orosSeasonal|orosPet|orosNowPlaying)( &&| \?|\) |;|\)\) return)/.test(line) ||
      /^\s*window\.(orosClip|orosSeasonal)\.(attach|onChange)\(/.test(line) || /appFrames\(\)\.forEach\(window\.orosClip\.wire\)/.test(line) ||
      /^\s*\/\//.test(line) || /if \(!window\.\w+( \|\||\))/.test(line) || /window\.orosPet\.(isEnabled\(\)\)|toggle\(\);)/.test(line);
    assert.ok(ok, line.trim());
  }
  // seasonal.js and cliphist.js keep their own once-only attach
  assert.match(read("seasonal.js"), /function attach\(h\) \{\n\s*if \(host \|\| !h \|\| !h\.desktop\) return;/);
  assert.match(read("cliphist.js"), /function attach\(h\) \{\n\s*if \(host\) return;/);
  assert.match(read("cliphist.js"), /if \(!frame \|\| frame\.__orosClipWired\) return;/);
});

test("STUDIO-LAZY: Studio Remote and the podcast publisher load on first use", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), sw = read("sw.js");
  for (const f of ["remote.js", "../qr/qr-encode.js", "podcastui.js", "ghpages.js"]) {
    assert.ok(!html.includes('src="' + f), f + " is not a start-up script");
  }
  for (const f of ["studio/remote.js", "qr/qr-encode.js", "studio/podcastui.js", "studio/ghpages.js"])
    assert.ok(sw.includes('"' + f + '"'), f + " stays precached (works offline)");
  assert.ok(html.includes('src="podcast.js'), "podcast.js stays: the timeline draws chapter marks with it");
  assert.match(js, /var POD_FILES = \["ghpages\.js", "podcastui\.js"\];/);
  assert.match(js, /function lateLoad\(files\) \{/);
  assert.match(js, /s\.async = false;/);
  assert.match(js, /lateP\[key\]\.catch\(function \(\) \{ delete lateP\[key\]; \}\);/, "a failed load can be tried again");
  // the three buttons that open Remote, and a scanned QR code, load it
  assert.match(js, /var ids = \["remote-ind", "more-remote", "more-join"\];/);
  assert.match(js, /e\.stopImmediatePropagation\(\); go\(x\);/);
  assert.match(js, /\/\^#studio-remote=\[0-9\]\{6\}\$\/\.test\(h\)/);
  assert.match(js, /remoteLazy\(\);      \/\/ STUDIO-LAZY/);
  assert.match(js, /remoteReady\(\)\.then\(function \(R\) \{ R\.app\(\); \}/, "the remote page still opens its console");
  // export and the M key load the podcast publisher
  assert.match(js, /\$\("export-pod"\)\.addEventListener\("click", function \(\) \{ hideDlg\("export-dlg"\); podSoon\(function \(P\) \{ P\.open\(\); \}\); \}\);/);
  assert.match(js, /\{ id: "marker"[^\n]*podSoon\(function \(P\) \{ P\.addMarkerHere\(\); \}\)/);
  // every Remote use is guarded
  for (const m of js.matchAll(/\bRemote\.(\w+)\(/g)) assert.ok(["changed", "wire", "app"].includes(m[1]), m[0]);
  for (const m of js.matchAll(/[^\n]*\bRemote\.changed\(\)[^\n]*/g)) assert.ok(/if \(!?\w*\s*&?&?\s*Remote\)|Remote &&|if \(!playing && Remote\)|seek\(sec\); Remote\.changed/.test(m[0]), m[0]);
  // the failure toast in English and Greek
  assert.equal((js.match(/"toast\.lateFail":/g) || []).length, 2);
});
