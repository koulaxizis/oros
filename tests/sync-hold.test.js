// SY-HOLD (2026-12-05): an app that could not read its data is not
// uploaded without the person's choice.
//   Most apps load inside a try/catch that copies unreadable data to
//   "<key>-broken", resets to the first-run data and writes that over
//   the key. A helper script that did not load made such a load throw
//   on good data; the reset went up and every device with the app
//   closed adopted it. The engine now holds a slice that
//     · has a "<key>-broken" copy this device has not seen before, or
//     · came up (registration) or sits closed (proxy) with under a
//       quarter of what was last synced (at least 4096 characters);
//   it relays the cloud's copy instead, and the person chooses in
//   Settings › Sync: the cloud copy back here, or this device's up.
// Listed in tests/sync-webdav.test.js, so it runs for both providers.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  FakeDropbox, createDevice, reboot, readKey, writeKey, cloudPayload
} = require("./harness");

const KEY = "app-cal";
const SEED = { labels: ["work", "home", "family"], events: {} };

// About 9 KB of real data: well over the 4096-character floor.
function realData(n) {
  const events = {};
  for (let i = 0; i < (n || 60); i++) {
    events["e" + i] = { title: "Event number " + i + " with a longer title", at: "2026-11-" + String(1 + (i % 28)).padStart(2, "0") };
  }
  return { labels: ["work", "home", "family", "Γλαρόλυκοι"], events };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

// The app as the apps write it: get/set on the key, no merge.
function openApp(dev) {
  dev.sync.registerSlice("cal", () => readKey(dev, KEY), (d) => writeKey(dev, KEY, d), KEY);
}
// The app's load when a helper script is missing: rescue copy, seeds
// written over the key, then the usual registration.
function openBrokenApp(dev) {
  const raw = dev.localStorage.getItem(KEY);
  if (raw !== null) dev.localStorage.setItem(KEY + "-broken", raw);
  writeKey(dev, KEY, SEED);
  dev.sync.markDirty();
  openApp(dev);
}
const settle = () => new Promise((r) => setImmediate(r));
const uploads = (db, name) => db.log.filter((e) => e.op === "upload" && e.status === 200 && e.device === name &&
  /orOS-data\.json$/.test(String(e.path))).length;

// A with the app open and real data in the cloud; B knows the app as
// a closed proxy holding the same data.
async function twoDevices() {
  const db = new FakeDropbox();
  let A = await createDevice(db, "A");
  writeKey(A, KEY, realData());
  openApp(A);
  A.sync.markDirty();
  await A.sync.push();
  let B = await createDevice(db, "B");
  openApp(B);
  await settle();
  await B.sync.pull();
  B = await reboot(db, B);                      // app closed on B: proxy
  await B.sync.pull();
  assert.equal(Object.keys(readKey(B, KEY).events).length, 60, "B holds the real data");
  A = await reboot(db, A);
  return { db, A, B };
}

test("a load that fell back to the seeds is held: the cloud and the closed device keep the data", async () => {
  const { db, A, B } = await twoDevices();
  const heard = [];
  A.sync.onHeld((list) => heard.push(list.map((h) => h.name)));

  openBrokenApp(A);                             // the update that went wrong
  await settle();
  await A.sync.pull();
  await A.sync.push();

  const cloud = await cloudPayload(db, A);
  assert.equal(Object.keys(cloud.apps.cal.events).length, 60, "the cloud still has every event");
  await B.sync.pull();
  assert.equal(Object.keys(readKey(B, KEY).events).length, 60, "the closed device did not adopt the seeds");

  const held = A.sync.heldSlices();
  assert.equal(held.length, 1);
  assert.equal(held[0].name, "cal");
  assert.equal(held[0].why, "rescue");
  assert.equal(held[0].cloud, true, "the cloud copy is parked here");
  assert.deepEqual(heard, [["cal"]], "told once");
  assert.ok(A.localStorage.getItem(KEY + "-broken"), "the rescue copy stays");
  assert.deepEqual(plain(readKey(A, KEY)), SEED, "this device's copy is not touched either");
});

test("no endless uploads while a slice is held", async () => {
  const { db, A } = await twoDevices();
  openBrokenApp(A);
  await settle();
  await A.sync.pull();
  await A.sync.push();
  assert.equal(A.sync.isDirty(), false, "the upload cleared the dirty flag");
  const before = uploads(db, "A");
  for (let i = 0; i < 3; i++) await A.sync.pull();
  assert.equal(A.sync.isDirty(), false, "pulls of a held slice ask for no upload");
  assert.equal(uploads(db, "A"), before);
});

test("\"cloud\" puts the cloud's copy back on this device and nothing else goes up", async () => {
  const { db, A, B } = await twoDevices();
  openBrokenApp(A);
  await settle();
  await A.sync.pull();
  await A.sync.push();

  const r = A.sync.releaseHeld("cal", "cloud");
  assert.equal(r.ok, true);
  assert.equal(Object.keys(readKey(A, KEY).events).length, 60, "the real data is back here");
  assert.deepEqual(Array.from(A.sync.heldSlices()), []);
  assert.equal(A.sync.carryPeek("cal"), null, "the parked copy is used up");

  // From now on the slice syncs as before.
  const ev = readKey(A, KEY);
  ev.events.e999 = { title: "after the fix", at: "2026-12-05" };
  writeKey(A, KEY, ev);
  A.sync.markDirty();
  await A.sync.push();
  await B.sync.pull();
  assert.equal(Object.keys(readKey(B, KEY).events).length, 61, "a new edit reaches the other device");
  assert.deepEqual(Array.from(A.sync.heldSlices()), [], "a later sync does not hold it again");
});

test("\"device\" uploads this device's copy: the person's choice", async () => {
  const { db, A, B } = await twoDevices();
  openBrokenApp(A);
  await settle();
  await A.sync.pull();
  await A.sync.push();

  const r = A.sync.releaseHeld("cal", "device");
  assert.equal(r.ok, true);
  assert.equal(A.sync.isDirty(), true);
  await A.sync.push();
  const cloud = await cloudPayload(db, A);
  assert.deepEqual(plain(cloud.apps.cal), SEED);
  await B.sync.pull();
  assert.deepEqual(plain(readKey(B, KEY)), SEED);
  await A.sync.pull();
  assert.deepEqual(Array.from(A.sync.heldSlices()), [], "not held again for the same rescue copy");
});

test("an app that comes up with far less than was synced is held, even without a rescue copy", async () => {
  const { db, A } = await twoDevices();
  writeKey(A, KEY, SEED);                       // reset without a rescue copy
  A.sync.markDirty();
  openApp(A);
  await settle();
  await A.sync.pull();
  await A.sync.push();
  const held = A.sync.heldSlices();
  assert.equal(held.length, 1);
  assert.equal(held[0].why, "fell");
  assert.ok(held[0].was > 4096 && held[0].now < held[0].was / 4, "sizes recorded for the notice");
  const cloud = await cloudPayload(db, A);
  assert.equal(Object.keys(cloud.apps.cal.events).length, 60);
});

test("a closed app whose stored copy fell is held too", async () => {
  const { db, B } = await twoDevices();
  writeKey(B, KEY, SEED);                       // something wrote over the closed app's key
  B.sync.markDirty();
  await B.sync.push();
  const cloud = await cloudPayload(db, B);
  assert.equal(Object.keys(cloud.apps.cal.events).length, 60);
  assert.equal(B.sync.heldSlices()[0].why, "fell");
});

test("deleting inside an open app is the person's own work and goes up", async () => {
  const { db, A, B } = await twoDevices();
  openApp(A);                                   // a normal opening
  await settle();
  writeKey(A, KEY, SEED);                       // the person clears almost everything
  A.sync.markDirty();
  await A.sync.pull();
  await A.sync.push();
  assert.deepEqual(Array.from(A.sync.heldSlices()), []);
  await B.sync.pull();
  assert.deepEqual(plain(readKey(B, KEY)), SEED);
});

test("small data never counts as a fall", async () => {
  const db = new FakeDropbox();
  let A = await createDevice(db, "A");
  writeKey(A, KEY, { labels: ["a", "b", "c", "d", "e", "f", "g", "h"], events: { x: { title: "one" } } });
  openApp(A);
  A.sync.markDirty();
  await A.sync.push();
  A = await reboot(db, A);
  writeKey(A, KEY, { labels: [], events: {} });
  openApp(A);
  A.sync.markDirty();
  await settle();
  await A.sync.push();
  assert.deepEqual(Array.from(A.sync.heldSlices()), []);
  assert.deepEqual(plain((await cloudPayload(db, A)).apps.cal), { labels: [], events: {} });
});

test("rescue copies from before the guard are old news after the update", async () => {
  const db = new FakeDropbox();
  let A = await createDevice(db, "A");
  writeKey(A, KEY, realData());
  openApp(A);
  A.sync.markDirty();
  await A.sync.push();
  // An old rescue copy, and a device that never ran this engine.
  A.localStorage.setItem(KEY + "-broken", "{not json");
  A.localStorage.removeItem("oros-sync-rescue-seen");
  A = await reboot(db, A);
  openApp(A);
  await settle();
  const ev = readKey(A, KEY);
  ev.events.new1 = { title: "new" };
  writeKey(A, KEY, ev);
  A.sync.markDirty();
  await A.sync.push();
  assert.deepEqual(Array.from(A.sync.heldSlices()), []);
  assert.equal(Object.keys((await cloudPayload(db, A)).apps.cal.events).length, 61);
});

test("a held slice with no cloud copy leaves the cloud without it", async () => {
  const db = new FakeDropbox();
  let A = await createDevice(db, "A");
  writeKey(A, "app-other", { a: 1 });
  A.sync.registerSlice("other", () => readKey(A, "app-other"), (d) => writeKey(A, "app-other", d), "app-other");
  A.sync.markDirty();
  await A.sync.push();
  openBrokenApp(A);                             // first opening, data that cannot be read
  A.localStorage.setItem(KEY + "-broken", "{broken");
  A = await reboot(db, A);
  openApp(A);
  await settle();
  A.sync.markDirty();
  await A.sync.push();
  const cloud = await cloudPayload(db, A);
  assert.equal(cloud.apps.cal, undefined, "nothing of it goes up while it is held");
  assert.deepEqual(plain(cloud.apps.other), { a: 1 }, "other apps sync as usual");
  const h = A.sync.heldSlices();
  assert.equal(h.length, 1);
  assert.equal(h[0].cloud, false);
  assert.equal(A.sync.releaseHeld("cal", "cloud").reason, "no-cloud-copy");
});

test("a backup file the person imports still lands on a held app", async () => {
  const { A } = await twoDevices();
  openBrokenApp(A);
  await settle();
  await A.sync.pull();
  const file = JSON.stringify({ apps: { cal: realData(70) } });
  A.sync.importData(file);
  // A mergeless app takes an import only onto a clean copy (v0.8): a
  // held copy is not clean, so the file waits in the mailbox; it is
  // never dropped, and the hold stays for the person to decide.
  assert.equal(A.sync.heldSlices().length, 1);
});

test("the shell tells the person and Settings offers both choices (EN, EL, DE)", () => {
  const fs = require("fs"), path = require("path");
  const rd = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const shell = rd("shell.js"), settings = rd("settings/settings.js");
  assert.match(shell, /orosSync\.onHeld\(/, "held slices reach the bell");
  assert.match(shell, /case "sync\.held\.cloud":/);
  assert.match(shell, /case "sync\.held\.device":/);
  assert.match(settings, /act\("sync\.held\.cloud", h\.name\)/);
  assert.match(settings, /confirmBtn\(t\("y\.held\.device"\)/, "uploading this device's copy needs a second tap");
  const core = rd("settings/core.js"), de = rd("i18n/de/settings.js"), tr = rd("translations.js"), deShell = rd("i18n/de/shell.js");
  for (const k of ["y.held.title", "y.held.body", "y.held.rescue", "y.held.fell", "y.held.cloud", "y.held.device", "y.held.device.confirm", "y.held.hint", "y.held.nocloud"]) {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  for (const k of ["sync.err.held", "sync.held.back", "sync.held.up", "sync.held.reopen", "sync.held.fail"]) {
    assert.equal(tr.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(deShell.includes('"' + k + '":'), k + " in DE");
  }
});
