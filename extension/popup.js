/* orOS add-on popup (toolbar button, Ctrl+Shift+L): "Save this page
   to orOS" plus Passwords (PW-AF1): unlock the add-on's copy of the
   vault, list the logins that fit this site and the cards, addresses
   and identities, and fill one into the page on a click. Everything
   goes on the page with textContent only. */
"use strict";
const api = typeof browser !== "undefined" ? browser : chrome;
const msg = (k, subs) => api.i18n.getMessage(k, subs) || k;
const V = OrosVault, F = OrosFill, K = PmKinds, PC = PmCore;
const $ = (id) => document.getElementById(id);

document.querySelectorAll("[data-i18n]").forEach((el) => { const s = api.i18n.getMessage(el.getAttribute("data-i18n")); if (s) el.textContent = s; });
document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = msg(el.getAttribute("data-i18n-ph")); });
document.documentElement.lang = api.i18n.getUILanguage().slice(0, 2);

let tab = null, base = OrosExt.DEFAULT_BASE, data = null;

function say(text, bad) { $("msg").textContent = text || ""; $("msg").classList.toggle("bad", !!bad); }
function show(id) { ["need", "unlock", "open"].forEach((x) => { $(x).hidden = x !== id; }); }
function originPattern() { try { return new URL(base).origin + "/*"; } catch (e) { return "https://useoros.online/*"; } }

async function getBase() {
  try { const g = await api.storage.sync.get({ base: OrosExt.DEFAULT_BASE }); return OrosExt.normBase(g.base) || OrosExt.DEFAULT_BASE; }
  catch (e) { return OrosExt.DEFAULT_BASE; }
}

$("send").addEventListener("click", () => {
  if (!tab || !OrosExt.isSavable(tab.url)) { say(msg("popCannotSave"), true); return; }
  const props = { url: OrosExt.shareUrl(base, tab.url, tab.title || "") };
  if (typeof tab.index === "number") props.index = tab.index + 1;
  api.tabs.create(props).then(() => window.close());
});
$("openOros").addEventListener("click", () => { api.tabs.create({ url: base }).then(() => window.close()); });
$("grant").addEventListener("click", () => {
  api.permissions.request({ origins: [originPattern()] }).then((ok) => { if (ok) start(); });
});
$("lock").addEventListener("click", () => { data = null; openId = ""; api.runtime.sendMessage({ t: "pm-clip-clear" }).catch(() => {}); V.lockAll().then(() => { say(msg("pmLocked")); showUnlock(); }); });
$("update").addEventListener("click", () => update(true));
$("remember").addEventListener("change", () => { $("rememberHint").hidden = !$("remember").checked; });

/* The copy is older than STALE and no orOS tab is open: the add-on
   opens orOS in a background tab for one sync round (background.js
   updateViaTab) and shows the new copy. The Update button does the
   same at any time. */
const STALE = 60 * 60000;
let updatingNow = false;
async function update(asked) {
  if (updatingNow) return;
  updatingNow = true;
  $("update").disabled = true;
  say(msg("pmUpdating"));
  let r = null;
  try { r = await api.runtime.sendMessage({ t: "pm-update" }); } catch (e) { r = null; }
  updatingNow = false;
  $("update").disabled = false;
  if (data) {
    const d = await V.open();
    if (d) { data = d; render(); }
  }
  if (r && r.ok) say(""); else say(asked ? msg("pmUpdateFail") : "", !!asked);
}
$("q").addEventListener("input", render);

function showUnlock() {
  show("unlock");
  $("remember").checked = false;
  $("rememberHint").hidden = true;
  setTimeout(() => $("pw").focus(), 0);
}

$("unlock").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const pw = $("pw").value;
  if (!pw) { $("pw").focus(); return; }
  $("go").disabled = true;
  say(msg("pmBusy"));
  V.unlock(pw, "pm/argon2.umd.min.js", { remember: $("remember").checked }).then(() => {
    $("pw").value = "";
    return V.open();
  }).then((d) => {
    $("go").disabled = false;
    if (!d) { showUnlock(); return; }
    data = d; say(""); show("open"); render();
  }).catch((e) => {
    $("go").disabled = false;
    const code = e && e.message;
    say(msg(code === "wrong-password" ? "pmWrong" : code === "future" ? "pmFuture" : "pmErr"), true);
    $("pw").select();
  });
});

