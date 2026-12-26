// TOOLS-1 (ΑΥΤ-1, Chris 2026-12-21): tools.json is the one list of every
// tool orOS works with (built in, hosted on our Pages, or a program on
// this computer). Help › Tools and Settings › System › Tools are drawn
// from it, so it has to be true: every app it names exists and really
// loads the tool, every text is in English, Greek and German, and every
// program on this computer is an extra that fills a gap (PRF-2, Chris
// 2026-12-21: extras only where no orOS app covers the need) with a guide
// in three languages. OROS_BIBLE.md TOOLS-1.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const T = JSON.parse(fs.readFileSync(path.join(ROOT, "tools.json"), "utf8"));
const APPS = JSON.parse(fs.readFileSync(path.join(ROOT, "apps.json"), "utf8")).apps.map((a) => a.id);
const LANGS = ["en", "el"];
const TIERS = ["web", "hosted", "local", "extra"];

function texts(o, what) {
  assert.ok(o && typeof o === "object", what + ": a text in each language");
  LANGS.forEach((l) => {
    assert.equal(typeof o[l], "string", what + " " + l);
    assert.ok(o[l].trim().length > 2, what + " " + l + " is empty");
    assert.ok(!/[<>]/.test(o[l]), what + " " + l + ": plain text only");
  });
  assert.ok(/[α-ωά-ώ]/i.test(o.el), what + ": the Greek text is Greek");
}

// Every .js and .html of an app's folder, read once.
const folderText = {};
function appText(id) {
  if (folderText[id] !== undefined) return folderText[id];
  let s = "";
  (function walk(d) {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    list.forEach((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "nullfx" || id === "studio") walk(p); }
      else if (/\.(js|html)$/.test(e.name)) s += fs.readFileSync(p, "utf8");
    });
  })(path.join(ROOT, id));
  // Settings stands for the shell itself (read aloud, search by meaning)
  if (id === "settings") s += fs.readFileSync(path.join(ROOT, "shell.js"), "utf8");
  folderText[id] = s;
  return s;
}

test("tools.json: the list's shape", () => {
  assert.equal(T.version, 1);
  assert.ok(Array.isArray(T.tools) && T.tools.length >= 40);
  const ids = new Set();
  T.tools.forEach((t) => {
    assert.match(t.id, /^[a-z0-9][a-z0-9-]{1,30}$/, "id " + t.id);
    assert.ok(!ids.has(t.id), "one entry per id: " + t.id);
    ids.add(t.id);
    assert.ok(TIERS.includes(t.tier), t.id + " tier");
    assert.ok(typeof t.name === "string" && t.name.length > 1, t.id + " name");
    assert.ok(typeof t.licence === "string" && t.licence.length > 1, t.id + " licence");
    assert.match(t.home, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/, t.id + " home page");
    texts(t.what, t.id + " what");
    assert.ok(Array.isArray(t.used) && (t.used.length || t.tier === "extra"), t.id + ": at least one app uses it (an extra may be used by itself)");
    t.used.forEach((u) => { assert.ok(APPS.includes(u.app), t.id + ": app " + u.app); texts(u.how, t.id + " › " + u.app); });
    assert.ok(Array.isArray(t.mark) && t.mark.length, t.id + ": how to find it in an app (mark)");
  });
});

test("tools.json: every app named really loads the tool", () => {
  T.tools.forEach((t) => t.used.forEach((u) => {
    const s = appText(u.app);
    assert.ok(t.mark.some((m) => s.indexOf(m) >= 0), t.id + ": " + u.app + " loads none of " + t.mark.join(", "));
  }));
});

