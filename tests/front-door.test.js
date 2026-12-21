// FRONT-DOOR (WELCOME-1 stage 3): only a first visit to useoros.online in
// a plain browser tab goes to /welcome/; every other way in opens the OS.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const at = html.indexOf("<!-- FRONT-DOOR");
const code = html.slice(html.indexOf("<script>", at) + 8, html.indexOf("</script>", at));

function run(o) {
  o = o || {};
  const store = o.store || {};
  const keys = Object.keys(store);
  let went = null;
  const win = {};
  const ctx = {
    window: win,
    location: {
      hostname: o.host || "useoros.online", pathname: o.path || "/",
      search: o.search || "", hash: o.hash || "",
      replace(u) { went = u; }
    },
    navigator: { onLine: o.online !== false, standalone: !!o.iosApp },
    document: { referrer: o.referrer || "" },
    matchMedia: (q) => ({ matches: q === "(display-mode: browser)" ? !o.installed : false }),
    localStorage: o.noStorage ? { get length() { throw new Error("blocked"); } } :
      { length: keys.length, key: (i) => keys[i] }
  };
  win.top = o.framed ? {} : win;
  ctx.window.matchMedia = ctx.matchMedia;
  vm.runInNewContext(code, ctx);
  return went;
}

test("a first visit in a browser tab goes to the welcome page", () => {
  assert.strictEqual(run(), "/welcome/");
  assert.strictEqual(run({ host: "www.useoros.online" }), "/welcome/");
});

test("every other way in opens the OS", () => {
  const cases = {
    "Dropbox sign-in": { search: "?code=x&state=y" },
    "installed PWA": { search: "?source=pwa" },
    "APK": { search: "?source=pwa&apk=12" },
    "Gate": { search: "?gate=abc" },
    "direct app link": { search: "?open=notes" },
    "single app frame": { search: "?solo=notes", framed: true },
    "shortcut hash": { hash: "#quick" },
    "standalone window": { installed: true },
    "iPhone home screen": { iosApp: true },
    "inside a frame": { framed: true },
    "TWA referrer": { referrer: "android-app://online.useoros.twa/" },
    "launcher localhost": { host: "localhost" },
    "launcher 127.0.0.1": { host: "127.0.0.1" },
    "offline": { online: false },
    "returning user": { store: { "oros-lang": "el" } },
    "chose the OS on /os/": { store: { "oros-front-door": "os" } },
    "storage blocked": { noStorage: true },
    "index.html by name": { path: "/index.html" }
  };
  for (const [name, o] of Object.entries(cases)) assert.strictEqual(run(o), null, name);
});

test("the switch turns it off, and it runs before the shell's scripts", () => {
  assert.match(code, /var FRONT_DOOR = true;/);
  const off = code.replace("var FRONT_DOOR = true;", "var FRONT_DOOR = false;");
  let went = null;
  const win = {}; win.top = win;
  vm.runInNewContext(off, { window: win, location: { hostname: "useoros.online", pathname: "/", search: "", hash: "", replace(u) { went = u; } },
    navigator: { onLine: true }, document: { referrer: "" }, matchMedia: () => ({ matches: true }), localStorage: { length: 0, key: () => null } });
  assert.strictEqual(went, null);
  assert.ok(at > 0 && at < html.indexOf('<script src="i18n.js'), "before the first shell script");
  assert.ok(fs.existsSync(path.join(__dirname, "..", "welcome", "index.html")), "the welcome page exists");
});
