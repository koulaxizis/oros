"use strict";
// User journeys as permanent tests (Chris 2026-12-18): the journeys of
// the weekly user-journeys routine that were green for four weeks
// (J1-J8 and J10 since 2026-12-18, J11-J15 since 2026-12-25, J16-J17
// since 2027-01-01) run
// here against this checkout, in Playwright Chromium, with every outside
// host refused (the songs are WAVs the test serves itself, sync runs on
// a local fake WebDAV server, never Dropbox).
//
//   J1  Music: shared playlist saved, song order, Next/Previous, Play
//       from song 1 (MU-ORDER1), song and position kept, Home after a
//       reload (MU-HOME)
//   J2  Music: a shared song link plays, Add to my orOS plays it in Music
//   J3  Notes: new page, edit, reload, search
//   J4  Passwords: test vault, add a login, lock, unlock, reload
//   J5  Sync: two devices on fake WebDAV, both edit one note, nothing
//       lost, no upload loop in 2 idle minutes (1366 EN only)
//   J6  Budget: 12.34 + 7.66, reload, overview 20.00
//   J7  Files: import, rename, search, reload
//   J8  To-Do: add, complete, reload
//   J10 Top bar fits (desktop, Notes, Settings open)
//   J11 Calendar: a book contract ending today shows once (CRM fixture
//       with two contracts and an own end-day event, CAL-CTR-DUP)
//   J12 Music: the Daily mix keeps its order after likes, Home and a
//       reload (MU-DAY)
//   J13 Music: the light show hears a playing stream and stops on
//       pause (MU-VIZ-BEAT)
//   J14 Notes ?standalone and inside orOS: no false sync error (UJ-1)
//   J15 Tux dark: text on accent fills in the widgets gallery is at
//       least 4.5:1 (TUX-CONTRAST)
//   J16 Calendar: an older backup imported while Calendar is closed
//       merges in and keeps the newer event, on device and in the
//       cloud (SY-IMP, fake WebDAV, 1366 EN only)
//   J17 Sync guard: Budget data a device cannot read is not uploaded
//       over the cloud copy, and the cloud's copy brings it back
//       (SY-HOLD, two devices on fake WebDAV, 1366 EN only)
// Each runs at 360x800 and 1366x768, EN and EL, unless the journey says
// otherwise (tests/journeys/flows/J*.js).
//
// They take about 9 minutes, so the everyday `node --test tests/*.test.js`
// skips them; run them with
//   OROS_JOURNEYS=all node --test tests/user-journeys.test.js
//   OROS_JOURNEYS=J3,J8      only these journeys
//   OROS_JOURNEYS_VP=360-el  only this size and language
//   OROS_JOURNEYS_OUT=dir    screenshots of failing journeys go here
// Also skipped when Playwright / Chromium is not installed; the "journeys"
// job of .github/workflows/tests.yml installs them and sets
// OROS_JOURNEYS_REQUIRED=1, so a missing browser fails there.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("./journeys/core.js");

const ROOT = path.join(__dirname, "..");
const FLOWS = path.join(__dirname, "journeys", "flows");
const WANT = (process.env.OROS_JOURNEYS || "").trim();
const ONLY = WANT === "all" ? [] : WANT.split(",").map((x) => x.trim()).filter(Boolean);
const VP_ONLY = process.env.OROS_JOURNEYS_VP || "";
const OUT = process.env.OROS_JOURNEYS_OUT || "";
const ALL_COMBOS = [["360", "en"], ["360", "el"], ["1366", "en"], ["1366", "el"]];

const journeys = fs.readdirSync(FLOWS).filter((f) => /^J\d+\.js$/.test(f))
  .sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)))
  .map((f) => require(path.join(FLOWS, f)))
  .filter((J) => !ONLY.length || ONLY.includes(J.id));

if (process.env.OROS_JOURNEYS_REQUIRED === "1" && (!C.PW || !WANT || !journeys.length)) {
  test("user journeys need Playwright Chromium", () => assert.fail("no journey ran: Playwright / Chromium " + (C.PW ? "found" : "not found") + ", OROS_JOURNEYS=" + JSON.stringify(WANT) + " (OROS_JOURNEYS_REQUIRED=1)"));
}
const skip = !WANT ? "set OROS_JOURNEYS=all to run the user journeys (about 9 min)"
  : C.PW ? false : "Playwright / Chromium not installed";

let srv, browser, base;
test.before(async () => {
  if (skip) return;
  srv = await C.serve(ROOT);
  base = "http://127.0.0.1:" + srv.address().port + "/";
  browser = await C.launch();
});
test.after(async () => {
  if (browser) await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10000))]);
  if (srv) srv.close();
});

function report(s, errors) {
  return s.steps.map((x) => "  " + x.status.padEnd(7) + " " + x.name + (x.error ? " — " + x.error : x.info ? " (" + x.info + ")" : "")).join("\n") +
    (errors.length ? "\n  page errors:\n    " + errors.join("\n    ") : "");
}

for (const J of journeys) {
  for (const [vp, lang] of (J.combos || ALL_COMBOS)) {
    if (VP_ONLY && VP_ONLY !== vp + "-" + lang) continue;
    const label = J.id + " " + vp + " " + lang;
    test(label, { skip, timeout: (J.timeout || 180000) + 60000 }, async () => {
      const s = C.stepper(label);
      const errors = [];
      const env = { base, root: ROOT, vp, lang, tag: vp + lang + Date.now().toString(36).slice(-4), browser, outDir: OUT || require("os").tmpdir(), C, errors };
      const ctx = J.custom ? null : await C.context(browser, Object.assign({ vp, lang }, J.ctx || {}));
      try {
        const page = ctx ? await ctx.newPage() : null;
        if (page) C.watch(page, errors);
        let timer;
        await Promise.race([J.run(page, s, env), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("journey timeout")), J.timeout || 180000); })])
          .catch((e) => { s.ok = false; s.steps.push({ name: "run", status: "fail", error: String(e && e.message || e).slice(0, 300) }); })
          .finally(() => clearTimeout(timer));
        if (!s.ok && page && OUT) {
          fs.mkdirSync(OUT, { recursive: true });
          await page.screenshot({ path: path.join(OUT, J.id + "-" + vp + "-" + lang + ".png") }).catch(() => {});
        }
      } finally {
        if (ctx) await ctx.close().catch(() => {});
      }
      assert.ok(s.ok, label + " failed:\n" + report(s, errors));
      assert.deepEqual(errors, [], label + ": page or console errors:\n    " + errors.join("\n    "));
    });
  }
}