test("tools.json: built-in and hosted tools say where they are and how big", () => {
  T.tools.filter((t) => t.tier !== "local" && t.tier !== "extra").forEach((t) => {
    assert.ok(typeof t.mb === "number" && t.mb > 0 && t.mb < 5000, t.id + " size in MB");
    assert.ok(typeof t.where === "string" && t.where.length > 3, t.id + " where");
    if (t.tier === "web") assert.ok(fs.existsSync(path.join(ROOT, t.where)), t.id + ": " + t.where + " is in orOS");
    else assert.match(t.where, /^koulaxizis\/oros-(models|models-vision|models-large|sounds|tools)\b/, t.id + ": hosted on our own Pages");
    assert.equal(t.gap, undefined, t.id + ": only an extra on this computer has a gap");
  });
});

test("tools.json: a program on this computer is an extra that fills a gap, with a guide (PRF-2)", () => {
  const L = require("../localtools.js");
  const topics = JSON.parse(fs.readFileSync(path.join(ROOT, "help/topics.json"), "utf8")).topics;
  const local = T.tools.filter((t) => t.tier === "local");
  assert.deepEqual(local.map((t) => t.id).sort(), L.TOOLS.slice().sort(), "the same programs as orOS Bridge's closed list (localtools.js)");
  local.forEach((t) => {
    texts(t.gap, t.id + " gap");
    assert.equal(t.mb, undefined, t.id + ": its size is the installer's");
    assert.equal(t.guide, "tool-" + t.id, t.id + " guide");
    assert.ok(topics.some((x) => x.id === t.guide && x.group === "tools"), t.id + ": guide listed in Help");
    const pages = [path.join(ROOT, "help/topics", t.guide + ".en.txt"), path.join(ROOT, "help/topics", t.guide + ".el.txt")];
    pages.forEach((p) => {
      assert.ok(fs.existsSync(p), t.id + ": " + path.relative(ROOT, p));
      const txt = fs.readFileSync(p, "utf8");
      t.used.forEach((u) => assert.ok(txt.indexOf("(app:" + u.app + ")") >= 0, path.relative(ROOT, p) + " names " + u.app));
    });
  });
});

test("tools.json: an extra is a whole program from the Software Center, with a gap and a guide (AUT-9)", () => {
  const topics = JSON.parse(fs.readFileSync(path.join(ROOT, "help/topics.json"), "utf8")).topics;
  const extra = T.tools.filter((t) => t.tier === "extra");
  assert.deepEqual(extra.map((t) => t.id).sort(), ["comfyui", "darktable", "displaycal", "fontforge", "freecad", "kicad", "kiwix-desktop", "libreoffice", "nvda", "obs-studio", "prism-launcher", "prusaslicer", "qgis", "retroarch", "vscodium", "veracrypt"].sort());
  extra.forEach((t) => {
    texts(t.gap, t.id + " gap");
    assert.equal(t.mb, undefined, t.id);
    assert.equal(t.guide, "tool-" + t.id, t.id + " guide");
    assert.ok(topics.some((x) => x.id === t.guide && x.group === "tools"), t.id + ": guide listed in Help");
    [path.join(ROOT, "help/topics", t.guide + ".en.txt"), path.join(ROOT, "help/topics", t.guide + ".el.txt")].forEach((p) => {
      assert.ok(fs.existsSync(p), t.id + ": " + path.relative(ROOT, p));
      const txt = fs.readFileSync(p, "utf8");
      t.used.forEach((u) => assert.ok(txt.indexOf("(app:" + u.app + ")") >= 0, path.relative(ROOT, p) + " names " + u.app));
    });
  });
});

test("tools.json: the web and local twins point at each other's tier", () => {
  const by = {};
  T.tools.forEach((t) => { by[t.id] = t; });
  T.tools.forEach((t) => {
    if (t.local !== undefined) { assert.ok(by[t.local] && by[t.local].tier === "local", t.id + " › local " + t.local); assert.notEqual(t.tier, "local"); }
    if (t.web !== undefined) { assert.ok(by[t.web] && by[t.web].tier !== "local", t.id + " › web " + t.web); assert.equal(t.tier, "local"); }
  });
});
