// ============================================================
// orOS — widgets-claude.js (CLAUDE-W, P18; loaded by widgets.js 1.8.0)
// ------------------------------------------------------------
// Claude's activity through orOS Gate, for the desktop widget "claude"
// and the smart bar's Claude panel: the Pause Claude's changes switch,
// the approvals waiting (Approve / Not now), the last changes (Undo) and
// All changes. Loaded only when the Gate is on and the card or the
// panel needs it, so start-up does not carry it. widgets.js hands its
// helpers in (K); the pure parts (clWaitRows, clLaterKeep, clChgRows,
// clSure, clHold) are exported for node tests.
// Reads the Gate's own lists only; text only through textContent.
// ============================================================
(function (root) {
  "use strict";
  // CLAUDE-W (P18, 1.8.0): Claude's activity through orOS Gate. Read from
  // the Gate's own lists (gate.js waiting() and changes(), nothing new is
  // kept); the only record of the card's own is "Not now": the approvals
  // set aside on this device (device-local oros-wg-cl-later [ids] ≤ 50),
  // which still wait in Settings › orOS Gate › Waiting approvals.
  var CL_LATER = "oros-wg-cl-later", CL_LATER_MAX = 50, CL_WAIT = 3, CL_CHG = 5;
  // Never listed, whatever a list says (the Gate never reaches them).
  var CL_NEVER = ["passwords", "assistant"];
  function clIsId(v) { return typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v); }
  // The approvals shown: not set aside, at most max. → { n (all waiting), rows, more (not shown), aside }
  function clWaitRows(list, later, max) {
    var hide = {};
    (Array.isArray(later) ? later : []).forEach(function (id) { if (clIsId(id)) hide[id] = 1; });
    var all = (Array.isArray(list) ? list : []).filter(function (it) {
      return it && typeof it === "object" && clIsId(it.id) && CL_NEVER.indexOf(it.app) === -1;
    });
    var shown = all.filter(function (it) { return !hide[it.id]; });
    var rows = shown.slice(0, Math.max(0, max | 0));
    return { n: all.length, rows: rows, more: shown.length - rows.length, aside: all.length - shown.length };
  }
  // The set-aside ids still waiting (the rest were answered elsewhere or expired).
  function clLaterKeep(later, list) {
    var live = {};
    (Array.isArray(list) ? list : []).forEach(function (it) { if (it && clIsId(it.id)) live[it.id] = 1; });
    return (Array.isArray(later) ? later : []).filter(function (id, i, l) { return clIsId(id) && live[id] && l.indexOf(id) === i; }).slice(-CL_LATER_MAX);
  }
  // The last changes (changes() is newest first): well-formed only, at most max.
  function clChgRows(list, max) {
    return (Array.isArray(list) ? list : []).filter(function (e) {
      return e && typeof e === "object" && clIsId(e.id) && typeof e.t === "number" && isFinite(e.t) && typeof e.app === "string" && CL_NEVER.indexOf(e.app) === -1;
    }).slice(0, Math.max(0, max | 0));
  }
  // An approval that removes something asks twice (an armed button), as in Settings.
  function clSure(it) { return !!it && (it.kind === "delete" || it.rm === true); }
  // The pause line: "" (not paused) | "long" (until resumed) | "until" (a time).
  function clHold(hold, now) { return typeof hold === "number" && hold > now ? (hold >= 8e15 ? "long" : "until") : ""; }

  var model = { CL_LATER: CL_LATER, CL_NEVER: CL_NEVER, clWaitRows: clWaitRows, clLaterKeep: clLaterKeep, clChgRows: clChgRows, clSure: clSure, clHold: clHold };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  if (typeof document === "undefined") return;
  root.orosWidgetsClaude = function (K) {
    var doc = root.document, host = K.host, el = K.el, btn = K.btn, t = K.t, call = K.call, loc = K.loc, hhmm = K.hhmm, gate = K.gate;
    var CSS = [
      ".wg-cl { display: flex; flex-direction: column; gap: 6px; }",
      "#wg-col.wg-strip .wg-card[data-wg=\"claude\"] { min-width: 0; }",
      ".wg-cl, .wg-cl > * { min-width: 0; }",
      ".wg-cl-pause { display: flex; align-items: center; gap: 10px; min-height: 40px; }",
      ".wg-cl-pause .wg-what { flex: 1; min-width: 0; font-size: 13.5px; }",
      ".wg-cl-sw { flex: none; width: 46px; height: 28px; border-radius: 999px; border: 1px solid var(--border); background: var(--accent-soft, rgba(127,127,127,.25));",
      "  position: relative; padding: 0; cursor: pointer; }",
      ".wg-cl-sw::after { content: \"\"; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: var(--text-dim); transition: left .15s; }",
      ".wg-cl-sw[aria-checked=\"true\"] { background: var(--accent); border-color: var(--accent); }",
      ".wg-cl-sw[aria-checked=\"true\"]::after { left: 21px; background: var(--wg-on, var(--accent-ink, #fff)); }",
      ".wg-cl-sw:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }",
      "@media (prefers-reduced-motion: reduce) { .wg-cl-sw::after { transition: none; } }",
      ".wg-cl-h { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-dim); margin: 6px 0 0; }",
      ".wg-cl-it { display: flex; flex-direction: column; gap: 3px; padding: 6px; border-radius: 10px; background: var(--accent-soft, rgba(127,127,127,.12)); }",
      ".wg-cl-it .wg-what { font-size: 13.5px; font-weight: 700; overflow-wrap: anywhere; }",
      ".wg-cl-d { font-size: 12px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".wg-cl-d.wg-cl-wrap { white-space: normal; }",
      ".wg-cl-act { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }",
      ".wg-cl-act .wg-btn, .wg-cl-ch .wg-btn { min-height: 36px; padding: 0 12px; border: 1px solid var(--border); font-size: 13px; }",
      ".wg-cl-act .wg-cl-yes { background: var(--accent); color: var(--wg-on, var(--accent-ink, #fff)); border-color: var(--accent); font-weight: 700; }",
      ".wg-cl-act .wg-cl-yes.wg-cl-arm { background: var(--danger, #c33); border-color: var(--danger, #c33); color: #fff; }",
      ".wg-cl-act .wg-btn:disabled, .wg-cl-ch .wg-btn:disabled { opacity: .4; cursor: default; }",
      ".wg-cl-ch { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 6px; }",
      ".wg-cl-ch .wg-cl-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }",
      ".wg-cl-ch .wg-what { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".wg-cl-ch .wg-when { font-size: 11.5px; color: var(--text-dim); }",
      ".wg-cl-ch .wg-cl-gone { flex: none; font-size: 12px; color: var(--text-dim); }",
      ".wg-cl-msg { font-size: 12.5px; color: var(--text); padding: 2px 6px; }",
      ".wg-cl-msg:empty { display: none; }",
      ".wg-cl .wg-foot { padding-top: 4px; }"
    ].join("\n");
    if (!doc.getElementById("wg-cl-css")) {
      var st = doc.createElement("style");
      st.id = "wg-cl-css";
      st.textContent = CSS;
      doc.head.appendChild(st);
    }
    function clLater() {
      try { var l = JSON.parse(localStorage.getItem(CL_LATER) || "[]"); return Array.isArray(l) ? l.filter(clIsId).slice(-CL_LATER_MAX) : []; } catch (e) { return []; }
    }
    function clLaterSet(l) {
      try { if (l.length) localStorage.setItem(CL_LATER, JSON.stringify(l.slice(-CL_LATER_MAX))); else localStorage.removeItem(CL_LATER); } catch (e) {}
    }
    function clStrict() { return !!call(function () { return host.strict(); }); }
    function clApp(id) {
      var s = String(id || "");
      var n = s ? call(function () { return host.appName(s); }) : "";
      return n || (s ? s.charAt(0).toUpperCase() + s.slice(1) : "orOS");
    }
    function clWhen(ms) {
      var d = new Date(ms), now = new Date(), L = loc();
      var same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      return call(function () {
        return same ? d.toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(L, { dateStyle: "short", timeStyle: "short" });
      }) || hhmm(d);
    }
    function clItems(n) { return n === 1 ? t("wg.cl.item1") : t("wg.cl.items").replace("{n}", String(n || 0)); }
    // What an approval asks, in words (gate.js wqItem: kind folder | delete | screen; other kinds as screen).
    function clWhat(it) {
      if (it.kind === "folder") return t(it.write ? "wg.cl.k.write" : "wg.cl.k.read");
      if (it.kind === "delete") return it.tool === "files_delete" ? t("wg.cl.k.delFiles").replace("{n}", String(it.n || 0))
        : t("wg.cl.k.del").replace("{n}", String(it.n || 0)).replace("{app}", clApp(it.app));
      return t("wg.cl.k.screen").replace("{app}", clApp(it.app)).replace("{tool}", String(it.tool || ""));
    }
    function clDetail(it) {
      if (it.kind === "folder") return it.path || "";
      if (it.paths && it.paths.length) return it.paths.join(", ") + (it.n > it.paths.length ? " …" : "");
      return it.what || "";
    }
    function clOpen(item, opts) {
      if (opts.close) call(opts.close);
      call(function () { root.__orosOpenAt("settings", { section: "services", item: item }); });
    }
    // opts: { preview (a gallery picture: nothing asked, nothing pressed), close (the bar's panel) }
    function clBlock(opts) {
      opts = opts || {};
      var b = { node: el("div", "wg-cl"), key: "", msg: "", busy: false, arm: "", armT: 0, asked: 0 };
      b.node.setAttribute("data-wg-cl", "");
      var msgT = 0;
      function say(m) {
        b.msg = m;
        clearTimeout(msgT);
        if (m && !b.busy) msgT = setTimeout(function () { b.msg = ""; b.paint(true); }, 10000);
        b.paint(true);
      }
      function answer(G, it) {
        if (b.busy) return;
        if (clSure(it) && b.arm !== it.id) {
          b.arm = it.id;
          clearTimeout(b.armT);
          b.armT = setTimeout(function () { b.arm = ""; b.paint(true); }, 6000);
          b.paint(true);
          var a = b.node.querySelector(".wg-cl-arm");
          if (a) a.focus();
          return;
        }
        clearTimeout(b.armT);
        b.arm = ""; b.busy = true;
        say(t("wg.cl.busy"));
        Promise.resolve().then(function () { return G.waitingAnswer([it.id], true); }).then(function (done) {
          b.busy = false;
          say(t(done && done.length ? "wg.cl.yes.done" : "wg.cl.yes.later"));
        }, function (e) {
          b.busy = false;
          say(t(e && e.code === "offline" ? "wg.cl.offline" : "wg.cl.fail"));
        });
      }
      function later(it) {
        var l = clLater();
        if (l.indexOf(it.id) === -1) l.push(it.id);
        clLaterSet(l);
        say(t("wg.cl.later.done"));
      }
      function undo(G, e) {
        if (b.busy) return;
        b.busy = true;
        say(t("wg.cl.busy"));
        Promise.resolve().then(function () { return G.undo(e.id); }).then(function (r) {
          r = r || {};
          b.busy = false;
          say(!r.ok ? t(r.later ? "wg.cl.undo.later" : "wg.cl.undo.fail")
            : r.kept ? t("wg.cl.undo.kept").replace("{n}", String(r.n || 0)).replace("{k}", String(r.kept))
            : t("wg.cl.undo.done").replace("{n}", String(r.n || 0)));
        }, function () { b.busy = false; say(t("wg.cl.undo.fail")); });
      }
      b.paint = function (force) {
        if (!host) return;
        var G = gate(), now = Date.now();
        var st = (G && call(function () { return G.state(); })) || { on: false };
        var wl = st.on ? call(function () { return G.waiting(); }) || [] : [];
        var ch = st.on ? call(function () { return G.changes(); }) || [] : [];
        // the list again now and then (the Gate also asks on connect and on screen)
        if (st.on && !opts.preview && now - b.asked > 120000) { b.asked = now; call(function () { G.waitingRefresh(); }); }
        var lat = clLater();
        if (st.on && call(function () { return G.waitingAt(); })) {
          var kept = clLaterKeep(lat, wl);
          if (kept.length !== lat.length) { clLaterSet(kept); lat = kept; }
        }
        var W = clWaitRows(wl, lat, CL_WAIT), C = clChgRows(ch, CL_CHG), strict = clStrict(), hold = clHold(st.hold, now);
        var key = [host.lang(), st.on ? 1 : 0, hold, st.hold || 0, strict ? 1 : 0, b.msg, b.busy ? 1 : 0, b.arm, W.n, W.more, W.aside,
          W.rows.map(function (it) { return it.id + it.kind; }).join(","), C.map(function (e) { return e.id + ":" + (e.done ? 1 : 0) + (e.undo ? 1 : 0); }).join(","),
          Math.floor(now / 60000)].join("|");
        if (!force && key === b.key) return;
        b.key = key;
        var n = b.node, keepK = doc.activeElement && n.contains(doc.activeElement) ? doc.activeElement.getAttribute("data-k") : null;
        n.textContent = "";
        if (!st.on) {
          n.appendChild(el("div", "wg-empty", t("wg.cl.off")));
          if (!opts.preview) n.appendChild(btn("wg-foot", t("wg.cl.turnOn"), function () { clOpen("gate", opts); }));
          return;
        }
        // Pause changes: the Gate's own per-device pause (Settings › orOS Gate)
        var pr = el("div", "wg-cl-pause");
        pr.appendChild(el("span", "wg-what", t("wg.cl.pause")));
        var sw = btn("wg-cl-sw", null, function () {
          var ok = call(function () { return G.setPause(hold ? 0 : Infinity); });
          say(ok ? "" : t("wg.cl.fail"));
        }, t("wg.cl.pause"));
        sw.setAttribute("role", "switch");
        sw.setAttribute("aria-checked", hold ? "true" : "false");
        sw.setAttribute("data-k", "pause");
        pr.appendChild(sw);
        n.appendChild(pr);
        if (hold) n.appendChild(el("div", "wg-cl-d wg-cl-wrap", hold === "long" ? t("wg.cl.paused.long") : t("wg.cl.paused.until").replace("{when}", clWhen(st.hold))));
        // Waiting for the owner's yes
        if (W.n) {
          n.appendChild(el("h3", "wg-cl-h", t("wg.cl.wait").replace("{n}", String(W.n))));
          W.rows.forEach(function (it) {
            var r = el("div", "wg-cl-it");
            r.appendChild(el("span", "wg-what", clWhat(it)));
            var d = strict ? "" : clDetail(it);
            if (d) { var dn = el("span", "wg-cl-d", d); dn.title = d; r.appendChild(dn); }
            if (it.rm) r.appendChild(el("span", "wg-cl-d", t("wg.cl.rm")));
            var act = el("div", "wg-cl-act"), armed = b.arm === it.id;
            var yes = btn("wg-cl-yes" + (armed ? " wg-cl-arm" : ""), t(armed ? "wg.cl.sure" : (it.kind === "delete" ? "wg.cl.yesDel" : "wg.cl.yes")),
              function () { answer(G, it); }, (armed ? t("wg.cl.sure") : t(it.kind === "delete" ? "wg.cl.yesDel" : "wg.cl.yes")) + " · " + clWhat(it));
            yes.setAttribute("data-k", "yes:" + it.id);
            var no = btn("", t("wg.cl.later"), function () { later(it); }, t("wg.cl.later") + " · " + clWhat(it));
            no.setAttribute("data-k", "no:" + it.id);
            yes.disabled = no.disabled = b.busy || !!opts.preview;
            act.appendChild(yes);
            act.appendChild(no);
            r.appendChild(act);
            n.appendChild(r);
          });
          if (W.more > 0 || W.aside > 0) {
            var rest = btn("wg-foot", t("wg.cl.more").replace("{n}", String(W.more + W.aside)), function () { clOpen("gate-wait", opts); });
            rest.setAttribute("data-k", "more");
            n.appendChild(rest);
          }
        }
        // Claude's last changes, newest first, each with Undo while it can be undone
        n.appendChild(el("h3", "wg-cl-h", t("wg.cl.last")));
        if (!C.length) n.appendChild(el("div", "wg-empty", t("wg.cl.none")));
        C.forEach(function (e) {
          var r = el("div", "wg-cl-ch");
          var tx = el("span", "wg-cl-t");
          tx.appendChild(el("span", "wg-what", clApp(e.app) + " · " + String(e.n || "") + " · " + clItems(e.k)));
          tx.appendChild(el("span", "wg-when", clWhen(e.t) + (e.dv ? " · " + String(e.dv).slice(0, 40) : "")));
          r.appendChild(tx);
          if (e.done) r.appendChild(el("span", "wg-cl-gone", t("wg.cl.undone")));
          else if (e.undo) {
            var u = btn("", t("wg.cl.undo"), function () { undo(G, e); }, t("wg.cl.undo") + " · " + clApp(e.app) + " · " + String(e.n || ""));
            u.setAttribute("data-k", "undo:" + e.id);
            u.disabled = b.busy || !!opts.preview;
            r.appendChild(u);
          }
          n.appendChild(r);
        });
        var m = el("div", "wg-cl-msg", b.msg);
        m.setAttribute("role", "status");
        n.appendChild(m);
        if (!opts.preview) {
          var all = btn("wg-foot", t("wg.cl.all"), function () { clOpen("gate", opts); });
          all.setAttribute("data-k", "all");
          n.appendChild(all);
        }
        if (keepK) { var f = n.querySelector('[data-k="' + keepK + '"]'); if (f && !f.disabled) f.focus(); }
      };
      return b;
    }
    return { block: clBlock };
  };
})(typeof window !== "undefined" ? window : globalThis);
