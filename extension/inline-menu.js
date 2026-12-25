/* PW-AF7: the list inside a page's form (inline.html). This page is the
   add-on's own origin, so the web page around it cannot read it. It gets
   the names of the entries that fit from background.js with the token
   in its address (#…), shows them with textContent only, and on a click
   asks background.js to fill the one picked. Values never come here.
   Clickjacking guard (with inline.js): where the browser has
   IntersectionObserver v2, a pick counts only after the list has been
   fully visible, with nothing drawn over it, for 500 ms.
   PW-AF9: the same page shows "Use a strong password" (with the
   password itself, which only this page and background.js see) in a
   sign-up field, and "Save the login for … in orOS Passwords?" after a
   sign-up. */
"use strict";
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const msg = (k, subs) => api.i18n.getMessage(k, subs) || k;
  const token = location.hash.slice(1);
  const $ = (id) => document.getElementById(id);
  document.documentElement.lang = api.i18n.getUILanguage().slice(0, 2);
  document.querySelectorAll("[data-i18n]").forEach((el) => { const s = api.i18n.getMessage(el.getAttribute("data-i18n")); if (s) el.textContent = s; });

  /* visibility: null = the browser cannot tell (inline.js still checks) */
  let visibleSince = null, canTell = false;
  try {
    const io = new IntersectionObserver((list) => {
      const e = list[list.length - 1];
      if (!("isVisible" in e)) return;
      canTell = true;
      if (e.isVisible) { if (visibleSince == null) visibleSince = Date.now(); }
      else visibleSince = null;
    }, { threshold: [1.0], trackVisibility: true, delay: 100 });
    io.observe(document.body);
  } catch (e) { /* no IntersectionObserver v2 */ }
  const seen = () => !canTell || (visibleSince != null && Date.now() - visibleSince >= 500);

  const send = (m) => api.runtime.sendMessage(Object.assign({ token: token }, m)).catch(() => null);
  const done = (refocus) => send({ t: "ii-done", refocus: !!refocus });

  let busy = false;
  async function pick(id) {
    if (busy) return;
    if (!seen()) return;            // not (long enough) on screen: ignore the click
    busy = true;
    await send({ t: "ii-fill", id: id });
    busy = false;
  }

  function genRow(ul, pw) {
    const li = document.createElement("li");
    li.className = "gen";
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "option");
    const t = document.createElement("span");
    t.className = "t";
    t.textContent = msg("iiGen");
    const s = document.createElement("span");
    s.className = "s pw";
    s.id = "genPw";
    s.textContent = pw;
    b.append(t, s);
    b.addEventListener("click", (ev) => { if (ev.isTrusted) pick("gen"); });
    const again = document.createElement("button");
    again.type = "button";
    again.className = "again";
    again.textContent = "↻";
    again.title = msg("iiGenAgain");
    again.setAttribute("aria-label", msg("iiGenAgain"));
    again.addEventListener("click", async (ev) => {
      if (!ev.isTrusted) return;
      const a = await send({ t: "ii-regen" });
      if (a && a.ok && typeof a.gen === "string") s.textContent = a.gen;
    });
    li.append(b, again);
    ul.appendChild(li);
    const note = document.createElement("li");
    note.className = "note";
    note.textContent = msg("iiGenNote");
    ul.appendChild(note);
  }

  function saveAsk(x) {
    $("list").hidden = true;
    $("save").hidden = false;
    $("saveTxt").textContent = msg("iiSaveAsk", [String(x.host || "")]);
    $("saveUser").textContent = x.user ? msg("iiSaveUser", [String(x.user)]) : "";
    $("saveUser").hidden = !x.user;
    $("saveYes").onclick = async (ev) => {
      if (!ev.isTrusted || !seen() || busy) return;
      busy = true;
      const a = await send({ t: "ii-save" });
      busy = false;
      if (!a || !a.ok) { $("saveFail").hidden = !!(a && a.why === "hidden"); $("saveNote").hidden = !$("saveFail").hidden; }
    };
    $("saveNo").onclick = (ev) => { if (ev.isTrusted) send({ t: "ii-nosave" }); };
    $("saveYes").focus();
  }

  function render(r) {
    const ul = $("list");
    ul.textContent = "";
    if (!r || !r.ok) { done(false); return; }
    if (typeof r.gen === "string") { genRow(ul, r.gen); return; }
    if (r.save) { saveAsk(r.save); return; }
    if (r.locked) {
      ul.hidden = true;
      $("locked").hidden = false;
      $("unlock").onclick = async () => {
        if (!seen()) return;
        const a = await send({ t: "ii-unlock" });
        if (!a || !a.ok) $("lockedHint").hidden = false;
      };
      return;
    }
    (r.rows || []).forEach((x) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "option");
      const t = document.createElement("span");
      t.className = "t";
      t.textContent = (x.fav ? "★ " : "") + (x.title || x.sub || "—");
      b.appendChild(t);
      if (x.sub) { const s = document.createElement("span"); s.className = "s"; s.textContent = x.sub; b.appendChild(s); }
      b.addEventListener("click", (ev) => { if (ev.isTrusted) pick(x.id); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (!ul.children.length) done(false);
  }

  /* keyboard: arrows move, Escape goes back to the field */
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { ev.preventDefault(); done(true); return; }
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    const bs = Array.from(document.querySelectorAll("button:not([hidden]):not(.again)")).filter((b) => b.offsetParent);
    if (!bs.length) return;
    ev.preventDefault();
    const i = bs.indexOf(document.activeElement);
    if (ev.key === "ArrowUp" && i <= 0) { done(true); return; }
    bs[Math.max(0, Math.min(bs.length - 1, i < 0 ? 0 : i + (ev.key === "ArrowDown" ? 1 : -1)))].focus();
  });
  /* the parent focuses this frame on ArrowDown: put focus on the first entry */
  window.addEventListener("focus", () => {
    if (document.activeElement === document.body) { const b = document.querySelector("button:not([hidden])"); if (b && b.offsetParent) b.focus(); }
  });

  if (!/^[0-9a-f]{32}$/.test(token)) return;
  send({ t: "ii-list" }).then(render);
})();
