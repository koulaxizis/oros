// L1 UNDO (Chris 2026-12-12, «L1–L9 after F1–F4»): Files undoes and
// redoes rename, move, copy, new folder and moving to the Trash for the
// session, never overwriting anything.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const CORE = require("../files/files-core.js");

const SRC = fs.readFileSync(path.join(__dirname, "..", "files", "files.js"), "utf8");
function fnSource(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let depth = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error("unterminated " + name);
}

test("the history: push, undo, redo, a new action clears redo, at most 30", () => {
  const st = CORE.undoNew();
  const a = { k: "mv" }, b = { k: "copy" };
  CORE.undoPush(st, a); CORE.undoPush(st, b);
  assert.equal(CORE.undoTake(st), b);
  assert.equal(CORE.redoTake(st), b);
  assert.equal(CORE.undoTake(st), b);
  CORE.undoPush(st, { k: "mkdir" });
  assert.equal(st.future.length, 0, "a new action ends redo");
  for (let i = 0; i < 40; i++) CORE.undoPush(st, { k: "mv", i });
  assert.equal(st.past.length, CORE.UNDO_MAX);
  assert.equal(CORE.undoTake(CORE.undoNew()), null);
  const c = CORE.undoNew(); CORE.undoPush(c, a);
  const op = CORE.undoTake(c); CORE.undoPutBack(c, op, false);
  assert.deepEqual([c.past.length, c.future.length], [1, 0], "a blocked undo stays undoable");
  assert.deepEqual(CORE.undoPairs([["/a", "/b"], ["/b", "/c"]]), [["/c", "/b"], ["/b", "/a"]]);
});

// The undo engine of files.js over an in-memory disk.
function engine(files) {
  const disk = new Map(Object.entries(files));      // path → "dir" | text
  const log = { carried: [], trashed: [], discarded: [] };
  let n = 0;
  const FS = {
    stat: (p) => disk.has(p) ? Promise.resolve({ dir: disk.get(p) === "dir" }) : Promise.reject({ code: "ENOENT" }),
    mv: (a, b) => {
      for (const k of [...disk.keys()]) if (k === a || k.startsWith(a + "/")) { disk.set(b + k.slice(a.length), disk.get(k)); disk.delete(k); }
      return Promise.resolve();
    },
    mkdir: (p) => { disk.set(p, "dir"); return Promise.resolve(); },
    ls: (p) => Promise.resolve([...disk.keys()].filter((k) => k.startsWith(p + "/") && !k.slice(p.length + 1).includes("/")).map((k) => ({ name: k.slice(p.length + 1) }))),
    rm: (p) => { for (const k of [...disk.keys()]) if (k === p || k.startsWith(p + "/")) disk.delete(k); return Promise.resolve(); }
  };
  const sb = {
    CORE, ROOT: "/internal", Promise,
    FS: () => FS,
    parentOf: CORE.parentOf, baseName: CORE.baseName,
    renameExpandedPrefix: () => {}, recentsMove: () => {}, favDropPath: () => {}, dropExpandedPrefix: () => {},
    favCarry: (a, b) => log.carried.push([a, b]),
    moveToTrash: (p) => { const id = "t" + (++n); log.trashed.push(p); return FS.mv(p, CORE.trashItemDir(id) + "/" + CORE.baseName(p)).then(() => id); },
    trashDiscard: (id) => { log.discarded.push(id); return FS.rm(CORE.trashItemDir(id)); },
    copyEntry: (a, b) => { disk.set(b, disk.get(a)); return Promise.resolve(true); },
    dropBoth: (p, op) => op(p),
    anyInDrive: () => false, drv: () => null
  };
  vm.createContext(sb);
  vm.runInContext(["there", "parentReady", "relocate", "runPairs", "runUndo"].map((f) => fnSource(SRC, f)).join("\n") + "; this.run = runUndo;", sb);
  return { disk, log, run: sb.run };
}

