// ============================================================
// orOS Settings › Screen time (settings/screentime.js, ST-1)
// Loaded by settings/settings.js only when the section first opens
// (Settings size budget, with screentime.css). Draws the section from
// the shell's snapshot (s.screentime, device/screentime.js) with the
// page's own helpers (ctx): the switch, the picked day (its apps,
// longest first), the last 7 days as columns and Clear history.
// Owns no data: every change goes through ctx.set() to the shell.
// The picked day lives in memory only (R10). Strings used only here
// are added to SettingsCore's tables on load (a pack language: its i18n/<code> pack).
// ============================================================
(function () {
  "use strict";

  var STR = {
    en: {
      "st.hint": "Counts the app in front while orOS is on screen, unlocked and in use (or playing sound or video). It stays on this device: never synced, never in a backup, never seen by the Assistant or orOS Gate. Kept for 4 weeks.",
      "st.offKept": "Counting is off. What was counted before stays until you clear it.",
      "st.today": "Today",
      "st.total": "In total",
      "st.weekHint": "Tap a day to see its apps.",
      "st.none": "Nothing counted on this day.",
      "st.desk": "Desktop",
      "st.sens": "Sensitive work",
      "st.dayAria": "{day}: {time}",
      "st.clearSure": "Tap again to clear",
      "st.clear.hint": "Removes every counted day from this device.",
      "st.limits.hint": "5 minutes before a limit you get a quiet notice. At the limit a card asks whether to take a break: the app stays open under it, nothing is lost, and one tap goes on. Settings has no limit.",
      "st.limit.none": "No limit",
      "st.limit.used": "{used} of {limit} today",
      "st.limits.empty": "The apps you use appear here once they have been counted.",
      "st.bed.on": "Bedtime on this device",
      "st.bed.hint": "From the time you choose, the whole screen slowly turns grey, so it is easier to stop. Your apps keep working as usual. 15 minutes before, a quiet notice; Not tonight (in the notice, in Quick settings or here) leaves it off until the next evening. Only on this device.",
      "st.bed.from": "From",
      "st.bed.to": "Until",
      "st.bed.days": "Evenings",
      "st.bed.sleep": "Also turn on Sleep focus",
      "st.bed.sleep.hint": "Sleep focus is shared by all your devices, so it also silences the others until the night ends.",
      "st.bed.skip": "Not tonight",
      "st.bed.unskip": "On again tonight",
      "st.bed.now": "Bedtime now, until {t}.",
      "st.bed.next": "Next: {day} at {t}.",
      "st.bed.skipped": "Off tonight.",
      "st.bed.noDays": "Pick at least one evening.",
      "st.brk.hint": "Reminders from the time you use the screen, not the clock. Time away counts as a break: a minute rests the eyes, five minutes count as standing up. They wait during a focus mode, Do Not Disturb, a game, full screen and calls. Only on this device.",
      "st.brk.eyes": "Rest your eyes (20-20-20)",
      "st.brk.eyes.hint": "Every 20 minutes: look at something about 6 metres away for 20 seconds.",
      "st.brk.stand": "Stand up",
      "st.brk.stand.hint": "Stand up, stretch and walk a little.",
      "st.brk.every": "Every",
      "st.brk.hours": "Only in working hours",
      "st.brk.hours.hint": "No reminders and no counting outside these hours and days.",
      "st.brk.from": "From", "st.brk.to": "to", "st.brk.days": "Days",
      "st.brk.d1": "Mon", "st.brk.d2": "Tue", "st.brk.d3": "Wed", "st.brk.d4": "Thu", "st.brk.d5": "Fri", "st.brk.d6": "Sat", "st.brk.d0": "Sun",
      "st.brk.next": "Next in {m} min of use."
    },
    el: {
      "st.hint": "Μετράει την εφαρμογή που είναι μπροστά, όσο το orOS φαίνεται, είναι ξεκλείδωτο και το χρησιμοποιείς (ή παίζει ήχος ή βίντεο). Μένει σε αυτή τη συσκευή: δεν συγχρονίζεται, δεν μπαίνει σε αντίγραφο ασφαλείας και δεν το βλέπουν ποτέ ο Βοηθός ή το orOS Gate. Κρατιέται 4 εβδομάδες.",
      "st.offKept": "Η μέτρηση είναι κλειστή. Ό,τι μετρήθηκε πριν μένει μέχρι να το σβήσεις.",
      "st.today": "Σήμερα",
      "st.total": "Συνολικά",
      "st.weekHint": "Πάτησε μια ημέρα για να δεις τις εφαρμογές της.",
      "st.none": "Δεν μετρήθηκε τίποτα αυτή την ημέρα.",
      "st.desk": "Επιφάνεια εργασίας",
      "st.sens": "Ευαίσθητη δουλειά",
      "st.dayAria": "{day}: {time}",
      "st.clearSure": "Πάτησε ξανά για σβήσιμο",
      "st.clear.hint": "Σβήνει όλες τις ημέρες που μετρήθηκαν από αυτή τη συσκευή.",
      "st.limits.hint": "5 λεπτά πριν από ένα όριο βγαίνει μια ήσυχη ειδοποίηση. Στο όριο μια κάρτα ρωτά αν θέλεις διάλειμμα: η εφαρμογή μένει ανοιχτή από κάτω, δεν χάνεται τίποτα και ένα πάτημα συνεχίζει. Οι Ρυθμίσεις δεν έχουν όριο.",
      "st.limit.none": "Χωρίς όριο",
      "st.limit.used": "{used} από {limit} σήμερα",
      "st.limits.empty": "Οι εφαρμογές που χρησιμοποιείς εμφανίζονται εδώ μόλις μετρηθούν.",
      "st.bed.on": "Ώρα για ύπνο σε αυτή τη συσκευή",
      "st.bed.hint": "Από την ώρα που διαλέγεις, όλη η οθόνη γίνεται σιγά σιγά γκρι, για να σταματάς πιο εύκολα. Οι εφαρμογές δουλεύουν κανονικά. 15 λεπτά πριν βγαίνει μια ήσυχη ειδοποίηση· το Όχι απόψε (στην ειδοποίηση, στις Γρήγορες ρυθμίσεις ή εδώ) την αφήνει κλειστή μέχρι το επόμενο βράδυ. Μόνο σε αυτή τη συσκευή.",
      "st.bed.from": "Από",
      "st.bed.to": "Έως",
      "st.bed.days": "Βράδια",
      "st.bed.sleep": "Άνοιξε και τη λειτουργία Ύπνος",
      "st.bed.sleep.hint": "Η λειτουργία Ύπνος είναι κοινή σε όλες τις συσκευές σου, άρα σιγάζει και τις άλλες μέχρι να τελειώσει η νύχτα.",
      "st.bed.skip": "Όχι απόψε",
      "st.bed.unskip": "Ξανά απόψε",
      "st.bed.now": "Ώρα για ύπνο τώρα, έως τις {t}.",
      "st.bed.next": "Επόμενη: {day} στις {t}.",
      "st.bed.skipped": "Όχι απόψε.",
      "st.bed.noDays": "Διάλεξε τουλάχιστον ένα βράδυ.",
      "st.brk.hint": "Υπενθυμίσεις από τον χρόνο που χρησιμοποιείς την οθόνη, όχι από το ρολόι. Ο χρόνος μακριά μετράει ως διάλειμμα: ένα λεπτό ξεκουράζει τα μάτια, πέντε λεπτά μετράνε για σήκωμα. Περιμένουν όσο τρέχει λειτουργία εστίασης, Μην ενοχλείτε, παιχνίδι, πλήρης οθόνη ή κλήση. Μόνο σε αυτή τη συσκευή.",
      "st.brk.eyes": "Ξεκούρασε τα μάτια (20-20-20)",
      "st.brk.eyes.hint": "Κάθε 20 λεπτά: κοίτα κάτι περίπου 6 μέτρα μακριά για 20 δευτερόλεπτα.",
      "st.brk.stand": "Σηκώσου λίγο",
      "st.brk.stand.hint": "Σηκώσου, τεντώσου και περπάτα λίγο.",
      "st.brk.every": "Κάθε",
      "st.brk.hours": "Μόνο σε ώρες δουλειάς",
      "st.brk.hours.hint": "Καμία υπενθύμιση και καμία μέτρηση έξω από αυτές τις ώρες και μέρες.",
      "st.brk.from": "Από", "st.brk.to": "έως", "st.brk.days": "Μέρες",
      "st.brk.d1": "Δευ", "st.brk.d2": "Τρί", "st.brk.d3": "Τετ", "st.brk.d4": "Πέμ", "st.brk.d5": "Παρ", "st.brk.d6": "Σάβ", "st.brk.d0": "Κυρ",
      "st.brk.next": "Επόμενη σε {m} λεπ. χρήσης."
    }
  };
  var C0 = window.SettingsCore;
  if (C0 && C0.STRINGS) {
    ["en", "el"].forEach(function (l) {
      Object.keys(STR[l]).forEach(function (k) { if (!(k in C0.STRINGS[l])) C0.STRINGS[l][k] = STR[l][k]; });
    });
  }

  var C, LANG, t, el, card, row, switchBtn, actions, confirmBtn, set, render, select, button;

  var stPick = null;
  function stLocale() { return LANG === "el" ? "el-GR" : "en-GB"; }
  function stDayDate(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  }
  function stDayName(key, today, long) {
    if (key === today && long) return t("st.today");   // a column keeps its weekday (narrow screens)
    try { return stDayDate(key).toLocaleDateString(stLocale(), long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short" }); }
    catch (e) { return key; }
  }
  function stPct(part, whole, min) {   // a bar's length: 0-100 %
    var v = whole > 0 ? Math.round(part / whole * 100) : 0;
    if (part > 0) v = Math.max(min || 0, v);
    return Math.max(0, Math.min(100, v)) + "%";
  }
  function stAppName(a) {
    return a.id === "~desk" ? t("st.desk") : a.id === "~sens" ? t("st.sens") : (a.name || a.id);
  }
  function secScreenTime(host, s) {
    var st = s.screentime;
    if (!st) { host.appendChild(el("p", "hint card-note", t("st.wait"))); return; }
    var c1 = card(null);
    c1.appendChild(row(t("st.on"), switchBtn(st.on, "screentime", function (v) { set("screentime", v); }, t("st.on")),
      { scope: "screentime", hint: t("st.hint") }));
    if (!st.on && st.has) c1.appendChild(el("p", "hint", t("st.offKept")));
    host.appendChild(c1);
    if (!st.on && !st.has) {           // bedtime and breaks work with counting off too
      if (st.bed && select && button) stBedCard(host, st.bed);
      if (st.breaks && select) stBreaksCard(host, st.breaks);
      return;
    }

    var days = st.days || [];
    var pick = null;
    days.forEach(function (d) { if (d.day === stPick) pick = d; });
    if (!pick) { pick = days[days.length - 1] || { day: st.today, total: 0, apps: [] }; stPick = null; }

    // The picked day: its total and its apps.
    var c2 = card(stDayName(pick.day, st.today, true));
    var tot = el("div", "st-total");
    tot.appendChild(el("span", "st-total-num", C.stDur(LANG, pick.total)));
    tot.appendChild(el("span", "hint", t("st.total")));
    c2.appendChild(tot);
    if (!pick.apps.length) c2.appendChild(el("p", "hint", t("st.none")));
    else {
      var ul = el("ul", "st-list");
      var top = pick.apps[0].secs || 1;
      pick.apps.forEach(function (a) {
        var li = el("li", "st-app");
        var hd = el("div", "st-app-head");
        hd.appendChild(el("span", "st-app-name", stAppName(a)));
        hd.appendChild(el("span", "st-app-time", C.stDur(LANG, a.secs)));
        li.appendChild(hd);
        var bar = el("div", "st-bar");
        var fill = el("span", "st-bar-fill");
        fill.style.width = stPct(a.secs, top, 2);
        bar.appendChild(fill);
        li.appendChild(bar);
        ul.appendChild(li);
      });
      c2.appendChild(ul);
    }
    host.appendChild(c2);

    // The last 7 days: one column each, the picked one marked.
    var c3 = card(t("st.week"));
    var max = 1;
    days.forEach(function (d) { if (d.total > max) max = d.total; });
    var wk = el("div", "st-week");
    days.forEach(function (d) {
      var b = el("button", "st-col" + (d.day === pick.day ? " on" : "") + (d.day === st.today ? " today" : ""));
      b.type = "button";
      b.setAttribute("data-k", "st-day:" + d.day);
      b.setAttribute("aria-pressed", d.day === pick.day ? "true" : "false");
      b.setAttribute("aria-label", t("st.dayAria", { day: stDayName(d.day, st.today, true), time: C.stDur(LANG, d.total) }));
      var col = el("span", "st-col-bar");
      var f = el("span", "st-col-fill");
      f.style.height = stPct(d.total, max, 4);
      col.appendChild(f);
      b.appendChild(col);
      b.appendChild(el("span", "st-col-day", stDayName(d.day, st.today, false)));
      b.addEventListener("click", function () { stPick = d.day; render(); });
      wk.appendChild(b);
    });
    c3.appendChild(wk);
    c3.appendChild(el("p", "hint", t("st.weekHint")));
    host.appendChild(c3);

    // S2: a daily limit per app (the apps of the last 7 days, most
    // used first, and every app that has a limit). Older shells send
    // no `limits`: no card.
    if (st.limits && select) {
      var c5 = card(t("st.limits"), "screentime");
      c5.appendChild(el("p", "hint", t("st.limits.hint")));
      var tot = {}, names = {}, no = st.noLimit || [];
      days.forEach(function (d) {
        d.apps.forEach(function (a) {
          if (a.id.charAt(0) === "~" || no.indexOf(a.id) !== -1) return;
          tot[a.id] = (tot[a.id] || 0) + a.secs;
          names[a.id] = a.name || a.id;
        });
      });
      Object.keys(st.limits).forEach(function (id) { if (!(id in tot)) { tot[id] = 0; } });
      var ids = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a] || (a < b ? -1 : 1); }).slice(0, 40);
      if (!ids.length) c5.appendChild(el("p", "hint", t("st.limits.empty")));
      var opts = [{ value: "0", label: t("st.limit.none") }].concat((st.choices || []).map(function (m) {
        return { value: String(m), label: C.stDur(LANG, m * 60) };
      }));
      ids.forEach(function (id) {
        var lim = st.limits[id] || 0;
        var sel = select(opts, String(lim), "st-limit:" + id, function (v) { set("screentimeLimit", { id: id, min: Number(v) }); });
        var hint = lim ? t("st.limit.used", { used: C.stDur(LANG, (st.used && st.used[id]) || 0), limit: C.stDur(LANG, lim * 60) }) : null;
        c5.appendChild(row(names[id] || (st.limitNames && st.limitNames[id]) || id, sel, { forId: sel.id, hint: hint }));
      });
      host.appendChild(c5);
    }

    // S3: bedtime (its own schedule on this device). Older shells send
    // no `bed`: no card.
    if (st.bed && select && button) stBedCard(host, st.bed);
    // BRK-1: breaks (eyes, stand up). Older shells send no `breaks`: no card.
    if (st.breaks && select) stBreaksCard(host, st.breaks);

    if (st.has) {
      var c4 = card(null);
      c4.appendChild(row(t("st.clear"), null, { hint: t("st.clear.hint") }));
      c4.appendChild(actions(confirmBtn(t("st.clear"), t("st.clearSure"), "st.clear", function () {
        stPick = null;
        set("screentimeClear", true);
      }, "danger")));
      host.appendChild(c4);
    }
  }

  function stHM(mins) { var h = Math.floor(mins / 60), m = mins % 60; return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m; }
  function stBedCard(host, b) {
    var c = card(t("st.bed"), "screentime");
    c.appendChild(row(t("st.bed.on"), switchBtn(b.on, "screentime-bed", function (v) { set("screentimeBed", { on: v }); }, t("st.bed.on")),
      { hint: t("st.bed.hint") }));
    if (b.on) {
      var times = [];
      for (var m = 0; m < 1440; m += 30) times.push({ value: String(m), label: stHM(m) });
      var f = select(times, String(b.from), "st-bed-from", function (v) { set("screentimeBed", { from: Number(v) }); });
      c.appendChild(row(t("st.bed.from"), f, { forId: f.id }));
      var to = select(times, String(b.to), "st-bed-to", function (v) { set("screentimeBed", { to: Number(v) }); });
      c.appendChild(row(t("st.bed.to"), to, { forId: to.id }));
      // Evenings, Monday first; the weekday names come from the browser.
      var wk = el("div", "st-days");
      wk.setAttribute("role", "group");
      wk.setAttribute("aria-label", t("st.bed.days"));
      [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
        var on = b.days.indexOf(d) !== -1;
        var name = "";
        try { name = new Date(2026, 10, 15 + d).toLocaleDateString(stLocale(), { weekday: "short" }); } catch (e) { name = String(d); }
        var bt = el("button", "st-day" + (on ? " on" : ""), name);
        bt.type = "button";
        bt.setAttribute("aria-pressed", on ? "true" : "false");
        bt.addEventListener("click", function () {
          var days = b.days.filter(function (x) { return x !== d; });
          if (!on) days.push(d);
          set("screentimeBed", { days: days });
        });
        wk.appendChild(bt);
      });
      c.appendChild(row(t("st.bed.days"), null, { stack: true }));
      c.appendChild(wk);
      if (!b.days.length) c.appendChild(el("p", "hint", t("st.bed.noDays")));
      if (b.focus) {
        c.appendChild(row(t("st.bed.sleep"), switchBtn(b.sleep, "screentime-bed-sleep", function (v) { set("screentimeBed", { sleep: v }); }, t("st.bed.sleep")),
          { hint: t("st.bed.sleep.hint") }));
      }
      var when = "";
      var fmt = function (ms) { return new Date(ms).toLocaleTimeString(stLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); };
      if (b.skipped) when = t("st.bed.skipped");
      else if (b.active) when = t("st.bed.now", { t: fmt(b.end) });
      else if (b.next) when = t("st.bed.next", { day: new Date(b.next).toLocaleDateString(stLocale(), { weekday: "long" }), t: fmt(b.next) });
      if (when) c.appendChild(el("p", "hint st-bed-when", when));
      if (b.active || b.next) {
        c.appendChild(actions(button(t(b.skipped ? "st.bed.unskip" : "st.bed.skip"), b.skipped ? "st.bed.unskip" : "st.bed.skip",
          function () { set("screentimeBedSkip", !b.skipped); })));
      }
    }
    host.appendChild(c);
  }

  // BRK-1 (Soffitta P7): eyes 20-20-20 and stand up, from time in use,
  // off by default, this device only.
  function stBreaksCard(host, b) {
    var c = card(t("st.brk"), "screentime");
    c.appendChild(el("p", "hint", t("st.brk.hint")));
    c.appendChild(row(t("st.brk.eyes"), switchBtn(b.eyes, "screentime-brk-eyes", function (v) { set("screentimeBreaks", { eyes: v }); }, t("st.brk.eyes")),
      { hint: b.eyes && b.left && b.left.eyes >= 0 ? t("st.brk.next", { m: b.left.eyes }) : t("st.brk.eyes.hint") }));
    c.appendChild(row(t("st.brk.stand"), switchBtn(b.stand, "screentime-brk-stand", function (v) { set("screentimeBreaks", { stand: v }); }, t("st.brk.stand")),
      { hint: b.stand && b.left && b.left.stand >= 0 ? t("st.brk.next", { m: b.left.stand }) : t("st.brk.stand.hint") }));
    if (b.stand) {
      var opts = (b.choices || [30, 45, 60]).map(function (m) { return { value: String(m), label: C.stDur(LANG, m * 60) }; });
      var sel = select(opts, String(b.every), "st-brk-every", function (v) { set("screentimeBreaks", { every: Number(v) }); });
      c.appendChild(row(t("st.brk.every"), sel, { forId: sel.id }));
    }
    // BRK-HOURS (Soffitta round 2): only inside working hours and days.
    if (b.eyes || b.stand) {
      c.appendChild(row(t("st.brk.hours"), switchBtn(!!b.hours, "screentime-brk-hours", function (v) { set("screentimeBreaks", { hours: v }); }, t("st.brk.hours")),
        { hint: t("st.brk.hours.hint") }));
      if (b.hours) {
        var line = el("div", "st-brk-hours");
        var tm = function (key, val, label) {
          var i = el("input");
          i.type = "time";
          i.value = val;
          i.id = "st-brk-" + key;
          i.setAttribute("aria-label", label);
          i.addEventListener("change", function () { if (i.value) { var p = {}; p[key] = i.value; set("screentimeBreaks", p); } });
          return i;
        };
        line.appendChild(el("span", "", t("st.brk.from")));
        line.appendChild(tm("from", b.from || "09:00", t("st.brk.from")));
        line.appendChild(el("span", "", t("st.brk.to")));
        line.appendChild(tm("to", b.to || "18:00", t("st.brk.to")));
        c.appendChild(line);
        var dl = el("div", "st-brk-days");
        dl.setAttribute("role", "group");
        dl.setAttribute("aria-label", t("st.brk.days"));
        var picked = Array.isArray(b.days) ? b.days : [1, 2, 3, 4, 5];
        [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
          var lb = el("label", "st-brk-day");
          var cb = el("input");
          cb.type = "checkbox";
          cb.checked = picked.indexOf(d) >= 0;
          cb.addEventListener("change", function () {
            var next = picked.filter(function (x) { return x !== d; });
            if (cb.checked) next.push(d);
            set("screentimeBreaks", { days: next });
          });
          lb.appendChild(cb);
          lb.appendChild(el("span", "", t(["st.brk.d0", "st.brk.d1", "st.brk.d2", "st.brk.d3", "st.brk.d4", "st.brk.d5", "st.brk.d6"][d])));
          dl.appendChild(lb);
        });
        c.appendChild(dl);
      }
    }
    host.appendChild(c);
  }

  window.SettingsScreenTime = {
    STRINGS: STR,
    draw: function (host, s, ctx) {
      C = ctx.C; LANG = ctx.LANG; t = ctx.t; el = ctx.el; card = ctx.card; row = ctx.row;
      switchBtn = ctx.switchBtn; actions = ctx.actions; confirmBtn = ctx.confirmBtn; set = ctx.set; render = ctx.render;
      select = ctx.select; button = ctx.button;
      secScreenTime(host, s);
    }
  };
})();
