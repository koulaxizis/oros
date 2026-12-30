// HELPER-1: who helps with the owner's data (Settings › Connected
// services): "both", "assistant" (orOS Gate off on every device) or
// "claude" (the Assistant leaves the menu and its ways in open Claude).
// Synced as slice "aihelper" (localStorage "oros-ai-helper" { v, m }).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const G = require(path.join(ROOT, "gate/gate.js"));
const C = require(path.join(ROOT, "settings/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("helper: anything unknown or missing is both", () => {
  assert.deepEqual(G.helperClean(null), { v: "both", m: 0 });
  assert.deepEqual(G.helperClean({ v: "gemini", m: 5 }), { v: "both", m: 5 });
  assert.deepEqual(G.helperClean({ v: "claude", m: -1 }), { v: "claude", m: 0 });
  assert.deepEqual(G.helperClean({ v: "assistant", m: "7" }), { v: "assistant", m: 0 });
  assert.deepEqual(G.HELPERS, ["both", "assistant", "claude", "first"]);
  assert.deepEqual(G.helperClean({ v: "first", m: 3 }), { v: "first", m: 3 });
  assert.deepEqual(C.HELPER_OPTS.slice().sort(), G.HELPERS.slice().sort());
  assert.equal(C.HELPER_OPTS[1], "first");   // shown next to Both
});

test("helper: the later choice wins, ties agree on every device", () => {
  const a = { v: "assistant", m: 10 }, b = { v: "claude", m: 20 };
  assert.deepEqual(G.helperMerge(a, b), b);
  assert.deepEqual(G.helperMerge(b, a), b);
  const x = { v: "both", m: 30 }, y = { v: "assistant", m: 30 };
  assert.deepEqual(G.helperMerge(x, y), G.helperMerge(y, x));
  assert.deepEqual(G.helperMerge(null, { v: "claude", m: 1 }), { v: "claude", m: 1 });
});

