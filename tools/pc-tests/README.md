# orOS weekly PC tests (Α5)

Run on Chris's Windows PC once a week by a Remote Control session (his
approval each time), or by hand:

    powershell -NoProfile -ExecutionPolicy Bypass -File run-pc-tests.ps1

- Works only in `%USERPROFILE%\Dev\orOS-tests`. Each run's files are removed
  at the end; `reports\<date>.md` stays (the last 8).
- orOS Drive: read only (version, the app's summary, Trash and cache size,
  free space). The real install is never changed.
- REAPER: `reaper-pack.js make` writes what Studio's "Save to REAPER" writes,
  `check.lua` checks it in a second REAPER instance and saves REAPER's copy,
  `reaper-pack.js back` reads that copy into Studio again.
  NULL JSFX CLAP effects only, no media; a REAPER already open is left alone.

The script downloads `reaper-pack.js`, `check.lua` and the Studio files
`reaper-pack.js files` lists from orOS `main`, so a week's run tests the
code that is live. Tests: `tests/pc-tests-reaper-pack.test.js`,
`.github/workflows/pc-tests.yml`.
