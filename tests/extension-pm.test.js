// orOS add-on 2.0, Passwords (PW-AF1): the vault code is a byte-for-byte
// copy of orOS's, site matching never fills a look-alike or an http
// page, the fill payload holds only the chosen entry, and the add-on's
// copy + unlock (pmvault.js) keeps only ciphertext and, in session
// memory, the vault key with a lock time; never the master password.
// The real fill in a page is checked with Playwright (Bible PW-AF1).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "extension");
const F = require(path.join(DIR, "pmfill.js"));
const PV = require(path.join(ROOT, "passwords/pmcrypto.js"));
const PC = require(path.join(ROOT, "passwords/pmcore.js"));
const K = require(path.join(ROOT, "passwords/pmkinds.js"));

const COPIES = [
  ["passwords/pmcrypto.js", "extension/pm/pmcrypto.js"],
  ["passwords/pmcore.js", "extension/pm/pmcore.js"],
  ["passwords/pmkinds.js", "extension/pm/pmkinds.js"],
  ["passwords/pwcore.js", "extension/pm/pwcore.js"],
  ["vendor/hash-wasm/argon2.umd.min.js", "extension/pm/argon2.umd.min.js"],
  ["vendor/hash-wasm/LICENSE", "extension/pm/LICENSE-hash-wasm"]
];

test("extension/pm/ is a byte-for-byte copy of orOS's vault code (run .github/scripts/ext-pm.js)", () => {
  for (const [a, b] of COPIES) {
    assert.ok(fs.readFileSync(path.join(ROOT, a)).equals(fs.readFileSync(path.join(ROOT, b))), b + " differs from " + a);
  }
  const m = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
  const FF = require(path.join(ROOT, ".github/scripts/ext-firefox.js"));
  const bg = fs.readFileSync(path.join(DIR, "background.js"), "utf8");
  const ff = FF.firefoxManifest(m, bg);
  assert.deepEqual(ff.background, { scripts: ["core.js", "pm/pmcrypto.js", "pm/pmcore.js", "pm/pmkinds.js", "pm/pwcore.js", "pmvault.js", "pmfill.js", "background.js"] });
  ff.background.scripts.forEach((f) => assert.ok(fs.existsSync(path.join(DIR, f)), f));
  assert.equal(m.background.scripts, undefined);   // Chromium form has the service worker only
  assert.match(fs.readFileSync(path.join(DIR, "background.js"), "utf8"), /importScripts\("core\.js", "pm\/pmcrypto\.js", "pm\/pmcore\.js", "pm\/pmkinds\.js", "pm\/pwcore\.js", "pmvault\.js", "pmfill\.js"\)/);
  assert.match(m.content_security_policy.extension_pages, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.ok(!/unsafe-inline|unsafe-eval'/.test(m.content_security_policy.extension_pages.replace("'wasm-unsafe-eval'", "")));
  assert.equal(m.browser_specific_settings.gecko.id, "send-to-oros@useoros.online");   // released id never changes
  assert.equal(m.commands._execute_action.suggested_key.default, "Ctrl+Shift+L");
  assert.equal(m.commands["send-page"].suggested_key.default, "Alt+Shift+O");
  // extension pages: no inline script, no innerHTML
  for (const f of ["popup.html", "options.html"]) assert.ok(!/<script>(?!<\/script>)|<script(?![^>]*src=)[^>]*>/i.test(fs.readFileSync(path.join(DIR, f), "utf8")), f);
  for (const f of ["popup.js", "options.js", "pmfill.js", "pmvault.js", "background.js"]) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(DIR, f), "utf8")), f);
  }
});

