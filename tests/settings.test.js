// Settings app (settings/): pure helpers (core.js), the search
// provider, and the contract with the shell bridge
// (window.orosSettings in shell.js): every name the app sends must
// exist in the shell, and the app must never write storage itself.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "settings", "core.js"));
const P = require(path.join(ROOT, "settings", "search.js"));
const S = require(path.join(ROOT, "search.js"));
const APP = fs.readFileSync(path.join(ROOT, "settings", "settings.js"), "utf8");
const SHELL = fs.readFileSync(path.join(ROOT, "shell.js"), "utf8");

// The shell's bridge section only (9j … 10).
const BRIDGE = SHELL.slice(SHELL.indexOf("// ---------- 9j. Settings app bridge"),
                           SHELL.indexOf("// ---------- 10. App opening"));

test("core: strings exist in both languages", () => {
  const en = Object.keys(C.STRINGS.en).sort();
  const el = Object.keys(C.STRINGS.el).sort();
  assert.deepEqual(el, en);
  en.forEach((k) => {
    assert.ok(C.STRINGS.en[k].trim(), "empty en " + k);
    assert.ok(C.STRINGS.el[k].trim(), "empty el " + k);
  });
});

test("core: every key the app asks for is defined", () => {
  const keys = new Set();
  for (const m of APP.matchAll(/\bt\("([a-zA-Z.\-]+)"/g)) keys.add(m[1]);
  // keys built from parts in the app
  C.SECTIONS.forEach((s) => { keys.add("s." + s); keys.add("d." + s); });
  C.POSITIONS.forEach((p) => keys.add("n.pos." + p));
  C.SOUNDS.forEach((p) => keys.add("n.sound." + p));
  ["off", "daily", "weekly", "monthly"].forEach((v) => keys.add("b.auto." + v));
  ["all", "device"].forEach((v) => { keys.add("scope." + v); keys.add("scope." + v + ".title"); });
  keys.forEach((k) => {
    if (k.endsWith(".")) return;                 // a prefix, completed above
    assert.ok(k in C.STRINGS.en, "missing string " + k);
  });
});

test("core: t() falls back and fills variables", () => {
  assert.equal(C.t("el", "app"), "Ρυθμίσεις");
  assert.equal(C.t("xx", "app"), "Settings");
  assert.equal(C.t("en", "no.such.key"), "no.such.key");
  assert.equal(C.t("en", "y.interval.min", { n: 5 }), "every 5 min");
  assert.equal(C.intervalLabel("el", 0), "Ανενεργός");
  assert.equal(C.intervalLabel("el", 1), "κάθε λεπτό");
  assert.equal(C.intervalLabel("el", 15), "κάθε 15 λεπτά");
  assert.match(C.t("el", "y.pass.hint", { n: 10 }), /10 χαρακτήρες/);
});

test("core: sections and deep-link targets", () => {
  // STRUCT-6: 11 sections; the folded ones are aliases of the section that took them in
  assert.deepEqual(C.SECTIONS, ["appearance", "fonts", "accessibility", "notifications", "sync", "lock", "language", "apps", "services", "system", "screentime"]);
  assert.equal(C.sectionOf({ section: "sync" }), "sync");
  assert.equal(C.sectionOf("backup"), "sync");
  assert.equal(C.sectionOf({ section: "sensitive" }), "lock");
  assert.equal(C.sectionOf("users"), "lock");
  assert.equal(C.sectionOf("menu"), "apps");
  assert.equal(C.sectionOf("files"), "apps");
  assert.equal(C.sectionOf("solo"), "apps");
  assert.equal(C.sectionOf("device"), "system");
  assert.equal(C.partOf("sensitive"), "sensitive");
  assert.equal(C.partOf("lock"), null);
  Object.keys(C.ALIAS).forEach((k) => assert.ok(C.isSection(C.ALIAS[k]) && !C.isSection(k), k));
  C.FIND.forEach((f) => assert.ok(C.isSection(f[1]), f[0] + " lands on a section"));
  [null, undefined, {}, { section: "nope" }, { section: 3 }, "__proto__", "constructor"]
    .forEach((v) => assert.equal(C.sectionOf(v), null, String(v)));
});

test("core: where each setting applies matches the shell", () => {
  // Synced shell fields (SHELL_FIELDS) are "all devices".
  const fields = SHELL.match(/var SHELL_FIELDS = \[([^\]]+)\]/)[1];
  ["lang", "theme", "skin", "wallpaper", "syncInterval", "autoexport"].forEach((f) => {
    assert.ok(fields.includes('"' + f + '"'), f + " not in SHELL_FIELDS");
    assert.equal(C.scopeOf(f), "all", f);
  });
  ["folder", "search", "passphrase", "unknown"].forEach((f) => assert.equal(C.scopeOf(f), "device", f));
});