function fmtAt(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleString(api.i18n.getUILanguage(), { dateStyle: "short", timeStyle: "short" }); }
  catch (e) { return new Date(ms).toISOString(); }
}

function row(e, sub, onFill, details) {
  const li = document.createElement("li");
  const line = document.createElement("div");
  line.className = "line";
  const txt = document.createElement("div");
  txt.className = "txt";
  const t = document.createElement("span");
  t.className = "t";
  t.textContent = (e.fav ? "★ " : "") + (e.title || sub || "—");
  txt.appendChild(t);
  if (sub) { const s = document.createElement("span"); s.className = "s"; s.textContent = sub; txt.appendChild(s); }
  line.appendChild(txt);
  if (details) {
    /* PW-AF8: the login's user name, password and 2FA code, to see and
       copy where a page refuses to be filled */
    const name = e.title || sub || "";
    const m = document.createElement("button");
    m.type = "button"; m.className = "more"; m.textContent = "⋯";
    m.title = msg("pmDetails");
    m.setAttribute("aria-label", msg("pmDetails") + " " + name);
    m.setAttribute("aria-expanded", "false");
    line.appendChild(m);
    const box = details(e);
    box.hidden = true;
    li.appendChild(line);
    li.appendChild(box);
    const toggle = (on) => {
      box.hidden = !on;
      m.setAttribute("aria-expanded", on ? "true" : "false");
      if (!on) box.dispatchEvent(new Event("pm-hide"));
      openId = on ? idOf(e) : (openId === idOf(e) ? "" : openId);
    };
    m.addEventListener("click", () => toggle(box.hidden));
    li.pmOpen = () => toggle(true);
  } else li.appendChild(line);
  const b = document.createElement("button");
  b.type = "button"; b.className = "fill"; b.textContent = msg("pmFill");
  b.setAttribute("aria-label", msg("pmFill") + " " + (e.title || sub || ""));
  b.addEventListener("click", onFill);
  line.appendChild(b);
  return li;
}

/* ---------- PW-AF8: see and copy a login ----------
   Some pages (banks) refuse to be filled. The ⋯ button of a login
   shows its user name, the password behind Show and the current 2FA
   code, each with Copy. The values go on the page with textContent
   only, are never logged, and the password is shown only after a click
   (hidden again when the details close or the list redraws). A copied
   password or code is cleared from the clipboard 30 s later by the
   add-on's background (pm-clip; Lock clears it at once), like Passwords
   in orOS (PW-CLIP): it clears even if something else was copied since,
   because the add-on cannot read the clipboard. A user name is a plain
   copy. */
let openId = "";
const idOf = (e) => String(e.id || e.title || "");

async function writeClip(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (x) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (y) { ok = false; }
    ta.value = ""; ta.remove();
    return ok;
  }
}
async function copy(text, secret) {
  if (!text) return;
  const ok = await writeClip(text);
  if (!ok) { say(msg("pmCopyFail"), true); return; }
  if (secret) api.runtime.sendMessage({ t: "pm-clip" }).catch(() => {});
  say(msg(secret ? "pmCopiedSecret" : "pmCopied"));
}
async function codeOf(e) {
  if (!e.totp) return "";
  const o = PC.parseOtp(e.totp);
  return o.error ? "" : String((await PC.totp(o)).code || "");
}