test("fits: same host or a sub-domain, https never to http, no suffix or look-alike", () => {
  const yes = [
    ["https://example.com", "https://example.com/login"],
    ["https://github.io", "https://github.io/login"],
    ["https://alice.github.io", "https://alice.github.io/admin"],
    ["https://shop.co.uk", "https://www.shop.co.uk/"],
    ["example.com", "https://www.example.com/a"],
    ["https://accounts.example.com/x", "https://accounts.example.com/signin?y"],
    ["http://intranet.local.example", "http://intranet.local.example/"],
    ["http://example.com", "https://example.com/"],
    ["https://192.168.1.1:8443", "https://192.168.1.1:8443/cgi"],
    ["http://localhost:3000", "http://localhost:3000/login"]
  ];
  const no = [
    ["https://example.com", "http://example.com/"],
    ["https://example.com", "https://example.com.evil.net/"],
    ["https://example.com", "https://notexample.com/"],
    ["https://example.com", "https://evil-example.com/"],
    ["https://login.example.com", "https://example.com/"],
    ["https://a.github.io", "https://b.github.io/"],
    ["https://github.io", "https://alice.github.io/"],          // SH-6: shared hosts fit only themselves
    ["https://shop.co.uk", "https://evil.shop.co.uk.attacker.example/"],
    ["co.uk", "https://bank.co.uk/"],
    ["https://blogspot.com", "https://someone.blogspot.com/login"],
    ["com", "https://example.com/"],
    ["https://192.168.1.1", "https://192.168.1.10/"],
    ["https://192.168.1.1:8443", "https://192.168.1.1:9443/"],
    ["https://example.com", "file:///etc/passwd"],
    ["https://example.com", "chrome://settings"],
    ["javascript:alert(1)", "https://example.com/"],
    ["", "https://example.com/"]
  ];
  yes.forEach(([a, b]) => assert.ok(F.fits(a, b), a + " → " + b));
  no.forEach(([a, b]) => assert.ok(!F.fits(a, b), a + " ↛ " + b));
});

function entry(o) { return PC.normEntry(Object.assign(PC.blankEntry(1), { id: PC.newId() }, o), 1); }

test("matches: logins and 2FA codes of this site only, exact host first, then favourites", () => {
  const list = [
    entry({ title: "Shop (www)", user: "w", pw: "1", urls: ["https://www.shop.example"] }),
    entry({ title: "Shop", user: "a", pw: "2", urls: ["shop.example"] }),
    entry({ title: "Fav shop", user: "f", pw: "3", fav: 1, urls: ["https://shop.example"] }),
    entry({ title: "Other", user: "o", pw: "4", urls: ["https://other.example"] }),
    entry({ title: "Plain http", user: "h", pw: "5", urls: ["http://shop.example"] }),
    K.withData(entry({ title: "Card", urls: ["https://www.shop.example"] }), "card", { num: "4111111111111111" }),
    PC.normEntry(K.withData(entry({ title: "Code", user: "c", totp: "JBSWY3DPEHPK3PXP", urls: ["https://www.shop.example"] }), "otp", {}), 1)
  ];
  const m = F.matches(list, "https://www.shop.example/login", K).map((e) => e.title);
  assert.deepEqual(m, ["Code", "Shop (www)", "Fav shop", "Plain http", "Shop"]);
  // a page on http gets only what was saved for http (a bare host counts as https)
  assert.deepEqual(F.matches(list, "http://www.shop.example/", K).map((e) => e.title), ["Plain http"]);
});

test("payload: only the chosen entry's values; a 2FA-only entry never carries a password", () => {
  const login = entry({ title: "L", user: "maria", pw: "s3cret", totp: "JBSWY3DPEHPK3PXP", notes: "do not send" });
  assert.deepEqual(F.payload(login, K, "123456"), { kind: "login", user: "maria", pw: "s3cret", otp: "123456" });
  const card = K.withData(entry({ title: "C" }), "card", { holder: "MARIA P", num: "4111 1111 1111 1111", exp: "8/27", cvv: "123", pin: "0000" });
  const pc = F.payload(card, K);
  assert.deepEqual(pc, { kind: "card", name: "MARIA P", num: "4111111111111111", mm: "08", yyyy: "2027", cvv: "123" });
  assert.ok(!JSON.stringify(pc).includes("0000"), "the PIN never goes to a page");
  const addr = K.withData(entry({ title: "Home" }), "address", { name: "Maria Papadopoulou", street: "Ermou 10", floor: "3", city: "Athina", zip: "10563", country: "GR" });
  const pa = F.payload(addr, K);
  assert.equal(pa.first, "Maria"); assert.equal(pa.last, "Papadopoulou"); assert.equal(pa.line2, "3"); assert.equal(pa.country, "GR");
  const id = K.withData(entry({ title: "Me" }), "identity", { first: "Maria", last: "P", tax: "123456789", pass: "AB1" });
  const pi = F.payload(id, K);
  assert.ok(!JSON.stringify(pi).includes("123456789") && !JSON.stringify(pi).includes("AB1"), "document numbers never go to a page");
  assert.equal(F.payload(K.withData(entry({ title: "N" }), "note", {}), K), null);
});