test("core: quiet hours keep the menu's full shape", () => {
  assert.deepEqual(C.quietValue(true, 22, 7),
    { enabled: true, quietHoursStart: 22, quietHoursEnd: 7, from: "22:00", to: "07:00" });
  assert.deepEqual(C.readQuiet(null), { enabled: false, start: 22, end: 8 });
  assert.deepEqual(C.readQuiet({ enabled: 1, quietHoursStart: 30, quietHoursEnd: 6 }),
    { enabled: true, start: 22, end: 6 });
});

test("core: sync state", () => {
  assert.equal(C.syncState(null), "off");
  assert.equal(C.syncState({ available: true, connected: false }), "off");
  assert.equal(C.syncState({ available: true, connected: true, unlocked: false }), "locked");
  assert.equal(C.syncState({ available: true, connected: true, unlocked: true, dirty: true }), "dirty");
  assert.equal(C.syncState({ available: true, connected: true, unlocked: true, dirty: false }), "on");
});

test("search provider: every topic opens a real section, in both languages", async () => {
  P.topics.forEach((tp) => assert.ok(C.isSection(tp[0]), tp[0]));
  const ids = new Set();
  P.search({ lang: "en" }).forEach((h) => { assert.ok(!ids.has(h.id)); ids.add(h.id); });
  async function find(q, lang) {
    const groups = await S.run([P], q, { lang, readJSON: () => null });
    return groups.length ? groups[0].hits.map((h) => h.target.section) : [];
  }
  assert.deepEqual((await find("dark", "en")).slice(0, 1), ["appearance"]);
  assert.deepEqual((await find("σκοτεινό", "el")).slice(0, 1), ["appearance"]);
  assert.deepEqual((await find("συνθηματικο", "el")).slice(0, 1), ["sync"]);
  assert.deepEqual((await find("password", "el")).slice(0, 1), ["sync"]);   // English word, Greek UI
  assert.ok((await find("backup", "en")).includes("sync"));
  assert.deepEqual((await find("pin", "en")).slice(0, 1), ["lock"]);
  assert.deepEqual((await find("κλείδωμα", "el")).slice(0, 1), ["lock"]);
  assert.deepEqual(await find("zzqx", "en"), []);
});

