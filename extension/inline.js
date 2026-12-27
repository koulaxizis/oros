/* orOS add-on, Passwords: suggestions inside page forms (PW-AF7).
   Registered by background.js on https pages (top frame only) once the
   person allowed the add-on on all sites; never on the orOS address.
   It runs in the add-on's isolated world and holds no vault data: on a
   click (or Tab / ArrowDown) into a login, card or address field it
   asks background.js whether there is anything to offer, and if so
   shows the add-on's own page (inline.html, another origin the page
   cannot read) in a closed shadow root on the browser's top layer.
   The entries, their names and the values never pass through here:
   the list lives in inline.html, and a pick is filled by background.js
   with the same fillInPage() as the toolbar window, after this script
   confirms the list was really visible (clickjacking guard, below).
   PW-AF9: a sign-up or new-password field gets "Use a strong password"
   (the password is made by background.js and shown only inside
   inline.html; this script receives it only to put it in the field
   the person picked it for, and its confirm field), and a sign-up
   form sent with a new password leaves the login with background.js
   (memory only, 10 minutes), which then offers "Save the login in orOS
   Passwords?" in the same kind of frame, on this page or the next page
   of the same site.
   classify() and signupLogin() are exported for
   tests/extension-inline.test.js. */
(function () {
  "use strict";

  var NO_TYPES = ["hidden", "submit", "button", "reset", "image", "checkbox", "radio", "file", "range", "color",
                  "date", "datetime-local", "month", "week", "time", "search"];
  var TEXT = ["text", "email", "tel", "number", "", "url", "password"];
  var AC_LOGIN = ["username", "current-password", "one-time-code"];
  var AC_PERSON = ["given-name", "additional-name", "family-name", "name", "street-address", "address-line1", "address-line2",
                   "address-level1", "address-level2", "postal-code", "country", "country-name", "organization"];
  /* label words (lower case, accents removed), the same words as pmfill.js */
  var RX = {
    user: /user|e-?mail|login|account|χρηστη|benutzer|anmelde/,
    otp: /one.?time|otp|totp|2fa|mfa|two.?factor|verification|auth.?code|κωδικ.*(επαληθευσης|μιας)|bestatigungs|einmal/,
    card: /card.?holder|name.?on.?card|cc.?(name|num|exp|csc)|card.?num|credit.?card|cvv|cvc|κατοχ|αριθμ.*καρτας|karteninhaber|kartennummer/,
    cur: /current|\bold\b|existing|present|τρεχ|παλι|aktuell|bisherig|\balt/,
    newpw: /\bnew|confirm|repeat|again|retype|re-?enter|verify|create|choose|\bset.?password|νεο|νεου|επαναλ|επιβεβαι|ξανα|\bneu|wiederhol|bestatig/,
    signup: /sign.?up|register|registr|create.?(an?.?|your.?)?account|new.?account|join|εγγραφ|δημιουργ.*λογαριασμ|konto.?(erstell|anleg)/,
    signin: /sign.?in|log.?in|logon|συνδεση|εισοδος|anmelden/,
    person: /first.?name|given|fname|last.?name|surname|family.?name|lname|full.?name|street|addr(ess)?.?(line)?.?[12]?\b|zip|postal|post.?code|\bcity\b|town|ονομα|επωνυμο|οδος|διευθυνση|ταχυδρομικος|πολη|vorname|nachname|strasse|straße|postleitzahl|\bplz\b|stadt/
  };

  /* f: {tag, type, ac (autocomplete, lower case), words (name, id,
     placeholder, aria-label, label texts; lower case, no accents),
     pwAfter (a visible current-password field follows it in the same
     form), pwIndex / pwCount (for a password field: its place among
     the visible password fields of its form, and how many there are),
     signup (the form's own words say sign-up / register), readOnly,
     disabled}
     → "login" | "new" (PW-AF9: a sign-up or new-password field) |
       "card" | "person" | "" */
  function classify(f) {
    if (!f || f.tag !== "INPUT" || f.disabled || f.readOnly) return "";
    var type = String(f.type || "").toLowerCase();
    if (NO_TYPES.indexOf(type) >= 0 || TEXT.indexOf(type) < 0) return "";
    var tk = String(f.ac || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (tk.indexOf("new-password") >= 0) return type === "password" ? "new" : "";   // PW-AF9
    if (tk.some(function (t) { return AC_LOGIN.indexOf(t) >= 0; })) return "login";
    if (tk.some(function (t) { return t.indexOf("cc-") === 0; })) return "card";
    if (tk.some(function (t) { return AC_PERSON.indexOf(t) >= 0; })) return "person";
    var w = String(f.words || "");
    if (type === "password") {
      if (RX.otp.test(w) || RX.cur.test(w)) return "login";
      if (RX.newpw.test(w)) return "new";
      var cnt = f.pwCount | 0, at = f.pwIndex | 0;
      if (cnt === 2) return "new";                       // password + confirm (a sign-up)
      if (cnt >= 3) return at === 0 ? "login" : "new";   // current, new, confirm
      return f.signup ? "new" : "login";
    }
    if (RX.card.test(w)) return "card";
    if (f.pwAfter && RX.user.test(w)) return "login";
    if (f.pwAfter && (type === "email" || type === "text" || type === "tel" || type === "")) return "login";
    if (RX.otp.test(w)) return "login";
    if (/user|login|χρηστη|benutzer|anmelde/.test(w)) return "login";   // a two-step sign-in ("Όνομα χρήστη" before "όνομα")
    if (RX.person.test(w)) return "person";
    return "";
  }

  /* PW-AF9: the login a sign-up form is sending. fields: the form's
     visible inputs in page order, {type, ac, value, kind (classify)};
     → {user, pw} or null. The password is the first "new" field with a
     value; the user name an autocomplete username / email field, else
     the last filled text or e-mail field before that password. */
  function signupLogin(fields) {
    var list = Array.isArray(fields) ? fields : [];
    var at = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].kind === "new" && list[i].value) { at = i; break; }
    }
    if (at < 0) return null;
    var pw = String(list[at].value);
    if (!pw || pw.length > 4096) return null;
    var user = "";
    list.forEach(function (x) {
      if (!user && x && x.value && x.type !== "password" && /\b(username|email)\b/.test(String(x.ac || ""))) user = String(x.value);
    });
    if (!user) {
      for (var j = 0; j < at; j++) {
        var y = list[j];
        if (y && y.value && ["text", "email", "tel", ""].indexOf(String(y.type || "")) >= 0) user = String(y.value);
      }
    }
    return { user: user.trim().slice(0, 512), pw: pw };
  }

  if (typeof module === "object" && module.exports) { module.exports = { classify: classify, signupLogin: signupLogin }; return; }
  if (window.__orosInline) return;
  window.__orosInline = true;
  if (window !== window.top) return;

  var api = typeof browser !== "undefined" ? browser : chrome;

  function words(el) {
    var t = [el.name, el.id, el.getAttribute("placeholder"), el.getAttribute("aria-label")];
    try { if (el.labels) for (var i = 0; i < el.labels.length; i++) t.push(el.labels[i].textContent); } catch (e) {}
    return t.filter(Boolean).join(" ").slice(0, 300).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function shown(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  }
  function scopeOf(el) { return el.form || (el.closest && el.closest("form")) || document; }
  function formWords(scope) {
    var t = [];
    if (scope !== document) t.push(scope.id, scope.getAttribute("name"), scope.getAttribute("action"), scope.getAttribute("aria-label"));
    Array.prototype.forEach.call(scope.querySelectorAll("button, input[type=submit], h1, h2, legend"), function (b, i) {
      if (i < 12) t.push(b.tagName === "INPUT" ? b.value : b.textContent);
    });
    return t.filter(Boolean).join(" ").slice(0, 600).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function describe(el) {
    var scope = scopeOf(el);
    var vis = Array.prototype.filter.call(scope.querySelectorAll("input[type=password]"), function (p) { return p === el || shown(p); });
    var pws = vis.filter(function (p) { return p !== el && !/new-password/i.test(p.getAttribute("autocomplete") || ""); });
    var isPw = String(el.type).toLowerCase() === "password";
    return {
      tag: el.tagName, type: el.type, ac: el.getAttribute("autocomplete") || "", words: words(el),
      readOnly: el.readOnly, disabled: el.disabled,
      pwAfter: pws.some(function (p) { return el.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING; }),
      pwIndex: isPw ? vis.indexOf(el) : -1, pwCount: isPw ? vis.length : 0,
      signup: isPw && vis.length === 1 ? (function (w) { return RX.signup.test(w) && !RX.signin.test(w); })(formWords(scope)) : false
    };
  }
  function fieldOf(ev) {
    var path = ev.composedPath ? ev.composedPath() : [ev.target];
    var el = path && path[0];
    return el && el.tagName === "INPUT" ? el : null;
  }

  /* ---------- the menu ---------- */
  var host = null, root = null, pop = null, frame = null;
  var state = null;   // { token, field, kind, shownAt, h, bar }
  var asking = false;
  var WIDTH_MIN = 260, WIDTH_MAX = 360, ROW = 46, HEAD = 30, LOCKED = 104, GEN = 122, SAVE = 182, SAVE_W = 340;
  var canPopover = typeof HTMLElement.prototype.showPopover === "function";

  function build() {
    if (host && host.isConnected) return;
    host = document.createElement("oros-fill");
    root = host.attachShadow({ mode: "closed" });
    var st = document.createElement("style");
    st.textContent =
      ":host{all:initial!important;position:static!important;display:block!important;opacity:1!important;" +
      "visibility:visible!important;filter:none!important;transform:none!important}" +
      ".m{all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;" +
      "z-index:2147483647;opacity:1;filter:none;transform:none;display:none}" +
      ".m.on{display:block}" +
      "iframe{all:initial;display:block;border:0;border-radius:10px;box-shadow:0 6px 24px #0005;color-scheme:normal;background:transparent}";
    root.appendChild(st);
    pop = document.createElement("div");
    pop.className = "m";
    if (canPopover) pop.setAttribute("popover", "manual");
    root.appendChild(pop);
    document.documentElement.appendChild(host);
  }

  function place() {
    if (!state || !pop) return;
    if (state.bar) {   // PW-AF9 "Save the login?": top right of the window
      var bw = Math.min(SAVE_W, innerWidth - 16);
      pop.style.left = Math.max(4, innerWidth - bw - 12) + "px";
      pop.style.top = "12px";
      frame.style.width = bw + "px";
      frame.style.height = SAVE + "px";
      return;
    }
    var r = state.field.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.width < 2) { close(false); return; }
    var w = Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, Math.round(r.width)));
    var h = state.h;
    var left = Math.max(4, Math.min(Math.round(r.left), innerWidth - w - 4));
    var top = Math.round(r.bottom + 4);
    if (top + h > innerHeight - 4 && r.top - h - 4 > 4) top = Math.round(r.top - h - 4);
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    frame.style.width = w + "px";
    frame.style.height = h + "px";
  }

  function close(refocus) {
    var s = state;
    state = null;
    if (pop) {
      if (canPopover) { try { pop.hidePopover(); } catch (e) {} }
      pop.classList.remove("on");
      pop.textContent = "";
    }
    frame = null;
    if (s) {
      api.runtime.sendMessage({ t: "ii-close", token: s.token }).catch(function () {});
      if (refocus && s.field && s.field.isConnected) { try { s.field.focus({ preventScroll: true }); } catch (e) {} }
    }
  }

  function open(field) {
    if (asking || (state && state.field === field)) return;
    var kind = classify(describe(field));
    if (!kind) return;
    close(false);
    asking = true;
    var ask = { t: "ii-open", kind: kind };
    if (kind === "new") { ask.max = field.maxLength > 0 ? field.maxLength : 0; ask.min = field.minLength > 0 ? field.minLength : 0; }
    api.runtime.sendMessage(ask).then(function (r) {
      asking = false;
      if (!r || !r.show || typeof r.token !== "string" || document.activeElement !== field) return;
      show(r.token, { field: field, kind: kind,
        h: kind === "new" ? GEN : r.locked ? LOCKED : HEAD + ROW * Math.max(1, Math.min(4, r.rows | 0)) + 8 });
    }, function () { asking = false; });
  }
  function show(token, st) {
    build();
    frame = document.createElement("iframe");
    frame.setAttribute("title", "orOS");
    frame.setAttribute("tabindex", "-1");
    frame.src = api.runtime.getURL("inline.html") + "#" + token;
    pop.textContent = "";
    pop.appendChild(frame);
    state = { token: token, field: st.field || null, kind: st.kind, shownAt: Date.now(), h: st.h || SAVE, bar: !!st.bar };
    pop.classList.add("on");
    if (canPopover) { try { pop.showPopover(); } catch (e) {} }
    place();
  }

  /* ---------- PW-AF9: a strong password, and saving a new login ---------- */
  var proto = HTMLInputElement.prototype;
  function put(el, v) {
    try { el.focus({ preventScroll: true }); } catch (e) {}
    var d = Object.getOwnPropertyDescriptor(proto, "value");
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  /* the visible inputs of a form, in page order, with their kind */
  function formFields(scope) {
    return Array.prototype.filter.call(scope.querySelectorAll("input"), function (el) {
      return shown(el) && !el.disabled;
    }).map(function (el) {
      return { el: el, type: String(el.type || "").toLowerCase(), ac: String(el.getAttribute("autocomplete") || "").toLowerCase(),
               value: el.value, kind: classify(describe(el)) };
    });
  }
  /* the picked password goes into the field it was picked for and the
     other new-password fields of its form (the confirm field), never
     into a current-password field */
  function putNew(field, pw) {
    if (!field || !field.isConnected || typeof pw !== "string" || !pw) return 0;
    var n = 0;
    formFields(scopeOf(field)).forEach(function (x) {
      if (x.el === field || (x.kind === "new" && x.type === "password")) { put(x.el, pw); n++; }
    });
    if (n) { try { field.focus({ preventScroll: true }); } catch (e) {} }
    return n;
  }

  var sentAt = 0, sentPw = "";
  function sendSignup(scope) {
    var lg = signupLogin(formFields(scope));
    if (!lg) return;
    if (lg.pw === sentPw && Date.now() - sentAt < 3000) return;
    sentPw = lg.pw; sentAt = Date.now();
    api.runtime.sendMessage({ t: "ii-signup", user: lg.user, pw: lg.pw }).then(function () {
      setTimeout(askPending, 1500);      // a page that stays (no new page load)
    }, function () {});
  }
  var asked = false;
  function askPending() {
    if (state || document.visibilityState !== "visible") return;
    if (asked) return;
    asked = true;
    api.runtime.sendMessage({ t: "ii-pending" }).then(function (r) {
      asked = false;
      if (!r || !r.show || typeof r.token !== "string" || state) return;
      show(r.token, { kind: "save", bar: true, h: SAVE });
    }, function () { asked = false; });
  }

  /* Clickjacking guard: before background.js fills, the list must have
     been on screen for 500 ms, on the top layer, in a visible tab, and
     neither it nor the page root may be faded, filtered or moved away.
     The menu page adds its own IntersectionObserver v2 check where the
     browser has one (anything drawn over it). */
  function looksReal(token) {
    if (!state || state.token !== token || !frame || !host || !host.isConnected) return false;
    if (Date.now() - state.shownAt < 500) return false;
    if (document.visibilityState !== "visible") return false;
    if (host.parentNode !== document.documentElement) return false;
    if (canPopover) { try { if (!pop.matches(":popover-open")) return false; } catch (e) { return false; } }
    var chain = [pop, host, document.documentElement, document.body];
    for (var i = 0; i < chain.length; i++) {
      var el = chain[i];
      if (!el) continue;
      var cs = getComputedStyle(el);
      if (parseFloat(cs.opacity) < 1 || cs.visibility !== "visible" || (cs.filter && cs.filter !== "none")) return false;
      if (el !== pop && el !== host && cs.transform && cs.transform !== "none") return false;
    }
    var fr = frame.getBoundingClientRect();
    if (fr.width < 100 || fr.height < 30) return false;
    var x = fr.left + fr.width / 2, y = fr.top + Math.min(fr.height / 2, 20);
    var top = document.elementFromPoint(x, y);
    return top === host;
  }

  api.runtime.onMessage.addListener(function (m, sender, reply) {
    if (!m || sender.id !== api.runtime.id || sender.tab) return false;
    if (m.t === "ii-check") { reply({ ok: looksReal(m.token) }); return false; }
    if (m.t === "ii-done" && state && state.token === m.token) close(!!m.refocus);
    if (m.t === "ii-put") {
      if (!state || state.token !== m.token || state.kind !== "new") { reply({ n: 0 }); return false; }
      var f = state.field;
      close(false);
      reply({ n: putNew(f, m.pw) });
    }
    return false;
  });

  /* Open only on the person's own action: a click into the field,
     Tab into it, or ArrowDown in it. */
  var lastTab = 0;
  document.addEventListener("keydown", function (ev) {
    if (!ev.isTrusted) return;
    if (ev.key === "Tab") lastTab = Date.now();
    var f = fieldOf(ev);
    if (!f) return;
    if (ev.key === "Escape" && state && state.field === f) { close(false); return; }
    if (ev.key === "ArrowDown" && !ev.altKey) {
      if (state && state.field === f && frame) { ev.preventDefault(); try { frame.focus(); } catch (e) {} }
      else open(f);
    }
  }, true);
  document.addEventListener("focusin", function (ev) {
    if (!ev.isTrusted || Date.now() - lastTab > 400) return;
    var f = fieldOf(ev);
    if (f && !f.value) open(f);
  }, true);
  document.addEventListener("click", function (ev) {
    if (!ev.isTrusted) return;
    var f = fieldOf(ev);
    if (f) open(f);
  }, true);
  document.addEventListener("mousedown", function (ev) {
    if (!state || state.bar || !ev.isTrusted) return;
    var p = ev.composedPath ? ev.composedPath() : [ev.target];
    if (p.indexOf(host) >= 0 || p.indexOf(state.field) >= 0) return;
    close(false);
  }, true);
  document.addEventListener("input", function (ev) {
    if (state && !state.bar && ev.isTrusted && fieldOf(ev) === state.field) close(false);
  }, true);
  document.addEventListener("focusout", function () {
    setTimeout(function () {
      if (!state || state.bar) return;
      var a = document.activeElement;
      if (a === host || a === state.field) return;
      close(false);
    }, 0);
  }, true);
  addEventListener("scroll", function () { if (state) place(); }, true);
  addEventListener("resize", function () { if (state) place(); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState !== "visible") close(false); });
  addEventListener("pagehide", function () { close(false); });

  /* PW-AF9: a sign-up form being sent (submit, a click on its button,
     Enter in one of its fields) with a new password in it */
  function hasNew(scope) {
    return Array.prototype.some.call(scope.querySelectorAll("input[type=password]"), function (el) {
      return el.value && shown(el) && classify(describe(el)) === "new";
    });
  }
  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (f && f.tagName === "FORM" && hasNew(f)) sendSignup(f);
  }, true);
  document.addEventListener("click", function (ev) {
    if (!ev.isTrusted) return;
    var p = ev.composedPath ? ev.composedPath() : [ev.target];
    var b = null;
    for (var i = 0; i < p.length && i < 6; i++) {
      var el = p[i];
      if (!el || !el.tagName) continue;
      if (el.tagName === "BUTTON" || (el.tagName === "INPUT" && /^(submit|button|image)$/i.test(el.type)) ||
          String(el.getAttribute && el.getAttribute("role") || "") === "button") { b = el; break; }
    }
    if (!b || (b.tagName === "BUTTON" && /^(reset)$/i.test(b.type))) return;
    var scope = scopeOf(b);
    if (hasNew(scope)) sendSignup(scope);
  }, true);
  document.addEventListener("keydown", function (ev) {
    if (!ev.isTrusted || ev.key !== "Enter") return;
    var f = fieldOf(ev);
    if (!f) return;
    var scope = scopeOf(f);
    if (hasNew(scope)) sendSignup(scope);
  }, true);
  /* a login left from the page before (the sign-up sent, a new page) */
  setTimeout(askPending, 700);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") setTimeout(askPending, 300); });
})();
