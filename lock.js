// ============================================================
// orOS Core — Screen lock (lock.js, window.orosLock)
// Optional, off by default, set in Settings › Screen lock. A PIN
// or a passphrase is asked when orOS starts, after N idle minutes
// and (optional) when the page is hidden. The lock screen is a
// modal <dialog> over the whole shell: the bar, the menu, the
// desktop and every app frame turn inert behind it, while the apps
// keep running (music plays on, sync keeps syncing).
//   - Only a slow hash is kept: PBKDF2-SHA-256, 600 000 rounds,
//     16-byte random salt (as the Passwords fallback KDF), in the
//     device-local key "oros-lock". It is never synced, never in a
//     backup file, and the factory reset sweep removes it (oros-*).
//   - Forgotten PIN: the sync passphrase opens it (checked by
//     orosSync.checkPassphrase: this device's copy, else the cloud
//     blob, never applied), and the lock turns off. Last resort:
//     reset THIS device (shell hook: unsynced changes are sent first
//     when sync can, then the local wipe; the cloud stays).
//   - Fingerprint or face (LK-BIO, 2026-11-12): on Android (the orOS
//     app and the single app "orOS Passwords") the lock also opens
//     with strong biometrics, through the same native path as
//     Passwords (BR-PHONE pw-bio, phone.js orosPhone.bio, use "lock").
//     The app keeps a 32-byte secret D sealed by a per-use Keystore
//     key; this page keeps, in device-local "oros-lock-bio", a random
//     token wrapped with D (AES-256-GCM, AAD oros-lock/1/bio/<kid>).
//     Only D from the app opens it. The PIN / passphrase stays the
//     root: it is asked every 14 days, and a new fingerprint ends it.
//   - Sensitive work (STRICT, 2026-11-13, section 1b and 6,
//     window.orosStrict): a device-local mode, "on" or "hard", in
//     "oros-strict". It keeps the lock on and within its limits,
//     Hardcore takes a passphrase only and no biometrics; sync.js,
//     webpush.js, feeds/fetch.js and sw.js read the same key.
//   - App lock (APPLOCK-1, 2026-11-18, section 3b / 4b): chosen apps
//     ask the same PIN / passphrase (or fingerprint) when they open,
//     even while orOS is unlocked; device-local "oros-applock". The
//     lock itself may cover all of orOS (scope "all") or only those
//     apps (scope "apps": orOS starts without the PIN).
//   - Honest limit: it keeps people away from the screen. Anyone who
//     can read the disk, or open the browser's developer tools, gets
//     past it; the data on the device is not encrypted by it.
// Loaded by index.html right after translations.js, before sync.js
// and shell.js, so a locked start never paints the desktop and its
// keydown guard runs before the shell's shortcut handler.
// Sections:
//   1. Core (pure: config, secrets, tries; Node-tested)
//   2. Crypto
//   3. State, storage, activity
//   4. Lock screen
//   5. Public API + boot
// Versioning: orOS-wide version lives ONLY in shell.js.
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Core ----------
  var KEY = "oros-lock";             // localStorage, device-local
  var TRIES_KEY = "oros-lock-tries"; // localStorage, device-local
  var SEEN_KEY = "oros-lock-seen";   // sessionStorage: last activity while open
  var ITER = 600000;
  var ITER_MIN = 100000, ITER_MAX = 5000000;   // a crafted value must not hang the tab
  var IDLES = [0, 1, 2, 5, 10, 15, 30, 60];    // minutes; 0 = never
  var DEFAULT_IDLE = 5;
  var GRACE_MAX = 10 * 60 * 1000;    // a reload in the same tab stays open this long at most
  var FREE_TRIES = 5;
  var WAIT_BASE = 30 * 1000, WAIT_MAX = 15 * 60 * 1000;
  var PIN_RE = /^[0-9]{4,12}$/;
  var PASS_MIN = 6, SECRET_MAX = 256;
  var BIO_KEY = "oros-lock-bio";     // localStorage, device-local, never synced
  var BIO_DAYS = 14;
  var DAY = 86400000;
  var BIO_KID = /^[0-9a-f]{24}$/;
  var B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
  // Till-only device (TILL-1, Stock fair till F3): device-local
  // "oros-till" = {v:1, on:1}; sessionStorage "oros-till-owner" = "1"
  // while the owner has typed the PIN in this tab.
  var TILL_KEY = "oros-till";
  var OWNER_KEY = "oros-till-owner";

  function norm(s) {
    s = String(s == null ? "" : s);
    try { s = s.normalize("NFC"); } catch (e) {}
    return s;
  }

  // "ok", or why a new PIN / passphrase is refused.
  function secretProblem(kind, secret) {
    var s = norm(secret);
    if (kind === "pin") return PIN_RE.test(s) ? "ok" : "pin";
    if (kind !== "pass") return "kind";
    if (s.length > SECRET_MAX) return "long";
    return (s.trim().length >= PASS_MIN) ? "ok" : "short";
  }

  // The stored record → a clean config, or null (= no lock).
  function parseCfg(raw) {
    var c;
    try { c = JSON.parse(raw || "null"); } catch (e) { return null; }
    if (!c || typeof c !== "object" || c.v !== 1) return null;
    if (c.kind !== "pin" && c.kind !== "pass") return null;
    if (typeof c.salt !== "string" || typeof c.hash !== "string" || !c.salt || !c.hash) return null;
    if (typeof c.i !== "number" || c.i !== Math.floor(c.i) || c.i < ITER_MIN || c.i > ITER_MAX) return null;
    return { v: 1, kind: c.kind, salt: c.salt, hash: c.hash, i: c.i,
             idle: IDLES.indexOf(c.idle) !== -1 ? c.idle : DEFAULT_IDLE,
             hidden: c.hidden === true, scope: c.scope === "apps" ? "apps" : "all",
             info: parseInfo(c.info), look: parseLook(c.look) };
  }

  // ----- Lock-screen info (APPLOCK-1 wave 4, idea 13) -----
  // `oros-lock` field `info` = { ev, mu, nc, lt }: the next event's
  // time, music buttons, the number of notices, the light show behind
  // the clock while something plays (lt, AUDIO-1 K8). Off unless set to
  // true; never a title, a place, a song or an app's name.
  var INFO_KEYS = ["ev", "mu", "nc", "lt"];
  function parseInfo(o) {
    var out = { ev: false, mu: false, nc: false, lt: false };
    if (o && typeof o === "object" && !Array.isArray(o)) INFO_KEYS.forEach(function (k) { out[k] = o[k] === true; });
    return out;
  }
  // ----- Lock screen look (LOCKLOOK-1, video ideas 2026-11-23 #1) -----
  // `oros-lock` field `look`: "wall" (default: the person's own desktop
  // wallpaper blurred and dimmed behind the lock, a big clock in two
  // lines, a greeting with the ME v1 name, the number of notifications,
  // the battery) or "plain" (the opaque screen from before). Never the
  // apps: the dialog's backdrop stays opaque; only the wallpaper is
  // painted, from the shell's window.__orosLockWall().
  var LOOKS = ["wall", "plain"];
  function parseLook(v) { return v === "plain" ? "plain" : "wall"; }
  // What the look adds now: { wall, greet, name, nc, bat }. Under
  // Sensitive work (any level) or on a till: the blurred wallpaper and
  // the battery only (no name, no count).
  function lookShown(c, level, till) {
    var wall = !!c && parseLook(c.look) === "wall";
    var open = wall && !till && !(level && level !== "off");
    return { wall: wall, greet: wall, name: open, nc: open, bat: wall };
  }
  // W4's switches plus what the look adds (the count).
  function withLook(on, lk) {
    if (!lk || !lk.nc) return on;
    var out = on ? { ev: on.ev, mu: on.mu, nc: true, lt: on.lt } : { ev: false, mu: false, nc: true, lt: false };
    return out;
  }
  // "morning" | "afternoon" | "evening" (the Start page's and GREET-1's hours).
  function greetPart(h) { return h >= 5 && h < 12 ? "morning" : (h >= 12 && h < 18 ? "afternoon" : "evening"); }

  // What the lock screen may show now: null under Sensitive work (any
  // level) or on a till, or when nothing is switched on.
  function infoShown(c, level, till) {
    if (!c || till || (level && level !== "off")) return null;
    var i = parseInfo(c.info);
    return (i.ev || i.mu || i.nc || i.lt) ? i : null;
  }
  // The next event row → { day: 0 today | 1 tomorrow, time: "HH:MM" } or
  // null. Rows are Today rows ({ id, due, time }); only real events
  // ("ev:"), only timed ones, today from now on and tomorrow.
  function nextEvent(rows, today, tomorrow, hm) {
    var best = null;
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r.id !== "string" || r.id.indexOf("ev:") !== 0) return;
      if (typeof r.time !== "string" || !/^\d{2}:\d{2}$/.test(r.time)) return;
      var day = r.due === today ? 0 : r.due === tomorrow ? 1 : -1;
      if (day < 0 || (day === 0 && r.time < hm)) return;
      if (!best || day < best.day || (day === best.day && r.time < best.time)) best = { day: day, time: r.time };
    });
    return best;
  }

  // ----- App lock (APPLOCK-1) -----
  // Device-local "oros-applock" = { v:1, apps: { <app id>: "lock" | "hide" } }.
  // No record = no app locked. A record that cannot be read keeps every
  // app but Settings behind the PIN until it is saved again (fail
  // closed: a broken list must not open the diary).
  var APPS_KEY = "oros-applock";
  var APPS_OPEN_KEY = "oros-applock-open";   // sessionStorage: { id: left at (0 = in front) }
  var APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
  var APPS_FREE = ["settings"];              // where the list is changed: never locked
  var APPS_MAX = 300;
  var RELOCK_MS = 60000;                     // an app left alone this long locks again
  function parseApps(raw) {
    if (raw === null || raw === undefined || raw === "") return { apps: {}, broken: false };
    var o;
    try { o = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { return { apps: {}, broken: true }; }
    if (!o || typeof o !== "object" || o.v !== 1 || !o.apps || typeof o.apps !== "object" || Array.isArray(o.apps)) return { apps: {}, broken: true };
    var out = {}, n = 0;
    Object.keys(o.apps).sort().forEach(function (id) {
      var v = o.apps[id];
      if (n >= APPS_MAX || !APP_ID_RE.test(id) || APPS_FREE.indexOf(id) !== -1) return;
      if (v !== "lock" && v !== "hide") return;
      out[id] = v;
      n++;
    });
    return { apps: out, broken: false };
  }
  // "lock" | "hide" | "" for one app in a parsed list.
  function appState(list, id) {
    id = String(id || "");
    if (!list || APPS_FREE.indexOf(id) !== -1) return "";
    if (list.broken) return APP_ID_RE.test(id) ? "lock" : "";
    return list.apps[id] || "";
  }
  // The open set read from the tab: entries left more than RELOCK_MS
  // ago (or stamped in the future) are gone.
  function parseOpen(raw, now) {
    var o, out = {};
    try { o = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { return out; }
    if (!o || typeof o !== "object") return out;
    Object.keys(o).forEach(function (id) {
      var at = o[id];
      if (!APP_ID_RE.test(id) || typeof at !== "number" || !isFinite(at) || at < 0) return;
      if (at > 0 && (at > now + 1000 || now - at >= RELOCK_MS)) return;
      out[id] = at;
    });
    return out;
  }

  function parseTill(raw) {
    try {
      var o = typeof raw === "string" ? JSON.parse(raw) : raw;
      return !!(o && typeof o === "object" && o.v === 1 && o.on === 1);
    } catch (e) { return false; }
  }
  function parseTries(raw) {
    var v;
    try { v = JSON.parse(raw || "null"); } catch (e) { v = null; }
    var n = (v && typeof v.n === "number" && v.n > 0) ? Math.floor(v.n) : 0;
    var until = (v && typeof v.until === "number") ? v.until : 0;
    return { n: n, until: until };
  }

  // After FREE_TRIES wrong answers each one waits longer: 30 s, 1 min,
  // 2 min … up to 15 min.
  function afterFail(tries, now) {
    var n = tries.n + 1, until = 0;
    if (n >= FREE_TRIES) until = now + Math.min(WAIT_MAX, WAIT_BASE * Math.pow(2, n - FREE_TRIES));
    return { n: n, until: until };
  }

  // Milliseconds still to wait (a clock set back cannot stretch it
  // past WAIT_MAX).
  function waitLeft(tries, now) {
    var left = tries.until - now;
    if (left <= 0) return 0;
    return Math.min(left, WAIT_MAX);
  }

  // Does a reload find this tab still open? `seen` = last activity
  // stored in sessionStorage while it was unlocked.
  function stillOpen(cfg, seen, now) {
    if (!seen || now < seen) return false;
    var grace = cfg.idle ? Math.min(cfg.idle * 60000, GRACE_MAX) : GRACE_MAX;
    return now - seen < grace;
  }

  function sameText(a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  // The fingerprint record → a clean one, or null. iv: 12 bytes,
  // ct: a 32-byte token + the 16-byte tag (base64 64 characters).
  function parseBio(raw) {
    var r;
    try { r = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!r || typeof r !== "object" || r.v !== 1) return null;
    if (typeof r.kid !== "string" || !BIO_KID.test(r.kid)) return null;
    if (typeof r.iv !== "string" || r.iv.length !== 16 || !B64_RE.test(r.iv)) return null;
    if (typeof r.ct !== "string" || r.ct.length !== 64 || !B64_RE.test(r.ct)) return null;
    if (typeof r.at !== "number" || !isFinite(r.at) || r.at <= 0) return null;
    return { v: 1, kid: r.kid, iv: r.iv, ct: r.ct, at: r.at };
  }

  // May the fingerprint open it now? "none" (no record), "days" (the
  // PIN / passphrase was last typed more than 14 days ago, or the clock
  // says it was typed in the future), "ok".
  function bioDue(rec, now) {
    if (!rec) return "none";
    if (rec.at > now + DAY || now - rec.at > BIO_DAYS * DAY) return "days";
    return "ok";
  }

  // ---------- 1b. Sensitive work (STRICT, 2026-11-13) ----------
  // A device-local mode (Settings › Sensitive work) that tightens the
  // lock and switches off what can leak. Two levels: "on" (normal) and
  // "hard" (Hardcore: no conveniences, nothing leaves except to the
  // sync cloud). Record in "oros-strict": { v:1, level, at, prev }
  // where prev = the lock's idle / hidden and the push switch before it
  // was turned on (restored when it is turned off).
  var STRICT_KEY = "oros-strict";
  var STRICT_CAPS = {
    on:   { idle: 2, hidden: true, pass: false, bio: true,  grace: true,  relay: false, links: true  },
    hard: { idle: 1, hidden: true, pass: true,  bio: false, grace: false, relay: false, links: false }
  };
  function parseStrict(raw) {
    var s;
    try { s = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!s || typeof s !== "object" || s.v !== 1) return null;
    if (s.level !== "on" && s.level !== "hard") return null;
    var p = (s.prev && typeof s.prev === "object") ? s.prev : {};
    return { v: 1, level: s.level, at: typeof s.at === "number" && isFinite(s.at) ? s.at : 0,
             prev: { idle: IDLES.indexOf(p.idle) !== -1 ? p.idle : DEFAULT_IDLE,
                     hidden: p.hidden === true, push: p.push === true } };
  }
  function strictCaps(level) { return STRICT_CAPS[level] || null; }
  // The lock config with the level's limits applied (a new object), or
  // the same object when it already keeps them.
  function clampCfg(c, level) {
    var k = strictCaps(level);
    if (!c || !k) return c;
    var idle = (c.idle === 0 || c.idle > k.idle) ? k.idle : c.idle;
    if (idle === c.idle && c.hidden === k.hidden && c.scope !== "apps") return c;
    var out = {};
    for (var f in c) if (Object.prototype.hasOwnProperty.call(c, f)) out[f] = c[f];
    out.idle = idle;
    out.hidden = k.hidden;
    if (out.scope === "apps") out.scope = "all";     // Sensitive work locks all of orOS
    return out;
  }
  // Would this lock option loosen the level's limits?
  function loosens(level, name, value) {
    var k = strictCaps(level);
    if (!k) return false;
    if (name === "idle") return Number(value) === 0 || Number(value) > k.idle;
    if (name === "hidden") return !value;
    if (name === "scope") return value === "apps";
    return false;
  }

  // Duress secret (STRICT-2, oros-lock-duress): read defensively, an odd
  // record is no duress secret; cloud wipe only when it says true.
  function parseDuress(raw) {
    var d;
    try { d = JSON.parse(raw || "null"); } catch (e) { return null; }
    if (!d || d.v !== 1 || (d.kind !== "pin" && d.kind !== "pass") || typeof d.salt !== "string" || typeof d.hash !== "string" || !d.hash) return null;
    if (typeof d.i !== "number" || d.i < ITER_MIN || d.i > ITER_MAX) return null;
    return { v: 1, kind: d.kind, salt: d.salt, hash: d.hash, i: d.i, cloud: d.cloud === true };
  }

  // Dead-man switch (STRICT-3, oros-strict-dms): {v:1, days, alive}.
  // alive = the last real unlock; a record from a clock far ahead is
  // not due (a wrong clock must not wipe), the next unlock resets it.
  var DMS_DAYS = [1, 3, 7, 14, 30];
  function parseDms(raw) {
    var d;
    try { d = JSON.parse(raw || "null"); } catch (e) { return null; }
    if (!d || d.v !== 1 || DMS_DAYS.indexOf(d.days) === -1 || typeof d.alive !== "number" || !isFinite(d.alive) || d.alive <= 0) return null;
    return { v: 1, days: d.days, alive: d.alive };
  }
  function dmsDue(d, now) {
    return !!d && now - d.alive > d.days * 86400000;
  }

  var Core = {
    BIO_KEY: BIO_KEY, BIO_DAYS: BIO_DAYS, parseBio: parseBio, bioDue: bioDue,
    KEY: KEY, TILL_KEY: TILL_KEY, TRIES_KEY: TRIES_KEY, SEEN_KEY: SEEN_KEY, ITER: ITER, IDLES: IDLES,
    DEFAULT_IDLE: DEFAULT_IDLE, FREE_TRIES: FREE_TRIES, WAIT_MAX: WAIT_MAX, GRACE_MAX: GRACE_MAX,
    norm: norm, secretProblem: secretProblem, parseCfg: parseCfg, parseTries: parseTries, parseTill: parseTill,
    afterFail: afterFail, waitLeft: waitLeft, stillOpen: stillOpen, sameText: sameText,
    STRICT_KEY: STRICT_KEY, parseStrict: parseStrict, strictCaps: strictCaps, clampCfg: clampCfg, loosens: loosens,
    parseDuress: parseDuress, DMS_DAYS: DMS_DAYS, parseDms: parseDms, dmsDue: dmsDue,
    APPS_KEY: APPS_KEY, APPS_OPEN_KEY: APPS_OPEN_KEY, APPS_FREE: APPS_FREE, RELOCK_MS: RELOCK_MS,
    parseApps: parseApps, appState: appState, parseOpen: parseOpen,
    parseInfo: parseInfo, infoShown: infoShown, nextEvent: nextEvent,
    LOOKS: LOOKS, parseLook: parseLook, lookShown: lookShown, withLook: withLook, greetPart: greetPart
  };

  // ---------- 2. Crypto ----------
  function subtle() {
    var c = root && root.crypto;
    return (c && c.subtle && typeof root.TextEncoder === "function") ? c.subtle : null;
  }
  function b64(buf) {
    var a = new Uint8Array(buf), s = "";
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return root.btoa(s);
  }
  function unb64(s) {
    var bin = root.atob(s), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  function derive(secret, salt, iter) {
    var S = subtle();
    if (!S) return Promise.reject(new Error("no-crypto"));
    var bytes = new root.TextEncoder().encode(norm(secret));
    return S.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return S.deriveBits({ name: "PBKDF2", salt: salt, iterations: iter, hash: "SHA-256" }, k, 256);
    }).then(b64);
  }
  // A new record for `secret` (keeps the given idle / hidden choices).
  function makeCfg(kind, secret, prev) {
    var salt = new Uint8Array(16);
    root.crypto.getRandomValues(salt);
    return derive(secret, salt, ITER).then(function (hash) {
      return { v: 1, kind: kind, salt: b64(salt), hash: hash, i: ITER,
               idle: prev ? prev.idle : DEFAULT_IDLE, hidden: prev ? prev.hidden : false,
               scope: prev && prev.scope === "apps" ? "apps" : "all",
               info: parseInfo(prev ? prev.info : null), look: parseLook(prev ? prev.look : null) };
    });
  }
  function matches(cfg, secret) {
    var salt;
    try { salt = unb64(cfg.salt); } catch (e) { return Promise.resolve(false); }
    return derive(secret, salt, cfg.i).then(function (h) { return sameText(h, cfg.hash); });
  }
  Core.makeCfg = makeCfg;
  Core.matches = matches;

  function bioAad(kid) { return new root.TextEncoder().encode("oros-lock/1/bio/" + kid); }
  function bioKey(d, use) {
    return subtle().importKey("raw", d, { name: "AES-GCM" }, false, [use]);
  }
  // A new record: a random token wrapped with the app's secret D.
  function bioWrap(kid, d, now) {
    if (!subtle() || !BIO_KID.test(String(kid)) || !d || d.length !== 32) return Promise.reject(new Error("bio-failed"));
    var iv = new Uint8Array(12), tok = new Uint8Array(32);
    root.crypto.getRandomValues(iv);
    root.crypto.getRandomValues(tok);
    return bioKey(d, "encrypt").then(function (k) {
      return subtle().encrypt({ name: "AES-GCM", iv: iv, additionalData: bioAad(kid) }, k, tok);
    }).then(function (ct) {
      tok.fill(0);
      return { v: 1, kid: kid, iv: b64(iv), ct: b64(ct), at: now };
    });
  }
  // Does D open this record? (AES-GCM's tag: a wrong D, kid or a
  // changed record answers false.)
  function bioOpens(rec, d) {
    if (!subtle() || !rec || !d || d.length !== 32) return Promise.resolve(false);
    var iv, ct;
    try { iv = unb64(rec.iv); ct = unb64(rec.ct); } catch (e) { return Promise.resolve(false); }
    return bioKey(d, "decrypt").then(function (k) {
      return subtle().decrypt({ name: "AES-GCM", iv: iv, additionalData: bioAad(rec.kid) }, k, ct);
    }).then(function (tok) { new Uint8Array(tok).fill(0); return true; }, function () { return false; });
  }
  Core.bioWrap = bioWrap;
  Core.bioOpens = bioOpens;
  Core.unb64 = function (s) { return unb64(s); };

  if (typeof module !== "undefined" && module.exports) module.exports = Core;
  if (!root || !root.document || root.orosLock) return;

  // ---------- 3. State, storage, activity ----------
  var doc = root.document;
  var cfg = null;
  var locked = false;
  var busy = false;
  var lastActive = Date.now();
  var listeners = [];
  var hooks = { reset: null, recovered: null, duress: null, deadman: null, travel: null };
  var bc = null;

  function load() {
    try { cfg = parseCfg(root.localStorage.getItem(KEY)); } catch (e) { cfg = null; }
    // Sensitive work: the lock keeps the level's limits, whatever an
    // older copy of orOS or another tab wrote.
    var lv = strictLevel();
    if (cfg && lv !== "off") {
      var c2 = clampCfg(cfg, lv);
      if (c2 !== cfg) { try { root.localStorage.setItem(KEY, JSON.stringify(c2)); } catch (e) {} cfg = parseCfg(JSON.stringify(c2)); }
    }
    return cfg;
  }
  function strictRec() {
    try { return parseStrict(root.localStorage.getItem(STRICT_KEY)); } catch (e) { return null; }
  }
  // "off" | "on" | "hard"
  function strictLevel() { var r = strictRec(); return r ? r.level : "off"; }
  // Duress PIN (STRICT-2): a second PIN / passphrase of the lock's kind,
  // only while Sensitive work is on. Typed on the lock screen it wipes
  // (shell hook duress(cloud)): this device only, or also the cloud.
  // Device-local "oros-lock-duress" = { v:1, kind, salt, hash, i, cloud }.
  var DURESS_KEY = "oros-lock-duress";
  var DMS_KEY = "oros-strict-dms";
  function dmsRec() {
    try { return parseDms(root.localStorage.getItem(DMS_KEY)); } catch (e) { return null; }
  }
  function dmsWrite(d) {
    try {
      if (d) root.localStorage.setItem(DMS_KEY, JSON.stringify(d));
      else root.localStorage.removeItem(DMS_KEY);
      return true;
    } catch (e) { return false; }
  }
  // Live only while the mode and the lock are on.
  function dmsLive() {
    return (strictRec() && load()) ? dmsRec() : null;
  }
  var dmsFired = false;
  function dmsCheck() {
    if (dmsFired || resetting || typeof hooks.deadman !== "function") return;
    if (!dmsDue(dmsLive(), Date.now())) return;
    dmsFired = true;
    resetting = true;
    try { hooks.deadman(); } catch (e) {}
  }
  function duressRec() {
    try { return parseDuress(root.localStorage.getItem(DURESS_KEY)); } catch (e) { return null; }
  }
  function duressWrite(d) {
    try {
      if (d) root.localStorage.setItem(DURESS_KEY, JSON.stringify(d));
      else root.localStorage.removeItem(DURESS_KEY);
      return true;
    } catch (e) { return false; }
  }
  // Live only with the mode on and the lock of the same kind.
  function duressLive() {
    var d = duressRec(), c = cfg || load();
    return (d && c && d.kind === c.kind && strictRec()) ? d : null;
  }
  function save(c) {
    try {
      if (c) root.localStorage.setItem(KEY, JSON.stringify(c));
      else root.localStorage.removeItem(KEY);
    } catch (e) { return false; }
    cfg = c ? parseCfg(JSON.stringify(c)) : null;
    return true;
  }
  function tries() {
    try { return parseTries(root.localStorage.getItem(TRIES_KEY)); } catch (e) { return { n: 0, until: 0 }; }
  }
  function failOnce() {
    try { root.localStorage.setItem(TRIES_KEY, JSON.stringify(afterFail(tries(), Date.now()))); } catch (e) {}
  }
  function clearTries() {
    try { root.localStorage.removeItem(TRIES_KEY); } catch (e) {}
  }
  function waitMs() { return waitLeft(tries(), Date.now()); }

  function markSeen() {
    if (locked || !cfg) return;
    try { root.sessionStorage.setItem(SEEN_KEY, String(lastActive)); } catch (e) {}
  }
  function clearSeen() {
    try { root.sessionStorage.removeItem(SEEN_KEY); } catch (e) {}
  }

  // Till-only device. Never inside a single app (?solo=): there the
  // lock asks the PIN as always. The till needs the lock: without a
  // PIN there is no owner to tell apart from the helper.
  var IN_SOLO = (function () { try { return /[?&]solo=/.test(root.location.search); } catch (e) { return false; } })();
  function tillSet() {
    try { return !IN_SOLO && parseTill(root.localStorage.getItem(TILL_KEY)); } catch (e) { return false; }
  }
  function tillOn() { return !!(cfg && tillSet()); }
  function isOwner() {
    try { return root.sessionStorage.getItem(OWNER_KEY) === "1"; } catch (e) { return false; }
  }
  function setOwner(on) {
    try {
      if (on) root.sessionStorage.setItem(OWNER_KEY, "1");
      else root.sessionStorage.removeItem(OWNER_KEY);
    } catch (e) {}
  }
  // The till is in front: only Stock's till shows, nothing locks.
  function tillActive() { return tillOn() && !isOwner(); }

  // ----- 3b. App lock (APPLOCK-1) -----
  // Which apps ask the PIN (device-local list) and which of them are
  // open in this tab (sessionStorage, so an update reload keeps them).
  function appsList() {
    var raw = null;
    try { raw = root.localStorage.getItem(APPS_KEY); } catch (e) { raw = "x"; }   // storage refused: fail closed
    return parseApps(raw);
  }
  function appsWrite(apps) {
    try {
      if (!apps || !Object.keys(apps).length) root.localStorage.removeItem(APPS_KEY);
      else root.localStorage.setItem(APPS_KEY, JSON.stringify({ v: 1, apps: apps }));
      return true;
    } catch (e) { return false; }
  }
  // Configured: "lock" | "hide" | "" (nothing is locked without the lock).
  function appIs(id) { return cfg || load() ? appState(appsList(), id) : ""; }
  function openGet() {
    try { return parseOpen(root.sessionStorage.getItem(APPS_OPEN_KEY), Date.now()); } catch (e) { return {}; }
  }
  function openPut(o) {
    try {
      if (o && Object.keys(o).length) root.sessionStorage.setItem(APPS_OPEN_KEY, JSON.stringify(o));
      else root.sessionStorage.removeItem(APPS_OPEN_KEY);
    } catch (e) {}
  }
  // May the app show now? Not locked, or unlocked in this tab and not
  // left alone for a minute; never while the whole lock is up.
  function appAllowed(id) {
    id = String(id || "");
    if (!appIs(id)) return true;
    if (locked) return false;
    return Object.prototype.hasOwnProperty.call(openGet(), id);
  }
  // all = true: every unlocked app (idle in scope "apps", Lock apps
  // now); false: only the ones in the background.
  function appsRelock(all) {
    var o = openGet(), n = {}, changed = false;
    Object.keys(o).forEach(function (id) {
      if (all || o[id] > 0) changed = true;
      else n[id] = o[id];
    });
    if (!changed) return false;
    openPut(n);
    emit();
    return true;
  }

  function emit() {
    listeners.slice().forEach(function (fn) {
      try { fn(); } catch (e) {
        // A closed app frame that never unsubscribed: drop it.
        var i = listeners.indexOf(fn);
        if (i !== -1) listeners.splice(i, 1);
      }
    });
  }

  // Activity anywhere: the shell and every same-origin app frame
  // (frames are hooked on each tick; a reloaded frame is a new
  // window, so it is hooked again).
  var ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"];
  function poke() { if (!locked) lastActive = Date.now(); }
  function hookWin(w) {
    try {
      if (!w || w.__orosLockHooked) return;
      w.__orosLockHooked = true;
      ACTIVITY.forEach(function (ev) { w.addEventListener(ev, poke, { capture: true, passive: true }); });
    } catch (e) {}
  }
  function hookFrames(d, depth) {
    if (depth > 2) return;
    var fr;
    try { fr = d.querySelectorAll("iframe"); } catch (e) { return; }
    for (var i = 0; i < fr.length; i++) {
      try {
        var w = fr[i].contentWindow;
        if (w && w.document) { hookWin(w); hookFrames(w.document, depth + 1); }
      } catch (e) { /* another origin */ }
    }
  }

  // ----- Fingerprint or face (LK-BIO) -----
  // The computer (wave 2): orOS Portable, the desktop apps and orOS USB.
  // Their System extension marks the page with data-oros-sys-bio and
  // passes the DOM event "oros-bio" {n, op, kid, text} to the native host
  // (Windows Hello or fprintd); "oros-bio-done" {n, ok, …} answers. Same
  // shape as orosPhone.bio, so the rest of this file uses either.
  var desk = (function () {
    var info = null, waits = {}, subs = [];
    function fire() { subs.slice().forEach(function (fn) { try { fn(); } catch (e) {} }); }
    function on() {
      try { return doc.documentElement.getAttribute("data-oros-sys-bio") === "1"; } catch (e) { return false; }
    }
    function nonce() {
      var b = new Uint8Array(16), s = "";
      root.crypto.getRandomValues(b);
      for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
      return s;
    }
    doc.addEventListener("oros-bio-done", function (ev) {
      var r = null;
      try { r = JSON.parse(String(ev.detail)); } catch (e) { return; }
      var w = r && typeof r.n === "string" ? waits[r.n] : null;
      if (!w) return;
      delete waits[r.n];
      clearTimeout(w.timer);
      w.done(r);
    });
    function ask(op, kid, text) {
      return new Promise(function (done) {
        if (!on()) { done({ ok: false, error: "unavailable" }); return; }
        var n = nonce();
        waits[n] = { done: done, timer: setTimeout(function () {
          if (waits[n]) { delete waits[n]; done({ ok: false, error: "timeout" }); }
        }, op === "seal" || op === "open" ? 150000 : 15000) };
        try {
          doc.dispatchEvent(new root.CustomEvent("oros-bio", { detail: JSON.stringify({ n: n, op: op, kid: kid || "", text: text || "" }) }));
        } catch (e) { delete waits[n]; done({ ok: false, error: "unavailable" }); }
      });
    }
    function refresh() {
      if (!on()) return false;
      ask("state").then(function (r) {
        if (!r.ok) return;
        info = { can: /^(ok|none|no-hw)$/.test(r.can) ? r.can : "no-hw",
                 kind: r.kind === "hello" ? "hello" : "finger",
                 kids: (Array.isArray(r.kids) ? r.kids : []).filter(function (k) { return BIO_KID.test(String(k)); }).slice(0, 16) };
        fire();
      });
      return true;
    }
    function secret(op, kid) {
      return ask(op, kid, t("lock.bio.prompt")).then(function (r) {
        refresh();
        if (r.ok && typeof r.d === "string" && /^[A-Za-z0-9+/]{43}=$/.test(r.d)) return r.d;
        var c = /^[a-z-]{1,20}$/.test(String(r.error)) ? r.error : "failed";
        throw new Error("bio-" + (c === "no-hw" ? "unavailable" : c));
      });
    }
    // The extension sets its mark after the page loads.
    try {
      new root.MutationObserver(function () { if (on() && !info) refresh(); fire(); })
        .observe(doc.documentElement, { attributes: true, attributeFilter: ["data-oros-sys-bio"] });
    } catch (e) {}
    return {
      available: on,
      info: function () { return info; },
      refresh: refresh,
      seal: function (kid) { return secret("seal", kid); },
      open: function (kid) { return secret("open", kid); },
      clear: function (kid) { if (!BIO_KID.test(String(kid))) return false; ask("clear", kid).then(refresh); return true; },
      onChange: function (fn) {
        subs.push(fn);
        return function () { var i = subs.indexOf(fn); if (i !== -1) subs.splice(i, 1); };
      }
    };
  })();
  var deskSource = { bio: desk, onChange: desk.onChange, desk: true };

  // The phone: phone.js (orosPhone.bio), in this window; it loads after
  // this file, so it is looked up when needed. A computer with the System
  // extension uses desk.
  function phone() {
    var p = root.orosPhone;
    try {
      if (p && p.bio && typeof p.bio.available === "function" && typeof p.bio.open === "function" && p.bio.available()) return p;
    } catch (e) {}
    if (desk.available()) return deskSource;
    try { return (p && p.bio && typeof p.bio.available === "function" && typeof p.bio.open === "function") ? p : null; }
    catch (e) { return null; }
  }
  // "phone", "hello" (Windows Hello) or "finger" (fprintd).
  function bioKind() {
    var p = phone();
    if (!p || !p.desk) return "phone";
    var i = desk.info();
    return i ? i.kind : "finger";
  }
  function bioLinked() { var p = phone(); try { return !!(p && p.bio.available()); } catch (e) { return false; } }
  function bioInfo() { var p = phone(); try { return p ? p.bio.info() : null; } catch (e) { return null; } }
  function bioRec() {
    try { return parseBio(root.localStorage.getItem(BIO_KEY)); } catch (e) { return null; }
  }
  function bioStore(r) {
    try {
      if (r) root.localStorage.setItem(BIO_KEY, JSON.stringify(r));
      else root.localStorage.removeItem(BIO_KEY);
      return true;
    } catch (e) { return false; }
  }
  // Ends fingerprint unlock here: the record and the app's secret.
  function bioForget() {
    var r = bioRec(), p = phone();
    bioStore(null);
    if (r && p) { try { p.bio.clear(r.kid); } catch (e) {} }
  }
  // The PIN / passphrase was typed: the 14 days count from now.
  function bioTyped() {
    var r = bioRec();
    if (r) { r.at = Date.now(); bioStore(r); }
  }
  // The app holds the secret, and the 14 days have not run out.
  function bioReady() {
    if (strictLevel() === "hard") return false;     // Hardcore: the PIN / passphrase only
    var r = bioRec(), info = bioInfo();
    return !!(cfg && r && !tillActive() && bioLinked() && info && info.can === "ok" &&
              info.kids.indexOf(r.kid) >= 0 && bioDue(r, Date.now()) === "ok");
  }
  function bioKid() {
    var b = new Uint8Array(12), s = "";
    root.crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  // "invalidated" (a new fingerprint), "none" (the app lost its
  // secret), "wrong" (the secret does not open the record) end it.
  function bioCode(e) {
    var c = String((e && e.message) || "").replace(/^bio-/, "");
    return /^(cancel|lockout|invalidated|none|wrong|timeout|unavailable)$/.test(c) ? c : "failed";
  }
  // The phone's answers repaint the lock screen and Settings; only a
  // change of what it says about fingerprints counts.
  var bioSeen = "", bioOff = null, bioTries = 0;
  function bioChanged() {
    var now = JSON.stringify([bioLinked(), bioInfo()]);
    if (now === bioSeen) return;
    bioSeen = now;
    if (ui && !ui.bioBusy) fillBio();
    if (appUi && !appUi.busy) appFillBio();
    emit();
  }
  desk.onChange(bioChanged);
  function bioWatch() {
    if (bioOff) return;
    var p = root.orosPhone;
    if (!p || typeof p.onChange !== "function") return;
    bioOff = p.onChange(bioChanged);
    bioSeen = JSON.stringify([bioLinked(), bioInfo()]);
    // The port may have come before this watch: the lock screen asks now.
    if (ui && !ui.bioBusy) fillBio();
  }
  // phone.js loads after this file and the app's port comes later:
  // look for it for a while after boot.
  var bioTimer = setInterval(function () {
    bioWatch();
    if (bioOff || ++bioTries > 60) { clearInterval(bioTimer); bioTimer = null; }
  }, 500);

  function idleDue() {
    return !!(cfg && cfg.idle && Date.now() - lastActive >= cfg.idle * 60000);
  }
  // An app left a minute ago locks again now: listeners repaint (the
  // shell hides a hidden app again, W2).
  function appsExpire() {
    var raw = null;
    try { raw = root.sessionStorage.getItem(APPS_OPEN_KEY); } catch (e) { return; }
    if (!raw) return;
    var o = openGet(), had = {};
    try { had = JSON.parse(raw) || {}; } catch (e) { had = {}; }
    if (Object.keys(had).length === Object.keys(o).length) return;
    openPut(o);
    emit();
  }
  function tick() {
    if (!cfg || locked) return;
    appsExpire();
    hookFrames(doc, 0);
    if (idleDue() && (lock("idle") || cfg.scope !== "apps")) return;   // scope "apps": the apps lock again, orOS stays open
    markSeen();
  }

  // ---------- 4. Lock screen ----------
  function lang() {
    var I = root.orosI18n;
    var l = root.orosLang || (I && typeof I.lang === "function" ? I.lang() : null);
    if (!l) { try { l = root.localStorage.getItem("oros-lang"); } catch (e) {} }
    return l || "en";
  }
  function t(key, vars) {
    var T = root.OROS_TRANSLATIONS || { en: {} }, l = lang(), tbl = T[l];
    if (!tbl && root.orosI18n && typeof root.orosI18n.table === "function") {
      try { tbl = root.orosI18n.table(T, "shell", l); } catch (e) { tbl = null; }
    }
    var s = (tbl && tbl[key] !== undefined) ? tbl[key] : (T.en && T.en[key] !== undefined ? T.en[key] : key);
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(String(vars[k])); });
    return s;
  }
  function locale() {
    var I = root.orosI18n;
    try { if (I && typeof I.locale === "function") return I.locale(lang()); } catch (e) {}
    return lang() === "el" ? "el-GR" : "en-GB";
  }

  var LOCK_SVG = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/></svg>';

  var ui = null;           // { dlg, … } while locked
  var inerted = [];
  var watcher = null;
  var clockTimer = null;
  var view = "main";       // "main" | "forgot"
  var resetArmed = 0, resetting = false;

  function node(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function inertOne(n) {
    if (!n || n.nodeType !== 1 || (ui && n === ui.dlg)) return;
    if (n.tagName === "SCRIPT" || n.tagName === "STYLE") return;
    if (n.hasAttribute("inert")) return;
    n.setAttribute("inert", "");
    inerted.push(n);
  }
  // Another modal dialog opened after the lock would sit above it in
  // the top layer: put the lock back on top.
  function restack() {
    if (!ui || !ui.modal) return;
    ui.restacking = true;
    try { ui.dlg.close(); ui.dlg.showModal(); } catch (e) {}
    ui.restacking = false;
    focusField();
  }
  function guardStart() {
    Array.prototype.forEach.call(doc.body.children, inertOne);
    if (typeof root.MutationObserver !== "function") return;
    watcher = new root.MutationObserver(function (muts) {
      var again = false;
      muts.forEach(function (m) {
        if (m.type === "childList" && m.target === doc.body) {
          Array.prototype.forEach.call(m.addedNodes, inertOne);
        }
        if (m.type === "attributes" && m.target !== (ui && ui.dlg) &&
            m.target.tagName === "DIALOG" && m.target.hasAttribute("open")) again = true;
      });
      if (again) restack();
    });
    watcher.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
  }
  function guardStop() {
    if (watcher) { watcher.disconnect(); watcher = null; }
    inerted.forEach(function (n) { n.removeAttribute("inert"); });
    inerted = [];
  }

  // Focus that sits inside an app frame leaves it (the frame is inert
  // from now on, but a caret could still blink there).
  function blurAll() {
    try {
      var ae = doc.activeElement;
      if (ae && ae.tagName === "IFRAME") {
        var inner = ae.contentWindow.document.activeElement;
        if (inner && inner.blur) inner.blur();
      }
      if (ae && ae.blur) ae.blur();
    } catch (e) {}
  }

  function focusField() {
    if (!ui) return;
    var f = view === "forgot" ? (ui.recInput || ui.rbtn) : (ui.bioBtn && !ui.bioBtn.disabled ? ui.bioBtn : ui.input);
    if (f && !f.disabled) { try { f.focus(); } catch (e) {} }
  }

  function paintClock() {
    if (!ui) return;
    var d = new Date(), loc = locale();
    if (ui.look && ui.look.wall) paintGreet(d);
    try {
      if (ui.hh) {
        // LOCKLOOK-1: hours over minutes (a 12-hour locale's am/pm small
        // under them).
        var parts = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit" }).formatToParts(d);
        var hh = "", mm = "", ap = "";
        parts.forEach(function (p) {
          if (p.type === "hour") hh = p.value;
          else if (p.type === "minute") mm = p.value;
          else if (p.type === "dayPeriod") ap = p.value;
        });
        if (!hh || !mm) throw new Error("parts");
        ui.hh.textContent = hh;
        ui.mm.textContent = mm;
        ui.ap.textContent = ap;
        ui.ap.hidden = !ap;
      } else {
        ui.time.textContent = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
      }
      ui.date.textContent = d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" });
    } catch (e) {
      if (ui.hh) { ui.hh.textContent = d.toTimeString().slice(0, 2); ui.mm.textContent = d.toTimeString().slice(3, 5); ui.ap.hidden = true; }
      else ui.time.textContent = d.toTimeString().slice(0, 5);
    }
  }
  // LOCKLOOK-1: "Good evening, <name>" (no name under Sensitive work or on
  // a till), and the battery when the browser tells it.
  function paintGreet(d) {
    if (!ui || !ui.greet) return;
    var lk = lookShown(cfg, strictLevel(), tillOn()), name = "";
    if (lk.name) { try { var M = root.orosMe; name = M && typeof M.name === "function" ? String(M.name() || "").slice(0, 60) : ""; } catch (e) { name = ""; } }
    ui.greet.textContent = t("greet." + greetPart(d.getHours())) + (name ? ", " + name : "");
  }
  function paintBat() {
    if (!ui || !ui.bat) return;
    var b = ui.batRec;
    if (!b || typeof b.level !== "number" || !isFinite(b.level)) { ui.bat.hidden = true; ui.bat.textContent = ""; return; }
    var pc = Math.max(0, Math.min(100, Math.round(b.level * 100)));
    ui.bat.hidden = false;
    ui.bat.textContent = t(b.charging ? "lock.look.batCharging" : "lock.look.bat", { n: pc });
  }
  // navigator.getBattery() once per lock; followed while locked.
  function watchBat() {
    var nav = root.navigator, U = ui;
    if (!U || !U.bat || !nav || typeof nav.getBattery !== "function") return;
    try {
      nav.getBattery().then(function (b) {
        if (ui !== U || !b) return;
        U.batRec = b;
        U.batOff = function () {
          ["levelchange", "chargingchange"].forEach(function (ev) { try { b.removeEventListener(ev, paintBat); } catch (e) {} });
        };
        ["levelchange", "chargingchange"].forEach(function (ev) { try { b.addEventListener(ev, paintBat); } catch (e) {} });
        paintBat();
      }, function () {});
    } catch (e) {}
  }
  // The desktop's own wallpaper (a CSS background from the shell), never
  // a picture of the apps. Nothing when the shell gives none.
  function paintWall(bg) {
    var W = root.__orosLockWall, css = "";
    try { css = typeof W === "function" ? String(W() || "") : ""; } catch (e) { css = ""; }
    if (css.length > 4000 || /[;{}<>]|expression\s*\(|javascript:/i.test(css)) css = "";
    if (css) bg.style.background = css;
    if (!bg.style.background) bg.style.background = "var(--bg-desktop, var(--bg))";
  }

  function say(el, key, kind, vars) {
    if (!el) return;
    el.textContent = key ? t(key, vars) : "";
    el.className = "lk-msg" + (kind ? " lk-" + kind : "");
  }
  function sayWait(el) {
    var s = Math.ceil(waitMs() / 1000);
    if (s > 90) say(el, "lock.msg.waitMin", "err", { n: Math.ceil(s / 60) });
    else say(el, "lock.msg.wait", "err", { n: s });
  }

  function secretField(id, kind) {
    var inp = node("input", "lk-input");
    inp.id = id;
    inp.type = "password";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    if (kind === "pin") {
      inp.inputMode = "numeric";
      inp.maxLength = 12;
      inp.setAttribute("pattern", "[0-9]*");
    } else {
      inp.maxLength = SECRET_MAX;
    }
    return inp;
  }

  function build() {
    var dlg = node("dialog", "lk");
    dlg.id = "oros-lock";
    dlg.setAttribute("aria-labelledby", "oros-lock-title");
    var look = lookShown(cfg, strictLevel(), tillOn());
    var lkBg = null, hh = null, mm = null, ap = null, greet = null, bat = null;
    if (look.wall) {
      dlg.classList.add("lk-wall");
      lkBg = node("div", "lk-bg");
      lkBg.setAttribute("aria-hidden", "true");
      paintWall(lkBg);
      dlg.appendChild(lkBg);
    }
    var box = node("div", "lk-box");
    var clock = node("div", "lk-clock");
    var time = node("div", "lk-time");
    if (look.wall) {
      time.classList.add("lk-time-big");
      hh = node("span", "lk-hh");
      mm = node("span", "lk-mm");
      ap = node("span", "lk-ap");
      ap.hidden = true;
      time.appendChild(hh);
      time.appendChild(mm);
      time.appendChild(ap);
    }
    var date = node("div", "lk-date");
    clock.appendChild(time);
    clock.appendChild(date);
    if (look.greet) { greet = node("p", "lk-greet"); clock.appendChild(greet); }
    box.appendChild(clock);
    var info = buildInfo();
    box.appendChild(info.box);
    if (look.bat) {
      bat = node("p", "lk-info-line lk-bat");
      bat.hidden = true;
      box.appendChild(bat);
    }
    var ico = node("div", "lk-ico");
    ico.innerHTML = LOCK_SVG;                          // static icon
    box.appendChild(ico);
    var title = node("h2", "lk-title", t("lock.title"));
    title.id = "oros-lock-title";
    box.appendChild(title);

    // Main view: PIN or passphrase.
    var main = node("form", "lk-view");
    main.setAttribute("autocomplete", "off");
    var kind = cfg ? cfg.kind : "pin";
    var bioBox = node("div", "lk-bio");
    main.appendChild(bioBox);
    var lab = node("label", "lk-label", t(kind === "pin" ? "lock.enterPin" : "lock.enterPass"));
    lab.htmlFor = "oros-lock-input";
    main.appendChild(lab);
    var input = secretField("oros-lock-input", kind);
    main.appendChild(input);
    var go = node("button", "lk-btn lk-primary", t("lock.unlock"));
    go.type = "submit";
    main.appendChild(go);
    var msg = node("p", "lk-msg");
    msg.setAttribute("role", "status");
    msg.setAttribute("aria-live", "polite");
    main.appendChild(msg);
    var forgot = node("button", "lk-link", t(kind === "pin" ? "lock.forgotPin" : "lock.forgotPass"));
    forgot.type = "button";
    main.appendChild(forgot);
    if (tillActive()) {
      // TILL-1: the helper's way back; only the owner's PIN goes on.
      main.insertBefore(node("p", "lk-hint", t("lock.till.hint")), lab);
      var back = node("button", "lk-btn lk-till-back", t("lock.till.back"));
      back.type = "button";
      back.addEventListener("click", function () { if (!busy) unlock(); });
      main.appendChild(back);
    }
    box.appendChild(main);

    // Forgot view: filled when it opens (sync.js loads after this file).
    var fv = node("div", "lk-view");
    fv.hidden = true;
    box.appendChild(fv);
    dlg.appendChild(box);
    // LOCKPOW-1: Sleep, Restart and Shut down on orOS USB, Portable and
    // installed. The system part (oros-usb system/extension/content.js)
    // shares this document: on the DOM event "oros-lock" ("open" /
    // "close", a string) it fills this box with .lk-pow buttons, as it
    // fills Quick settings' power menu. In a browser it stays empty.
    var pow = node("div", "lk-power");
    pow.id = "lock-power-sys";
    pow.setAttribute("role", "group");
    pow.setAttribute("aria-label", t("lock.power"));
    dlg.appendChild(pow);

    main.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = input.value;
      input.value = "";
      tryUnlock(v);
    });
    forgot.addEventListener("click", function () { show("forgot"); });
    // Esc must not close it; if a browser closes it anyway, it opens again.
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); });
    dlg.addEventListener("close", function () {
      if (locked && ui && !ui.restacking) { try { dlg.showModal(); } catch (e) {} focusField(); }
    });
    return { dlg: dlg, time: time, date: date, main: main, input: input, msg: msg, fv: fv,
             kind: kind, recInput: null, recMsg: null, rbtn: null, modal: false, restacking: false,
             bioBox: bioBox, bioBtn: null, bioBusy: false, bioAsked: false, info: info,
             look: look, hh: hh, mm: mm, ap: ap, greet: greet, bat: bat, batRec: null, batOff: null };
  }

  // Lock-screen info (wave 4): three quiet lines under the clock, filled
  // from the shell's window.__orosLockInfo = { next() → Promise<rows>,
  // count() → n, media() → { playing, next, prev } | null, cmd(c) }. The
  // boxes are made once, so a 15 s repaint keeps the focus on a button.
  var INFO_ICONS = {
    prev: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
    play: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z"/></svg>',
    pause: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    next: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>'
  };
  var infoSeq = 0;
  function buildInfo() {
    var box = node("div", "lk-info");
    box.hidden = true;
    var ev = node("p", "lk-info-line lk-info-ev");
    var nc = node("p", "lk-info-line lk-info-nc");
    var mu = node("div", "lk-info-mu");
    mu.setAttribute("role", "group");
    mu.setAttribute("aria-label", t("lock.info.music"));
    var btn = {};
    ["prev", "play", "next"].forEach(function (k) {
      var b = node("button", "lk-mu-btn");
      b.type = "button";
      b.setAttribute("data-mu", k);
      b.innerHTML = INFO_ICONS[k];                       // static icons
      b.setAttribute("aria-label", t("lock.info." + k));
      b.title = t("lock.info." + k);
      b.addEventListener("click", function () { infoCmd(k === "play" ? "toggle" : k); });
      mu.appendChild(b);
      btn[k] = b;
    });
    ev.hidden = nc.hidden = mu.hidden = true;
    box.appendChild(ev);
    box.appendChild(mu);
    box.appendChild(nc);
    return { box: box, ev: ev, nc: nc, mu: mu, btn: btn };
  }
  function infoApi() {
    var P = root.__orosLockInfo;
    return P && typeof P === "object" ? P : null;
  }
  function infoCmd(c) {
    var P = infoApi();
    if (!P || typeof P.cmd !== "function" || !ui || !ui.info) return;
    try { P.cmd(c); } catch (e) {}
    setTimeout(paintInfo, 250);
  }
  function ymdLocal(d) {
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function paintInfo() {
    if (!ui || !ui.info) return;
    var I = ui.info, on = infoShown(cfg, strictLevel(), tillOn()), P = infoApi();
    on = withLook(on, lookShown(cfg, strictLevel(), tillOn()));           // LOCKLOOK-1: the count
    paintLight(!!(on && on.lt && P), P);                                  // AUDIO-1 K8
    if (!on || !P) {
      I.box.hidden = true;
      I.ev.hidden = I.nc.hidden = I.mu.hidden = true;
      I.ev.textContent = I.nc.textContent = "";
      return;
    }
    I.box.hidden = false;
    // Notices: a number, nothing else.
    var n = 0;
    if (on.nc) { try { n = Math.max(0, Math.floor(Number(P.count()) || 0)); } catch (e) { n = 0; } }
    I.nc.hidden = !n;
    I.nc.textContent = n ? (n === 1 ? t("lock.info.one") : t("lock.info.many", { n: n > 99 ? "99+" : n })) : "";
    // Music: buttons only, for whatever already plays.
    var m = null;
    if (on.mu && typeof P.media === "function") { try { m = P.media(); } catch (e) { m = null; } }
    I.mu.hidden = !m;
    if (m) {
      var pb = I.btn.play, k = m.playing ? "pause" : "play";
      if (pb.getAttribute("data-state") !== k) {
        pb.setAttribute("data-state", k);
        pb.innerHTML = INFO_ICONS[k];
        pb.setAttribute("aria-label", t("lock.info." + k));
        pb.title = t("lock.info." + k);
      }
      I.btn.next.hidden = !m.next;
      I.btn.prev.hidden = !m.prev;
    }
    // The next event: its time only (async, the newest answer wins).
    if (!on.ev || typeof P.next !== "function") { I.ev.hidden = true; I.ev.textContent = ""; return; }
    var seq = ++infoSeq, now = new Date(), tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    var hm = (now.getHours() < 10 ? "0" : "") + now.getHours() + ":" + (now.getMinutes() < 10 ? "0" : "") + now.getMinutes();
    var got;
    try { got = Promise.resolve(P.next()); } catch (e) { got = Promise.resolve(null); }
    got.then(function (rows) {
      if (seq !== infoSeq || !ui || ui.info !== I) return;
      var e = nextEvent(rows, ymdLocal(now), ymdLocal(tom), hm);
      I.ev.hidden = !e;
      I.ev.textContent = e ? t(e.day === 0 ? "lock.info.today" : "lock.info.tomorrow", { t: e.time }) : "";
    }, function () {
      if (seq === infoSeq && ui && ui.info === I) { I.ev.hidden = true; I.ev.textContent = ""; }
    });
  }

  // ---------- The light show behind the clock (AUDIO-1 K8) ----------
  // Lock-screen info `lt` (off unless switched on): the Light show of
  // Music, Radio and Podcasts (vizkit.js) fills the screen behind the
  // clock while something plays, as the desktop wallpaper does. The
  // shell's __orosLockInfo.light gives the kit, a passive listener
  // ("lock": it never restarts a stream) and the accent; never a title
  // or an app's name, and a locked app gives nothing. vizkit keeps its
  // rules: still with reduced motion, Energy saver, a low battery or a
  // slow device, at most 30 frames a second, nothing while hidden;
  // nothing playing = a still, soft picture.
  function paintLight(show, P) {
    var L = show && P && P.light && typeof P.light.tap === "function" ? P.light : null;
    if (!ui) return;
    if (!L) { lightOff(); return; }
    var playing = false;
    try { playing = !!L.tap(true); } catch (e) { playing = false; }
    if (ui.light) {
      var was = ui.light.playing;
      ui.light.playing = playing;
      if (ui.light.v && (playing || was !== playing)) { try { ui.light.v.wake(); } catch (e) {} }
      return;
    }
    var st = ui.light = { playing: playing, v: null, cv: null, iv: 0 };
    var cv = node("canvas", "lk-light");
    cv.setAttribute("aria-hidden", "true");
    st.cv = cv;
    ui.dlg.insertBefore(cv, ui.dlg.querySelector(".lk-box"));
    var kit;
    try { kit = Promise.resolve(L.kit()); } catch (e) { kit = Promise.reject(e); }
    kit.then(function (V) {
      if (!ui || ui.light !== st || !V || typeof V.create !== "function") return;
      st.v = V.create(cv, {
        style: typeof L.style === "function" ? L.style() : "glow",
        source: function () { try { return L.frame(); } catch (e) { return null; } },
        playing: function () { return !!st.playing; },
        colors: function () { var a = "#a78bfa"; try { a = L.accent() || a; } catch (e) {} return { a: a, bg: "transparent" }; },
        saver: function () { try { return !!(L.saver && L.saver()); } catch (e) { return false; } },
        soft: 0.6,
        rest: true
      });
      // Who plays changes faster than the info's 15 s repaint
      st.iv = setInterval(function () { if (ui && ui.light === st) paintLight(true, infoApi()); }, 1500);
    }, function () {});
  }
  function lightOff() {
    var st = ui && ui.light;
    if (!st) return;
    ui.light = null;
    clearInterval(st.iv);
    if (st.v) { try { st.v.destroy(); } catch (e) {} }
    if (st.cv && st.cv.parentNode) st.cv.parentNode.removeChild(st.cv);
    var P = infoApi();
    try { if (P && P.light && typeof P.light.tap === "function") P.light.tap(false); } catch (e) {}
  }

  // The sync passphrase (when this device is connected), else only
  // the reset of this device.
  function fillForgot() {
    var fv = ui.fv, kind = ui.kind;
    fv.textContent = "";
    fv.appendChild(node("h3", "lk-sub", t(kind === "pin" ? "lock.forgotPin" : "lock.forgotPass")));
    var S = root.orosSync;
    var canSync = false;
    try { canSync = !!(S && typeof S.checkPassphrase === "function" && S.isConnected()); } catch (e) {}
    ui.recInput = null;
    ui.recMsg = null;
    if (canSync) {
      var recForm = node("form", "lk-rec");
      recForm.setAttribute("autocomplete", "off");
      recForm.appendChild(node("p", "lk-hint", t("lock.rec.hint")));
      var rl = node("label", "lk-label", t("lock.rec.label"));
      rl.htmlFor = "oros-lock-rec";
      recForm.appendChild(rl);
      var recInput = secretField("oros-lock-rec", "pass");
      recForm.appendChild(recInput);
      var rgo = node("button", "lk-btn lk-primary", t("lock.rec.go"));
      rgo.type = "submit";
      recForm.appendChild(rgo);
      var recMsg = node("p", "lk-msg");
      recMsg.setAttribute("role", "status");
      recMsg.setAttribute("aria-live", "polite");
      recForm.appendChild(recMsg);
      recForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = recInput.value;
        recInput.value = "";
        tryRecover(v);
      });
      fv.appendChild(recForm);
      ui.recInput = recInput;
      ui.recMsg = recMsg;
    } else {
      fv.appendChild(node("p", "lk-hint", t("lock.rec.none")));
    }
    var rs = node("div", "lk-reset");
    rs.appendChild(node("p", "lk-hint", t("lock.reset.hint")));
    var rbtn = node("button", "lk-btn lk-danger", t("lock.reset"));
    rbtn.type = "button";
    rbtn.addEventListener("click", function () {
      if (resetting) return;
      if (Date.now() < resetArmed) {
        resetArmed = 0;
        resetDevice();
        return;
      }
      resetArmed = Date.now() + 10000;
      rbtn.textContent = t("lock.reset.confirm");
      rbtn.classList.add("lk-armed");
      setTimeout(function () {
        if (!ui || resetting || Date.now() < resetArmed) return;
        rbtn.textContent = t("lock.reset");
        rbtn.classList.remove("lk-armed");
      }, 10100);
    });
    rs.appendChild(rbtn);
    fv.appendChild(rs);
    ui.rbtn = rbtn;
    var back = node("button", "lk-link", t("lock.back"));
    back.type = "button";
    back.addEventListener("click", function () { show("main"); });
    fv.appendChild(back);
  }

  function show(v) {
    view = v;
    if (!ui) return;
    if (v === "forgot") { resetArmed = 0; fillForgot(); }
    ui.main.hidden = v !== "main";
    ui.fv.hidden = v !== "forgot";
    if (waitMs() && (v === "main" || ui.recMsg)) sayWait(v === "main" ? ui.msg : ui.recMsg);
    focusField();
  }

  function lock(reason) {
    if (locked || !cfg) return false;
    if (tillOn()) {
      // The owner leaves (idle, hidden, Lock now): back to the till.
      if (!tillActive()) { setOwner(false); emit(); return false; }
      // The till itself never locks; only the owner's own ask does.
      if (reason !== "owner") return false;
    }
    // APPLOCK-1, scope "apps": orOS itself does not lock; a start, idle
    // time or a hidden page locks the opened apps again instead. Lock
    // now (here or in another tab) still locks the whole screen.
    if (cfg.scope === "apps" && reason !== "now" && reason !== "remote" && reason !== "owner") {
      appsRelock(true);
      return false;
    }
    if (!doc.body) {
      doc.addEventListener("DOMContentLoaded", function () { lock(reason); });
      return false;
    }
    locked = true;
    clearSeen();
    appsRelock(false);       // apps left in the background lock again; the one in front opens with the screen
    appClose(false);         // an app's own PIN box gives way to the lock screen
    view = "main";
    resetArmed = 0;
    blurAll();
    ui = build();
    doc.body.appendChild(ui.dlg);
    if (typeof ui.dlg.showModal === "function") {
      try { ui.dlg.showModal(); ui.modal = true; } catch (e) { ui.dlg.setAttribute("open", ""); }
    } else {
      ui.dlg.setAttribute("open", "");
    }
    guardStart();
    paintClock();
    paintInfo();
    watchBat();
    clockTimer = setInterval(function () { paintClock(); paintInfo(); }, 15000);
    bioWatch();
    fillBio();
    show("main");
    if (reason === "now" && bc) { try { bc.postMessage("lock"); } catch (e) {} }
    sysEvent("open");
    emit();
    return true;
  }
  // LOCKPOW-1: tell the system part the lock screen opened or closed.
  function sysEvent(what) {
    try { doc.dispatchEvent(new CustomEvent("oros-lock", { detail: what })); } catch (e) {}
  }

  function unlock() {
    if (!locked) return;
    locked = false;
    busy = false;
    clearInterval(clockTimer);
    clockTimer = null;
    guardStop();
    if (ui) {
      var d = ui.dlg;
      if (ui.batOff) { try { ui.batOff(); } catch (e) {} }
      lightOff();                                          // AUDIO-1 K8
      ui = null;               // the close handler sees no ui and lets it go
      try { if (d.open && typeof d.close === "function") d.close(); } catch (e) {}
      if (d.parentNode) d.parentNode.removeChild(d);
      sysEvent("close");
    }
    lastActive = Date.now();
    markSeen();
    var dm = dmsRec();
    if (dm) { dm.alive = lastActive; dmsWrite(dm); }   // a real unlock keeps the dead-man switch away
    emit();
  }

  function setBusy(on) {
    busy = on;
    if (!ui) return;
    Array.prototype.forEach.call(ui.dlg.querySelectorAll("button, input"), function (b) { b.disabled = on; });
    if (!on) focusField();
  }

  // The fingerprint button above the PIN, or why the PIN is asked.
  function fillBio() {
    if (!ui) return;
    var box = ui.bioBox, had = !!ui.bioBtn;
    box.textContent = "";
    ui.bioBtn = null;
    var r = bioRec();
    if (!r || !bioLinked() || tillActive()) return;   // TILL-1: the helper's finger is not the owner's
    if (bioDue(r, Date.now()) === "days") {
      box.appendChild(node("p", "lk-hint", t(ui.kind === "pass" ? "lock.bio.daysPass" : "lock.bio.days")));
      return;
    }
    if (!bioInfo() && !ui.bioAsked) {
      ui.bioAsked = true;
      try { phone().bio.refresh(); } catch (e) {}
    }
    if (!bioReady()) return;
    var k = bioKind();
    var b = node("button", "lk-btn lk-primary lk-bio-btn", t(k === "hello" ? "lock.bio.unlockHello" : k === "finger" ? "lock.bio.unlockFinger" : "lock.bio.unlock"));
    b.type = "button";
    b.addEventListener("click", tryBio);
    box.appendChild(b);
    ui.bioBtn = b;
    if (!had && view === "main" && !busy) focusField();
  }

  // The fingerprint asked once: Promise<"ok" | code>. Must run inside
  // the tap: the app's prompt opens from an intent link, which Chrome
  // follows only on a user gesture. A secret that no longer opens the
  // record ends fingerprint unlock here. Used by the lock screen and by
  // an app's own PIN box (APPLOCK-1).
  function bioAttempt() {
    var r = bioRec(), p = phone(), asked;
    try { asked = p.bio.open(r.kid, "lock"); } catch (e) { asked = Promise.reject(e); }
    return asked.then(function (d64) {
      var d;
      try { d = unb64(d64); } catch (e) { throw new Error("bio-wrong"); }
      return bioOpens(r, d).then(function (ok) {
        d.fill(0);
        if (!ok) throw new Error("bio-wrong");
      });
    }).then(function () { clearTries(); return "ok"; }, function (e) {
      var c = bioCode(e);
      if (c === "invalidated" || c === "none" || c === "wrong") bioForget();
      return c;
    });
  }
  // The message for a failed fingerprint (null for a cancel).
  function bioErrKey(c) {
    if (c === "cancel") return null;
    if (c === "invalidated") return "lock.bio.err.invalidated";
    if (c === "none" || c === "wrong") return bioKind() === "phone" ? "lock.bio.err.none" : "lock.bio.err.nonePc";
    return c === "lockout" ? "lock.bio.err.lockout" : c === "timeout" ? "lock.bio.err.timeout" : "lock.bio.err.failed";
  }
  function tryBio() {
    if (busy || !ui || ui.bioBusy || !bioReady()) return;
    var b = ui.bioBtn;
    ui.bioBusy = true;
    if (b) b.disabled = true;
    say(ui.msg, bioKind() === "finger" ? "lock.bio.touch" : null, "dim");
    bioAttempt().then(function (c) {
      if (!ui) return;
      ui.bioBusy = false;
      if (c === "ok") { unlock(); return; }
      say(ui.msg, bioErrKey(c), c === "cancel" ? null : "err");
      fillBio();
      if (ui.bioBtn) ui.bioBtn.disabled = false;
      if (c !== "cancel") { try { ui.input.focus(); } catch (x) {} }
    });
  }

  // The lock's secret, or the duress secret (STRICT-2): Promise<true |
  // "duress" | false>. Nothing is counted here.
  function secretVerdict(secret) {
    return matches(cfg, secret).then(function (ok) {
      if (ok) return ok;
      var d = duressLive();
      if (!d || typeof hooks.duress !== "function") return false;
      return matches(d, secret).then(function (hit) { return hit ? "duress" : false; });
    });
  }
  // The duress secret was typed: the wipe starts and it looks like any
  // other unlock; the reload then opens a fresh orOS.
  function duressGo() {
    var d = duressRec();
    resetting = true;
    try { hooks.duress(!!(d && d.cloud)); } catch (e) {}
  }

  function tryUnlock(secret) {
    if (busy || !ui) return;
    if (waitMs()) { sayWait(ui.msg); return; }
    if (!secret) { say(ui.msg, cfg && cfg.kind === "pass" ? "lock.msg.emptyPass" : "lock.msg.emptyPin", "err"); return; }
    if (!load()) { unlock(); return; }       // the lock was turned off in another tab
    setBusy(true);
    say(ui.msg, "lock.msg.checking", "dim");
    secretVerdict(secret).then(function (ok) {
      if (ok === "duress") { duressGo(); return; }
      setBusy(false);
      if (ok) { clearTries(); bioTyped(); if (tillActive()) setOwner(true); unlock(); return; }
      failOnce();
      if (!ui) return;
      if (waitMs()) sayWait(ui.msg);
      else say(ui.msg, cfg.kind === "pass" ? "lock.msg.wrongPass" : "lock.msg.wrongPin", "err");
    }, function () {
      setBusy(false);
      say(ui && ui.msg, "lock.msg.error", "err");
    });
  }

  function tryRecover(pw) {
    if (busy || !ui) return;
    if (waitMs()) { sayWait(ui.recMsg); return; }
    if (!pw) { say(ui.recMsg, "lock.msg.emptyPass", "err"); return; }
    var S = root.orosSync;
    if (!S || typeof S.checkPassphrase !== "function") { say(ui.recMsg, "lock.msg.cantCheck", "err"); return; }
    setBusy(true);
    say(ui.recMsg, "lock.msg.checking", "dim");
    Promise.resolve().then(function () { return S.checkPassphrase(pw); }).then(function (r) {
      setBusy(false);
      if (r === true) {
        clearTries();
        save(null);
        bioForget();
        appsWrite(null);
        openPut(null);
        unlock();
        if (hooks.recovered) { try { hooks.recovered(); } catch (e) {} }
        return;
      }
      if (!ui) return;
      if (r === false) {
        failOnce();
        if (waitMs()) sayWait(ui.recMsg);
        else say(ui.recMsg, "lock.msg.wrongSync", "err");
      } else {
        say(ui.recMsg, "lock.msg.cantCheck", "err");
      }
    }, function () {
      setBusy(false);
      say(ui && ui.recMsg, "lock.msg.cantCheck", "err");
    });
  }

  function resetDevice() {
    if (!ui || typeof hooks.reset !== "function") return;
    resetting = true;
    setBusy(true);
    ui.rbtn.textContent = t("lock.reset.working");
    try { hooks.reset(); } catch (e) {
      resetting = false;
      setBusy(false);
      ui.rbtn.textContent = t("lock.reset");
    }
  }

  // ---------- 4b. An app's own PIN box (APPLOCK-1) ----------
  // A card over the shell (not the full lock screen): the same PIN /
  // passphrase, fingerprint, tries and duress secret. The shell asks it
  // before a locked app loads (orosLock.apps.ask) and never loads the
  // app behind it.
  var appUi = null;
  function appClose(ok) {
    if (!appUi) return;
    var a = appUi;
    appUi = null;              // the close handler sees no appUi
    try { if (a.dlg.open && typeof a.dlg.close === "function") a.dlg.close(); } catch (e) {}
    if (a.dlg.parentNode) a.dlg.parentNode.removeChild(a.dlg);
    try { a.done(!!ok); } catch (e) {}
  }
  function appSay(key, kind, vars) { if (appUi) say(appUi.msg, key, kind, vars); }
  // id "" = the hidden apps' row (W2): every hidden app may open for
  // the next minute, as if it had just been left.
  function appOpened(id) {
    var o = openGet();
    if (id) o[id] = 0;
    else {
      var l = appsList(), now = Date.now();
      Object.keys(l.apps).forEach(function (k) { if (l.apps[k] === "hide" && !Object.prototype.hasOwnProperty.call(o, k)) o[k] = now; });
    }
    openPut(o);
    clearTries();
    lastActive = Date.now();
    emit();
  }
  function appFillBio() {
    if (!appUi) return;
    var box = appUi.bioBox;
    box.textContent = "";
    appUi.bioBtn = null;
    if (!bioReady()) return;
    var k = bioKind();
    var b = node("button", "lk-btn lk-primary lk-bio-btn", t(k === "hello" ? "lock.bio.unlockHello" : k === "finger" ? "lock.bio.unlockFinger" : "lock.bio.unlock"));
    b.type = "button";
    b.addEventListener("click", appTryBio);
    box.appendChild(b);
    appUi.bioBtn = b;
  }
  function appTryBio() {
    var a = appUi;
    if (!a || a.busy || !bioReady()) return;
    a.busy = true;
    if (a.bioBtn) a.bioBtn.disabled = true;
    appSay(bioKind() === "finger" ? "lock.bio.touch" : null, "dim");
    bioAttempt().then(function (c) {
      if (appUi !== a) return;
      a.busy = false;
      if (c === "ok") { appOpened(a.id); appClose(true); return; }
      appSay(bioErrKey(c), c === "cancel" ? null : "err");
      appFillBio();
      if (c !== "cancel") { try { a.input.focus(); } catch (x) {} }
    });
  }
  function appTry(secret) {
    var a = appUi;
    if (!a || a.busy) return;
    if (waitMs()) { sayWait(a.msg); return; }
    if (!load()) { appClose(true); return; }       // the lock was turned off in another tab
    if (!secret) { appSay(cfg.kind === "pass" ? "lock.msg.emptyPass" : "lock.msg.emptyPin", "err"); return; }
    a.busy = true;
    a.go.disabled = true;
    appSay("lock.msg.checking", "dim");
    secretVerdict(secret).then(function (ok) {
      if (ok === "duress") { duressGo(); return; }
      if (appUi !== a) return;
      a.busy = false;
      a.go.disabled = false;
      if (ok) { bioTyped(); appOpened(a.id); appClose(true); return; }
      failOnce();
      if (waitMs()) sayWait(a.msg);
      else appSay(cfg.kind === "pass" ? "lock.msg.wrongPass" : "lock.msg.wrongPin", "err");
      try { a.input.focus(); } catch (x) {}
    }, function () {
      if (appUi !== a) return;
      a.busy = false;
      a.go.disabled = false;
      appSay("lock.msg.error", "err");
    });
  }
  // → Promise<boolean> (true = the app may open now). opts.name: the
  // app's shown name ("" = a neutral title); opts.cancel false: no way
  // out (a single app, where nothing else is behind it).
  function appAsk(id, opts) {
    id = String(id || "");
    opts = opts || {};
    if (!opts.reveal && appAllowed(id)) return Promise.resolve(true);
    if (locked || resetting || !doc.body || !load()) return Promise.resolve(false);
    appClose(false);
    var stay = opts.cancel === false;
    return new Promise(function (done) {
      var dlg = node("dialog", "lk lk-app");
      dlg.id = "oros-applock";
      dlg.setAttribute("aria-labelledby", "oros-applock-title");
      var box = node("div", "lk-box");
      var ico = node("div", "lk-ico");
      ico.innerHTML = LOCK_SVG;                          // static icon
      box.appendChild(ico);
      var name = typeof opts.name === "string" ? opts.name.slice(0, 80) : "";
      var title = node("h2", "lk-title", opts.reveal ? t("lock.app.reveal") : name ? t("lock.app.title", { app: name }) : t("lock.app.titleAny"));
      title.id = "oros-applock-title";
      box.appendChild(title);
      var form = node("form", "lk-view");
      form.setAttribute("autocomplete", "off");
      var bioBox = node("div", "lk-bio");
      form.appendChild(bioBox);
      var lab = node("label", "lk-label", t(cfg.kind === "pin" ? "lock.enterPin" : "lock.enterPass"));
      lab.htmlFor = "oros-applock-input";
      form.appendChild(lab);
      var input = secretField("oros-applock-input", cfg.kind);
      form.appendChild(input);
      var go = node("button", "lk-btn lk-primary", t("lock.app.open"));
      go.type = "submit";
      form.appendChild(go);
      var msg = node("p", "lk-msg");
      msg.setAttribute("role", "status");
      msg.setAttribute("aria-live", "polite");
      form.appendChild(msg);
      if (!stay) {
        var cancel = node("button", "lk-link", t("lock.app.cancel"));
        cancel.type = "button";
        cancel.addEventListener("click", function () { if (appUi && !appUi.busy) appClose(false); });
        form.appendChild(cancel);
      }
      box.appendChild(form);
      dlg.appendChild(box);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = input.value;
        input.value = "";
        appTry(v);
      });
      dlg.addEventListener("cancel", function (e) {
        e.preventDefault();
        if (!stay && appUi && appUi.dlg === dlg && !appUi.busy) appClose(false);
      });
      dlg.addEventListener("close", function () {
        if (!appUi || appUi.dlg !== dlg) return;
        if (stay) { try { dlg.showModal(); } catch (e) {} return; }
        appClose(false);
      });
      blurAll();
      appUi = { dlg: dlg, id: opts.reveal ? "" : id, reveal: !!opts.reveal, done: done, input: input, msg: msg, go: go, bioBox: bioBox, bioBtn: null, busy: false };
      doc.body.appendChild(dlg);
      try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
      bioWatch();
      appFillBio();
      if (waitMs()) sayWait(msg);
      try { (appUi.bioBtn || input).focus(); } catch (e) {}
    });
  }

  // While locked: no shell shortcut (Ctrl+Alt+Shift+…, Ctrl+K) may run
  // behind the lock, and Tab stays inside it. Registered before
  // shell.js, so it runs first.
  root.addEventListener("keydown", function (e) {
    if (!locked) return;
    if (e.ctrlKey || e.altKey || e.metaKey) e.stopImmediatePropagation();
    if (e.key === "Tab" && ui) {
      var f = Array.prototype.filter.call(ui.dlg.querySelectorAll("input, button"), function (b) {
        return !b.disabled && b.offsetParent !== null;
      });
      if (!f.length) { e.preventDefault(); return; }
      var i = f.indexOf(doc.activeElement);
      if (i === -1 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) {
        e.preventDefault();
        f[e.shiftKey ? f.length - 1 : 0].focus();
      }
    }
  }, true);

  // ---------- 5. Public API + boot ----------
  function available() { return !!(subtle() && root.crypto.getRandomValues && root.btoa); }

  // Settings › Screen lock. Every call answers { ok, code }:
  // code = "pin" | "short" | "long" (new secret refused), "wrong"
  // (current one), "wait" (too many tries), "storage", "crypto".
  function guard(kind, secret) {
    if (!available()) return "crypto";
    if (busy) return "busy";
    return secretProblem(kind, secret) === "ok" ? "ok" : secretProblem(kind, secret);
  }
  function checkCurrent(current) {
    if (!load()) return Promise.resolve({ ok: true });
    if (waitMs()) return Promise.resolve({ ok: false, code: "wait", wait: waitMs() });
    return matches(cfg, current || "").then(function (ok) {
      if (ok) { clearTries(); return { ok: true }; }
      failOnce();
      return { ok: false, code: waitMs() ? "wait" : "wrong", wait: waitMs() };
    });
  }
  function run(p) {
    busy = true;
    emit();
    return p.then(function (r) { busy = false; emit(); return r; },
                  function () { busy = false; emit(); return { ok: false, code: "crypto" }; });
  }

  var api = {
    v: 1,
    core: Core,
    available: available,
    isOn: function () { return !!load(); },
    isLocked: function () { return locked; },
    snapshot: function () {
      var c = load();
      return { available: available(), on: !!c, kind: c ? c.kind : null,
               idle: c ? c.idle : DEFAULT_IDLE, hidden: c ? c.hidden : false, scope: c ? c.scope : "all",
               info: parseInfo(c ? c.info : null), look: parseLook(c ? c.look : null), idles: IDLES.slice(), busy: busy, locked: locked, wait: waitMs() };
    },
    // Turn the lock on (no lock yet) with a new PIN / passphrase.
    enable: function (kind, secret) {
      var g = guard(kind, secret);
      if (g !== "ok") return Promise.resolve({ ok: false, code: g });
      if (kind !== "pass" && strictLevel() === "hard") return Promise.resolve({ ok: false, code: "strict-pass" });
      if (load()) return Promise.resolve({ ok: false, code: "on" });
      return run(makeCfg(kind, secret, null).then(function (c) {
        if (!save(c)) return { ok: false, code: "storage" };
        if (bioRec()) bioForget();         // a leftover from a lock turned off elsewhere
        lastActive = Date.now();
        markSeen();
        return { ok: true };
      }));
    },
    // New PIN / passphrase: the current one first.
    change: function (current, kind, secret) {
      var g = guard(kind, secret);
      if (g !== "ok") return Promise.resolve({ ok: false, code: g });
      if (kind !== "pass" && strictCaps(strictLevel()) && strictCaps(strictLevel()).pass) return Promise.resolve({ ok: false, code: "strict-pass" });
      return run(checkCurrent(current).then(function (r) {
        if (!r.ok) return r;
        bioTyped();
        var prev = cfg, d = duressRec();
        var same = d && d.kind === kind ? matches(d, secret) : Promise.resolve(false);
        return same.then(function (hit) {
          if (hit) return { ok: false, code: "duress" };
          return makeCfg(kind, secret, prev).then(function (c) {
            if (!save(c)) return { ok: false, code: "storage" };
            if (d && d.kind !== kind) duressWrite(null);     // the duress secret must be of the lock's kind
            return { ok: true };
          });
        });
      }));
    },
    // Turn the lock off: the current one first.
    disable: function (current) {
      if (busy) return Promise.resolve({ ok: false, code: "busy" });
      if (strictLevel() !== "off") return Promise.resolve({ ok: false, code: "strict" });
      return run(checkCurrent(current).then(function (r) {
        if (!r.ok) return r;
        if (!save(null)) return { ok: false, code: "storage" };
        bioForget();
        appsWrite(null);                   // APPLOCK-1: no lock, no locked apps
        openPut(null);
        return { ok: true };
      }));
    },
    // "idle" (minutes, one of IDLES) or "hidden" (bool). No PIN asked:
    // the person is already past the lock.
    option: function (name, value) {
      var c = load();
      if (!c) return false;
      if (loosens(strictLevel(), name, value)) return false;     // Sensitive work keeps its limits
      if (name === "idle" && IDLES.indexOf(Number(value)) !== -1) c.idle = Number(value);
      else if (name === "hidden") c.hidden = !!value;
      else if (name === "scope" && (value === "all" || value === "apps")) c.scope = value;   // APPLOCK-1
      else if (name === "info" && value && typeof value === "object") {                       // APPLOCK-1 W4
        var i = parseInfo(c.info);
        INFO_KEYS.forEach(function (k) { if (typeof value[k] === "boolean") i[k] = value[k]; });
        c.info = i;
      }
      else if (name === "look" && LOOKS.indexOf(value) !== -1) c.look = value;                 // LOCKLOOK-1
      else return false;
      var ok = save(c);
      lastActive = Date.now();
      emit();
      return ok;
    },
    lock: function () { return lock("now"); },
    // App lock (APPLOCK-1): chosen apps ask the PIN / passphrase (or
    // fingerprint) before they open. Device-local list; nothing is
    // locked while the lock itself is off.
    apps: {
      free: APPS_FREE.slice(),
      relockMs: RELOCK_MS,
      // "lock" | "hide" | "" as set on this device.
      state: function (id) { return appIs(id); },
      list: function () {
        var l = appsList();
        return { on: !!load(), broken: l.broken, apps: JSON.parse(JSON.stringify(l.apps)) };
      },
      // May it show now (not locked, or unlocked in this tab)?
      allowed: function (id) { return appAllowed(id); },
      // value "lock" | "hide" | "". Locking more needs nothing; opening
      // an app up (or repairing a list that could not be read) needs
      // the current PIN / passphrase. → Promise { ok, code }: off, id,
      // value, wrong, wait, busy, storage.
      set: function (id, value, current) {
        id = String(id || "");
        if (!load()) return Promise.resolve({ ok: false, code: "off" });
        if (!APP_ID_RE.test(id) || APPS_FREE.indexOf(id) !== -1) return Promise.resolve({ ok: false, code: "id" });
        if (value !== "lock" && value !== "hide" && value !== "") return Promise.resolve({ ok: false, code: "value" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        var l = appsList(), was = appState(l, id), rank = { "": 0, lock: 1, hide: 2 };
        if (was === value && !l.broken) return Promise.resolve({ ok: true });
        function write() {
          var apps = l.broken ? {} : l.apps;
          if (value) apps[id] = value; else delete apps[id];
          var ok = appsWrite(apps);
          emit();
          return ok ? { ok: true } : { ok: false, code: "storage" };
        }
        if (!l.broken && rank[value] >= rank[was]) return Promise.resolve(write());
        return run(checkCurrent(current).then(function (r) { return r.ok ? write() : r; }));
      },
      // The app's own PIN box → Promise<boolean>.
      ask: function (id, opts) { return appAsk(id, opts); },
      // Hidden apps (W2): how many, and the PIN that shows them for a
      // minute (the menu's "Hidden apps" row) → Promise<boolean>.
      hiddenCount: function () {
        if (!load()) return 0;
        var l = appsList();
        return Object.keys(l.apps).filter(function (k) { return l.apps[k] === "hide"; }).length;
      },
      reveal: function () { return appAsk("", { reveal: true }); },
      // The shell: the app came to the front / left it (the minute
      // starts). Only apps unlocked in this tab are kept.
      enter: function (id) {
        id = String(id || "");
        if (!appIs(id) || !appAllowed(id)) return false;
        var o = openGet();
        o[id] = 0;
        openPut(o);
        return true;
      },
      leave: function (id) {
        id = String(id || "");
        var o = openGet();
        if (!Object.prototype.hasOwnProperty.call(o, id) || o[id] > 0) return false;
        o[id] = Date.now();
        openPut(o);
        return true;
      },
      // Every unlocked app locks again (Settings › Lock apps now).
      relock: function () { return appsRelock(true); }
    },
    // Fingerprint or face on this phone (LK-BIO): Settings › Screen lock.
    bio: {
      // linked: the orOS app's bridge answers; can: what the phone says
      // (ok | none | no-hw | no-lock | old, null = not yet); on: this
      // page's record and the app's secret are both here; due: "ok" or
      // "days" (the PIN is asked first); at: the PIN last typed.
      state: function () {
        var r = bioRec(), info = bioInfo();
        return { linked: bioLinked(), can: info ? info.can : null,
                 on: !!(r && info && info.kids.indexOf(r.kid) >= 0), rec: !!r,
                 due: r ? bioDue(r, Date.now()) : "none", at: r ? r.at : 0, days: BIO_DAYS, kind: bioKind() };
      },
      refresh: function () { var p = phone(); try { return !!(p && p.bio.refresh()); } catch (e) { return false; } },
      // Turn on with the current PIN / passphrase. Must run inside the
      // tap: the phone's prompt opens first (it needs the gesture), then
      // the PIN is checked; a wrong one throws the new secret away.
      // { ok, code }: off | busy | wait | wrong | unavailable | cancel |
      // lockout | invalidated | timeout | failed | storage.
      enable: function (current) {
        if (!load()) return Promise.resolve({ ok: false, code: "off" });
        if (strictLevel() === "hard") return Promise.resolve({ ok: false, code: "strict" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        if (waitMs()) return Promise.resolve({ ok: false, code: "wait", wait: waitMs() });
        if (!current) return Promise.resolve({ ok: false, code: "wrong" });
        var p = phone(), info = bioInfo();
        if (!p || !bioLinked() || !info || info.can !== "ok") return Promise.resolve({ ok: false, code: "unavailable" });
        var kid = bioKid(), asked;
        try { asked = p.bio.seal(kid, "lock"); } catch (e) { asked = Promise.reject(e); }
        busy = true;
        emit();
        return asked.then(function (d64) {
          var d = unb64(d64);
          return checkCurrent(current).then(function (r) {
            if (!r.ok) { d.fill(0); try { p.bio.clear(kid); } catch (e) {} return r; }
            return bioWrap(kid, d, Date.now()).then(function (rec) {
              d.fill(0);
              var old = bioRec();
              if (!bioStore(rec)) { try { p.bio.clear(kid); } catch (e) {} return { ok: false, code: "storage" }; }
              if (old && old.kid !== kid) { try { p.bio.clear(old.kid); } catch (e) {} }
              return { ok: true };
            });
          });
        }).then(null, function (e) {
          return { ok: false, code: bioCode(e) === "wrong" ? "failed" : bioCode(e) };
        }).then(function (r) {
          busy = false;
          try { p.bio.refresh(); } catch (e) {}
          emit();
          return r;
        });
      },
      // Turn off: no PIN asked (it only takes a way in away).
      disable: function () { bioForget(); var p = phone(); try { if (p) p.bio.refresh(); } catch (e) {} emit(); return true; }
    },
    // Till-only device (TILL-1). Stock's till asks the owner's PIN for
    // a void, the settings or a discount over the device's limit.
    till: {
      on: function () { return tillOn(); },
      set: function () { return tillSet(); },
      active: function () { return tillActive(); },
      owner: function () { return isOwner(); },
      // on = true: this device becomes a till (the lock must be on);
      // the tab goes to the till at once. false: it stops.
      turn: function (on) {
        if (IN_SOLO) return false;
        if (on && !load()) return false;
        try {
          if (on) root.localStorage.setItem(TILL_KEY, JSON.stringify({ v: 1, on: 1 }));
          else root.localStorage.removeItem(TILL_KEY);
        } catch (e) { return false; }
        setOwner(false);
        emit();
        return true;
      },
      // The owner's PIN / passphrase: { ok, code: wrong | wait, wait }.
      // Counts as a try, like the lock screen. The duress secret
      // (STRICT-2) works here too: it looks like the owner's PIN while
      // the wipe runs, as on the lock screen.
      check: function (secret) {
        if (!load()) return Promise.resolve({ ok: false, code: "off" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        if (waitMs()) return Promise.resolve({ ok: false, code: "wait", wait: waitMs() });
        var s = String(secret || "");
        var d = duressLive();
        if (!d || typeof hooks.duress !== "function") return checkCurrent(s);
        return matches(cfg, s).then(function (ok) {
          if (ok) { clearTries(); return { ok: true }; }
          return matches(d, s).then(function (hit) {
            if (!hit) return checkCurrent(s);
            var r = duressRec();
            resetting = true;
            try { hooks.duress(!!(r && r.cloud)); } catch (e) {}
            return { ok: true };
          });
        });
      },
      // The till's "Owner" button: the lock screen, with a way back.
      ask: function () { return lock("owner"); }
    },
    onChange: function (fn) {
      if (typeof fn !== "function") return function () {};
      listeners.push(fn);
      return function () {
        var i = listeners.indexOf(fn);
        if (i !== -1) listeners.splice(i, 1);
      };
    },
    // The shell: reset = wipe this device (no cloud), recovered = the
    // sync passphrase opened it (the lock is off now).
    setHooks: function (h) {
      if (h && typeof h.reset === "function") hooks.reset = h.reset;
      if (h && typeof h.recovered === "function") hooks.recovered = h.recovered;
      if (h && typeof h.duress === "function") hooks.duress = h.duress;
      if (h && typeof h.travel === "function") hooks.travel = h.travel;
      if (h && typeof h.deadman === "function") { hooks.deadman = h.deadman; dmsCheck(); }
    }
  };
  root.orosLock = api;

  // ---------- 6. Sensitive work: window.orosStrict ----------
  // The mode itself; the shell paints the badge and passes the level to
  // the service worker (Hardcore blocks every other address there), and
  // sync.js, webpush.js and feeds/fetch.js read "oros-strict" to refuse
  // a remembered passphrase, push and the relay. Never synced.
  function strictWrite(rec) {
    try {
      if (rec) root.localStorage.setItem(STRICT_KEY, JSON.stringify(rec));
      else root.localStorage.removeItem(STRICT_KEY);
      return true;
    } catch (e) { return false; }
  }
  function sync() { return root.orosSync || null; }
  function pushApi() { var p = root.orosPush; return (p && typeof p.enabled === "function") ? p : null; }
  function sosApi() { var x = root.orosSOS; return (x && typeof x.open === "function") ? x : null; }
  function davConf() {
    try { var c = JSON.parse(root.localStorage.getItem("oros-dav-conf") || "null"); return (c && typeof c.url === "string") ? c : null; }
    catch (e) { return null; }
  }
  function backupPlain() {
    try {
      var ae = JSON.parse(root.localStorage.getItem("oros-autoexport") || "null");
      var on = ae === "daily" || ae === "weekly" || ae === "monthly";
      return on && root.localStorage.getItem("oros-backup-enc") !== "1";
    } catch (e) { return false; }
  }
  // What turning a level on needs and what it changes, for Settings:
  // [{ id, state }]; state "need" (blocks it), "fix" (it changes this),
  // "advice" (worth doing) or "ok".
  function strictCheck(level) {
    var k = strictCaps(level), S = sync(), P = pushApi(), out = [];
    if (!k) return { ready: false, items: out };
    var c = load();
    out.push({ id: "lock", state: c ? "ok" : "need" });
    if (k.pass) out.push({ id: "lockPass", state: !c || c.kind === "pass" ? (c ? "ok" : "need") : "need" });
    if (c) out.push({ id: "lockTimes", state: clampCfg(c, level) === c ? "ok" : "fix" });
    var vault = false;
    try { vault = !!(S && S.hasDeviceVault()); } catch (e) {}
    out.push({ id: "remember", state: vault ? "fix" : "ok" });
    out.push({ id: "push", state: P && P.enabled() ? "fix" : "ok" });
    if (!k.bio) out.push({ id: "bio", state: bioRec() ? "fix" : "ok" });
    var dc = davConf(), prov = "";
    try { prov = S ? S.getProvider() : ""; } catch (e) {}
    if (level === "hard") out.push({ id: "davRelay", state: prov === "webdav" && dc && dc.relay === true ? "need" : "ok" });
    out.push({ id: "backup", state: backupPlain() ? (level === "hard" ? "need" : "advice") : "ok" });
    var short = false;
    try { short = !!(S && typeof S.passShort === "function" && S.passShort()); } catch (e) {}
    out.push({ id: "passLen", state: short ? "advice" : "ok" });
    if (level === "hard") {
      var sw = false;
      try { sw = !!(root.navigator.serviceWorker && root.navigator.serviceWorker.controller); } catch (e) {}
      out.push({ id: "worker", state: sw ? "ok" : "need" });
    }
    return { ready: out.every(function (i) { return i.state !== "need"; }), items: out };
  }
  // Security checkup (STRICT-6): this device's weak points, live, mode
  // on or off. state: ok | advice (worth changing) | info (good to
  // know) | check (orOS cannot see it: the person checks).
  function strictAudit() {
    var S = sync(), P = pushApi(), c = load(), out = [];
    out.push({ id: "lock", state: c ? "ok" : "advice" });
    if (c) {
      out.push({ id: "lockPass", state: c.kind === "pass" ? "ok" : "advice" });
      out.push({ id: "auditIdle", state: c.idle > 0 && c.idle <= 5 ? "ok" : "advice" });
      out.push({ id: "auditHidden", state: c.hidden ? "ok" : "advice" });
      out.push({ id: "auditBio", state: bioRec() ? "advice" : "ok" });
    }
    var vault = false, prov = "", short = false;
    try { vault = !!(S && S.hasDeviceVault()); } catch (e) {}
    try { prov = S && (typeof S.isConnected !== "function" || S.isConnected()) ? S.getProvider() : ""; } catch (e) {}
    try { short = !!(S && typeof S.passShort === "function" && S.passShort()); } catch (e) {}
    out.push({ id: "auditNoSync", state: prov ? "ok" : "info" });
    if (prov) {
      out.push({ id: "remember", state: vault ? "advice" : "ok" });
      out.push({ id: "passLen", state: short ? "advice" : "ok" });
      out.push({ id: "auditCloud", state: prov === "webdav" ? "ok" : "advice" });
      var dc = davConf();
      if (prov === "webdav") out.push({ id: "davRelay", state: dc && dc.relay === true ? "advice" : "ok" });
    }
    out.push({ id: "push", state: P && P.enabled() ? "advice" : "ok" });
    var ph = root.orosPhone, phOn = false;
    try { phOn = !!(ph && typeof ph.available === "function" && ph.available() && (ph.enabled("contacts") || ph.enabled("calendar"))); } catch (e) {}
    try { if (ph && typeof ph.available === "function" && ph.available()) out.push({ id: "auditPhone", state: phOn ? "advice" : "ok" }); } catch (e) {}
    out.push({ id: "backup", state: backupPlain() ? "advice" : "ok" });
    var gate = false;
    try { gate = !!(root.orosGate && typeof root.orosGate.state === "function" && root.orosGate.state().on); } catch (e) {}
    out.push({ id: "auditGate", state: gate ? "info" : "ok" });
    out.push({ id: "auditMode", state: strictRec() ? "ok" : "info" });
    out.push({ id: "auditExt", state: "check" });
    return { items: out, advice: out.filter(function (i) { return i.state === "advice"; }).length };
  }
  // The addresses Hardcore still lets through: the sync cloud only.
  function strictHosts() {
    var S = sync(), prov = "", hosts = [];
    try { prov = S ? S.getProvider() : ""; } catch (e) {}
    if (prov === "dropbox") hosts.push("api.dropboxapi.com", "content.dropboxapi.com");
    var dc = davConf();
    if (prov === "webdav" && dc && dc.relay !== true) {
      try { hosts.push(new URL(dc.url).host); } catch (e) {}
    }
    return hosts;
  }
  var strictApi = {
    v: 1,
    // null when off, else "on" or "hard" (other code reads it too:
    // gate/gate.js stops Claude's closed copy while it is not null).
    level: function () { var r = strictRec(); return r ? r.level : null; },
    caps: function (level) { var k = strictCaps(level || strictLevel()); return k ? JSON.parse(JSON.stringify(k)) : null; },
    check: strictCheck,
    audit: strictAudit,
    hosts: strictHosts,
    // Turn a level on, or go from "on" to "hard". → { ok, code }
    // code: need (strictCheck not ready), lower (hard → on needs off first),
    // storage.
    enable: function (level) {
      if (!strictCaps(level)) return Promise.resolve({ ok: false, code: "level" });
      var cur = strictRec();
      if (cur && cur.level === level) return Promise.resolve({ ok: true });
      if (cur && cur.level === "hard") return Promise.resolve({ ok: false, code: "lower" });
      if (!strictCheck(level).ready) return Promise.resolve({ ok: false, code: "need" });
      var c = load(), P = pushApi(), S = sync();
      var prev = cur ? cur.prev : { idle: c ? c.idle : DEFAULT_IDLE, hidden: c ? c.hidden : false, push: !!(P && P.enabled()) };
      if (!strictWrite({ v: 1, level: level, at: Date.now(), prev: prev })) return Promise.resolve({ ok: false, code: "storage" });
      load();                                          // the lock takes the limits now
      lastActive = Date.now();
      var jobs = [];
      try { if (S && typeof S.forgetSealed === "function") jobs.push(S.forgetSealed()); } catch (e) {}
      try { if (P && P.enabled()) jobs.push(P.disable()); } catch (e) {}
      emit();
      return Promise.all(jobs.map(function (j) { return Promise.resolve(j).catch(function () {}); }))
        .then(function () { emit(); return { ok: true }; });
    },
    // Turn it off: the lock's PIN / passphrase first (when there is a
    // lock). The lock times and push come back as they were.
    disable: function (current) {
      var cur = strictRec();
      if (!cur) return Promise.resolve({ ok: true });
      if (busy) return Promise.resolve({ ok: false, code: "busy" });
      return run(checkCurrent(current).then(function (r) {
        if (!r.ok) return r;
        if (!strictWrite(null)) return { ok: false, code: "storage" };
        duressWrite(null);                               // the duress secret lives only in the mode
        dmsWrite(null);                                  // and so does the dead-man switch
        try { root.localStorage.removeItem("oros-strict-disc"); } catch (e) {}
        var c = load();
        if (c) { c.idle = cur.prev.idle; c.hidden = cur.prev.hidden; save(c); }
        lastActive = Date.now();
        var P = pushApi(), back = Promise.resolve(false);
        if (cur.prev.push && P && typeof P.enable === "function") {
          back = Promise.resolve().then(function () { return P.enable(); }).then(function () { return true; }, function () { return false; });
        }
        return back.then(function (pushed) { return { ok: true, push: cur.prev.push ? (pushed ? "on" : "failed") : "" }; });
      }));
    },
    // The SOS card (window.orosSOS, Settings › System), when this
    // orOS has it. Never starts anything by itself.
    // Duress PIN / passphrase (STRICT-2). state() → { on, cloud, kind }.
    // set(current, secret, cloud): the lock's secret first; the new one
    // has the lock's kind and must differ from it. → { ok, code }
    // code: off (no mode / no lock), wrong, wait, pin, short, long,
    // same, storage, busy.
    duress: {
      state: function () { var d = duressLive(); return { on: !!d, cloud: !!(d && d.cloud), kind: d ? d.kind : null }; },
      set: function (current, secret, cloud) {
        var c = load();
        if (!strictRec() || !c) return Promise.resolve({ ok: false, code: "off" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        var why = secretProblem(c.kind, secret);
        if (why !== "ok") return Promise.resolve({ ok: false, code: why });
        return run(checkCurrent(current).then(function (r) {
          if (!r.ok) return r;
          return matches(c, secret).then(function (same) {
            if (same) return { ok: false, code: "same" };
            return makeCfg(c.kind, secret, null).then(function (n) {
              var rec = { v: 1, kind: n.kind, salt: n.salt, hash: n.hash, i: n.i, cloud: cloud === true };
              return duressWrite(rec) ? { ok: true } : { ok: false, code: "storage" };
            });
          });
        }));
      },
      // Also wipe the cloud (or not): the lock's secret first.
      cloud: function (current, on) {
        var d = duressLive();
        if (!d) return Promise.resolve({ ok: false, code: "off" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        return run(checkCurrent(current).then(function (r) {
          if (!r.ok) return r;
          d.cloud = on === true;
          return duressWrite(d) ? { ok: true } : { ok: false, code: "storage" };
        }));
      },
      // Remove it (no secret asked: it only takes a wipe away).
      clear: function () { duressWrite(null); emit(); return true; }
    },
    // Dead-man switch (STRICT-3): if this device is not unlocked for
    // `days`, the next time orOS runs (start, or the lock screen left
    // open) it erases this device. state() → { on, days, alive, need }
    // (need: the mode and the lock must be on). set(current, days):
    // days one of DMS_DAYS, 0 = off; the lock's secret first.
    // → { ok, code } code: off, days, wrong, wait, storage, busy.
    deadman: {
      days: DMS_DAYS.slice(),
      state: function () {
        var d = dmsLive();
        return { on: !!d, days: d ? d.days : 0, alive: d ? d.alive : 0, need: !(strictRec() && load()) };
      },
      set: function (current, days) {
        days = Number(days) || 0;
        if (!strictRec() || !load()) return Promise.resolve({ ok: false, code: "off" });
        if (days && DMS_DAYS.indexOf(days) === -1) return Promise.resolve({ ok: false, code: "days" });
        if (busy) return Promise.resolve({ ok: false, code: "busy" });
        return run(checkCurrent(current).then(function (r) {
          if (!r.ok) return r;
          var ok = dmsWrite(days ? { v: 1, days: days, alive: Date.now() } : null);
          emit();
          return ok ? { ok: true } : { ok: false, code: "storage" };
        }));
      }
    },
    // Travel mode (STRICT-3): everything leaves this device and stays
    // encrypted in the cloud; sync and the passphrase bring it back.
    // The shell does the work (hooks.travel). → { ok, code } code: off,
    // nosync, wrong, cantcheck, unsynced, busy.
    travel: function (pass) {
      if (!strictRec()) return Promise.resolve({ ok: false, code: "off" });
      if (typeof hooks.travel !== "function") return Promise.resolve({ ok: false, code: "off" });
      return Promise.resolve().then(function () { return hooks.travel(String(pass || "")); })
        .then(function (r) { return r || { ok: false, code: "off" }; }, function () { return { ok: false, code: "unsynced" }; });
    },
    // Discreet title and icon (STRICT-2), device-local "oros-strict-disc".
    discreet: function (on) {
      if (on === undefined) { try { return root.localStorage.getItem("oros-strict-disc") === "1"; } catch (e) { return false; } }
      try { if (on) root.localStorage.setItem("oros-strict-disc", "1"); else root.localStorage.removeItem("oros-strict-disc"); } catch (e) { return false; }
      emit();
      return true;
    },
    sosAvailable: function () { return !!sosApi(); },
    sos: function () { var x = sosApi(); try { return x ? x.open() === true : false; } catch (e) { return false; } },
    onChange: function (fn) { return api.onChange(fn); }
  };
  root.orosStrict = strictApi;

  // Other tabs of orOS: "Lock now" locks them too; a lock turned off
  // (or changed) there is read again here.
  try {
    if (typeof root.BroadcastChannel === "function") {
      bc = new root.BroadcastChannel("oros-lock");
      bc.onmessage = function (e) { if (e && e.data === "lock") lock("remote"); };
    }
  } catch (e) { bc = null; }
  root.addEventListener("storage", function (e) {
    if (e.key !== KEY && e.key !== BIO_KEY && e.key !== STRICT_KEY && e.key !== TILL_KEY && e.key !== APPS_KEY && e.key !== null) return;
    load();
    if (!cfg && locked) unlock();
    emit();
  });

  ACTIVITY.forEach(function (ev) { root.addEventListener(ev, poke, { capture: true, passive: true }); });
  doc.addEventListener("visibilitychange", function () {
    if (!load() || locked) return;
    if (doc.visibilityState === "hidden") {
      if (cfg.hidden) lock("hidden");
      else markSeen();
    } else if (idleDue()) {
      lock("idle");
    }
  });
  root.addEventListener("pagehide", markSeen);
  setInterval(tick, 5000);
  setInterval(dmsCheck, 60000);     // a lock screen left open for days

  // Start: locked, unless this same tab was open a moment ago (an
  // update reload, a return from the Dropbox sign-in).
  if (load()) {
    var seen = 0;
    try { seen = Number(root.sessionStorage.getItem(SEEN_KEY)) || 0; } catch (e) {}
    // Hardcore: every start asks, even a reload a moment later.
    if (strictLevel() !== "hard" && stillOpen(cfg, seen, Date.now())) lastActive = seen;
    else if (tillOn() && strictLevel() !== "hard") setOwner(false);   // TILL-1: a fresh start opens on the till, no PIN; Hardcore still asks
    else lock("start");
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null));
