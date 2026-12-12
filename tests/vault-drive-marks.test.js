// F4 SYNC-MARKS / DRV-PROG — what Files shows per file (marks), the list
// of what waits to go up (pending), and a Drive download with progress
// and Cancel (fetch with onProgress / signal).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { BinDropbox, vaultDevice } = require("./vault-harness");

const PC = "/internal/Drive/PC/Documents";

async function seeded() {
  const db = new BinDropbox();
  const A = await vaultDevice(db, "A");
  await A.write(PC + "/report.txt", "quarterly report, long enough to come in pieces");
  await A.write("/internal/Notes/todo.md", "buy milk");
  await A.sync();
  return { db, A };
}

test("marks: synced, waiting to go up, folders with waiting files, unknown", async () => {
  const { A } = await seeded();
  await A.write("/internal/Notes/new.md", "new");
  const m = A.vault.marks(["/internal/Notes/todo.md", "/internal/Notes/new.md", "/internal/Notes", "/internal/Other", 7]);
  assert.equal(m["/internal/Notes/todo.md"], "synced");
  assert.equal(m["/internal/Notes/new.md"], "up");
  assert.equal(m["/internal/Notes"], "up", "a folder is up when something under it waits");
  assert.equal(m["/internal/Other"], "");
  assert.equal(Object.keys(m).length, 4, "non-strings are skipped");
  await A.sync();
  assert.equal(A.vault.marks(["/internal/Notes/new.md"])["/internal/Notes/new.md"], "synced");
});

test("pending lists exactly what waits to go up", async () => {
  const { A } = await seeded();
  assert.deepEqual(A.vault.pending(), []);
  await A.write("/internal/Notes/a.md", "a");
  await A.write("/internal/Notes/b.md", "b");
  const p = A.vault.pending();
  assert.deepEqual(p.map((x) => x.path).sort(), ["/internal/Notes/a.md", "/internal/Notes/b.md"]);
  p.forEach((x) => { assert.equal(x.held, false); assert.equal(typeof x.at, "number"); });
  await A.sync();
  assert.equal(A.vault.pending().length, 0);
});

test("a Drive download reports progress and gives the same bytes", async () => {
  const { db } = await seeded();
  const B = await vaultDevice(db, "B");
  await B.sync();
  assert.equal(B.vault.isRemoteOnly(PC + "/report.txt"), true);
  const seen = [];
  await B.vault.fetch(PC + "/report.txt", { onProgress: (got, total) => seen.push([got, total]) });
  assert.ok(seen.length >= 2, "more than one piece");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i][0] > seen[i - 1][0], "progress only grows");
  assert.equal(await B.read(PC + "/report.txt"), "quarterly report, long enough to come in pieces");
  assert.equal(B.vault.isRemoteOnly(PC + "/report.txt"), false);
});

test("Cancel stops a Drive download and writes nothing", async () => {
  const { db } = await seeded();
  const B = await vaultDevice(db, "B");
  await B.sync();
  const ac = new AbortController();
  await assert.rejects(
    B.vault.fetch(PC + "/report.txt", { signal: ac.signal, onProgress: () => ac.abort() }),
    /aborted/
  );
  assert.equal(B.disk.has(PC + "/report.txt"), false);
  assert.equal(B.vault.isRemoteOnly(PC + "/report.txt"), true, "still listed as in the cloud");
  await B.vault.fetch(PC + "/report.txt");
  assert.equal(await B.read(PC + "/report.txt"), "quarterly report, long enough to come in pieces");
});
