// BYHAND-1 (ΑΥΤ-4, Chris 2026-12-21: "with no AI the user must be able to
// do everything by hand"). byhand.json names, for every tool of the
// Assistant and of orOS Gate, the app and the button that does the same
// work. A tool added on either side fails here until it has its button
// (or, for a tool about Claude or the Gate itself, a written reason).
// OROS_BIBLE.md BYHAND-1.
// Run: node --test tests/
const test = require("node:test");
test.before(async () => { (await import("../relay/gate.js")).GATE_LIMITS.liveMs = 0; });
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
global.window = global.window || {};
const C = require("../assistant/core.js");
const ROOT = path.join(__dirname, "..");
const B = JSON.parse(fs.readFileSync(path.join(ROOT, "byhand.json"), "utf8"));
const APPS = JSON.parse(fs.readFileSync(path.join(ROOT, "apps.json"), "utf8")).apps.map((a) => a.id);
const LANGS = ["en", "el", "de"];
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

// Every Assistant tool (all options on), as tests/gate-parity.test.js.
function assistantTools() {
  return C.toolsFor({ data: 1, summary: 1, entries: 1, openFile: 1, rebuild: 1, house: 1, epub: 1, changes: 1, creates: ["todo"], links: 1,
                      partnerLinks: 1, actions: ["timer"], history: 1, edits: { writer: 1 }, recipes: ["layout"], newsletter: 1,
                      cover: 1, rules: 1, web: 1, lines: ["budget", "invoices", "stock", "publish"], kbCols: 1, pubLink: 1, budget: 1, bankNow: 1, invRecord: 1, invReceived: 1, stockGate: 1, nlGroups: 1, files: "write", fonts: 1, mockup: 1, music: 1, shop: "write", github: 1, printful: 1, mailerlite: 1, buffer: 1, siteBridge: [{ name: "site_info", description: "x", schema: {} }], calc: 1, check: 1, mail: 1 });
}
function allTools() {
  return Array.from(new Set(assistantTools().map((t) => t.name).concat(R.TOOLS.map((t) => t.name), C.GATE_TOOLS))).sort();
}
// Only these are about Claude or the Gate itself (no work to do by hand).
const META = ["claude_folders_request", "gate_call", "gate_tools", "oros_update"];
// Only these work on the user's own account at another service.
const OUTSIDE = ["buffer", "github_read", "printful_read", "read_page", "site_bridge", "web_search"];

function texts(o, what) {
  LANGS.forEach((l) => {
    assert.ok(o && typeof o[l] === "string" && o[l].trim().length > 2, what + " " + l);
    assert.ok(!/[<>]/.test(o[l]), what + " " + l + ": plain text");
  });
  assert.ok(/[α-ωά-ώ]/i.test(o.el), what + ": the Greek text is Greek");
}

test("byhand.json: every tool of the Assistant and of the Gate has a way by hand", () => {
  assert.equal(B.version, 1);
  const have = Object.keys(B.tools).sort(), want = allTools();
  const missing = want.filter((n) => have.indexOf(n) < 0);
  assert.deepEqual(missing, [], "tools without a button in byhand.json: build the button, then name it there");
  const stale = have.filter((n) => want.indexOf(n) < 0);
  assert.deepEqual(stale, [], "byhand.json names tools that no longer exist");
});

test("byhand.json: each entry names an app and its button, or why not", () => {
  Object.keys(B.tools).forEach((n) => {
    const e = B.tools[n];
    const kinds = ["app", "meta", "outside"].filter((k) => e[k] !== undefined);
    assert.equal(kinds.length, 1, n + ": one of app, meta, outside");
    if (e.app !== undefined) { assert.ok(APPS.includes(e.app), n + ": app " + e.app); texts(e.how, n); }
    if (e.meta !== undefined) { assert.ok(META.includes(n), n + ": only a tool about Claude or the Gate itself is meta"); texts(e.meta, n); }
    if (e.outside !== undefined) {
      assert.ok(OUTSIDE.includes(n), n + ": only a tool on the user's account at another service may point outside orOS");
      assert.match(e.outside, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/, n + " outside");
      texts(e.how, n);
    }
  });
  META.concat(OUTSIDE).forEach((n) => assert.ok(B.tools[n], n + " is listed"));
});
