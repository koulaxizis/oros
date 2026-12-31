// GATE-PHONE (Chris 2026-12-31 «Προχώρα», BR-PHONE v16): the orOS Android
// app keeps a hidden orOS open for orOS Gate while orOS is closed.
// phone.js runs in a VM with a fake app port: the switch exists only
// when the app says it can, turning it on announces a one-time n and
// opens the app's link inside the tap, then hands over the sync sign-in
// (PAIR-1 bundle) with the same n; it never turns on under Sensitive
// work and is turned off when Sensitive work starts. The Android side
// is checked as source: its own process and WebView folder, only
// useoros.online, the bundle sealed with a Keystore key and never in
// the trail, Off erasing everything, the manifest only in the orOS app.
// (The page side, phone host adopting the sign-in, is in gate-host.test.js.)
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const JAVA = ["android", "app", "src", "main", "java", "online", "useoros", "twa"];

function boot(opt) {
  opt = opt || {};
  const handlers = {}, timers = [], strictFns = [];
  const store = {};
  const root = {
    document: { hidden: false, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, documentElement: { lang: "en" } },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    location: { origin: "https://useoros.online", href: "" },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    crypto: require("crypto").webcrypto,
    console: { warn() {}, log() {} },
    setInterval: () => 0, clearInterval() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].fn = null; },
    JSON, Math, Date, Promise, Array, Object, String, Number, RegExp, Error, Intl, Uint8Array
  };
  root.window = root;
  root.parent = root;
  let strict = 0;
  root.orosStrict = { level: () => strict, onChange: (f) => strictFns.push(f) };
  root.orosSync = opt.sync === false ? undefined : {
    isConnected: () => true,
    pairBundle: () => Promise.resolve({ v: 1, p: "dropbox", r: "refresh", a: "wnohlxz79ie8w3e", pw: "a long test phrase" })
  };
  const ctx = vm.createContext(root);
  vm.runInContext(read("phone.js"), ctx, { filename: "phone.js" });
  const sent = [];
  const port = { postMessage: (s) => sent.push(JSON.parse(s)), close() {}, onmessage: null };
  handlers.message.forEach((fn) => fn({ ports: [port], source: null, origin: "https://useoros.online" }));
  const fromApp = (m) => port.onmessage({ data: JSON.stringify(m) });
  const setStrict = (v) => { strict = v; strictFns.forEach((f) => f()); };
  return { root, P: root.orosPhone, sent, fromApp, timers, setStrict };
}
const tick = () => new Promise((r) => setImmediate(r));

test("GATE-PHONE phone.js: no switch from an app that never said gh, nor from a single app", async () => {
  const { P, fromApp } = boot();
  assert.equal(P.gateHost.info(), null);
  fromApp({ t: "state", contacts: "ask" });                      // an older app
  assert.equal(P.gateHost.info(), null);
  fromApp({ t: "state", gh: { can: false, on: false } });         // a single app / Android 8
  assert.equal(P.gateHost.info(), null);
  await assert.rejects(P.gateHost.set(true), /gh-none/);
});

test("GATE-PHONE phone.js: on = want with n, the app's link in the tap, then the sign-in with the same n", async () => {
  const { root, P, sent, fromApp } = boot();
  fromApp({ t: "state", gh: { can: true, on: false, running: false } });
  assert.deepEqual(JSON.parse(JSON.stringify(P.gateHost.info())), { can: true, on: false, notify: false, running: false, seen: 0, batt: false });
  const done = P.gateHost.set(true);
  const want = sent.find((m) => m.t === "gate-host" && m.op === "want");
  assert.ok(want && /^[0-9a-f]{32}$/.test(want.n), "announced before the link");
  assert.equal(root.location.href, "intent://on?n=" + want.n + "#Intent;scheme=oros-gate;package=online.useoros.twa;end", "opened synchronously, inside the tap");
  await tick(); await tick();
  const on = sent.find((m) => m.t === "gate-host" && m.op === "on");
  assert.ok(on, "the sign-in follows");
  assert.equal(on.n, want.n);
  assert.equal(on.b.pw, "a long test phrase");
  assert.ok(on.seq > 0);
  fromApp({ t: "state", gh: { can: true, on: true, running: false } });
  assert.deepEqual(JSON.parse(JSON.stringify(await done)), { can: true, on: true, notify: false, running: false, seen: 0, batt: false });
});