test("helper: Assistant only keeps orOS Gate off and refuses to turn it on", () => {
  const src = read("gate/gate.js");
  assert.match(src, /registerSlice\("aihelper"/);
  assert.match(src, /enable: function \(\) \{\n\s+var p = pref\(\);\n\s+if \(helperRead\(\)\.v === "assistant"\) return helperOff\(\);/);
  assert.match(src, /if \(helperRead\(\)\.v === "assistant"\) return helperOff\(\);\n\s+if \(!\/\^\[ABCDEFGHJKMNPQRSTUVWXYZ23456789\]\{8\}\$\/\.test\(jc\)\)/);   // join
  assert.match(src, /if \(helperRead\(\)\.v === "assistant"\) return Promise\.resolve\(false\);   \/\/ HELPER-1/);  // sit
  assert.match(src, /function connect\(\) \{[\s\S]{0,200}helperRead\(\)\.v === "assistant"\) \{ helperApply\(\); return; \}/);
  assert.match(src, /function helperApply\(\) \{[\s\S]{0,200}api\.disable\(\)/);
  assert.match(src, /tr\("gate\.ask\.helper"\)/);
});

test("helper: Claude only sends every way into the Assistant to Claude", () => {
  const sh = read("shell.js");
  assert.match(sh, /window\.__orosOpenAt = function \(appId, target\) \{[\s\S]{0,400}appId === "assistant" && \(aiHelper\(\) === "claude"/);
  assert.match(sh, /function openApp\(app, at\) \{[\s\S]{0,1200}app\.id === "assistant" && aiHelper\(\) === "claude"\) \{ claudeInstead\(""\); return; \}/);
  assert.match(sh, /function openAssistant\(q\) \{\n(?:\s+if \(noaiOn\(\)\) return;[^\n]*\n)?\s+if \(!hasApp\("assistant"\)\) return;\n\s+if \(claudeAsks\(\)\) \{ claudeInstead\(q\); return; \}/);
  assert.match(sh, /if \(claudeOnly && app\.id === "assistant"\) return;/);
  // A question goes to the clipboard, never into claude.ai's address.
  const fn = /function claudeInstead\(q\) \{[\s\S]*?\n  \}/.exec(sh)[0];
  assert.match(fn, /clipboard\.writeText\(text\)/);
  assert.match(fn, /window\.open\(claudeUrl\(navigator\.userAgent\), "_blank", "noopener"\)/);
  assert.doesNotMatch(fn, /\?q=|encodeURIComponent/);
  assert.match(fn, /"oros-claude", \{ detail: "open" \}/);
  assert.match(read("quickmenu.js"), /if \(helperAsksClaude\(\) && \(askQ !== null \|\| !target \|\| H\.mode\(\) === "claude"\)\) \{\n\s+H\.claude\(/);
});

// HELPER-3 (Chris 2026-12-27): Claude is the main tool, the Assistant
// (Claude API) is opened only on purpose.
test("helper: Claude first sends every ask to Claude and keeps the Assistant", () => {
  const sh = read("shell.js");
  assert.match(sh, /function claudeAsks\(\) \{ var v = aiHelper\(\); return v === "claude" \|\| v === "first"; \}/);
  assert.match(sh, /o\.v === "assistant" \|\| o\.v === "claude" \|\| o\.v === "first"/);
  // An app's ask goes to Claude; a chat, the brief or a plain open stays with the Assistant.
  assert.match(sh, /appId === "assistant" && \(aiHelper\(\) === "claude" \|\| \(askQ !== null && aiHelper\(\) === "first"\)\)/);
  // The menu and openApp hide or replace the Assistant only for "claude".
  assert.match(sh, /var claudeOnly = aiHelper\(\) === "claude";/);
  assert.match(sh, /app\.id === "assistant" && aiHelper\(\) === "claude"\) \{ claudeInstead\(""\); return; \}/);
  assert.match(sh, /window\.t\(claudeAsks\(\) \? "search\.askClaude" : "search\.ask"\)/);
  assert.match(sh, /window\.orosQuick && !claudeAsks\(\)\) window\.orosQuick\.mini\(\); else openAssistant\(\);/);
  assert.match(sh, /window\.orosAiHelper = \{ mode: aiHelper, asks: claudeAsks, claude: claudeInstead \};/);
  const qm = read("quickmenu.js");
  assert.match(qm, /function aiClaude\(\) \{ return aiGet\(\)\.who === "claude" \|\| helperAsksClaude\(\); \}/);
  assert.match(qm, /if \(typeof H\.asks === "function"\) return !!H\.asks\(\);/);
});

test("helper: on Android Claude opens in the Claude app, claude.ai without it", () => {
  const sh = read("shell.js");
  const fn = /function claudeUrl\(ua\) \{[\s\S]*?\n  \}\n  var CLAUDE_INTENT = "[^"]+";/.exec(sh)[0];
  const claudeUrl = new Function(fn + "\nreturn claudeUrl;")();
  const andr = claudeUrl("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36");
  assert.match(andr, /^intent:\/\/claude\.ai\/new#Intent;scheme=https;package=com\.anthropic\.claude;/);
  assert.equal(decodeURIComponent(/S\.browser_fallback_url=([^;]+);/.exec(andr)[1]), "https://claude.ai/new");
  assert.match(andr, /;end$/);
  assert.equal(claudeUrl("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131"), "https://claude.ai/new");
  assert.equal(claudeUrl("Mozilla/5.0 (X11; Linux x86_64) Chrome/131"), "https://claude.ai/new");
  assert.equal(claudeUrl(undefined), "https://claude.ai/new");
});

test("helper: strings in EN, EL and DE", () => {
  const tr = read("translations.js");
  ["hp.title", "hp.hint", "hp.both", "hp.assistant", "hp.claude", "hp.now.both", "hp.now.assistant", "hp.now.claude",
   "hp.first", "hp.now.first", "hp.sure", "hp.sure.yes", "hp.sure.no", "gt.helper", "w.helper"].forEach((k) => {
    assert.ok(C.t("en", k) !== k, "en " + k);
    assert.ok(C.t("el", k) !== k, "el " + k);
  });
  ["gate.ask.helper", "search.askClaude", "helper.copied"].forEach((k) => {
    assert.equal(tr.split('"' + k + '":').length - 1, 2, "translations " + k);
  });
  assert.ok(C.findItem("helper"));
});