test("PW-AF8: a login goes into a frame only where it fits or on the page's own site, never under a shared host", () => {
  assert.equal(F.siteOf("ebanking.bank.gr"), "bank.gr");
  assert.equal(F.siteOf("login.bank.com.gr"), "bank.com.gr");
  assert.equal(F.siteOf("alice.github.io"), "alice.github.io");
  assert.equal(F.siteOf("10.0.0.1"), "10.0.0.1");
  const bank = entry({ title: "Bank", user: "u", pw: "p", urls: ["https://ebanking.bank.gr"] });
  const page = "https://ebanking.bank.gr/sites/default.aspx";
  const frames = ["https://ebanking.bank.gr", "https://login.bank.gr", "https://ads.example", "https://bank.gr.evil.example", "http://login.bank.gr"];
  assert.deepEqual(F.loginFrames(bank, page, frames), ["https://ebanking.bank.gr", "https://login.bank.gr"]);
  // the login must fit the page itself first
  assert.deepEqual(F.loginFrames(bank, "https://other.example/", frames), []);
  // a frame the login fits by its own address counts, whatever the page's site
  const two = entry({ title: "Two", user: "u", pw: "p", urls: ["https://shop.example", "https://auth.idp.example"] });
  assert.deepEqual(F.loginFrames(two, "https://shop.example/", ["https://auth.idp.example", "https://cdn.other.example"]), ["https://auth.idp.example"]);
  // shared hosts: alice.github.io never hands a login to bob.github.io, co.uk never counts as one site
  const gh = entry({ title: "GH", user: "u", pw: "p", urls: ["https://alice.github.io"] });
  assert.deepEqual(F.loginFrames(gh, "https://alice.github.io/", ["https://bob.github.io", "https://alice.github.io"]), ["https://alice.github.io"]);
  const uk = entry({ title: "UK", user: "u", pw: "p", urls: ["https://shop.co.uk"] });
  assert.deepEqual(F.loginFrames(uk, "https://shop.co.uk/", ["https://evil.co.uk", "https://pay.shop.co.uk"]), ["https://pay.shop.co.uk"]);
});

test("PW-AF8: the popup shows a login's details by textContent, a copied secret is cleared by the background, Lock clears at once", () => {
  const pop = fs.readFileSync(path.join(DIR, "popup.js"), "utf8");
  const bg = fs.readFileSync(path.join(DIR, "background.js"), "utf8");
  const clip = fs.readFileSync(path.join(DIR, "clip.js"), "utf8");
  assert.match(pop, /copy\(e\.pw, true\)/);                  // password: cleared
  assert.match(pop, /copy\(e\.user, false\)/);               // user name: plain copy
  assert.match(pop, /copy\(await codeOf\(e\), true\)/);      // 2FA code: cleared
  assert.match(pop, /t: "pm-clip" \}/);
  assert.match(pop, /t: "pm-clip-clear" \}/);
  assert.ok(!/console\.(log|info|warn|error|debug)/.test(pop + bg + clip), "no logging next to secrets");
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(clip));
  // the text never goes to the background: the clip messages carry only their type
  assert.ok(!/t: "pm-clip"[^}]*(text|pw|value)/.test(pop));
  // only the add-on's own popup may arm or clear it
  assert.match(bg, /m\.t !== "pm-clip" && m\.t !== "pm-clip-clear"\) \|\| sender\.id !== api\.runtime\.id \|\| sender\.tab\) return false/);
  assert.match(bg, /api\.alarms\.create\("pm-clip", \{ when: at \}\)/);
  assert.match(bg, /const CLIP_MS = 30000;/);
  assert.match(clip, /sender\.id !== chrome\.runtime\.id/);
  // Firefox form: no offscreen permission
  const FF = require(path.join(ROOT, ".github/scripts/ext-firefox.js"));
  const m = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
  const ff = FF.firefoxManifest(m, bg);
  assert.ok(m.permissions.includes("offscreen") && !ff.permissions.includes("offscreen"));
  assert.ok(ff.permissions.includes("clipboardWrite"));
});