test("GATE-PHONE phone.js: off; no answer resolves null; no sync = gh-nosync, nothing sent", async () => {
  const a = boot();
  a.fromApp({ t: "state", gh: { can: true, on: true, running: true } });
  const off = a.P.gateHost.set(false);
  assert.ok(a.sent.some((m) => m.t === "gate-host" && m.op === "off"));
  const t = a.timers.filter((x) => x.fn && x.ms === 8000).pop();
  t.fn();                                                          // the app never answered
  assert.equal(await off, null);
  const b = boot({ sync: false });
  b.fromApp({ t: "state", gh: { can: true, on: false } });
  await assert.rejects(b.P.gateHost.set(true), /gh-nosync/);
  assert.ok(!b.sent.some((m) => m.t === "gate-host"), "nothing announced without a sign-in");
  assert.equal(b.root.location.href, "");
});

test("GATE-PHONE phone.js: never on under Sensitive work; turned off when it starts", async () => {
  const { P, sent, fromApp, setStrict } = boot();
  fromApp({ t: "state", gh: { can: true, on: false } });
  setStrict(1);
  await assert.rejects(P.gateHost.set(true), /gh-strict/);
  assert.ok(!sent.some((m) => m.t === "gate-host"));
  setStrict(0);
  fromApp({ t: "state", gh: { can: true, on: true, running: true } });
  assert.ok(!sent.some((m) => m.op === "off"));
  setStrict(2);
  assert.ok(sent.some((m) => m.t === "gate-host" && m.op === "off"), "Sensitive work turns it off at once");
  const n = sent.filter((m) => m.op === "off").length;
  fromApp({ t: "state", gh: { can: true, on: true, running: true } });   // the app still said on: asked again
  assert.equal(sent.filter((m) => m.op === "off").length, n + 1);
});

test("GATE-PHONE Android: own process and WebView folder, only useoros.online, no dialogs or files", () => {
  const svc = read(...JAVA, "GateHostService.java"), app = read(...JAVA, "OrosApp.java"), gh = read(...JAVA, "GateHost.java");
  assert.match(app, /endsWith\(GateHost\.PROCESS_SUFFIX\)[\s\S]{0,120}setDataDirectorySuffix\(GateHost\.DIR_SUFFIX\)[\s\S]{0,20}return;/, "the gate process runs nothing else");
  assert.match(gh, /PROCESS_SUFFIX = ":gate"/);
  assert.match(svc, /"https"\.equals\(u\.getScheme\(\)\) && GateHost\.HOST\.equals\(u\.getHost\(\)\) && u\.getPort\(\) == -1/);
  assert.match(svc, /shouldOverrideUrlLoading[\s\S]{0,80}return !ours\(r\.getUrl\(\)\)/);
  assert.match(svc, /setAllowFileAccess\(false\)/);
  assert.match(svc, /setAllowContentAccess\(false\)/);
  assert.doesNotMatch(svc, /addJavascriptInterface/);
  for (const d of ["onJsAlert", "onJsConfirm"]) assert.match(svc, new RegExp(d + "[^\\n]*r\\.cancel\\(\\)"));
  assert.match(svc, /UA_TOKEN = "orOSGateHost\/1"/);
  assert.match(svc, /FOREGROUND_SERVICE_TYPE_SPECIAL_USE/);
  // answers like the launcher: phone:true, bg kind, the pair only to the right nonce
  assert.match(svc, /o\.put\("phone", true\)/);
  assert.match(svc, /o\.put\("kind", "bg"\)/);
  assert.match(svc, /if \(me && on\) \{[\s\S]{0,200}took[\s\S]{0,200}openPair/);
  assert.match(svc, /ServiceWorkerController\.getInstance\(\)\.setServiceWorkerClient/, "also behind orOS's service worker");
});

test("GATE-PHONE Android: the sign-in sealed with a Keystore key, never logged; Off erases everything", () => {
  const gh = read(...JAVA, "GateHost.java"), br = read(...JAVA, "PhoneBridge.java"), act = read(...JAVA, "GateHostActivity.java");
  assert.match(gh, /AndroidKeyStore/);
  assert.match(gh, /AES\/GCM\/NoPadding/);
  assert.match(gh, /getNoBackupFilesDir\(\), PAIR_FILE/);
  assert.doesNotMatch(gh, /getSharedPreferences/, "both processes read the files; no per-process cache");
  assert.match(gh, /static void disable[\s\S]{0,300}dropPair\(c\)/);
  assert.match(gh, /static void wipe[\s\S]{0,400}app_webview_" \+ DIR_SUFFIX[\s\S]{0,300}dropKey\(\)/);
  const caseGh = br.slice(br.indexOf('case "gate-host"'), br.indexOf('case "gate-host"') + 1800);
  assert.doesNotMatch(caseGh, /diag\([^)]*\bb\b[^)]*\)/, "the bundle never reaches the trail");
  assert.match(caseGh, /send\(state\(\)\)/);
  assert.match(br, /o\.put\("gh", GateHost\.info\(app\)\)/);
  assert.match(gh, /PhoneBridge\.FULL && Build\.VERSION\.SDK_INT >= 28/);
  assert.match(act, /GateHost\.wanted\(n\)/, "a link nobody announced does nothing");
});