test("bridge: every set() and act() name the app uses exists in the shell", () => {
  assert.ok(BRIDGE.length > 1000, "bridge section found");
  assert.match(BRIDGE, /window\.orosSettings = \{/);
  const sets = new Set([...APP.matchAll(/\bset\("([a-zA-Z:]+)"/g)].map((m) => m[1]));
  const acts = new Set([...APP.matchAll(/\bact\("([a-zA-Z.]+)"/g)].map((m) => m[1]));
  assert.ok(sets.size >= 7 && acts.size >= 15, "found the calls");
  sets.forEach((n) => {
    if (n.endsWith(":")) return;                 // "search:" + id, checked below
    if (/^dock:/.test(n)) {                      // matched by one pattern in the shell
      assert.match(BRIDGE, /\^dock:\(on\|size\|magnify\|autohide\|over\|style\|hover\|pos\|badges\|cards\|view\)\$/);
      assert.match(n, /^dock:(on|size|magnify|autohide|over|style|hover|pos|badges|cards|view)$/, n);
      return;
    }
    if (/^seasonal:/.test(n)) {                  // passed on to seasonal.js by prefix
      assert.match(BRIDGE, /\/\^seasonal:\//);
      assert.match(n, /^seasonal:(on|motion|amount|xmas|easter|bday)$/, n);
      return;
    }
    if (/^widgets:/.test(n)) {                   // passed on to widgets.js by prefix
      assert.match(BRIDGE, /\/\^widgets:\//);
      return;
    }
    if (/^night:/.test(n)) {                     // passed on to nightlight.js by prefix
      assert.match(BRIDGE, /\/\^night:\//);
      assert.match(n, /^night:(on|sched|from|to|warmth)$/, n);
      return;
    }
    if (/^osk:/.test(n)) {                       // passed on to osk.js by prefix
      assert.match(BRIDGE, /\/\^osk:\//);
      assert.match(n, /^osk:mode$/, n);
      return;
    }
    assert.ok(BRIDGE.includes('case "' + n + '":'), "set " + n);
  });
  // set("osk:layout:" + id) goes to osk.js by the same prefix
  assert.match(APP, /set\("osk:layout:" \+ l\.id/);
  // set("search:<id>") is matched by prefix in the shell
  assert.match(APP, /set\("search:" \+ a\.id/);
  assert.match(BRIDGE, /\/\^search:\//);
  acts.forEach((n) => assert.ok(BRIDGE.includes('case "' + n + '":'), "act " + n));
});

test("bridge: changes go through the shell's own setters (same stamps, same dirty)", () => {
  // The named setters the menu used are what the bridge calls.
  ["setSkinUser", "setThemeUser", "setWallpaperUser", "setSyncIntervalUser",
   "setAutoexportUser", "syncUnlock", "syncPushNow", "syncForgetHere",
   "syncDisconnectUser", "importBackupFile"].forEach((fn) => {
    assert.equal(SHELL.split("function " + fn + "(").length - 1, 1, fn + " defined once");
    assert.ok(BRIDGE.includes(fn + "("), fn + " used by the bridge");
  });
  // No storage writes and no slice in the bridge itself: it only calls setters.
  assert.doesNotMatch(BRIDGE, /localStorage\.setItem|registerSlice|markDirty/);
  // Every setter compares before it writes (R27: same value → no stamp, no upload).
  ["setSkinUser", "setThemeUser", "setWallpaperUser", "setSyncIntervalUser", "setAutoexportUser"]
    .forEach((fn) => {
      const body = SHELL.slice(SHELL.indexOf("function " + fn + "("), SHELL.indexOf("function " + fn + "(") + 500);
      assert.match(body, /=== (state\.|v |m |getSafeInterval)|state\.\w+ === \w+\)? *\) *return|=== getSafeInterval\(\)/, fn);
    });
});

test("app: owns no data, palette contract, safe DOM", () => {
  assert.doesNotMatch(APP, /localStorage\.setItem|localStorage\.removeItem|registerSlice/);
  assert.ok(APP.includes("inheritPalette") && APP.includes("watchPalette"), "G3 palette contract");
  // innerHTML only ever receives the app's static icons or "".
  for (const m of APP.matchAll(/innerHTML\s*=\s*([^;]+);/g)) {
    assert.match(m[1].trim(), /^(""|ICON\.\w+|ICON\[id\]|pass\.shown \? ICON\.eyeOff : ICON\.eye)/, m[0]);
  }
  // Inline style only from the shell's own palette / wallpaper CSS.
  for (const m of APP.matchAll(/\.style\.(\w+)\s*=\s*([^;]+);/g)) {
    // ST-1 / SPACE-1: Screen time's and the cloud space bars get a clamped percentage from stPct() / spPct().
    assert.match(m[2].trim(), /^(k\.color|w\.css|"cover"|"center"|stPct\([^;]*\)|spPct\([^;]*\))$/, m[0]);
  }
});

test("app: index.html loads core before the app, versioned", () => {
  const html = fs.readFileSync(path.join(ROOT, "settings", "index.html"), "utf8");
  const a = html.indexOf('src="core.js?v='), b = html.indexOf('src="settings.js?v=');
  assert.ok(a > 0 && b > a);
  assert.match(html, /href="settings\.css\?v=/);
});

test("release: the menu hosts no settings sections; ways in lead to Settings", () => {
  ["renderSkinSwatches", "renderWallpaperSection", "renderPetSection", "renderSyncSection",
   "renderNotifsSection", "renderSearchSection"].forEach((fn) => {
    assert.ok(!SHELL.includes(fn + "("), fn + " is gone");
  });
  const menu = SHELL.slice(SHELL.indexOf("  function renderMenu() {"),
                           SHELL.indexOf("settingsNotify();            // the Settings app repaints too"));
  assert.match(menu, /openAppById\("settings"\)/);
  // The Dock section stays in the menu only for a launcher without the prefs API.
  assert.match(menu, /typeof window\.orosLauncher\.setPref !== "function"/);
  const dot = SHELL.slice(SHELL.indexOf("  function syncNowFromDot() {"), SHELL.indexOf("  function syncNowFromDot() {") + 600);
  assert.match(dot, /orosSettings\.open\("sync"\)/);
  const reset = SHELL.slice(SHELL.indexOf("  function wireResetButton(ov) {"), SHELL.indexOf("  function wireResetButton(ov) {") + 900);
  assert.match(reset, /orosSettings\.open\("system"\)/);
  assert.doesNotMatch(reset, /scFactoryReset/);
});

test("menu section: groups, filter and the shell bridge", () => {
  const apps = [
    { id: "notes", name: "Notes", cat: "office", catName: "Office", shown: true },
    { id: "chess", name: "Chess", cat: "games", catName: "Games", shown: false },
    { id: "calc", name: "Calculator", cat: "office", catName: "Office", shown: true },
  ];
  const g = C.menuGroups(apps, "", "en");
  assert.deepEqual(g.map((x) => x.name), ["Games", "Office"]);
  assert.deepEqual(g[1].apps.map((a) => a.id), ["calc", "notes"]);
  assert.deepEqual(C.menuGroups(apps, "CHESS", "en").map((x) => x.cat), ["games"]);
  assert.deepEqual(C.menuGroups(apps, "office", "en")[0].apps.length, 2, "category name matches");
  assert.deepEqual(C.menuGroups([{ id: "x", name: "Σημειώσεις", cat: "o", catName: "Γραφείο" }], "σημειωσεισ", "el").length, 1);
  assert.deepEqual(C.menuGroups(null, "", "en"), []);
  assert.equal(C.scopeOf("menu"), "all");
  // The app sends menu:<id>; the shell matches the prefix and hides
  // through the launcher, only for apps it knows.
  assert.match(APP, /set\("menu:" \+ a\.id/);
  assert.match(BRIDGE, /\/\^menu:\//);
  assert.match(BRIDGE, /settingsMenuIds\(\)\.indexOf\(mid\) !== -1/);
  assert.match(BRIDGE, /setMenuHidden\(\[mid\], !value\)/);
});

test("menu: hidden apps leave the list but a search still finds them", () => {
  const list = SHELL.slice(SHELL.indexOf("function renderAppList() {"), SHELL.indexOf("}   // renderAppList"));
  assert.match(list, /L\.menuHidden\(app\.id\)/);
  assert.match(list, /if \(!q\) return;/);
  assert.match(list, /orosSettings\.open\("menu"\)/);
});

test("services picker: every platform has a group, a monogram and a colour", () => {
  const CORE = fs.readFileSync(path.join(ROOT, "links", "core.js"), "utf8");
  const CSS = fs.readFileSync(path.join(ROOT, "settings", "settings.css"), "utf8");
  const body = CORE.slice(CORE.indexOf("var PLATFORMS = {"), CORE.indexOf("var PLATFORM_IDS"));
  const ids = [...body.matchAll(/^    ([a-z]+): \{/gm)].map((m) => m[1]);
  assert.ok(ids.length >= 15, "platform ids found");
  const groups = APP.slice(APP.indexOf("var SVC_GROUPS"), APP.indexOf("var SVC_MARK"));
  const marks = APP.slice(APP.indexOf("var SVC_MARK"), APP.indexOf("function svcMark"));
  for (const id of ids) {
    assert.ok(groups.includes('"' + id + '"'), "group for " + id);
    assert.match(marks, new RegExp("\\b" + id + ": \""), "monogram for " + id);
    assert.ok(CSS.includes(".svc-mark.m-" + id + " {"), "colour for " + id);
  }
  // the old native platform list is gone
  assert.doesNotMatch(APP, /select\(plats/);
});

// Search settings (core.js FIND / findSettings, the field in the app).
test("find: every row names a known section and real labels, with words", () => {
  const ids = new Set();
  C.FIND.forEach((f) => {
    assert.ok(!ids.has(f[0]), "duplicate id " + f[0]);
    ids.add(f[0]);
    assert.ok(C.isSection(f[1]), f[0] + " section");
    [f[2], f[3], f[4]].forEach((k) => { if (k) assert.ok(C.STRINGS.en[k] && C.STRINGS.el[k], f[0] + " label " + k); });
    assert.ok(C.STRINGS.en["w." + f[0]] && C.STRINGS.el["w." + f[0]], f[0] + " words");
    if (f[5]) assert.match(f[5], /^(app:[a-z]+|dock|seasonal|phone|push|osk|translate|install|multitask|overview|pcfiles|uisounds|gamemode|zoom|widgets|smartbar|night|clip|textrepl|a11yfx|a11yfine|cont|read|pocket|computer|deskbg)$/, f[0] + " need");
  });
  // every need the core can name is answered by the app
  assert.match(APP, /function findOk\(s, need\)/);
  assert.equal(C.findItem("textsize")[1], "accessibility");
  assert.equal(C.findItem("nope"), null);
});

test("find: matches labels, words in any of en/el, accents and case aside", () => {
  const all = () => true;
  const first = (lang, q) => (C.findSettings(lang, q, all)[0] || {}).id;
  assert.equal(first("en", "dark"), "theme");
  assert.equal(first("el", "ΣΚΟΤΕΙΝΟ"), "theme");
  assert.equal(first("en", "σκοτεινό"), "theme");          // Greek words in English UI
  assert.equal(first("el", "wallpaper"), "wallpaper");      // English words in Greek UI
  assert.equal(first("en", "quiet"), "quiet");
  assert.equal(first("en", "text size"), "textsize");
  assert.equal(first("el", "μεγεθος κειμενου"), "textsize");
  assert.equal(first("en", "sync"), "s:sync");              // a section by its name
  assert.deepEqual(C.findSettings("en", "   ", all), []);
  assert.deepEqual(C.findSettings("en", "zzqqxx", all), []);
  // every word must match somewhere
  assert.ok(C.findSettings("en", "notification sound", all).some((h) => h.id === "notif-sound"));
  assert.ok(!C.findSettings("en", "dock zzqq", all).length);
  // a name that starts with the query comes before words-only matches
  const r = C.findSettings("en", "lock", all).map((h) => h.id);
  assert.deepEqual(r.slice(0, 2), ["s:lock", "lock"]);              // "Lock and privacy", then "Screen lock"
  assert.ok(r.indexOf("lock-now") > 0);
  // rows this device lacks are left out
  assert.ok(C.findSettings("en", "dock", () => false).every((h) => !/^dock/.test(h.id)));
  assert.ok(C.findSettings("en", "dock", all).some((h) => h.id === "dock-size"));
  // results carry title and path as text, item only for settings
  const h = C.findSettings("en", "dock size", all)[0];
  assert.deepEqual(h, { id: "dock-size", section: "appearance", item: "dock-size", title: "Size", path: "Appearance › Dock" });
});

test("find: German pack has the search strings", () => {
  const src = fs.readFileSync(path.join(ROOT, "i18n", "de", "settings.js"), "utf8");
  const pack = JSON.parse(/^orosPack\("de", "settings", (\{[\s\S]*\})\);\s*$/.exec(src)[1]);
  ["find", "find.clear", "find.none", "find.results"].concat(C.FIND.map((f) => "w." + f[0]))
    .forEach((k) => assert.ok(pack[k] && pack[k].trim(), "de " + k));
});

test("find: the menu search's topics land on a setting of their section", () => {
  P.topics.forEach((tp) => {
    const row = C.findItem(tp[2]);
    assert.ok(row && row[1] === tp[0], tp.join(" "));
  });
  const hit = P.search({ lang: "en", code: "en" })[0];
  assert.deepEqual(hit.target, { section: "appearance", item: "theme" });
  // the app reads { item } from a deep link, checked against FIND
  assert.match(APP, /C\.findItem\(tg\.item\)/);
  assert.match(APP, /C\.findItem\(target\.item\)/);
});

test("orOS Gate switches: find field and bulk buttons (GT-BULK)", () => {
  const apps = [
    { id: "kanban", name: "Kanban", read: true, write: true, canWrite: true },
    { id: "notes", name: "Notes", read: true, write: false, canWrite: true },
    { id: "time", name: "Time", read: false, write: false, canWrite: false },
    { id: "chorewheel", name: "Τροχός δουλειών", read: false, write: false, canWrite: true },
    { id: "passwords", name: "Passwords", read: false, write: false, canWrite: true },
    { id: "diary", name: "Diary", read: false, write: false, canWrite: false, sensitive: true },
    { id: "mood", name: "Mood", read: true, write: false, canWrite: false, sensitive: true }
  ];
  const NEVER = ["passwords"];
  assert.deepEqual(C.gateFilter(apps, "").length, 7);
  assert.deepEqual(C.gateFilter(apps, "NOT").map((a) => a.id), ["notes"], "by name, any case");
  assert.deepEqual(C.gateFilter(apps, "τροχος").map((a) => a.id), ["chorewheel"], "accents folded");
  assert.deepEqual(C.gateFilter(apps, "chore").map((a) => a.id), ["chorewheel"], "by id");
  assert.deepEqual(C.gateBulk(apps, "on", NEVER), { time: "read", chorewheel: "read" }, "a «may change» stays, never-apps and personal apps left out");
  assert.deepEqual(C.gateBulk(apps, "off", NEVER), { kanban: false, notes: false, mood: false }, "off turns personal apps off too");
  assert.deepEqual(C.gateBulk(apps, "write", NEVER), { notes: "write", chorewheel: "write" }, "only apps that can be changed");
  assert.deepEqual(C.gateBulk(apps, "read", NEVER), { kanban: "read" });
  assert.deepEqual(C.gateBulk(C.gateFilter(apps, "note"), "write", NEVER), { notes: "write" }, "acts on the apps shown");
  assert.deepEqual(C.gateBulk(apps, "nope", NEVER), {});
  // The page sets them in one go, through the gate, which skips never-apps itself.
  assert.match(APP, /G\.setApps\(lv\)/);
  const GATE = fs.readFileSync(path.join(ROOT, "gate", "gate.js"), "utf8");
  const set = GATE.slice(GATE.indexOf("setApps: function"), GATE.indexOf("setPause: function"));
  assert.match(set, /NEVER\.indexOf\(id\) >= 0\) return;/);
  assert.match(set, /level === "write" && !writable\(id\)\) return;/);
  assert.match(set, /level && sensitive\(id\) && p\.lv\[id\] !== "read"\) return;/, "bulk never turns a personal app on");
});