// ---------- pmvault.js with a fake browser API ----------
function fakeBrowser() {
  const areas = { local: {}, session: {}, sync: {} };
  function area(name) {
    const st = areas[name];
    return {
      get: async (k) => {
        if (typeof k === "string") return k in st ? { [k]: JSON.parse(JSON.stringify(st[k])) } : {};
        const out = {};
        Object.keys(k).forEach((n) => { out[n] = n in st ? st[n] : k[n]; });
        return out;
      },
      set: async (o) => { Object.keys(o).forEach((n) => { st[n] = JSON.parse(JSON.stringify(o[n])); }); },
      remove: async (k) => { delete st[k]; }
    };
  }
  const alarms = [];
  return {
    areas, alarms,
    api: { storage: { local: area("local"), session: area("session"), sync: area("sync") },
           alarms: { create: (n, o) => alarms.push([n, o]) } }
  };
}

async function makeVault(password, entries) {
  const v = await PV.create(password, { kdf: { alg: "pbkdf2-sha256", i: 600000 } });
  const snap = PC.normSnap({ v: 1, d: {}, e: entries });
  const sealed = await PV.seal(v.session, v.vault, snap, { ids: [] });
  return PV.withVault(PV.empty(), v.kid, v.vault, sealed.id, sealed.blob);
}

test("pmvault: copy merged (never replaced), unlock keeps only the key with a lock time, wrong password refused", async () => {
  const fb = fakeBrowser();
  global.chrome = fb.api;
  const factory = require(path.join(DIR, "pmvault.js"));
  const V = factory({ PmVault: PV, PmCore: PC });
  const e1 = entry({ title: "Bank", user: "m", pw: "pw-1", urls: ["https://bank.example"] });
  const slice = await makeVault("master pass 1", [e1]);
  assert.equal(await V.absorbText(JSON.stringify(slice)), true);
  const stored = JSON.stringify(fb.areas.local);
  assert.ok(!stored.includes("pw-1") && !stored.includes("Bank"), "the copy is ciphertext only");
  // an older, empty slice does not drop the vault
  await V.absorbText(JSON.stringify(PV.empty()));
  assert.ok(PV.primaryKid((await V.getCopy()).slice));
  // locked → open() is null
  assert.equal(await V.open(), null);
  await assert.rejects(V.unlock("wrong"), /wrong-password/);
  assert.deepEqual(fb.areas.session, {});
  await V.unlock("master pass 1");
  const key = fb.areas.session.pmKey;
  assert.deepEqual(Object.keys(key).sort(), ["kid", "until", "vk"]);
  assert.ok(!JSON.stringify(fb.areas).includes("master pass 1"), "the master password is never stored");
  assert.ok(key.until > Date.now() + 14 * 60000 && key.until <= Date.now() + 15 * 60000 + 1000, "default lock 15 min");
  assert.equal(fb.alarms[fb.alarms.length - 1][0], "pm-lock");
  const d = await V.open();
  assert.deepEqual(d.entries.map((e) => [e.title, e.pw]), [["Bank", "pw-1"]]);
  // lock time from the options
  fb.areas.sync.pmLockMin = 1;
  await V.open();
  assert.ok(fb.areas.session.pmKey.until <= Date.now() + 60000 + 1000);
  // past the lock time → locked and the key is gone
  fb.areas.session.pmKey.until = Date.now() - 1;
  assert.equal(await V.open(), null);
  assert.equal(fb.areas.session.pmKey, undefined);
  // a vault from a newer orOS is kept whole and never opened
  await V.absorbText(JSON.stringify({ v: 99, vaults: {} }));
  await assert.rejects(V.unlock("master pass 1"), /future/);
  await V.forget();
  assert.equal(await V.getCopy(), null);
  delete global.chrome;
});

