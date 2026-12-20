// ============================================================
// orOS Πίνακας W1a — «Προσοχή» and the feed folder (Today app side)
// ------------------------------------------------------------
// Draws the attention widget and the feed-folder widget; the logic is
// today/signal.js (OrosSignal, contract v1). today/today.js calls
//   OrosTodayAttn.widget(it, ctx), .feedsWidget(it, ctx),
//   .settings(body, ctx), .refreshFeeds(force)
// with ctx = { t, el, shellOf, iconFor, host, toast, render, res }.
//   - every text goes through textContent; the only markup is the
//     app's own static SVG
//   - an outside link opens in a new tab with noopener,noreferrer;
//     an orOS row opens its app (host.open), nothing is written
//   - device-local state "oros-today-attn" (R10, never synced):
//     snoozes / «ξέρω», muted sources, privacy areas, «Κρύψε τα
//     ποσά», the feed folder
//   - the feed folder is read from the orOS disk (parent orosFS):
//     <folder>/*.json, one file per producer, at most 50 files, each
//     at most 512 KB, when Πίνακας opens and every 5 minutes after
// Exposed as window.OrosTodayAttn.
// ============================================================
(function () {
  "use strict";
  var S = window.OrosSignal;
  if (!S) return;

  var KEY = "oros-today-attn";
  var FEED_EVERY_MS = 5 * 60 * 1000;
  var FEED_FILES_MAX = 50;
  var LEVEL_HEAD = { now: "a.now", soon: "a.soon", deadline: "a.deadline", fyi: "a.fyi" };

  function parentWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : null; } catch (e) { return null; }
  }
  function load() {
    try { return S.normState(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return S.normState(null); }
  }
  function save(st) {
    try { localStorage.setItem(KEY, JSON.stringify(S.normState(st))); return true; } catch (e) { return false; }
  }
  var state = load();
  var shownOpen = {};                    // session: which item's «Γιατί» is open
  var showFolded = false;

  // ---------- Feed folder ----------
  var feeds = { folder: "", at: 0, list: [], busy: null };
  function fsApi() {
    var p = parentWin();
    try { var f = p && p.orosFS; return f && typeof f.ls === "function" && typeof f.readText === "function" ? f : null; } catch (e) { return null; }
  }
  // → Promise; ctx.render() is called when something new was read.
  function refreshFeeds(force, onDone) {
    var folder = state.folder, F = fsApi();
    if (!folder || !F) { feeds = { folder: folder, at: Date.now(), list: [], busy: null, none: !F }; return Promise.resolve(false); }
    if (feeds.busy) return feeds.busy;
    if (!force && feeds.folder === folder && Date.now() - feeds.at < FEED_EVERY_MS) return Promise.resolve(false);
    var dir = "/internal/" + folder;
    feeds.busy = Promise.resolve().then(function () { return F.ls(dir); }).then(function (list) {
      var files = (list || []).filter(function (e) { return e && !e.dir && /\.json$/i.test(e.name || "") && e.name.charAt(0) !== "."; }).slice(0, FEED_FILES_MAX);
      return files.reduce(function (pr, e) {
        return pr.then(function (out) {
          var path = dir + "/" + e.name;
          var stat = typeof F.stat === "function" ? Promise.resolve().then(function () { return F.stat(path); }).catch(function () { return null; }) : Promise.resolve(null);
          return stat.then(function (st) {
            if (st && st.size > S.FEED_MAX_BYTES) { out.push({ file: e.name, feed: { ok: false, err: "size" } }); return out; }
            return Promise.resolve().then(function () { return F.readText(path); }).then(function (txt) {
              out.push({ file: e.name, feed: S.parseFeed(String(txt || "")) });
              return out;
            }, function () { out.push({ file: e.name, feed: { ok: false, err: "read" } }); return out; });
          });
        });
      }, Promise.resolve([]));
    }, function () { return null; }).then(function (out) {
      feeds = { folder: folder, at: Date.now(), list: out || [], busy: null, missing: out === null };
      if (onDone) onDone();
      return true;
    }, function () { feeds.busy = null; return false; });
    return feeds.busy;
  }
  function feedItems() {
    return feeds.list.filter(function (x) { return x.feed && x.feed.ok; }).map(function (x) { return x.feed.items; });
  }

  // ---------- Formatting ----------
  function money(ctx, a) {
    if (!a) return "";
    if (state.hide) return "•••";
    try {
      return a.currency ? new Intl.NumberFormat(ctx.locale(), { style: "currency", currency: a.currency }).format(a.value)
                        : new Intl.NumberFormat(ctx.locale(), { maximumFractionDigits: 2 }).format(a.value);
    } catch (e) { return String(a.value) + (a.currency ? " " + a.currency : ""); }
  }
  function dueText(ctx, due, today) {
    if (!due) return "";
    var day = S.dueDay(due);
    var tm = due.length > 10 ? (function () {
      try { return new Date(Date.parse(due)).toLocaleTimeString(ctx.locale(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
    })() : "";
    var d;
    if (day === today) d = ctx.t("today");
    else {
      try { d = new Date(Date.parse(day + "T12:00:00")).toLocaleDateString(ctx.locale(), { weekday: "short", day: "numeric", month: "short" }); }
      catch (e) { d = day; }
    }
    return tm ? d + " " + tm : d;
  }
  function when(ctx, iso) {
    try { return new Date(Date.parse(iso)).toLocaleString(ctx.locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return iso; }
  }
  function button(ctx, cls, text, onClick) {
    var b = ctx.el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  // ---------- Opening an item ----------
  function openItem(ctx, s) {
    var a = s.action;
    if (a && a.kind === "app") { var H = ctx.host(); if (H) H.open(a.app, a.target); return; }
    var url = a && a.kind === "url" ? a.url : s.link;
    if (url) { try { window.open(url, "_blank", "noopener,noreferrer"); } catch (e) {} }
  }

  // ---------- «Προσοχή» ----------
  function itemEl(ctx, s, today) {
    var li = ctx.el("li", "row attn-row lv-" + s.level);
    var b = ctx.el("button", "open");
    b.type = "button";
    if (s.app) b.appendChild(ctx.iconFor(s.app));
    else { var dot = ctx.el("span", "ico attn-dot"); dot.setAttribute("aria-hidden", "true"); b.appendChild(dot); }
    var tx = ctx.el("span", "txt");
    tx.appendChild(ctx.el("span", "r-title", s.title));
    var meta = ctx.el("span", "r-meta");
    var bits = [s.source];
    var dt = dueText(ctx, s.due, today);
    if (dt) bits.push(dt);
    if (s.amount) bits.push(money(ctx, s.amount));
    meta.textContent = bits.join(" · ");
    tx.appendChild(meta);
    b.appendChild(tx);
    var canOpen = (s.action && (s.action.kind === "app" || s.action.kind === "url")) || s.link;
    if (canOpen) b.addEventListener("click", function () { openItem(ctx, s); });
    else b.disabled = true;
    li.appendChild(b);
    var more = ctx.el("button", "ask attn-more");
    more.type = "button";
    more.textContent = "⋯";
    more.title = ctx.t("a.menu");
    more.setAttribute("aria-label", ctx.t("a.menuOf", { t: s.title }));
    var open = !!shownOpen[s.key];
    more.setAttribute("aria-expanded", open ? "true" : "false");
    li.appendChild(more);
    var box = ctx.el("div", "det attn-det");
    box.hidden = !open;
    if (s.why) {
      var w = ctx.el("div", "attn-why");
      w.appendChild(ctx.el("strong", "", ctx.t("a.why") + " "));
      w.appendChild(document.createTextNode(s.why));
      box.appendChild(w);
    }
    var acts = ctx.el("div", "det-acts");
    if (s.action && s.action.kind !== "app") acts.appendChild(button(ctx, "det-act", s.action.label, function () { openItem(ctx, s); }));
    function done(st, msg) { state = st; if (!save(state)) ctx.toast(ctx.t("s.fail")); else ctx.toast(msg); ctx.render(); }
    acts.appendChild(button(ctx, "det-act", ctx.t("a.tomorrow"), function () { done(S.snooze(state, s, "tomorrow", today), ctx.t("a.hidTomorrow")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.monday"), function () { done(S.snooze(state, s, "monday", today), ctx.t("a.hidMonday")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.known"), function () { done(S.snooze(state, s, "change", today), ctx.t("a.hidKnown")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.notMe", { s: s.source }), function () { done(S.mute(state, s.source, true), ctx.t("a.muted", { s: s.source })); }));
    box.appendChild(acts);
    li.appendChild(box);
    more.addEventListener("click", function () {
      var o = box.hidden;
      box.hidden = !o;
      more.setAttribute("aria-expanded", o ? "true" : "false");
      if (o) shownOpen[s.key] = 1; else delete shownOpen[s.key];
    });
    return li;
  }

  function widget(it, ctx) {
    var res = ctx.res, today = res.today;
    var own = S.fromRows(res, {
      late1: ctx.t("late1"), lateN: ctx.t("lateN", { n: "{n}" }), today: ctx.t("a.dueToday"),
      soon: ctx.t("a.dueSoon"), open: ctx.t("act.open")
    });
    state = S.prune(state, today);
    var r = S.rank([own].concat(feedItems()), state, today);
    var box = ctx.shellOf(it);
    box.className += " group attn";
    var head = ctx.el("div", "group-head attn-head");
    head.appendChild(ctx.el("span", "", ctx.t("w.attn")));
    head.appendChild(ctx.el("span", "count", String(r.total)));
    var sp = ctx.el("span", "attn-sp");
    head.appendChild(sp);
    var hide = button(ctx, "det-act attn-hide", state.hide ? ctx.t("a.showAmounts") : ctx.t("a.hideAmounts"), function () {
      state = S.setHide(state, !state.hide);
      save(state);
      ctx.render();
    });
    hide.setAttribute("aria-pressed", state.hide ? "true" : "false");
    head.appendChild(hide);
    box.appendChild(head);
    if (!r.total) box.appendChild(ctx.el("div", "more", ctx.t("a.none")));
    function section(level, list, extra) {
      if (!list.length && !extra) return;
      box.appendChild(ctx.el("div", "day-head attn-lv lv-" + level, ctx.t(LEVEL_HEAD[level])));
      var ul = ctx.el("ul", "rows");
      list.forEach(function (s) { ul.appendChild(itemEl(ctx, s, today)); });
      box.appendChild(ul);
      if (extra) box.appendChild(extra);
    }
    var foldBtn = null;
    if (r.folded.length) {
      var foldList = ctx.el("ul", "rows");
      r.folded.forEach(function (s) { foldList.appendChild(itemEl(ctx, s, today)); });
      foldList.hidden = !showFolded;
      foldBtn = ctx.el("div", "attn-fold");
      var fb = button(ctx, "det-act", ctx.t(showFolded ? "a.foldHide" : "a.foldShow", { n: r.folded.length }), function () {
        showFolded = !showFolded;
        foldList.hidden = !showFolded;
        fb.textContent = ctx.t(showFolded ? "a.foldHide" : "a.foldShow", { n: r.folded.length });
        fb.setAttribute("aria-expanded", showFolded ? "true" : "false");
      });
      fb.setAttribute("aria-expanded", showFolded ? "true" : "false");
      foldBtn.appendChild(fb);
      foldBtn.appendChild(foldList);
    }
    section("now", r.now, foldBtn);
    if (!ctx.focus) ["soon", "deadline", "fyi"].forEach(function (lv) {
      section(lv, r.rest.filter(function (s) { return s.level === lv; }));
    });
    if (r.hidden || r.off) {
      var foot = ctx.el("div", "more attn-foot");
      var bits = [];
      if (r.hidden) bits.push(ctx.t("a.hidden", { n: r.hidden }));
      if (r.off) bits.push(ctx.t("a.off", { n: r.off }));
      foot.appendChild(document.createTextNode(bits.join(" · ") + " "));
      if (r.hidden) foot.appendChild(button(ctx, "det-act", ctx.t("a.showAll"), function () {
        var n = S.normState(state);
        n.s = {};
        n.mute = {};
        state = n;
        save(state);
        ctx.render();
      }));
      box.appendChild(foot);
    }
    return box;
  }

  // ---------- Feed folder widget ----------
  var ERR = { size: "f.eSize", json: "f.eJson", shape: "f.eShape", version: "f.eVersion", producer: "f.eProducer", updated: "f.eUpdated", read: "f.eRead" };
  function folderForm(ctx, onSaved) {
    var form = ctx.el("form", "attn-folder");
    var uid = "af" + Math.random().toString(36).slice(2, 8);
    var lab = ctx.el("label", "", ctx.t("f.folder"));
    lab.htmlFor = uid;
    var inp = ctx.el("input");
    inp.id = uid;
    inp.type = "text";
    inp.value = state.folder;
    inp.placeholder = "Claude/…/attention";
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("spellcheck", "false");
    var ok = ctx.el("button", "det-act", ctx.t("f.save"));
    ok.type = "submit";
    form.appendChild(lab);
    form.appendChild(inp);
    form.appendChild(ok);
    form.appendChild(ctx.el("span", "hint", ctx.t("f.hint")));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = S.normFolder(inp.value);
      if (inp.value.trim() && !v) { ctx.toast(ctx.t("f.bad")); return; }
      state = S.setFolder(state, v);
      save(state);
      refreshFeeds(true, ctx.render);
      if (onSaved) onSaved();
      ctx.render();
    });
    return form;
  }
  function feedsWidget(it, ctx) {
    var box = ctx.shellOf(it);
    box.className += " group feeds";
    var head = ctx.el("div", "group-head");
    head.appendChild(ctx.el("span", "", ctx.t("w.feeds")));
    box.appendChild(head);
    if (!state.folder) {
      box.appendChild(ctx.el("div", "more", ctx.t("f.none")));
      box.appendChild(folderForm(ctx));
      return box;
    }
    var line = ctx.el("div", "more attn-path", ctx.t("f.reads", { p: state.folder }));
    box.appendChild(line);
    if (feeds.none) box.appendChild(ctx.el("div", "more", ctx.t("f.noDisk")));
    else if (feeds.missing) box.appendChild(ctx.el("div", "more", ctx.t("f.missing")));
    else if (feeds.folder === state.folder && !feeds.list.length && feeds.at) box.appendChild(ctx.el("div", "more", ctx.t("f.empty")));
    var ul = ctx.el("ul", "rows");
    var now = Date.now();
    feeds.list.forEach(function (x) {
      var li = ctx.el("li", "row");
      var tx = ctx.el("div", "txt feed-txt");
      if (x.feed.ok) {
        var st = S.stale(x.feed, now, "file");
        tx.appendChild(ctx.el("span", "r-title", x.feed.name));
        tx.appendChild(ctx.el("span", "r-meta" + (st ? " late" : ""),
          ctx.t(st ? "f.stale" : "f.fresh", { w: when(ctx, x.feed.updated) }) + " · " + ctx.t("f.items", { n: x.feed.items.length })));
      } else {
        tx.appendChild(ctx.el("span", "r-title", x.file));
        tx.appendChild(ctx.el("span", "r-meta late", ctx.t("f.unread") + ": " + ctx.t(ERR[x.feed.err] || "f.eShape")));
      }
      li.appendChild(tx);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var acts = ctx.el("div", "det-acts");
    acts.appendChild(button(ctx, "det-act", ctx.t("f.change"), function () {
      acts.replaceWith(folderForm(ctx));
    }));
    box.appendChild(acts);
    return box;
  }

  // ---------- Settings section ----------
  function settings(body, ctx) {
    body.appendChild(ctx.el("div", "set-sub", ctx.t("s.attn")));
    body.appendChild(ctx.check(ctx.t("a.hideAmounts"), ctx.t("s.hideHint"), !!state.hide, function (v) {
      state = S.setHide(state, v); save(state); ctx.render();
    }));
    body.appendChild(ctx.el("div", "set-row hint", ctx.t("s.areasHint")));
    S.AREAS.forEach(function (a) {
      body.appendChild(ctx.check(ctx.t("ar." + a), "", S.areaOn(state, a), function (v) {
        state = S.setArea(state, a, v); save(state); ctx.render();
      }));
    });
    var muted = Object.keys(state.mute);
    if (muted.length) {
      var row = ctx.el("div", "set-row");
      row.appendChild(ctx.el("span", "hint", ctx.t("s.mutedN", { l: muted.join(", ") })));
      var b = button(ctx, "det-act", ctx.t("a.showAll"), function () {
        var n = S.normState(state); n.mute = {}; state = n; save(state); b.remove(); ctx.render();
      });
      row.appendChild(b);
      body.appendChild(row);
    }
    body.appendChild(folderForm(ctx));
  }

  window.OrosTodayAttn = {
    widget: widget, feedsWidget: feedsWidget, settings: settings,
    refreshFeeds: refreshFeeds, state: function () { return S.normState(state); }
  };
})();