function details(e) {
  const box = document.createElement("div");
  box.className = "det";
  const k = K.kindOf(e);
  function line(label, value, secret, extra) {
    const r = document.createElement("div");
    r.className = "kv";
    const l = document.createElement("span"); l.className = "k"; l.textContent = label;
    const v = document.createElement("span"); v.className = "v" + (secret ? " sec" : "");
    v.textContent = secret ? "••••••••" : value;
    r.appendChild(l); r.appendChild(v);
    if (extra) r.appendChild(extra(v));
    const c = document.createElement("button");
    c.type = "button"; c.className = "copy"; c.textContent = msg("pmCopy");
    c.setAttribute("aria-label", msg("pmCopy") + " " + label);
    r.appendChild(c);
    box.appendChild(r);
    return c;
  }
  if (e.user) line(msg("pmUser"), e.user, false).addEventListener("click", () => copy(e.user, false));
  if (k === "login" && e.pw) {
    let shown = false;
    let val = null, btn = null;
    const hide = () => { shown = false; if (val) val.textContent = "••••••••"; if (btn) btn.textContent = msg("pmShow"); };
    line(msg("pmPassword"), "", true, (v) => {
      val = v;
      btn = document.createElement("button");
      btn.type = "button"; btn.className = "copy"; btn.textContent = msg("pmShow");
      btn.setAttribute("aria-label", msg("pmShow") + " " + msg("pmPassword"));
      btn.addEventListener("click", () => {
        if (shown) { hide(); return; }
        shown = true; v.textContent = e.pw; btn.textContent = msg("pmHide");
      });
      return btn;
    }).addEventListener("click", () => copy(e.pw, true));
    box.addEventListener("pm-hide", hide);
  }
  if (e.totp && (k === "login" || k === "otp")) {
    line(msg("pmCode"), "", false, (v) => {
      v.textContent = "······";
      codeOf(e).then((c) => { v.textContent = c ? c.replace(/^(\d{3})(\d{3})$/, "$1 $2") : "—"; });
      return document.createDocumentFragment();
    }).addEventListener("click", async () => copy(await codeOf(e), true));
  }
  if (!box.firstChild) {
    const n = document.createElement("div"); n.className = "hint"; n.textContent = "—"; box.appendChild(n);
  }
  return box;
}

function render() {
  if (!data) return;
  const q = $("q").value.trim();
  const pageOk = tab && /^https?:/.test(tab.url || "");
  const site = pageOk ? F.matches(data.entries, tab.url, K).filter((e) => PC.matches(e, q)) : [];
  const ul = $("site"); ul.textContent = "";
  site.forEach((e) => {
    const k = K.kindOf(e);
    const sub = [e.user, k === "otp" ? msg("pmCodeOnly") : (e.totp ? msg("pm2fa") : "")].filter(Boolean).join(" · ");
    const li = row(e, sub, () => fill(e), details);
    ul.appendChild(li);
    if (openId && idOf(e) === openId) li.pmOpen();
  });
  if (!site.length) {
    const li = document.createElement("li"); li.className = "none";
    li.textContent = pageOk ? msg("pmNoneSite", [F.hostOf(tab.url)]) : msg("pmNoPage");
    ul.appendChild(li);
  }
  const more = data.entries.filter((e) => ["card", "identity", "address"].indexOf(K.kindOf(e)) >= 0 && PC.matches(e, q))
    .sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
  const mu = $("more"); mu.textContent = "";
  more.forEach((e) => {
    const k = K.kindOf(e);
    mu.appendChild(row(e, [msg("pmKind_" + k), K.summary(e)].filter(Boolean).join(" · "), () => fill(e)));
  });
  $("moreH").hidden = !more.length;
  $("at").textContent = data.at ? msg("pmAt", [fmtAt(data.at)]) : "";
  const first = document.querySelector("button.fill");
  if (first && document.activeElement !== $("q")) first.focus();
}

