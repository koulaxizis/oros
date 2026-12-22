// TOOLS-1: Settings › System › Tools (settings/tools.js) is drawn from
// tools.json, loads on the first open, has every string in English,
// Greek and German, asks orOS Bridge only when the person taps, and puts
// nothing from the list or the bridge in as HTML.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const MOD = read("settings/tools.js");
const APP = read("settings/settings.js");
const C = require("../settings/core.js");

function strings() {
  const sandbox = { window: { SettingsCore: null } };
  new Function("window", "document", MOD)(sandbox.window, {});
  return sandbox.window.SettingsTools.STRINGS;
}

test("Tools is a part of System, found by search, loaded on first open", () => {
  assert.equal(C.sectionOf("tools"), "system");
  assert.ok(C.findItem("tools"));
  assert.match(APP, /system: both\(secSystem, \[\["device", secDevice\], \["tools", secTools\]\]\)/);
  assert.match(APP, /loadScript\("tools\.js"\)/);
  assert.ok(!read("settings/index.html").includes("tools.js"), "not loaded at start-up");
  ["s.tools", "tl.loading", "w.tools"].forEach((k) => assert.ok(C.STRINGS.en[k] && C.STRINGS.el[k], k));
});

test("every string in English, Greek and German", () => {
  const S = strings();
  const de = JSON.parse(/^orosPack\("de", "settings", (\{[\s\S]*\})\);\s*$/.exec(read("i18n/de/settings.js"))[1]);
  assert.deepEqual(Object.keys(S.el).sort(), Object.keys(S.en).sort());
  Object.keys(S.en).concat(["s.tools", "tl.loading", "w.tools"]).forEach((k) => assert.ok(de[k], "de " + k));
  // every key the module uses exists
  [...MOD.matchAll(/t\("(tl\.[a-z.]+)"/g)].forEach((m) => assert.ok(S.en[m[1]] || C.STRINGS.en[m[1]], m[1]));
});

test("safe: text only, the bridge only on a tap, links only https/help", () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(MOD));
  assert.match(MOD, /"tools-look", function \(\) \{ look\(ctx\); \}/);
  const draw = MOD.slice(MOD.indexOf("function draw("));
  assert.ok(!/look\(ctx\)/.test(draw.slice(0, draw.indexOf("window.SettingsTools"))), "draw never connects by itself");
  assert.match(MOD, /HTTPS_RE\.test\(x\.home/);
  assert.match(MOD, /rel = "noopener noreferrer"/);
});