test("a move or rename goes back and forth, carrying favourites and tags", async () => {
  const e = engine({ "/internal/A": "dir", "/internal/B": "dir", "/internal/B/x.txt": "x" });
  const op = { k: "mv", pairs: [["/internal/A/x.txt", "/internal/B/x.txt"]] };
  let r = await e.run(op, false);
  assert.deepEqual([r.done, r.bad], [1, null]);
  assert.equal(e.disk.get("/internal/A/x.txt"), "x");
  assert.ok(!e.disk.has("/internal/B/x.txt"));
  assert.deepEqual(e.log.carried[0], ["/internal/B/x.txt", "/internal/A/x.txt"]);
  r = await e.run(op, true);
  assert.equal(e.disk.get("/internal/B/x.txt"), "x");
});

test("nothing is overwritten: a taken place or a vanished item blocks that step", async () => {
  const e = engine({ "/internal/A/x.txt": "new", "/internal/B/x.txt": "x" });
  let r = await e.run({ k: "mv", pairs: [["/internal/A/x.txt", "/internal/B/x.txt"]] }, false);
  assert.deepEqual([r.done, r.bad], [0, "x.txt"]);
  assert.equal(e.disk.get("/internal/A/x.txt"), "new", "the newer file stays");
  r = await e.run({ k: "mv", pairs: [["/internal/A/y.txt", "/internal/B/y.txt"]] }, false);
  assert.equal(r.done, 0);
});

test("moving to the Trash comes back to the same place, and goes again on redo", async () => {
  const e = engine({ "/internal/D": "dir", "/internal/D/a.txt": "a" });
  // as performDelete leaves it: the file in the Trash under its id
  e.disk.set("/internal/.trash/t9-x/a.txt", "a");
  e.disk.delete("/internal/D/a.txt");
  const op = { k: "trash", items: [{ path: "/internal/D/a.txt", id: "t9-x" }] };
  let r = await e.run(op, false);
  assert.equal(r.done, 1);
  assert.equal(e.disk.get("/internal/D/a.txt"), "a");
  assert.deepEqual(e.log.discarded, ["t9-x"], "the Trash record goes");
  r = await e.run(op, true);
  assert.equal(r.done, 1);
  assert.ok(!e.disk.has("/internal/D/a.txt"));
  assert.notEqual(op.items[0].id, "t9-x", "redo keeps the new Trash id for the next undo");
  r = await e.run(op, false);
  assert.equal(e.disk.get("/internal/D/a.txt"), "a");
});

test("an undone copy goes to the Trash; redo copies again", async () => {
  const e = engine({ "/internal/a.txt": "a", "/internal/B/a.txt": "a" });
  const op = { k: "copy", pairs: [["/internal/a.txt", "/internal/B/a.txt"]] };
  let r = await e.run(op, false);
  assert.equal(r.done, 1);
  assert.deepEqual(e.log.trashed, ["/internal/B/a.txt"]);
  assert.equal(e.disk.get("/internal/a.txt"), "a", "the original stays");
  r = await e.run(op, true);
  assert.equal(e.disk.get("/internal/B/a.txt"), "a");
});

test("a new folder is undone only while it is empty", async () => {
  const e = engine({ "/internal/N": "dir" });
  let r = await e.run({ k: "mkdir", path: "/internal/N" }, false);
  assert.equal(r.done, 1);
  assert.ok(!e.disk.has("/internal/N"));
  r = await e.run({ k: "mkdir", path: "/internal/N" }, true);
  assert.ok(e.disk.has("/internal/N"));
  e.disk.set("/internal/N/f.txt", "f");
  r = await e.run({ k: "mkdir", path: "/internal/N" }, false);
  assert.deepEqual([r.done, r.bad], [0, "N"]);
  assert.ok(e.disk.has("/internal/N/f.txt"));
});

test("Files wires undo to its actions, Ctrl+Z/Ctrl+Y and German", () => {
  for (const k of ['k: "mkdir"', 'k: "mv", pairs: [[prim.path', 'k: "trash", items: binned', 'k: "mv", pairs: pairs', 'k: "copy", pairs: pairs']) assert.ok(SRC.includes(k), k);
  assert.match(SRC, /doUndo\(k === "y" \|\| e\.shiftKey\)/);
  const de = fs.readFileSync(path.join(__dirname, "..", "i18n", "de", "files.js"), "utf8");
  for (const k of ["undo.done", "undo.redone", "undo.none", "redo.none", "undo.blocked", "redo.blocked", "undo.partial"]) assert.ok(de.includes('"' + k + '"'), k);
});