async function fill(e) {
  if (!tab || !/^https?:/.test(tab.url || "")) { say(msg("pmNoPage"), true); return; }
  let code = "";
  if (e.totp && ["login", "otp"].indexOf(K.kindOf(e)) >= 0) {
    const o = PC.parseOtp(e.totp);
    if (!o.error) code = (await PC.totp(o)).code;
  }
  const p = F.payload(e, K, code);
  if (!p) return;
  p.origin = new URL(tab.url).origin;
  let n = 0, frames = [];
  try {
    const res = await api.scripting.executeScript({ target: { tabId: tab.id }, func: F.fillInPage, args: [p] });
    n = res && res[0] ? res[0].result : 0;
    if (p.kind === "card" && n >= 0 && n < 2) {
      const fr = await api.scripting.executeScript({ target: { tabId: tab.id }, func: F.framesInPage });
      frames = fr && fr[0] && Array.isArray(fr[0].result) ? fr[0].result : [];
    } else if (p.kind === "login" && n === 0) {
      /* PW-AF8: the login form may sit in a frame of the same site */
      const fr = await api.scripting.executeScript({ target: { tabId: tab.id }, func: F.framesInPage, args: [true] });
      frames = F.loginFrames(e, tab.url, fr && fr[0] && Array.isArray(fr[0].result) ? fr[0].result : []);
    }
  } catch (x) { n = -2; }
  if (frames.length) { askFrames(p, frames, n, e); return; }
  if (n > 0) { window.close(); return; }
  failed(e, n === -1 ? "pmMoved" : n === -2 ? "pmNoAccess" : "pmNoFields");
}

/* A fill that found nothing: for a login, open its details so the
   person can copy the user name and password instead (PW-AF8). */
function failed(e, key) {
  const login = e && p0(e);
  if (login && key !== "pmMoved") {
    openId = idOf(e);
    render();
    say(msg(key) + " " + msg("pmCopyInstead"), true);
    return;
  }
  say(msg(key), true);
}
function p0(e) { const k = K.kindOf(e); return k === "login" || k === "otp"; }

/* A card whose number sits in a payment frame of another site
   (Stripe, a bank): say where it goes and fill there only after a
   click, with the browser's own permission prompt for those sites. */
function askFrames(p, frames, n, e) {
  const own = new URL(tab.url).origin;
  const hosts = frames.map((o) => new URL(o).host).join(", ");
  const go = async () => {
    let m = 0;
    try {
      const res = await api.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: F.fillInPage,
        args: [Object.assign({}, p, { frames: frames })] });
      (res || []).forEach((r) => { if (r && r.result > 0) m += r.result; });
    } catch (x) { m = 0; }
    if (m > 0) { window.close(); return; }
    failed(e, "pmNoFields");
  };
  /* a login form in a frame of the page's own origin: the click on
     Fill already chose this page (activeTab covers it) */
  if (p.kind === "login" && frames.every((o) => o === own)) { go(); return; }
  say(msg(p.kind === "login" ? "pmFrameAskLogin" : "pmFrameAsk", [hosts]));
  $("frameYes").textContent = msg(p.kind === "login" ? "pmFrameYesLogin" : "pmFrameYes");
  const box = $("frames");
  box.hidden = false;
  $("frameYes").onclick = () => {
    const others = frames.filter((o) => o !== own);
    api.permissions.request({ origins: others.map((o) => o + "/*") }).then((ok) => {
      if (!ok) { say(msg("pmNoAccess"), true); return; }
      box.hidden = true;
      go();
    }, () => say(msg("pmNoAccess"), true));
  };
  $("frameNo").onclick = () => { box.hidden = true; if (n > 0) window.close(); else failed(e, "pmNoFields"); };
  $("frameYes").focus();
}

/* PW-AF3: the login typed on this page goes to Passwords in orOS
   (background.js hands it to the orOS tab); orOS opens it in the
   editor and saves it only when the person presses Save there. */