test("GATE-PHONE manifest: the orOS app only; strings EN + EL", () => {
  const gen = read("android", "tools", "gen.js");
  assert.match(gen, /<service android:name="\.GateHostService"[\s\S]{0,120}android:process=":gate"[\s\S]{0,80}foregroundServiceType="specialUse"/);
  assert.match(gen, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/);
  assert.match(gen, /<data android:scheme="oros-gate" \/>/);
  assert.match(gen, /\["activity", "\.GateHostActivity"\], \["service", "\.GateHostService"\]/);
  assert.match(gen, /REMOVE_PERMS = \[[^\]]*"FOREGROUND_SERVICE_SPECIAL_USE"/);
  for (const v of ["values", "values-el"]) {
    const s = read("android", "app", "src", "main", "res", v, "strings.xml");
    for (const k of ["channel_gate_host", "gh_running", "gh_running_text", "gh_stop"]) assert.match(s, new RegExp('name="' + k + '"'), v + " " + k);
  }
  const core = read("settings", "core.js");
  for (const k of ["gt.host.phone", "gt.host.phone.hint", "gt.host.phone.running", "gt.host.phone.starting", "gt.host.phone.off", "gt.host.phone.nosync", "gt.host.phone.fail"]) {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
});

// GP-2 (endurance): back after boot and updates, a 15-minute check that
// starts it again or asks with a notification, Android's battery question.
test("GATE-PHONE GP-2 phone.js: seen and batt in the state; the battery question only while on and limited", () => {
  const { root, P, fromApp } = boot();
  fromApp({ t: "state", gh: { can: true, on: true, running: true, seen: 1767182400000, batt: false } });
  assert.deepEqual(JSON.parse(JSON.stringify(P.gateHost.info())), { can: true, on: true, notify: false, running: true, seen: 1767182400000, batt: false });
  assert.equal(P.gateHost.battery(), true);
  assert.equal(root.location.href, "intent://battery#Intent;scheme=oros-gate;package=online.useoros.twa;end");
  root.location.href = "";
  fromApp({ t: "state", gh: { can: true, on: true, running: true, seen: "x", batt: true } });
  assert.equal(P.gateHost.info().seen, 0, "a bad seen is no time");
  assert.equal(P.gateHost.battery(), false, "already without limits");
  fromApp({ t: "state", gh: { can: true, on: false, batt: false } });
  assert.equal(P.gateHost.battery(), false, "not while off");
  assert.equal(root.location.href, "");
});

test("GATE-PHONE GP-2 Android: boot, the 15-minute check, the stopped notice, the battery question", () => {
  const rc = read(...JAVA, "GateHostReceiver.java"), gh = read(...JAVA, "GateHost.java"), act = read(...JAVA, "GateHostActivity.java");
  const svc = read(...JAVA, "GateHostService.java"), app = read(...JAVA, "OrosApp.java"), gen = read("android", "tools", "gen.js");
  assert.match(rc, /ACTION_BOOT_COMPLETED[\s\S]{0,80}ACTION_MY_PACKAGE_REPLACED/);
  assert.match(rc, /if \(!GateHost\.state\(c\)\.optBoolean\("on"\)\) \{ disarm\(c\); return; \}/, "nothing runs while off");
  assert.match(rc, /EVERY = 15 \* 60_000L/);
  assert.match(rc, /STALE = 10 \* 60_000L/);
  assert.match(rc, /catch \(RuntimeException e\) \{[^\n]*\n\s*warn\(c\)/, "a refused start asks for a tap");
  assert.match(rc, /PendingIntent\.getForegroundService/);
  assert.match(gh, /GateHostReceiver\.arm\(c\)/);
  assert.match(gh, /GateHostReceiver\.disarm\(c\)/);
  assert.match(gh, /isIgnoringBatteryOptimizations/);
  assert.match(act, /"battery"\.equals\(d\.getHost\(\)\)/);
  assert.match(act, /GateHost\.state\(this\)\.optBoolean\("on"\) && !GateHost\.battFree\(this\)/, "only while on");
  assert.match(svc, /getBooleanExtra\("reload", false\) && GateHost\.stale\(this, GateHostReceiver\.STALE\)/);
  assert.match(app, /GateHostReceiver\.arm\(this\)/);
  assert.match(gen, /<receiver android:name="\.GateHostReceiver" android:exported="false">/);
  assert.match(gen, /REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  assert.match(gen, /\["receiver", "\.GateHostReceiver"\]\]/);
  assert.match(gen, /REMOVE_PERMS = \[[^\]]*"REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"/);
  for (const v of ["values", "values-el"]) {
    const s = read("android", "app", "src", "main", "res", v, "strings.xml");
    for (const k of ["channel_gate_host_warn", "gh_stopped", "gh_stopped_text"]) assert.match(s, new RegExp('name="' + k + '"'), v + " " + k);
  }
  const core = read("settings", "core.js");
  for (const k of ["gt.host.phone.seen", "gt.host.phone.quiet", "gt.host.phone.batt", "gt.host.phone.batt.hint"]) {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
});

// GP-3: the phone's notifications from the hidden orOS, its own switch.
test("GATE-PHONE GP-3 phone.js: setNotify = want + on with what notify; off with what; Sensitive work turns everything off", async () => {
  const { root, P, sent, fromApp, setStrict } = boot();
  fromApp({ t: "state", gh: { can: true, on: false, notify: false } });
  const done = P.gateHost.setNotify(true);
  const want = sent.find((m) => m.op === "want");
  assert.ok(want && root.location.href.indexOf("intent://on?n=" + want.n) === 0, "the app's link inside the tap");
  await tick(); await tick();
  const on = sent.find((m) => m.op === "on");
  assert.equal(on.what, "notify");
  assert.equal(on.n, want.n);
  fromApp({ t: "state", gh: { can: true, on: false, notify: true, running: true } });
  assert.equal((await done).notify, true);
  P.gateHost.setNotify(false);
  assert.ok(sent.some((m) => m.op === "off" && m.what === "notify"), "only that use");
  P.gateHost.set(false);
  assert.ok(sent.some((m) => m.op === "off" && m.what === "gate"));
  fromApp({ t: "state", gh: { can: true, on: false, notify: true, running: true } });
  setStrict(1);
  assert.ok(sent.some((m) => m.op === "off" && m.what === undefined), "Sensitive work: everything off, the notifications too");
});

test("GATE-PHONE GP-3: notifications.js sends to the app as a GET only after it said ok; Android shows them once", () => {
  const nj = read("notifications.js"), svc = read(...JAVA, "GateHostService.java"), rc = read(...JAVA, "GateHostReceiver.java");
  const gh = read(...JAVA, "GateHost.java"), br = read(...JAVA, "PhoneBridge.java"), gj = read("gate", "gate.js");
  assert.match(nj, /BG\.phone = !!\(m && \/\\borOSGateHost\\\/1\\b\/\.test\(ua\)\)/);
  assert.match(nj, /if \(BG\.phone\) \{[\s\S]{0,900}fetch\('\/__oros\/notify' \+ q/);
  assert.match(nj, /!osPrivate\(item\) && typeof item\.deepLink === 'string'/, "a private notice carries no link");
  assert.match(nj, /if \(\(!deskOrigin\(\) && !BG\.phone\) \|\| typeof fetch !== 'function'\) return;/);
  assert.match(svc, /"\/__oros\/notify"\.equals\(u\.getPath\(\)\)/);
  assert.match(svc, /if \(title == null\) \{ o\.put\("ok", on\); return json\(o\); \}/);
  assert.match(svc, /!"GET"\.equalsIgnoreCase\(r\.getMethod\(\)\) \|\| !me \|\| !on/);
  assert.match(svc, /o\.put\("notifyHost", me && GateHost\.notifyOn\(st\)\)/);
  assert.match(svc, /o\.put\("host", me && GateHost\.gateOn\(st\)\)/);
  assert.match(rc, /if \(PhoneBridge\.pageOnScreen\(\)\) return;/, "not while orOS is on screen");
  assert.match(rc, /if \(Reminders\.rings\(c, tag\)\) return;/, "not what the phone already rings");
  assert.match(rc, /VISIBILITY_PRIVATE/);
  assert.match(gh, /static boolean gateOn\(JSONObject st\) \{ return st\.optBoolean\("on"\) && st\.optBoolean\("gate", true\); \}/, "a GP-1/GP-2 state is the Gate");
  assert.match(gh, /if \(what == null \|\| \(!gate && !notify\)\) \{ disable\(c\); return; \}/, "with neither use left, everything is erased");
  assert.match(br, /else if \(what == null\) GateHost\.disable\(app\);/);
  assert.match(gj, /o\.host !== true && o\.notifyHost === true\) \{\n\s*if \(strictOn\(\)\) \{ hostSet\(false\); return false; \}\n\s*if \(isObj\(o\.pair\)\) phoneAdopt\(o\.pair\);\n\s*return false;/);
  for (const v of ["values", "values-el"]) {
    const s = read("android", "app", "src", "main", "res", v, "strings.xml");
    for (const k of ["channel_gate_host_note", "gh_running_notify", "gh_running_notify_text"]) assert.match(s, new RegExp('name="' + k + '"'), v + " " + k);
  }
  const core = read("settings", "core.js");
  for (const k of ["n.os.bg.phone", "n.os.bg.phone.hint"]) assert.equal(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
});