test("pmvault: 'Remember on this device' keeps the vault key only wrapped by a non-extractable device key; Lock forgets it", async () => {
  const fb = fakeBrowser();
  global.chrome = fb.api;
  const keys = new Map();
  const store = { get: async (id) => keys.get(id), put: async (id, v) => { keys.set(id, v); }, del: async (id) => { keys.delete(id); } };
  const factory = require(path.join(DIR, "pmvault.js"));
  const V = factory({ PmVault: PV, PmCore: PC, OrosKeyStore: store });
  const e1 = entry({ title: "Mail", user: "m", pw: "pw-2", urls: ["https://mail.example"] });
  await V.absorbText(JSON.stringify(await makeVault("master pass 2", [e1])));
  // off by default: nothing kept beyond session memory
  await V.unlock("master pass 2");
  assert.equal(fb.areas.local.pmRemember, undefined);
  assert.equal(await V.isRemembered(), false);
  // on: a record of ciphertext only, the device key cannot be exported
  await V.unlock("master pass 2", undefined, { remember: true });
  const rec = fb.areas.local.pmRemember;
  assert.deepEqual(Object.keys(rec).sort(), ["ct", "iv", "kid", "v"]);
  assert.notEqual(rec.ct, fb.areas.session.pmKey.vk, "the remembered key is encrypted");
  assert.ok(!JSON.stringify(fb.areas).includes("master pass 2"), "the master password is never stored");
  const dk = keys.get("pm-wrap");
  assert.equal(dk.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", dk));
  // the browser closed (session memory gone): it opens without the password
  delete fb.areas.session.pmKey;
  assert.equal(fb.areas.session.pmKey, undefined);
  const d = await V.open();
  assert.deepEqual(d.entries.map((e) => [e.title, e.pw]), [["Mail", "pw-2"]]);
  assert.ok(fb.areas.session.pmKey, "back in session memory with the lock time");
  // a record the device key does not open (tampered, other browser) is forgotten
  fb.areas.local.pmRemember = Object.assign({}, rec, { kid: rec.kid + "x" });
  delete fb.areas.session.pmKey;
  assert.equal(await V.open(), null);
  assert.equal(fb.areas.local.pmRemember, undefined);
  // unlocking again without the box forgets; Lock forgets both
  await V.unlock("master pass 2", undefined, { remember: true });
  await V.unlock("master pass 2");
  assert.equal(await V.isRemembered(), false);
  await V.unlock("master pass 2", undefined, { remember: true });
  await V.lockAll();
  assert.equal(fb.areas.local.pmRemember, undefined);
  assert.equal(fb.areas.session.pmKey, undefined);
  assert.equal(keys.size, 0);
  assert.equal(await V.open(), null);
  delete global.chrome;
});

test("pmvault: an orOS erased by SOS (oros-erased) makes the add-on forget an older copy before it reads again (SOS-1 S2)", async () => {
  const fb = fakeBrowser();
  global.chrome = fb.api;
  const factory = require(path.join(DIR, "pmvault.js"));
  const V = factory({ PmVault: PV, PmCore: PC });
  const e1 = entry({ title: "Bank", user: "m", pw: "pw-1", urls: ["https://bank.example"] });
  assert.equal(await V.absorbText(JSON.stringify(await makeVault("master pass 1", [e1]))), true);
  await V.unlock("master pass 1");
  const before = (await V.getCopy()).at;
  // no marker or a broken one: nothing changes
  assert.equal(await V.absorbTab(null, null), true);
  assert.equal(await V.absorbTab(null, "{bad"), true);
  assert.equal(await V.absorbTab(null, JSON.stringify({ at: before - 1000, kind: "sos" })), true, "an older SOS keeps a newer copy");
  // erased after the copy was taken: copy and key go, the tab's empty orOS gives nothing back
  assert.equal(await V.absorbTab(null, JSON.stringify({ at: before + 1, kind: "sos" })), false);
  assert.equal(await V.getCopy(), null);
  assert.equal(fb.areas.session.pmKey, undefined);
  // a new vault made after the SOS is read and kept, the old marker no longer matters
  const e2 = entry({ title: "New", user: "n", pw: "pw-2", urls: ["https://new.example"] });
  const fresh = JSON.stringify(await makeVault("master pass 3", [e2]));
  assert.equal(await V.absorbTab(fresh, JSON.stringify({ at: before + 1, kind: "sos" })), true);
  assert.equal(await V.absorbTab(fresh, JSON.stringify({ at: before + 1, kind: "sos" })), true);
  assert.ok(PV.primaryKid((await V.getCopy()).slice));
  await assert.rejects(V.unlock("master pass 1"));
  await V.unlock("master pass 3");
  assert.deepEqual((await V.open()).entries.map((e) => e.title), ["New"]);
  delete global.chrome;
});
