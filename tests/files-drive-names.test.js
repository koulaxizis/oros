// F2 DRIVE-NAMES (2026-12-12): friendly names for orOS Drive folders.
// Drive/<device> reads "Computer (name)" or "Phone (name)" (a Camera
// backup makes it a phone); the usual mirrored folders read in the
// user's language; a name of the person's own is a synced label
// (slice "files-names"); the real folder is never renamed.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const C = require("../files/files-core.js");
const DRIVE = fs.readFileSync(path.join(ROOT, "files/drive.js"), "utf8");
const FILES = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");

test("files-names: set, reset (a tomb), merge both ways the same, odd items dropped", () => {
  const P = "/internal/Drive/ckDesktop";
  let a = C.nameSet(C.normNames(null), P, "  My\n  PC ", 1000);
  assert.equal(C.nameOf(a, P), "My PC");
  const b = C.nameSet(a, P, "", 1000);
  assert.equal(C.nameOf(b, P), "");
  assert.ok(b.items[0].del && b.items[0].m === 1001, "a reset outlives the name it replaces");
  assert.deepEqual(C.mergeNames(a, b), C.mergeNames(b, a));
  assert.equal(C.nameOf(C.mergeNames(a, b), P), "");
  assert.deepEqual(C.nameSet(a, P, "My PC", 5000), a, "same name: no new stamp");
  const odd = C.normNames({ items: [{ p: "/etc/x", l: "x", m: 1 }, { p: P, l: "", m: 2 }, { p: P + "/Music", l: "x".repeat(200), m: 3 }, null] });
  assert.equal(odd.items.length, 1);
  assert.equal(odd.items[0].l.length, 80);
});

function loadDrive(lang, od, disk, names) {
  const win = {
    localStorage: { getItem: () => lang, removeItem: () => {} },
    addEventListener: () => {}, OrosFilesCore: C
  };
  win.window = win; win.parent = win;
  const sb = { window: win, localStorage: win.localStorage, document: {}, Promise, setTimeout, clearTimeout };
  vm.createContext(sb);
  vm.runInContext(DRIVE, sb);
  const vault = {
    driveRoot: "/internal/Drive", odReady: () => Promise.resolve(),
    remoteOnly: (pre) => od.filter((p) => !pre || p === pre || p.indexOf(pre + "/") === 0).map((p) => ({ path: p }))
  };
  const F = { ls: (p) => disk[p] ? Promise.resolve(disk[p].map((n) => ({ name: n, dir: true }))) : Promise.reject(new Error("ENOENT")) };
  win.OrosFilesDrive.init({ vault: () => vault, fs: () => F, names: () => names || C.normNames(null) });
  return win.OrosFilesDrive;
}

test("devices read as computer or phone, mirrored folders in the user's language", async () => {
  const od = ["/internal/Drive/ckMobile/Camera backup/a.jpg", "/internal/Drive/ckDesktop/Music/m.mp3", "/internal/Drive/ckDesktop/Documents/d.pdf", "/internal/Drive/nas/Backups/b.zip"];
  for (const [lang, pc, ph, docs, cam] of [["en", "Computer (ckDesktop)", "Phone (ckMobile)", "Documents", "Camera backup 2"],
                                            ["el", "Υπολογιστής (ckDesktop)", "Κινητό (ckMobile)", "Έγγραφα", "Αντίγραφα κάμερας 2"]]) {
    const d = loadDrive(lang, od, { "/internal/Drive/ckLaptop": ["Camera backup 3"] });
    const top = await d.decorate("/internal/Drive", [{ name: "ckDesktop", dir: true }, { name: "ckMobile", dir: true }, { name: "ckLaptop", dir: true }, { name: "nas", dir: true }, { name: "readme.txt", dir: false }]);
    assert.deepEqual([...top.map((e) => e.disp || e.name)], [pc, ph, (lang === "en" ? "Phone" : "Κινητό") + " (ckLaptop)", (lang === "en" ? "Device" : "Συσκευή") + " (nas)", "readme.txt"], lang);
    assert.equal(top[0].sub, undefined, "no second line without a name of one's own");
    const pcRows = await d.decorate("/internal/Drive/ckDesktop", [{ name: "Documents", dir: true }, { name: "Projects", dir: true }]);
    assert.equal(pcRows[0].disp || pcRows[0].name, docs);
    assert.equal(pcRows[1].disp, undefined, "an unusual folder keeps its name");
    assert.equal(d.defaultName("/internal/Drive/ckMobile/Camera backup 2"), cam);
    assert.equal(d.labelOf("/internal/Drive/ckDesktop"), pc);
    assert.equal(d.labelOf("/internal/Drive/ckDesktop/Music/Sub"), "Sub", "deeper folders are not labels");
  }
});

test("a name of one's own wins and shows the real name under it", async () => {
  const names = C.nameSet(C.normNames(null), "/internal/Drive/ckDesktop/Music", "Studio", 1);
  const d = loadDrive("en", [], {}, names);
  const rows = await d.decorate("/internal/Drive/ckDesktop", [{ name: "Music", dir: true }]);
  assert.equal(rows[0].disp, "Studio");
  assert.equal(rows[0].sub, "Music");
  assert.equal(d.isLabelPath("/internal/Drive/ckDesktop"), true);
  assert.equal(d.isLabelPath("/internal/Drive/ckDesktop/Music"), true);
  assert.equal(d.isLabelPath("/internal/Drive/ckDesktop/Music/a"), false);
  assert.equal(d.isLabelPath("/internal/Drive"), false);
  assert.equal(d.isLabelPath("/internal/Documents/x"), false);
});

test("Files: rename of a device or mirrored folder sets a shown name; slice wired", () => {
  assert.match(FILES, /api\.registerSlice\("files-names"/);
  assert.match(fnSrc(FILES, "openNameDialog"), /isLabelPath\(primary\.path\)[\s\S]*openLabelDialog\(primary\)/);
  assert.match(fnSrc(FILES, "submitNameDialog"), /DIALOG_MODE === "label"[\s\S]*namesCommit\(CORE\.nameSet/);
  assert.match(fnSrc(FILES, "listView"), /d\.decorate\(path, local\)/);
  const de = fs.readFileSync(path.join(ROOT, "i18n/de/files.js"), "utf8");
  for (const k of ["dev.pc", "dev.phone", "dev.any", "f.desktop", "f.documents", "f.downloads", "f.music", "f.pictures", "f.videos", "f.camera", "lbl.title", "lbl.hint"]) {
    assert.match(de, new RegExp('"' + k.replace(".", "\\.") + '":'), k);
  }
});

function fnSrc(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name);
  let depth = 0;
  for (let k = src.indexOf("{", i); k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error(name);
}

test("search walks Drive with its cloud rows and finds the shown names", () => {
  const src = fnSrc(FILES, "startSearch");
  assert.match(src, /listView\(d\)/);
  assert.match(src, /CORE\.fold\(e\.disp\)/);
  assert.match(src, /else if \(!e\.cloud\) files\.push\(p\)/, "contents only of files on this device");
  assert.match(fnSrc(FILES, "searchRow"), /m\.cloud[\s\S]*needLocal\(\[m\.path\]\)/);
});