$("saveLogin").addEventListener("click", async () => {
  $("saveAsk").hidden = true;
  if (!tab || !/^https?:/.test(tab.url || "")) { say(msg("pmNoPage"), true); return; }
  const ok = await api.permissions.contains({ origins: [originPattern()] }).catch(() => false)
    || await api.permissions.request({ origins: [originPattern()] }).catch(() => false);
  if (!ok) { say(msg("pmNoAccess"), true); return; }
  let item = null;
  try {
    const res = await api.scripting.executeScript({ target: { tabId: tab.id }, func: F.readLogin });
    item = res && res[0] ? res[0].result : null;
  } catch (x) { say(msg("pmNoAccess"), true); return; }
  let fromSignup = false;
  if (!item || !item.pw) {
    // PW-AF9: the login of a sign-up this tab just sent (the form is gone)
    const p = await api.runtime.sendMessage({ t: "pm-pending", tab: tab.id }).catch(() => null);
    if (p && p.ok && p.item && p.item.pw) { item = p.item; fromSignup = true; }
  }
  if (!item || !item.pw) { say(msg("pmSaveNone"), true); return; }
  say(msg("pmSaveAsk", [new URL(item.url).host, item.user || "—"]));
  $("saveAsk").hidden = false;
  $("saveYes").onclick = () => {
    api.runtime.sendMessage({ t: "pm-save", item: item }).then((r) => {
      item = null;
      if (fromSignup) api.runtime.sendMessage({ t: "pm-pending-done", tab: tab.id }).catch(() => {});
      if (r && r.ok) window.close(); else say(msg("pmSaveFail"), true);
    }, () => say(msg("pmSaveFail"), true));
  };
  $("saveNo").onclick = () => { item = null; $("saveAsk").hidden = true; say(""); };
  $("saveYes").focus();
});

/* A newer add-on (background.js checkAddonVersion): say so, link to the download page. */
api.storage.local.get("addonNew").then((g) => {
  const v = g && g.addonNew;
  if (!v || !OrosExt.newerVersion(v, api.runtime.getManifest().version)) return;
  $("addonNewTxt").textContent = msg("addonNew2", [v, api.runtime.getManifest().version]);
  $("addonNew").hidden = false;
}, () => {});
/* ADDON-REL: the installed version, always shown, so a reload that did
   not take is visible. */
$("addonVer").textContent = msg("addonVer", [api.runtime.getManifest().version]);
$("addonGet").addEventListener("click", (ev) => {
  ev.preventDefault();
  api.tabs.create({ url: OrosExt.DOWNLOAD_URL }).then(() => window.close());
});

/* PW-AF7: suggestions inside page forms need the add-on on all https
   sites; one click here asks the browser (background.js registers
   inline.js when the permission arrives). Off in the options: no ask. */
const ALL_SITES = "https://*/*";
Promise.all([
  api.storage.sync.get({ pmInline: true }).catch(() => ({ pmInline: true })),
  api.permissions.contains({ origins: [ALL_SITES] }).catch(() => true)
]).then(([g, has]) => { $("inlineAsk").hidden = g.pmInline === false || has; });
$("inlineYes").addEventListener("click", () => {
  api.permissions.request({ origins: [ALL_SITES] }).then((ok) => {
    if (ok) { $("inlineAsk").hidden = true; say(msg("popInlineOn")); }
  }, () => {});
});

let triedFirst = false;
async function start() {
  say("");
  base = await getBase();
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  tab = tabs && tabs[0] ? tabs[0] : null;
  const perm = await api.permissions.contains({ origins: [originPattern()] }).catch(() => false);
  if (perm) await V.refreshAll(base);
  const copy = await V.getCopy();
  if (!copy || (!copy.future && !PmVault.primaryKid(copy.slice))) {
    $("grant").hidden = perm;
    say(msg(perm ? "pmNoCopy" : "pmNeedPerm", [new URL(base).host]));
    show("need");
    if (perm && !triedFirst) {
      triedFirst = true;
      say(msg("pmUpdating"));
      const r = await api.runtime.sendMessage({ t: "pm-update" }).catch(() => null);
      if (r && r.ok) { start(); return; }
      say(msg("pmNoCopy", [new URL(base).host]));
    }
    return;
  }
  if (copy.future) { say(msg("pmFuture"), true); show("need"); $("grant").hidden = true; return; }
  data = await V.open();
  const stale = perm && !(copy.at > Date.now() - STALE) && !(await api.tabs.query({ url: originPattern() }).catch(() => [])).length;
  if (!data) { showUnlock(); if (stale) update(false); return; }
  show("open");
  render();
  if (stale) update(false);
}
start();
