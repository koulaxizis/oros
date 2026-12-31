// ============================================================
// orOS Today — App logic (v1.0.0)
// The summary of the day, from every app that has something dated:
// late tasks, today's rows, the next 3 days, and a top line
// (weather, holidays, name days).
//   - builds NOTHING itself: window.parent.orosToday.build() (the
//     shell's today/host.js) gathers the apps' today.js providers;
//     this file only draws the answer
//   - read-only: a row opens its item in its own app; "Ask the
//     Assistant" only pre-fills the Assistant's box
//     (__orosOpenAt("assistant", { ask })): nothing is sent until the
//     user presses Send. The button shows only where the Assistant's
//     own permission for that app is not "never" (assistant/core.js
//     permFor; NEVER_APPS untouched)
//   - settings (on/off, start hour, apps, quiet morning reminders)
//     are the shell's synced slice "today", written through
//     orosToday.setSetting
//   - no synced storage of its own; open/closed groups live in
//     sessionStorage "oros-today-ui" (R10)
//   - widgets (wave 48, today/layout.js): which sections and widgets
//     show, in which order and size, is THIS device's choice:
//     localStorage "oros-today-layout", never synced. "Customise"
//     edits it: drag by the handle, or the up / down buttons on touch
//     and keyboard, size, remove, add, back to the standard layout
//   - text is set with textContent only; the only markup written is
//     the app's own static SVG icons and the shell's app icons
// Sections:
//   1. Constants, i18n, helpers
//   2. Drawing
//   3. Assistant button
//   4. Settings dialog
//   5. Keyboard (Contract Β) + palette
//   6. Wiring & boot
// ============================================================
(function () {
  "use strict";

  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    console.log("today.js v" + (m ? m[1] : "?") + " boot");
  })();

  // ---------- 1. Constants, i18n, helpers ----------
  var UI_KEY = "oros-today-ui";
  function parentWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : null; }
    catch (e) { return null; }
  }
  function appLang() {
    try {
      var p = parentWin();
      if (p && (p.orosLang === "el" || p.orosLang === "en")) return p.orosLang;
      return localStorage.getItem("oros-lang") === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  // orosI18n (../i18n.js): the full language code, a pack language included.
  var LANG = window.orosI18n ? window.orosI18n.lang() : appLang();
  // P7 (BR-TODAY-54): one language on the Πίνακας, the orOS one. A
  // language that changes while the page is open (chosen in Settings,
  // or pulled from another device by sync, which the shell writes to
  // localStorage "oros-lang") reloads the page in it.
  function langNow() { try { return window.orosI18n ? window.orosI18n.lang() : appLang(); } catch (e) { return LANG; } }
  function followLang() {
    if (langNow() === LANG) return false;
    try { location.reload(); } catch (e) {}
    return true;
  }
  window.addEventListener("storage", function (e) { if (e && e.key === "oros-lang") setTimeout(followLang, 50); });
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }
  var I18N = {
    en: {
      app: "Dashboard", refresh: "Refresh", settings: "Settings", close: "Close",
      "cont.title": "Continue from your other devices", "cont.go": "Continue", "cont.hide": "Hide",
      "disc.title": "Suggestion of the week", "disc.game": "A game you have not played yet.",
      "disc.app": "An app you have not opened yet.", "disc.open": "Open", "disc.try": "Try it",
      "disc.opened": "You opened it this week.", "disc.no": "Not for me", "disc.mute": "Mute suggestions",
      "disc.noDone": "{app} will not be suggested again.",
      "disc.muted": "No more weekly suggestions. Turn them back on in Settings › Notifications.",
      "hello.morning": "Good morning, {name}", "hello.afternoon": "Good afternoon, {name}", "hello.evening": "Good evening, {name}",
      overdue: "Overdue", today: "Today", soon: "Coming up", tomorrow: "Tomorrow",
      late1: "1 day late", lateN: "{n} days late", allDay: "all day",
      more: "and {n} more in {app}",
      fold: "{n} contacts have their name day", foldShow: "show", foldHide: "hide",
      empty: "Nothing for today", emptySoon: "Nothing in the next days either.",
      emptyNext: "Have a look below at what is coming up.",
      off: "The daily summary is off. Turn it on in Settings (the gear button).",
      oldNote: "That notice was for {d}. Here is today.",
      noShell: "Open Today inside orOS to see your day.",
      ask: "Ask the Assistant about this", done: "Done (opens the app)", asked: "Opened in the Assistant. Nothing is sent until you press Send.",
      brief: "Briefing from the Assistant (sends today's summary to your AI service; you see the Ask first apps before)",
      "s.title": "Dashboard settings",
      "s.on": "Daily summary", "s.onHint": "One notice a day when something is late or due today.",
      "s.hour": "From", "s.hourHint": "The notice comes on the first open of orOS after this time.",
      "s.names": "Name the first three in the morning notice", "s.namesHint": "The notice says what comes first in Now. Never from a sensitive app, a private area you closed, or during Sensitive work.",
      "s.night": "Evening notice about tomorrow", "s.nightHint": "At the evening hour below: how many things tomorrow and from what time. Off: nothing in the evening.",
      "s.absorb": "Quiet the morning reminders the summary covers",
      "s.absorbHint": "Plants, chores, pet care, garage, to-dos, quotes, name days, the Minimalism proposal and the weather briefing stay quiet once the summary has come. Reminders at a set time still ring.",
      "s.apps": "Apps in the summary", "s.sens": "sensitive",
      "s.sensHint": "Sensitive apps are off until you switch them on.",
      "s.none": "No app gives the summary anything yet.",
      "s.fail": "Could not save. Storage may be full.",
      custom: "Customise", editDone: "Done",
      "w.top": "At a glance", "w.overdue": "Overdue", "w.today": "Today", "w.soon": "Coming up",
      "w.clock": "Clock", "w.weather": "Weather", "w.water": "Water", "w.habits": "Habits",
      "w.events": "Upcoming events", "w.todos": "To-dos", "w.together": "Together",
      "d.top": "Weather, name days, timers and other short lines",
      "d.overdue": "Tasks whose day has passed", "d.today": "What is due today",
      "d.soon": "The next three days", "d.clock": "The time and the date",
      "d.weather": "Today's weather line, in its own card", "d.water": "How much you've drunk today",
      "d.habits": "Habits still to do today", "d.events": "Calendar events of today and the next days",
      "d.todos": "To-Do tasks: late, today and the next days",
      "d.together": "Your days together, from Together",
      "e.move": "Drag to move: {w}", "e.up": "Move up: {w}", "e.down": "Move down: {w}",
      "e.size": "Size of {w}: {s}. Change",
      "e.S": "Small", "e.M": "Medium", "e.L": "Large", "e.F": "Full width", "p.title": "Profiles", "p.hint": "Start from a ready screen, then add or remove what you like. Only this device changes.", "p.all": "Everything", "p.freelancer": "Freelancer", "p.shop": "Small e-shop", "p.creator": "Creator / artist", "p.student": "Student", "p.home": "Home / family", "p.set": "Profile {p} set", "p.undo": "Undo",
      "e.remove": "Remove {w}", "e.add": "Add a widget", "e.addOne": "Add {w}",
      "e.reset": "Back to the standard layout", "e.all": "Every widget is on the screen.",
      "e.hint": "Drag a widget by its handle, or use the arrows. The layout is kept on this device only.",
      "e.rename": "Name of {w}", "e.font": "Text size of {w}: {s}. Change", "e.min": "Minimised", "e.grp": "Group of {w}", "fz.-1": "Smaller", "fz.0": "Normal", "fz.1": "Larger", "fz.2": "Largest", "fz.all": "Text size (all widgets)", "v.show": "Show {w}", "g.none": "No group", "g.new": "New group…", "g.def": "Group {n}", "g.name": "Group name", "g.remove": "Remove the group {g} (its widgets stay)", "g.up": "Move the group {g} up", "g.down": "Move the group {g} down", "g.count": "{n} widgets", "g.count1": "1 widget", "g.hint": "Groups and names are kept on this device only.",
      "m.work": "Work", "m.home": "Home", "m.travel": "Travel", "m.focus": "Focus", "m.none": "No mode", "m.auto": "By schedule", "m.on": "Mode: {m}", "m.bar": "Modes", "m.focusNote": "Focus: only what needs you now.", "lm.title": "Layouts and modes", "lm.hint": "Saved layouts, modes and the schedule stay on this device; Export carries them to another one.", "lm.saved": "Saved layouts", "lm.none": "No saved layouts yet.", "lm.use": "Use", "lm.useOne": "Use the layout {n}", "lm.used": "Layout {n} in use", "lm.del": "Delete the layout {n}", "lm.saveName": "Name of this screen", "lm.save": "Save this screen", "lm.saved1": "Saved as {n}", "lm.full": "Up to 12 saved layouts: delete one first.", "lm.export": "Export", "lm.import": "Import", "lm.imported": "Imported", "lm.impN": "{n} layouts imported", "lm.impErr": "This is not a Dashboard layouts file.", "lm.modes": "Modes", "lm.chips": "Mode buttons on the Dashboard", "lm.chipsHint": "Work, Home, Travel and Focus each keep their own screen: what you change in one stays in it. Focus shows only what needs you now.", "lm.theme": "orOS theme when {m} starts:", "lm.keep": "Keep as it is", "lm.light": "Light", "lm.dark": "Dark", "lm.sched": "Schedule", "lm.schedNone": "No schedule: modes change only when you tap them.", "lm.mode": "Mode", "lm.days": "Days", "lm.from": "From", "lm.to": "To", "lm.add": "Add", "lm.rule": "{m} · {d} · {f}–{to}", "lm.delRule": "Remove: {r}", "lm.badRule": "Pick at least one day and two different times.", "lm.ruleAdded": "Added: {r}",
      "e.moved": "{w}: place {n} of {m}", "e.removed": "{w} removed", "e.added": "{w} added",
      noWidgets: "No widgets on the screen. Press Customise to add some.",
      "none.habits": "No habits left for today", "none.todos": "No to-dos due in the next days",
      "none.events": "No events in the next days",
      "none.weather": "Nothing from Weather yet. Open it to choose a place.",
      "none.water": "Nothing from Water yet. Open it to start counting.",
      "none.together": "Nothing from Together yet. Open it to start counting.",
      det: "Details and suggestions", detOf: "Details and suggestions: {t}", tip: "Tip",
      "act.route": "Directions", "act.contact": "Open the card", "act.gift": "Gift idea to To-Do", "act.todo": "Add to To-Do",
      "act.later": "Tomorrow", "act.tick": "Tick it", "act.sip": "+1 glass", "act.open": "Open", "act.renew": "Renew", "act.putoff": "Put off", "act.email": "Email",
      "act.paid": "Paid", "act.next": "Next column", "act.postpone": "A day later", "act.sort": "Sort", "act.invoice": "Invoice", "act.list": "See the list",
      "w.tips": "Tips of the day", "d.tips": "Short advice from your apps' rows together: rain and an appointment, heat, late tasks, a busy day",
      "tp.hide": "Not today", "tp.mute": "Don't show this kind", "tp.hidden": "Hidden until tomorrow",
      "tp.muted": "This kind of tip is off. Turn it back on in Settings.",
      "s.tips": "Tips of the day", "s.tipsN": "{n} kinds of tip are off on this device.", "s.tipsN1": "One kind of tip is off on this device.", "s.tipsNone": "Every kind of tip is on.",
      "s.tipsOn": "Show muted tips again", "s.tipsDone": "Every kind of tip is on again.",
      "w.agenda": "Your day", "d.agenda": "Today's times in order, with the free stretches between them",
      "td.btn": "Tidy up", "td.done": "Cards put in the order that fills every row.", "td.undo": "Undo", "td.undone": "The order from before is back.",
      "td.same": "Already tidy: every row is full.", "td.solid": "The board has no holes.", "td.gaps": "The board still has holes.",
      "td.gapsBy": "Holes beside: {w}.", "q.title": "Quiet", "q.open": "Open {w} (nothing in it right now)",
      "hh.auto": "Height: auto", "hh.S": "Height: low", "hh.M": "Height: medium", "hh.L": "Height: tall", "e.height": "Height of {w}: {s}",
      "fl.all": "Whole year", "fl.data": "Only months with money", "ag.sugg": "Suggestion: {a} {f}–{t}", "ag.other": "Another task…", "ag.suggAt": "Plan {a} at {f}",
      "ag.plan": "Plan here", "ag.planAt": "Plan a task at {f}", "ag.drag": "Drag a task onto a free stretch, or tap Plan here:",
      "ag.from": "Planned from the Dashboard ({a})",
      "ag.free": "Free {f}–{t} ({d})", "ag.fit": "{n} tasks without a time could go here", "ag.fit1": "a task without a time could go here",
      "ag.none": "Nothing with a time today", "ag.m": "{m} min", "ag.h": "{h} h", "ag.hm": "{h} h {m} min",
      "eve.title": "Tomorrow", "eve.none": "Nothing planned for tomorrow yet.", "eve.first": "Tomorrow starts at {t}.",
      "s.eve": "Tomorrow in the evening", "s.eveHint": "From this hour Today shows tomorrow on top, so you can get ready tonight.",
      "s.eveOff": "Off", "wk.line": "Next 7 days: {l}",
      // Πίνακας W1a: «Προσοχή» + feed files (today/attn.js)
      "w.attn": "Needs you",
      "st.title": "Set up your Dashboard", "st.step": "Step {n} of 3", "st.q1": "What do you mostly do?", "st.h1": "Pick the closest one: the Dashboard starts from its cards. You can change everything later in Customise.", "st.q2": "Which apps should it show?", "st.h2": "Untick the apps you do not want here. Private apps stay out unless you add them in Settings.", "st.q3": "Simple or full?", "st.h3": "Simple shows only what needs you, today and the next days; full shows every card, the tabs and the charts.", "st.simple": "Simple", "st.full": "Full", "st.skip": "Skip", "st.back": "Back", "st.next": "Next", "st.done": "Done", "st.ready": "Your Dashboard is ready.",
      "sg.gen": "General", "sg.src": "Sources", "sg.notes": "Notices", "sg.find": "Find a setting", "sg.none": "No setting matches.",
      "hl.now0": "Nothing needs you now", "hl.now1": "One thing needs you now", "hl.nowN": "{n} things need you now", "hl.late1": "1 late", "hl.lateN": "{n} late", "hl.low": "lowest cash {a} ({d})", "sw.done": "Done", "ag.moreN": "Show {n} more", "f.settings": "Sources in Settings", "tg.day": "The day", "cs.maybe": "Possible: {l}.", "cs.mIn": "+{a} to invoice", "cs.mOut": "−{a} owed to creators", "cs.mEnd": "With them: {a} at the end.",
      "ky.title": "Keys", "ky.jk": "Next / previous line", "ky.enter": "Open the line", "ky.x": "I know (hide it until it changes)", "ky.s": "Tomorrow (hide it until tomorrow)", "ky.slash": "The command bar", "ky.q": "This list",
      "ab.what": "What is this?", "ab.whatOf": "What is {w}?",
      "sv.more": "Show the full Dashboard", "sv.on": "Simple view", "sv.onHint": "A short Dashboard: the command bar, the five most urgent lines and today. Customise and the tabs come with the full Dashboard.", "sv.off": "Full Dashboard. Simple view is in Settings (the gear button).", "a.cutN": "{n} more: show all",
      "tab.bar": "Show", "tab.all": "Everything", "tab.money": "Money", "tab.work": "Work", "tab.shop": "Shop & publishing", "tab.life": "Home & me", "tab.empty": "Nothing here right now.", "tab.n": "{t}, {n} need you",
      "d.attn": "What needs you, from every app and feed: now, soon, deadlines, good to know",
      "w.feeds": "From other programs",
      "d.feeds": "A folder of feed files that routines, sites or other apps write",
      "a.now": "Now",
      "a.soon": "Soon",
      "a.deadline": "Deadline",
      "a.fyi": "Good to know",
      "a.menu": "More",
      "a.menuOf": "More: {t}",
      "a.why": "Why do I see this?",
      "a.tomorrow": "Hide until tomorrow",
      "a.monday": "Until Monday",
      "a.known": "I know",
      "a.notMe": "Not interested: {s}",
      "a.hidTomorrow": "Hidden until tomorrow",
      "a.hidMonday": "Hidden until Monday",
      "a.hidKnown": "Hidden until it changes",
      "a.muted": "{s} will not show here. Settings brings it back.",
      "a.dueToday": "Due today",
      "a.dueSoon": "In the next days",
      "a.hideAmounts": "Hide amounts",
      "a.showAmounts": "Show amounts",
      "a.none": "Nothing needs you now.",
      "a.foldShow": "{n} more for now",
      "a.foldHide": "Fewer",
      "a.hidden": "{n} hidden",
      "a.off": "{n} in areas you turned off",
      "a.showAll": "Show them again",
      "f.folder": "Folder in Files",
      "f.save": "Save",
      "f.hint": "One JSON file per producer (orOS feed, version 1). Empty = no folder. Set once, it is used on all your devices.",
      "f.bad": "That folder path is not valid.",
      "f.none": "Choose a folder of feed files, for example the one your routines write to.",
      "f.reads": "Reads {p}",
      "f.noDisk": "The orOS disk is not reachable on this device.",
      "f.missing": "That folder is not on this device yet.",
      "f.empty": "No feed files in that folder yet.",
      "f.stale": "Not updated since {w}",
      "f.fresh": "Updated {w}",
      "f.items": "{n} items",
      "f.unread": "Not read",
      "f.eSize": "over 512 KB",
      "f.eJson": "not valid JSON",
      "f.eShape": "not a feed (version, producer, updated, items)",
      "f.eVersion": "needs a newer orOS",
      "f.eProducer": "the producer name is not valid",
      "f.eUpdated": "the update time is missing or has no time zone",
      "f.eRead": "could not be read",
      "f.change": "Change folder",
      // Πίνακας W7: the command bar
      "w.goals": "Goals", "d.goals": "Your goals for income, sales, orders and habits, with how far you are and whether you are on pace",
      "gl.k.in": "Income", "gl.k.sales": "Sales", "gl.k.orders": "Orders", "gl.k.habit": "A habit", "gl.habit": "Habit",
      "gl.p.w": "this week", "gl.p.m": "this month", "gl.p.y": "this year", "gl.name": "{k} {p}",
      "gl.of": "{v} of {t} ({p}%)", "gl.pace.done": "reached", "gl.pace.ok": "on pace", "gl.pace.behind": "behind pace",
      "gl.nodata": "Target {t}: nothing to measure yet", "gl.empty": "No goals yet: Edit adds one (income, sales, orders or a habit).",
      "gl.kind": "Goal", "gl.per": "Period", "gl.target": "Target (amount or number)", "gl.add": "Add goal", "gl.need": "Pick a goal and a target above zero.",
      "gl.full": "Up to {n} goals: remove one first.", "gl.del": "Remove the goal {n}",
      "gl.hint": "Income from Budget, sales from Billing's issued documents, orders from Shop, habits from Habits (days done, or the sum of a number habit). Goals follow you to all your devices.",
      "ot.title": "Your tabs", "ot.hint": "Make tabs of your own, e.g. Publishing or Sound, then tick in each card's settings the tabs it belongs to. They stay on this device.",
      "ot.name": "Name of the tab {t}", "ot.n": "{n} cards", "ot.del": "Remove the tab {t}", "ot.deleted": "Tab {t} removed", "ot.full": "Up to {n} tabs.",
      "ot.ph": "e.g. Publishing", "ot.new": "Name of a new tab", "ot.add": "Add tab", "ot.added": "Tab {t} added: tick its cards in their settings", "ot.in": "In the tab {t}", "ot.empty": "No cards in this tab yet: in Customise, tick this tab in the settings of the cards you want here.",
      "w.coupons": "Coupons", "d.coupons": "Your shop's active coupons: how often each was used this month and this year, the discount it gave, uses left and the last day",
      "cp.use": "{n} uses this month", "cp.use1": "1 use this month", "cp.yr": "{n} this year", "cp.disc": "{a} off this month", "cp.left": "{n} uses left", "cp.left1": "1 use left",
      "cp.ends": "ends {d}", "cp.soon": "ends {d}, soon", "cp.none": "No active coupons", "cp.go": "Coupon {c}: open", "cp.site": "The coupon on the site", "cp.all": "Coupons on the site", "cp.old": "Your shop sends its coupons with Store Pulse 1.11 and orOS Connect 1.10",
      "w.carts": "Abandoned carts", "d.carts": "Carts left with products for over an hour, counted by your shop without names or emails: how many and their value",
      "ct.wk": "Last 7 days", "ct.mo": "This month", "ct.line": "{n} carts · {a}", "ct.line1": "1 cart · {a}", "ct.zero": "none", "ct.since": "Counted since {d}", "ct.go": "{k}: open in Shop",
      "ct.off": "Cart counting is off in Store Pulse's settings", "ct.nos": "This site has no WooCommerce sessions to count", "ct.old": "Your shop counts abandoned carts with Store Pulse 1.11 and orOS Connect 1.10",
      "w.report": "Your week", "d.report": "This week from Monday against all of last week: money in and out, invoiced, shop sales, hours and habits. On Sunday it is the week's report",
      "rp.sun": "Sunday report", "rp.range": "{a} – {b}", "rp.in": "Money in", "rp.out": "Money out", "rp.inv": "Invoiced", "rp.shop": "Shop sales",
      "rp.orders": "{n} orders", "rp.orders1": "1 order", "rp.hours": "Hours tracked", "rp.habits": "Habit check-ins", "rp.last": "last week {v}",
      "rp.copy": "Copy as text", "rp.copied": "Week report copied", "rp.none": "Nothing counted this week yet", "rp.title": "Week {a} – {b}",
      "w.renew": "Renewals and expiries", "d.renew": "What expires or renews in the next 60 days: car papers from Garage, documents from Files and Passwords, yearly expenses from Budget",
      "rn.late": "since {d}", "rn.on": "{d}", "rn.row": "{t}, {d}, {a}", "rn.empty": "Nothing expires or renews in the next {n} days",
      "w.recent": "Recent work", "d.recent": "The Studio projects and Layout documents you changed last, to pick up where you left off",
      "rw.today": "today, {t}", "rw.yday": "yesterday, {t}", "rw.row": "{t}, {a}, {w}", "rw.empty": "Nothing yet: your Studio projects and Layout documents show here",
      "w.bench": "Project bench", "d.bench": "Songs and montages in progress, Layout documents and Writer texts, with how long they are and when you last worked on them, and a shelf with the music of each project",
      "bn.active": "in progress", "bn.resting": "resting", "bn.empty": "empty", "bn.all": "All", "bn.shelf": "Music shelf", "bn.songs": "Songs", "bn.parts": "parts: {n}", "bn.clips": "music clips: {n}",
      "bn.pages": "{n} pages", "bn.words": "{n} words", "bn.none": "Nothing yet: your songs in Studio, videos in Montage, documents in Layout and texts in Writer show here", "bn.row": "{t}, {a}, {s}, {l}, {w}",
      "w.pubplan": "Titles in the works", "d.pubplan": "Each title's late and next release-plan step and its release day, from Publishing",
      "pp.late": "late: {s}", "pp.lateN": "{n} steps late", "pp.next": "{s}, {d}", "pp.steps": "{a} of {b} steps done", "pp.rel": "release {d}",
      "pp.kb": "steps on its Kanban card", "pp.row": "{t}: {a}", "pp.empty": "No title in the works: add one in Publishing",
      "w.news": "Newsletter", "d.news": "The next issue that goes out, and how many new subscribers each list has: numbers only, never who",
      "nw.next": "Next send", "nw.subj": "“{s}”", "nw.at": "{d}, {t}", "nw.none": "Nothing scheduled", "nw.drafts": "{n} drafts", "nw.drafts1": "1 draft",
      "nw.sending": "Sending: {a} of {b}", "nw.paused": "Paused: {a} of {b} sent", "nw.on": "{n} subscribers", "nw.on1": "1 subscriber",
      "nw.d7": "+{n} this week", "nw.d30": "+{n} in 30 days", "nw.row": "{l}: {a}, {b}", "nw.empty": "No lists yet: make one in Newsletter",
      "w.mailcli": "Mail from clients", "d.mailcli": "Per mail account, how many messages from your clients are unread and how many wait 2+ days for a reply: counts only, never who or what",
      "mc.unread": "{n} unread", "mc.unread1": "1 unread", "mc.wait": "{n} waiting 2+ days", "mc.wait1": "1 waiting 2+ days", "mc.row": "{a}: {u}, {w}", "mc.empty": "Nothing from your clients waits for you",
      "mc.hint": "Clients are the emails in CRM and Billing. Counted from what Mail last fetched on this device.",
      "w.consign": "Bookstore consignments", "d.consign": "The shops that hold your books on consignment: copies there, what they should bring, and the next settlement day",
      "cn.due": "settle by {d}", "cn.late": "settlement due since {d}", "cn.none": "no set settlement day", "cn.held": "{n} copies there", "cn.held1": "1 copy there",
      "cn.value": "≈ {a} to collect", "cn.last": "last settled {d}", "cn.row": "{n}: {d}, {u}", "cn.empty": "No books on consignment", "cn.reprint": "Reprint soon: {l}",
      "w.returns": "Cancellations and refunds", "d.returns": "Your shop's cancelled and refunded orders this month and this year, against the completed ones",
      "rt.mo": "This month", "rt.yr": "This year", "rt.line": "{c} cancelled · {r} refunded", "rt.amt": "{a} refunded", "rt.rate": "{p} of orders",
      "rt.none": "No cancellations or refunds this month", "rt.see": "See them", "rt.seeFor": "See the cancelled and refunded orders of {s}",
      "w.autos": "Automations", "d.autos": "What your automations did on this device in the last 7 days, runs per day and the ones that went wrong",
      "au.runs": "{n} runs in 7 days", "au.runs1": "1 run in 7 days", "au.none": "Nothing ran in the last 7 days", "au.ok": "Nothing went wrong",
      "au.fails": "{n} went wrong", "au.fail1": "1 went wrong", "au.rules": "{on} of {all} rules on", "au.noRules": "No rules yet: Automations has ready ones",
      "au.more": "{n} more in Automations", "au.full": "Only the last 50 runs on this device are kept", "au.open": "Open Automations",
      "au.day": "{d}: {n} runs, {f} went wrong", "au.rule": "A rule", "au.openFor": "Open the rule {n}",
      "au.w.skip": "Skipped: an app is missing", "au.w.outErr": "Push or webhook not delivered", "au.w.moveErr": "orOS Bridge could not do it",
      "au.w.sumBad": "Checksum does NOT match", "au.w.oldBridge": "Update orOS Bridge to 0.19 for file rules",
      "w.notifs": "Notifications", "d.notifs": "Your notification inbox by source, as the inbox groups it, unread first (names and counts only)",
      "nf.unread": "{n} unread", "nf.unread1": "1 unread", "nf.none": "No notifications", "nf.allRead": "All read", "nf.of": "{u} of {n}",
      "nf.open": "Open the notifications", "nf.openFor": "Open the notifications of {g}", "nf.more": "{n} more sources",
      "w.gatechg": "Claude's changes today", "d.gatechg": "What Claude changed through orOS Gate today, on every device, with Undo",
      "gc.none": "Claude changed nothing today", "gc.items": "{n} items", "gc.item1": "1 item", "gc.undo": "Undo", "gc.undoFor": "Undo {w}", "gc.done": "Undone",
      "gc.more": "{n} more in Settings › orOS Gate", "gc.hint": "Undo opens Settings › orOS Gate and undoes that change there.", "gc.n": "{n} changes", "gc.n1": "1 change",
      "w.sync": "Sync", "d.sync": "Whether this device is in sync with your cloud: last sync, files waiting for orOS Drive, apps waiting or held back, last backup",
      "sy.off": "Sync is off on this device", "sy.offline": "Offline: changes wait here", "sy.err": "The last sync failed", "sy.busy": "Syncing…", "sy.ok": "Up to date",
      "sy.last": "Last sync {w}", "sy.files": "{n} files wait to go up to orOS Drive", "sy.files1": "1 file waits to go up to orOS Drive", "sy.fileErr": "orOS Drive: an upload failed; it tries again",
      "sy.wait": "{n} apps wait to merge", "sy.wait1": "1 app waits to merge", "sy.held": "{n} apps held back from the cloud: check them", "sy.held1": "1 app held back from the cloud: check it",
      "sy.bk": "Last cloud backup {w}", "sy.bkNone": "No cloud backup from this device yet", "sy.open": "Sync settings",
      "w.tax": "Tax days", "d.tax": "The next VAT return and EFKA contribution, with an estimate from Billing and Budget (Greece)",
      "op.vp": "VAT return", "op.ef": "EFKA", "tx.q": "Every quarter", "tx.m": "Every month", "tx.off": "No VAT",
      "tx.pq": "Q{q} {y}", "tx.vat": "VAT {p}", "tx.efka": "EFKA {p}", "tx.by": "by {d}", "tx.in": "in {n} days", "tx.in1": "tomorrow", "tx.in0": "today",
      "tx.pay": "≈ {a} to pay", "tx.back": "≈ {a} to carry forward", "tx.sofar": "so far", "tx.calc": "{o} on your documents − {i} on received invoices",
      "tx.efA": "≈ {a}", "tx.efNone": "Add EFKA as a recurring expense in Budget to see the amount",
      "tx.note": "Estimate: weekends and public holidays are counted; an extension or your accountant's figures come first.",
      "tx.row": "{w}, {d}, {l}: {a}", "tx.none": "Turn on Billing to see the VAT days",
      "w.daily": "Shop sales per day", "d.daily": "Your shop's orders and sales for each of the last weeks, from Store Pulse",
      "dy.last7": "Last 7 days: {a} · {o} orders", "dy.prev7": "the 7 before: {a}", "dy.day": "{d}: {a}, {o} orders", "dy.aria": "Sales per day, last {n} days",
      "dy.need": "{s}: daily sales need Store Pulse 1.10 and orOS Connect 1.9 on the site", "dy.best": "Best day: {d}, {a}",
      "w.runout": "Runs out soon", "d.runout": "Products in Stock that run out within 90 days at the pace of the last 30, with a print or reorder card for Kanban",
      "ro.left": "{q} left", "ro.days": "about {n} days", "ro.d0": "out of stock", "ro.d1": "about 1 day", "ro.card": "Kanban card", "ro.cardFor": "Make a Kanban card to reprint or reorder {n}",
      "ro.title": "Reprint / reorder: {n}", "ro.notes": "{q} left in Stock, about {d} days at the pace of the last 30 days (from the Dashboard).",
      "ro.row": "{n}: {q} left, {d}", "ro.none": "Nothing runs out within 90 days", "ro.hint": "Kanban card opens Kanban's new card with the title filled in; it is added only when you press Enter there.",
      "w.pre": "Pre-orders", "d.pre": "Each pre-order title's copies ordered so far, beside its print run from Publishing",
      "pr.copies": "{n} copies pre-ordered", "pr.orders": "{n} orders", "pr.run": "of a print run of {n}", "pr.noRun": "no print run set",
      "pr.rel": "out {d}", "pr.tba": "date to be announced", "pr.end": "pre-orders end {d}", "pr.row": "{t}: {c}, {r}",
      "pr.over": "Pre-orders are above the print run", "pr.setRun": "Set the print run in Publishing, on the title",
      "w.bill": "To invoice", "d.bill": "Time and extra charges from Timesheet not invoiced yet, per client, with Invoice now",
      "bi.total": "{a} to invoice", "bi.none": "Nothing left to invoice", "bi.noCli": "No client", "bi.inv": "Invoice now",
      "bi.invTo": "Invoice {c} now", "bi.since": "since {d}", "bi.row": "{c}: {t}, {a}, since {d}", "bi.more": "{n} more in Timesheet",
      "bi.hint": "Invoice now opens a new invoice in Billing with these hours, filled in; nothing is saved until you save it there.",
      "w.rs": "Creators' shares", "d.rs": "What each shop still owes its creators (Revenue Splitter), with Paid to record the payment in Budget",
      "rs.owed": "{a} to pay", "rs.none": "Nothing owed to creators", "rs.paid": "Paid", "rs.paidTo": "Record the payment to {n} in Budget",
      "rs.row": "{n}: {a} to pay, {p} paid", "rs.payd": "{p} paid", "rs.note": "Revenue Splitter · {n}", "rs.more": "{n} more in Shop",
      "rs.hint": "Paid opens a new expense in Budget with the amount filled in; nothing is saved until you save it there.",
      "w.sites": "Your sites", "d.sites": "Each site's updates, backup, SSL, errors and Site Health, as its orOS Connect sends them",
      "si.upd": "Updates", "si.bak": "Backup", "si.ssl": "SSL", "si.err": "Errors", "si.hlt": "Site Health", "si.ok": "No warning",
      "si.none": "No site sends a digest yet. Connect a site with orOS Connect in Shop.", "si.need": "Backup and SSL need orOS Connect 1.8 or newer on the site",
      "si.row": "{c}: {s}", "si.open": "Opens the site's admin page in a new tab",
      "w.ship": "Orders to send", "d.ship": "Your shop's orders waiting to be sent, read live: number, date, items and total, without names",
      "sh.shop": "Shop", "sh.again": "Read again", "sh.wait": "Reading your shop…", "sh.strict": "Hidden during Sensitive work",
      "sh.none": "Nothing waiting to be sent", "sh.keys": "{s}: no keys on this device. Enter them in Settings › Connected services.", "sh.err": "{s}: could not be read now",
      "sh.n": "{n} to send", "sh.items": "{n} items", "sh.row": "Order {no}, {d}, {n} items, {a}", "sh.more": "and more: open Stock",
      "sh.site": "Handle the order on the site", "sh.stock": "Open in Stock", "sh.inShop": "Open in Shop",
      "sh.hint": "Record the sale (stock down) and Completed are in Stock's shop window, on each order.",
      "w.usage": "orOS use", "d.usage": "Which apps you use and for how long, today or the last 7 days, from Screen time on this device",
      "us.set": "Screen time", "us.off": "Screen time is off on this device. Turn it on in Settings › Screen time to see your use here.",
      "us.range": "Range", "us.today": "Today", "us.week": "7 days", "us.lt1": "under 1 min", "us.desk": "Desktop", "us.sens": "Sensitive work",
      "us.strict": "App names are hidden during Sensitive work", "us.app": "{a}: {d}", "us.none": "Nothing counted yet",
      "us.local": "Only on this device, from Screen time",
      "w.cust": "Your own card", "d.cust": "One number or one app's list, chosen by you",
      "cu.what": "Shows", "cu.num": "A number", "cu.list": "A list", "cu.app": "App", "cu.days": "Days", "cu.pick": "Choose…",
      "cu.d0": "Late and today", "cu.d7": "Next 7 days", "cu.d14": "Next 14 days", "cu.listOf": "{a}: {d}",
      "cu.g.money": "Money", "cu.g.per": "Periods and habits", "cu.g.count": "How many, per app",
      "cu.late": "{a}: late", "cu.today": "{a}: today", "cu.week": "{a}: next 7 days",
      "cu.unset": "Customise chooses what this card shows: one number or one app's list.", "cu.gone": "This number is not there now (its app is off or has no data).",
      "cu.none": "Nothing here", "cu.moreN": "{n} more in the app",
      "w.glance": "Week at a glance", "d.glance": "Today and the next six days side by side; drag a task or an event onto another day",
      "wg.today": "Today", "wg.tomorrow": "Tomorrow", "wg.late": "late", "wg.none": "Nothing", "wg.more": "+{n}", "wg.moreN": "{n} more on {d}",
      "wg.hint": "Drag a to-do or one of your own events onto another day (on a phone: hold, then drag; with the keyboard: Alt+← or Alt+→). To-Do moves the to-do with Undo; Calendar opens the event with the new day, saved on Save.",
      "wg.moveKey": "Alt+← or Alt+→ moves it a day", "wg.moved": "{t} → {d}", "wg.wait": "Reading the week…",
      "w.focus": "Focus", "d.focus": "Start or stop the Timesheet timer on one of today's tasks, or a pomodoro in Time, and see today's tracked time",
      "fc.none": "Turn Timesheet on in the summary to use this card.", "fc.noname": "Timer without a description", "fc.since": "Running since {t}",
      "fc.stop": "Stop", "fc.pomo": "Pomodoro", "fc.start": "Start timer", "fc.task": "Task to work on", "fc.pick": "Pick one of today's tasks",
      "fc.what": "What are you working on?", "fc.day": "Today: {d}", "fc.dayGoal": "Today: {d} of {g}",
      "w.btns": "My actions", "d.btns": "Your own buttons for what you do often: each one runs a few words as if typed in the command bar",
      "bt.manage": "Edit", "bt.done": "Done", "bt.empty": "Put here what you do often. Tap a suggestion to add it, or make your own under Edit.",
      "bt.label": "Button name", "bt.q": "Words to run", "bt.qph": "e.g. spent 3 on coffee", "bt.add": "Add", "bt.del": "Remove {l}", "bt.up": "Move {l} up",
      "bt.hint": "Anything the command bar understands: \u201cdrank water\u201d, \u201ctimer 25m\u201d, \u201copen billing\u201d, \u201cspent \u201d (opens the bar to finish).",
      "bt.full": "Up to {n} buttons.", "bt.need": "Fill in both fields.",
      "bt.s1l": "Water", "bt.s1q": "drank water", "bt.s2l": "Timer 25′", "bt.s2q": "timer 25m", "bt.s3l": "New expense", "bt.s3q": "spent ", "bt.s4l": "Billing", "bt.s4q": "open billing",
      "dd.pick": "Tap a month to see what it is made of", "dd.close": "Close", "dd.in": "Money in", "dd.out": "Money out", "dd.none": "No category",
      "dd.seeO": "See the expenses", "dd.seeI": "See the income", "dd.month": "{m}: in {i} · out {o} · {n}", "dd.net": "net {a}", "dd.part": "{g}: {n} documents",
      "dd.late": "{d} days late", "dd.notyet": "not due yet", "dd.open": "Open {x}", "dd.title": "See {x} in Shop",
      "w.quick": "Quick entry", "d.quick": "Add an expense, an income, a task, an appointment, a note or a Kanban card in a few fields: the app opens with it filled in and you save there",
      "qe.expense": "Expense", "qe.income": "Income", "qe.todo": "Task", "qe.event": "Appointment", "qe.note": "Note", "qe.card": "Card",
      "qe.amount": "Amount", "qe.what": "What for", "qe.date": "Date", "qe.time": "Time", "qe.task": "What to do", "qe.title": "Title", "qe.text": "Note",
      "qe.go": "Continue in {a}", "qe.hint": "Opens {a} with this filled in. Nothing is saved until you press Save there.", "qe.need": "Fill in the field first.", "qe.kinds": "What to add",
      "w.cmd": "Command or search", "d.cmd": "Search all your apps, add a task or an event, or run a command, without AI",
      "c.ph": "Search, add or run… e.g. dentist tomorrow 10", "c.hint": "Also from anywhere: Ctrl+Alt+Shift+K",
      // Πίνακας W9: the cash of the next 30 days
      "w.cash": "Cash · next 30 days", "d.cash": "Your balance today and in 30 days, from Budget's recurring entries and loans and Billing's invoices",
      "cs.now": "Now {a}", "cs.end": "In {n} days {a}", "cs.low": "Lowest {a} on {d}", "cs.neg": "Below zero from {d}, lowest {a}",
      "cs.in": "In {a}", "cs.out": "Out {a}", "cs.late": "Late, not counted: owed to you {i}, to pay {o}",
      "cs.other": "{n} accounts in another currency are left out", "cs.noAcc": "No account in Budget: only what comes and goes",
      "cs.none": "Nothing comes or goes in the next {n} days", "cs.strict": "Hidden during Sensitive work",
      "cs.wait": "Working out…", "cs.hint": "A forecast only: nothing is booked. Tap to open Budget.", "cs.chart": "Balance day by day", "cs.open": "Open",
      // Πίνακας W12: AI use
      "w.kpi": "Your numbers", "d.kpi": "Balance, this month's money in and out, what you are owed and the month's orders, from Budget, Billing and Shop",
      "k.bal": "Balance", "k.in": "In this month", "k.out": "Out this month", "k.owed": "Owed to you", "k.owedLate": "{m} late", "k.owedNone": "nothing late",
      "k.orders": "Orders this month", "k.wait": "{n} waiting", "k.prev": "last month {m}", "k.yoy": "last year {m} ({p})", "k.yoyNone": "nothing a year ago",
      "pd.aria": "Period of the numbers and the money chart", "pd.m": "Month", "pd.q": "Quarter", "pd.ytd": "This year", "pd.12m": "12 months",
      "w.cashN": "Cash · next {n} days", "op.per": "Period", "op.ly": "Last year", "op.days": "Days ahead", "op.rows": "Titles shown",
      "op.follow": "Like the Dashboard", "op.show": "Shown", "op.hide": "Hidden", "op.auto": "By size", "e.opt": "{k} of {w}",
      "k.in.q": "In, last 3 months", "k.out.q": "Out, last 3 months", "k.in.ytd": "In this year", "k.out.ytd": "Out this year", "k.in.12m": "In, 12 months", "k.out.12m": "Out, 12 months", "fl.ly": "a year ago", "k.open": "{k}: {v}. Open {app}",
      "k.strict": "Hidden during Sensitive work", "k.none": "Budget, Billing and Shop fill this row as you use them.",
      "w.flow": "Money in and out", "d.flow": "Your money in and out month by month, from Budget, with this month against your average",
      "fl.in": "In", "fl.out": "Out", "fl.net": "This month {a}", "fl.avg": "Average of the last {n} months: in {i}, out {o}",
      "fl.aria": "This month in {i}, out {o}; average in {ai}, out {ao}",
      "w.owed": "Owed to you · you owe", "d.owed": "What clients owe you, by how late, and the bills and creators' shares you still have to pay, from Billing and Shop",
      "ow.total": "{a} from {n} documents", "ow.due": "Not due yet", "ow.a": "1–30 days late", "ow.b": "31–60 days late", "ow.c": "Over 60 days late",
      "ow.nothing": "Nobody owes you anything.", "ow.iowe": "You owe:", "ow.bills": "bills {a} ({n})", "ow.creators": "creators {a} ({s})",
      "w.cats": "Categories", "d.cats": "Where the money went (or came from) by category, over the period you pick, from Budget",
      "w.plan": "Plan and actual", "d.plan": "This year's plan from Budget against what happened, month by month",
      "w.clients": "Clients", "d.clients": "Who brought in the most in the last 12 months, from Billing's issued documents",
      "w.week": "Sales by week", "d.week": "Billing's issued documents over the last 8 weeks",
      "ct.out": "Expenses · {p}", "ct.in": "Income · {p}", "ct.list": "See the entries",
      "pl.in": "Income {y}: {a} of {p} planned (planned months so far)", "pl.out": "Expenses {y}: {a} of {p} planned (planned months so far)", "pl.tip": "{a} of {p}", "pl.actual": "Actual", "pl.plan": "Plan",
      "cl.sub": "Last 12 months, issued documents", "wk.sub": "This week {a}", "wk.prev": "last week {a}", "wk.aria": "Sales by week, this week {a}", "wk.of": "Week of {d}",
      "op.k": "Show", "op.kO": "Expenses", "op.kI": "Income",
      "w.titles": "Best titles", "d.titles": "Your shop's best titles this year and this month's orders, from Shop",
      "ti.month": "This month: {o} orders {g}", "ti.q": "{q} sold", "ti.aria": "Best titles of the year",
      "w.ai": "AI use · this month", "d.ai": "What the Assistant used on your own AI keys this month, and Claude's requests through orOS Gate today",
      "ai.open": "Open", "ai.est": "estimate from list prices", "ai.tok": "{n} tokens", "ai.near": "80% of your limit used", "ai.over": "Your limit is used up",
      "ai.web": "{n} web searches by the service", "ai.tav": "Tavily searches {n} of {max} free", "ai.none": "The Assistant has used no AI service this month",
      "ai.gate": "Claude today: {n} requests, {c} changes", "ai.wait": "Claude waits for your yes: {n}", "ai.see": "See", "ai.limits": "Claude plan limits (claude.ai)",
      // Πίνακας W4a: «Ρώτα τον Πίνακα»
      "w.ask": "Ask the Dashboard", "d.ask": "A question about your day, briefings and your day read aloud, through the Assistant",
      "k.label": "Your question", "k.ph": "What should I do first today?", "k.go": "Ask",
      "k.day": "Briefing", "k.eve": "Evening briefing", "k.week": "Weekly review", "k.read": "Read my day aloud",
      "k.hint": "Questions and briefings go through the Assistant with your own AI service; you see the Ask first apps before anything is sent. Reading aloud stays on this device.",
      "k.readOff": "Turn on Read aloud in Settings › Accessibility to hear your day.",
      "k.l1": "Today is {d}.", "k.late0": "Nothing is late.", "k.late1": "One thing is late.", "k.lateN": "{n} things are late.",
      "k.today0": "Nothing else is due today.", "k.today1": "One thing for today.", "k.todayN": "{n} things for today.", "k.first": "First: {t} at {h}.",
      "k.soon": "{n} more in the next days.",
      "k.cap": "Note it", "k.capHint": "The Assistant puts it in the right app (a task, an event, a note, an expense); it asks before adding.", "k.capPre": "Add this to the right orOS app: ",
      "k.plan": "Plan my day", "k.meet": "Next meeting",
      "a.forgot": "Forgotten", "a.forgotN": "{n} late for two weeks or more",
      // Πίνακας W3: sites' widgets (today/ext.js), feeds from a web address (today/attn.js)
      "x.sites": "From your sites", "x.sitesHint": "Widgets your shops and sites offer through orOS Connect. They send data only: orOS draws them itself.",
      "x.fromSite": "From {s}", "x.d": "A widget from {s}, drawn by orOS from its data", "x.newer": "Needs a newer orOS",
      "x.gone": "{s} no longer offers this widget. You can remove it in Customise.", "x.waiting": "Nothing from {s} yet: it comes with the shop's next read.",
      "x.missing": "The plugin behind this widget is not on {s} yet.", "x.openShop": "Open Shop", "x.open": "Open",
      "x.more": "{n} more on the site", "x.empty": "Nothing here right now.", "x.old": "Last update {w}", "x.stale": "Not updated for over a day (last {w})", "x.refresh": "Refresh", "x.asked": "Asked…", "a.stale": "Old data from: {l}",
      "u.title": "From a web address", "u.none": "No web addresses yet.", "u.addr": "Web address", "u.every": "Read every", "u.min": "every {n} min",
      "u.add": "Add", "u.hint": "An https address that answers with an orOS feed (version 1). The site must allow orOS to read it (CORS); no cookies are sent.",
      "u.bad": "Only https addresses.", "u.full": "Up to 10 web addresses: remove one first.", "u.added": "Added: {u}", "u.del": "Remove {u}",
      "u.wait": "Not read yet", "u.eNet": "could not be reached (offline, or the site does not let orOS read it)", "u.eHttp": "the site answered {c}",
      "s.attn": "Needs you",
      "s.hideHint": "Amounts show as ••• (for screens others can see).",
      "s.areasHint": "Areas shown in Needs you. Health, family and personal start off.",
      "s.mutedN": "Not shown: {l}",
      "ar.work": "Work",
      "ar.money": "Money",
      "ar.shop": "Shop",
      "ar.home": "Home",
      "ar.health": "Health",
      "ar.family": "Family",
      "ar.travel": "Travel",
      "ar.learning": "Learning",
      "ar.system": "System",
      "ar.personal": "Personal"
    },
    el: {
      app: "Πίνακας", refresh: "Ανανέωση", settings: "Ρυθμίσεις", close: "Κλείσιμο",
      "cont.title": "Συνέχισε από τις άλλες συσκευές σου", "cont.go": "Συνέχισε", "cont.hide": "Απόκρυψη",
      "disc.title": "Πρόταση της εβδομάδας", "disc.game": "Ένα παιχνίδι που δεν έχεις παίξει ακόμα.",
      "disc.app": "Μια εφαρμογή που δεν έχεις ανοίξει ακόμα.", "disc.open": "Άνοιγμα", "disc.try": "Δοκίμασέ το",
      "disc.opened": "Το άνοιξες αυτή την εβδομάδα.", "disc.no": "Δεν με ενδιαφέρει", "disc.mute": "Σίγαση προτάσεων",
      "disc.noDone": "Το «{app}» δεν θα προταθεί ξανά.",
      "disc.muted": "Τέλος οι εβδομαδιαίες προτάσεις. Τις ξανανοίγεις στις Ρυθμίσεις › Ειδοποιήσεις.",
      "hello.morning": "Καλημέρα, {name}", "hello.afternoon": "Καλό απόγευμα, {name}", "hello.evening": "Καλησπέρα, {name}",
      overdue: "Εκπρόθεσμα", today: "Σήμερα", soon: "Έρχονται", tomorrow: "Αύριο",
      late1: "1 μέρα καθυστέρηση", lateN: "{n} μέρες καθυστέρηση", allDay: "όλη μέρα",
      more: "και {n} ακόμα στο «{app}»",
      fold: "Γιορτάζουν {n} επαφές", foldShow: "εμφάνιση", foldHide: "απόκρυψη",
      empty: "Τίποτα για σήμερα", emptySoon: "Ούτε τις επόμενες μέρες.",
      emptyNext: "Δες παρακάτω τι έρχεται.",
      off: "Η ημερήσια σύνοψη είναι κλειστή. Άνοιξέ τη από τις Ρυθμίσεις (το γρανάζι).",
      oldNote: "Η ειδοποίηση ήταν για τις {d}. Εδώ είναι το σήμερα.",
      noShell: "Άνοιξε τον Πίνακα μέσα από το orOS για να δεις τη μέρα σου.",
      ask: "Ρώτα τον Βοηθό γι' αυτό", done: "Έγινε (ανοίγει την εφαρμογή)", asked: "Άνοιξε στον Βοηθό. Τίποτα δεν στέλνεται πριν πατήσεις Αποστολή.",
      brief: "Ενημέρωση ημέρας από τον Βοηθό (στέλνει τη σύνοψη της ημέρας στην υπηρεσία AI σου· τις εφαρμογές «Ρώτα πρώτα» τις βλέπεις πριν)",
      "s.title": "Ρυθμίσεις Πίνακα",
      "s.on": "Ημερήσια σύνοψη", "s.onHint": "Μία ειδοποίηση τη μέρα, όταν κάτι έχει καθυστερήσει ή λήγει σήμερα.",
      "s.hour": "Από", "s.hourHint": "Η ειδοποίηση έρχεται στο πρώτο άνοιγμα του orOS μετά από αυτή την ώρα.",
      "s.names": "Τα τρία πρώτα στην πρωινή ειδοποίηση", "s.namesHint": "Η ειδοποίηση λέει τι έρχεται πρώτο στο Τώρα. Ποτέ από ευαίσθητη εφαρμογή, από ιδιωτική περιοχή που έκλεισες ή όσο είναι ενεργή η Ευαίσθητη δουλειά.",
      "s.night": "Βραδινή ειδοποίηση για το αύριο", "s.nightHint": "Την ώρα του βραδιού παρακάτω: πόσα έχεις αύριο και από τι ώρα. Κλειστό: τίποτα το βράδυ.",
      "s.absorb": "Σίγαση των πρωινών υπενθυμίσεων που καλύπτει η σύνοψη",
      "s.absorbHint": "Φυτά, δουλειές, κατοικίδια, γκαράζ, εργασίες, προσφορές, γιορτές, η πρόταση του Μινιμαλισμού και ο πρωινός καιρός σωπαίνουν όταν έχει έρθει η σύνοψη. Οι υπενθυμίσεις με συγκεκριμένη ώρα χτυπούν κανονικά.",
      "s.apps": "Εφαρμογές στη σύνοψη", "s.sens": "ευαίσθητη",
      "s.sensHint": "Οι ευαίσθητες εφαρμογές είναι κλειστές μέχρι να τις ανοίξεις.",
      "s.none": "Καμία εφαρμογή δεν δίνει ακόμη κάτι στη σύνοψη.",
      "s.fail": "Δεν αποθηκεύτηκε. Ίσως είναι γεμάτος ο χώρος.",
      custom: "Προσαρμογή", editDone: "Τέλος",
      "w.top": "Με μια ματιά", "w.overdue": "Εκπρόθεσμα", "w.today": "Σήμερα", "w.soon": "Έρχονται",
      "w.clock": "Ρολόι", "w.weather": "Καιρός", "w.water": "Νερό", "w.habits": "Συνήθειες",
      "w.events": "Επόμενα γεγονότα", "w.todos": "Εργασίες", "w.together": "Μαζί",
      "d.top": "Καιρός, γιορτές, χρονόμετρα και άλλες σύντομες γραμμές",
      "d.overdue": "Εργασίες που πέρασε η μέρα τους", "d.today": "Ό,τι λήγει σήμερα",
      "d.soon": "Οι επόμενες τρεις μέρες", "d.clock": "Η ώρα και η ημερομηνία",
      "d.weather": "Η γραμμή του καιρού, σε δική της κάρτα", "d.water": "Πόσο νερό ήπιες σήμερα",
      "d.habits": "Συνήθειες που μένουν για σήμερα", "d.events": "Γεγονότα του Ημερολογίου, σήμερα και τις επόμενες μέρες",
      "d.todos": "Εργασίες: εκπρόθεσμες, σήμερα και τις επόμενες μέρες",
      "d.together": "Οι μέρες σας μαζί, από το Μαζί",
      "e.move": "Σύρε για μετακίνηση: {w}", "e.up": "Πάνω: {w}", "e.down": "Κάτω: {w}",
      "e.size": "Μέγεθος ({w}): {s}. Αλλαγή",
      "e.S": "Μικρό", "e.M": "Μεσαίο", "e.L": "Μεγάλο", "e.F": "Όλο το πλάτος", "p.title": "Προφίλ", "p.hint": "Ξεκίνα από μια έτοιμη οθόνη και πρόσθεσε ή βγάλε ό,τι θέλεις. Αλλάζει μόνο αυτή η συσκευή.", "p.all": "Όλα", "p.freelancer": "Ελεύθερος επαγγελματίας", "p.shop": "Μικρό e-shop", "p.creator": "Δημιουργός / καλλιτέχνης", "p.student": "Φοιτητής", "p.home": "Σπίτι / οικογένεια", "p.set": "Ορίστηκε το προφίλ «{p}»", "p.undo": "Αναίρεση",
      "e.remove": "Αφαίρεση: {w}", "e.add": "Προσθήκη γραφικού στοιχείου", "e.addOne": "Προσθήκη: {w}",
      "e.reset": "Επαναφορά της αρχικής διάταξης", "e.all": "Όλα τα γραφικά στοιχεία είναι ήδη στην οθόνη.",
      "e.hint": "Σύρε ένα στοιχείο από τη λαβή του ή χρησιμοποίησε τα βέλη. Η διάταξη μένει μόνο σε αυτή τη συσκευή.",
      "e.rename": "Όνομα: {w}", "e.font": "Μέγεθος γραμμάτων ({w}): {s}. Αλλαγή", "e.min": "Ελαχιστοποιημένο", "e.grp": "Ομάδα: {w}", "fz.-1": "Μικρότερα", "fz.0": "Κανονικά", "fz.1": "Μεγαλύτερα", "fz.2": "Πολύ μεγάλα", "fz.all": "Μέγεθος γραμμάτων (όλα τα στοιχεία)", "v.show": "Εμφάνιση: {w}", "g.none": "Χωρίς ομάδα", "g.new": "Νέα ομάδα…", "g.def": "Ομάδα {n}", "g.name": "Όνομα ομάδας", "g.remove": "Αφαίρεση της ομάδας «{g}» (τα στοιχεία της μένουν)", "g.up": "Η ομάδα «{g}» πάνω", "g.down": "Η ομάδα «{g}» κάτω", "g.count": "{n} στοιχεία", "g.count1": "1 στοιχείο", "g.hint": "Οι ομάδες και τα ονόματα μένουν μόνο σε αυτή τη συσκευή.",
      "m.work": "Δουλειά", "m.home": "Σπίτι", "m.travel": "Ταξίδι", "m.focus": "Συγκέντρωση", "m.none": "Χωρίς λειτουργία", "m.auto": "Με πρόγραμμα", "m.on": "Λειτουργία: {m}", "m.bar": "Λειτουργίες", "m.focusNote": "Συγκέντρωση: μόνο ό,τι σε χρειάζεται τώρα.", "lm.title": "Διατάξεις και λειτουργίες", "lm.hint": "Οι αποθηκευμένες διατάξεις, οι λειτουργίες και το πρόγραμμα μένουν σε αυτή τη συσκευή· η Εξαγωγή τα πηγαίνει σε άλλη.", "lm.saved": "Αποθηκευμένες διατάξεις", "lm.none": "Καμία αποθηκευμένη διάταξη ακόμη.", "lm.use": "Χρήση", "lm.useOne": "Χρήση της διάταξης «{n}»", "lm.used": "Σε χρήση η διάταξη «{n}»", "lm.del": "Διαγραφή της διάταξης «{n}»", "lm.saveName": "Όνομα αυτής της οθόνης", "lm.save": "Αποθήκευση αυτής της οθόνης", "lm.saved1": "Αποθηκεύτηκε ως «{n}»", "lm.full": "Έως 12 αποθηκευμένες διατάξεις: διάγραψε πρώτα μία.", "lm.export": "Εξαγωγή", "lm.import": "Εισαγωγή", "lm.imported": "Εισαγωγή", "lm.impN": "Εισήχθησαν {n} διατάξεις", "lm.impErr": "Αυτό δεν είναι αρχείο διατάξεων του Πίνακα.", "lm.modes": "Λειτουργίες", "lm.chips": "Κουμπιά λειτουργιών στον Πίνακα", "lm.chipsHint": "Η Δουλειά, το Σπίτι, το Ταξίδι και η Συγκέντρωση κρατούν η καθεμιά τη δική της οθόνη: ό,τι αλλάζεις σε μία μένει σε αυτήν. Η Συγκέντρωση δείχνει μόνο ό,τι σε χρειάζεται τώρα.", "lm.theme": "Θέμα του orOS όταν ξεκινά η λειτουργία «{m}»:", "lm.keep": "Όπως είναι", "lm.light": "Ανοιχτό", "lm.dark": "Σκούρο", "lm.sched": "Πρόγραμμα", "lm.schedNone": "Χωρίς πρόγραμμα: οι λειτουργίες αλλάζουν μόνο όταν τις πατάς.", "lm.mode": "Λειτουργία", "lm.days": "Μέρες", "lm.from": "Από", "lm.to": "Έως", "lm.add": "Προσθήκη", "lm.rule": "{m} · {d} · {f}–{to}", "lm.delRule": "Αφαίρεση: {r}", "lm.badRule": "Διάλεξε τουλάχιστον μία μέρα και δύο διαφορετικές ώρες.", "lm.ruleAdded": "Προστέθηκε: {r}",
      "e.moved": "{w}: θέση {n} από {m}", "e.removed": "Αφαιρέθηκε: {w}", "e.added": "Προστέθηκε: {w}",
      noWidgets: "Δεν υπάρχουν γραφικά στοιχεία στην οθόνη. Πάτησε Προσαρμογή για να προσθέσεις.",
      "none.habits": "Δεν μένουν συνήθειες για σήμερα", "none.todos": "Καμία εργασία τις επόμενες μέρες",
      "none.events": "Κανένα γεγονός τις επόμενες μέρες",
      "none.weather": "Τίποτα από τον Καιρό ακόμη. Άνοιξέ τον για να διαλέξεις τόπο.",
      "none.water": "Τίποτα από το Νερό ακόμη. Άνοιξέ το για να αρχίσεις να μετράς.",
      "none.together": "Τίποτα από το Μαζί ακόμη. Άνοιξέ το για να αρχίσει η μέτρηση.",
      det: "Λεπτομέρειες και προτάσεις", detOf: "Λεπτομέρειες και προτάσεις: {t}", tip: "Συμβουλή",
      "act.route": "Οδηγίες", "act.contact": "Άνοιγμα καρτέλας", "act.gift": "Ιδέα για δώρο στο To-Do", "act.todo": "Στο To-Do",
      "act.later": "Αύριο", "act.tick": "Τικ", "act.sip": "+1 ποτήρι", "act.open": "Άνοιγμα", "act.renew": "Ανανέωση", "act.putoff": "Αναβολή", "act.email": "Email",
      "act.paid": "Πληρώθηκε", "act.next": "Επόμενη στήλη", "act.postpone": "Μια μέρα μετά", "act.sort": "Ταξινόμηση", "act.invoice": "Τιμολόγησε", "act.list": "Δες τη λίστα",
      "w.tips": "Συμβουλές της ημέρας", "d.tips": "Σύντομες συμβουλές από τις γραμμές των εφαρμογών σου μαζί: βροχή και ραντεβού, ζέστη, καθυστερήσεις, γεμάτη μέρα",
      "tp.hide": "Όχι σήμερα", "tp.mute": "Να μη φαίνεται αυτό το είδος", "tp.hidden": "Κρύφτηκε ως αύριο",
      "tp.muted": "Αυτό το είδος συμβουλής είναι κλειστό. Το ξανανοίγεις από τις Ρυθμίσεις.",
      "s.tips": "Συμβουλές της ημέρας", "s.tipsN": "{n} είδη συμβουλών είναι κλειστά σε αυτή τη συσκευή.", "s.tipsN1": "Ένα είδος συμβουλής είναι κλειστό σε αυτή τη συσκευή.", "s.tipsNone": "Όλα τα είδη συμβουλών είναι ανοιχτά.",
      "s.tipsOn": "Εμφάνιση ξανά των κλειστών συμβουλών", "s.tipsDone": "Όλα τα είδη συμβουλών άνοιξαν ξανά.",
      "w.agenda": "Η μέρα σου", "d.agenda": "Οι σημερινές ώρες με τη σειρά, με τα ελεύθερα διαστήματα ανάμεσα",
      "td.btn": "Τακτοποίηση", "td.done": "Οι κάρτες μπήκαν στη σειρά που γεμίζει κάθε γραμμή.", "td.undo": "Αναίρεση", "td.undone": "Γύρισε η προηγούμενη σειρά.",
      "td.same": "Ήδη τακτοποιημένος: κάθε γραμμή είναι γεμάτη.", "td.solid": "Ο πίνακας δεν έχει κενά.", "td.gaps": "Ο πίνακας έχει ακόμη κενά.",
      "td.gapsBy": "Κενά δίπλα σε: {w}.", "q.title": "Ήσυχα", "q.open": "Άνοιξε: {w} (δεν έχει κάτι τώρα)",
      "hh.auto": "Ύψος: αυτόματο", "hh.S": "Ύψος: χαμηλό", "hh.M": "Ύψος: μεσαίο", "hh.L": "Ύψος: ψηλό", "e.height": "Ύψος του {w}: {s}",
      "fl.all": "Όλος ο χρόνος", "fl.data": "Μόνο μήνες με κινήσεις", "ag.sugg": "Πρόταση: {a} {f}–{t}", "ag.other": "Άλλη εργασία…", "ag.suggAt": "Βάλε «{a}» στις {f}",
      "ag.plan": "Βάλ' το εδώ", "ag.planAt": "Βάλε μια εργασία στις {f}", "ag.drag": "Σύρε μια εργασία σε ένα κενό ή πάτα «Βάλ' το εδώ»:",
      "ag.from": "Από τον Πίνακα ({a})",
      "ag.free": "Ελεύθερα {f}–{t} ({d})", "ag.fit": "{n} εργασίες χωρίς ώρα χωράνε εδώ", "ag.fit1": "μια εργασία χωρίς ώρα χωράει εδώ",
      "ag.none": "Τίποτα με ώρα σήμερα", "ag.m": "{m} λεπ.", "ag.h": "{h} ώρ.", "ag.hm": "{h} ώρ. {m} λεπ.",
      "eve.title": "Αύριο", "eve.none": "Τίποτα προγραμματισμένο για αύριο ακόμα.", "eve.first": "Αύριο ξεκινάς στις {t}.",
      "s.eve": "Το αύριο από το βράδυ", "s.eveHint": "Από αυτή την ώρα το Σήμερα δείχνει πρώτα το αύριο, για να ετοιμαστείς από απόψε.",
      "s.eveOff": "Κλειστό", "wk.line": "Επόμενες 7 μέρες: {l}",
      "w.attn": "Χρειάζονται εσένα",
      "st.title": "Στήσε τον Πίνακά σου", "st.step": "Βήμα {n} από 3", "st.q1": "Τι κάνεις κυρίως;", "st.h1": "Διάλεξε το πιο κοντινό: ο Πίνακας ξεκινά από τις κάρτες του. Όλα αλλάζουν αργότερα από την Προσαρμογή.", "st.q2": "Ποιες εφαρμογές να δείχνει;", "st.h2": "Ξετσέκαρε όσες δεν θέλεις εδώ. Οι προσωπικές εφαρμογές μένουν έξω, εκτός αν τις προσθέσεις από τις Ρυθμίσεις.", "st.q3": "Απλός ή πλήρης;", "st.h3": "Ο απλός δείχνει μόνο ό,τι σε χρειάζεται, το σήμερα και τις επόμενες μέρες· ο πλήρης όλες τις κάρτες, τις καρτέλες και τα γραφήματα.", "st.simple": "Απλός", "st.full": "Πλήρης", "st.skip": "Παράλειψη", "st.back": "Πίσω", "st.next": "Επόμενο", "st.done": "Τέλος", "st.ready": "Ο Πίνακάς σου είναι έτοιμος.",
      "sg.gen": "Γενικά", "sg.src": "Πηγές", "sg.notes": "Ειδοποιήσεις", "sg.find": "Βρες μια ρύθμιση", "sg.none": "Καμία ρύθμιση δεν ταιριάζει.",
      "hl.now0": "Τίποτα δεν σε χρειάζεται τώρα", "hl.now1": "Ένα πράγμα σε χρειάζεται τώρα", "hl.nowN": "{n} πράγματα σε χρειάζονται τώρα", "hl.late1": "1 εκπρόθεσμο", "hl.lateN": "{n} εκπρόθεσμα", "hl.low": "χαμηλότερο ταμείο {a} ({d})", "sw.done": "Έγινε", "ag.moreN": "Δείξε ακόμη {n}", "f.settings": "Πηγές στις Ρυθμίσεις", "tg.day": "Η μέρα", "cs.maybe": "Πιθανά: {l}.", "cs.mIn": "+{a} προς τιμολόγηση", "cs.mOut": "−{a} οφειλές σε δημιουργούς", "cs.mEnd": "Μαζί τους: {a} στο τέλος.",
      "ky.title": "Πλήκτρα", "ky.jk": "Επόμενη / προηγούμενη γραμμή", "ky.enter": "Άνοιγμα της γραμμής", "ky.x": "Το ξέρω (κρύβεται μέχρι να αλλάξει)", "ky.s": "Αύριο (κρύβεται ως αύριο)", "ky.slash": "Η γραμμή εντολών", "ky.q": "Αυτή η λίστα",
      "ab.what": "Τι είναι αυτό;", "ab.whatOf": "Τι είναι το «{w}»;",
      "sv.more": "Δείξε όλο τον Πίνακα", "sv.on": "Απλή προβολή", "sv.onHint": "Ένας σύντομος Πίνακας: η γραμμή εντολών, οι πέντε πιο επείγουσες γραμμές και το σήμερα. Η Προσαρμογή και οι καρτέλες έρχονται με τον πλήρη Πίνακα.", "sv.off": "Πλήρης Πίνακας. Η απλή προβολή είναι στις Ρυθμίσεις (το γρανάζι).", "a.cutN": "Άλλες {n}: δείξε όλες",
      "tab.bar": "Προβολή", "tab.all": "Όλα", "tab.money": "Χρήματα", "tab.work": "Δουλειά", "tab.shop": "Κατάστημα & Εκδόσεις", "tab.life": "Σπίτι & εγώ", "tab.empty": "Τίποτα εδώ αυτή τη στιγμή.", "tab.n": "{t}, {n} σε χρειάζονται",
      "d.attn": "Ό,τι σε χρειάζεται, από κάθε εφαρμογή και ροή: τώρα, σύντομα, προθεσμίες, για να ξέρεις",
      "w.feeds": "Από άλλα προγράμματα",
      "d.feeds": "Ένας φάκελος με αρχεία ροής που γράφουν ρουτίνες, sites ή άλλες εφαρμογές",
      "a.now": "Τώρα",
      "a.soon": "Σύντομα",
      "a.deadline": "Προθεσμία",
      "a.fyi": "Για να ξέρεις",
      "a.menu": "Περισσότερα",
      "a.menuOf": "Περισσότερα: {t}",
      "a.why": "Γιατί το βλέπω;",
      "a.tomorrow": "Κρύψε ως αύριο",
      "a.monday": "Ως τη Δευτέρα",
      "a.known": "Το ξέρω",
      "a.notMe": "Δεν με ενδιαφέρει: {s}",
      "a.hidTomorrow": "Κρύφτηκε ως αύριο",
      "a.hidMonday": "Κρύφτηκε ως τη Δευτέρα",
      "a.hidKnown": "Κρύφτηκε μέχρι να αλλάξει",
      "a.muted": "Το «{s}» δεν θα φαίνεται εδώ. Το επαναφέρεις από τις Ρυθμίσεις.",
      "a.dueToday": "Λήγει σήμερα",
      "a.dueSoon": "Τις επόμενες μέρες",
      "a.hideAmounts": "Κρύψε τα ποσά",
      "a.showAmounts": "Δείξε τα ποσά",
      "a.none": "Τίποτα δεν σε χρειάζεται τώρα.",
      "a.foldShow": "Άλλα {n} για τώρα",
      "a.foldHide": "Λιγότερα",
      "a.hidden": "{n} κρυμμένα",
      "a.off": "{n} σε περιοχές που έκλεισες",
      "a.showAll": "Εμφάνιση ξανά",
      "f.folder": "Φάκελος στα Αρχεία",
      "f.save": "Αποθήκευση",
      "f.hint": "Ένα αρχείο JSON ανά παραγωγό (ροή orOS, έκδοση 1). Κενό = χωρίς φάκελο. Ορίζεται μία φορά για όλες τις συσκευές σου.",
      "f.bad": "Η διαδρομή του φακέλου δεν είναι έγκυρη.",
      "f.none": "Διάλεξε έναν φάκελο με αρχεία ροής, για παράδειγμα εκεί που γράφουν οι ρουτίνες σου.",
      "f.reads": "Διαβάζει: {p}",
      "f.noDisk": "Ο δίσκος του orOS δεν είναι διαθέσιμος σε αυτή τη συσκευή.",
      "f.missing": "Ο φάκελος δεν υπάρχει ακόμα σε αυτή τη συσκευή.",
      "f.empty": "Δεν υπάρχουν ακόμα αρχεία ροής στον φάκελο.",
      "f.stale": "Χωρίς ενημέρωση από {w}",
      "f.fresh": "Ενημερώθηκε {w}",
      "f.items": "{n} στοιχεία",
      "f.unread": "Δεν διαβάστηκε",
      "f.eSize": "πάνω από 512 KB",
      "f.eJson": "μη έγκυρο JSON",
      "f.eShape": "δεν είναι ροή (version, producer, updated, items)",
      "f.eVersion": "θέλει νεότερο orOS",
      "f.eProducer": "το όνομα του παραγωγού δεν είναι έγκυρο",
      "f.eUpdated": "λείπει η ώρα ενημέρωσης ή δεν έχει ζώνη ώρας",
      "f.eRead": "δεν μπόρεσε να διαβαστεί",
      "f.change": "Αλλαγή φακέλου",
      "w.goals": "Στόχοι", "d.goals": "Οι στόχοι σου για έσοδα, πωλήσεις, παραγγελίες και συνήθειες, με το πόσο έχεις φτάσει και αν είσαι στον ρυθμό",
      "gl.k.in": "Έσοδα", "gl.k.sales": "Πωλήσεις", "gl.k.orders": "Παραγγελίες", "gl.k.habit": "Μια συνήθεια", "gl.habit": "Συνήθεια",
      "gl.p.w": "αυτή την εβδομάδα", "gl.p.m": "αυτόν τον μήνα", "gl.p.y": "φέτος", "gl.name": "{k} {p}",
      "gl.of": "{v} από {t} ({p}%)", "gl.pace.done": "επιτεύχθηκε", "gl.pace.ok": "στον ρυθμό", "gl.pace.behind": "πίσω από τον ρυθμό",
      "gl.nodata": "Στόχος {t}: τίποτα να μετρηθεί ακόμη", "gl.empty": "Δεν έχεις στόχους ακόμη: το Επεξεργασία προσθέτει (έσοδα, πωλήσεις, παραγγελίες ή συνήθεια).",
      "gl.kind": "Στόχος", "gl.per": "Περίοδος", "gl.target": "Στόχος (ποσό ή αριθμός)", "gl.add": "Προσθήκη στόχου", "gl.need": "Διάλεξε στόχο και ποσό πάνω από το μηδέν.",
      "gl.full": "Έως {n} στόχοι: αφαίρεσε πρώτα έναν.", "gl.del": "Αφαίρεση του στόχου {n}",
      "gl.hint": "Τα έσοδα από τα Έσοδα & Έξοδα, οι πωλήσεις από τα εκδομένα παραστατικά της Τιμολόγησης, οι παραγγελίες από το Κατάστημα, οι συνήθειες από τις Συνήθειες (μέρες που έγιναν ή το άθροισμα μιας αριθμητικής). Οι στόχοι σε ακολουθούν σε όλες τις συσκευές σου.",
      "ot.title": "Οι καρτέλες σου", "ot.hint": "Φτιάξε δικές σου καρτέλες, π.χ. Εκδόσεις ή Ήχος, και μετά τσέκαρε στις ρυθμίσεις κάθε κάρτας σε ποιες ανήκει. Μένουν σε αυτή τη συσκευή.",
      "ot.name": "Όνομα της καρτέλας {t}", "ot.n": "{n} κάρτες", "ot.del": "Αφαίρεση της καρτέλας {t}", "ot.deleted": "Η καρτέλα {t} αφαιρέθηκε", "ot.full": "Έως {n} καρτέλες.",
      "ot.ph": "π.χ. Εκδόσεις", "ot.new": "Όνομα νέας καρτέλας", "ot.add": "Προσθήκη καρτέλας", "ot.added": "Η καρτέλα {t} προστέθηκε: τσέκαρε τις κάρτες της στις ρυθμίσεις τους", "ot.in": "Στην καρτέλα {t}", "ot.empty": "Δεν έχει κάρτες ακόμη αυτή η καρτέλα: στην Προσαρμογή, τσέκαρέ την στις ρυθμίσεις των καρτών που θέλεις εδώ.",
      "w.coupons": "Κουπόνια", "d.coupons": "Τα ενεργά κουπόνια του καταστήματός σου: πόσες φορές χρησιμοποιήθηκε το καθένα αυτόν τον μήνα και φέτος, την έκπτωση που έδωσε, πόσες χρήσεις μένουν και την τελευταία μέρα",
      "cp.use": "{n} χρήσεις αυτόν τον μήνα", "cp.use1": "1 χρήση αυτόν τον μήνα", "cp.yr": "{n} φέτος", "cp.disc": "{a} έκπτωση αυτόν τον μήνα", "cp.left": "μένουν {n} χρήσεις", "cp.left1": "μένει 1 χρήση",
      "cp.ends": "λήγει {d}", "cp.soon": "λήγει {d}, σύντομα", "cp.none": "Κανένα ενεργό κουπόνι", "cp.go": "Κουπόνι {c}: άνοιγμα", "cp.site": "Το κουπόνι στο site", "cp.all": "Τα κουπόνια στο site", "cp.old": "Το κατάστημα στέλνει τα κουπόνια του με το Store Pulse 1.11 και το orOS Connect 1.10",
      "w.carts": "Εγκαταλελειμμένα καλάθια", "d.carts": "Καλάθια που έμειναν με προϊόντα πάνω από μία ώρα, μετρημένα από το κατάστημά σου χωρίς ονόματα ή email: πόσα και η αξία τους",
      "ct.wk": "Τελευταίες 7 μέρες", "ct.mo": "Αυτόν τον μήνα", "ct.line": "{n} καλάθια · {a}", "ct.line1": "1 καλάθι · {a}", "ct.zero": "κανένα", "ct.since": "Μετράει από {d}", "ct.go": "{k}: άνοιγμα στο Κατάστημα",
      "ct.off": "Η μέτρηση καλαθιών είναι κλειστή στις ρυθμίσεις του Store Pulse", "ct.nos": "Αυτός ο ιστότοπος δεν έχει συνεδρίες WooCommerce για μέτρηση", "ct.old": "Το κατάστημα μετρά τα εγκαταλελειμμένα καλάθια με το Store Pulse 1.11 και το orOS Connect 1.10",
      "w.report": "Η εβδομάδα σου", "d.report": "Αυτή η εβδομάδα από τη Δευτέρα απέναντι σε όλη την προηγούμενη: έσοδα και έξοδα, τιμολογήσεις, πωλήσεις καταστήματος, ώρες και συνήθειες. Την Κυριακή είναι η αναφορά της εβδομάδας",
      "rp.sun": "Αναφορά Κυριακής", "rp.range": "{a} – {b}", "rp.in": "Έσοδα", "rp.out": "Έξοδα", "rp.inv": "Τιμολογήσεις", "rp.shop": "Πωλήσεις καταστήματος",
      "rp.orders": "{n} παραγγελίες", "rp.orders1": "1 παραγγελία", "rp.hours": "Ώρες εργασίας", "rp.habits": "Συνήθειες που έγιναν", "rp.last": "προηγ. εβδομάδα {v}",
      "rp.copy": "Αντιγραφή ως κείμενο", "rp.copied": "Η αναφορά της εβδομάδας αντιγράφηκε", "rp.none": "Τίποτα δεν μετρήθηκε ακόμη αυτή την εβδομάδα", "rp.title": "Εβδομάδα {a} – {b}",
      "w.renew": "Ανανεώσεις και λήξεις", "d.renew": "Ό,τι λήγει ή ανανεώνεται τις επόμενες 60 μέρες: χαρτιά του αυτοκινήτου από το Γκαράζ, έγγραφα από τα Αρχεία και τους Κωδικούς, ετήσια έξοδα από τα Έσοδα & Έξοδα",
      "rn.late": "από {d}", "rn.on": "{d}", "rn.row": "{t}, {d}, {a}", "rn.empty": "Τίποτα δεν λήγει ούτε ανανεώνεται τις επόμενες {n} μέρες",
      "w.recent": "Πρόσφατη δουλειά", "d.recent": "Τα έργα του Studio και τα έγγραφα του Layout που άλλαξες τελευταία, για να συνεχίσεις από εκεί που σταμάτησες",
      "rw.today": "σήμερα, {t}", "rw.yday": "χθες, {t}", "rw.row": "{t}, {a}, {w}", "rw.empty": "Τίποτα ακόμη: εδώ φαίνονται τα έργα σου στο Studio και τα έγγραφα στο Layout",
      "w.bench": "Πάγκος έργων", "d.bench": "Τραγούδια και μοντάζ σε εξέλιξη, έγγραφα του Layout και κείμενα του Writer, με τη διάρκειά τους και πότε τα δούλεψες τελευταία, και ένα ράφι με τη μουσική κάθε project",
      "bn.active": "σε εξέλιξη", "bn.resting": "σε αναμονή", "bn.empty": "άδειο", "bn.all": "Όλα", "bn.shelf": "Ράφι μουσικής", "bn.songs": "Τραγούδια", "bn.parts": "μέρη: {n}", "bn.clips": "κλιπ μουσικής: {n}",
      "bn.pages": "{n} σελίδες", "bn.words": "{n} λέξεις", "bn.none": "Τίποτα ακόμη: εδώ φαίνονται τα τραγούδια σου στο Studio, τα βίντεο στο Montage, τα έγγραφα στο Layout και τα κείμενα στο Writer", "bn.row": "{t}, {a}, {s}, {l}, {w}",
      "w.pubplan": "Τίτλοι σε εξέλιξη", "d.pubplan": "Για κάθε τίτλο, το βήμα του πλάνου έκδοσης που άργησε, το επόμενο και η μέρα κυκλοφορίας, από τις Εκδόσεις",
      "pp.late": "καθυστερεί: {s}", "pp.lateN": "{n} βήματα καθυστερούν", "pp.next": "{s}, {d}", "pp.steps": "{a} από {b} βήματα έγιναν", "pp.rel": "κυκλοφορία {d}",
      "pp.kb": "τα βήματα είναι στην κάρτα Kanban", "pp.row": "{t}: {a}", "pp.empty": "Κανένας τίτλος σε εξέλιξη: πρόσθεσε έναν στις Εκδόσεις",
      "w.news": "Ενημερωτικό δελτίο", "d.news": "Το επόμενο τεύχος που φεύγει και πόσους νέους συνδρομητές έχει κάθε λίστα: μόνο αριθμοί, ποτέ ποιοι",
      "nw.next": "Επόμενη αποστολή", "nw.subj": "«{s}»", "nw.at": "{d}, {t}", "nw.none": "Τίποτα προγραμματισμένο", "nw.drafts": "{n} πρόχειρα", "nw.drafts1": "1 πρόχειρο",
      "nw.sending": "Αποστολή: {a} από {b}", "nw.paused": "Σε παύση: στάλθηκαν {a} από {b}", "nw.on": "{n} συνδρομητές", "nw.on1": "1 συνδρομητής",
      "nw.d7": "+{n} αυτή την εβδομάδα", "nw.d30": "+{n} σε 30 μέρες", "nw.row": "{l}: {a}, {b}", "nw.empty": "Καμία λίστα ακόμη: φτιάξε μία στο Ενημερωτικό δελτίο",
      "w.mailcli": "Αλληλογραφία από πελάτες", "d.mailcli": "Ανά λογαριασμό, πόσα μηνύματα από τους πελάτες σου είναι αδιάβαστα και πόσα περιμένουν απάντηση 2+ μέρες: μόνο αριθμοί, ποτέ ποιος ή τι",
      "mc.unread": "{n} αδιάβαστα", "mc.unread1": "1 αδιάβαστο", "mc.wait": "{n} περιμένουν 2+ μέρες", "mc.wait1": "1 περιμένει 2+ μέρες", "mc.row": "{a}: {u}, {w}", "mc.empty": "Τίποτα από τους πελάτες σου δεν σε περιμένει",
      "mc.hint": "Πελάτες είναι τα email στο CRM και στην Τιμολόγηση. Μετριούνται από ό,τι έφερε τελευταία η Αλληλογραφία σε αυτή τη συσκευή.",
      "w.consign": "Παρακαταθήκες βιβλιοπωλείων", "d.consign": "Τα καταστήματα που έχουν τα βιβλία σου σε παρακαταθήκη: αντίτυπα εκεί, τι πρέπει να φέρουν και η επόμενη εκκαθάριση",
      "cn.due": "εκκαθάριση έως {d}", "cn.late": "η εκκαθάριση εκκρεμεί από {d}", "cn.none": "χωρίς ορισμένη εκκαθάριση", "cn.held": "{n} αντίτυπα εκεί", "cn.held1": "1 αντίτυπο εκεί",
      "cn.value": "≈ {a} για είσπραξη", "cn.last": "τελευταία εκκαθάριση {d}", "cn.row": "{n}: {d}, {u}", "cn.empty": "Κανένα βιβλίο σε παρακαταθήκη", "cn.reprint": "Ανατύπωση σύντομα: {l}",
      "w.returns": "Ακυρώσεις και επιστροφές", "d.returns": "Οι ακυρωμένες παραγγελίες και οι επιστροφές χρημάτων του καταστήματός σου τον μήνα και τη χρονιά, απέναντι στις ολοκληρωμένες",
      "rt.mo": "Αυτόν τον μήνα", "rt.yr": "Φέτος", "rt.line": "{c} ακυρωμένες · {r} με επιστροφή", "rt.amt": "{a} επιστράφηκαν", "rt.rate": "{p} των παραγγελιών",
      "rt.none": "Καμία ακύρωση ή επιστροφή αυτόν τον μήνα", "rt.see": "Δες τες", "rt.seeFor": "Δες τις ακυρωμένες παραγγελίες και τις επιστροφές του {s}",
      "w.autos": "Αυτοματισμοί", "d.autos": "Τι έκαναν οι αυτοματισμοί σου σε αυτή τη συσκευή τις τελευταίες 7 μέρες, εκτελέσεις ανά μέρα και όσες πήγαν στραβά",
      "au.runs": "{n} εκτελέσεις σε 7 μέρες", "au.runs1": "1 εκτέλεση σε 7 μέρες", "au.none": "Δεν έτρεξε τίποτα τις τελευταίες 7 μέρες", "au.ok": "Τίποτα δεν πήγε στραβά",
      "au.fails": "{n} πήγαν στραβά", "au.fail1": "1 πήγε στραβά", "au.rules": "{on} από {all} κανόνες ανοιχτοί", "au.noRules": "Δεν υπάρχουν κανόνες ακόμη: οι Αυτοματισμοί έχουν έτοιμους",
      "au.more": "{n} ακόμη στους Αυτοματισμούς", "au.full": "Κρατιούνται μόνο οι τελευταίες 50 εκτελέσεις αυτής της συσκευής", "au.open": "Άνοιγμα Αυτοματισμών",
      "au.day": "{d}: {n} εκτελέσεις, {f} πήγαν στραβά", "au.rule": "Ένας κανόνας", "au.openFor": "Άνοιγμα του κανόνα {n}",
      "au.w.skip": "Παραλείφθηκε: λείπει μια εφαρμογή", "au.w.outErr": "Η ειδοποίηση ή το webhook δεν παραδόθηκε", "au.w.moveErr": "Το orOS Bridge δεν μπόρεσε",
      "au.w.sumBad": "Το checksum ΔΕΝ ταιριάζει", "au.w.oldBridge": "Ενημέρωσε το orOS Bridge στο 0.19 για κανόνες αρχείων",
      "w.notifs": "Ειδοποιήσεις", "d.notifs": "Τα εισερχόμενα των ειδοποιήσεων ανά πηγή, όπως τα ομαδοποιούν, πρώτα τα αδιάβαστα (μόνο ονόματα και αριθμοί)",
      "nf.unread": "{n} αδιάβαστες", "nf.unread1": "1 αδιάβαστη", "nf.none": "Καμία ειδοποίηση", "nf.allRead": "Όλες διαβασμένες", "nf.of": "{u} από {n}",
      "nf.open": "Άνοιγμα των ειδοποιήσεων", "nf.openFor": "Άνοιγμα των ειδοποιήσεων: {g}", "nf.more": "{n} ακόμη πηγές",
      "w.gatechg": "Αλλαγές του Claude σήμερα", "d.gatechg": "Ό,τι άλλαξε σήμερα ο Claude μέσω του orOS Gate, σε κάθε συσκευή, με Αναίρεση",
      "gc.none": "Ο Claude δεν άλλαξε τίποτα σήμερα", "gc.items": "{n} στοιχεία", "gc.item1": "1 στοιχείο", "gc.undo": "Αναίρεση", "gc.undoFor": "Αναίρεση: {w}", "gc.done": "Αναιρέθηκε",
      "gc.more": "{n} ακόμη στις Ρυθμίσεις › orOS Gate", "gc.hint": "Η Αναίρεση ανοίγει τις Ρυθμίσεις › orOS Gate και αναιρεί εκεί αυτή την αλλαγή.", "gc.n": "{n} αλλαγές", "gc.n1": "1 αλλαγή",
      "w.sync": "Συγχρονισμός", "d.sync": "Αν αυτή η συσκευή είναι συγχρονισμένη με το cloud σου: τελευταίος συγχρονισμός, αρχεία που περιμένουν για το orOS Drive, εφαρμογές που περιμένουν ή κρατήθηκαν, τελευταίο αντίγραφο",
      "sy.off": "Ο συγχρονισμός είναι κλειστός σε αυτή τη συσκευή", "sy.offline": "Χωρίς σύνδεση: οι αλλαγές περιμένουν εδώ", "sy.err": "Ο τελευταίος συγχρονισμός απέτυχε", "sy.busy": "Συγχρονίζει…", "sy.ok": "Ενημερωμένος",
      "sy.last": "Τελευταίος συγχρονισμός {w}", "sy.files": "{n} αρχεία περιμένουν να ανέβουν στο orOS Drive", "sy.files1": "1 αρχείο περιμένει να ανέβει στο orOS Drive", "sy.fileErr": "orOS Drive: ένα ανέβασμα απέτυχε· ξαναδοκιμάζει",
      "sy.wait": "{n} εφαρμογές περιμένουν συγχώνευση", "sy.wait1": "1 εφαρμογή περιμένει συγχώνευση", "sy.held": "{n} εφαρμογές κρατήθηκαν από το cloud: έλεγξέ τες", "sy.held1": "1 εφαρμογή κρατήθηκε από το cloud: έλεγξέ την",
      "sy.bk": "Τελευταίο αντίγραφο στο cloud {w}", "sy.bkNone": "Δεν υπάρχει ακόμη αντίγραφο στο cloud από αυτή τη συσκευή", "sy.open": "Ρυθμίσεις συγχρονισμού",
      "w.tax": "Φορολογικές ημερομηνίες", "d.tax": "Η επόμενη δήλωση ΦΠΑ και η εισφορά ΕΦΚΑ, με εκτίμηση από την Τιμολόγηση και τα Έσοδα & Έξοδα (Ελλάδα)",
      "op.vp": "Δήλωση ΦΠΑ", "op.ef": "ΕΦΚΑ", "tx.q": "Κάθε τρίμηνο", "tx.m": "Κάθε μήνα", "tx.off": "Χωρίς ΦΠΑ",
      "tx.pq": "{q}ο τρίμηνο {y}", "tx.vat": "ΦΠΑ {p}", "tx.efka": "ΕΦΚΑ {p}", "tx.by": "έως {d}", "tx.in": "σε {n} μέρες", "tx.in1": "αύριο", "tx.in0": "σήμερα",
      "tx.pay": "≈ {a} για πληρωμή", "tx.back": "≈ {a} πιστωτικό υπόλοιπο", "tx.sofar": "μέχρι σήμερα", "tx.calc": "{o} στα παραστατικά σου − {i} στα τιμολόγια αγορών",
      "tx.efA": "≈ {a}", "tx.efNone": "Βάλε τον ΕΦΚΑ ως επαναλαμβανόμενο έξοδο στα Έσοδα & Έξοδα για να φαίνεται το ποσό",
      "tx.note": "Εκτίμηση: μετρά Σαββατοκύριακα και αργίες· μια παράταση ή τα ποσά του λογιστή σου έχουν προτεραιότητα.",
      "tx.row": "{w}, {d}, {l}: {a}", "tx.none": "Άνοιξε την Τιμολόγηση για να φαίνονται οι ημερομηνίες ΦΠΑ",
      "w.daily": "Πωλήσεις καταστήματος ανά μέρα", "d.daily": "Οι παραγγελίες και οι πωλήσεις του καταστήματός σου για κάθε μέρα των τελευταίων εβδομάδων, από το Store Pulse",
      "dy.last7": "Τελευταίες 7 μέρες: {a} · {o} παραγγελίες", "dy.prev7": "οι 7 πριν: {a}", "dy.day": "{d}: {a}, {o} παραγγελίες", "dy.aria": "Πωλήσεις ανά μέρα, τελευταίες {n} μέρες",
      "dy.need": "{s}: οι ημερήσιες πωλήσεις θέλουν Store Pulse 1.10 και orOS Connect 1.9 στο site", "dy.best": "Καλύτερη μέρα: {d}, {a}",
      "w.runout": "Τελειώνει σύντομα", "d.runout": "Προϊόντα στο Απόθεμα που τελειώνουν μέσα σε 90 μέρες με τον ρυθμό των τελευταίων 30, με κάρτα ανατύπωσης ή παραγγελίας στο Kanban",
      "ro.left": "μένουν {q}", "ro.days": "περίπου {n} μέρες", "ro.d0": "εξαντλήθηκε", "ro.d1": "περίπου 1 μέρα", "ro.card": "Κάρτα Kanban", "ro.cardFor": "Φτιάξε κάρτα Kanban για ανατύπωση ή παραγγελία: {n}",
      "ro.title": "Ανατύπωση / παραγγελία: {n}", "ro.notes": "Μένουν {q} στο Απόθεμα, περίπου {d} μέρες με τον ρυθμό των τελευταίων 30 ημερών (από τον Πίνακα).",
      "ro.row": "{n}: μένουν {q}, {d}", "ro.none": "Τίποτα δεν τελειώνει μέσα σε 90 μέρες", "ro.hint": "Η Κάρτα Kanban ανοίγει νέα κάρτα στο Kanban με τον τίτλο συμπληρωμένο· προστίθεται μόνο όταν πατήσεις Enter εκεί.",
      "w.pre": "Προπαραγγελίες", "d.pre": "Πόσα αντίτυπα έχει προπαραγγείλει κάθε τίτλος, δίπλα στο τιράζ του από τις Εκδόσεις",
      "pr.copies": "{n} αντίτυπα σε προπαραγγελία", "pr.orders": "{n} παραγγελίες", "pr.run": "από τιράζ {n}", "pr.noRun": "χωρίς τιράζ",
      "pr.rel": "κυκλοφορεί {d}", "pr.tba": "ημερομηνία προς ανακοίνωση", "pr.end": "οι προπαραγγελίες λήγουν {d}", "pr.row": "{t}: {c}, {r}",
      "pr.over": "Οι προπαραγγελίες ξεπερνούν το τιράζ", "pr.setRun": "Όρισε το τιράζ στις Εκδόσεις, στον τίτλο",
      "w.bill": "Για τιμολόγηση", "d.bill": "Χρόνος και επιπλέον χρεώσεις από τις Ώρες εργασίας που δεν τιμολογήθηκαν ακόμη, ανά πελάτη, με το Τιμολόγησε τώρα",
      "bi.total": "{a} για τιμολόγηση", "bi.none": "Δεν μένει τίποτα για τιμολόγηση", "bi.noCli": "Χωρίς πελάτη", "bi.inv": "Τιμολόγησε τώρα",
      "bi.invTo": "Τιμολόγηση τώρα: {c}", "bi.since": "από {d}", "bi.row": "{c}: {t}, {a}, από {d}", "bi.more": "{n} ακόμη στις Ώρες εργασίας",
      "bi.hint": "Το Τιμολόγησε τώρα ανοίγει νέο τιμολόγιο στην Τιμολόγηση με αυτές τις ώρες συμπληρωμένες· τίποτα δεν αποθηκεύεται πριν το αποθηκεύσεις εκεί.",
      "w.rs": "Μερίδια δημιουργών", "d.rs": "Τι χρωστά ακόμη κάθε κατάστημα στους δημιουργούς του (Revenue Splitter), με το Πληρώθηκε για καταχώριση της πληρωμής στα Έσοδα & Έξοδα",
      "rs.owed": "{a} για πληρωμή", "rs.none": "Δεν χρωστάς τίποτα σε δημιουργούς", "rs.paid": "Πληρώθηκε", "rs.paidTo": "Καταχώριση της πληρωμής προς {n} στα Έσοδα & Έξοδα",
      "rs.row": "{n}: {a} για πληρωμή, {p} πληρωμένα", "rs.payd": "{p} πληρωμένα", "rs.note": "Revenue Splitter · {n}", "rs.more": "{n} ακόμη στο Κατάστημα",
      "rs.hint": "Το Πληρώθηκε ανοίγει νέο έξοδο στα Έσοδα & Έξοδα με το ποσό συμπληρωμένο· τίποτα δεν αποθηκεύεται πριν το αποθηκεύσεις εκεί.",
      "w.sites": "Οι ιστότοποί σου", "d.sites": "Ενημερώσεις, αντίγραφο ασφαλείας, SSL, σφάλματα και Υγεία ιστότοπου για κάθε site, όπως τα στέλνει το orOS Connect του",
      "si.upd": "Ενημερώσεις", "si.bak": "Αντίγραφο", "si.ssl": "SSL", "si.err": "Σφάλματα", "si.hlt": "Υγεία ιστότοπου", "si.ok": "Καμία ειδοποίηση",
      "si.none": "Κανένα site δεν στέλνει ακόμη σύνοψη. Σύνδεσε ένα site με το orOS Connect στο Κατάστημα.", "si.need": "Το αντίγραφο και το SSL θέλουν orOS Connect 1.8 ή νεότερο στο site",
      "si.row": "{c}: {s}", "si.open": "Ανοίγει τη σελίδα διαχείρισης του site σε νέα καρτέλα",
      "w.ship": "Παραγγελίες για αποστολή", "d.ship": "Οι παραγγελίες του καταστήματός σου που περιμένουν αποστολή, ζωντανά: αριθμός, ημερομηνία, τεμάχια και σύνολο, χωρίς ονόματα",
      "sh.shop": "Κατάστημα", "sh.again": "Νέα ανάγνωση", "sh.wait": "Διαβάζω το κατάστημά σου…", "sh.strict": "Κρυφό όσο είναι ενεργή η Ευαίσθητη εργασία",
      "sh.none": "Τίποτα δεν περιμένει αποστολή", "sh.keys": "{s}: δεν υπάρχουν κλειδιά σε αυτή τη συσκευή. Πέρασέ τα στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.", "sh.err": "{s}: δεν διαβάστηκε τώρα",
      "sh.n": "{n} για αποστολή", "sh.items": "{n} τεμ.", "sh.row": "Παραγγελία {no}, {d}, {n} τεμάχια, {a}", "sh.more": "και άλλες: άνοιξε το Απόθεμα",
      "sh.site": "Εξυπηρέτηση παραγγελίας στο site", "sh.stock": "Άνοιγμα στο Απόθεμα", "sh.inShop": "Άνοιγμα στο Κατάστημα",
      "sh.hint": "Η Καταγραφή πώλησης (μείωση αποθέματος) και το Ολοκληρώθηκε είναι στο παράθυρο καταστήματος του Αποθέματος, σε κάθε παραγγελία.",
      "w.usage": "Χρήση του orOS", "d.usage": "Ποιες εφαρμογές χρησιμοποιείς και πόσο, σήμερα ή τις τελευταίες 7 μέρες, από τον Χρόνο οθόνης αυτής της συσκευής",
      "us.set": "Χρόνος οθόνης", "us.off": "Ο Χρόνος οθόνης είναι κλειστός σε αυτή τη συσκευή. Άνοιξέ τον στις Ρυθμίσεις › Χρόνος οθόνης για να βλέπεις εδώ τη χρήση σου.",
      "us.range": "Διάστημα", "us.today": "Σήμερα", "us.week": "7 μέρες", "us.lt1": "κάτω από 1 λεπ.", "us.desk": "Επιφάνεια εργασίας", "us.sens": "Ευαίσθητη εργασία",
      "us.strict": "Τα ονόματα των εφαρμογών κρύβονται όσο είναι ενεργή η Ευαίσθητη εργασία", "us.app": "{a}: {d}", "us.none": "Δεν μετρήθηκε τίποτα ακόμη",
      "us.local": "Μόνο σε αυτή τη συσκευή, από τον Χρόνο οθόνης",
      "w.cust": "Δική σου κάρτα", "d.cust": "Ένας αριθμός ή η λίστα μιας εφαρμογής, όπως τα διαλέγεις",
      "cu.what": "Δείχνει", "cu.num": "Έναν αριθμό", "cu.list": "Μια λίστα", "cu.app": "Εφαρμογή", "cu.days": "Μέρες", "cu.pick": "Διάλεξε…",
      "cu.d0": "Εκπρόθεσμα και σήμερα", "cu.d7": "Επόμενες 7 μέρες", "cu.d14": "Επόμενες 14 μέρες", "cu.listOf": "{a}: {d}",
      "cu.g.money": "Χρήματα", "cu.g.per": "Περίοδοι και συνήθειες", "cu.g.count": "Πόσα, ανά εφαρμογή",
      "cu.late": "{a}: εκπρόθεσμα", "cu.today": "{a}: σήμερα", "cu.week": "{a}: επόμενες 7 μέρες",
      "cu.unset": "Από την Προσαρμογή διαλέγεις τι δείχνει η κάρτα: έναν αριθμό ή τη λίστα μιας εφαρμογής.", "cu.gone": "Αυτός ο αριθμός δεν υπάρχει τώρα (η εφαρμογή του είναι κλειστή ή δεν έχει δεδομένα).",
      "cu.none": "Τίποτα εδώ", "cu.moreN": "Άλλα {n} στην εφαρμογή",
      "w.glance": "Η εβδομάδα με μια ματιά", "d.glance": "Σήμερα και οι επόμενες έξι μέρες δίπλα δίπλα· σύρε μια εργασία ή ένα γεγονός σε άλλη μέρα",
      "wg.today": "Σήμερα", "wg.tomorrow": "Αύριο", "wg.late": "εκπρόθεσμο", "wg.none": "Τίποτα", "wg.more": "+{n}", "wg.moreN": "Άλλα {n} την {d}",
      "wg.hint": "Σύρε μια εργασία των Εργασιών ή ένα δικό σου γεγονός σε άλλη μέρα (στο κινητό: κράτα πατημένο και σύρε· με το πληκτρολόγιο: Alt+← ή Alt+→). Οι Εργασίες τη μεταφέρουν με Αναίρεση· το Ημερολόγιο ανοίγει το γεγονός με τη νέα μέρα και το αποθηκεύει με την Αποθήκευση.",
      "wg.moveKey": "Alt+← ή Alt+→ το μετακινεί μια μέρα", "wg.moved": "{t} → {d}", "wg.wait": "Διαβάζω την εβδομάδα…",
      "w.focus": "Συγκέντρωση", "d.focus": "Ξεκίνα ή σταμάτα το χρονόμετρο των Ωρών εργασίας σε μια από τις σημερινές εργασίες, ή ένα pomodoro στην Ώρα, και δες τον χρόνο της ημέρας",
      "fc.none": "Άνοιξε τις Ώρες εργασίας στη σύνοψη για να δουλέψει αυτή η κάρτα.", "fc.noname": "Χρονόμετρο χωρίς περιγραφή", "fc.since": "Μετράει από τις {t}",
      "fc.stop": "Στάση", "fc.pomo": "Pomodoro", "fc.start": "Έναρξη χρονομέτρου", "fc.task": "Εργασία για να δουλέψεις", "fc.pick": "Διάλεξε μια σημερινή εργασία",
      "fc.what": "Σε τι δουλεύεις;", "fc.day": "Σήμερα: {d}", "fc.dayGoal": "Σήμερα: {d} από {g}",
      "w.btns": "Οι ενέργειές μου", "d.btns": "Δικά σου κουμπιά για ό,τι κάνεις συχνά: το καθένα τρέχει λίγες λέξεις σαν να τις έγραψες στη γραμμή εντολών",
      "bt.manage": "Επεξεργασία", "bt.done": "Τέλος", "bt.empty": "Βάλε εδώ ό,τι κάνεις συχνά. Πάτα μια πρόταση για να την προσθέσεις ή φτιάξε δική σου από την Επεξεργασία.",
      "bt.label": "Όνομα κουμπιού", "bt.q": "Λέξεις που τρέχει", "bt.qph": "π.χ. ξόδεψα 3€ καφές", "bt.add": "Προσθήκη", "bt.del": "Αφαίρεση: {l}", "bt.up": "Μετακίνηση πάνω: {l}",
      "bt.hint": "Ό,τι καταλαβαίνει η γραμμή εντολών: «ένα ποτήρι νερό», «χρονόμετρο 25 λεπτά», «άνοιξε τιμολόγηση», «ξόδεψα » (ανοίγει τη γραμμή για να το συμπληρώσεις).",
      "bt.full": "Έως {n} κουμπιά.", "bt.need": "Συμπλήρωσε και τα δύο πεδία.",
      "bt.s1l": "Νερό", "bt.s1q": "ένα ποτήρι νερό", "bt.s2l": "Χρονόμετρο 25′", "bt.s2q": "χρονόμετρο 25 λεπτά", "bt.s3l": "Νέο έξοδο", "bt.s3q": "ξόδεψα ", "bt.s4l": "Τιμολόγηση", "bt.s4q": "άνοιξε τιμολόγηση",
      "dd.pick": "Πάτα έναν μήνα για να δεις από τι αποτελείται", "dd.close": "Κλείσιμο", "dd.in": "Έσοδα", "dd.out": "Έξοδα", "dd.none": "Χωρίς κατηγορία",
      "dd.seeO": "Δες τα έξοδα", "dd.seeI": "Δες τα έσοδα", "dd.month": "{m}: έσοδα {i} · έξοδα {o} · {n}", "dd.net": "καθαρό {a}", "dd.part": "{g}: {n} παραστατικά",
      "dd.late": "{d} μέρες καθυστέρηση", "dd.notyet": "δεν έχει λήξει", "dd.open": "Άνοιγμα: {x}", "dd.title": "Δες το «{x}» στο Κατάστημα",
      "w.quick": "Γρήγορη καταχώριση", "d.quick": "Πρόσθεσε έξοδο, έσοδο, εργασία, ραντεβού, σημείωση ή κάρτα Kanban με λίγα πεδία: η εφαρμογή ανοίγει με αυτά συμπληρωμένα και αποθηκεύεις εκεί",
      "qe.expense": "Έξοδο", "qe.income": "Έσοδο", "qe.todo": "Εργασία", "qe.event": "Ραντεβού", "qe.note": "Σημείωση", "qe.card": "Κάρτα",
      "qe.amount": "Ποσό", "qe.what": "Για τι", "qe.date": "Ημερομηνία", "qe.time": "Ώρα", "qe.task": "Τι να γίνει", "qe.title": "Τίτλος", "qe.text": "Σημείωση",
      "qe.go": "Συνέχεια: {a}", "qe.hint": "Ανοίγει η εφαρμογή «{a}» με αυτά συμπληρωμένα. Τίποτα δεν αποθηκεύεται πριν πατήσεις Αποθήκευση εκεί.", "qe.need": "Συμπλήρωσε πρώτα το πεδίο.", "qe.kinds": "Τι προσθέτεις",
      "w.cmd": "Εντολή ή αναζήτηση", "d.cmd": "Αναζήτηση σε όλες τις εφαρμογές σου, προσθήκη εργασίας ή γεγονότος, ή μια εντολή, χωρίς AI",
      "c.ph": "Ψάξε, πρόσθεσε ή τρέξε… π.χ. οδοντίατρος αύριο 10", "c.hint": "Και από οπουδήποτε: Ctrl+Alt+Shift+K",
      "w.cash": "Ταμείο · επόμενες 30 μέρες", "d.cash": "Το υπόλοιπό σου σήμερα και σε 30 μέρες, από τις επαναλαμβανόμενες κινήσεις και τα δάνεια στα Έσοδα & Έξοδα και τα τιμολόγια",
      "cs.now": "Τώρα {a}", "cs.end": "Σε {n} μέρες {a}", "cs.low": "Χαμηλότερο {a} στις {d}", "cs.neg": "Κάτω από το μηδέν από {d}, χαμηλότερο {a}",
      "cs.in": "Έσοδα {a}", "cs.out": "Έξοδα {a}", "cs.late": "Καθυστερημένα, δεν μετρούν: σου χρωστούν {i}, να πληρώσεις {o}",
      "cs.other": "{n} λογαριασμοί σε άλλο νόμισμα μένουν έξω", "cs.noAcc": "Κανένας λογαριασμός στα Έσοδα & Έξοδα: μόνο τι μπαίνει και τι βγαίνει",
      "cs.none": "Τίποτα δεν μπαίνει ούτε βγαίνει τις επόμενες {n} μέρες", "cs.strict": "Κρυμμένο όσο είναι ενεργή η Ευαίσθητη δουλειά",
      "cs.wait": "Υπολογίζεται…", "cs.hint": "Μόνο πρόβλεψη: τίποτα δεν καταχωρείται. Πάτα για τα Έσοδα & Έξοδα.", "cs.chart": "Υπόλοιπο μέρα με τη μέρα", "cs.open": "Άνοιγμα",
      "w.kpi": "Τα νούμερά σου", "d.kpi": "Υπόλοιπο, έσοδα και έξοδα του μήνα, τι σου χρωστάνε και οι παραγγελίες του μήνα, από τα Έσοδα & Έξοδα, την Τιμολόγηση και το Κατάστημα",
      "k.bal": "Υπόλοιπο", "k.in": "Έσοδα μήνα", "k.out": "Έξοδα μήνα", "k.owed": "Σου χρωστάνε", "k.owedLate": "{m} καθυστερούν", "k.owedNone": "τίποτα σε καθυστέρηση",
      "k.orders": "Παραγγελίες μήνα", "k.wait": "{n} σε αναμονή", "k.prev": "προηγ. μήνας {m}", "k.yoy": "πέρσι {m} ({p})", "k.yoyNone": "τίποτα πέρσι",
      "pd.aria": "Περίοδος των αριθμών και του γραφήματος", "pd.m": "Μήνας", "pd.q": "Τρίμηνο", "pd.ytd": "Φέτος", "pd.12m": "12 μήνες",
      "w.cashN": "Ταμείο · επόμενες {n} μέρες", "op.per": "Περίοδος", "op.ly": "Πέρσι", "op.days": "Μέρες μπροστά", "op.rows": "Τίτλοι που φαίνονται",
      "op.follow": "Όπως ο Πίνακας", "op.show": "Φαίνεται", "op.hide": "Κρυφό", "op.auto": "Ανάλογα με το μέγεθος", "e.opt": "{k}: {w}",
      "k.in.q": "Έσοδα τριμήνου", "k.out.q": "Έξοδα τριμήνου", "k.in.ytd": "Έσοδα φέτος", "k.out.ytd": "Έξοδα φέτος", "k.in.12m": "Έσοδα 12 μηνών", "k.out.12m": "Έξοδα 12 μηνών", "fl.ly": "πέρσι", "k.open": "{k}: {v}. Άνοιγμα: {app}",
      "k.strict": "Κρυφά όσο είναι ενεργή η Ευαίσθητη εργασία", "k.none": "Τα Έσοδα & Έξοδα, η Τιμολόγηση και το Κατάστημα γεμίζουν αυτή τη σειρά καθώς τα χρησιμοποιείς.",
      "w.flow": "Έσοδα και έξοδα", "d.flow": "Τα έσοδα και τα έξοδά σου μήνα με τον μήνα, από τα Έσοδα & Έξοδα, με τον τρέχοντα μήνα δίπλα στον μέσο όρο",
      "fl.in": "Έσοδα", "fl.out": "Έξοδα", "fl.net": "Αυτόν τον μήνα {a}", "fl.avg": "Μέσος όρος των τελευταίων {n} μηνών: έσοδα {i}, έξοδα {o}",
      "fl.aria": "Αυτόν τον μήνα έσοδα {i}, έξοδα {o}· μέσος όρος έσοδα {ai}, έξοδα {ao}",
      "w.owed": "Σου χρωστάνε · χρωστάς", "d.owed": "Τι σου χρωστάνε οι πελάτες, ανάλογα με την καθυστέρηση, και οι λογαριασμοί και τα μερίδια δημιουργών που έχεις να πληρώσεις, από την Τιμολόγηση και το Κατάστημα",
      "ow.total": "{a} από {n} παραστατικά", "ow.due": "Δεν έληξαν", "ow.a": "1–30 μέρες καθυστέρηση", "ow.b": "31–60 μέρες καθυστέρηση", "ow.c": "Πάνω από 60 μέρες",
      "ow.nothing": "Κανείς δεν σου χρωστάει.", "ow.iowe": "Χρωστάς:", "ow.bills": "λογαριασμοί {a} ({n})", "ow.creators": "δημιουργοί {a} ({s})",
      "w.cats": "Κατηγορίες", "d.cats": "Πού πήγαν (ή από πού ήρθαν) τα χρήματα ανά κατηγορία, στην περίοδο που διαλέγεις, από τα Έσοδα & Έξοδα",
      "w.plan": "Πλάνο και πραγματικά", "d.plan": "Το φετινό πλάνο από τα Έσοδα & Έξοδα απέναντι σε ό,τι έγινε, μήνα με μήνα",
      "w.clients": "Πελάτες", "d.clients": "Ποιοι έφεραν τα περισσότερα τους τελευταίους 12 μήνες, από τα εκδομένα παραστατικά της Τιμολόγησης",
      "w.week": "Πωλήσεις ανά εβδομάδα", "d.week": "Τα εκδομένα παραστατικά της Τιμολόγησης τις τελευταίες 8 εβδομάδες",
      "ct.out": "Έξοδα · {p}", "ct.in": "Έσοδα · {p}", "ct.list": "Δες τις κινήσεις",
      "pl.in": "Έσοδα {y}: {a} από {p} του πλάνου (στους μήνες με πλάνο ως τώρα)", "pl.out": "Έξοδα {y}: {a} από {p} του πλάνου (στους μήνες με πλάνο ως τώρα)", "pl.tip": "{a} από {p}", "pl.actual": "Πραγματικά", "pl.plan": "Πλάνο",
      "cl.sub": "Τελευταίοι 12 μήνες, εκδομένα παραστατικά", "wk.sub": "Αυτή την εβδομάδα {a}", "wk.prev": "την προηγούμενη {a}", "wk.aria": "Πωλήσεις ανά εβδομάδα, αυτή την εβδομάδα {a}", "wk.of": "Εβδομάδα από {d}",
      "op.k": "Δείχνει", "op.kO": "Έξοδα", "op.kI": "Έσοδα",
      "w.titles": "Κορυφαίοι τίτλοι", "d.titles": "Οι τίτλοι του καταστήματός σου με τις περισσότερες πωλήσεις φέτος και οι παραγγελίες του μήνα, από το Κατάστημα",
      "ti.month": "Αυτόν τον μήνα: {o} παραγγελίες {g}", "ti.q": "{q} πωλήσεις", "ti.aria": "Κορυφαίοι τίτλοι της χρονιάς",
      "w.ai": "Χρήση AI · αυτόν τον μήνα", "d.ai": "Τι χρησιμοποίησε ο Βοηθός με τα δικά σου κλειδιά AI αυτόν τον μήνα, και τα αιτήματα του Claude μέσω του orOS Gate σήμερα",
      "ai.open": "Άνοιγμα", "ai.est": "εκτίμηση από τις τιμές καταλόγου", "ai.tok": "{n} tokens", "ai.near": "Χρησιμοποιήθηκε το 80% του ορίου σου", "ai.over": "Το όριό σου εξαντλήθηκε",
      "ai.web": "{n} αναζητήσεις στο διαδίκτυο από την υπηρεσία", "ai.tav": "Αναζητήσεις Tavily {n} από {max} δωρεάν", "ai.none": "Ο Βοηθός δεν χρησιμοποίησε υπηρεσία AI αυτόν τον μήνα",
      "ai.gate": "Claude σήμερα: {n} αιτήματα, {c} αλλαγές", "ai.wait": "Το Claude περιμένει το ναι σου: {n}", "ai.see": "Δες", "ai.limits": "Όρια του πλάνου Claude (claude.ai)",
      "w.ask": "Ρώτα τον Πίνακα", "d.ask": "Μια ερώτηση για τη μέρα σου, ενημερώσεις και η μέρα σου φωναχτά, μέσω του Βοηθού",
      "k.label": "Η ερώτησή σου", "k.ph": "Τι να κάνω πρώτα σήμερα;", "k.go": "Ρώτα",
      "k.day": "Ενημέρωση ημέρας", "k.eve": "Βραδινή ενημέρωση", "k.week": "Εβδομαδιαία ανασκόπηση", "k.read": "Διάβασέ μου τη μέρα",
      "k.hint": "Οι ερωτήσεις και οι ενημερώσεις περνούν από τον Βοηθό με τη δική σου υπηρεσία AI· βλέπεις τις εφαρμογές «Ρώτα πρώτα» πριν σταλεί οτιδήποτε. Η ανάγνωση μένει σε αυτή τη συσκευή.",
      "k.readOff": "Άνοιξε την Ανάγνωση φωναχτά στις Ρυθμίσεις › Προσβασιμότητα για να ακούσεις τη μέρα σου.",
      "k.l1": "Σήμερα είναι {d}.", "k.late0": "Τίποτα δεν είναι εκπρόθεσμο.", "k.late1": "Ένα πράγμα είναι εκπρόθεσμο.", "k.lateN": "{n} πράγματα είναι εκπρόθεσμα.",
      "k.today0": "Τίποτε άλλο για σήμερα.", "k.today1": "Ένα πράγμα για σήμερα.", "k.todayN": "{n} πράγματα για σήμερα.", "k.first": "Πρώτο: {t} στις {h}.",
      "k.soon": "{n} ακόμη τις επόμενες μέρες.",
      "k.cap": "Σημείωσέ το", "k.capHint": "Ο Βοηθός το βάζει στη σωστή εφαρμογή (εργασία, γεγονός, σημείωση, έξοδο)· ρωτά πριν το προσθέσει.", "k.capPre": "Πρόσθεσε αυτό στη σωστή εφαρμογή του orOS: ",
      "k.plan": "Πλάνο ημέρας", "k.meet": "Επόμενη συνάντηση",
      "a.forgot": "Ξεχασμένα", "a.forgotN": "{n} εκπρόθεσμα δύο εβδομάδες ή περισσότερο",
      "x.sites": "Από τα sites σου", "x.sitesHint": "Γραφικά στοιχεία που προσφέρουν τα καταστήματα και τα sites σου μέσω του orOS Connect. Στέλνουν μόνο δεδομένα: το orOS τα σχεδιάζει μόνο του.",
      "x.fromSite": "Από το {s}", "x.d": "Γραφικό στοιχείο από το {s}, που το σχεδιάζει το orOS από τα δεδομένα του", "x.newer": "Θέλει νεότερο orOS",
      "x.gone": "Το {s} δεν προσφέρει πια αυτό το γραφικό στοιχείο. Μπορείς να το αφαιρέσεις στην Προσαρμογή.", "x.waiting": "Τίποτα ακόμη από το {s}: έρχεται με την επόμενη ανάγνωση του καταστήματος.",
      "x.missing": "Το πρόσθετο πίσω από αυτό το γραφικό στοιχείο δεν υπάρχει ακόμη στο {s}.", "x.openShop": "Άνοιγμα Καταστήματος", "x.open": "Άνοιγμα",
      "x.more": "{n} ακόμη στο site", "x.empty": "Τίποτα εδώ αυτή τη στιγμή.", "x.old": "Τελευταία ενημέρωση {w}", "x.stale": "Δεν ενημερώθηκε πάνω από μία μέρα (τελευταία {w})", "x.refresh": "Ανανέωση", "x.asked": "Ζητήθηκε…", "a.stale": "Παλιά δεδομένα από: {l}",
      "u.title": "Από διεύθυνση στο διαδίκτυο", "u.none": "Καμία διεύθυνση ακόμη.", "u.addr": "Διεύθυνση", "u.every": "Ανάγνωση κάθε", "u.min": "κάθε {n} λεπτά",
      "u.add": "Προσθήκη", "u.hint": "Μια διεύθυνση https που απαντά με ροή orOS (έκδοση 1). Το site πρέπει να επιτρέπει στο orOS να τη διαβάσει (CORS)· δεν στέλνονται cookies.",
      "u.bad": "Μόνο διευθύνσεις https.", "u.full": "Έως 10 διευθύνσεις: αφαίρεσε πρώτα μία.", "u.added": "Προστέθηκε: {u}", "u.del": "Αφαίρεση {u}",
      "u.wait": "Δεν διαβάστηκε ακόμη", "u.eNet": "δεν ήταν προσβάσιμη (χωρίς σύνδεση, ή το site δεν αφήνει το orOS να τη διαβάσει)", "u.eHttp": "το site απάντησε {c}",
      "s.attn": "Χρειάζονται εσένα",
      "s.hideHint": "Τα ποσά φαίνονται ως ••• (για οθόνες που βλέπουν κι άλλοι).",
      "s.areasHint": "Περιοχές που φαίνονται στο «Χρειάζονται εσένα». Υγεία, οικογένεια και προσωπικά ξεκινούν κλειστά.",
      "s.mutedN": "Δεν φαίνονται: {l}",
      "ar.work": "Δουλειά",
      "ar.money": "Οικονομικά",
      "ar.shop": "Κατάστημα",
      "ar.home": "Σπίτι",
      "ar.health": "Υγεία",
      "ar.family": "Οικογένεια",
      "ar.travel": "Ταξίδια",
      "ar.learning": "Μάθηση",
      "ar.system": "Σύστημα",
      "ar.personal": "Προσωπικά"
    }
  };
  if (window.orosI18n) window.orosI18n.table(I18N, "today", LANG);
  function t(k, vars) {
    var s = (I18N[LANG] && I18N[LANG][k]) || I18N.en[k] || vgT(k);
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  // Πίνακας Λ5–Λ28 (BR-TODAY-88): the Village rows keep their own
  // words (today/village.js); their names show in Customise too.
  // BR-TODAY-91: the office cards (today/office.js) the same way.
  function vgT(k) {
    if (!/^[wd]\./.test(k)) return k;
    var V = window.OrosTodayVillage, O = window.OrosTodayOffice, s = V ? V.t(k) : k;
    return s === k && O ? O.t(k) : s;
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  var SVG = {
    tidy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h11M3 12h18M3 18h11"/><path d="M18 3l3 3-3 3"/><path d="M18 15l3 3-3 3"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    chev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    ask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M13 7.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    dot: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/></svg>',
    handle: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z"/><path d="M18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    // details + suggested actions (BR-TODAY-15)
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5v.01"/></svg>',
    tip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
    route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.4-6-10.5a6 6 0 0 1 12 0C18 15.6 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/></svg>',
    contact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13"/><path d="M12 8c-2-4-6-4-6-1.5S9 8 12 8zM12 8c2-4 6-4 6-1.5S15 8 12 8z"/></svg>',
    later: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h13M13 7l5 5-5 5"/><path d="M21 5v14"/></svg>',
    sip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12l-1.6 17a1 1 0 0 1-1 .9H8.6a1 1 0 0 1-1-.9z"/><path d="M6.6 9h10.8"/></svg>',
    renew: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
    go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>'
  };
  var ACT_ICON = { route: "route", contact: "contact", gift: "gift", todo: "plus", later: "later", tick: "check", sip: "sip", renew: "renew", putoff: "later", email: "mail", paid: "check", next: "go", postpone: "later", sort: "check", invoice: "plus", list: "go", open: "go" };

  function host() { var p = parentWin(); try { return p && p.orosToday ? p.orosToday : null; } catch (e) { return null; } }
  // Weekly app suggestion (CH-2, discover/host.js in the shell).
  function discHost() { var p = parentWin(); try { return p && p.orosDiscover ? p.orosDiscover : null; } catch (e) { return null; } }
  var disc = null;
  function discCard() {
    if (!disc || editing) return null;
    var D = discHost(), d = disc;
    // W15: one slim line (the description is the line's tooltip).
    var box = el("section", "disc slim");
    box.setAttribute("aria-label", t("disc.title"));
    box.title = d.opened ? t("disc.opened") : (d.line || t(d.game ? "disc.game" : "disc.app"));
    var head = el("div", "disc-head");
    head.appendChild(iconFor(d.id));
    var txt = el("div", "disc-txt");
    txt.appendChild(el("span", "disc-kicker", t("disc.title")));
    txt.appendChild(el("strong", "disc-name", d.name));
    txt.appendChild(el("span", "disc-line", d.opened ? t("disc.opened") : (d.line || t(d.game ? "disc.game" : "disc.app"))));
    head.appendChild(txt);
    box.appendChild(head);
    var acts = el("div", "disc-acts");
    var open = el("button", "txt-btn primary", d.opened ? t("disc.open") : t("disc.try"));
    open.type = "button";
    open.addEventListener("click", function () {
      var p = parentWin();
      try { if (p && typeof p.__orosOpenApp === "function") p.__orosOpenApp(d.id); } catch (e) {}
    });
    acts.appendChild(open);
    if (!d.opened) {
      var no = el("button", "txt-btn", t("disc.no"));
      no.type = "button";
      no.addEventListener("click", function () {
        if (D && D.notForMe(d.id)) toast(t("disc.noDone", { app: d.name }));
        refresh();
      });
      acts.appendChild(no);
    }
    var mute = el("button", "txt-btn", t("disc.mute"));
    mute.type = "button";
    mute.addEventListener("click", function () {
      if (D && D.mute(true)) toast(t("disc.muted"));
      refresh();
    });
    acts.appendChild(mute);
    box.appendChild(acts);
    return box;
  }
  // CONT-1 W2: the newest item from another device (the shell's
  // orosContinueUi: never the sensitive apps, nothing under Sensitive
  // work or with the switch off). Text through textContent.
  function contUi() { var p = parentWin(); try { return p && p.orosContinueUi ? p.orosContinueUi : null; } catch (e) { return null; } }
  var contHooked = false;
  function contCard() {
    if (editing) return null;
    var U = contUi(), it = null;
    try { it = U ? U.items(1)[0] : null; } catch (e) { it = null; }
    if (U && !contHooked && typeof U.onChange === "function") {
      contHooked = true;
      U.onChange(function () { try { if (last && document.body) render(); } catch (e) {} });   // a pull while Today is open
    }
    if (!it) return null;
    var box = el("section", "disc cont slim");
    box.setAttribute("aria-label", t("cont.title"));
    box.title = it.line || "";
    var head = el("div", "disc-head");
    head.appendChild(iconFor(it.app));
    var txt = el("div", "disc-txt");
    txt.appendChild(el("span", "disc-kicker", t("cont.title")));
    txt.appendChild(el("strong", "disc-name", it.title));
    txt.appendChild(el("span", "disc-line", it.line));
    head.appendChild(txt);
    box.appendChild(head);
    var acts = el("div", "disc-acts");
    var go = el("button", "txt-btn primary", t("cont.go"));
    go.type = "button";
    go.title = it.tip;
    go.addEventListener("click", function () { try { U.open(it.dev, it.app); } catch (e) {} });
    acts.appendChild(go);
    var no = el("button", "txt-btn", t("cont.hide"));
    no.type = "button";
    no.addEventListener("click", function () { try { U.dismiss(it.dev, it.app, it.at); } catch (e) {} render(); });
    acts.appendChild(no);
    box.appendChild(acts);
    return box;
  }
  function env() { var p = parentWin(); try { return p && p.orosTodayEnv ? p.orosTodayEnv : null; } catch (e) { return null; } }

  function dateLong(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
    if (!m) return "";
    var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    try {
      return d.toLocaleDateString(loc(),
        { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    } catch (e) { return ymd; }
  }
  function dayName(ymd, today) {
    var A = parentWin() && parentWin().OrosTodayAgg;
    if (A && A.diff(today, ymd) === 1) return t("tomorrow");
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
    if (!m) return ymd;
    var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    try {
      return d.toLocaleDateString(loc(), { weekday: "long", day: "numeric", month: "long" });
    } catch (e) { return ymd; }
  }

  var ui = (function () {
    try { return JSON.parse(sessionStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; }
  })();
  function saveUi() { try { sessionStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {} }

  // Widget layout: this device only (never in the synced slice).
  var LAYOUT_KEY = "oros-today-layout";
  var L = window.OrosTodayLayout;
  var layout = (function () {
    try { var raw = localStorage.getItem(LAYOUT_KEY); return raw ? L.parse(raw) : L.defaults(); }
    catch (e) { return L.defaults(); }
  })();
  // Πίνακας W26: the number row joins a saved layout once on this device.
  (function () {
    try {
      if (localStorage.getItem("oros-today-kpi")) return;
      localStorage.setItem("oros-today-kpi", "1");
      if (localStorage.getItem(LAYOUT_KEY) && L.ids(layout).indexOf("kpi") < 0) {
        layout = L.withKpi(layout);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας P1: quick entry joins a saved layout once, under the number row.
  (function () {
    try {
      if (localStorage.getItem("oros-today-quick")) return;
      localStorage.setItem("oros-today-quick", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["quick"], ["kpi", "attn", "cmd", "top"]);
      }
    } catch (e) {}
  })();
  // Πίνακας P2: the own buttons join a saved layout once, after quick entry.
  (function () {
    try {
      if (localStorage.getItem("oros-today-btns")) return;
      localStorage.setItem("oros-today-btns", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["btns"], ["quick", "kpi", "attn", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 3: Focus joins a saved layout once, after the own buttons.
  (function () {
    try {
      if (localStorage.getItem("oros-today-focus")) return;
      localStorage.setItem("oros-today-focus", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["focus"], ["btns", "quick", "kpi", "attn", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 32: Your week joins a saved layout once, after
  // Ask (else Goals or the number row).
  (function () {
    try {
      if (localStorage.getItem("oros-today-report")) return;
      localStorage.setItem("oros-today-report", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["report"], ["ask", "goals", "kpi"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 30: Renewals and expiries joins a saved layout
  // once, after Recent work.
  (function () {
    try {
      if (localStorage.getItem("oros-today-renew")) return;
      localStorage.setItem("oros-today-renew", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["renew"], ["recent", "mailcli", "soon"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // BR-TODAY-90: Automations and Notifications join a saved layout once,
  // after Claude's changes today.
  (function () {
    try {
      if (localStorage.getItem("oros-today-autos")) return;
      localStorage.setItem("oros-today-autos", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["autos", "notifs"], ["gatechg", "sync", "usage"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // BENCH-1: the Project bench joins a saved layout once, after Recent work.
  (function () {
    try {
      if (localStorage.getItem("oros-today-bench")) return;
      localStorage.setItem("oros-today-bench", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["bench"], ["recent", "pubplan", "soon"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 29: Recent work joins a saved layout once, after
  // Titles in the works.
  (function () {
    try {
      if (localStorage.getItem("oros-today-recent")) return;
      localStorage.setItem("oros-today-recent", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["recent"], ["pubplan", "news", "soon"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 25: Titles in the works joins a saved layout once,
  // after Newsletter.
  (function () {
    try {
      if (localStorage.getItem("oros-today-pubplan")) return;
      localStorage.setItem("oros-today-pubplan", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["pubplan"], ["news", "pre", "titles"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 24: Newsletter joins a saved layout once, after
  // Mail from clients.
  (function () {
    try {
      if (localStorage.getItem("oros-today-news")) return;
      localStorage.setItem("oros-today-news", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["news"], ["mailcli", "tax", "soon"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 23: Mail from clients joins a saved layout once,
  // after Tax days.
  (function () {
    try {
      if (localStorage.getItem("oros-today-mailcli")) return;
      localStorage.setItem("oros-today-mailcli", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["mailcli"], ["tax", "mail", "inbox"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας Λ5–Λ28 (BR-TODAY-88): the Village rows join a saved layout
  // once, after Sync (a row with nothing to show stays hidden).
  (function () {
    try {
      if (localStorage.getItem("oros-today-village")) return;
      localStorage.setItem("oros-today-village", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, L.VILLAGE, ["sync", "gatechg", "usage"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας ⇄ Village parity (BR-TODAY-91): the office cards join a
  // saved layout once, after Attention (a card with no office files
  // stays hidden).
  (function () {
    try {
      if (localStorage.getItem("oros-today-office-cards")) return;
      localStorage.setItem("oros-today-office-cards", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, L.OFFICE, ["attn", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // BR-TODAY-92: the post office, town hall, shared notebook and
  // repeated asks join a saved layout once, after the office cards.
  (function () {
    try {
      if (localStorage.getItem("oros-today-office-cards-2")) return;
      localStorage.setItem("oros-today-office-cards-2", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["postoffice", "hall", "line", "rules"], ["next24", "queue", "attn", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // BR-TODAY-93 (P26): the morning news joins a saved layout once, after At a glance.
  (function () {
    try {
      if (localStorage.getItem("oros-today-office-cards-3")) return;
      localStorage.setItem("oros-today-office-cards-3", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["morning"], ["top", "attn"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // BR-TODAY-94 (P13, P32): the financial plan and the Γλαρόλυκοι wing join a saved layout once.
  (function () {
    try {
      if (localStorage.getItem("oros-today-office-cards-4")) return;
      localStorage.setItem("oros-today-office-cards-4", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["finplan", "glwing"], ["accroom", "rules", "queue", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // WREV-1 (BR-TODAY-100): the weekly review joins a saved layout once, after the town hall.
  (function () {
    try {
      if (localStorage.getItem("oros-today-office-cards-5")) return;
      localStorage.setItem("oros-today-office-cards-5", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["review"], ["hall", "rules", "line", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // AI-1 / CR-1 (Chris 2026-12-27): Routines joins a saved layout once,
  // after Ready material (a card with nothing to show stays hidden).
  (function () {
    try {
      if (localStorage.getItem("oros-today-routines")) return;
      localStorage.setItem("oros-today-routines", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["routines"], ["material", "boards", "sync"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 22: Bookstore consignments joins a saved layout
  // once, after Runs out soon.
  (function () {
    try {
      if (localStorage.getItem("oros-today-consign")) return;
      localStorage.setItem("oros-today-consign", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["consign"], ["runout", "pre", "titles"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposals 18 and 19: Coupons and Abandoned carts join a
  // saved layout once, after Cancellations and refunds.
  (function () {
    try {
      if (localStorage.getItem("oros-today-coupons")) return;
      localStorage.setItem("oros-today-coupons", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["coupons", "carts"], ["returns", "daily", "week", "titles"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 17: Cancellations and refunds joins a saved layout
  // once, after Shop sales per day.
  (function () {
    try {
      if (localStorage.getItem("oros-today-returns")) return;
      localStorage.setItem("oros-today-returns", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["returns"], ["daily", "week", "titles"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 28: Claude's changes today joins a saved layout
  // once, after orOS use.
  (function () {
    try {
      if (localStorage.getItem("oros-today-gatechg")) return;
      localStorage.setItem("oros-today-gatechg", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["gatechg"], ["usage", "ai", "cash"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 27: Sync joins a saved layout once, at the end.
  (function () {
    try {
      if (localStorage.getItem("oros-today-sync")) return;
      localStorage.setItem("oros-today-sync", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["sync"], ["usage", "ai", "cash"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 31: Tax days joins a saved layout once, after
  // Unbilled time.
  (function () {
    try {
      if (localStorage.getItem("oros-today-tax")) return;
      localStorage.setItem("oros-today-tax", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["tax"], ["bill", "owed", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας BR-TODAY-75: Shop sales per day joins a saved layout once,
  // after Revenue by week.
  (function () {
    try {
      if (localStorage.getItem("oros-today-daily")) return;
      localStorage.setItem("oros-today-daily", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["daily"], ["week", "titles", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 16: Runs out soon joins a saved layout once, after
  // Pre-orders.
  (function () {
    try {
      if (localStorage.getItem("oros-today-runout")) return;
      localStorage.setItem("oros-today-runout", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["runout"], ["pre", "titles", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 15: Pre-orders join a saved layout once, after the
  // shop's titles.
  (function () {
    try {
      if (localStorage.getItem("oros-today-pre")) return;
      localStorage.setItem("oros-today-pre", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["pre"], ["titles", "owed", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 26: To invoice joins a saved layout once, after
  // Creators' shares (or Owed).
  (function () {
    try {
      if (localStorage.getItem("oros-today-bill")) return;
      localStorage.setItem("oros-today-bill", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["bill"], ["rs", "owed", "flow", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 21: creators' shares join a saved layout once,
  // after Owed.
  (function () {
    try {
      if (localStorage.getItem("oros-today-rs")) return;
      localStorage.setItem("oros-today-rs", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["rs"], ["owed", "flow", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 20: your sites join a saved layout once, after the
  // orders to send.
  (function () {
    try {
      if (localStorage.getItem("oros-today-sites")) return;
      localStorage.setItem("oros-today-sites", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["sites"], ["ship", "soon", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 14: the orders to send join a saved layout once,
  // after Coming up.
  (function () {
    try {
      if (localStorage.getItem("oros-today-ship")) return;
      localStorage.setItem("oros-today-ship", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["ship"], ["soon", "today", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 10: orOS use joins a saved layout once, after AI use.
  (function () {
    try {
      if (localStorage.getItem("oros-today-usage")) return;
      localStorage.setItem("oros-today-usage", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["usage"], ["ai", "cash", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 9: the week at a glance joins a saved layout once,
  // after Your day.
  (function () {
    try {
      if (localStorage.getItem("oros-today-glance")) return;
      localStorage.setItem("oros-today-glance", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["glance"], ["agenda", "goals", "focus", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 7: Goals joins a saved layout once, after Focus.
  (function () {
    try {
      if (localStorage.getItem("oros-today-goals")) return;
      localStorage.setItem("oros-today-goals", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["goals"], ["focus", "btns", "quick", "kpi", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας proposal 6: the four new charts join a saved layout once.
  (function () {
    try {
      if (localStorage.getItem("oros-today-charts2")) return;
      localStorage.setItem("oros-today-charts2", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["cats", "plan", "clients", "week"], ["flow", "owed", "titles", "kpi", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  // Πίνακας W27: the charts join a saved layout once on this device.
  (function () {
    try {
      if (localStorage.getItem("oros-today-charts")) return;
      localStorage.setItem("oros-today-charts", "1");
      if (localStorage.getItem(LAYOUT_KEY)) {
        layout = L.withNew(layout, ["flow", "owed", "titles"], ["kpi", "attn", "top"]);
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  })();
  function setLayout(next) {
    beforeTidy = null;                               // P3: Undo only right after «Τακτοποίηση»
    layout = L.norm(next);
    try {
      if (L.isDefault(layout)) localStorage.removeItem(LAYOUT_KEY);
      else localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch (e) {}
  }
  var editing = false;

  // Tabs (Πίνακας W22, BR-TODAY-37): which lens is open, this device only.
  var TAB_KEY = "oros-today-tab";
  // Πίνακας proposal 13 (BR-TODAY-68): your own tabs, this device only.
  var OWN_KEY = "oros-today-tabs";
  var own = (function () { try { return L.normOwn(JSON.parse(localStorage.getItem(OWN_KEY) || "null")); } catch (e) { return L.normOwn(null); } })();
  function setOwn(o) {
    own = L.normOwn(o);
    try { if (own.tabs.length) localStorage.setItem(OWN_KEY, JSON.stringify(own)); else localStorage.removeItem(OWN_KEY); } catch (e) {}
    if (L.isOwnTab(tab) && !L.ownTab(own, tab)) setTab("all");
  }
  function tabOf(id) { return L.isOwnTab(id) && L.ownTab(own, id) ? id : L.normTab(id); }
  var tab = (function () { try { return tabOf(localStorage.getItem(TAB_KEY)); } catch (e) { return "all"; } })();
  function setTab(id) {
    tab = tabOf(id);
    try { if (tab === "all") localStorage.removeItem(TAB_KEY); else localStorage.setItem(TAB_KEY, tab); } catch (e) {}
  }
  // Simple view (Πίνακας W23, BR-TODAY-38): on for a device that opens
  // the Dashboard for the first time (none of its keys yet), off for
  // everyone who already uses it; Settings switches it.
  var SIMPLE_KEY = "oros-today-simple";
  // First run (Πίνακας W25, BR-TODAY-42): "1" = the three-step card is
  // still to do on this device; "done" afterwards (or skipped).
  var START_KEY = "oros-today-start";
  function startOn() { try { return localStorage.getItem(START_KEY) === "1"; } catch (e) { return false; } }
  function startDone() { try { localStorage.setItem(START_KEY, "done"); } catch (e) {} delete ui.start; saveUi(); }
  var SIMPLE_IDS = ["cmd", "attn", "overdue", "today", "soon"];
  var simple = (function () {
    try {
      var v = localStorage.getItem(SIMPLE_KEY);
      if (v === "1" || v === "0") return v === "1";
      // Attention writes its (empty) state as the Dashboard loads, so
      // only a state with something in it counts as use.
      var used = ["oros-today-layout", "oros-today-sets", "oros-today-tab", "oros-today-tips"].some(function (k) { return localStorage.getItem(k) !== null; });
      if (!used) try {
        var a = JSON.parse(localStorage.getItem("oros-today-attn") || "null");
        used = !!a && (a.hide || a.folder || ["s", "mute", "areas"].some(function (k) { return a[k] && Object.keys(a[k]).length; }) || (Array.isArray(a.urls) && a.urls.length));
      } catch (e) {}
      localStorage.setItem(SIMPLE_KEY, used ? "0" : "1");
      if (!used) localStorage.setItem(START_KEY, "1");   // W25: the first-run card
      return !used;
    } catch (e) { return false; }
  })();
  function setSimple(on) {
    simple = !!on;
    try { localStorage.setItem(SIMPLE_KEY, simple ? "1" : "0"); } catch (e) {}
  }
  function isSimple() { return simple && !editing && sets.mode !== "focus"; }
  function lens() { return editing || sets.mode === "focus" ? "all" : tab; }
  // A card in the open tab: an own tab lists its cards; the others as before.
  function inLens(id) { var l = lens(); return L.isOwnTab(l) ? L.ownHas(own, l, id) : L.inTab(id, l); }
  // The lens for the rows inside lists: an own tab filters none.
  function rowLens() { var l = lens(); return L.isOwnTab(l) ? "all" : l; }
  function areaOf(app) {
    var S = window.OrosSignal, m = S && S.APP_AREA;
    return m && typeof app === "string" && Object.prototype.hasOwnProperty.call(m, app) ? m[app] : "";
  }
  function focusTab() {
    setTimeout(function () { var n = document.querySelector('.tabs .tab[aria-selected="true"]'); if (n) n.focus(); }, 0);
  }
  function tabBar() {
    if (editing || sets.mode === "focus" || isSimple()) return null;
    var AT = window.OrosTodayAttn, counts = null;
    try { counts = AT && typeof AT.counts === "function" ? AT.counts(attnCtx()) : null; } catch (e) { counts = null; }
    var bar = el("div", "tabs");
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", t("tab.bar"));
    var ids = L.TAB_IDS.concat(own.tabs.map(function (x) { return x.id; }));
    ids.forEach(function (id, i) {
      var on = id === tab, mine = L.ownTab(own, id);
      var b = el("button", "tab");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      b.appendChild(el("span", "tab-name", mine ? mine.name : t("tab." + id)));
      if (mine) b.className += " own";
      var n = counts && counts[id] ? counts[id] : 0;
      if (n && id !== "all") {
        b.appendChild(el("span", "count", String(n)));
        b.setAttribute("aria-label", t("tab.n", { t: t("tab." + id), n: n }));
      }
      b.addEventListener("click", function () { if (id !== tab) { setTab(id); render(); focusTab(); } });
      b.addEventListener("keydown", function (e) {
        var k = e.key, j = -1;
        if (k === "ArrowRight" || k === "ArrowDown") j = (i + 1) % ids.length;
        else if (k === "ArrowLeft" || k === "ArrowUp") j = (i + ids.length - 1) % ids.length;
        else if (k === "Home") j = 0;
        else if (k === "End") j = ids.length - 1;
        if (j < 0) return;
        e.preventDefault();
        setTab(ids[j]);
        render();
        focusTab();
      });
      bar.appendChild(b);
    });
    return bar;
  }

  // Saved layouts and modes (Πίνακας W2b): this device only.
  var SETS_KEY = "oros-today-sets";
  var sets = (function () {
    try { var raw = localStorage.getItem(SETS_KEY); return L.normSets(raw ? JSON.parse(raw) : null); }
    catch (e) { return L.normSets(null); }
  })();
  function saveSets(next) {
    sets = L.normSets(next);
    try { localStorage.setItem(SETS_KEY, JSON.stringify(sets)); return true; } catch (e) { return false; }
  }
  function modeName(m) { return m ? t("m." + m) : t("m.none"); }
  // The mode the schedule or today's tap asks for comes on: the screen
  // now stays with the old mode, the new mode's screen comes back,
  // and orOS takes the theme set for it.
  function checkMode(quiet) {
    if (editing) return false;
    var want = L.modeAt(sets, new Date());
    if (want === sets.mode) return false;
    var r = L.switchMode(sets, layout, want);
    saveSets(r.sets);
    setLayout(r.layout);
    var th = want && sets.theme[want];
    if (th) {
      try { var p = parentWin(); if (p && p.orosSettings) p.orosSettings.set("theme", th); } catch (e) {}
    }
    if (!quiet) toast(t("m.on", { m: modeName(want) }));
    return true;
  }
  function modeBar() {
    if (editing || !(sets.chips || sets.auto.length)) return null;
    var bar = el("div", "modes det-acts");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", t("m.bar"));
    var tapped = sets.tap && sets.tap.day === L.normSets(L.tap({}, "", new Date())).tap.day;
    function chip(label, pressed, fn) {
      var b = el("button", "det-act mode-chip", label);
      b.type = "button";
      b.setAttribute("aria-pressed", pressed ? "true" : "false");
      b.addEventListener("click", function () { fn(); checkMode(); render(); });
      bar.appendChild(b);
    }
    if (sets.auto.length) chip(t("m.auto"), !tapped, function () { saveSets(L.tap(sets, null, new Date())); });
    chip(t("m.none"), tapped && !sets.mode, function () { saveSets(L.tap(sets, "", new Date())); });
    L.MODES.forEach(function (m) {
      chip(t("m." + m), tapped && sets.mode === m, function () { saveSets(L.tap(sets, m, new Date())); });
    });
    return bar;
  }

  var toastTimer = null;
  function toast(msg) {
    var n = $("toast");
    n.textContent = msg;
    n.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { n.hidden = true; }, 4000);
  }

  // ---------- 2. Drawing ----------
  var last = null, oldDay = "", seq = 0, assist = null;
  // BR-TODAY-95: the cards whose data is read: the board's, and in the
  // Village view also every room's (the Village shows them all).
  function wantIds() {
    var ids = L.ids(layout), S = window.OrosTodaySkin, V = window.OrosTodayVillageSkin;
    if (!S || !V || S.get().view !== "village") return ids;
    Object.keys(V.core.ROOMS).forEach(function (r) { V.core.ROOMS[r].forEach(function (id) { if (ids.indexOf(id) < 0 && L.WIDGETS[id]) ids.push(id); }); });
    return ids;
  }

  function refresh() {
    if (followLang()) return;
    var H = host(), my = ++seq;
    if (!H) { renderNoShell(); return; }
    var D = discHost(), dp = Promise.resolve(null);
    try { if (D) dp = D.state().then(null, function () { return null; }); } catch (e) {}
    Promise.all([H.build(), dp]).then(function (both) {
      var res = both[0];
      if (my !== seq) return;
      disc = both[1];
      last = res;
      assist = assistState(res);
      weekAhead(res);
      cashLoad(res);
      statsLoad(res);
      focusLoad(res);
      glanceLoad(res);
      custLoad(res);
      shipLoad(res, false);
      billLoad(res);
      preLoad(res);
      runoutLoad(res);
      taxLoad(res);
      consignLoad(res);
      mailcliLoad(res);
      newsLoad(res);
      pubplanLoad(res);
      recentLoad(res);
      benchLoad(res);   // BENCH-1
      renewLoad(res);
      reportLoad(res);
      aiLoad(res);
      if (window.OrosTodayVillage) window.OrosTodayVillage.load(villageCtx(), wantIds(), false);   // BR-TODAY-88
      if (window.OrosTodayOffice) window.OrosTodayOffice.load(villageCtx(), wantIds(), false);   // BR-TODAY-91
      $("brief-btn").hidden = !canBrief();
      if (window.OrosTodayAttn && wantIds().indexOf("feeds") + wantIds().indexOf("attn") > -2) {
        window.OrosTodayAttn.refreshFeeds(false, function () { if (last && !document.querySelector(".w.dragging")) render(); });
        window.OrosTodayAttn.refreshUrls(false, function () { if (last && !document.querySelector(".w.dragging")) render(); });
      }
      if (window.OrosTodayExt && !document.hidden) window.OrosTodayExt.ask(false);   // Πίνακας W3: a read 5+ minutes old

      if (document.querySelector(".w.dragging")) return;     // the drop renders
      render();
    }, function () {});
  }

  function renderNoShell() {
    var main = $("main");
    main.textContent = "";
    main.appendChild(el("div", "empty", t("noShell")));
    $("set-btn").disabled = true;
    $("refresh-btn").disabled = true;
    $("edit-btn").disabled = true;
  }

  function appInfo(id) {
    var list = last ? last.apps : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: id, name: id, sensitive: false };
  }
  function iconFor(id) {
    var E = env(), s = "";
    try { s = E ? E.icon(id) : ""; } catch (e) {}
    var n = el("span", "ico");
    n.innerHTML = s || SVG.dot;          // the shell's own static icon, never data
    return n;
  }

  // " · Good evening, <name>" when Settings › Appearance › Your name is
  // set (ME v1, the shell's orosMe), else "". Never in the briefing.
  function hello() {
    var name = "";
    try {
      var P = parentWin();
      if (P && P.orosMe && typeof P.orosMe.name === "function") name = String(P.orosMe.name() || "");
    } catch (e) { name = ""; }
    if (!name) return "";
    var h = new Date().getHours();
    var k = h >= 5 && h < 12 ? "morning" : (h >= 12 && h < 18 ? "afternoon" : "evening");
    return " · " + t("hello." + k, { name: name });
  }

  function render() {
    var res = last, main = $("main");
    if (!res) return;
    var keepScroll = main.scrollTop;
    main.textContent = "";
    $("date").textContent = dateLong(res.today) + hello();
    var H = host(), set = H ? H.settings() : null;
    if (oldDay && oldDay !== res.today) {
      main.appendChild(el("div", "note", t("oldNote", { d: dateLong(oldDay) })));
    }
    if (set && !set.on.v) main.appendChild(el("div", "note", t("off")));
    var hl = !editing && sets.mode !== "focus" ? headline(res) : null;
    if (hl) main.appendChild(hl);
    var sc = !editing && startOn() ? startCard(res) : null;
    if (sc) main.appendChild(sc);
    // The first-run card stands alone: no Continue or suggestion beside it.
    var cc = sc ? null : contCard();
    if (cc) main.appendChild(cc);
    var dc = sc ? null : discCard();
    if (dc) main.appendChild(dc);
    var mb = modeBar();
    if (mb) main.appendChild(mb);
    var tb = tabBar();
    if (tb) main.appendChild(tb);
    document.body.classList.toggle("has-tabs", !!tb);
    if (!editing && sets.mode === "focus") main.appendChild(el("div", "note", t("m.focusNote")));
    var on = L.ids(layout);
    var parts = L.partsInTab(L.distribute(res.groups, on), rowLens(), areaOf);
    // "Nothing for today": nothing late or due today in any widget.
    var due = 0, soon = 0;
    on.forEach(function (id) {
      (parts[id] || []).forEach(function (p) { if (p.late || p.today) due += p.rows.length; else if (p.day) soon += p.rows.length; });
    });
    var emptyAt = on.indexOf("today") >= 0 ? "today" : on.indexOf("overdue") >= 0 ? "overdue" : "";
    parts = withoutCovered(parts, on);
    // The evening card (tomorrow) follows the command bar, Needs you and
    // the number row (item 8: the command bar always comes first).
    var ev = editing ? null : eveningCard(res);
    var cols = el("div", editing ? "editing" : "");
    cols.id = "cols";
    // Groups and windows (Πίνακας W2a): a group's heading stands
    // before its widgets; a minimised group shows the heading only.
    var k = 0;
    function put(node, gid, it) {
      if (!node) return;
      node.setAttribute("data-i", String(k++));
      if (gid) node.setAttribute("data-gm", gid);
      if (it && it.h && !editing) { node.setAttribute("data-h", it.h); node.classList.add("h-fixed"); }
      cols.appendChild(node);
    }
    var at = 0, shown = 0, empties = [];
    // W15: outside Customise the command bar, then «Προσοχή» and (W26)
    // the number row (each on its own, not in a group) come first under
    // the title (stable sort).
    L.blocks(layout).sort(function (a, b) { return editing ? 0 : cmdFirst(b) - cmdFirst(a); }).forEach(function (b) {
      if (ev && !cmdFirst(b)) { put(ev); ev = null; }
      var list = b.item ? [b.item] : b.items;
      if (b.group) put(editing ? groupEdit(b.group, b.items.length) : groupHead(b.group, b.items.length), b.group.id);
      list.forEach(function (it) {
        var i = at++;
        if (editing) { put(editCard(it, i)); return; }
        if (b.group && b.group.min) return;
        if (!inLens(it.id)) return;
        if (isSimple() && SIMPLE_IDS.indexOf(it.id) < 0) return;
        var node = widget(it, parts, res, !due && emptyAt === it.id && lens() === "all", soon);
        if (node && it.id !== "cmd" && it.id !== "ask") shown++;
        // Πίνακας item 16 (BR-TODAY-50): a card with nothing in it folds
        // to its title and one dim line, after the cards that have
        // something (a group keeps its own order).
        if (node && !b.group && EMPTY_OK.indexOf(it.id) < 0 && node.querySelector(".w-none")) {
          node.classList.add("is-empty");
          empties.push([node, it]);
          return;
        }
        put(win(node, it), b.group ? b.group.id : "", it);
      });
    });
    if (ev) put(ev);
    // P1: an empty card opened on this page comes back as a card; the
    // rest are one «Ήσυχα» line at the end.
    var quiet = [];
    empties.forEach(function (x) {
      if (ui.openEmpty && ui.openEmpty[x[1].id]) put(win(x[0], x[1]), "", x[1]);
      else quiet.push(x);
    });
    if (quiet.length) put(quietStrip(quiet));
    if (!layout.items.length) cols.appendChild(el("div", "empty wide", t("noWidgets")));
    var tbtn = $("tidy-btn");
    if (tbtn) tbtn.hidden = editing || !MID || !MID.matches || isSimple() || layout.items.length < 2;
    var tb2 = tidyBar(), gn = gapNote();
    if (tb2) main.appendChild(tb2);
    if (gn) main.appendChild(gn);
    main.appendChild(cols);
    // flow() keeps only the widgets in #cols, so this line goes after it.
    if (layout.items.length && !editing && lens() !== "all" && !shown) main.appendChild(el("div", "empty tab-empty", L.isOwnTab(lens()) ? t("ot.empty") : t("tab.empty")));
    if (isSimple()) {
      var more = el("div", "simple-more");
      var mb2 = el("button", "txt-btn", t("sv.more"));
      mb2.type = "button";
      mb2.addEventListener("click", function () { setSimple(false); render(); toast(t("sv.off")); });
      more.appendChild(mb2);
      main.appendChild(more);
    }
    if (editing) main.appendChild(addPanel());
    paintClocks();
    flow();
    main.scrollTop = keepScroll;
    // BR-TODAY-95: the Village view draws the same cards again
    if (window.OrosTodaySkin && typeof window.OrosTodaySkin.redraw === "function") window.OrosTodaySkin.redraw();
  }

  // ---------- BR-TODAY-95: the cards for the Village view ----------
  // The Village (today/vskin.js) is another look of this board: it asks
  // for the same cards by id, drawn by the same code from the same data,
  // so every feature exists once. Nothing here is the Village's own.
  // HM-FILT: keep(row) (the Village house's own rules) leaves rows out
  // of the line groups those cards are drawn from; nothing is changed.
  function keepGroups(g, keep) {
    var o = {};
    function ok(r) { try { return keep(r) !== false; } catch (e) { return true; } }
    Object.keys(g || {}).forEach(function (k) {
      var v = g[k];
      if (!Array.isArray(v)) { o[k] = v; return; }
      o[k] = v.map(function (x) {
        return x && Array.isArray(x.rows) ? { day: x.day, rows: x.rows.filter(ok) } : x;
      }).filter(function (x) { return !(x && Array.isArray(x.rows)) || x.rows.length; });
      o[k] = o[k].filter(function (x) { return !x || Array.isArray(x.rows) || typeof x.title !== "string" || ok(x); });
    });
    return o;
  }
  function skinCards(ids, keep) {
    var res = last, out = {};
    if (!res || !Array.isArray(ids)) return out;
    ids = ids.filter(function (id) { return typeof id === "string" && L.WIDGETS[id]; });
    if (typeof keep === "function") res = Object.assign({}, res, { groups: keepGroups(res.groups, keep) });
    var parts = L.partsInTab(L.distribute(res.groups, ids), "all", areaOf);
    ids.forEach(function (id) {
      var W = L.WIDGETS[id], it = { id: id, size: W.sizes.indexOf("L") >= 0 ? "L" : W.def };
      try {
        var n = widget(it, parts, res, false, 0);
        if (n) out[id] = win(n, it);
      } catch (e) {}
    });
    return out;
  }
  // The day's late and due lines, for the Village's «life in the village» strip.
  function skinDay() {
    var res = last, out = [];
    if (!res || !res.groups) return out;
    [["overdue", true], ["today", false]].forEach(function (p) {
      (res.groups[p[0]] || []).forEach(function (r) {
        if (!r || typeof r.title !== "string" || out.length >= 12) return;
        var info = appInfo(r.app);
        if (info.sensitive) return;
        out.push({ app: String(r.app || ""), text: r.title, sub: info.name + (r.time ? " · " + r.time : ""), late: p[1], when: r.time || "",
                   open: function () { var H = host(); if (H) H.open(r.app, r.target); } });
      });
    });
    return out;
  }
  window.OrosTodayCards = { cards: skinCards, day: skinDay, reload: function () { refresh(); }, today: function () { return last ? last.today : ""; },
    nowCount: function () { var A = window.OrosTodayAttn; try { return last && A && typeof A.nowCount === "function" ? A.nowCount(attnCtx()) : 0; } catch (e) { return 0; } } };

  // ---------- Πίνακας 11 + 14: Needs you is the one place ----------
  // When «Χρειάζονται εσένα» is on the board (and in this tab), the
  // tasks it holds leave Overdue, Today and Coming up; events, habits and
  // what it does not hold stay. Customise shows everything.
  var DEDUPE_IDS = ["overdue", "today", "soon", "todos"];
  // Cards that stay where they are even when empty (the empty day line
  // lives in Today; the command bar and Needs you lead the board).
  var EMPTY_OK = ["cmd", "attn", "today"];
  var covNow = null;                       // this render's covered tasks, or null
  function uncovered(rows) {
    if (!covNow) return rows;
    return rows.filter(function (r) {
      if (r.kind !== "task") return true;
      var rid = String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60);
      return !covNow[r.app + ":" + rid];
    });
  }
  function withoutCovered(parts, on) {
    var A = window.OrosTodayAttn;
    covNow = null;
    if (editing || on.indexOf("attn") < 0 || !inLens("attn") || !A || typeof A.covered !== "function") return parts;
    covNow = A.covered(attnCtx());
    var out = {};
    Object.keys(parts).forEach(function (id) {
      if (DEDUPE_IDS.indexOf(id) < 0) { out[id] = parts[id]; return; }
      out[id] = (parts[id] || []).map(function (p) {
        var rows = uncovered(p.rows);
        var q = {};
        Object.keys(p).forEach(function (k) { q[k] = p[k]; });
        q.rows = rows;
        return q;
      }).filter(function (p) { return p.rows.length; });
    });
    return out;
  }

  // ---------- Πίνακας W20: the day in one sentence ----------
  // «Τώρα σε χρειάζονται 3, 2 εκπρόθεσμα, χαμηλότερο ταμείο 120 € την
  // Πέμπτη.» From Needs you (Now), the overdue tasks and, when the cash
  // forecast is on the board, its lowest day.
  function headline(res) {
    var A = window.OrosTodayAttn, bits = [];
    var now = A && typeof A.nowCount === "function" ? A.nowCount(attnCtx()) : 0;
    var late = 0;
    ((res.groups && res.groups.overdue) || []).forEach(function (g) { late += g.rows ? g.rows.length : 1; });
    bits.push(now === 1 ? t("hl.now1") : now ? t("hl.nowN", { n: now }) : t("hl.now0"));
    if (late) bits.push(late === 1 ? t("hl.late1") : t("hl.lateN", { n: late }));
    var f = cashRes && cashRes.today === res.today ? cashRes.v : null;
    if (f && f.known && f.low && f.low.a < f.start) bits.push(t("hl.low", { a: cashMoney(f.low.a, f.cur), d: dayName(f.low.d, res.today) }));
    var p = el("p", "headline" + (now ? " has-now" : ""), bits.join(", ") + ".");
    p.setAttribute("role", "status");
    return p;
  }

  // ---------- Πίνακας W25: first run in three steps ----------
  function startCard(res) {
    var step = ui.start === 2 || ui.start === 3 ? ui.start : 1;
    var box = el("section", "start-card");
    box.setAttribute("aria-label", t("st.title"));
    var head = el("div", "start-head");
    head.appendChild(el("span", "start-kicker", t("st.step", { n: step })));
    head.appendChild(el("h2", "start-q", t("st.q" + step)));
    box.appendChild(head);
    function go(n) { ui.start = n; saveUi(); render(); setTimeout(function () { var q = document.querySelector(".start-card .start-q"); if (q) { q.tabIndex = -1; q.focus(); } }, 0); }
    var row = el("div", "start-body");
    if (step === 1) {
      row.appendChild(el("p", "hint", t("st.h1")));
      var chips = el("div", "det-acts");
      var cur = L.profileOf(layout);
      L.PROFILE_ORDER.forEach(function (name) {
        var b = el("button", "det-act prof-btn", t("p." + name));
        b.type = "button";
        b.setAttribute("aria-pressed", cur === name ? "true" : "false");
        b.addEventListener("click", function () { setLayout(L.profile(name)); go(2); });
        chips.appendChild(b);
      });
      row.appendChild(chips);
    } else if (step === 2) {
      row.appendChild(el("p", "hint", t("st.h2")));
      var H = host(), list = el("div", "start-apps");
      (res.apps || []).filter(function (a) { return !a.sensitive; }).forEach(function (a) {
        var lab = el("label", "start-app");
        var c = el("input");
        c.type = "checkbox";
        c.checked = a.on !== false;
        c.addEventListener("change", function () { if (H && !H.setSetting("app", c.checked, a.id)) toast(t("s.fail")); });
        lab.appendChild(c);
        lab.appendChild(document.createTextNode(" " + a.name));
        list.appendChild(lab);
      });
      if (!list.childNodes.length) list.appendChild(el("p", "hint", t("s.none")));
      row.appendChild(list);
    } else {
      row.appendChild(el("p", "hint", t("st.h3")));
      var opts = el("div", "det-acts");
      [["simple", true], ["full", false]].forEach(function (o) {
        var b = el("button", "det-act", t("st." + o[0]));
        b.type = "button";
        b.setAttribute("aria-pressed", simple === o[1] ? "true" : "false");
        b.addEventListener("click", function () { setSimple(o[1]); render(); });
        opts.appendChild(b);
      });
      row.appendChild(opts);
    }
    box.appendChild(row);
    var foot = el("div", "start-foot");
    var skip = el("button", "txt-btn quiet", t("st.skip"));
    skip.type = "button";
    skip.addEventListener("click", function () { startDone(); render(); });
    foot.appendChild(skip);
    var sp = el("span", "attn-sp");
    foot.appendChild(sp);
    if (step > 1) {
      var back = el("button", "txt-btn", t("st.back"));
      back.type = "button";
      back.addEventListener("click", function () { go(step - 1); });
      foot.appendChild(back);
    }
    var next = el("button", "txt-btn primary", step === 3 ? t("st.done") : t("st.next"));
    next.type = "button";
    next.addEventListener("click", function () {
      if (step < 3) { go(step + 1); return; }
      startDone();
      refresh();
      toast(t("st.ready"));
    });
    foot.appendChild(next);
    box.appendChild(foot);
    return box;
  }

  function cmdFirst(b) {
    var id = b.item ? b.item.id : "";
    return id === "cmd" ? 3 : id === "attn" ? 2 : id === "kpi" ? 1 : 0;
  }

  // A board without holes (Πίνακας no-gaps, BR-TODAY-54, Chris
  // 2026-12-21 «Να είναι solid ο πίνακας, χωρίς κενά»). From 600 px the
  // cards are measured at their width, then placed by layout.js pack on
  // a grid of ROW-pixel rows: dense (short cards fill the hole beside a
  // tall one), each row filled to 12 columns, each card stretched down
  // to its neighbours. A group stays together. Phones keep the plain
  // single column. The move is animated (FLIP, 180 ms, not with reduced
  // motion); Customise shows the plain list in the person's order.
  var WIDE = window.matchMedia ? window.matchMedia("(min-width: 900px)") : null;
  var MID = window.matchMedia ? window.matchMedia("(min-width: 600px)") : null;
  var GAP = 12, ROW = 4;
  var SPANS = { S: 3, M: 6, L: 9, F: 12 }, SPANS_MID = { S: 6, M: 6, L: 12, F: 12 };
  var lastRects = {}, packInfo = { gaps: 0, near: [] }, packAgain = 0;
  function spanOfSize(size) { return ((WIDE && WIDE.matches) ? SPANS : SPANS_MID)[size] || 12; }
  function spanOf(n) {
    if (n.classList.contains("w-grp") || n.classList.contains("w-quiet") || !n.classList.contains("w")) return 12;
    var m = /(?:^|\s)size-([SMLF])(?:\s|$)/.exec(n.className);
    return m ? spanOfSize(m[1]) : 12;
  }
  function keyOf(n) {
    var id = n.getAttribute("data-id"), g = n.getAttribute("data-g");
    return id ? "w:" + id : g ? "g:" + g : n.classList.contains("w-quiet") ? "quiet" : "";
  }
  function reduced() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }
  function flow() {
    var cols = $("cols");
    if (!cols || editing) return;
    var nodes = [].slice.call(cols.querySelectorAll(".w[data-i]"));
    nodes.sort(function (a, b) { return +a.getAttribute("data-i") - +b.getAttribute("data-i"); });
    if (!nodes.length) return;
    cols.classList.remove("packed");
    cols.textContent = "";
    nodes.forEach(function (n) { n.style.gridColumn = ""; n.style.gridRow = ""; cols.appendChild(n); });
    if (!MID || !MID.matches || cols.clientWidth < 560) { lastRects = {}; packInfo = { gaps: 0, near: [] }; return; }
    // 1. measure each card at its own width
    var cards = nodes.map(function (n) {
      var w = spanOf(n);
      n.style.gridColumn = "span " + w;
      return { n: n, w: w };
    });
    cards.forEach(function (c) {
      var fix = c.n.getAttribute("data-h"), px = fix && L.HEIGHT_PX[fix] ? L.HEIGHT_PX[fix] : c.n.offsetHeight;
      c.h = Math.ceil((px + GAP) / ROW);
      c.seg = c.n.getAttribute("data-gm") || (c.n.getAttribute("data-g") || "");
    });
    // 2. place
    var res = L.pack(cards.map(function (c) { return { w: c.w, h: c.h, seg: c.seg }; }), 12);
    cols.classList.add("packed");
    res.places.forEach(function (p, i) {
      var n = cards[i].n;
      n.style.gridColumn = (p.x + 1) + " / span " + p.w;
      n.style.gridRow = (p.y + 1) + " / span " + p.h;
    });
    packInfo = { gaps: res.gaps, near: (res.near || []).map(function (i) { return cards[i].n.getAttribute("data-id"); }).filter(Boolean) };
    // 3. animate from where each card was
    var now = {}, anim = !reduced() && typeof nodes[0].animate === "function";
    nodes.forEach(function (n) {
      var k = keyOf(n);
      if (!k) return;
      var r = { x: n.offsetLeft, y: n.offsetTop };
      now[k] = r;
      var o = lastRects[k];
      if (anim && o && (Math.abs(o.x - r.x) > 1 || Math.abs(o.y - r.y) > 1)) {
        try { n.animate([{ transform: "translate(" + (o.x - r.x) + "px," + (o.y - r.y) + "px)" }, { transform: "none" }], { duration: 180, easing: "ease-out" }); } catch (e) {}
      }
    });
    lastRects = now;
    // 4. a card whose content grew after it was measured: once more
    var over = nodes.some(function (n) { return !n.getAttribute("data-h") && n.scrollHeight > n.clientHeight + 2; });
    if (over && packAgain < 2) { packAgain++; requestAnimationFrame(flow); } else packAgain = 0;
  }

  if (WIDE) {
    if (WIDE.addEventListener) WIDE.addEventListener("change", flow);
    else if (WIDE.addListener) WIDE.addListener(flow);
  }
  var flowTimer = null;
  window.addEventListener("resize", function () { clearTimeout(flowTimer); flowTimer = setTimeout(flow, 120); });

  // P3 «Τακτοποίηση»: one tap puts the cards in the order that fills
  // every row (layout.js tidy); one Undo brings the order back.
  var beforeTidy = null;
  function tidyNow() {
    var widths = {};
    L.norm(layout).items.forEach(function (x) { widths[x.id] = spanOfSize(x.size); });
    var next = L.tidy(layout, widths, 12);
    if (JSON.stringify(next.items) === JSON.stringify(L.norm(layout).items)) { toast(t("td.same")); return; }
    var prev = L.norm(layout);
    setLayout(next);
    beforeTidy = prev;
    render();
    say(t("td.done"));
  }
  function tidyBar() {
    if (!beforeTidy || editing) return null;
    var bar = el("div", "tidy-bar");
    bar.appendChild(el("span", "", t("td.done")));
    var u = el("button", "txt-btn", t("td.undo"));
    u.type = "button";
    u.addEventListener("click", function () { setLayout(beforeTidy); render(); say(t("td.undone")); });
    bar.appendChild(u);
    return bar;
  }
  // P4: Customise names the cards beside a hole the last board had.
  function gapNote() {
    if (!editing || !MID || !MID.matches) return null;
    var p = el("p", "gap-note" + (packInfo.gaps ? " has-gaps" : ""));
    if (!packInfo.gaps) { p.textContent = t("td.solid"); return p; }
    var names = packInfo.near.map(function (id) { var it = L.norm(layout).items.filter(function (x) { return x.id === id; })[0]; return it ? shownName(it) : ""; }).filter(Boolean);
    p.textContent = names.length ? t("td.gapsBy", { w: names.join(", ") }) : t("td.gaps");
    var b = el("button", "txt-btn", t("td.btn"));
    b.type = "button";
    b.addEventListener("click", function () { setEditing(false); tidyNow(); });
    p.appendChild(b);
    return p;
  }
  // P1: the cards with nothing in them now are one line, «Ήσυχα: …»;
  // a tap opens that card for this page.
  function quietStrip(list) {
    var box = el("section", "w w-quiet size-F");
    box.appendChild(el("span", "q-title", t("q.title")));
    var ul = el("span", "q-list");
    list.forEach(function (x) {
      var b = el("button", "q-item", shownName(x[1]));
      b.type = "button";
      b.setAttribute("aria-label", t("q.open", { w: shownName(x[1]) }));
      b.addEventListener("click", function () { ui.openEmpty = ui.openEmpty || {}; ui.openEmpty[x[1].id] = true; render(); focusLater(x[1].id, "group-head"); });
      ul.appendChild(b);
    });
    box.appendChild(ul);
    return box;
  }

  function shellOf(it) {
    var w = L.spec(it.id);
    var box = el("section", "w " + (w.ext ? "w-ext" : "w-" + it.id) + " kind-" + w.kind + " size-" + it.size);
    box.setAttribute("data-id", it.id);
    return box;
  }
  // Parts → groups: a widget with several parts names each one (late,
  // today, a day); a single late or today part needs no name.
  function headParts(list) {
    var many = list.length > 1;
    return list.map(function (p) {
      var head = p.day ? dayName(p.day, last.today) : (many && p.late ? t("overdue") : (many && p.today ? t("today") : ""));
      return { head: head, rows: p.rows, more: p.more, late: !!p.late };
    });
  }
  function widget(it, parts, res, showEmpty, soonN) {
    var id = it.id, list = parts[id] || [];
    if (id === "top") return list.length ? topLines(list[0].rows, it) : null;
    if (id === "tips") return sets.mode === "focus" ? null : tipsWidget(it, res);
    if (id === "agenda") return agendaWidget(it, res);
    if (id === "clock") return clockTile(it);
    if (id === "ask") return askWidget(it, res);
    if (id === "cmd") return cmdWidget(it);
    if (id === "quick") return quickWidget(it);
    if (id === "btns") return btnsWidget(it);
    if (id === "focus") return focusWidget(it, res);
    if (id === "goals") return goalsWidget(it, res);
    if (id === "glance") return glanceWidget(it, res);
    if (L.isCust(id)) return custWidget(it, res);
    if (id === "usage") return usageWidget(it, res);
    if (id === "ship") return shipWidget(it, res);
    if (id === "sites") return sitesWidget(it, res);
    if (id === "rs") return rsWidget(it, res);
    if (id === "bill") return billWidget(it, res);
    if (id === "pre") return preWidget(it, res);
    if (id === "runout") return runoutWidget(it, res);
    if (id === "cash") return cashWidget(it, res);
    if (id === "ai") return aiWidget(it, res);
    if (id === "kpi") return kpiWidget(it, res);
    if (id === "flow") return flowWidget(it, res);
    if (id === "owed") return owedWidget(it, res);
    if (id === "titles") return titlesWidget(it, res);
    if (id === "cats") return catsWidget(it, res);
    if (id === "plan") return planWidget(it, res);
    if (id === "clients") return clientsWidget(it, res);
    if (id === "week") return weekWidget(it, res);
    if (id === "daily") return dailyWidget(it, res);
    if (id === "tax") return taxWidget(it, res);
    if (id === "sync") return syncWidget(it);
    if (id === "gatechg") return gatechgWidget(it);
    if (id === "autos") return autosWidget(it);     // BR-TODAY-90
    if (id === "notifs") return notifsWidget(it);   // BR-TODAY-90
    if (id === "returns") return returnsWidget(it, res);
    if (id === "coupons") return couponsWidget(it, res);
    if (id === "carts") return cartsWidget(it, res);
    if (id === "consign") return consignWidget(it);
    if (id === "mailcli") return mailcliWidget(it);
    if (id === "news") return newsWidget(it);
    if (id === "pubplan") return pubplanWidget(it);
    if (id === "recent") return recentWidget(it);
    if (id === "bench") return benchWidget(it);   // BENCH-1
    if (id === "renew") return renewWidget(it);
    if (id === "report") return reportWidget(it);
    if (L.VILLAGE.indexOf(id) >= 0) return window.OrosTodayVillage ? window.OrosTodayVillage.widget(id, it, villageCtx()) : null;   // BR-TODAY-88
    if (L.OFFICE.indexOf(id) >= 0) return window.OrosTodayOffice ? window.OrosTodayOffice.widget(id, it, villageCtx()) : null;   // BR-TODAY-91
    if (L.isExt(id)) return window.OrosTodayExt ? window.OrosTodayExt.widget(it, attnCtx()) : null;   // Πίνακας W3 (today/ext.js)
    if (id === "attn" || id === "feeds") {          // Πίνακας W1a (today/attn.js)
      var AT = window.OrosTodayAttn;
      if (!AT) return null;
      return id === "attn" ? AT.widget(it, attnCtx()) : AT.feedsWidget(it, attnCtx());
    }
    if (id === "weather" || id === "water" || id === "together") return appTile(it, list.length ? list[0].rows : []);
    if (id === "overdue" || id === "today") {
      if (!list.length) {
        if (!showEmpty) return null;
        var e = shellOf(it);
        e.className += " empty-w";
        var box = el("div", "empty");
        box.appendChild(el("strong", "", t("empty")));
        box.appendChild(document.createTextNode(soonN ? t("emptyNext") : t("emptySoon")));
        e.appendChild(box);
        return e;
      }
      return group(it, t(id === "overdue" ? "overdue" : "today"), headParts(list), id === "overdue" ? "late" : "", res.today);
    }
    if (id === "soon") {
      var wl = lens() === "all" ? weekLine() : "";
      if (!list.length && !wl) return null;
      var sg = group(it, t("soon"), headParts(list), "", res.today);
      if (wl) sg.appendChild(el("div", "more week", wl));
      return sg;
    }
    // habits, events, todos: the card stays even when it has nothing
    return group(it, t("w." + id), headParts(list), "", res.today, t("none." + id));
  }

  // What today/attn.js draws with (Πίνακας W1a).
  function checkRow(label, hint, value, onChange) {
    var row = el("div", "set-row");
    var lab = el("label");
    var box = el("input");
    box.type = "checkbox";
    box.checked = !!value;
    var uid = "c" + Math.random().toString(36).slice(2, 8);
    box.id = uid;
    lab.htmlFor = uid;
    lab.appendChild(document.createTextNode(label));
    if (hint) lab.appendChild(el("span", "hint", hint));
    box.addEventListener("change", function () { onChange(box.checked); });
    row.appendChild(lab);
    row.appendChild(box);
    return row;
  }
  function attnCtx() {
    return { t: t, el: el, shellOf: shellOf, iconFor: iconFor, host: host, toast: toast, locale: loc,
             check: checkRow, res: last, focus: sets.mode === "focus", tab: rowLens(), inTab: L.areaInTab, max: isSimple() ? 5 : 0,
             showAll: function () { setSimple(false); if (last) render(); },
             openSources: function () { setPane = "src"; settingsDialog(); }, render: function () { if (last && !document.querySelector(".w.dragging")) render(); } };
  }

  // Πίνακας Λ5–Λ28 (BR-TODAY-88): the Village rows' context.
  function villageCtx() {
    var c = attnCtx();
    c.editing = function () { return editing; };
    c.hidden = cashHidden;                             // BR-TODAY-94: Hide amounts
    return c;
  }

  // Πίνακας items 9 + 12 (BR-TODAY-53): the lines grouped by tab
  // (money, work, shop, home) under small headings when there are two
  // groups or more; name days and world days («Η μέρα») always last.
  function trivia(r) { return r.app === "calendar" && /^(names|obs):/.test(String(r.id || "")); }
  var TOP_ORDER = ["money", "work", "shop", "life"];
  function topSection(r) {
    if (trivia(r)) return "day";
    var a = areaOf(r.app);
    for (var i = 0; i < TOP_ORDER.length; i++) if (L.areaInTab(a, TOP_ORDER[i])) return TOP_ORDER[i];
    return "work";
  }
  function topLines(rows, it) {
    var box = shellOf(it);
    var by = {}, order = TOP_ORDER.concat(["day"]);
    rows.forEach(function (r) { var k = topSection(r); (by[k] = by[k] || []).push(r); });
    var used = order.filter(function (k) { return by[k]; });
    if (used.length < 2) { box.appendChild(topList(used.length ? by[used[0]] : [])); return box; }
    used.forEach(function (k) {
      box.appendChild(el("div", "day-head top-head", t(k === "day" ? "tg.day" : "tab." + k)));
      box.appendChild(topList(by[k]));
    });
    return box;
  }
  function topList(rows) {
    var top = el("ul", "top");
    rows.forEach(function (r) {
      var li = el("li");
      var b = el("button", "top-open");          // a top line opens its app too
      b.type = "button";
      b.appendChild(iconFor(r.app));
      b.appendChild(el("span", "txt", r.title + (r.text ? " · " + r.text : "")));
      b.addEventListener("click", function () {
        var H = host();
        if (H) H.open(r.app, r.target);
      });
      li.appendChild(b);
      // a top line's first suggested action, as a small button (BR-TODAY-15)
      var a = r.acts && r.acts[0];
      if (a) {
        var ab = el("button", "top-act");
        ab.type = "button";
        ab.textContent = t("act." + a.k);
        ab.setAttribute("aria-label", t("act." + a.k) + ": " + r.title);
        ab.addEventListener("click", function () {
          var H = host();
          if (H && typeof H.act === "function") H.act(a);
        });
        li.appendChild(ab);
      }
      top.appendChild(li);
    });
    return top;
  }

  // ---------- 2a. Tips of the day (T2, BR-TODAY-16) ----------
  // today/tips.js makes them from the rows of several apps and the
  // providers' facts; "Not today" / "Don't show this kind" are this
  // device's choices (localStorage "oros-today-tips", R10). The card
  // is left out when no tip is left to show.
  function tipsState() {
    var T = window.OrosTodayTips;
    if (!T) return null;
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(T.STATE_KEY)); } catch (e) { raw = null; }
    return T.norm(raw, last ? last.today : "");
  }
  function saveTips(st) {
    var T = window.OrosTodayTips;
    try {
      if (!st.hid.length && !st.mute.length) localStorage.removeItem(T.STATE_KEY);
      else localStorage.setItem(T.STATE_KEY, JSON.stringify(st));
    } catch (e) {}
  }
  function tipsOf(res) {
    var T = window.OrosTodayTips;
    if (!T || !res) return [];
    var apps = (res.apps || []).map(function (a) { return a.id; });
    try { apps = env().apps().map(function (a) { return a.id; }); } catch (e) {}
    var A = parentWin() && parentWin().OrosTodayAgg;
    // proposal 8 (BR-TODAY-60): the money the Dashboard already read
    var st = statsOf(res), cf = cashRes && cashRes.today === res.today ? cashRes.v : null, money = null;
    if (st && !st.strict) money = { budget: st.budget || null, invoices: st.invoices || null, cash: cf && cf.known ? cf : null };
    var list = T.make({ groups: res.groups, facts: res.facts || {}, today: res.today, now: Date.now(), lang: LANG, apps: apps,
                        money: money, fmt: function (c, cur) { return cashMoney(c, cur); } });
    // the same cleaning as a row's actions
    if (A && typeof A.cleanAct === "function") list.forEach(function (tp) {
      tp.acts = tp.acts.map(function (a) { return A.cleanAct(a, a.app); }).filter(Boolean);
    });
    return T.visible(list, tipsState(), res.today);
  }
  function tipsWidget(it, res) {
    var list = tipsOf(res);
    if (!list.length) return null;
    var box = shellOf(it);
    box.className += " tips";
    var head = el("div", "tips-head");
    var ic = el("span", "ico");
    ic.innerHTML = SVG.tip;
    head.appendChild(ic);
    head.appendChild(el("span", "", t("w.tips")));
    box.appendChild(head);
    var ul = el("ul", "tips-list");
    list.forEach(function (tp) {
      var li = el("li", "tip");
      li.appendChild(el("p", "tip-text", tp.text));
      var row = el("div", "det-acts");
      tp.acts.forEach(function (a) {
        var b = el("button", "det-act");
        b.type = "button";
        b.textContent = t("act." + a.k);
        b.addEventListener("click", function () {
          var H = host();
          if (H && typeof H.act === "function") H.act(a);
        });
        row.appendChild(b);
      });
      var no = el("button", "det-act quiet");
      no.type = "button";
      no.textContent = t("tp.hide");
      no.addEventListener("click", function () {
        saveTips(window.OrosTodayTips.hide(tipsState(), tp.id, res.today));
        say(t("tp.hidden"));
        render();
      });
      row.appendChild(no);
      var mu = el("button", "det-act quiet");
      mu.type = "button";
      mu.textContent = t("tp.mute");
      mu.addEventListener("click", function () {
        saveTips(window.OrosTodayTips.mute(tipsState(), tp.rule, res.today));
        say(t("tp.muted"));
        render();
      });
      row.appendChild(mu);
      li.appendChild(row);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  // ---------- 2a2. The shape of the day (T3, BR-TODAY-17) ----------
  // "Your day": today's times in order with the free stretches between
  // them (today/dayline.js); a suggestion only, nothing is moved.
  var PLAN_APPS = ["todo", "kanban"], CHIPS_MAX = 3;
  function agendaWidget(it, res) {
    var D = window.OrosTodayDay;
    if (!D) return null;
    var sh = D.shape(res.groups, Date.now());
    // Πίνακας item 15 (BR-TODAY-50): only to-dos and cards (To-Do,
    // Kanban). P6: the first ones are suggested on the free stretches
    // (drawn on the strip and in the list); the rest stay as chips.
    var allT = D.unplaced(res.groups).filter(function (r) { return PLAN_APPS.indexOf(r.app) >= 0; });
    var canPlan = allT.length > 0 && calNew();
    var sug = canPlan && D.suggest ? D.suggest(sh, allT) : [];
    var taken = sug.map(function (x) { return x.row; });
    var todo = allT.filter(function (r) { return taken.indexOf(r) < 0; });
    var box = shellOf(it);
    box.className += " group agenda";
    var head = el("div", "group-head static");
    head.appendChild(el("span", "", t("w.agenda")));
    box.appendChild(head);
    // Πίνακας W8: the day at a glance (08:00–22:00), busy and free.
    if (sh.items.length || sh.gaps.length) box.appendChild(dayStrip(D.strip(sh, Date.now(), sug)));
    // The first CHIPS_MAX on one line, then «+N» for the rest.
    // Tasks with no time, as chips to drag onto a free stretch.
    if (canPlan && sh.gaps.length && todo.length) {
      var chips = el("div", "plan-chips one-line");
      chips.appendChild(el("span", "hint", t("ag.drag")));
      todo.forEach(function (r, i) {
        if (i === CHIPS_MAX && !ui.allChips) {
          var mb = el("button", "plan-chip plan-more", "+" + (todo.length - CHIPS_MAX));
          mb.type = "button";
          mb.setAttribute("aria-label", t("ag.moreN", { n: todo.length - CHIPS_MAX }));
          mb.addEventListener("click", function () { ui.allChips = true; render(); });
          chips.appendChild(mb);
        }
        if (i >= CHIPS_MAX && !ui.allChips) return;
        var c = el("span", "plan-chip", r.title);
        c.draggable = true;
        c.addEventListener("dragstart", function (e) {
          try { e.dataTransfer.setData("text/x-oros-plan", String(allT.indexOf(r))); e.dataTransfer.effectAllowed = "copy"; } catch (x) {}
        });
        chips.appendChild(c);
      });
      box.appendChild(chips);
    }
    var ul = el("ul", "rows");
    var gi = 0, said = false;
    function gapEl(g) {
      var li = el("li", "row gap");
      var tx = el("div", "gap-txt");
      tx.appendChild(el("span", "time", g.from));
      var lab = t("ag.free", { f: g.from, t: g.to, d: dur(g.min) });
      if (!said && sh.fit && g.min >= 60) { lab += " · " + (sh.fit === 1 ? t("ag.fit1") : t("ag.fit", { n: sh.fit })); said = true; }
      tx.appendChild(el("span", "gap-label", lab));
      li.appendChild(tx);
      var sg = sugByGap[gapAt.indexOf(g)];
      if (sg) li.appendChild(suggLine(g, sg, res.today));
      if (canPlan) planGap(li, g, allT, res.today, !!sg);
      return li;
    }
    var gapAt = sh.gaps, sugByGap = {};
    sug.forEach(function (x) { sugByGap[x.gap] = x; });
    sh.items.forEach(function (x) {
      while (gi < sh.gaps.length && sh.gaps[gi].to <= x.from) ul.appendChild(gapEl(sh.gaps[gi++]));
      ul.appendChild(rowEl(x.row, false, res.today));
    });
    while (gi < sh.gaps.length) ul.appendChild(gapEl(sh.gaps[gi++]));
    if (!ul.children.length) ul.appendChild(el("li", "more w-none", t("ag.none")));
    box.appendChild(ul);
    return box;
  }
  // Πίνακας W8 (BR-TODAY-29): a task goes into a free stretch as a
  // Calendar event the person saves in Calendar (the New event window,
  // filled); the task itself stays as it is in its app.
  function calNew() { var p = parentWin(); try { return p && typeof p.__orosOpenCalendarNew === "function" && appInfo("calendar") ? p : null; } catch (e) { return null; } }
  function planIn(g, r, today) {
    var D = window.OrosTodayDay, p = calNew(), s = D && D.slot(g);
    if (!p || !s) return;
    p.__orosOpenCalendarNew({ date: today, start: s.start, end: s.end, title: String(r.title).slice(0, 80),
      note: t("ag.from", { a: appInfo(r.app).name || r.app }).slice(0, 500) });
  }
  // P6: «Πρόταση: task 10:00–10:30» with one tap to plan it there.
  function suggLine(g, x, today) {
    var d = el("div", "sugg");
    d.appendChild(el("span", "sugg-t", t("ag.sugg", { a: x.row.title, f: x.from, t: x.to })));
    var b = el("button", "det-act sugg-go", t("ag.plan"));
    b.type = "button";
    b.setAttribute("aria-label", t("ag.suggAt", { a: x.row.title, f: x.from }));
    b.addEventListener("click", function () { planIn(g, x.row, today); });
    d.appendChild(b);
    return d;
  }
  function planGap(li, g, todo, today, other) {
    var b = el("button", "det-act plan-here", other ? t("ag.other") : t("ag.plan"));
    b.type = "button";
    b.setAttribute("aria-label", t("ag.planAt", { f: g.from }));
    b.setAttribute("aria-expanded", "false");
    var menu = el("div", "plan-menu");
    menu.hidden = true;
    todo.forEach(function (r) {
      var o = el("button", "det-act", r.title);
      o.type = "button";
      o.addEventListener("click", function () { menu.hidden = true; b.setAttribute("aria-expanded", "false"); planIn(g, r, today); });
      menu.appendChild(o);
    });
    b.addEventListener("click", function () {
      menu.hidden = !menu.hidden;
      b.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
    });
    li.appendChild(b);
    li.appendChild(menu);
    li.addEventListener("dragover", function (e) {
      var ty = e.dataTransfer && e.dataTransfer.types;
      if (ty && Array.prototype.indexOf.call(ty, "text/x-oros-plan") >= 0) { e.preventDefault(); li.classList.add("drop"); }
    });
    li.addEventListener("dragleave", function () { li.classList.remove("drop"); });
    li.addEventListener("drop", function (e) {
      li.classList.remove("drop");
      var i = -1;
      try { i = parseInt(e.dataTransfer.getData("text/x-oros-plan"), 10); } catch (x) {}
      if (!(i >= 0 && i < todo.length)) return;
      e.preventDefault();
      planIn(g, todo[i], today);
    });
  }
  function dayStrip(st) {
    var w = el("div", "day-strip");
    w.setAttribute("aria-hidden", "true");          // the list below says the same
    var bar = el("div", "ds-bar");
    st.parts.forEach(function (p) {
      var s = el("span", "ds-" + p.k);
      s.style.left = p.left + "%";
      s.style.width = p.width + "%";
      s.title = (p.title ? p.title + " · " : "") + p.from + "–" + p.to;
      bar.appendChild(s);
    });
    if (st.now !== null) { var n = el("span", "ds-now"); n.style.left = st.now + "%"; bar.appendChild(n); }
    w.appendChild(bar);
    var hrs = el("div", "ds-hours");
    st.hours.forEach(function (h) { var x = el("span", "", h.h); x.style.left = h.left + "%"; hrs.appendChild(x); });
    w.appendChild(hrs);
    return w;
  }
  function dur(m) {
    var h = Math.floor(m / 60), r = m % 60;
    if (!h) return t("ag.m", { m: r });
    return r ? t("ag.hm", { h: h, m: r }) : t("ag.h", { h: h });
  }
  // Evening (T3): from the hour in Settings (default 19:00, off = 0),
  // tomorrow's rows on top, so the next day can be prepared tonight.
  function eveningCard(res) {
    var D = window.OrosTodayDay, H = host(), A = parentWin() && parentWin().OrosTodayAgg;
    if (!D || !H || !A) return null;
    var eve = A.eveOf(H.settings());
    if (!D.evening(Date.now(), eve)) return null;
    var tm = A.addDays(res.today, 1);
    var day = (res.groups.soon || []).filter(function (d) { return d.day === tm; })[0];
    var rows = uncovered(day ? day.rows : []);
    var it = { id: "soon", size: "F" };
    var box = group(it, t("eve.title"), [{ head: "", rows: rows, more: day ? day.more : {} }], "eve", res.today, t("eve.none"));
    box.className = box.className.replace("w-soon", "w-eve");
    // the first thing YOU do tomorrow (a moonrise is not a start)
    // (the sky rows come from Weather since merge 4: ids "sky:…")
    var first = rows.filter(function (r) { return r.time && r.app !== "sky" && !(r.app === "weather" && /^sky:/.test(r.id)); }).map(function (r) { return r.time; }).sort()[0];
    if (first) box.insertBefore(el("div", "more eve-first", t("eve.first", { t: first })), box.children[1] || null);
    return box;
  }
  // The week ahead at a glance (T3): counts per app, under Coming up.
  var weekRes = null, weekSeq = 0;
  function weekAhead(res) {
    var H = host(), my = ++weekSeq;
    if (!H || typeof H.week !== "function") return;
    H.week(7).then(function (list) {
      if (my !== weekSeq) return;
      var was = JSON.stringify(weekRes);
      weekRes = { today: res.today, list: list };
      if (was !== JSON.stringify(weekRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function weekLine() {
    if (!weekRes || !last || weekRes.today !== last.today || !weekRes.list.length) return "";
    return t("wk.line", { l: weekRes.list.slice(0, 6).map(function (x) { return x.name + " " + x.n; }).join(" · ") });
  }

  // Clock: hours and minutes; the wide one adds seconds and the full date.
  function clockTile(it) {
    var box = shellOf(it);
    box.className += " tile";
    box.appendChild(el("div", "tile-label", t("w.clock")));
    var tm = el("div", "clock-time");
    if (it.size === "L" || it.size === "F") tm.setAttribute("data-sec", "1");
    box.appendChild(tm);
    var dt = el("div", "clock-date");
    if (it.size === "L" || it.size === "F") dt.setAttribute("data-long", "1");
    box.appendChild(dt);
    return box;
  }
  var clockTimer = 0;
  function paintClocks() {
    var nodes = document.querySelectorAll(".clock-time");
    if (!nodes.length) { if (clockTimer) { clearInterval(clockTimer); clockTimer = 0; } return; }
    var now = new Date(), lc = loc();
    [].forEach.call(nodes, function (n) {
      var opts = { hour: "2-digit", minute: "2-digit", hour12: false };
      if (n.getAttribute("data-sec")) opts.second = "2-digit";
      var s;
      try { s = now.toLocaleTimeString(lc, opts); } catch (e) { s = now.toTimeString().slice(0, 5); }
      if (n.textContent !== s) n.textContent = s;
    });
    [].forEach.call(document.querySelectorAll(".clock-date"), function (n) {
      var o = n.getAttribute("data-long") ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
                                          : { weekday: "short", day: "numeric", month: "short" };
      var s;
      try { s = now.toLocaleDateString(lc, o); } catch (e) { s = ""; }
      if (n.textContent !== s) n.textContent = s;
    });
    if (!clockTimer) clockTimer = setInterval(paintClocks, 1000);
  }

  // Weather / Water: the app's own top line, larger; a tap opens it.
  function appTile(it, rows) {
    var app = L.WIDGETS[it.id].app;
    var box = shellOf(it);
    box.className += " tile";
    var b = el("button", "tile-open");
    b.type = "button";
    var lab = el("span", "tile-label");
    lab.appendChild(iconFor(app));
    lab.appendChild(document.createTextNode(t("w." + it.id)));
    b.appendChild(lab);
    if (rows.length) {
      rows.forEach(function (r) {
        b.appendChild(el("span", "tile-main", r.title));
        if (r.text) b.appendChild(el("span", "tile-sub", r.text));
      });
    } else {
      b.appendChild(el("span", "tile-sub w-none", t("none." + it.id)));
    }
    b.addEventListener("click", function () {
      var H = host();
      if (!H) return;
      if (rows.length) H.open(rows[0].app, rows[0].target);
      else H.open(app);
    });
    box.appendChild(b);
    // the line's first suggested action (Water: +1 glass), BR-TODAY-15
    var a = rows.length && rows[0].acts && rows[0].acts[0];
    if (a) {
      var ab = el("button", "tile-act");
      ab.type = "button";
      ab.textContent = t("act." + a.k);
      ab.setAttribute("aria-label", t("act." + a.k) + ": " + rows[0].title);
      ab.addEventListener("click", function () {
        var H = host();
        if (H && typeof H.act === "function") H.act(a);
      });
      box.appendChild(ab);
    }
    return box;
  }

  function group(it, title, parts, cls, today, none) {
    var id = it.id;
    var box = shellOf(it);
    box.className += " group" + (cls ? " " + cls : "");
    var n = 0;
    parts.forEach(function (p) { n += p.rows.length; });
    var open = ui[id] !== false;
    var head = el("button", "group-head");
    head.type = "button";
    head.setAttribute("aria-expanded", open ? "true" : "false");
    var chev = el("span", "chev");
    chev.innerHTML = SVG.chev;
    head.appendChild(chev);
    head.appendChild(el("span", "", title));
    head.appendChild(el("span", "count", String(n)));
    box.appendChild(head);
    var body = el("div");
    body.hidden = !open;
    if (!parts.length && none) body.appendChild(el("div", "more w-none", none));
    parts.forEach(function (p) {
      if (p.head) body.appendChild(el("div", "day-head", p.head));
      var ul = el("ul", "rows");
      var fkey = "fold:" + id + ":" + (p.day || (p.late ? "late" : "today"));
      L.fold(p.rows).forEach(function (x) {
        if (x.row) ul.appendChild(rowEl(x.row, p.late, today));
        else foldEl(ul, x.fold, p.late, today, fkey);
      });
      body.appendChild(ul);
      Object.keys(p.more || {}).forEach(function (app) {
        body.appendChild(el("div", "more", t("more", { n: p.more[app], app: appInfo(app).name })));
      });
    });
    box.appendChild(body);
    head.addEventListener("click", function () {
      var o = body.hidden;
      body.hidden = !o;
      head.setAttribute("aria-expanded", o ? "true" : "false");
      ui[id] = o;
      saveUi();
    });
    return box;
  }

  // Many contacts with a name day (wave 49): one row that shows or
  // hides them; open or closed is kept for the session like a group.
  function foldEl(ul, rows, late, today, key) {
    var open = ui[key] === true;
    var li = el("li", "row fold");
    var b = el("button", "open");
    b.type = "button";
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.appendChild(iconFor("calendar"));
    var tx = el("span", "txt");
    tx.appendChild(el("span", "r-title", t("fold", { n: rows.length })));
    var meta = el("span", "r-meta", appInfo("calendar").name + " · " + t(open ? "foldHide" : "foldShow"));
    tx.appendChild(meta);
    b.appendChild(tx);
    var chev = el("span", "chev");
    chev.innerHTML = SVG.chev;
    b.appendChild(chev);
    li.appendChild(b);
    ul.appendChild(li);
    var kids = rows.map(function (r) {
      var n = rowEl(r, late, today);
      n.className += " folded";
      n.hidden = !open;
      ul.appendChild(n);
      return n;
    });
    b.addEventListener("click", function () {
      var o = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", o ? "true" : "false");
      meta.textContent = appInfo("calendar").name + " · " + t(o ? "foldHide" : "foldShow");
      kids.forEach(function (n) { n.hidden = !o; });
      ui[key] = o;
      saveUi();
    });
  }

  function rowEl(r, late, today) {
    var A = parentWin() && parentWin().OrosTodayAgg;
    var info = appInfo(r.app);
    var li = el("li", "row");
    var b = el("button", "open");
    b.type = "button";
    if (r.time) b.appendChild(el("span", "time", r.time));
    b.appendChild(iconFor(r.app));
    var tx = el("span", "txt");
    tx.appendChild(el("span", "r-title", r.title));
    var meta = el("span", "r-meta");
    if (late && r.due && A) {
      var n = A.diff(r.due, today);
      meta.appendChild(el("span", "late", n === 1 ? t("late1") : t("lateN", { n: n })));
      meta.appendChild(document.createTextNode(" · "));
    }
    meta.appendChild(document.createTextNode(info.name + (r.text ? " · " + r.text : "")));
    tx.appendChild(meta);
    b.appendChild(tx);
    b.addEventListener("click", function () {
      var H = host();
      if (H) H.open(r.app, r.target);
    });
    li.appendChild(b);
    if (r.done && r.kind === "task") {
      var dn = el("button", "ask done-btn");
      dn.type = "button";
      dn.innerHTML = SVG.check;
      dn.title = t("done");
      dn.setAttribute("aria-label", t("done") + ": " + r.title);
      dn.addEventListener("click", function () {
        var H = host();
        if (H && typeof H.done === "function") H.done(r.app, r.done);
      });
      li.appendChild(dn);
    }
    if (canAsk(info)) {
      var a = el("button", "ask oros-ai");
      a.type = "button";
      a.innerHTML = SVG.ask;
      a.title = t("ask");
      a.setAttribute("aria-label", t("ask") + ": " + r.title);
      a.addEventListener("click", function () { askAssistant(r, info); });
      li.appendChild(a);
    }
    details(li, r);
    return li;
  }

  // Details and suggested actions (BR-TODAY-15): a row with `more`,
  // `tip` or `acts` gets an (i) button that shows them under the row.
  // The actions only open the app that does the work (host.act);
  // open or closed is kept for the session, per row.
  function hasDetails(r) {
    return !!((r.more && r.more.length) || r.tip || (r.acts && r.acts.length));
  }
  function details(li, r) {
    if (!hasDetails(r)) return;
    var key = "det:" + r.key, open = ui[key] === true;
    var btn = el("button", "ask det-btn");
    btn.type = "button";
    btn.innerHTML = SVG.info;
    btn.title = t("det");
    btn.setAttribute("aria-label", t("detOf", { t: r.title }));
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    // before Done / Ask, right after the row's own button
    li.insertBefore(btn, li.children[1] || null);
    var box = el("div", "det");
    box.id = "det-" + (++detSeq);
    btn.setAttribute("aria-controls", box.id);
    box.hidden = !open;
    if (r.more && r.more.length) {
      var ul = el("ul", "det-more");
      r.more.forEach(function (m) { ul.appendChild(el("li", "", m)); });
      box.appendChild(ul);
    }
    if (r.tip) {
      var tp = el("p", "det-tip");
      var ic = el("span", "ico");
      ic.innerHTML = SVG.tip;
      tp.appendChild(ic);
      var tx = el("span", "", r.tip);
      tx.setAttribute("aria-label", t("tip") + ": " + r.tip);
      tp.appendChild(tx);
      box.appendChild(tp);
    }
    if (r.acts && r.acts.length) {
      var row = el("div", "det-acts");
      r.acts.forEach(function (a) {
        var label = t("act." + a.k);
        var b = el("button", "det-act");
        b.type = "button";
        var ic2 = el("span", "ico");
        var svg = Object.prototype.hasOwnProperty.call(ACT_ICON, a.k) ? SVG[ACT_ICON[a.k]] : SVG.go;
        ic2.innerHTML = svg;                          // the app's own static icons
        b.appendChild(ic2);
        b.appendChild(el("span", "", label));
        b.setAttribute("aria-label", label + ": " + r.title);
        b.addEventListener("click", function () {
          var H = host();
          if (H && typeof H.act === "function") H.act(a);
        });
        row.appendChild(b);
      });
      box.appendChild(row);
    }
    li.appendChild(box);
    btn.addEventListener("click", function () {
      var o = box.hidden;
      box.hidden = !o;
      btn.setAttribute("aria-expanded", o ? "true" : "false");
      if (o) ui[key] = true; else delete ui[key];
      saveUi();
    });
  }
  var detSeq = 0;

  // ---------- 2b. Customise (wave 48) ----------
  function wName(id) { return L.isCust(id) ? t("w.cust") : L.isExt(id) ? (window.OrosTodayExt ? window.OrosTodayExt.name(id, attnCtx()) : id) : t("w." + id); }
  function wDesc(id) { if (L.isCust(id)) return t("d.cust"); var x = L.isExt(id) && window.OrosSignal ? window.OrosSignal.parseExtId(id) : null; return x ? t("x.d", { s: x.producer }) : t("d." + id); }
  function iconButton(cls, svg, label, onClick) {
    var b = el("button", "e-btn " + cls);
    b.type = "button";
    b.innerHTML = svg;                          // the app's own static icon
    b.setAttribute("aria-label", label);
    b.title = label;
    b.addEventListener("click", onClick);
    return b;
  }
  function say(msg) {
    var n = $("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  }
  function focusLater(id, cls) {
    setTimeout(function () {
      var n = document.querySelector('.w[data-id="' + id + '"] .' + cls);
      if (!n || n.disabled) n = document.querySelector('.w[data-id="' + id + '"] .handle');
      if (n) n.focus();
    }, 0);
  }
  // ---------- Windows and groups (Πίνακας W2a) ----------
  function shownName(it) { return it.name || (L.isCust(it.id) && last ? custName(it, last) : wName(it.id)); }
  function groupName(g) {
    var gs = L.groups(layout), n = 1;
    gs.forEach(function (x, i) { if (x.id === g.id) n = i + 1; });
    return g.name || t("g.def", { n: n });
  }
  // A widget as drawn, with the person's name, text size and
  // minimised state.
  function win(node, it) {
    if (!node) return null;
    if (it.min) {
      var box = shellOf(it);
      box.className += " w-min";
      var b = el("button", "w-min-btn");
      b.type = "button";
      b.setAttribute("aria-expanded", "false");
      b.setAttribute("aria-label", t("v.show", { w: shownName(it) }));
      var ch = el("span", "chev", "\u25BE");     // ▾, turned by the CSS
      ch.setAttribute("aria-hidden", "true");
      b.appendChild(ch);
      b.appendChild(el("span", "", shownName(it)));
      b.addEventListener("click", function () {
        setLayout(L.setMin(layout, it.id, false));
        render();
        focusLater(it.id, "group-head");
      });
      box.appendChild(b);
      return box;
    }
    var z = L.zoom(layout, it);
    if (z !== 1) node.style.zoom = String(z);
    about(node, it);
    if (it.name) {
      var gh = node.querySelector(".group-head > span:nth-child(2)");
      if (gh) gh.textContent = it.name;
      else node.insertBefore(el("div", "w-title", it.name), node.firstChild);
    }
    return node;
  }
  // Πίνακας W24 (BR-TODAY-39): every card says what it is. An ⓘ by
  // its title opens one plain sentence under it (wDesc); text only.
  function about(node, it) {
    if (it.id === "cmd") return;
    var head = node.querySelector(".group-head, .tips-head, .cash-head, .ai-head");
    var text = wDesc(it.id);
    if (!head || !text || text === "d." + it.id) return;
    var p = el("p", "w-about", text);
    p.hidden = true;
    var b = iconButton("about-btn", SVG.info, t("ab.whatOf", { w: shownName(it) }), function (e) {
      e.stopPropagation();
      p.hidden = !p.hidden;
      b.setAttribute("aria-expanded", p.hidden ? "false" : "true");
    });
    b.className = "about-btn";
    b.title = t("ab.what");
    b.setAttribute("aria-expanded", "false");
    if (head.tagName === "BUTTON") {          // a fold button: the ⓘ goes beside it
      var row = el("div", "head-row");
      head.parentNode.insertBefore(row, head);
      row.appendChild(head);
      row.appendChild(b);
      row.parentNode.insertBefore(p, row.nextSibling);
      return;
    }
    var firstBtn = head.querySelector(":scope > button");
    head.insertBefore(b, firstBtn);
    head.parentNode.insertBefore(p, head.nextSibling);
  }
  function countText(n) { return n === 1 ? t("g.count1") : t("g.count", { n: n }); }
  function groupHead(g, n) {
    var box = el("section", "w w-grp size-F");
    box.setAttribute("data-g", g.id);
    var b = el("button", "grp-head");
    b.type = "button";
    b.setAttribute("aria-expanded", g.min ? "false" : "true");
    var ch = el("span", "chev", "\u25BE");       // ▾, turned by the CSS
    ch.setAttribute("aria-hidden", "true");
    b.appendChild(ch);
    b.appendChild(el("span", "grp-name", groupName(g)));
    b.appendChild(el("span", "count", countText(n)));
    b.addEventListener("click", function () {
      setLayout(L.setGroupMin(layout, g.id, !g.min));
      render();
      var h = document.querySelector('.w-grp[data-g="' + g.id + '"] .grp-head');
      if (h) h.focus();
    });
    box.appendChild(b);
    var z = L.zoom(layout, null);
    if (z !== 1) box.style.zoom = String(z);
    return box;
  }
  function smallCheck(label, value, onChange) {
    var lab = el("label", "e-check");
    var box = el("input");
    box.type = "checkbox";
    box.checked = !!value;
    box.addEventListener("change", function () { onChange(box.checked); });
    lab.appendChild(box);
    lab.appendChild(document.createTextNode(" " + label));
    return lab;
  }
  function nameInput(cls, value, ph, label, onSave) {
    var inp = el("input", "e-in " + cls);
    inp.type = "text";
    inp.value = value || "";
    inp.placeholder = ph;
    inp.maxLength = 60;
    inp.setAttribute("aria-label", label);
    inp.addEventListener("change", function () { onSave(inp.value); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
    return inp;
  }
  function groupEdit(g, n) {
    var box = el("section", "w w-grp size-F edit-grp");
    box.setAttribute("data-g", g.id);
    var bar = el("div", "e-bar");
    var nm = groupName(g);
    var bs = L.blocks(layout), k = -1;
    bs.forEach(function (b, i) { if (b.group && b.group.id === g.id) k = i; });
    var inp = nameInput("grp-in", g.name, t("g.def", { n: L.groups(layout).indexOf(L.group(layout, g.id)) + 1 }), t("g.name"), function (v) {
      setLayout(L.renameGroup(layout, g.id, v));
    });
    bar.appendChild(inp);
    bar.appendChild(el("span", "count", countText(n)));
    var tools = el("span", "e-tools");
    var up = iconButton("gup", SVG.up, t("g.up", { g: nm }), function () {
      setLayout(L.moveGroup(layout, g.id, -1));
      render();
      focusGroup(g.id, "gup");
    });
    up.disabled = k <= 0;
    var dn = iconButton("gdown", SVG.down, t("g.down", { g: nm }), function () {
      setLayout(L.moveGroup(layout, g.id, 1));
      render();
      focusGroup(g.id, "gdown");
    });
    dn.disabled = k < 0 || k >= bs.length - 1;
    tools.appendChild(up);
    tools.appendChild(dn);
    tools.appendChild(iconButton("gremove", SVG.x, t("g.remove", { g: nm }), function () {
      setLayout(L.removeGroup(layout, g.id));
      render();
      var first = document.querySelector("#cols .handle");
      if (first) first.focus();
    }));
    bar.appendChild(tools);
    box.appendChild(bar);
    var more = el("div", "e-more");
    more.appendChild(smallCheck(t("e.min"), g.min, function (on) { setLayout(L.setGroupMin(layout, g.id, on)); }));
    box.appendChild(more);
    return box;
  }
  function focusGroup(gid, cls) {
    setTimeout(function () {
      var n = document.querySelector('.w-grp[data-g="' + gid + '"] .' + cls);
      if (!n || n.disabled) n = document.querySelector('.w-grp[data-g="' + gid + '"] .grp-in');
      if (n) n.focus();
    }, 0);
  }
  // Name, text size, minimised and group of one widget (edit mode).
  function windowTools(it) {
    var more = el("div", "e-more");
    var nm = shownName(it);
    more.appendChild(nameInput("name-in", it.name, wName(it.id), t("e.rename", { w: wName(it.id) }), function (v) {
      setLayout(L.setName(layout, it.id, v));
      var cur = L.norm(layout).items.filter(function (x) { return x.id === it.id; })[0];
      var s = document.querySelector('.w[data-id="' + it.id + '"] .e-name strong');
      if (s && cur) s.textContent = shownName(cur);
    }));
    var fz = el("button", "e-btn font", "A " + t("fz." + (it.f || 0)));
    fz.type = "button";
    fz.setAttribute("aria-label", t("e.font", { w: nm, s: t("fz." + (it.f || 0)) }));
    fz.addEventListener("click", function () {
      setLayout(L.setFont(layout, it.id, L.nextFont(it.f || 0)));
      render();
      focusLater(it.id, "font");
    });
    more.appendChild(fz);
    // P2: the card's height, «Αυτόματο» (from its content) by default
    var hv = it.h || "auto";
    var hb = el("button", "e-btn height", t("hh." + hv));
    hb.type = "button";
    hb.setAttribute("aria-label", t("e.height", { w: nm, s: t("hh." + hv) }));
    hb.addEventListener("click", function () {
      setLayout(L.setHeight(layout, it.id, L.nextHeight(it.h)));
      render();
      focusLater(it.id, "height");
    });
    more.appendChild(hb);
    more.appendChild(smallCheck(t("e.min"), it.min, function (on) { setLayout(L.setMin(layout, it.id, on)); }));
    var sel = el("select", "e-in grp");
    sel.setAttribute("aria-label", t("e.grp", { w: nm }));
    function opt(v, label) { var o = el("option", "", label); o.value = v; sel.appendChild(o); }
    opt("", t("g.none"));
    L.groups(layout).forEach(function (g) { opt(g.id, groupName(g)); });
    if (L.groups(layout).length < L.GROUPS_MAX) opt("+", t("g.new"));
    sel.value = it.g || "";
    sel.addEventListener("change", function () {
      if (sel.value === "+") setLayout(L.newGroup(layout, it.id, "").layout);
      else setLayout(L.setGroup(layout, it.id, sel.value));
      render();
      focusLater(it.id, "grp");
    });
    more.appendChild(sel);
    optTools(it, more);
    custTools(it, more);
    own.tabs.forEach(function (x) {
      more.appendChild(smallCheck(t("ot.in", { t: x.name }), L.ownHas(own, x.id, it.id), function (on) { setOwn(L.setOwnMember(own, x.id, it.id, on)); }));
    });
    return more;
  }
  // Proposal 11 (BR-TODAY-61): the card's own settings (layout.js OPTS),
  // one select each; the first choice is the default.
  var OPT_DEF = { per: "op.follow", ly: "op.show", days: "", rows: "op.auto", k: "op.kO", vp: "tx.q", ef: "op.show" };
  function optLabel(k, v) {
    if (k === "per") return t("pd." + v);
    if (k === "ly") return t("op.hide");
    if (k === "k") return t("op.kI");
    if (k === "vp") return t("tx." + v);
    if (k === "ef") return t("op.hide");
    return v;
  }
  function optTools(it, more) {
    var spec0 = L.OPTS[it.id];
    if (!spec0) return;
    Object.keys(spec0).forEach(function (k) {
      var lab = el("label", "e-opt");
      lab.appendChild(el("span", "e-opt-k", t("op." + k)));
      var s0 = el("select", "e-in opt-" + k);
      s0.setAttribute("aria-label", t("e.opt", { k: t("op." + k), w: shownName(it) }));
      var o0 = el("option", "", k === "days" ? String(CASH_DAYS) : t(OPT_DEF[k]));
      o0.value = "";
      s0.appendChild(o0);
      spec0[k].forEach(function (v) { var o = el("option", "", optLabel(k, v)); o.value = v; s0.appendChild(o); });
      s0.value = L.opt(it, k);
      s0.addEventListener("change", function () {
        setLayout(L.setOpt(layout, it.id, k, s0.value));
        if (k === "days" && last) cashLoad(last);
        if (k === "vp" && last) taxLoad(last);
        render();
        focusLater(it.id, "opt-" + k);
      });
      lab.appendChild(s0);
      more.appendChild(lab);
    });
  }
  function editCard(it, i) {
    var w = L.spec(it.id), name = shownName(it), count = layout.items.length;
    var xs = w.ext && window.OrosTodayExt ? window.OrosTodayExt.sizes(it.id) : null;   // a site widget's own sizes (W3)
    var sizeList = xs || w.sizes;
    var box = shellOf(it);
    box.className += " edit-card";
    var bar = el("div", "e-bar");
    var h = iconButton("handle", SVG.handle, t("e.move", { w: name }), function () {});
    wireDrag(h, box);
    bar.appendChild(h);
    var txt = el("span", "e-name");
    txt.appendChild(el("strong", "", name));
    txt.appendChild(el("span", "e-desc", wDesc(it.id)));
    bar.appendChild(txt);
    var tools = el("span", "e-tools");
    var up = iconButton("up", SVG.up, t("e.up", { w: name }), function () {
      setLayout(L.moveId(layout, it.id, -1));
      render();
      say(t("e.moved", { w: name, n: i, m: count }));
      focusLater(it.id, "up");
    });
    up.disabled = JSON.stringify(L.moveId(layout, it.id, -1).items) === JSON.stringify(L.norm(layout).items);
    var dn = iconButton("down", SVG.down, t("e.down", { w: name }), function () {
      setLayout(L.moveId(layout, it.id, 1));
      render();
      say(t("e.moved", { w: name, n: i + 2, m: count }));
      focusLater(it.id, "down");
    });
    dn.disabled = JSON.stringify(L.moveId(layout, it.id, 1).items) === JSON.stringify(L.norm(layout).items);
    tools.appendChild(up);
    tools.appendChild(dn);
    if (sizeList.length > 1) {
      var cur = t("e." + it.size);
      var sz = el("button", "e-btn size", cur);
      sz.type = "button";
      sz.setAttribute("aria-label", t("e.size", { w: name, s: cur }));
      sz.addEventListener("click", function () {
        setLayout(L.setSize(layout, it.id, L.nextSize(it.id, it.size, xs)));
        render();
        focusLater(it.id, "size");
      });
      tools.appendChild(sz);
    }
    tools.appendChild(iconButton("remove", SVG.x, t("e.remove", { w: name }), function () {
      setLayout(L.remove(layout, it.id));
      render();
      say(t("e.removed", { w: name }));
      var first = document.querySelector("#cols .handle, .add-panel button");
      if (first) first.focus();
    }));
    bar.appendChild(tools);
    box.appendChild(bar);
    box.appendChild(windowTools(it));
    if (it.g) box.className += " in-grp";
    return box;
  }
  // Profiles (Πίνακας W1b, Π9): one tap sets this device's layout;
  // Undo brings back the layout from before.
  var beforeProfile = null;
  function profilesBox() {
    var box = el("div", "profiles");
    box.appendChild(el("h2", "", t("p.title")));
    box.appendChild(el("p", "hint", t("p.hint")));
    var cur = L.profileOf(layout);
    var row = el("div", "det-acts");
    L.PROFILE_ORDER.forEach(function (name) {
      var b = el("button", "det-act prof-btn", t("p." + name));
      b.type = "button";
      b.setAttribute("aria-pressed", cur === name ? "true" : "false");
      b.addEventListener("click", function () {
        if (L.profileOf(layout) === name) return;
        beforeProfile = L.norm(layout);
        setLayout(L.profile(name));
        render();
        say(t("p.set", { p: t("p." + name) }));
      });
      row.appendChild(b);
    });
    if (beforeProfile) {
      var u = el("button", "det-act quiet", t("p.undo"));
      u.type = "button";
      u.addEventListener("click", function () {
        setLayout(beforeProfile);
        beforeProfile = null;
        render();
      });
      row.appendChild(u);
    }
    box.appendChild(row);
    return box;
  }
  // Layouts and modes in Customise (Πίνακας W2b).
  function dialogHost() {
    if (window.orosDialog) return window.orosDialog;
    try { return parentWin() && parentWin().orosDialog || null; } catch (e) { return null; }
  }
  function dayShort(d) {
    try { return new Date(2026, 10, 1 + d).toLocaleDateString(loc(), { weekday: "short" }); }   // 1 Nov 2026 = Sunday
    catch (e) { return String(d); }
  }
  function ruleText(r) {
    var wk = [1, 2, 3, 4, 5, 6, 0].filter(function (d) { return r.days.indexOf(d) >= 0; });   // Monday first
    return t("lm.rule", { m: t("m." + r.mode), d: wk.map(dayShort).join(" "), f: r.from, to: r.to });
  }
  function exportSets() {
    var text = JSON.stringify(L.exportSets(sets, layout), null, 1);
    var name = "oros-dashboard-layouts.json", H = dialogHost();
    if (H && typeof H.saveFile === "function") {
      H.saveFile({ text: text, filename: name, mime: "application/json",
                   types: [{ description: "JSON", accept: { "application/json": [".json"] } }] });
      return;
    }
    var url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 40000);
  }
  function importSets() {
    function take(file) {
      if (!file) return;
      if (file.size > 262144) { toast(t("lm.impErr")); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var r = L.parseImport(String(fr.result || ""));
        if (r.err) { toast(t("lm.impErr")); return; }
        if (!saveSets(L.importInto(sets, r.saved, t("lm.imported")))) { toast(t("s.fail")); return; }
        render();
        toast(t("lm.impN", { n: r.saved.length }));
      };
      fr.readAsText(file);
    }
    var H = dialogHost();
    if (H && typeof H.openFile === "function") { H.openFile(".json,application/json").then(take, function () {}); return; }
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".json,application/json";
    inp.addEventListener("change", function () { take(inp.files && inp.files[0]); });
    inp.click();
  }
  function setsBox() {
    var box = el("div", "sets");
    box.appendChild(el("h2", "", t("lm.title")));
    box.appendChild(el("p", "hint", t("lm.hint")));
    // Saved layouts
    box.appendChild(el("h3", "", t("lm.saved")));
    if (!sets.saved.length) box.appendChild(el("p", "hint", t("lm.none")));
    var ul = el("ul", "set-list");
    sets.saved.forEach(function (x) {
      var li = el("li", "set-item");
      li.appendChild(el("span", "set-name", x.name));
      var use = el("button", "det-act", t("lm.use"));
      use.type = "button";
      use.setAttribute("aria-label", t("lm.useOne", { n: x.name }));
      use.addEventListener("click", function () {
        beforeProfile = L.norm(layout);
        setLayout(x.l);
        render();
        say(t("lm.used", { n: x.name }));
      });
      li.appendChild(use);
      li.appendChild(iconButton("remove", SVG.x, t("lm.del", { n: x.name }), function () {
        saveSets(L.dropSaved(sets, x.id));
        render();
      }));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var row = el("div", "set-row-in");
    var name = el("input", "e-in set-in");
    name.type = "text";
    name.maxLength = 60;
    name.placeholder = t("lm.saveName");
    name.setAttribute("aria-label", t("lm.saveName"));
    row.appendChild(name);
    var sv = el("button", "det-act", t("lm.save"));
    sv.type = "button";
    sv.addEventListener("click", function () {
      var nm = L.cleanName(name.value);
      if (!nm) { name.focus(); return; }
      var before = sets.saved.length;
      var next = L.saveAs(sets, nm, layout);
      if (next.saved.length === before && !sets.saved.some(function (x) { return x.name.toLowerCase() === nm.toLowerCase(); })) { toast(t("lm.full")); return; }
      if (!saveSets(next)) { toast(t("s.fail")); return; }
      render();
      toast(t("lm.saved1", { n: nm }));
    });
    row.appendChild(sv);
    box.appendChild(row);
    var io = el("div", "det-acts");
    var ex = el("button", "det-act", t("lm.export"));
    ex.type = "button";
    ex.addEventListener("click", exportSets);
    io.appendChild(ex);
    var im = el("button", "det-act", t("lm.import"));
    im.type = "button";
    im.addEventListener("click", importSets);
    io.appendChild(im);
    box.appendChild(io);
    // Modes
    box.appendChild(el("h3", "", t("lm.modes")));
    box.appendChild(el("p", "hint", t("lm.chipsHint")));
    box.appendChild(smallCheck(t("lm.chips"), sets.chips, function (on) { saveSets(L.setChips(sets, on)); }));
    var th = el("div", "set-themes");
    L.MODES.forEach(function (m) {
      var lab = el("label", "set-theme");
      lab.appendChild(document.createTextNode(t("lm.theme", { m: t("m." + m) }) + " "));
      var sel = el("select", "e-in");
      [["", t("lm.keep")], ["light", t("lm.light")], ["dark", t("lm.dark")]].forEach(function (o) {
        var op = el("option", "", o[1]);
        op.value = o[0];
        sel.appendChild(op);
      });
      sel.value = sets.theme[m] || "";
      sel.addEventListener("change", function () { saveSets(L.setTheme(sets, m, sel.value)); });
      lab.appendChild(sel);
      th.appendChild(lab);
    });
    box.appendChild(th);
    // Schedule
    box.appendChild(el("h3", "", t("lm.sched")));
    if (!sets.auto.length) box.appendChild(el("p", "hint", t("lm.schedNone")));
    var rl = el("ul", "set-list");
    sets.auto.forEach(function (r, i) {
      var li = el("li", "set-item");
      li.appendChild(el("span", "set-name", ruleText(r)));
      li.appendChild(iconButton("remove", SVG.x, t("lm.delRule", { r: ruleText(r) }), function () {
        saveSets(L.dropAuto(sets, i));
        render();
      }));
      rl.appendChild(li);
    });
    box.appendChild(rl);
    if (sets.auto.length < L.AUTO_MAX) {
      var f = el("div", "set-rule");
      var ms = el("select", "e-in");
      ms.setAttribute("aria-label", t("lm.mode"));
      L.MODES.forEach(function (m) { var o = el("option", "", t("m." + m)); o.value = m; ms.appendChild(o); });
      f.appendChild(ms);
      var days = el("span", "set-days");
      days.setAttribute("role", "group");
      days.setAttribute("aria-label", t("lm.days"));
      var boxes = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
        var lab = el("label", "e-check");
        var c = el("input");
        c.type = "checkbox";
        c.value = String(d);
        c.checked = d >= 1 && d <= 5;
        lab.appendChild(c);
        lab.appendChild(document.createTextNode(" " + dayShort(d)));
        days.appendChild(lab);
        return c;
      });
      f.appendChild(days);
      function time(label, v) {
        var lab = el("label", "set-time");
        lab.appendChild(document.createTextNode(label + " "));
        var i = el("input", "e-in");
        i.type = "time";
        i.value = v;
        lab.appendChild(i);
        f.appendChild(lab);
        return i;
      }
      var fr = time(t("lm.from"), "09:00"), to = time(t("lm.to"), "17:00");
      var add = el("button", "det-act", t("lm.add"));
      add.type = "button";
      add.addEventListener("click", function () {
        var rule = { mode: ms.value, days: boxes.filter(function (c) { return c.checked; }).map(function (c) { return +c.value; }),
                     from: (fr.value || "").slice(0, 5), to: (to.value || "").slice(0, 5) };
        var next = L.addAuto(sets, rule);
        if (next.auto.length === sets.auto.length) { toast(t("lm.badRule")); return; }
        if (!saveSets(next)) { toast(t("s.fail")); return; }
        render();
        toast(t("lm.ruleAdded", { r: ruleText(sets.auto[sets.auto.length - 1]) }));
      });
      f.appendChild(add);
      box.appendChild(f);
    }
    return box;
  }
  function plusIcon() {
    var ic = el("span", "ico");
    ic.innerHTML = SVG.plus;                     // the app's own static icon
    return ic;
  }
  // Πίνακας W3: the widgets the sites offer (orOS Connect, today/ext.js).
  function extCatalogue(box) {
    var E = window.OrosTodayExt;
    var list = E ? E.catalogue(attnCtx()) : [];
    if (!list.length) return;
    var on = {};
    L.ids(layout).forEach(function (id) { on[id] = 1; });
    box.appendChild(el("h3", "", t("x.sites")));
    box.appendChild(el("p", "hint", t("x.sitesHint")));
    var ul = el("ul", "add-list");
    list.forEach(function (w) {
      var li = el("li");
      var b = el("button", "add-btn");
      b.type = "button";
      b.appendChild(plusIcon());
      var tx = el("span", "txt");
      tx.appendChild(el("strong", "", w.name));
      tx.appendChild(el("span", "e-desc", w.newer ? t("x.newer") : t("x.fromSite", { s: w.site })));
      b.appendChild(tx);
      b.setAttribute("aria-label", t("e.addOne", { w: w.name }));
      if (on[w.id] || w.newer) b.disabled = true;
      b.addEventListener("click", function () {
        setLayout(L.add(layout, w.id, undefined, w.size));
        render();
        say(t("e.added", { w: w.name }));
        focusLater(w.id, "handle");
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  // Πίνακας proposal 13 (BR-TODAY-68): your own tabs in Customise: a
  // name makes one, each can be renamed or removed; a card joins a tab
  // with its tick in the card's own settings.
  function ownTabsBox(box) {
    box.appendChild(el("h2", "", t("ot.title")));
    box.appendChild(el("p", "hint", t("ot.hint")));
    var ul = el("ul", "own-tabs");
    own.tabs.forEach(function (x) {
      var li = el("li", "own-tab");
      li.appendChild(nameInput("own-in", x.name, x.name, t("ot.name", { t: x.name }), function (v) { setOwn(L.renameOwnTab(own, x.id, v)); render(); }));
      li.appendChild(el("span", "count", t("ot.n", { n: x.ids.length })));
      li.appendChild(iconButton("remove", SVG.x, t("ot.del", { t: x.name }), function () {
        setOwn(L.removeOwnTab(own, x.id));
        render();
        say(t("ot.deleted", { t: x.name }));
        var n = document.querySelector(".own-new");
        if (n) n.focus();
      }));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (own.tabs.length >= L.OWN_MAX) { box.appendChild(el("p", "hint", t("ot.full", { n: L.OWN_MAX }))); return; }
    var form = el("form", "own-add");
    var inp = el("input", "e-in own-new");
    inp.type = "text";
    inp.maxLength = 40;
    inp.placeholder = t("ot.ph");
    inp.setAttribute("aria-label", t("ot.new"));
    var add = el("button", "det-act", t("ot.add"));
    add.type = "submit";
    form.appendChild(inp);
    form.appendChild(add);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var r = L.addOwnTab(own, inp.value);
      if (!r) { inp.focus(); return; }
      setOwn(r.o);
      render();
      say(t("ot.added", { t: L.ownTab(own, r.id).name }));
      var n = document.querySelector(".own-new");
      if (n) n.focus();
    });
    box.appendChild(form);
  }
  function addPanel() {
    var box = el("section", "add-panel");
    box.appendChild(profilesBox());
    box.appendChild(setsBox());
    var fl = el("label", "e-font-all");
    fl.appendChild(document.createTextNode(t("fz.all") + " "));
    var fs = el("select", "e-in font-all");
    L.FONTS.forEach(function (f) { var o = el("option", "", t("fz." + f)); o.value = String(f); fs.appendChild(o); });
    fs.value = String(layout.font || 0);
    fs.addEventListener("change", function () {
      setLayout(L.setGlobalFont(layout, +fs.value));
      render();
      var n = document.querySelector(".font-all");
      if (n) n.focus();
    });
    fl.appendChild(fs);
    box.appendChild(fl);
    box.appendChild(el("p", "hint", t("g.hint")));
    box.appendChild(el("h2", "", t("e.add")));
    box.appendChild(el("p", "hint", t("e.hint")));
    var hid = L.hidden(layout);
    if (!hid.length) box.appendChild(el("p", "hint", t("e.all")));
    var ul = el("ul", "add-list");
    hid.forEach(function (id) {
      var li = el("li");
      var b = el("button", "add-btn");
      b.type = "button";
      b.appendChild(plusIcon());
      var tx = el("span", "txt");
      tx.appendChild(el("strong", "", wName(id)));
      tx.appendChild(el("span", "e-desc", t("d." + id)));
      b.appendChild(tx);
      b.setAttribute("aria-label", t("e.addOne", { w: wName(id) }));
      b.addEventListener("click", function () {
        // A card of an app that is off in the summary (Together is off
        // until asked) switches that app on: the card asked for it.
        var app = L.WIDGETS[id].app, H = host();
        if (app && H && typeof H.setSetting === "function" && appInfo(app).on === false && H.setSetting("app", true, app)) refresh();
        setLayout(L.add(layout, id));
        render();
        say(t("e.added", { w: wName(id) }));
        focusLater(id, "handle");
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    // Πίνακας proposal 12: a card of your own (one number or one list)
    var cu = el("button", "add-btn add-cust");
    cu.type = "button";
    cu.appendChild(plusIcon());
    var ct = el("span", "txt");
    ct.appendChild(el("strong", "", t("w.cust")));
    ct.appendChild(el("span", "e-desc", t("d.cust")));
    cu.appendChild(ct);
    cu.setAttribute("aria-label", t("e.addOne", { w: t("w.cust") }));
    cu.disabled = custItems().length >= L.CUST_MAX;
    cu.addEventListener("click", function () {
      var n = L.newCust(layout);
      if (!n) return;
      setLayout(n.l);
      render();
      say(t("e.added", { w: t("w.cust") }));
      focusLater(n.id, "opt-s");
    });
    box.appendChild(cu);
    ownTabsBox(box);
    extCatalogue(box);
    var reset = el("button", "txt-btn", t("e.reset"));
    reset.type = "button";
    reset.disabled = L.isDefault(layout);
    reset.addEventListener("click", function () {
      setLayout(L.defaults());
      render();
    });
    box.appendChild(reset);
    return box;
  }
  // Drag by the handle (mouse, pen and touch: pointer events). The
  // card moves in the DOM as the pointer passes over the others; the
  // drop saves the order. The moves and the drop are followed on the
  // document (moving the card in the DOM would end a pointer capture).
  // The arrows do the same without dragging.
  function wireDrag(handle, box) {
    var drag = null;
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      drag.moved = true;
      var main = $("main"), mr = main.getBoundingClientRect();
      drag.dy = e.clientY < mr.top + 40 ? -12 : e.clientY > mr.bottom - 40 ? 12 : 0;
      var cols = $("cols"), over = document.elementFromPoint(e.clientX, e.clientY);
      var tgt = over && over.closest ? over.closest(".w") : null;
      if (!tgt || tgt === box || tgt.parentNode !== cols) return;
      var r = tgt.getBoundingClientRect();
      var midY = r.top + r.height / 2;
      var after = e.clientY > midY + r.height / 6 ||
                  (Math.abs(e.clientY - midY) <= r.height / 6 && e.clientX > r.left + r.width / 2);
      var ref = after ? tgt.nextSibling : tgt;
      if (ref !== box) cols.insertBefore(box, ref);
    }
    function onEnd(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      var moved = drag.moved;
      clearInterval(drag.scroll);
      drag = null;
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onEnd, true);
      document.removeEventListener("pointercancel", onEnd, true);
      box.classList.remove("dragging");
      if (!moved) return;
      var order = [].map.call(document.querySelectorAll("#cols > .w"), function (n) { return n.getAttribute("data-id"); });
      var id = box.getAttribute("data-id");
      setLayout(L.reorder(layout, order));
      render();
      var at = L.ids(layout).indexOf(id);
      say(t("e.moved", { w: wName(id), n: at + 1, m: layout.items.length }));
      focusLater(id, "handle");
    }
    handle.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 || drag) return;
      e.preventDefault();
      drag = { id: e.pointerId, moved: false, dy: 0, scroll: 0 };
      box.classList.add("dragging");
      var main = $("main");
      drag.scroll = setInterval(function () {
        if (drag && drag.dy) main.scrollTop += drag.dy;
      }, 30);
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("pointerup", onEnd, true);
      document.addEventListener("pointercancel", onEnd, true);
    });
  }
  function setEditing(on) {
    editing = !!on;
    var b = $("edit-btn");
    b.innerHTML = editing ? SVG.check : SVG.grid;
    var label = editing ? t("editDone") : t("custom");
    b.setAttribute("aria-label", label);
    b.title = label;
    b.setAttribute("aria-pressed", editing ? "true" : "false");
    b.classList.toggle("on", editing);
    if (!editing) checkMode();                         // a schedule set while customising (W2b)
    if (last) render();
  }

  // ---------- 3. Assistant button ----------
  // Shown only when the Assistant is installed and set up, and its
  // permission for the row's app is "ask" or "always". "never" (the
  // default of a sensitive app) and "off" (NEVER_APPS: mail,
  // passwords) hide it.
  function assistState(res) {
    var C = window.OrosAssistCore, E = env();
    if (!C || !E) return null;
    var apps = [];
    try { apps = E.apps(); } catch (e) { return null; }
    var installed = apps.some(function (a) { return a.id === "assistant"; });
    if (!installed) return null;
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem("oros-assistant-data")); } catch (e) {}
    var data = C.mergeAssist(raw, raw);
    if (!data.set || !data.set.prov) return null;          // not set up yet
    return { C: C, data: data, today: res.today };
  }
  // NOAI-1: «No AI» (shell.js window.orosNoAI) leaves out every way to
  // the Assistant here: ask, briefings, the question box.
  function noAI() {
    var p = parentWin();
    try { return !!(p && p.orosNoAI && p.orosNoAI.on()); } catch (e) { return false; }
  }
  function canAsk(info) {
    if (!assist || noAI()) return false;
    var p = assist.C.permFor(assist.data, { id: info.id, sensitive: !!info.sensitive });
    return p === "ask" || p === "always";
  }
  // Briefing (Assistant phase 4 wave 5): the user's own tap opens the
  // Assistant with { brief: 1 }; the Assistant works out the summaries,
  // shows its card for "Ask first" apps and sends one message. Hidden
  // when the assistant may not read data (Chat only).
  function canBrief() {
    if (!assist || noAI()) return false;
    var pv = assist.C.PROVIDERS[assist.data.set.prov];
    return !!pv && !assist.data.set.chat;
  }
  function briefing(kind, q) {
    var p = parentWin();
    if (!canBrief() || !p || typeof p.__orosOpenAt !== "function") return;
    var tg = { brief: 1 };
    if (["evening", "week", "ask", "plan", "meet"].indexOf(kind) >= 0) tg.kind = kind;
    if (kind === "ask") tg.q = q;
    p.__orosOpenAt("assistant", tg);
  }

  // ---------- 3b. «Ρώτα τον Πίνακα» (Πίνακας W4a, Π2 Π3 Π21) ----------
  // A question box and three briefings, all through the Assistant
  // (the person's own AI service and key; its "Ask first" card comes
  // first, "Never" apps are not read). Read aloud is local: five lines
  // worked out here, read by the shell's Read aloud with this
  // device's own voices (rule 30); no amounts are read.
  var ASK_MAX = 500;
  function speakLines(res) {
    var g = res.groups || {}, out = [];
    out.push(t("k.l1", { d: dateLong(res.today) }));
    var late = (g.overdue || []).length;
    out.push(late ? t(late === 1 ? "k.late1" : "k.lateN", { n: late }) : t("k.late0"));
    var tod = (g.today || []).filter(function (r) { return r.kind !== "info"; });
    var first = tod.filter(function (r) { return r.time; })[0];
    out.push(tod.length ? t(tod.length === 1 ? "k.today1" : "k.todayN", { n: tod.length }) + (first ? " " + t("k.first", { t: first.title, h: first.time }) : "") : t("k.today0"));
    var soon = 0;
    (g.soon || []).forEach(function (d) { soon += (d.rows || []).length; });
    if (soon) out.push(t("k.soon", { n: soon }));
    var info = (g.info || []).filter(function (r) { return r.app === "weather"; })[0];
    if (info) out.push(info.title + (info.text ? ", " + info.text : "") + ".");
    return out.slice(0, 5);
  }
  function readAloud(res) {
    var p = parentWin(), R = null;
    try { R = p && p.orosRead; } catch (e) { R = null; }
    if (!R || typeof R.read !== "function" || typeof R.isOn !== "function" || !R.isOn()) { toast(t("k.readOff")); return; }
    if (R.active()) { R.stop(); return; }
    R.read({ text: speakLines(res).join("\n"), lang: LANG, app: "today" });
  }
  // Πίνακας proposal 5 (BR-TODAY-59): one period for the number row and the
  // money chart (this device), compared with the same months a year
  // earlier (Budget stats `py`).
  var PERIODS = ["m", "q", "ytd", "12m"], PD_KEY = "oros-today-period";
  var period = (function () { try { var v = localStorage.getItem(PD_KEY); return PERIODS.indexOf(v) >= 0 ? v : "m"; } catch (e) { return "m"; } })();
  function setPeriod(v) {
    if (PERIODS.indexOf(v) < 0 || v === period) return;
    period = v;
    try { if (v === "m") localStorage.removeItem(PD_KEY); else localStorage.setItem(PD_KEY, v); } catch (e) {}
    render();
  }
  // How many of the last months the period covers (the current one included).
  function periodLen(ms, p) {
    var n = ms.length;
    p = p || period;
    if (!n) return 0;
    if (p === "q") return Math.min(3, n);
    if (p === "12m") return n;
    if (p === "ytd") return Math.min(n, +ms[n - 1].mk.slice(5, 7));
    return 1;
  }
  function pct(now, before) {
    if (!before) return "";
    var p = Math.round((now - before) / before * 100);
    return (p > 0 ? "+" : "") + p + "%";
  }
  function periodSum(list, k, len) {
    return list.slice(list.length - len).reduce(function (a, m) { return a + (m[k] || 0); }, 0);
  }
  // Πίνακας P1 (BR-TODAY-56): quick entry. A few fields per kind,
  // handed to the shell (__orosQuickEntry), which opens the app's own
  // form or prefill through the command bar's bridge: the Dashboard
  // never writes, the user saves in the app. The last kind used is
  // remembered on this device.
  var QE = ["expense", "income", "todo", "event", "note", "card"];
  var QE_APP = { expense: "budget", income: "budget", todo: "todo", event: "calendar", note: "notes", card: "kanban" };
  var QK_KEY = "oros-today-qk";
  var qeKind = (function () { try { var k = localStorage.getItem(QK_KEY); return QE.indexOf(k) >= 0 ? k : "expense"; } catch (e) { return "expense"; } })();
  function qeShell() {
    var p = parentWin();
    try {
      var so = p && p.orosSolo, solo = !!(so && so.has && so.has(so.id));
      return p && !solo && typeof p.__orosQuickEntry === "function" ? p : null;
    } catch (e) { return null; }
  }
  function qeAppName(id) {
    var p = parentWin(), n = "";
    try { n = p && typeof p.t === "function" ? p.t("app." + id) : ""; } catch (e) { n = ""; }
    return typeof n === "string" && n && n !== "app." + id ? n : id;
  }
  function qeField(form, type, label, name, opts) {
    var uid = "qe" + Math.random().toString(36).slice(2, 8);
    var wrap = el("div", "qe-f qe-" + name);
    var lab = el("label", "", label);
    lab.htmlFor = uid;
    var inp = el(type === "textarea" ? "textarea" : "input");
    inp.id = uid;
    inp.name = name;
    if (type !== "textarea") inp.type = type;
    Object.keys(opts || {}).forEach(function (k) { inp.setAttribute(k, opts[k]); });
    wrap.appendChild(lab);
    wrap.appendChild(inp);
    form.appendChild(wrap);
    return inp;
  }
  function quickWidget(it) {
    if (!qeShell() && !editing) return null;
    var box = chartShell(it, "quick-w", t("w.quick"), "");
    var kinds = el("div", "qe-kinds");
    kinds.setAttribute("role", "group");
    kinds.setAttribute("aria-label", t("qe.kinds"));
    var form = el("form", "qe-form");
    form.noValidate = true;
    var msg = el("div", "more qe-msg");
    msg.setAttribute("aria-live", "polite");
    function draw() {
      while (form.firstChild) form.removeChild(form.firstChild);
      Array.prototype.forEach.call(kinds.children, function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-k") === qeKind ? "true" : "false"); });
      var k = qeKind, first = null;
      if (k === "expense" || k === "income") {
        first = qeField(form, "text", t("qe.amount"), "amount", { inputmode: "decimal", autocomplete: "off", maxlength: "14" });
        qeField(form, "text", t("qe.what"), "note", { maxlength: "140", autocomplete: "off" });
        qeField(form, "date", t("qe.date"), "date", {}).value = (last && last.today) || "";
      } else if (k === "todo") {
        first = qeField(form, "text", t("qe.task"), "text", { maxlength: "300", autocomplete: "off" });
      } else if (k === "event") {
        first = qeField(form, "text", t("qe.title"), "title", { maxlength: "200", autocomplete: "off" });
        qeField(form, "date", t("qe.date"), "date", {}).value = (last && last.today) || "";
        qeField(form, "time", t("qe.time"), "start", {});
      } else if (k === "note") {
        first = qeField(form, "textarea", t("qe.text"), "text", { maxlength: "20000", rows: "3" });
      } else {
        first = qeField(form, "text", t("qe.title"), "title", { maxlength: "300", autocomplete: "off" });
      }
      var a = qeAppName(QE_APP[k]);
      var go = el("button", "det-act qe-go", t("qe.go", { a: a }));
      go.type = "submit";
      go.title = t("qe.hint", { a: a });
      form.appendChild(go);
      msg.textContent = "";
      return first;
    }
    QE.forEach(function (k) {
      var b = el("button", "chip qe-k", t("qe." + k));
      b.type = "button";
      b.setAttribute("data-k", k);
      b.addEventListener("click", function () {
        if (editing) return;
        qeKind = k;
        try { localStorage.setItem(QK_KEY, k); } catch (e) {}
        var f = draw();
        if (f) f.focus();
      });
      kinds.appendChild(b);
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (editing) return;
      var p = qeShell(), f = {};
      Array.prototype.forEach.call(form.elements, function (x) { if (x.name) f[x.name] = x.value; });
      if (!p || !p.__orosQuickEntry(qeKind, f)) { msg.textContent = t("qe.need"); return; }
      draw();
    });
    box.appendChild(kinds);
    box.appendChild(form);
    box.appendChild(msg);
    draw();
    return box;
  }
  // Πίνακας P2 (BR-TODAY-57): the person's own action buttons, kept in
  // the synced settings slice (agg `btns`), so they follow every
  // device. A tap hands the words to the shell (__orosRunCommand): the
  // command bar's own parse and bridge, as if typed and Enter pressed.
  var btnEdit = false;
  function btnHost() {
    var p = parentWin();
    try {
      var so = p && p.orosSolo, solo = !!(so && so.has && so.has(so.id));
      return p && !solo && typeof p.__orosRunCommand === "function" && p.OrosTodayAgg && host() ? p : null;
    } catch (e) { return null; }
  }
  function btnList() {
    var p = btnHost(), H = host();
    try { return p && H ? p.OrosTodayAgg.btnsOf(H.settings()) : []; } catch (e) { return []; }
  }
  function btnSave(list) {
    var H = host();
    if (H && typeof H.setSetting === "function") H.setSetting("btns", list);
    render();
  }
  function btnClean(v, n) { return String(v || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
  function btnsWidget(it) {
    var p = btnHost();
    if (!p && !editing) return null;
    var list = btnList(), max = (p && p.OrosTodayAgg.BTN_MAX) || 12;
    var box = chartShell(it, "btns-w", t("w.btns"), "");
    var head = box.querySelector(".cash-head");
    var mg = el("button", "txt-btn bt-manage", t(btnEdit ? "bt.done" : "bt.manage"));
    mg.type = "button";
    mg.setAttribute("aria-pressed", btnEdit ? "true" : "false");
    mg.addEventListener("click", function () { if (!editing) { btnEdit = !btnEdit; render(); } });
    if (head) head.appendChild(mg);
    var row = el("div", "bt-row");
    list.forEach(function (b, i) {
      var one = el("span", "bt-one");
      var go = el("button", "bt-go", b.l);
      go.type = "button";
      go.title = b.q;
      go.addEventListener("click", function () { if (!editing && !btnEdit) { var w = btnHost(); if (w) w.__orosRunCommand(b.q); } });
      one.appendChild(go);
      if (btnEdit) {
        if (i > 0) {
          var up = el("button", "icon-btn bt-up", "\u2191");
          up.type = "button";
          up.setAttribute("aria-label", t("bt.up", { l: b.l }));
          up.addEventListener("click", function () { var n = list.slice(); n.splice(i - 1, 0, n.splice(i, 1)[0]); btnSave(n); });
          one.appendChild(up);
        }
        var del = el("button", "icon-btn bt-del", "\u00d7");
        del.type = "button";
        del.setAttribute("aria-label", t("bt.del", { l: b.l }));
        del.addEventListener("click", function () { var n = list.slice(); n.splice(i, 1); btnSave(n); });
        one.appendChild(del);
      }
      row.appendChild(one);
    });
    if (list.length) box.appendChild(row);
    if (!list.length && !btnEdit) {
      box.appendChild(el("div", "more", t("bt.empty")));
      var sug = el("div", "bt-row bt-sugg");
      [1, 2, 3, 4].forEach(function (k) {
        var s = el("button", "chip bt-add1", "+ " + t("bt.s" + k + "l"));
        s.type = "button";
        s.title = t("bt.s" + k + "q");
        s.addEventListener("click", function () {
          if (editing) return;
          var n = btnList();
          if (n.length >= max) return;
          n.push({ l: btnClean(t("bt.s" + k + "l"), 40), q: btnClean(t("bt.s" + k + "q"), 300) });
          btnSave(n);
        });
        sug.appendChild(s);
      });
      box.appendChild(sug);
    }
    if (btnEdit) {
      var form = el("form", "qe-form bt-form");
      form.noValidate = true;
      var l = qeField(form, "text", t("bt.label"), "l", { maxlength: "40", autocomplete: "off" });
      var q = qeField(form, "text", t("bt.q"), "q", { maxlength: "300", autocomplete: "off", placeholder: t("bt.qph") });
      var add = el("button", "det-act", t("bt.add"));
      add.type = "submit";
      form.appendChild(add);
      var msg = el("div", "more qe-msg");
      msg.setAttribute("aria-live", "polite");
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var lv = btnClean(l.value, 40), qv = btnClean(q.value, 300);
        if (!lv || !qv) { msg.textContent = t("bt.need"); return; }
        var n = btnList();
        if (n.length >= max) { msg.textContent = t("bt.full", { n: max }); return; }
        n.push({ l: lv, q: qv });
        btnSave(n);
      });
      box.appendChild(form);
      box.appendChild(el("div", "more bt-hint", t("bt.hint")));
      box.appendChild(msg);
    }
    return box;
  }
  // Πίνακας proposal 7 (BR-TODAY-64): «Στόχοι», the person's goals with
  // their progress and pace (synced in the "today" slice, field goals).
  // The numbers come from the stats the Dashboard already reads: Budget
  // income, Billing revenue, shop orders and Habits. Nothing is written
  // anywhere but the goals themselves.
  var goalEdit = false;
  var GOAL_KINDS = ["in", "sales", "orders", "habit"];
  var GOAL_PERS = { in: ["m", "y"], sales: ["w", "m", "y"], orders: ["m", "y"], habit: ["w", "m", "y"] };
  function goalList() {
    var p = btnHost(), H = host();
    try { return p && H && typeof p.OrosTodayAgg.goalsOf === "function" ? p.OrosTodayAgg.goalsOf(H.settings()) : []; } catch (e) { return []; }
  }
  function goalSave(list) {
    var H = host();
    if (H && typeof H.setSetting === "function") H.setSetting("goals", list);
    render();
  }
  // → { v (value now), cur (money) | "", u (unit), n (habit name) } or null
  function goalNow(g, r, today) {
    if (!r) return null;
    var b = r.budget, iv = r.invoices, sh = r.shop, hb = r.habits;
    if (g.k === "in") {
      if (!b || !Array.isArray(b.months) || !b.months.length) return null;
      var ms = b.months, v = 0;
      if (g.p === "m") v = ms[ms.length - 1].i;
      else ms.forEach(function (m) { if (m.mk.slice(0, 4) === today.slice(0, 4)) v += m.i; });
      return { v: v, cur: b.cur, u: "" };
    }
    if (g.k === "sales") {
      if (!iv || typeof iv.mo !== "number") return null;
      return { v: g.p === "w" ? (iv.wk && iv.wk.length ? iv.wk[iv.wk.length - 1].a : 0) : g.p === "m" ? iv.mo : iv.yr, cur: iv.cur, u: "" };
    }
    if (g.k === "orders") {
      if (!sh || !Array.isArray(sh.shops)) return null;
      var o = 0, any = false;
      sh.shops.forEach(function (x) { var q = g.p === "y" ? x.year : x.month; if (q) { any = true; o += q.o; } });
      return any ? { v: o, cur: "", u: "" } : null;
    }
    if (g.k === "habit") {
      var h = hb && Array.isArray(hb.list) ? hb.list.filter(function (x) { return x.id === g.h; })[0] : null;
      if (!h) return null;
      return { v: h[g.p] || 0, cur: "", u: h.num ? h.u : "", n: h.n, num: h.num };
    }
    return null;
  }
  // How far into the period today is (0..1), for the pace.
  function goalFrac(p, today) {
    var d = new Date(today + "T12:00:00");
    if (p === "w") return ((d.getDay() + 6) % 7 + 1) / 7;
    if (p === "m") return d.getDate() / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    var y0 = new Date(d.getFullYear(), 0, 1), y1 = new Date(d.getFullYear() + 1, 0, 1);
    return Math.min(1, (d - y0) / (y1 - y0) + 1 / 365);
  }
  function goalPace(v, tgt, frac) {
    if (v >= tgt) return "done";
    return v >= tgt * frac * 0.9 ? "ok" : "behind";
  }
  function goalFmt(x, n) {
    if (x.cur) return cashMoney(n, x.cur);
    return String(Math.round(n * 100) / 100) + (x.u ? " " + x.u : "");
  }
  function goalName(g, x) {
    var k = g.k === "habit" ? (x && x.n ? x.n : t("gl.habit")) : t("gl.k." + g.k);
    return t("gl.name", { k: k, p: t("gl.p." + g.p) });
  }
  function goalsWidget(it, res) {
    var p = btnHost();
    if (!p && !editing) return null;
    var list = goalList(), r = statsOf(res), max = (p && p.OrosTodayAgg.GOAL_MAX) || 8;
    var box = chartShell(it, "goals-w", t("w.goals"), "");
    var head = box.querySelector(".cash-head");
    var mg = el("button", "txt-btn bt-manage", t(goalEdit ? "bt.done" : "bt.manage"));
    mg.type = "button";
    mg.setAttribute("aria-pressed", goalEdit ? "true" : "false");
    mg.addEventListener("click", function () { if (!editing) { goalEdit = !goalEdit; render(); } });
    if (head) head.appendChild(mg);
    var ul = el("ul", "gl-list");
    list.forEach(function (g, i) {
      var x = r && !r.strict ? goalNow(g, r, res.today) : null;
      var li = el("li", "gl-one");
      var top = el("div", "gl-top");
      top.appendChild(el("span", "gl-n", goalName(g, x)));
      if (goalEdit) {
        var del = el("button", "icon-btn bt-del", "\u00d7");
        del.type = "button";
        del.setAttribute("aria-label", t("gl.del", { n: goalName(g, x) }));
        del.addEventListener("click", function () { var n = list.slice(); n.splice(i, 1); goalSave(n); });
        top.appendChild(del);
      }
      li.appendChild(top);
      var tgt = x ? x : { cur: g.k === "in" || g.k === "sales" ? (r && r.budget && r.budget.cur) || "EUR" : "", u: "" };
      if (!x) {
        li.appendChild(el("div", "more", r === undefined ? t("cs.wait") : r && r.strict ? t("k.strict") : t("gl.nodata", { t: goalFmt(tgt, g.t) })));
      } else {
        var pc = Math.min(100, Math.round(x.v / g.t * 100)), pace = goalPace(x.v, g.t, goalFrac(g.p, res.today));
        var bar = el("div", "gl-bar " + pace);
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(pc));
        var line = t("gl.of", { v: goalFmt(x, x.v), t: goalFmt(x, g.t), p: pc });
        bar.setAttribute("aria-label", goalName(g, x) + ": " + line + ", " + t("gl.pace." + pace));
        var fill = el("span", "gl-fill");
        fill.style.width = pc + "%";
        bar.appendChild(fill);
        li.appendChild(bar);
        li.appendChild(el("div", "more gl-v", line + " · " + t("gl.pace." + pace)));
      }
      ul.appendChild(li);
    });
    if (list.length) box.appendChild(ul);
    if (!list.length && !goalEdit) box.appendChild(el("div", "more", t("gl.empty")));
    if (goalEdit) {
      var form = el("form", "qe-form gl-form");
      form.noValidate = true;
      function sel(name, label, opts) {
        var uid = "gl" + Math.random().toString(36).slice(2, 8);
        var wrap = el("div", "qe-f qe-" + name);
        var lab = el("label", "", label);
        lab.htmlFor = uid;
        var sl = el("select", "e-in");
        sl.id = uid;
        opts.forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; sl.appendChild(op); });
        wrap.appendChild(lab);
        wrap.appendChild(sl);
        form.appendChild(wrap);
        return sl;
      }
      var habits = r && r.habits && Array.isArray(r.habits.list) ? r.habits.list : [];
      var kinds = GOAL_KINDS.filter(function (k) { return k !== "habit" || habits.length; });
      var kSel = sel("k", t("gl.kind"), kinds.map(function (k) { return [k, t("gl.k." + k)]; }));
      var pSel = sel("p", t("gl.per"), ["w", "m", "y"].map(function (v) { return [v, t("gl.p." + v)]; }));
      var hSel = habits.length ? sel("h", t("gl.habit"), habits.map(function (h) { return [h.id, h.n]; })) : null;
      var tIn = qeField(form, "number", t("gl.target"), "t", { min: "1", step: "any", inputmode: "decimal" });
      function sync() {
        var ok = GOAL_PERS[kSel.value];
        Array.prototype.forEach.call(pSel.options, function (o) { o.disabled = ok.indexOf(o.value) < 0; });
        if (ok.indexOf(pSel.value) < 0) pSel.value = ok[ok.length > 2 ? 1 : 0];
        if (hSel) hSel.parentNode.hidden = kSel.value !== "habit";
      }
      kSel.addEventListener("change", sync);
      pSel.value = "m";
      sync();
      var add = el("button", "det-act", t("gl.add"));
      add.type = "submit";
      form.appendChild(add);
      var msg = el("div", "more qe-msg");
      msg.setAttribute("aria-live", "polite");
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var k = kSel.value, pv = pSel.value, num = parseFloat(String(tIn.value).replace(",", "."));
        var money = k === "in" || k === "sales";
        var tv = Math.round(money ? num * 100 : num);
        if (!(tv >= 1) || tv > 1e11 || GOAL_PERS[k].indexOf(pv) < 0) { msg.textContent = t("gl.need"); return; }
        var n = goalList();
        if (n.length >= max) { msg.textContent = t("gl.full", { n: max }); return; }
        var g = { k: k, p: pv, t: tv };
        if (k === "habit") { if (!hSel || !hSel.value) { msg.textContent = t("gl.need"); return; } g.h = hSel.value; }
        n.push(g);
        goalSave(n);
      });
      box.appendChild(form);
      box.appendChild(el("div", "more bt-hint", t("gl.hint")));
      box.appendChild(msg);
    }
    return box;
  }
  // Πίνακας proposal 3 (BR-TODAY-62): «Συγκέντρωση», the Timesheet timer
  // and Time's pomodoro from the Dashboard, tied to one of today's
  // tasks. The Dashboard never writes: Start, Stop and Pomodoro open
  // the apps with their own targets ({ startTimer }, { toggle },
  // { stopTimer }, Time's pomodoro pane) and they do the work.
  var focusRes = null, focusSeq = 0, focusTick = 0, FOCUS_TASKS = 12;
  function focusLoad(res) {
    var H = host(), my = ++focusSeq;
    if (!H || typeof H.timer !== "function" || wantIds().indexOf("focus") < 0) return;
    H.timer().then(function (o) {
      if (my !== focusSeq) return;
      var was = JSON.stringify(focusRes);
      focusRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(focusRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function hm(ms) {
    var m = Math.max(0, Math.floor(ms / 60000));
    return Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
  }
  function hms(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    return hm(sec * 1000) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60);
  }
  // The source key Timesheet keeps on the entry (todo:<task>, kanban:<card>).
  function focusSrc(r) {
    var parts = String(r.id == null ? "" : r.id).split("/"), id = "";
    if (r.app === "todo") id = parts[parts.length - 1];
    else if (r.app === "kanban") id = parts[1] || "";
    var k = r.app + ":" + id;
    return id && /^(todo|kanban):[A-Za-z0-9_.:-]{1,90}$/.test(k) ? k : "";
  }
  function focusTasks(res) {
    var g = res.groups || {}, out = [], seen = {};
    (g.overdue || []).concat(g.today || []).forEach(function (r) {
      if (!r || r.kind !== "task" || (r.app !== "todo" && r.app !== "kanban") || typeof r.title !== "string" || !r.title.trim()) return;
      var k = r.app + "|" + r.id;
      if (seen[k] || out.length >= FOCUS_TASKS) return;
      seen[k] = 1;
      out.push(r);
    });
    return out;
  }
  function focusPaint() {
    document.querySelectorAll(".focus-w .fc-el").forEach(function (n) {
      var st = +n.getAttribute("data-s");
      if (st > 0) n.textContent = hms(Date.now() - st);
    });
  }
  function focusWidget(it, res) {
    var H = host();
    if (!H || typeof H.timer !== "function") return null;
    var r = focusRes && focusRes.today === res.today ? focusRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "focus-w", t("w.focus"), r ? "timesheet" : "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r === null) { box.appendChild(el("div", "more", t("fc.none"))); return box; }
    function act(label, cls, fn) {
      var b = el("button", "chip fc-btn" + (cls ? " " + cls : ""), label);
      b.type = "button";
      b.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) fn(); });
      return b;
    }
    var row = el("div", "fc-row");
    if (r.run) {
      var what = [r.run.name, r.run.desc].filter(Boolean).join(" · ") || t("fc.noname");
      var now = el("div", "fc-now");
      now.appendChild(el("span", "fc-what", what));
      var elp = el("span", "fc-el", hms(Date.now() - r.run.s));
      elp.setAttribute("data-s", String(r.run.s));
      elp.setAttribute("role", "timer");
      elp.setAttribute("aria-label", t("fc.since", { t: hm((function (d) { return (d.getHours() * 60 + d.getMinutes()) * 60000; })(new Date(r.run.s))) }));
      now.appendChild(elp);
      box.appendChild(now);
      row.appendChild(act(t("fc.stop"), "primary", function () { H.open("timesheet", { stopTimer: true }); }));
      row.appendChild(act(t("fc.pomo"), "", function () { H.open("time", { pane: "pomodoro" }); }));
      if (!focusTick) focusTick = setInterval(focusPaint, 1000);
    } else {
      var tasks = focusTasks(res);
      var sel = el("select", "e-in fc-task");
      sel.setAttribute("aria-label", t("fc.task"));
      var o0 = el("option", "", t("fc.pick"));
      o0.value = "";
      sel.appendChild(o0);
      tasks.forEach(function (x, i) { var o = el("option", "", x.title); o.value = String(i); sel.appendChild(o); });
      var inp = el("input", "e-in fc-in");
      inp.type = "text";
      inp.maxLength = 200;
      inp.placeholder = t("fc.what");
      inp.setAttribute("aria-label", t("fc.what"));
      if (ui.fcText) inp.value = ui.fcText;
      sel.addEventListener("change", function () { var x = tasks[+sel.value]; if (sel.value !== "" && x) inp.value = x.title; });
      inp.addEventListener("input", function () { ui.fcText = inp.value; });
      if (tasks.length) box.appendChild(sel);
      box.appendChild(inp);
      row.appendChild(act(t("fc.start"), "primary", function () {
        var title = inp.value.replace(/\s+/g, " ").trim().slice(0, 200), x = sel.value !== "" ? tasks[+sel.value] : null;
        ui.fcText = "";
        if (!title) { H.open("timesheet", { toggle: true }); return; }
        var st = { title: title };
        var src = x && x.title === title ? focusSrc(x) : "";
        if (src) st.src = src;
        H.open("timesheet", { startTimer: st });
      }));
      row.appendChild(act(t("fc.pomo"), "", function () { H.open("time", { pane: "pomodoro" }); }));
      if (focusTick) { clearInterval(focusTick); focusTick = 0; }
    }
    box.appendChild(row);
    var day = r.goal ? t("fc.dayGoal", { d: hm(r.ms), g: hm(r.goal) }) : t("fc.day", { d: hm(r.ms) });
    var foot = el("div", "more fc-day", day);
    box.appendChild(foot);
    if (r.goal) {
      var bar = el("div", "fc-bar");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      var pc = Math.min(100, Math.round(r.ms / r.goal * 100));
      bar.setAttribute("aria-valuenow", String(pc));
      bar.setAttribute("aria-label", day);
      var fill = el("span", "fc-fill");
      fill.style.width = pc + "%";
      bar.appendChild(fill);
      box.appendChild(bar);
    }
    return box;
  }

  // ---------- Πίνακας proposal 9 (BR-TODAY-65): the week at a glance ----------
  // Today (with the late tasks) and the next six days side by side. A
  // to-do or an own event that does not repeat can be dragged onto
  // another day (mouse; a long press on touch; Alt+←/→ from the
  // keyboard); the app does it: To-Do moves the to-do with Undo
  // ({ later: { list, item, to } }), Calendar opens the event with
  // that day, saved on Save ({ postpone: { ev, date, to } }). The
  // Dashboard writes nothing.
  var GL_DAYS = 6, GL_SHOW = 5;
  var glanceRes = null, glanceSeq = 0, glDrag = false;
  function glanceLoad(res) {
    var H = host(), my = ++glanceSeq;
    if (!H || typeof H.days !== "function" || wantIds().indexOf("glance") < 0) return;
    H.days(GL_DAYS).then(function (o) {
      if (my !== glanceSeq) return;
      var was = JSON.stringify(glanceRes);
      glanceRes = { today: res.today, v: o && o.today === res.today && Array.isArray(o.rows) ? o.rows : [] };
      if (was !== JSON.stringify(glanceRes) && !editing && !glDrag && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  // How a row moves to another day, or null when it cannot.
  function glanceMove(r) {
    var tg = r && r.target;
    if (r.app === "todo" && r.kind === "task" && tg && typeof tg.list === "string" && typeof tg.item === "string") {
      return { k: "later", app: "todo", to: function (d) { return { later: { list: tg.list, item: tg.item, to: d } }; } };
    }
    if (r.app === "calendar") {
      var a = (r.acts || []).filter(function (x) { return x && x.k === "postpone" && x.target && x.target.postpone; })[0];
      if (a) return { k: "postpone", app: "calendar", to: function (d) { return { postpone: Object.assign({}, a.target.postpone, { to: d }) }; } };
    }
    return null;
  }
  function glanceLabel(d, i) {
    if (i === 0) return t("wg.today");
    if (i === 1) return t("wg.tomorrow");
    try { return new Date(d + "T12:00:00").toLocaleDateString(loc(), { weekday: "short", day: "numeric" }); }
    catch (e) { return d.slice(8, 10); }
  }
  function glanceDo(r, d, label) {
    var m = glanceMove(r), H = host();
    if (!m || !H || !d || d === r.due) return;
    say(t("wg.moved", { t: r.title, d: label }));
    H.act({ k: m.k, app: m.app, target: m.to(d) });
  }
  function glanceDayAt(x, y) {
    var n = document.elementFromPoint(x, y);
    n = n && n.closest ? n.closest(".wg-day") : null;
    return n;
  }
  function glanceDrag(chip, r, box, after) {
    var st = null, moved = false;
    function begin() {
      st.on = true; glDrag = true;
      chip.classList.add("wg-drag");
      box.classList.add("wg-dragging");
    }
    function mark(n) {
      box.querySelectorAll(".wg-day.drop").forEach(function (x) { if (x !== n) x.classList.remove("drop"); });
      if (n && box.contains(n)) n.classList.add("drop");
    }
    function mv(e) {
      if (!st || e.pointerId !== st.id) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.on) {
        if (st.touch) { if (Math.abs(dx) + Math.abs(dy) > 10) end(null); return; }   // a scroll
        if (Math.abs(dx) + Math.abs(dy) < 6) return;
        begin();
      }
      e.preventDefault();
      chip.style.transform = "translate(" + dx + "px," + dy + "px)";
      mark(glanceDayAt(e.clientX, e.clientY));
    }
    function end(e) {
      if (!st || (e && e.pointerId !== st.id)) return;
      clearTimeout(st.timer);
      var on = st.on;
      st = null; glDrag = false;
      document.removeEventListener("pointermove", mv, true);
      document.removeEventListener("pointerup", end, true);
      document.removeEventListener("pointercancel", end, true);
      chip.style.transform = "";
      chip.classList.remove("wg-drag");
      box.classList.remove("wg-dragging");
      mark(null);
      if (!on) return;
      moved = true;
      setTimeout(function () { moved = false; }, 0);
      var n = e && e.type === "pointerup" ? glanceDayAt(e.clientX, e.clientY) : null;
      if (n && box.contains(n)) glanceDo(r, n.getAttribute("data-day"), n.getAttribute("data-label"));
      after();
    }
    chip.addEventListener("pointerdown", function (e) {
      if (editing || st || (e.pointerType === "mouse" && e.button !== 0)) return;
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, touch: e.pointerType === "touch", timer: 0 };
      if (st.touch) st.timer = setTimeout(function () { if (st && !st.on) begin(); }, 450);
      document.addEventListener("pointermove", mv, true);
      document.addEventListener("pointerup", end, true);
      document.addEventListener("pointercancel", end, true);
    });
    chip.addEventListener("touchmove", function (e) { if (st && st.on) e.preventDefault(); }, { passive: false });
    chip.addEventListener("contextmenu", function (e) { if (st) e.preventDefault(); });
    return function () { return moved; };
  }
  function glanceWidget(it, res) {
    var H = host(), A = parentWin() && parentWin().OrosTodayAgg;
    if (!H || typeof H.days !== "function" || !A) return null;
    var rows = glanceRes && glanceRes.today === res.today ? glanceRes.v : undefined;
    var box = chartShell(it, "glance-w", t("w.glance"), "");
    if (rows === undefined) { box.appendChild(el("div", "more", t("wg.wait"))); return box; }
    var today = res.today, days = [];
    for (var i = 0; i <= GL_DAYS; i++) days.push(A.addDays(today, i));
    var grid = el("div", "wg-days");
    var all = ui.wgAll || (ui.wgAll = {});
    days.forEach(function (d, i) {
      var label = glanceLabel(d, i);
      var mine = rows.filter(function (r) { return i === 0 ? r.due <= d : r.due === d; }).sort(function (a, b) {
        var la = a.due < today ? 0 : 1, lb = b.due < today ? 0 : 1;
        if (la !== lb) return la - lb;
        if (a.time !== b.time) return a.time === null ? 1 : b.time === null ? -1 : a.time < b.time ? -1 : 1;
        return a.title.toLowerCase() < b.title.toLowerCase() ? -1 : 1;
      });
      var col = el("div", "wg-day" + (i === 0 ? " wg-now" : ""));
      col.setAttribute("data-day", d);
      col.setAttribute("data-label", label);
      col.setAttribute("role", "group");
      col.setAttribute("aria-label", label);
      var hd = el("div", "wg-head");
      hd.appendChild(el("span", "wg-name", label));
      if (mine.length) hd.appendChild(el("span", "wg-n", String(mine.length)));
      col.appendChild(hd);
      var ul = el("ul", "wg-list");
      mine.forEach(function (r, j) {
        if (j >= GL_SHOW && !all[d]) return;
        var li = el("li", "");
        var m = glanceMove(r), late = r.due < today;
        var c = el("button", "wg-chip" + (late ? " late" : "") + (r.kind === "event" ? " ev" : "") + (m ? " can" : ""));
        c.type = "button";
        if (r.time) c.appendChild(el("span", "time", r.time));
        c.appendChild(el("span", "wg-t", r.title));
        var info = appInfo(r.app);
        var tip = info.name + (late ? " · " + t("wg.late") : "") + (m ? " · " + t("wg.moveKey") : "");
        c.title = tip;
        c.setAttribute("aria-label", (r.time ? r.time + " " : "") + r.title + " · " + tip);
        var dragged = m ? glanceDrag(c, r, box, function () { if (last) render(); }) : null;
        c.addEventListener("click", function () { if (editing || (dragged && dragged())) return; H.open(r.app, r.target); });
        if (m) {
          c.setAttribute("aria-keyshortcuts", "Alt+ArrowLeft Alt+ArrowRight");
          c.addEventListener("keydown", function (e) {
            if (editing || !e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            e.preventDefault();
            var k = Math.max(0, Math.min(GL_DAYS, (late ? 0 : i) + (e.key === "ArrowRight" ? 1 : -1)));
            glanceDo(r, days[k], glanceLabel(days[k], k));
          });
        }
        li.appendChild(c);
        ul.appendChild(li);
      });
      if (mine.length > GL_SHOW && !all[d]) {
        var mb = el("button", "det-act wg-more", t("wg.more", { n: mine.length - GL_SHOW }));
        mb.type = "button";
        mb.setAttribute("aria-label", t("wg.moreN", { n: mine.length - GL_SHOW, d: label }));
        mb.addEventListener("click", function () { all[d] = true; render(); });
        var lm = el("li", "");
        lm.appendChild(mb);
        ul.appendChild(lm);
      }
      if (!mine.length) ul.appendChild(el("li", "wg-none", t("wg.none")));
      col.appendChild(ul);
      grid.appendChild(col);
    });
    box.appendChild(grid);
    if (editing) box.appendChild(el("div", "more", t("wg.hint")));
    return box;
  }

  // ---------- Πίνακας proposal 10 (BR-TODAY-67): orOS use ----------
  // Which apps you use and for how long, today or the last 7 days, from
  // Screen time on this device only (Chris 2026-12-21: the Dashboard may
  // read it here; never orOS Gate, the Assistant, Automations or sync).
  // Read only (rangeUse, no write); off = a line and Settings. Under
  // Sensitive work only the total. Next to «AI use».
  var USAGE_TOP = 5;
  function stHost() {
    var p = parentWin();
    try { return p && p.orosScreenTime && typeof p.orosScreenTime.rangeUse === "function" ? p.orosScreenTime : null; } catch (e) { return null; }
  }
  function usDur(secs) { return secs < 60 ? t("us.lt1") : dur(Math.round(secs / 60)); }
  function usageWidget(it, res) {
    var S = stHost(), H = host();
    if (!S || !H) return null;
    var n = ui.usN === 7 ? 7 : 1, u = null;
    try { u = S.rangeUse(n); } catch (e) { u = null; }
    if (!u) return null;
    var box = chartShell(it, "usage-w", t("w.usage"), "");
    var head = box.querySelector(".cash-head");
    function settings() { if (!editing) H.open("settings", { section: "screentime" }); }
    var set = el("button", "det-act cash-open", t("us.set"));
    set.type = "button";
    set.addEventListener("click", function (e) { e.stopPropagation(); settings(); });
    head.appendChild(set);
    if (!u.on) {
      box.appendChild(el("div", "more", t("us.off")));
      return box;
    }
    var g = el("div", "pd-pick");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", t("us.range"));
    [1, 7].forEach(function (v) {
      var b = el("button", "chip pd-k", t(v === 1 ? "us.today" : "us.week"));
      b.type = "button";
      b.setAttribute("aria-pressed", v === n ? "true" : "false");
      b.addEventListener("click", function (e) { e.stopPropagation(); if (editing || v === n) return; ui.usN = v; saveUi(); render(); });
      g.appendChild(b);
    });
    box.appendChild(g);
    box.appendChild(el("div", "cash-big", usDur(u.total)));
    if (n === 7 && u.days.length) {
      var top = Math.max.apply(null, u.days.map(function (d) { return d.total; }).concat([1]));
      var bars = el("div", "us-days");
      bars.setAttribute("aria-hidden", "true");
      u.days.forEach(function (d) {
        var c = el("span", "us-day");
        var f = el("span", "us-fill");
        f.style.height = Math.max(2, Math.round(d.total / top * 100)) + "%";
        c.appendChild(f);
        c.title = d.day + " · " + usDur(d.total);
        bars.appendChild(c);
      });
      box.appendChild(bars);
    }
    if (H.strict && H.strict()) { box.appendChild(el("div", "more", t("us.strict"))); return box; }
    var list = u.apps.slice(0, USAGE_TOP), max = list.length ? list[0].secs || 1 : 1;
    var ul = el("ul", "us-apps");
    list.forEach(function (a) {
      var nm = a.id === "~desk" ? t("us.desk") : a.id === "~sens" ? t("us.sens") : (a.name || appInfo(a.id).name || a.id);
      var li = el("li");
      var b = el("button", "us-app");
      b.type = "button";
      b.appendChild(el("span", "us-n", nm));
      b.appendChild(el("span", "us-t", usDur(a.secs)));
      var bar = el("span", "us-bar");
      var fill = el("span", "us-fill");
      fill.style.width = Math.max(2, Math.round(a.secs / max * 100)) + "%";
      bar.appendChild(fill);
      b.appendChild(bar);
      b.setAttribute("aria-label", t("us.app", { a: nm, d: usDur(a.secs) }));
      if (a.id.charAt(0) === "~") b.disabled = true;
      else b.addEventListener("click", function () { if (!editing) H.open(a.id); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (!list.length) ul.appendChild(el("li", "more", t("us.none")));
    box.appendChild(ul);
    box.appendChild(el("div", "more us-local", t("us.local")));
    return box;
  }

  // ---------- Πίνακας proposal 12 (BR-TODAY-66): your own cards ----------
  // A card "u:<n>" shows one number or one app's list, chosen in
  // Customise (its item options, device-local like the layout). Numbers:
  // the number row (this month and this year), the goal measures
  // (income, sales, orders, each habit; w/m/y) and per app how many are
  // late, today and in the next 7 days. Lists: an app's rows (late and
  // today, or the next 7 or 14 days). Read only; a tap opens the app.
  var CUST_KEY = /^[A-Za-z0-9._:~-]{1,60}$/, CUST_ROWS = 8;
  var custRes = null, custSeq = 0;
  function custItems() { return L.norm(layout).items.filter(function (x) { return L.isCust(x.id); }); }
  function custLoad(res) {
    var H = host(), my = ++custSeq;
    if (!H || typeof H.days !== "function" || !custItems().some(function (x) { return L.opt(x, "s") === "l" && L.opt(x, "d") && L.opt(x, "d") !== "0"; })) return;
    H.days(14).then(function (o) {
      if (my !== custSeq) return;
      var was = JSON.stringify(custRes);
      custRes = { today: res.today, v: o && o.today === res.today && Array.isArray(o.rows) ? o.rows : [] };
      if (was !== JSON.stringify(custRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  var GOAL_APP = { in: "budget", sales: "invoices", orders: "shop", habit: "habits" };
  // The numbers there are now: → [{ k, label, v, app, grp }]
  // An app's counts are listed when it has rows now or keep (the card's
  // own key) names it, so the list stays short.
  function custNums(res, keep) {
    var out = [], seen = {}, r = statsOf(res);
    function add(k, label, v, app, grp) {
      if (seen[k] || !CUST_KEY.test(k)) return;
      seen[k] = 1;
      out.push({ k: k, label: label, v: v, app: app, grp: grp });
    }
    if (r && !r.strict) {
      kpiTiles(r, "m").concat(kpiTiles(r, "ytd")).forEach(function (x) { add(x.k, t(x.k), x.v, x.app, "money"); });
      GOAL_KINDS.forEach(function (k) {
        var hs = k === "habit" ? (r.habits && Array.isArray(r.habits.list) ? r.habits.list : []) : [null];
        hs.forEach(function (h) {
          GOAL_PERS[k].forEach(function (p) {
            var g = { k: k, p: p };
            if (h) g.h = h.id;
            var x = goalNow(g, r, res.today);
            if (x) add("g:" + k + ":" + p + (h ? ":" + h.id : ""), goalName(g, x), goalFmt(x, x.v), GOAL_APP[k], "per");
          });
        });
      });
    }
    var g = res.groups || {}, cnt = {}, wk = {};
    function c(row, w) { if (row && row.app) { (cnt[row.app] = cnt[row.app] || { late: 0, today: 0 })[w]++; } }
    (g.overdue || []).forEach(function (row) { c(row, "late"); });
    (g.today || []).forEach(function (row) { c(row, "today"); });
    if (weekRes && weekRes.today === res.today) weekRes.list.forEach(function (x) { wk[x.id] = x.n; });
    (res.apps || []).filter(function (a) { return a.on; }).forEach(function (a) {
      if (!cnt[a.id] && !wk[a.id] && String(keep || "").indexOf("c:" + a.id + ":") !== 0) return;
      var n = cnt[a.id] || { late: 0, today: 0 };
      add("c:" + a.id + ":late", t("cu.late", { a: a.name }), String(n.late), a.id, "count");
      add("c:" + a.id + ":today", t("cu.today", { a: a.name }), String(n.today), a.id, "count");
      add("c:" + a.id + ":week", t("cu.week", { a: a.name }), String(wk[a.id] || 0), a.id, "count");
    });
    return out;
  }
  // One app's rows for the card: late and today from the summary, or
  // the next 7 / 14 days from host days(14). undefined = still reading.
  function custRows(res, app, d) {
    var g = res.groups || {};
    if (!d || d === "0") return (g.overdue || []).concat(g.today || []).filter(function (r) { return r.app === app && r.kind !== "info"; });
    var rows = custRes && custRes.today === res.today ? custRes.v : undefined;
    if (rows === undefined) return undefined;
    var A = parentWin() && parentWin().OrosTodayAgg, lastDay = A ? A.addDays(res.today, +d) : res.today;
    return rows.filter(function (r) { return r.app === app && r.due <= lastDay; });
  }
  function custName(it, res) {
    if (it.name) return it.name;
    var s = L.opt(it, "s");
    if (s === "n" && res) {
      var x = custNums(res, L.opt(it, "k")).filter(function (n) { return n.k === L.opt(it, "k"); })[0];
      if (x) return x.label;
    }
    if (s === "l" && L.opt(it, "a")) return t("cu.listOf", { a: appInfo(L.opt(it, "a")).name, d: t("cu.d" + (L.opt(it, "d") || "0")) });
    return t("w.cust");
  }
  function custWidget(it, res) {
    var H = host();
    if (!H) return null;
    var s = L.opt(it, "s"), title = custName(it, res);
    var box = chartShell(it, "cust-w", title, "");
    if (s === "n" && L.opt(it, "k")) {
      var r = statsOf(res), k = L.opt(it, "k");
      var x = custNums(res, k).filter(function (n) { return n.k === k; })[0];
      if (!x) { box.appendChild(el("div", "more", r === undefined && !/^c:/.test(k) ? t("cs.wait") : r && r.strict ? t("k.strict") : t("cu.gone"))); return box; }
      var b = el("button", "cust-num");
      b.type = "button";
      b.appendChild(el("span", "cash-big", x.v));
      b.setAttribute("aria-label", t("k.open", { k: x.label, v: x.v, app: appInfo(x.app).name }));
      b.addEventListener("click", function () { if (!editing) H.open(x.app); });
      box.appendChild(b);
      return box;
    }
    if (s === "l" && L.opt(it, "a")) {
      var app = L.opt(it, "a"), rows = custRows(res, app, L.opt(it, "d"));
      if (rows === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
      var head = box.querySelector(".cash-head"), open = el("button", "det-act cash-open", t("cs.open"));
      open.type = "button";
      open.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) H.open(app); });
      head.appendChild(open);
      var ul = el("ul", "rows");
      rows.slice(0, CUST_ROWS).forEach(function (r) { ul.appendChild(rowEl(r, !!(r.due && r.due < res.today), res.today)); });
      if (!rows.length) ul.appendChild(el("li", "more w-none", t("cu.none")));
      box.appendChild(ul);
      if (rows.length > CUST_ROWS) box.appendChild(el("div", "more", t("cu.moreN", { n: rows.length - CUST_ROWS })));
      return box;
    }
    box.appendChild(el("div", "more", t("cu.unset")));
    return box;
  }
  // Customise: what the card shows (selects; a change re-draws).
  function custTools(it, more) {
    if (!L.isCust(it.id) || !last) return;
    function sel(k, label, opts, val, groups) {
      var lab = el("label", "e-opt");
      lab.appendChild(el("span", "e-opt-k", label));
      var s0 = el("select", "e-in opt-" + k);
      s0.setAttribute("aria-label", t("e.opt", { k: label, w: custName(it, last) }));
      var o0 = el("option", "", k === "d" ? t("cu.d0") : t("cu.pick"));
      o0.value = "";
      s0.appendChild(o0);
      var gs = {};
      opts.forEach(function (o) {
        var parent = s0;
        if (groups && o[2]) {
          if (!gs[o[2]]) { gs[o[2]] = el("optgroup"); gs[o[2]].label = t("cu.g." + o[2]); s0.appendChild(gs[o[2]]); }
          parent = gs[o[2]];
        }
        var op = el("option", "", o[1]);
        op.value = o[0];
        parent.appendChild(op);
      });
      s0.value = val;
      s0.addEventListener("change", function () {
        setLayout(L.setOpt(layout, it.id, k, s0.value));
        if (last) { custLoad(last); statsLoad(last); }
        render();
        focusLater(it.id, "opt-" + k);
      });
      lab.appendChild(s0);
      more.appendChild(lab);
    }
    var s = L.opt(it, "s");
    sel("s", t("cu.what"), [["n", t("cu.num")], ["l", t("cu.list")]], s);
    if (s === "n") {
      sel("k", t("cu.num"), custNums(last, L.opt(it, "k")).map(function (x) { return [x.k, x.label + " (" + x.v + ")", x.grp]; }), L.opt(it, "k"), true);
    } else if (s === "l") {
      sel("a", t("cu.app"), (last.apps || []).filter(function (a) { return a.on; }).map(function (a) { return [a.id, a.name]; }), L.opt(it, "a"));
      sel("d", t("cu.days"), [["7", t("cu.d7")], ["14", t("cu.d14")]], L.opt(it, "d"));
    }
  }

  // ---------- Πίνακας proposal 14 (BR-TODAY-69): orders to send ----------
  // The shop's orders waiting to be sent (WooCommerce "processing"),
  // read live through Connected services (host.ship, kept 5 minutes):
  // number, date, items and total, never a customer's name. A row opens
  // Stock's shop window at that order, where Record the sale (stock
  // down) and Completed are; without Stock, the Shop app. Read only.
  var shipRes, shipSeq = 0;
  function shipLoad(res, fresh) {
    var H = host(), my = ++shipSeq;
    if (!H || typeof H.ship !== "function" || wantIds().indexOf("ship") < 0) return;
    H.ship(!!fresh).then(function (o) {
      if (my !== shipSeq) return;
      var was = JSON.stringify(shipRes);
      shipRes = { today: res.today, v: o || null };
      if ((fresh || was !== JSON.stringify(shipRes)) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function shipDate(at, today) {
    var d = String(at || "").slice(0, 10);
    if (d === today) return t("today");
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (!m) return "";
    try { return new Date(+m[1], +m[2] - 1, +m[3], 12).toLocaleDateString(loc(), { day: "numeric", month: "short" }); } catch (e) { return d; }
  }
  function shipWidget(it, res) {
    var H = host();
    if (!H || typeof H.ship !== "function") return null;
    var r = shipRes ? shipRes.v : undefined;
    if (r === null && !editing) return null;            // no shop connected
    var stock = (res.apps || []).some(function (a) { return a.id === "stock"; });
    function go(acct, order) {
      if (editing) return;
      if (stock) H.open("stock", order ? { view: "shop", tab: "orders", acct: acct, order: order } : { view: "shop", tab: "orders", acct: acct });
      else H.open("shop");
    }
    var box = chartShell(it, "ship-w", t("w.ship"), "");
    var head = box.querySelector(".cash-head");
    var again = el("button", "det-act cash-open", t("sh.again"));
    again.type = "button";
    again.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) { shipRes = undefined; render(); shipLoad(res, true); } });
    head.appendChild(again);
    if (r === undefined) { box.appendChild(el("div", "more", t("sh.wait"))); return box; }
    if (r === null) { box.appendChild(el("div", "more", t("d.ship"))); return box; }
    if (r.strict) { box.appendChild(el("div", "more", t("sh.strict"))); return box; }
    var shops = r.shops || [], total = 0, many = shops.length > 1;
    shops.forEach(function (s) { total += s.list.length; });
    var big = el("div", "cash-big", total ? t("sh.n", { n: total + (shops.some(function (s) { return s.more; }) ? "+" : "") }) : t("sh.none"));
    box.appendChild(big);
    var cap = it.size === "S" ? 3 : it.size === "M" ? 6 : 12;
    shops.forEach(function (s) {
      var name = s.name || t("sh.shop");
      if (s.err) { box.appendChild(el("div", "more warn", t(s.err === "keys" ? "sh.keys" : "sh.err", { s: name }))); return; }
      if (!s.list.length) return;
      if (many) box.appendChild(el("div", "ship-shop", name));
      var ul = el("ul", "ship-list");
      s.list.slice(0, cap).forEach(function (o) {
        var li = el("li");
        var b = el("button", "ship-row");
        b.type = "button";
        var d = shipDate(o.at, res.today), a = cashMoney(o.total, o.cur);
        b.appendChild(el("span", "ship-no", "#" + o.no));
        b.appendChild(el("span", "ship-d", d));
        b.appendChild(el("span", "ship-n", t("sh.items", { n: o.n })));
        b.appendChild(el("span", "ship-a", a));
        b.setAttribute("aria-label", t("sh.row", { no: o.no, d: d, n: o.n, a: a }));
        b.title = t("sh.hint");
        // OPEN-1: the order's own page in the shop, or Stock in orOS
        var site = typeof H.orderUrl === "function" ? H.orderUrl(s.acct, o.id) : "";
        b.addEventListener("click", function () {
          if (editing) return;
          if (!site) { go(s.acct, o.id); return; }
          var old = li.querySelector(".ship-go");
          if (old) { old.remove(); return; }
          var m = el("div", "det-acts ship-go");
          var w = el("button", "det-act", t("sh.site"));
          w.type = "button";
          w.addEventListener("click", function (e) { e.stopPropagation(); try { window.open(site, "_blank", "noopener,noreferrer"); } catch (er) {} });
          m.appendChild(w);
          var k = el("button", "det-act", t(stock ? "sh.stock" : "sh.inShop"));
          k.type = "button";
          k.addEventListener("click", function (e) { e.stopPropagation(); go(s.acct, o.id); });
          m.appendChild(k);
          li.appendChild(m);
          w.focus();
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (s.more || s.list.length > cap) {
        var m = el("button", "det-act ship-more", t("sh.more"));
        m.type = "button";
        m.addEventListener("click", function () { go(s.acct, 0); });
        box.appendChild(m);
      }
    });
    if (total && it.size !== "S") box.appendChild(el("div", "more", t("sh.hint")));
    return box;
  }

  // ---------- Πίνακας proposal 20 (BR-TODAY-70): your sites ----------
  // Each site's health, from the attention items its orOS Connect
  // digest sends (Shop's last read, today/ext.js sites(); orOS Connect
  // 1.8.0): updates (core, plugins, themes, PHP), backup, SSL, errors
  // (fatal errors, paused extensions) and Site Health. A row with a
  // warning opens the site's own admin page in a new tab. Nothing is
  // asked of the site here; Refresh asks Shop for a read. Read only.
  var SITE_CHECKS = [
    ["upd", ["orc-updates-core", "orc-updates-plugins", "orc-updates-themes", "orc-php-eol"]],
    ["bak", ["orc-backup-old", "orc-backup-none"]],
    ["ssl", ["orc-ssl-expiry"]],
    ["err", ["orc-fatal-errors", "orc-paused-extensions"]],
    ["hlt", ["orc-health-critical"]]
  ];
  // A site's cleaned attention list → [{ c, list }] in SITE_CHECKS order.
  function siteChecks(att) {
    return SITE_CHECKS.map(function (c) {
      return { c: c[0], list: (att || []).filter(function (s) {
        return c[1].some(function (k) { return s.id === k || s.id.indexOf(k + "-") === 0; });
      }) };
    });
  }
  function sitesWidget(it, res) {
    var X = window.OrosTodayExt, ctx = attnCtx();
    if (!X || typeof X.sites !== "function" || !X.allowed(ctx)) return null;
    var list = X.sites();
    if (!list.length && !editing) return null;
    var box = chartShell(it, "sites-w", t("w.sites"), "");
    if (!list.length) { box.appendChild(el("div", "more", t("si.none"))); return box; }
    var anyOld = false;
    list.slice(0, it.size === "S" ? 1 : 6).forEach(function (s) {
      var age = X.ageOf(s.m);
      if (age) anyOld = true;
      var sec = el("div", "site-b" + (age ? " x-" + age : ""));
      var hd = el("div", "site-h");
      hd.appendChild(el("span", "site-n", s.site));
      if (s.m) hd.appendChild(el("span", "site-at" + (age === "stale" ? " late" : ""), X.when(ctx, s.m)));
      sec.appendChild(hd);
      var ul = el("ul", "site-checks");
      siteChecks(s.att).forEach(function (c) {
        var top = c.list[0], li = el("li");
        var b = el("button", "site-c" + (top ? " lv-" + top.level : " ok"));
        b.type = "button";
        var st = top ? (c.list.length > 1 ? top.title + " +" + (c.list.length - 1) : top.title) : t("si.ok");
        b.appendChild(el("span", "site-k", t("si." + c.c)));
        b.appendChild(el("span", "site-s", st));
        if (top && top.why && it.size !== "S") b.appendChild(el("span", "site-w", top.why));
        b.setAttribute("aria-label", t("si.row", { c: t("si." + c.c), s: st }));
        var link = top && (top.link || (c.list.filter(function (x) { return x.link; })[0] || {}).link);
        if (link) {
          b.title = t("si.open");
          b.addEventListener("click", function () { if (!editing) X.openUrl(link); });
        } else b.disabled = true;
        li.appendChild(b);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      box.appendChild(sec);
    });
    var f = el("div", "det-acts x-foot");
    f.appendChild(el("span", "more", t("si.need")));
    if (anyOld) f.appendChild(X.refreshBtn(ctx));
    box.appendChild(f);
    return box;
  }

  // ---------- Πίνακας proposal 21 (BR-TODAY-71): creators' shares ----------
  // What each shop still owes its creators (Revenue Splitter, the digest's
  // splits from Shop's last read, today/ext.js splits()). A name opens
  // Shop's Partners tab at that creator; Paid opens a new expense in
  // Budget with the note and the amount filled in (budget newTx), saved
  // only there. Money follows Hide amounts; Sensitive work hides it.
  function rsWidget(it, res) {
    var X = window.OrosTodayExt, ctx = attnCtx(), H = host();
    if (!H || !X || typeof X.splits !== "function") return null;
    var shops = X.splits(ctx);
    if (!shops.length && !editing) return null;
    var box = chartShell(it, "rs-w", t("w.rs"), "");
    if (!shops.length) { box.appendChild(el("div", "more", t("d.rs"))); return box; }
    if (H.strict && H.strict()) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    var budget = (res.apps || []).some(function (a) { return a.id === "budget"; });
    var cap = it.size === "S" ? 3 : it.size === "M" ? 5 : 10, many = shops.length > 1, any = false;
    shops.forEach(function (s) {
      var cur = s.cur || "EUR", owed = s.rows.filter(function (r) { return r.rem > 0; }), sum = 0;
      owed.forEach(function (r) { sum += r.rem; });
      if (many) box.appendChild(el("div", "ship-shop", s.site || s.acct));
      if (!owed.length) { box.appendChild(el("div", "more", t("rs.none"))); return; }
      any = true;
      box.appendChild(el("div", "cash-big", t("rs.owed", { a: cashMoney(sum, cur) })));
      var ul = el("ul", "rs-list");
      owed.slice(0, cap).forEach(function (r) {
        var li = el("li", "rs-row"), a = cashMoney(r.rem, cur), p = cashMoney(r.pay, cur);
        var nb = el("button", "rs-n");
        nb.type = "button";
        nb.appendChild(el("span", "rs-name", r.n));
        nb.appendChild(el("span", "rs-a", a));
        if (it.size !== "S") nb.appendChild(el("span", "rs-p", t("rs.payd", { p: p })));
        nb.setAttribute("aria-label", t("rs.row", { n: r.n, a: a, p: p }));
        nb.addEventListener("click", function () { if (!editing) H.open("shop", { shop: s.acct, view: "partners", q: r.n }); });
        li.appendChild(nb);
        if (budget) {
          var pb = el("button", "det-act rs-pay", t("rs.paid"));
          pb.type = "button";
          pb.title = t("rs.hint");
          pb.setAttribute("aria-label", t("rs.paidTo", { n: r.n }));
          pb.addEventListener("click", function () {
            if (!editing) H.open("budget", { newTx: { n: t("rs.note", { n: r.n }), a: r.rem } });
          });
          li.appendChild(pb);
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (owed.length > cap) {
        var m = el("button", "det-act ship-more", t("rs.more", { n: owed.length - cap }));
        m.type = "button";
        m.addEventListener("click", function () { if (!editing) H.open("shop", { shop: s.acct, view: "partners" }); });
        box.appendChild(m);
      }
    });
    if (any && budget && it.size !== "S") box.appendChild(el("div", "more", t("rs.hint")));
    return box;
  }

  // ---------- Πίνακας proposal 26 (BR-TODAY-72): to invoice ----------
  // Timesheet's time and extra charges not invoiced yet, per client
  // (host.unbilled → provider unbilled, the To invoice tab's own sums).
  // Invoice now = Timesheet { tab: "bill", invoice: cid }: Billing's new
  // invoice for that client, filled, saved only on Save (W17). Read only.
  var billRes, billSeq = 0;
  function billLoad(res) {
    var H = host(), my = ++billSeq;
    if (!H || typeof H.unbilled !== "function" || wantIds().indexOf("bill") < 0) return;
    H.unbilled().then(function (o) {
      if (my !== billSeq) return;
      var was = JSON.stringify(billRes);
      billRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(billRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function billWidget(it, res) {
    var H = host();
    if (!H || typeof H.unbilled !== "function") return null;
    var r = billRes ? billRes.v : undefined;
    if (r === null && !editing) return null;            // no Timesheet
    if (r && !r.strict && !r.rows.length && !editing) return null;
    var box = chartShell(it, "bill-w", t("w.bill"), "timesheet");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r === null) { box.appendChild(el("div", "more", t("d.bill"))); return box; }
    if (r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    if (!r.rows.length) { box.appendChild(el("div", "more", t("bi.none"))); return box; }
    var inv = (res.apps || []).some(function (a) { return a.id === "invoices"; }), sum = 0;
    r.rows.forEach(function (x) { sum += x.amount; });
    box.appendChild(el("div", "cash-big", t("bi.total", { a: cashMoney(sum, r.cur) })));
    var cap = it.size === "S" ? 2 : it.size === "M" ? 4 : 10;
    var ul = el("ul", "rs-list");
    r.rows.slice(0, cap).forEach(function (x) {
      var li = el("li", "rs-row"), c = x.name || t("bi.noCli"), a = cashMoney(x.amount, r.cur);
      var tm = x.ms > 0 ? dur(Math.round(x.ms / 60000)) : "", d = shipDate(x.since, res.today);
      var nb = el("button", "rs-n");
      nb.type = "button";
      nb.appendChild(el("span", "rs-name", c));
      nb.appendChild(el("span", "rs-a", a));
      if (it.size !== "S") nb.appendChild(el("span", "rs-p", [tm, d ? t("bi.since", { d: d }) : ""].filter(Boolean).join(" · ")));
      nb.setAttribute("aria-label", t("bi.row", { c: c, t: tm || "0", a: a, d: d || "—" }));
      nb.addEventListener("click", function () { if (!editing) H.open("timesheet", { tab: "bill" }); });
      li.appendChild(nb);
      if (inv) {
        var pb = el("button", "det-act rs-pay", t("bi.inv"));
        pb.type = "button";
        pb.title = t("bi.hint");
        pb.setAttribute("aria-label", t("bi.invTo", { c: c }));
        pb.addEventListener("click", function () { if (!editing) H.open("timesheet", { tab: "bill", invoice: x.cid }); });
        li.appendChild(pb);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (r.rows.length > cap) {
      var m = el("button", "det-act ship-more", t("bi.more", { n: r.rows.length - cap }));
      m.type = "button";
      m.addEventListener("click", function () { if (!editing) H.open("timesheet", { tab: "bill" }); });
      box.appendChild(m);
    }
    if (inv && it.size !== "S") box.appendChild(el("div", "more", t("bi.hint")));
    return box;
  }

  // ---------- Πίνακας proposal 15 (BR-TODAY-73): pre-orders ----------
  // Each shop's pre-order titles (digest dates.pre, Shop's last read,
  // ext.js preorders()) with the copies and orders so far (titles rows),
  // beside the title's print run from Publishing (host.runs, matched by
  // the format's shop product). A title opens in Publishing when it is
  // there, else Shop. Read only.
  var preRuns = [], preSeq = 0;
  function preLoad(res) {
    var H = host(), my = ++preSeq;
    if (!H || typeof H.runs !== "function" || wantIds().indexOf("pre") < 0) return;
    H.runs().then(function (l) {
      if (my !== preSeq) return;
      var was = JSON.stringify(preRuns);
      preRuns = Array.isArray(l) ? l : [];
      if (was !== JSON.stringify(preRuns) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function preTitle(pid) {
    for (var i = 0; i < preRuns.length; i++) if (preRuns[i].pids.indexOf(pid) >= 0) return preRuns[i];
    return null;
  }
  function preWidget(it, res) {
    var X = window.OrosTodayExt, ctx = attnCtx(), H = host();
    if (!H || !X || typeof X.preorders !== "function") return null;
    var shops = X.preorders(ctx);
    if (!shops.length && !editing) return null;
    var box = chartShell(it, "pre-w", t("w.pre"), "");
    if (!shops.length) { box.appendChild(el("div", "more", t("d.pre"))); return box; }
    var cap = it.size === "S" ? 2 : it.size === "M" ? 4 : 10, many = shops.length > 1, pub = (res.apps || []).some(function (a) { return a.id === "publish"; });
    shops.forEach(function (s) {
      if (many) box.appendChild(el("div", "ship-shop", s.site || s.acct));
      var ul = el("ul", "pre-list");
      s.rows.slice(0, cap).forEach(function (r) {
        var ti = preTitle(r.id), run = ti ? ti.run : 0, li = el("li");
        var b = el("button", "pre-row");
        b.type = "button";
        var copies = t("pr.copies", { n: r.q }), runTx = run ? t("pr.run", { n: run }) : t("pr.noRun");
        b.appendChild(el("span", "pre-t", r.n));
        b.appendChild(el("span", "pre-q" + (run && r.q > run ? " over" : ""), copies + " · " + runTx));
        if (run) {
          var bar = el("span", "us-bar" + (r.q > run ? " over" : ""));
          var fill = el("span", "us-fill");
          fill.style.width = Math.max(2, Math.min(100, Math.round(r.q / run * 100))) + "%";
          bar.appendChild(fill);
          b.appendChild(bar);
        }
        if (it.size !== "S") {
          var bits = [r.r ? t("pr.rel", { d: shipDate(r.r, res.today) }) : t("pr.tba")];
          if (r.pe) bits.push(t("pr.end", { d: shipDate(r.pe, res.today) }));
          if (r.o) bits.push(t("pr.orders", { n: r.o }));
          b.appendChild(el("span", "pre-m", bits.join(" · ")));
        }
        b.setAttribute("aria-label", t("pr.row", { t: r.n, c: copies, r: runTx }) + (run && r.q > run ? ". " + t("pr.over") : ""));
        if (ti && pub && !run) b.title = t("pr.setRun");
        b.addEventListener("click", function () {
          if (editing) return;
          if (ti && pub) H.open("publish", { title: ti.id });
          else H.open("shop", { shop: s.acct, view: "products" });
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    });
    return box;
  }

  // ---------- Πίνακας proposal 16 (BR-TODAY-74): runs out soon ----------
  // Stock's products that run out within 90 days at the pace of the last
  // 30 (host.runout → provider runout). A name opens the product in
  // Stock; Kanban card opens Kanban's quick add with "Reprint / reorder:
  // <name>" and a note filled in, due a week before the day it runs out
  // ({ asNew }): added only on Enter there. Read only.
  var roRes, roSeq = 0;
  function runoutLoad(res) {
    var H = host(), my = ++roSeq;
    if (!H || typeof H.runout !== "function" || (wantIds().indexOf("runout") < 0 && wantIds().indexOf("consign") < 0)) return;   // Λ13: consignments warn of a reprint too
    H.runout().then(function (o) {
      if (my !== roSeq) return;
      var was = JSON.stringify(roRes);
      roRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(roRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function roQty(q) {
    try { return new Intl.NumberFormat(loc(), { maximumFractionDigits: 3 }).format(q / 1000); } catch (e) { return String(q / 1000); }
  }
  function roDue(today, days) {
    var A = parentWin() && parentWin().OrosTodayAgg;
    try { return A ? A.addDays(today, Math.max(0, days - 7)) : ""; } catch (e) { return ""; }
  }
  function runoutWidget(it, res) {
    var H = host();
    if (!H || typeof H.runout !== "function") return null;
    var r = roRes ? roRes.v : undefined;
    if ((r === null || (r && !r.length)) && !editing) return null;
    var box = chartShell(it, "ro-w", t("w.runout"), "stock");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r === null) { box.appendChild(el("div", "more", t("d.runout"))); return box; }
    if (!r.length) { box.appendChild(el("div", "more", t("ro.none"))); return box; }
    var kb = (res.apps || []).some(function (a) { return a.id === "kanban"; });
    var cap = it.size === "S" ? 3 : it.size === "M" ? 5 : 10;
    var ul = el("ul", "rs-list");
    r.slice(0, cap).forEach(function (x) {
      var li = el("li", "rs-row"), q = roQty(x.q);
      var d = x.out ? t("ro.d0") : x.days === 1 ? t("ro.d1") : t("ro.days", { n: x.days });
      var nb = el("button", "rs-n");
      nb.type = "button";
      nb.appendChild(el("span", "rs-name", x.n));
      nb.appendChild(el("span", "rs-a" + (x.days <= 14 ? " late" : ""), d));
      if (it.size !== "S") nb.appendChild(el("span", "rs-p", t("ro.left", { q: q })));
      nb.setAttribute("aria-label", t("ro.row", { n: x.n, q: q, d: d }));
      nb.addEventListener("click", function () { if (!editing) H.open("stock", { item: x.id }); });
      li.appendChild(nb);
      if (kb) {
        var cb = el("button", "det-act rs-pay", t("ro.card"));
        cb.type = "button";
        cb.title = t("ro.hint");
        cb.setAttribute("aria-label", t("ro.cardFor", { n: x.n }));
        cb.addEventListener("click", function () {
          if (editing) return;
          var nv = { title: t("ro.title", { n: x.n }), note: t("ro.notes", { q: q, d: x.days }) }, due = roDue(res.today, x.days);
          if (due) nv.due = due;
          H.open("kanban", { asNew: nv });
        });
        li.appendChild(cb);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (kb && it.size !== "S") box.appendChild(el("div", "more", t("ro.hint")));
    return box;
  }

  // ---------- Πίνακας BR-TODAY-75: the shop's sales per day ----------
  // Store Pulse 1.10.0 / orOS Connect 1.9.0 sales.daily (Shop's last
  // read, shop provider stats daily): gross per day for the last 28 (M)
  // or 56 days (L, F), this week against the one before, the best day.
  // A shop on an older Store Pulse gets one line. Read only.
  function dailyAt(s, i) {
    var d = new Date(s + "T12:00:00");
    d.setDate(d.getDate() + i);
    return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function dailyWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "daily-w", t("w.daily"), "shop");
    var st = chartState(box, r, function (v) { return v.shop && (v.shop.shops || []).some(function (x) { return x.daily || x.dailyErr; }); });
    if (st !== false) return st;
    var want = it.size === "M" ? 28 : 56;
    r.shop.shops.forEach(function (x) {
      if (r.shop.shops.length > 1 && (x.daily || x.dailyErr)) box.appendChild(el("div", "day-head", x.a));
      if (!x.daily) { if (x.dailyErr) box.appendChild(el("div", "more", t("dy.need", { s: x.a }))); return; }
      var cur = x.cur || "EUR", n = Math.min(want, x.daily.g.length), off = x.daily.g.length - n;
      var g = x.daily.g.slice(off), o = x.daily.o.slice(off), sum = function (a, i, j) { var v = 0; for (var k = Math.max(0, i); k < j; k++) v += a[k] || 0; return v; };
      var l7 = sum(g, n - 7, n), p7 = sum(g, n - 14, n - 7), lo = sum(o, n - 7, n);
      box.appendChild(el("div", "more", t("dy.last7", { a: cashMoney(l7, cur), o: lo }) + (n >= 14 ? " · " + t("dy.prev7", { a: cashMoney(p7, cur) }) : "")));
      var hi = 1, best = -1;
      g.forEach(function (v, i) { if (v > hi) { hi = v; best = i; } });
      var W = 600, Hh = 120, top = 6, base = 100, slot = W / n, bw = Math.max(2, slot * 0.7);
      var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + Hh, class: "flow-chart daily-chart", role: "img", "aria-label": t("dy.aria", { n: n }) });
      g.forEach(function (v, i) {
        var day = dailyAt(x.daily.s, off + i), xx = i * slot + slot / 2, hh = (base - top) * Math.max(0, v) / hi;
        var rc = svgEl("rect", { x: (xx - bw / 2).toFixed(1), y: (base - hh).toFixed(1), width: bw.toFixed(1), height: Math.max(0, hh).toFixed(1), rx: 1,
                                class: "bar-in" + (i >= n - 7 ? " now" : "") });
        var tt = svgEl("title");
        tt.textContent = t("dy.day", { d: dayShort(day), a: cashMoney(v, cur), o: o[i] || 0 });
        rc.appendChild(tt);
        svg.appendChild(rc);
        if (i % 7 === (n - 1) % 7) {
          var lab = svgEl("text", { x: xx.toFixed(1), y: Hh - 4, "text-anchor": i === n - 1 ? "end" : "middle", class: "bar-lab" + (i === n - 1 ? " now" : "") });
          lab.textContent = dayShort(day);
          svg.appendChild(lab);
        }
      });
      box.appendChild(svg);
      if (best >= 0) box.appendChild(el("div", "more", t("dy.best", { d: dayShort(dailyAt(x.daily.s, off + best)), a: cashMoney(g[best], cur) })));
    });
    staleNote(box, r.shop.shops);
    return box;
  }

  // ---------- Πίνακας proposals 18 and 19 (BR-TODAY-87): coupons and abandoned carts ----------
  // Store Pulse 1.11.0 through orOS Connect 1.10.0 (shop provider
  // stats coupons / carts): the active coupons by code with their uses,
  // discount, uses left and last day; the carts left with products,
  // counted by the shop without any personal data (counts and value).
  // Read only, no action: the shop's own admin handles coupons.
  function cpErr(box, x, key, old) {
    var e = x[key];
    box.appendChild(el("div", "more", t(e === "sp_carts_off" ? "ct.off" : e === "sp_no_sessions" ? "ct.nos" : old)));
  }
  function couponsWidget(it, res) {
    var r = statsOf(res), H = host() || {};
    var box = chartShell(it, "cp-w", t("w.coupons"), "");
    var st = chartState(box, r, function (v) { return v.shop && (v.shop.shops || []).some(function (x) { return x.coupons || x.couponsErr; }); });
    if (st !== false) return st;
    var today = res.today || "", soon = "";
    try { var d = new Date(today + "T12:00:00"); d.setDate(d.getDate() + 14); soon = d.toISOString().slice(0, 10); } catch (e) {}
    var shops = r.shop.shops.filter(function (x) { return x.coupons || x.couponsErr; });
    shops.forEach(function (x) {
      var name = x.site || x.a, cur = x.cur || "EUR";
      if (shops.length > 1) box.appendChild(el("div", "day-head", name));
      if (!x.coupons) { cpErr(box, x, "couponsErr", "cp.old"); return; }
      if (!x.coupons.length) { box.appendChild(el("div", "more", t("cp.none"))); return; }
      var ul = el("ul", "cp-list"), max = it.size === "S" ? 3 : it.size === "M" ? 6 : 20;
      x.coupons.slice(0, max).forEach(function (c) {
        var li = el("li", "cp-row");
        var off = c.t === "percent" ? "−" + (c.a / 100).toLocaleString(loc()) + " %" : c.a ? "−" + cashMoney(c.a, cur) : "";
        li.appendChild(el("span", "cp-c", c.c));
        li.appendChild(el("span", "cp-a", off));
        li.appendChild(el("span", "cp-u", c.um === 1 ? t("cp.use1") : t("cp.use", { n: c.um })));
        var sub = [];
        if (it.size !== "S") {
          if (c.uy) sub.push(t("cp.yr", { n: c.uy }));
          if (c.dm) sub.push(t("cp.disc", { a: cashMoney(c.dm, cur) }));
        }
        if (c.lf >= 0) sub.push(c.lf === 1 ? t("cp.left1") : t("cp.left", { n: c.lf }));
        var late = c.ex && soon && c.ex <= soon;
        if (c.ex) sub.push(t(late ? "cp.soon" : "cp.ends", { d: cnDate(c.ex) }));
        if (sub.length) li.appendChild(el("span", "cp-p" + (late || c.lf === 0 ? " late" : ""), sub.join(" · ")));
        // OPEN-2: the coupon in the shop's own list, or the Shop app
        var u = typeof H.couponUrl === "function" ? H.couponUrl(x.a, c.c) : "";
        goRow(li, t("cp.go", { c: c.c }), u ? [[t("cp.site"), function () { openWeb(u); }], [t("sh.inShop"), openShop]] : null, openShop);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      var all = typeof H.couponUrl === "function" ? H.couponUrl(x.a, "") : "";
      if (all && it.size !== "S") box.appendChild(actBtn(t("cp.all"), function () { openWeb(all); }));
    });
    staleNote(box, shops);
    return box;
  }
  // OPEN-2: a row that opens what it is about. One way opens at once,
  // several show a small menu under the row (as Orders to send).
  function openWeb(u) { var X = window.OrosTodayExt; if (!editing && u && X && typeof X.openUrl === "function") X.openUrl(u); }
  function openShop() { var H = host(); if (!editing && H) H.open("shop"); }
  function actBtn(label, fn) { var b = el("button", "det-act", label); b.type = "button"; b.addEventListener("click", function (e) { e.stopPropagation(); fn(); }); return b; }
  function goRow(li, label, ways, one) {
    li.classList.add("go-row");
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", label);
    function act() {
      if (editing) return;
      if (!ways) { one(); return; }
      var old = li.querySelector(".ship-go");
      if (old) { old.remove(); return; }
      var m = el("div", "det-acts ship-go");
      ways.forEach(function (w) { m.appendChild(actBtn(w[0], w[1])); });
      li.appendChild(m);
      m.firstChild.focus();
    }
    li.addEventListener("click", function (e) { if (!(e.target.closest && e.target.closest(".ship-go"))) act(); });
    li.addEventListener("keydown", function (e) { if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act(); } });
  }
  function cartsWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "ct-w", t("w.carts"), "");
    var st = chartState(box, r, function (v) { return v.shop && (v.shop.shops || []).some(function (x) { return x.carts || x.cartsErr; }); });
    if (st !== false) return st;
    var shops = r.shop.shops.filter(function (x) { return x.carts || x.cartsErr; });
    shops.forEach(function (x) {
      var name = x.site || x.a, cur = x.cur || "EUR";
      if (shops.length > 1) box.appendChild(el("div", "day-head", name));
      if (!x.carts) { cpErr(box, x, "cartsErr", "ct.old"); return; }
      var ul = el("ul", "rt-list");
      [["w", "ct.wk"], ["m", "ct.mo"]].forEach(function (k) {
        var p = x.carts[k[0]];
        var li = el("li", "rt-row");
        li.appendChild(el("span", "rt-k", t(k[1])));
        li.appendChild(el("span", "rt-v", !p.n ? t("ct.zero") : t(p.n === 1 ? "ct.line1" : "ct.line", { n: p.n, a: cashMoney(p.v, cur) })));
        goRow(li, t("ct.go", { k: t(k[1]) }), null, openShop);   // OPEN-2: the carts are counted in Shop
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (x.carts.s && it.size !== "S") box.appendChild(el("div", "more ct-since", t("ct.since", { d: cnDate(x.carts.s) })));
    });
    staleNote(box, shops);
    return box;
  }

  // ---------- Πίνακας proposal 32 (BR-TODAY-86): the week report ----------
  // host.weekReport: this week from Monday to today against all of last
  // week (money in/out, invoiced, shop sales and orders, hours, habit
  // check-ins); on Sunday it is marked as the week's report. «Copy as
  // text» puts the same lines on the clipboard (amounts as shown, so
  // Hide amounts keeps them hidden). Read only.
  var rpRes, rpSeq = 0;
  function reportLoad(res) {
    var H = host(), my = ++rpSeq;
    if (!H || typeof H.weekReport !== "function" || wantIds().indexOf("report") < 0) return;
    H.weekReport().then(function (o) {
      if (my !== rpSeq) return;
      var was = JSON.stringify(rpRes);
      rpRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(rpRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function rpHours(ms) {
    var m = Math.round((ms || 0) / 60000);
    return Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
  }
  function reportLines(r) {
    var out = [];
    // a line with nothing this week and nothing last week is left out
    if (r.money && (r.money.i || r.money.pi)) out.push({ k: t("rp.in"), v: cashMoney(r.money.i, r.money.cur), p: cashMoney(r.money.pi, r.money.cur), up: r.money.i >= r.money.pi, app: "budget" });
    if (r.money && (r.money.o || r.money.po)) out.push({ k: t("rp.out"), v: cashMoney(r.money.o, r.money.cur), p: cashMoney(r.money.po, r.money.cur), up: r.money.o <= r.money.po, app: "budget" });
    if (r.inv && (r.inv.a || r.inv.p)) out.push({ k: t("rp.inv"), v: cashMoney(r.inv.a, r.inv.cur || "EUR"), p: cashMoney(r.inv.p, r.inv.cur || "EUR"), up: r.inv.a >= r.inv.p, app: "invoices" });
    if (r.shop && (r.shop.g || r.shop.pg || r.shop.o)) {
      out.push({ k: t("rp.shop"), v: cashMoney(r.shop.g, r.shop.cur) + " · " + (r.shop.o === 1 ? t("rp.orders1") : t("rp.orders", { n: r.shop.o })),
                 p: cashMoney(r.shop.pg, r.shop.cur), up: r.shop.g >= r.shop.pg, app: "shop" });
    }
    if (r.hours) out.push({ k: t("rp.hours"), v: rpHours(r.hours.ms), p: rpHours(r.hours.p), up: r.hours.ms >= r.hours.p, app: "timesheet" });
    if (r.habits && r.habits.of) out.push({ k: t("rp.habits"), v: String(r.habits.n), p: "", up: true, app: "habits" });
    return out;
  }
  function reportWidget(it) {
    var H = host();
    if (!H || typeof H.weekReport !== "function") return null;
    var r = rpRes ? rpRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "rp-w", t("w.report"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r && r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    if (!r) { box.appendChild(el("div", "more", t("rp.none"))); return box; }
    var range = t("rp.range", { a: cnDate(r.from), b: cnDate(r.to) });
    var sub = el("div", "rp-sub", range);
    if (r.sun) { box.classList.add("rp-sunday"); sub.appendChild(el("span", "rp-badge", t("rp.sun"))); }
    box.appendChild(sub);
    var lines = reportLines(r), ul = el("ul", "rp-list");
    if (!lines.length) { box.appendChild(el("div", "more", t("rp.none"))); return box; }
    lines.forEach(function (x) {
      var li = el("li", "rp-row"), b = el("button", "rp-n");
      b.type = "button";
      b.appendChild(el("span", "rp-k", x.k));
      b.appendChild(el("span", "rp-v", x.v));
      if (x.p) b.appendChild(el("span", "rp-p" + (x.up ? " up" : " down"), t("rp.last", { v: x.p })));
      b.addEventListener("click", function () { if (!editing) H.open(x.app); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var cp = el("button", "det-act rp-copy", t("rp.copy"));
    cp.type = "button";
    cp.addEventListener("click", function () {
      if (editing) return;
      var txt = [t("rp.title", { a: cnDate(r.from), b: cnDate(r.to) })].concat(lines.map(function (x) {
        return x.k + ": " + x.v + (x.p ? " (" + t("rp.last", { v: x.p }) + ")" : "");
      })).join("\n");
      try {
        navigator.clipboard.writeText(txt).then(function () { toast(t("rp.copied")); }, function () {});
      } catch (e) {}
    });
    var row = el("div", "det-acts rp-acts");
    row.appendChild(cp);
    box.appendChild(row);
    return box;
  }

  // ---------- Πίνακας proposal 30 (BR-TODAY-85): renewals and expiries ----------
  // host.renewals(60): Garage renewals, Files and Passwords expiries
  // (their own Today rows with a 60-day horizon, plain during Sensitive
  // work) and Budget's yearly expenses, by day; late ones in red. A row
  // opens the app at the item. Read only.
  var rnRes, rnSeq = 0;
  function renewLoad(res) {
    var H = host(), my = ++rnSeq;
    if (!H || typeof H.renewals !== "function" || wantIds().indexOf("renew") < 0) return;
    H.renewals(60).then(function (o) {
      if (my !== rnSeq) return;
      var was = JSON.stringify(rnRes);
      rnRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(rnRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function renewWidget(it) {
    var H = host();
    if (!H || typeof H.renewals !== "function") return null;
    var r = rnRes ? rnRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "rn-w", t("w.renew"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (!r || !r.rows.length) { box.appendChild(el("div", "more", t("rn.empty", { n: r ? r.days : 60 }))); return box; }
    var ul = el("ul", "rs-list");
    r.rows.slice(0, it.size === "S" ? 3 : it.size === "M" ? 6 : 12).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n"), late = x.due < r.today;
      var d = t(late ? "rn.late" : "rn.on", { d: cnDate(x.due) });
      var sub = x.name + (x.a > 0 ? " · " + cashMoney(x.a, x.cur || "EUR") : "");
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.title));
      b.appendChild(el("span", "rs-a" + (late ? " late" : ""), d));
      b.appendChild(el("span", "rs-p", sub));
      b.setAttribute("aria-label", t("rn.row", { t: x.title, d: d, a: sub }));
      b.addEventListener("click", function () { if (!editing) H.open(x.app, x.target || null); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  // ---------- Πίνακας proposal 29 (BR-TODAY-84): recent work ----------
  // The Studio projects and Layout documents changed last (host
  // recentWork, through their own search providers: name and time
  // only), newest first; a row opens the project or the document.
  // Hidden during Sensitive work. Read only.
  var rwRes, rwSeq = 0;
  function recentLoad(res) {
    var H = host(), my = ++rwSeq;
    if (!H || typeof H.recentWork !== "function" || wantIds().indexOf("recent") < 0) return;
    H.recentWork().then(function (o) {
      if (my !== rwSeq) return;
      var was = JSON.stringify(rwRes);
      rwRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(rwRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function rwWhen(ms) {
    try {
      var d = new Date(ms), now = new Date(), y = new Date(now.getTime() - 86400000);
      var hm = d.toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" });
      if (d.toDateString() === now.toDateString()) return t("rw.today", { t: hm });
      if (d.toDateString() === y.toDateString()) return t("rw.yday", { t: hm });
      return d.toLocaleDateString(loc(), { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
    } catch (e) { return ""; }
  }
  function recentWidget(it) {
    var H = host();
    if (!H || typeof H.recentWork !== "function") return null;
    var r = rwRes ? rwRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "rw-w", t("w.recent"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r && r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    if (!r || !r.length) { box.appendChild(el("div", "more", t("rw.empty"))); return box; }
    var ul = el("ul", "rs-list");
    r.slice(0, it.size === "S" ? 3 : it.size === "M" ? 6 : 12).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n"), w = rwWhen(x.when);
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.t));
      b.appendChild(el("span", "rs-a", w));
      b.appendChild(el("span", "rs-p", x.name));
      b.setAttribute("aria-label", t("rw.row", { t: x.t, a: x.name, w: w }));
      b.addEventListener("click", function () {
        if (!editing) H.open(x.app, x.app === "studio" ? { project: x.id } : { doc: x.id });
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  // ---------- BENCH-1 (village list Λ16): the project bench ----------
  // Studio songs and audiobook parts, Montage videos and Layout documents
  // (host benchWork over today/bench.js: names, times, lengths and counts,
  // never contents), newest first, with a filter by state; on the large
  // sizes the music shelf (each audiobook, the songs, each video with
  // music). A row opens the project in its app. Hidden during Sensitive
  // work. Read only.
  var bnRes, bnSeq = 0, bnState = "";
  function benchLoad(res) {
    var H = host(), my = ++bnSeq;
    if (!H || typeof H.benchWork !== "function" || wantIds().indexOf("bench") < 0) return;
    H.benchWork().then(function (o) {
      if (my !== bnSeq) return;
      var was = JSON.stringify(bnRes);
      bnRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(bnRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function bnLen(x) {
    if (typeof x.pages === "number") return t("bn.pages", { n: x.pages });
    if (typeof x.words === "number") return t("bn.words", { n: x.words });
    if (typeof x.sec !== "number" || !(x.sec > 0)) return "";
    var s0 = Math.round(x.sec), h = Math.floor(s0 / 3600), m = Math.floor(s0 / 60) % 60, sec = s0 % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (sec < 10 ? "0" : "") + sec;
  }
  function bnAppName(id) { return ({ studio: "Studio", montage: "Montage", layout: "Layout", writer: "Writer" })[id] || id; }
  function benchWidget(it) {
    var H = host();
    if (!H || typeof H.benchWork !== "function") return null;
    var r = bnRes ? bnRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "rw-w bn-w", t("w.bench"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r && r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    var list = r && Array.isArray(r.projects) ? r.projects : [];
    if (!list.length) { box.appendChild(el("div", "more", t("bn.none"))); return box; }
    var bar = el("div", "bn-states");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", t("w.bench"));
    ["", "active", "resting", "empty"].forEach(function (st) {
      var n = st ? list.filter(function (x) { return x.state === st; }).length : list.length;
      if (st && !n) return;
      var b = el("button", "det-act bn-st", (st ? t("bn." + st) : t("bn.all")) + " " + n);
      b.type = "button";
      b.setAttribute("aria-pressed", bnState === st ? "true" : "false");
      b.addEventListener("click", function (e) { e.stopPropagation(); if (editing) return; bnState = st; render(); });
      bar.appendChild(b);
    });
    box.appendChild(bar);
    var open = function (app, target) { return function () { if (!editing) H.open(app, target); }; };
    var ul = el("ul", "rs-list");
    list.filter(function (x) { return !bnState || x.state === bnState; }).slice(0, it.size === "M" ? 5 : it.size === "L" ? 8 : 20).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n"), w = rwWhen(x.edited), len = bnLen(x), an = bnAppName(x.app);
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.name));
      b.appendChild(el("span", "rs-a", len));
      b.appendChild(el("span", "rs-p" + (x.state === "active" ? " bn-on" : ""), [an, t("bn." + x.state), w].filter(Boolean).join(" · ")));
      b.setAttribute("aria-label", t("bn.row", { t: x.name, a: an, s: t("bn." + x.state), l: len, w: w }));
      b.addEventListener("click", open(x.app, x.target));
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var shelf = r && Array.isArray(r.shelf) ? r.shelf : [];
    if (it.size !== "M" && shelf.length) {
      box.appendChild(el("div", "tile-label bn-shelf", t("bn.shelf")));
      var sh = el("ul", "rs-list");
      shelf.slice(0, it.size === "L" ? 4 : 12).forEach(function (g) {
        var li = el("li", "rs-row"), b = el("button", "rs-n"), len = bnLen(g);
        var nm = g.kind === "songs" ? t("bn.songs") : g.name;
        var parts = g.kind === "video" ? t("bn.clips", { n: g.parts }) : t("bn.parts", { n: g.parts });
        b.type = "button";
        b.appendChild(el("span", "rs-name", nm));
        b.appendChild(el("span", "rs-a", len));
        b.appendChild(el("span", "rs-p", [bnAppName(g.app), parts].join(" · ")));
        b.setAttribute("aria-label", [nm, bnAppName(g.app), parts, len].filter(Boolean).join(", "));
        b.addEventListener("click", open(g.app, g.target));
        li.appendChild(b);
        sh.appendChild(li);
      });
      box.appendChild(sh);
    }
    return box;
  }

  // ---------- Πίνακας proposal 25 (BR-TODAY-83): titles in the works ----------
  // Publishing's provider stages (host.pubStages): per title not out of
  // print, its first late release-plan step (red), else the next one,
  // steps done of all and the release day; late titles first. A row
  // opens the title in Publishing. Read only.
  var ppRes, ppSeq = 0;
  function pubplanLoad(res) {
    var H = host(), my = ++ppSeq;
    if (!H || typeof H.pubStages !== "function" || wantIds().indexOf("pubplan") < 0) return;
    H.pubStages().then(function (o) {
      if (my !== ppSeq) return;
      var was = JSON.stringify(ppRes);
      ppRes = { today: res.today, v: o ? o.v : null };
      if (was !== JSON.stringify(ppRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function pubplanWidget(it) {
    var H = host();
    if (!H || typeof H.pubStages !== "function") return null;
    var r = ppRes ? ppRes.v : undefined;
    if ((r === null || (r && !r.length)) && !editing) return null;
    var box = chartShell(it, "pp-w", t("w.pubplan"), "publish");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (!r || !r.length) { box.appendChild(el("div", "more", t("pp.empty"))); return box; }
    var ul = el("ul", "rs-list");
    r.slice(0, it.size === "S" ? 3 : it.size === "M" ? 5 : 10).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n");
      var a = x.late ? (x.late > 1 && it.size === "S" ? t("pp.lateN", { n: x.late }) : t("pp.late", { s: x.lk.s }))
            : x.nx ? t("pp.next", { s: x.nx.s, d: cnDate(x.nx.d) }) : x.rel ? t("pp.rel", { d: cnDate(x.rel) }) : "";
      var sub = [];
      if (x.kb) sub.push(t("pp.kb"));
      else if (x.total) sub.push(t("pp.steps", { a: x.done, b: x.total }));
      if (x.late > 1 && it.size !== "S") sub.push(t("pp.lateN", { n: x.late }));
      if (x.rel && (x.late || x.nx)) sub.push(t("pp.rel", { d: cnDate(x.rel) }));
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.t));
      b.appendChild(el("span", "rs-a" + (x.late ? " late" : ""), a));
      if (sub.length) b.appendChild(el("span", "rs-p", sub.join(" · ")));
      b.setAttribute("aria-label", t("pp.row", { t: x.t, a: a }));
      b.addEventListener("click", function () { if (!editing) H.open("publish", { title: x.id }); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  // ---------- Πίνακας proposal 24 (BR-TODAY-82): Newsletter ----------
  // Newsletter's provider pulse (host.newsPulse): the issue being sent or
  // the next scheduled one (opens it), the drafts, and per list the
  // active subscribers and the new ones of 7 and 30 days (opens the
  // list). Numbers only: never a subscriber's address or name.
  var nwRes, nwSeq = 0;
  function newsLoad(res) {
    var H = host(), my = ++nwSeq;
    if (!H || typeof H.newsPulse !== "function" || wantIds().indexOf("news") < 0) return;
    H.newsPulse().then(function (o) {
      if (my !== nwSeq) return;
      var was = JSON.stringify(nwRes);
      nwRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(nwRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function nwWhen(ms) {
    try {
      var d = new Date(ms);
      return t("nw.at", { d: d.toLocaleDateString(loc(), { weekday: "short", day: "numeric", month: "short" }),
                          t: d.toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }) });
    } catch (e) { return ""; }
  }
  function nwN(n) {
    try { return new Intl.NumberFormat(loc()).format(n); } catch (e) { return String(n); }
  }
  function newsWidget(it) {
    var H = host();
    if (!H || typeof H.newsPulse !== "function") return null;
    var r = nwRes ? nwRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "nw-w", t("w.news"), "newsletter");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (!r || !r.lists || !r.lists.length) { box.appendChild(el("div", "more", t("nw.empty"))); return box; }
    var top = el("button", "nw-next"), x = r.sending || r.next;
    top.type = "button";
    top.appendChild(el("span", "nw-k", t("nw.next")));
    if (x) {
      top.appendChild(el("span", "nw-s", t("nw.subj", { s: x.s })));
      top.appendChild(el("span", "nw-t" + (r.sending && r.sending.paused ? " late" : ""),
        r.sending ? t(r.sending.paused ? "nw.paused" : "nw.sending", { a: r.sending.a, b: r.sending.b }) : nwWhen(x.when)));
    } else {
      top.appendChild(el("span", "nw-s", t("nw.none")));
      if (r.drafts) top.appendChild(el("span", "nw-t", r.drafts === 1 ? t("nw.drafts1") : t("nw.drafts", { n: r.drafts })));
    }
    top.addEventListener("click", function () { if (!editing) H.open("newsletter", x ? { issue: x.id } : null); });
    box.appendChild(top);
    if (it.size === "S" && x) return box;
    var ul = el("ul", "rs-list");
    r.lists.slice(0, it.size === "S" ? 2 : it.size === "M" ? 4 : 8).forEach(function (l) {
      var li = el("li", "rs-row"), b = el("button", "rs-n");
      var a = l.on === 1 ? t("nw.on1") : t("nw.on", { n: nwN(l.on) }), w7 = t("nw.d7", { n: l.d7 });
      b.type = "button";
      b.appendChild(el("span", "rs-name", l.n));
      b.appendChild(el("span", "rs-a" + (l.d7 ? " up" : ""), w7));
      b.appendChild(el("span", "rs-p", a + (it.size !== "S" ? " · " + t("nw.d30", { n: l.d30 }) : "")));
      b.setAttribute("aria-label", t("nw.row", { l: l.n, a: a, b: w7 }));
      b.addEventListener("click", function () { if (!editing) H.open("newsletter", { list: l.id }); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  // ---------- Πίνακας proposal 23 (BR-TODAY-81): mail from clients ----------
  // Per mail account, the messages from your clients (emails in CRM and
  // Billing) in its Inbox as Mail last cached them on this device:
  // unread, and 2+ days without a reply. Counts only, never a sender or
  // a subject; hidden during Sensitive work. A row opens that Inbox.
  var mcRes, mcSeq = 0;
  function mailcliLoad(res) {
    var H = host(), my = ++mcSeq;
    if (!H || typeof H.mailClients !== "function" || wantIds().indexOf("mailcli") < 0) return;
    H.mailClients().then(function (o) {
      if (my !== mcSeq) return;
      var was = JSON.stringify(mcRes);
      mcRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(mcRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function mailcliWidget(it) {
    var H = host();
    if (!H || typeof H.mailClients !== "function") return null;
    var r = mcRes ? mcRes.v : undefined;
    if (r === null && !editing) return null;
    var box = chartShell(it, "mc-w", t("w.mailcli"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r && r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    if (!r || !r.length) {
      box.appendChild(el("div", "more", t("mc.empty")));
      if (it.size !== "S") box.appendChild(el("div", "more mc-hint", t("mc.hint")));
      return box;
    }
    var ul = el("ul", "rs-list");
    r.slice(0, it.size === "S" ? 3 : 8).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n");
      var u = x.unread === 1 ? t("mc.unread1") : t("mc.unread", { n: x.unread }), w = x.wait === 1 ? t("mc.wait1") : t("mc.wait", { n: x.wait });
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.who));
      b.appendChild(el("span", "rs-a" + (x.wait ? " late" : ""), x.wait ? w : u));
      if (x.wait && x.unread) b.appendChild(el("span", "rs-p", u));
      b.setAttribute("aria-label", t("mc.row", { a: x.who, u: u, w: w }));
      b.addEventListener("click", function () { if (!editing) H.open("mail", { acct: x.acct, folder: "INBOX" }); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (it.size !== "S") box.appendChild(el("div", "more mc-hint", t("mc.hint")));
    return box;
  }

  // ---------- Πίνακας proposal 22 (BR-TODAY-80): consignments ----------
  // Stock's consignment shops (host.consign → provider consign): copies
  // held there, what they should bring (sale price less the shop's
  // discount), the last and the next settlement (red once due). A row
  // opens Stock's Consignment, where the settlement is made. Read only.
  var cnRes, cnSeq = 0;
  function consignLoad(res) {
    var H = host(), my = ++cnSeq;
    if (!H || typeof H.consign !== "function" || wantIds().indexOf("consign") < 0) return;
    H.consign().then(function (o) {
      if (my !== cnSeq) return;
      var was = JSON.stringify(cnRes);
      cnRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(cnRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function cnDate(ymd) {
    try { return new Date(ymd + "T12:00:00").toLocaleDateString(loc(), { day: "numeric", month: "short" }); } catch (e) { return ymd; }
  }
  function consignWidget(it) {
    var H = host();
    if (!H || typeof H.consign !== "function") return null;
    var r = cnRes ? cnRes.v : undefined;
    if ((r === null || (r && !r.length)) && !editing) return null;
    var box = chartShell(it, "cn-w", t("w.consign"), "");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (!r || !r.length) { box.appendChild(el("div", "more", t("cn.empty"))); return box; }
    var cap = it.size === "S" ? 3 : it.size === "M" ? 5 : 10, ul = el("ul", "rs-list");
    r.slice(0, cap).forEach(function (x) {
      var li = el("li", "rs-row"), b = el("button", "rs-n");
      var d = x.due ? t(x.late ? "cn.late" : "cn.due", { d: cnDate(x.due) }) : t("cn.none");
      var u = x.units === 1000 ? t("cn.held1") : t("cn.held", { n: roQty(x.units) });
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.n));
      b.appendChild(el("span", "rs-a" + (x.late ? " late" : ""), d));
      var sub = u + (x.value > 0 ? " · " + t("cn.value", { a: cashMoney(x.value, x.cur || "EUR") }) : "") +
                (x.last && it.size !== "S" ? " · " + t("cn.last", { d: cnDate(x.last) }) : "");
      b.appendChild(el("span", "rs-p", sub));
      b.setAttribute("aria-label", t("cn.row", { n: x.n, d: d, u: u }));
      b.addEventListener("click", function () { if (!editing) H.open("stock", { view: "cons" }); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    // Πίνακας Λ13 (BR-TODAY-88): the titles that run out within 30 days
    // (Stock's runout, the same rows as Runs out soon) under the shelves
    // of the partners, so a reprint is ordered in time.
    var ro = roRes && Array.isArray(roRes.v) ? roRes.v.filter(function (x) { return x.out || x.days <= 30; }) : [];
    if (ro.length && it.size !== "S") {
      var rp = el("button", "more cn-reprint late", t("cn.reprint", { l: ro.slice(0, 3).map(function (x) { return x.n; }).join(", ") }));
      rp.type = "button";
      rp.addEventListener("click", function () { if (!editing) H.open("stock", { view: "reorder" }); });
      box.appendChild(rp);
    }
    return box;
  }

  // ---------- Πίνακας proposal 17 (BR-TODAY-79): cancellations and refunds ----------
  // Store Pulse's cancelled and refunded orders of the month and the
  // year (shop provider stats back: counts and the refunded amount), as
  // a share of the orders (completed + cancelled). «See them» opens
  // Stock's shop orders on «Cancelled or refunded». Read only.
  function rtPct(v) {
    try { return new Intl.NumberFormat(loc(), { style: "percent", maximumFractionDigits: 1 }).format(v); } catch (e) { return Math.round(v * 100) + "%"; }
  }
  function returnsWidget(it, res) {
    var r = statsOf(res), H = host();
    var box = chartShell(it, "rt-w", t("w.returns"), "");
    var st = chartState(box, r, function (v) { return v.shop && (v.shop.shops || []).some(function (x) { return x.back; }); });
    if (st !== false) return st;
    var stock = (res.apps || []).some(function (a) { return a.id === "stock"; });
    r.shop.shops.forEach(function (x) {
      if (!x.back) return;
      var name = x.site || x.a, cur = x.cur || "EUR";
      if (r.shop.shops.length > 1) box.appendChild(el("div", "day-head", name));
      var ul = el("ul", "rt-list");
      [["month", "rt.mo"], ["year", "rt.yr"]].forEach(function (k) {
        var p = x.back[k[0]];
        if (!p || (k[0] === "year" && it.size === "S")) return;
        var li = el("li", "rt-row");
        li.appendChild(el("span", "rt-k", t(k[1])));
        if (!p.ca && !p.rf) {
          li.appendChild(el("span", "rt-v", k[0] === "month" ? t("rt.none") : t("rt.line", { c: 0, r: 0 })));
        } else {
          var all = p.o + p.ca, share = all > 0 ? (p.ca + p.rf) / all : 0;
          li.appendChild(el("span", "rt-v", t("rt.line", { c: p.ca, r: p.rf })));
          var sub = (p.ra ? t("rt.amt", { a: cashMoney(p.ra, cur) }) : "") + (all > 0 ? (p.ra ? " · " : "") + t("rt.rate", { p: rtPct(share) }) : "");
          if (sub) li.appendChild(el("span", "rt-p" + (share >= 0.1 ? " late" : ""), sub));
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
      var m = x.back.month || {};
      if (H && (m.ca || m.rf || (x.back.year && (x.back.year.ca || x.back.year.rf)))) {
        var b = el("button", "det-act rt-see", t("rt.see"));
        b.type = "button";
        b.setAttribute("aria-label", t("rt.seeFor", { s: name }));
        b.addEventListener("click", function () {
          if (editing) return;
          if (stock) H.open("stock", { view: "shop", tab: "orders", acct: x.a, ost: "back" });
          else H.open("shop");
        });
        var row = el("div", "det-acts rt-acts");
        row.appendChild(b);
        box.appendChild(row);
      }
    });
    staleNote(box, r.shop.shops);
    return box;
  }

  // ---------- Πίνακας proposal 28 (BR-TODAY-78): Claude's changes ----------
  // What Claude changed through orOS Gate today, on every device (host
  // gateChanges: the Gate's synced change list), newest first. Undo opens
  // Settings › orOS Gate with { undo: id }: Settings undoes that change
  // with the Gate's own code and says how it went; the Dashboard itself
  // never writes.
  function gcTime(ms) {
    try { return new Date(ms).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  }
  function gatechgWidget(it) {
    var H = host();
    if (!H || typeof H.gateChanges !== "function") return null;
    var l = H.gateChanges();
    if (!l || (!l.length && !editing)) return null;
    var box = chartShell(it, "gc-w", t("w.gatechg") + (l.length ? " · " + (l.length === 1 ? t("gc.n1") : t("gc.n", { n: l.length })) : ""), "");
    if (!l.length) { box.appendChild(el("div", "more", t("gc.none"))); return box; }
    var cap = it.size === "S" ? 3 : it.size === "M" ? 6 : 12, ul = el("ul", "rs-list");
    l.slice(0, cap).forEach(function (e) {
      var li = el("li", "rs-row gc-row" + (e.done ? " done" : ""));
      var what = e.name + (e.n ? " · " + e.n : "");
      var tx = el("span", "gc-t");
      tx.appendChild(el("span", "gc-time", gcTime(e.t)));
      tx.appendChild(el("span", "rs-name", what));
      var sub = (e.k ? (e.k === 1 ? t("gc.item1") : t("gc.items", { n: e.k })) : "") + (e.dv && it.size !== "S" ? (e.k ? " · " : "") + e.dv : "");
      if (sub) tx.appendChild(el("span", "rs-p", sub));
      li.appendChild(tx);
      if (e.done) li.appendChild(el("span", "gc-done", t("gc.done")));
      else if (e.undo) {
        var b = el("button", "det-act rs-pay", t("gc.undo"));
        b.type = "button";
        b.setAttribute("aria-label", t("gc.undoFor", { w: gcTime(e.t) + " " + what }));
        b.addEventListener("click", function () { if (!editing) H.open("settings", { section: "services", item: "gate", undo: e.id }); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (l.length > cap) box.appendChild(el("div", "more", t("gc.more", { n: l.length - cap })));
    else if (it.size === "L" && l.some(function (e) { return e.undo; })) box.appendChild(el("div", "more", t("gc.hint")));
    return box;
  }

  // ---------- BR-TODAY-90: Automations ----------
  // This device's Automations runs of the last 7 days (host.autoRuns over
  // orosAutomations.log, the list the app's Recent and orOS Gate's
  // app_summary read): a bar per day (the wrong ones in red), the rules
  // on, and the runs that went wrong with their rule (its name hidden
  // during Sensitive work). A row opens the rule in Automations; the
  // card never runs or changes a rule.
  function auDay(ymd) {
    try { return new Date(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)).toLocaleDateString(loc(), { weekday: "short" }); } catch (e) { return ymd.slice(5); }
  }
  function autosWidget(it) {
    var H = host();
    if (!H || typeof H.autoRuns !== "function") return null;
    var r = H.autoRuns();
    if (!r || (!r.total && !r.runs && !editing)) return null;
    var head = t("w.autos") + (r.fail ? " · " + (r.fail === 1 ? t("au.fail1") : t("au.fails", { n: r.fail })) : "");
    var box = chartShell(it, "au-w", head, "automations");
    var sum = el("div", "au-sum" + (r.fail ? " late" : ""), (r.runs ? (r.runs === 1 ? t("au.runs1") : t("au.runs", { n: r.runs })) : t("au.none")) +
      " · " + (r.total ? t("au.rules", { on: r.on, all: r.total }) : t("au.noRules")));
    box.appendChild(sum);
    var max = 1;
    r.days.forEach(function (d) { if (d.n > max) max = d.n; });
    var bars = el("div", "au-bars");
    bars.setAttribute("role", "img");
    bars.setAttribute("aria-label", r.days.map(function (d) { return t("au.day", { d: auDay(d.d), n: d.n, f: d.f }); }).join("; "));
    r.days.forEach(function (d) {
      var col = el("div", "au-col");
      var bar = el("div", "au-bar");
      bar.style.height = Math.round(d.n / max * 100) + "%";
      if (d.f) { var bad = el("div", "au-bad"); bad.style.height = Math.round(d.f / d.n * 100) + "%"; bar.appendChild(bad); }
      col.appendChild(bar);
      col.appendChild(el("div", "au-lbl", auDay(d.d)));
      bars.appendChild(col);
    });
    box.appendChild(bars);
    if (it.size === "S") return box;
    if (!r.fail) { if (r.runs) box.appendChild(el("div", "more", t("au.ok"))); return box; }
    var cap = it.size === "M" ? 3 : 8, ul = el("ul", "rs-list");
    r.fails.slice(0, cap).forEach(function (f) {
      var li = el("li", "rs-row au-row");
      var tx = el("span", "gc-t");
      tx.appendChild(el("span", "gc-time", auDay(auYmd(f.t)) + " " + gcTime(f.t)));
      tx.appendChild(el("span", "rs-name", f.n || t("au.rule")));
      tx.appendChild(el("span", "rs-p late", t("au.w." + f.w)));
      li.appendChild(tx);
      if (f.r) {
        var b = el("button", "det-act rs-pay", t("au.open"));
        b.type = "button";
        b.setAttribute("aria-label", t("au.openFor", { n: f.n || t("au.rule") }));
        b.addEventListener("click", function () { if (!editing) H.open("automations", { rule: f.r }); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (r.fail > cap) box.appendChild(el("div", "more", t("au.more", { n: r.fail - cap })));
    else if (r.full && it.size === "L") box.appendChild(el("div", "more", t("au.full")));
    return box;
  }
  function auYmd(ms) { var d = new Date(ms); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

  // ---------- BR-TODAY-90: Notifications ----------
  // The notification inbox by group as the inbox shows it since NOTIF-GRP
  // (host.notifGroups: names and counts, never a notice's text), unread
  // first. A row opens the inbox showing that group; the card marks
  // nothing read.
  function notifsWidget(it) {
    var H = host();
    if (!H || typeof H.notifGroups !== "function") return null;
    var g = H.notifGroups();
    if (!g) return null;
    var unread = 0;
    g.forEach(function (x) { unread += x.unread; });
    if (!g.length && !editing) return null;
    var box = chartShell(it, "nf-w", t("w.notifs") + (unread ? " · " + (unread === 1 ? t("nf.unread1") : t("nf.unread", { n: unread })) : ""), "");
    if (!g.length) { box.appendChild(el("div", "more", t("nf.none"))); return box; }
    var cap = it.size === "S" ? 3 : it.size === "M" ? 6 : 12, ul = el("ul", "rs-list");
    g.slice(0, cap).forEach(function (x) {
      var li = el("li", "rs-row nf-row");
      var b = el("button", "nf-b" + (x.unread ? " un" : ""));
      b.type = "button";
      b.appendChild(el("span", "rs-name", x.label));
      b.appendChild(el("span", "rs-a", x.unread ? t("nf.of", { u: x.unread, n: x.n }) : String(x.n)));
      b.setAttribute("aria-label", t("nf.openFor", { g: x.label }) + ", " + (x.unread === 1 ? t("nf.unread1") : t("nf.unread", { n: x.unread })));
      b.addEventListener("click", function () { if (!editing) H.openNotifs(x.key); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (g.length > cap) box.appendChild(el("div", "more", t("nf.more", { n: g.length - cap })));
    else if (!unread) box.appendChild(el("div", "more", t("nf.allRead")));
    return box;
  }

  // ---------- Πίνακας proposal 27 (BR-TODAY-77): sync ----------
  // This device's sync state from the shell (host.syncInfo → orosMonitor
  // syncInfo: counts and times, no account or app names): off, offline,
  // failed, syncing or up to date; the last sync, files waiting for orOS
  // Drive, apps waiting to merge or held back, the last cloud backup.
  // The card opens Settings › Sync; it never syncs or changes anything.
  function syAgo(ms) {
    var s = Math.round((ms - Date.now()) / 1000);
    try {
      var rf = new Intl.RelativeTimeFormat(loc(), { numeric: "auto" });
      if (s > -60) return rf.format(0, "second");
      if (s > -3600) return rf.format(Math.round(s / 60), "minute");
      if (s > -86400) return rf.format(Math.round(s / 3600), "hour");
      return rf.format(Math.round(s / 86400), "day");
    } catch (e) { return new Date(ms).toLocaleString(); }
  }
  function syncWidget(it) {
    var H = host();
    if (!H || typeof H.syncInfo !== "function") return null;
    var s = H.syncInfo();
    if (!s) return null;
    var box = chartShell(it, "sy-w", t("w.sync"), "");
    var f = s.files || null, head, lvl = "";
    if (!s.connected) head = t("sy.off");
    else if (!s.online) { head = t("sy.offline"); lvl = "warn"; }
    else if (s.err) { head = t("sy.err"); lvl = "late"; }
    else if (s.level === "busy") head = t("sy.busy");
    else { head = t("sy.ok"); lvl = "ok"; }
    var b = el("button", "sy-head" + (lvl ? " " + lvl : ""));
    b.type = "button";
    b.appendChild(el("span", "sy-dot"));
    b.appendChild(el("span", "sy-t", head));
    b.setAttribute("aria-label", head + ". " + t("sy.open"));
    b.addEventListener("click", function () { if (!editing) H.open("settings", { section: "sync" }); });
    box.appendChild(b);
    if (!s.connected) return box;
    var ul = el("ul", "sy-list"), at = Math.max(s.okAt || 0, f && f.lastOkAt || 0);
    function line(text, warn) { ul.appendChild(el("li", "sy-l" + (warn ? " late" : ""), text)); }
    if (at) line(t("sy.last", { w: syAgo(at) }));
    if (s.held) line(s.held === 1 ? t("sy.held1") : t("sy.held", { n: s.held }), true);
    if (it.size !== "S") {
      if (f && f.queued) line(f.queued === 1 ? t("sy.files1") : t("sy.files", { n: f.queued }));
      if (f && f.lastError) line(t("sy.fileErr"), true);
      if (s.deferred) line(s.deferred === 1 ? t("sy.wait1") : t("sy.wait", { n: s.deferred }));
      if (s.backupAt) line(t("sy.bk", { w: syAgo(s.backupAt) }), Date.now() - s.backupAt > 8 * 864e5);
      else line(t("sy.bkNone"));
    }
    if (ul.childNodes.length) box.appendChild(ul);
    return box;
  }

  // ---------- Πίνακας proposal 31 (BR-TODAY-76): tax days ----------
  // The next VAT returns (quarterly, or monthly as the card's setting
  // says) with an estimate from Billing (VAT on issued documents minus
  // VAT on received invoices, by date, up to today) and the next EFKA
  // day with the amount Budget knows (a recurring expense named EFKA).
  // Days: the last working day of the next month, weekends and Greek
  // public holidays counted (invoices/today.js taxDays). Read only: a
  // line opens Billing or Budget.
  var txRes, txSeq = 0;
  function taxItem() { return (layout.items || []).filter(function (x) { return x.id === "tax"; })[0] || null; }
  function taxLoad(res) {
    var H = host(), my = ++txSeq;
    if (!H || typeof H.tax !== "function" || wantIds().indexOf("tax") < 0) return;
    var vp = L.opt(taxItem(), "vp") || "q";
    H.tax(vp).then(function (o) {
      if (my !== txSeq) return;
      var was = JSON.stringify(txRes);
      txRes = { today: res.today, vp: vp, v: o || null };
      if (was !== JSON.stringify(txRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function txDate(ymd) {
    try { return new Date(ymd + "T12:00:00").toLocaleDateString(loc(), { weekday: "short", day: "numeric", month: "short" }); }
    catch (e) { return ymd; }
  }
  function txLeft(today, ymd) {
    var n = Math.round((new Date(ymd + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5);
    return n <= 0 ? t("tx.in0") : n === 1 ? t("tx.in1") : t("tx.in", { n: n });
  }
  function txPeriod(p) {
    var y = p.from.slice(0, 4), m = +p.from.slice(5, 7);
    if (p.from.slice(0, 7) === p.to.slice(0, 7)) {
      try { return new Date(p.from + "T12:00:00").toLocaleDateString(loc(), { month: "long", year: "numeric" }); }
      catch (e) { return p.from.slice(0, 7); }
    }
    return t("tx.pq", { q: Math.floor((m - 1) / 3) + 1, y: y });
  }
  function txRow(today, what, due, amount, sub, onOpen, late) {
    var li = el("li", "rs-row tx-row"), b = el("button", "rs-n");
    b.type = "button";
    b.appendChild(el("span", "rs-name", what));
    b.appendChild(el("span", "rs-a" + (late ? " late" : ""), txLeft(today, due)));
    b.appendChild(el("span", "rs-p", t("tx.by", { d: txDate(due) }) + (amount ? " · " + amount : "")));
    if (sub) b.appendChild(el("span", "rs-p tx-sub", sub));
    b.setAttribute("aria-label", t("tx.row", { w: what, d: txDate(due), l: txLeft(today, due), a: amount || "" }));
    b.addEventListener("click", function () { if (!editing) onOpen(); });
    li.appendChild(b);
    return li;
  }
  function taxWidget(it, res) {
    var H = host();
    if (!H || typeof H.tax !== "function") return null;
    var r = txRes ? txRes.v : undefined;
    var box = chartShell(it, "tx-w", t("w.tax"), "invoices");
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r === null) {
      if (!editing) return null;
      box.appendChild(el("div", "more", t("tx.none")));
      return box;
    }
    var today = txRes.today, cur = r.cur || "EUR", ul = el("ul", "rs-list");
    (r.vat || []).slice(0, it.size === "S" ? 1 : 2).forEach(function (p) {
      var net = (p.out || 0) - (p.inp || 0);
      var amt = net >= 0 ? t("tx.pay", { a: cashMoney(net, cur) }) : t("tx.back", { a: cashMoney(-net, cur) });
      if (p.open) amt += " (" + t("tx.sofar") + ")";
      var sub = it.size === "S" ? "" : t("tx.calc", { o: cashMoney(p.out || 0, cur), i: cashMoney(p.inp || 0, cur) });
      ul.appendChild(txRow(today, t("tx.vat", { p: txPeriod(p) }), p.due, amt, sub, function () {
        H.open("invoices", { dash: { from: p.from, to: p.to < today ? p.to : today } });
      }, !p.open && p.due <= today));
    });
    if (L.opt(it, "ef") !== "off" && r.efka) {
      var ef = r.ef, mp = txPeriod({ from: r.efka.m + "-01", to: r.efka.m + "-28" });
      ul.appendChild(txRow(today, t("tx.efka", { p: mp }), r.efka.due, ef ? t("tx.efA", { a: cashMoney(ef.a, ef.cur || cur) }) : "",
        ef || it.size === "S" ? "" : t("tx.efNone"), function () {
          if (ef && ef.rec) H.open("budget", { rec: ef.rec });
          else H.open("budget", { newTx: ef ? { n: "ΕΦΚΑ", a: ef.a } : { n: "ΕΦΚΑ" } });   // i18n-inline-ok: the fund's own name, the one Budget looks for
        }, r.efka.due <= today));
    }
    box.appendChild(ul);
    if (it.size !== "S") box.appendChild(el("div", "more", t("tx.note")));
    return box;
  }

  // Πίνακας W7: the shell's command bar (commands/bar.js), opened from a
  // field on the Dashboard with what was typed: the same commands,
  // quick add, app list and search of your data, no second engine.
  function cmdBar() {
    var p = parentWin();
    try {
      var so = p && p.orosSolo, solo = !!(so && so.has && so.has(so.id));     // the single Dashboard app has no bar
      return p && !solo && typeof p.__orosOpenCmdBar === "function" ? p : null;
    } catch (e) { return null; }
  }
  function cmdWidget(it) {
    if (!cmdBar() && !editing) return null;
    var box = shellOf(it);
    box.className += " group cmd-w";
    var form = el("form", "cmd-form");
    var uid = "cm" + Math.random().toString(36).slice(2, 8);
    var lab = el("label", "sr-only", t("w.cmd"));
    lab.htmlFor = uid;
    var inp = el("input");
    inp.id = uid;
    inp.type = "search";
    inp.maxLength = 300;
    inp.placeholder = t("c.ph");
    inp.title = t("c.hint");
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("enterkeyhint", "go");
    form.appendChild(lab);
    form.appendChild(inp);
    // The first character hands over: the bar (loaded on first use)
    // reads the field when it opens, so nothing typed meanwhile is lost.
    var handed = false;
    function hand() {
      var p = cmdBar();
      if (!p || editing || handed) return;
      handed = true;
      p.__orosOpenCmdBar(function () {
        var q = inp.value.replace(/\s+/g, " ").slice(0, 300);
        inp.value = "";
        inp.blur();
        handed = false;
        return q;
      });
    }
    inp.addEventListener("input", function () { if (inp.value.trim()) hand(); });
    form.addEventListener("submit", function (e) { e.preventDefault(); hand(); });
    box.appendChild(form);
    return box;
  }
  // Πίνακας W9 (BR-TODAY-30): the cash of the next 30 days, worked
  // out by today/cash.js from what Budget and Billing give the shell
  // (orosToday.cash). Read-only: a tap opens Budget. "Hide amounts"
  // (the Attention widget's switch) shows •••.
  // ---------- Πίνακας W26: the number row (BR-TODAY-40) ----------
  var statsRes = null, statsSeq = 0;
  function statsLoad(res) {
    var H = host(), my = ++statsSeq;
    var on = L.ids(layout);
    if (!H || typeof H.stats !== "function" || !["kpi", "flow", "owed", "titles", "tips", "cats", "plan", "clients", "week", "goals", "daily", "returns", "coupons", "carts"].some(function (id) { return on.indexOf(id) >= 0; }) && !on.some(L.isCust)) return;
    H.stats().then(function (o) {
      if (my !== statsSeq) return;
      var was = JSON.stringify(statsRes);
      statsRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(statsRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function kpiTiles(v, p) {
    var out = [], b = v.budget, iv = v.invoices, sh = v.shop;
    p = p || period;
    if (b && b.cur) {
      var ms = b.months || [], cur = ms[ms.length - 1], prev = ms[ms.length - 2];
      if (typeof b.bal === "number") out.push({ k: "k.bal", v: cashMoney(b.bal, b.cur), app: "budget", tab: "money", neg: b.bal < 0 });
      if (cur) {
        var len = periodLen(ms, p), py = Array.isArray(b.py) && b.py.length === ms.length ? b.py : null;
        ["i", "o"].forEach(function (k) {
          var now = periodSum(ms, k, len), sub = "";
          if (py) {
            var was = periodSum(py, k, len);
            sub = was ? t("k.yoy", { m: cashMoney(was, b.cur), p: pct(now, was) }) : (p === "m" && prev ? t("k.prev", { m: cashMoney(prev[k], b.cur) }) : t("k.yoyNone"));
          } else if (p === "m" && prev) sub = t("k.prev", { m: cashMoney(prev[k], b.cur) });
          out.push({ k: (k === "i" ? "k.in" : "k.out") + (p === "m" ? "" : "." + p), v: cashMoney(now, b.cur), sub: sub, app: "budget", tab: "money" });
        });
      }
    }
    if (iv && iv.cur && (iv.n || iv.bills)) {
      var late = (iv.age ? iv.age.a + iv.age.b + iv.age.c : 0);
      out.push({ k: "k.owed", v: cashMoney(iv.owed, iv.cur), sub: late > 0 ? t("k.owedLate", { m: cashMoney(late, iv.cur) }) : t("k.owedNone"), app: "invoices", tab: "money", warn: late > 0 });
    }
    if (sh && Array.isArray(sh.shops)) {
      var o = 0, pe = 0, any = false;
      sh.shops.forEach(function (x) { if (x.month) { any = true; o += x.month.o; pe += x.month.pe; } });
      if (any) out.push({ k: "k.orders", v: String(o), sub: pe ? t("k.wait", { n: pe }) : "", app: "shop", tab: "shop", warn: pe > 0 });
    }
    return out;
  }
  // Proposal 11 (BR-TODAY-61): a card with its own period changes only
  // itself; otherwise the picker sets the Dashboard's period.
  function perOf(it) { return L.opt(it, "per") || period; }
  function periodPicker(it) {
    var cur = perOf(it), own = !!L.opt(it, "per");
    var g = el("div", "pd-pick");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", t("pd.aria"));
    PERIODS.forEach(function (v) {
      var b = el("button", "chip pd-k", t("pd." + v));
      b.type = "button";
      b.setAttribute("aria-pressed", v === cur ? "true" : "false");
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        if (editing) return;
        if (own) { if (v !== cur) { setLayout(L.setOpt(layout, it.id, "per", v)); render(); } }
        else setPeriod(v);
      });
      g.appendChild(b);
    });
    return g;
  }
  function kpiWidget(it, res) {
    var r = statsRes && statsRes.today === res.today ? statsRes.v : undefined;
    if (r === null && !editing) return null;
    var box = shellOf(it);
    box.className += " tile kpi-w";
    box.setAttribute("aria-label", t("w.kpi"));
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r === null) { box.appendChild(el("div", "more", t("k.none"))); return box; }
    if (r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    var tab = rowLens(), list = kpiTiles(r, perOf(it)).filter(function (x) { return tab === "all" || x.tab === tab; });
    if (!list.length) return editing ? box : null;
    if (list.some(function (x) { return x.app === "budget"; })) box.appendChild(periodPicker(it));
    var row = el("div", "kpi-row");
    list.forEach(function (x) {
      var b = el("button", "kpi" + (x.warn ? " warn" : "") + (x.neg ? " neg" : ""));
      b.type = "button";
      b.appendChild(el("span", "kpi-k", t(x.k)));
      b.appendChild(el("span", "kpi-v", x.v));
      if (x.sub) b.appendChild(el("span", "kpi-s", x.sub));
      b.setAttribute("aria-label", t("k.open", { k: t(x.k), v: x.v + (x.sub ? " (" + x.sub + ")" : ""), app: appInfo(x.app).name }));
      b.addEventListener("click", function () { if (editing) return; var H = host(); if (H) H.open(x.app); });
      row.appendChild(b);
    });
    box.appendChild(row);
    return box;
  }

  // ---------- Πίνακας W27: charts (BR-TODAY-41) ----------
  // SVG built node by node (never markup); amounts as text beside the
  // bars, so Hide amounts (cashMoney) covers them; bars are relative.
  var NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
    return n;
  }
  function statsOf(res) { return statsRes && statsRes.today === res.today ? statsRes.v : undefined; }
  function chartShell(it, cls, title, app) {
    var box = shellOf(it);
    box.className += " tile chart-w " + cls;
    var head = el("div", "cash-head");
    head.appendChild(el("div", "tile-label", title));
    if (app) {
      var open = el("button", "det-act cash-open", t("cs.open"));
      open.type = "button";
      open.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) { var H = host(); if (H) H.open(app); } });
      head.appendChild(open);
    }
    box.appendChild(head);
    return box;
  }
  // A state (waiting, Sensitive work, nothing) as one line, or null.
  function chartState(box, r, need) {
    if (r === undefined) { box.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r && r.strict) { box.appendChild(el("div", "more", t("k.strict"))); return box; }
    if (!r || !need(r)) return editing ? (box.appendChild(el("div", "more", t("k.none"))), box) : null;
    return false;
  }
  function monthShort(mk) {
    try { return new Date(Date.UTC(+mk.slice(0, 4), +mk.slice(5, 7) - 1, 15)).toLocaleDateString(loc(), { month: "short", timeZone: "UTC" }); }
    catch (e) { return mk.slice(5, 7); }
  }
  function flowWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "flow-w", t("w.flow"), "budget");
    var st = chartState(box, r, function (v) { return v.budget && Array.isArray(v.budget.months) && v.budget.months.some(function (m) { return m.i || m.o; }); });
    if (st !== false) return st;
    // Proposal 5 (BR-TODAY-59): «Φέτος» shows January to now; the other
    // periods keep the last 12 months (6 at size M) to see the trend.
    var b = r.budget, cur = b.cur, want = perOf(it) === "ytd" ? Math.max(1, +b.months[b.months.length - 1].mk.slice(5, 7)) : 12;
    if (it.size === "M") want = Math.min(want, 6);
    var ms = b.months.slice(-want), pys = L.opt(it, "ly") !== "off" && Array.isArray(b.py) && b.py.length === b.months.length ? b.py.slice(-want) : null;
    // P5: only the months with money in or out (from the first one), so
    // the bars are wider; «Όλος ο χρόνος» shows every month.
    var first = 0;
    while (first < ms.length - 1 && !ms[first].i && !ms[first].o) first++;
    var cut = first > 0 && !ui.flowAll;
    if (cut) { ms = ms.slice(first); if (pys) pys = pys.slice(first); }
    var n = ms.length;
    var hi = 1;
    ms.forEach(function (m) { hi = Math.max(hi, m.i, m.o); });
    var ly = pys && pys.some(function (m) { return m.i || m.o; });
    if (ly) pys.forEach(function (m) { hi = Math.max(hi, m.i, m.o); });
    var W = 600, Hh = 170, top = 8, base = 140, slot = W / n, bw = Math.max(4, slot * 0.32);
    var past = ms.slice(0, -1).filter(function (m) { return m.i || m.o; });
    var avgI = past.length ? past.reduce(function (a, m) { return a + m.i; }, 0) / past.length : 0;
    var avgO = past.length ? past.reduce(function (a, m) { return a + m.o; }, 0) / past.length : 0;
    var now = ms[n - 1];
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + Hh, class: "flow-chart", role: "img",
      "aria-label": t("fl.aria", { i: cashMoney(now.i, cur), o: cashMoney(now.o, cur), ai: cashMoney(Math.round(avgI), cur), ao: cashMoney(Math.round(avgO), cur) }) });
    function h(v) { return (base - top) * v / hi; }
    var ghosts = [];
    ms.forEach(function (m, i) {
      var x = i * slot + slot / 2;
      if (ly) {          // proposal 5: a year ago, as outlines behind the bars
        var pm = pys[i];
        ghosts.push(svgEl("rect", { x: (x - bw - 1).toFixed(1), y: (base - h(pm.i)).toFixed(1), width: bw.toFixed(1), height: Math.max(0, h(pm.i)).toFixed(1), rx: 2, class: "bar-ly in" }));
        ghosts.push(svgEl("rect", { x: (x + 1).toFixed(1), y: (base - h(pm.o)).toFixed(1), width: bw.toFixed(1), height: Math.max(0, h(pm.o)).toFixed(1), rx: 2, class: "bar-ly out" }));
      }
      var gi = svgEl("rect", { x: (x - bw - 1).toFixed(1), y: (base - h(m.i)).toFixed(1), width: bw.toFixed(1), height: Math.max(0, h(m.i)).toFixed(1), rx: 2, class: "bar-in" + (i === n - 1 ? " now" : "") });
      var go = svgEl("rect", { x: (x + 1).toFixed(1), y: (base - h(m.o)).toFixed(1), width: bw.toFixed(1), height: Math.max(0, h(m.o)).toFixed(1), rx: 2, class: "bar-out" + (i === n - 1 ? " now" : "") });
      var tip = monthShort(m.mk) + ": " + t("fl.in") + " " + cashMoney(m.i, cur) + " · " + t("fl.out") + " " + cashMoney(m.o, cur);
      if (ly && (pys[i].i || pys[i].o)) tip += " (" + t("fl.ly") + ": " + cashMoney(pys[i].i, cur) + " · " + cashMoney(pys[i].o, cur) + ")";
      [gi, go].forEach(function (r0) { var tt = svgEl("title"); tt.textContent = tip; r0.appendChild(tt); svg.appendChild(r0); });
      // P4 (BR-TODAY-58): the whole month slot is a button that opens
      // what the month is made of under the chart.
      var hit = svgEl("rect", { x: (i * slot).toFixed(1), y: 0, width: slot.toFixed(1), height: Hh, class: "bar-hit" + (ui.flowSel === m.mk ? " sel" : ""),
                                 tabindex: 0, role: "button", "aria-pressed": ui.flowSel === m.mk ? "true" : "false", "aria-label": tip });
      function pick() { if (editing) return; ui.flowSel = ui.flowSel === m.mk ? "" : m.mk; saveUi(); render(); }
      hit.addEventListener("click", function (e) { e.stopPropagation(); pick(); });
      hit.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      svg.appendChild(hit);
      var lab = svgEl("text", { x: x.toFixed(1), y: Hh - 10, "text-anchor": "middle", class: "bar-lab" + (i === n - 1 ? " now" : "") + (ui.flowSel === m.mk ? " sel" : "") });
      lab.textContent = monthShort(m.mk);
      svg.appendChild(lab);
    });
    ghosts.forEach(function (g) { svg.appendChild(g); });     // on top of the bars, so a year ago shows
    if (avgO) svg.appendChild(svgEl("line", { x1: 0, x2: W, y1: (base - h(avgO)).toFixed(1), y2: (base - h(avgO)).toFixed(1), class: "avg-out" }));
    svg.appendChild(svgEl("line", { x1: 0, x2: W, y1: base, y2: base, class: "bar-base" }));
    box.appendChild(svg);
    var leg = el("div", "chart-leg");
    var a = el("span", "leg in"); a.appendChild(el("i")); a.appendChild(document.createTextNode(t("fl.in") + " " + cashMoney(now.i, cur))); leg.appendChild(a);
    var o = el("span", "leg out"); o.appendChild(el("i")); o.appendChild(document.createTextNode(t("fl.out") + " " + cashMoney(now.o, cur))); leg.appendChild(o);
    var net = now.i - now.o;
    leg.appendChild(el("span", "leg net" + (net < 0 ? " neg" : ""), t("fl.net", { a: (net > 0 ? "+" : "") + cashMoney(net, cur) })));
    if (ly) { var lg = el("span", "leg ly"); lg.appendChild(el("i")); lg.appendChild(document.createTextNode(t("fl.ly"))); leg.appendChild(lg); }
    box.appendChild(leg);
    if (past.length) box.appendChild(el("div", "more", t("fl.avg", { i: cashMoney(Math.round(avgI), cur), o: cashMoney(Math.round(avgO), cur), n: past.length })));
    var selM = null;
    ms.forEach(function (m) { if (m.mk === ui.flowSel) selM = m; });
    if (selM) box.appendChild(flowDetail(selM, cur));
    else if (it.size !== "S") box.appendChild(el("div", "more dd-pick", t("dd.pick")));
    if (first > 0) {
      var all = el("button", "txt-btn fl-all", ui.flowAll ? t("fl.data") : t("fl.all"));
      all.type = "button";
      all.setAttribute("aria-pressed", ui.flowAll ? "true" : "false");
      all.addEventListener("click", function () { ui.flowAll = !ui.flowAll; saveUi(); render(); });
      box.appendChild(all);
    }
    return box;
  }
  // P4 (BR-TODAY-58): one month of the money chart, by main category,
  // with the way into Budget's list of that month.
  function ddList(rows, cur) {
    var hi = 1;
    rows.forEach(function (r0) { hi = Math.max(hi, r0.a); });
    var ul = el("ul", "hbars dd-bars");
    rows.forEach(function (r0) {
      var li = el("li", "hbar");
      li.appendChild(el("span", "hb-n", r0.n || t("dd.none")));
      var track = el("span", "hb-track"), fill = el("span", "hb-fill");
      fill.style.width = Math.max(2, r0.a / hi * 100).toFixed(1) + "%";
      track.appendChild(fill);
      li.appendChild(track);
      li.appendChild(el("span", "hb-v", cashMoney(r0.a, cur)));
      ul.appendChild(li);
    });
    return ul;
  }
  function ddClose(onClose) {
    var x = el("button", "icon-btn dd-x", "\u00d7");
    x.type = "button";
    x.setAttribute("aria-label", t("dd.close"));
    x.addEventListener("click", function (e) { e.stopPropagation(); onClose(); });
    return x;
  }
  function ddGo(label, app, target) {
    var b = el("button", "det-act dd-go", label);
    b.type = "button";
    b.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) { var H = host(); if (H) H.open(app, target); } });
    return b;
  }
  function flowDetail(m, cur) {
    var d = el("div", "dd");
    var head = el("div", "dd-head");
    var net = m.i - m.o;
    head.appendChild(el("strong", "", t("dd.month", { m: monthShort(m.mk) + " " + m.mk.slice(0, 4), i: cashMoney(m.i, cur), o: cashMoney(m.o, cur), n: t("dd.net", { a: (net > 0 ? "+" : "") + cashMoney(net, cur) }) })));
    head.appendChild(ddClose(function () { ui.flowSel = ""; saveUi(); render(); }));
    d.appendChild(head);
    var cols = el("div", "dd-cols");
    [["oc", "dd.out", "o", "dd.seeO"], ["ic", "dd.in", "i", "dd.seeI"]].forEach(function (c) {
      var rows = Array.isArray(m[c[0]]) ? m[c[0]] : [];
      if (!rows.length) return;
      var col = el("div", "dd-col");
      col.appendChild(el("div", "day-head", t(c[1])));
      col.appendChild(ddList(rows, cur));
      col.appendChild(ddGo(t(c[3]), "budget", { list: c[2], mk: m.mk }));
      cols.appendChild(col);
    });
    d.appendChild(cols);
    return d;
  }
  function owedWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "owed-w", t("w.owed"), "invoices");
    var st = chartState(box, r, function (v) {
      var iv = v.invoices, owe = (v.shop && v.shop.shops || []).some(function (x) { return x.owe > 0; });
      return (iv && (iv.n || iv.bills)) || owe;
    });
    if (st !== false) return st;
    var iv = r.invoices;
    if (iv && iv.n) {
      var cur = iv.cur, ag = iv.age, tot = iv.owed || 1;
      box.appendChild(el("div", "owed-big", t("ow.total", { a: cashMoney(iv.owed, cur), n: iv.n })));
      var bar = el("div", "age-bar");
      bar.setAttribute("role", "img");
      var parts = [["due", ag.due], ["a", ag.a], ["b", ag.b], ["c", ag.c]];
      bar.setAttribute("aria-label", parts.filter(function (p) { return p[1] > 0; }).map(function (p) { return t("ow." + p[0]) + " " + cashMoney(p[1], cur); }).join(", "));
      parts.forEach(function (p) {
        if (!(p[1] > 0)) return;
        var seg = el("span", "age " + p[0]);
        seg.style.width = (p[1] / tot * 100).toFixed(2) + "%";
        seg.title = t("ow." + p[0]) + ": " + cashMoney(p[1], cur);
        bar.appendChild(seg);
      });
      box.appendChild(bar);
      var leg = el("div", "chart-leg");
      parts.forEach(function (p) {
        if (!(p[1] > 0)) return;
        var has = Array.isArray(iv.list) && iv.list.some(function (x) { return x.g === p[0]; });
        var l = el(has ? "button" : "span", "leg age-" + p[0] + (has ? " dd-leg" : "") + (ui.owedSel === p[0] ? " sel" : ""));
        l.appendChild(el("i")); l.appendChild(document.createTextNode(t("ow." + p[0]) + " " + cashMoney(p[1], cur)));
        if (has) {
          l.type = "button";
          l.setAttribute("aria-pressed", ui.owedSel === p[0] ? "true" : "false");
          l.addEventListener("click", function (e) { e.stopPropagation(); if (editing) return; ui.owedSel = ui.owedSel === p[0] ? "" : p[0]; saveUi(); render(); });
        }
        leg.appendChild(l);
      });
      box.appendChild(leg);
      // P4: the documents behind the part picked, each one opens in Billing
      var sel = ui.owedSel && Array.isArray(iv.list) ? iv.list.filter(function (x) { return x.g === ui.owedSel; }) : [];
      if (sel.length) {
        var dd = el("div", "dd");
        var dh = el("div", "dd-head");
        dh.appendChild(el("strong", "", t("dd.part", { g: t("ow." + ui.owedSel), n: sel.length })));
        dh.appendChild(ddClose(function () { ui.owedSel = ""; saveUi(); render(); }));
        dd.appendChild(dh);
        var dl = el("ul", "cash-next dd-docs");
        sel.slice(0, 12).forEach(function (x) {
          var li = el("li", "in");
          var b = el("button", "dd-doc", "");
          b.type = "button";
          var name = [x.num, x.who].filter(Boolean).join(" · ");
          b.appendChild(el("span", "cash-t", name));
          b.appendChild(el("span", "cash-a", cashMoney(x.bal, cur)));
          b.appendChild(el("span", "dd-when", x.late > 0 ? t("dd.late", { d: x.late }) : t("dd.notyet")));
          b.setAttribute("aria-label", t("dd.open", { x: name }));
          b.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) { var H = host(); if (H) H.open("invoices", { invoice: x.id }); } });
          li.appendChild(b);
          dl.appendChild(li);
        });
        dd.appendChild(dl);
        box.appendChild(dd);
      }
      if (iv.top && iv.top.length && it.size !== "S") {
        var ul = el("ul", "cash-next");
        iv.top.forEach(function (x) {
          var li = el("li", "in");
          li.appendChild(el("span", "cash-t", x.who));
          li.appendChild(el("span", "cash-a", cashMoney(x.bal, cur)));
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
    } else if (iv) box.appendChild(el("div", "more w-none", t("ow.nothing")));
    var bits = [];
    if (iv && iv.bills) bits.push(t("ow.bills", { a: cashMoney(iv.iowe, iv.cur), n: iv.bills }));
    (r.shop && r.shop.shops || []).forEach(function (x) { if (x.owe > 0) bits.push(t("ow.creators", { a: cashMoney(x.owe, x.cur || (iv && iv.cur) || "EUR"), s: x.a })); });
    if (bits.length) box.appendChild(el("div", "owe-line", t("ow.iowe") + " " + bits.join(" · ")));
    return box;
  }
  function titlesWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "titles-w", t("w.titles"), "shop");
    var st = chartState(box, r, function (v) { return v.shop && (v.shop.shops || []).some(function (x) { return (x.titles && x.titles.length) || x.month; }); });
    if (st !== false) return st;
    r.shop.shops.forEach(function (x) {
      if (!(x.titles && x.titles.length) && !x.month) return;
      if (r.shop.shops.length > 1) box.appendChild(el("div", "day-head", x.a));
      if (x.month) box.appendChild(el("div", "more", t("ti.month", { o: x.month.o, g: x.cur ? cashMoney(x.month.g, x.cur) : "" }) + (x.month.pe ? " · " + t("k.wait", { n: x.month.pe }) : "")));
      if (!(x.titles && x.titles.length)) return;
      var hi = 1;
      x.titles.forEach(function (r0) { hi = Math.max(hi, r0.q); });
      var ul = el("ul", "hbars");
      ul.setAttribute("aria-label", t("ti.aria"));
      x.titles.slice(0, +L.opt(it, "rows") || (it.size === "M" || it.size === "S" ? 5 : 8)).forEach(function (r0) {
        var li = el("li", "hbar dd-row");
        // P4: a title opens Shop's products on it
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        li.setAttribute("aria-label", t("dd.title", { x: r0.n }));
        var go = function (e) { e.stopPropagation(); if (!editing) { var H = host(); if (H) H.open("shop", { shop: x.a, view: "products", q: r0.n }); } };
        li.addEventListener("click", go);
        li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
        li.appendChild(el("span", "hb-n", r0.n));
        var track = el("span", "hb-track");
        var fill = el("span", "hb-fill");
        fill.style.width = Math.max(2, r0.q / hi * 100).toFixed(1) + "%";
        track.appendChild(fill);
        li.appendChild(track);
        li.appendChild(el("span", "hb-v", t("ti.q", { q: r0.q }) + (x.cur ? " · " + cashMoney(r0.s, x.cur) : "")));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    });
    staleNote(box, r.shop.shops);
    return box;
  }

  // ---------- Πίνακας proposal 6 (BR-TODAY-63): four more charts ----------
  // Categories (Budget, over the card's period), plan against actual
  // (Budget's year plan), clients and weeks (Billing's issued
  // documents). Read-only, amounts through cashMoney (Hide amounts).
  function catRows(ms, key) {
    var by = {}, order = [];
    ms.forEach(function (m) {
      (m[key] || []).forEach(function (c) {
        var n = c.n || "";
        if (!(n in by)) { by[n] = 0; order.push(n); }
        by[n] += c.a;
      });
    });
    return order.map(function (n) { return { n: n, a: by[n] }; }).filter(function (x) { return x.a > 0; })
      .sort(function (a, b) { return b.a - a.a || (a.n < b.n ? -1 : 1); }).slice(0, 6);
  }
  function catsWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "cats-w", t("w.cats"), "budget");
    var st = chartState(box, r, function (v) { return v.budget && Array.isArray(v.budget.months) && v.budget.months.some(function (m) { return (m.oc && m.oc.length) || (m.ic && m.ic.length); }); });
    if (st !== false) return st;
    var b = r.budget, inc = L.opt(it, "k") === "i", per = perOf(it);
    var len = periodLen(b.months, per), ms = b.months.slice(b.months.length - len);
    var rows = catRows(ms, inc ? "ic" : "oc");
    box.appendChild(el("div", "more", t(inc ? "ct.in" : "ct.out", { p: t("pd." + per) })));
    if (!rows.length) { box.appendChild(el("div", "more", t("k.none"))); return box; }
    box.appendChild(ddList(rows, b.cur));
    var last = ms[ms.length - 1];
    box.appendChild(ddGo(t("ct.list"), "budget", { list: inc ? "i" : "o", mk: last.mk }));
    return box;
  }
  function planWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "plan-w", t("w.plan"), "budget");
    var st = chartState(box, r, function (v) { return v.budget && v.budget.plan && Array.isArray(v.budget.plan.months); });
    if (st !== false) return st;
    var b = r.budget, pl = b.plan, k = L.opt(it, "k") === "i" ? "i" : "o", cur = b.cur;
    var nowM = +res.today.slice(5, 7), ms = pl.months;
    var P = 0, A = 0;
    // the sums cover only the months that have a plan, up to this one
    ms.slice(0, nowM).forEach(function (m) { if (m["p" + k] > 0) { P += m["p" + k]; A += m["a" + k]; } });
    box.appendChild(el("div", "more", t(k === "i" ? "pl.in" : "pl.out", { a: cashMoney(A, cur), p: cashMoney(P, cur), y: pl.y })));
    var hi = 1;
    ms.forEach(function (m) { hi = Math.max(hi, m["p" + k], m["a" + k]); });
    var W = 600, Hh = 150, top = 8, base = 124, slot = W / 12, bw = Math.max(4, slot * 0.5);
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + Hh, class: "flow-chart plan-chart", role: "img", "aria-label": t(k === "i" ? "pl.in" : "pl.out", { a: cashMoney(A, cur), p: cashMoney(P, cur), y: pl.y }) });
    function h(v) { return (base - top) * v / hi; }
    ms.forEach(function (m, i) {
      var x = i * slot + slot / 2, p = m["p" + k], a = i < nowM ? m["a" + k] : 0;
      var over = k === "o" ? a > p && p > 0 : a < p && i < nowM - 1;
      var ra = svgEl("rect", { x: (x - bw / 2).toFixed(1), y: (base - h(a)).toFixed(1), width: bw.toFixed(1), height: Math.max(0, h(a)).toFixed(1), rx: 2, class: "bar-" + (k === "i" ? "in" : "out") + (over ? " over" : "") });
      var tt = svgEl("title");
      tt.textContent = monthShort(m.mk) + ": " + t("pl.tip", { a: cashMoney(a, cur), p: cashMoney(p, cur) });
      ra.appendChild(tt);
      svg.appendChild(ra);
      if (p > 0) svg.appendChild(svgEl("line", { x1: (x - bw / 2 - 3).toFixed(1), x2: (x + bw / 2 + 3).toFixed(1), y1: (base - h(p)).toFixed(1), y2: (base - h(p)).toFixed(1), class: "plan-line" }));
      var lab = svgEl("text", { x: x.toFixed(1), y: Hh - 8, "text-anchor": "middle", class: "bar-lab" + (i === nowM - 1 ? " now" : "") });
      lab.textContent = monthShort(m.mk);
      svg.appendChild(lab);
    });
    box.appendChild(svg);
    var leg = el("div", "chart-leg");
    var l1 = el("span", "leg " + (k === "i" ? "in" : "out")); l1.appendChild(el("i")); l1.appendChild(document.createTextNode(t("pl.actual")));
    var l2 = el("span", "leg plan"); l2.appendChild(el("i")); l2.appendChild(document.createTextNode(t("pl.plan")));
    leg.appendChild(l1); leg.appendChild(l2);
    box.appendChild(leg);
    return box;
  }
  function clientsWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "clients-w", t("w.clients"), "invoices");
    var st = chartState(box, r, function (v) { return v.invoices && Array.isArray(v.invoices.cli) && v.invoices.cli.length; });
    if (st !== false) return st;
    var iv = r.invoices;
    box.appendChild(el("div", "more", t("cl.sub")));
    box.appendChild(ddList(iv.cli.map(function (c) { return { n: c.who, a: c.a }; }), iv.cur));
    return box;
  }
  function weekWidget(it, res) {
    var r = statsOf(res);
    var box = chartShell(it, "week-w", t("w.week"), "invoices");
    var st = chartState(box, r, function (v) { return v.invoices && Array.isArray(v.invoices.wk) && v.invoices.wk.some(function (w) { return w.a; }); });
    if (st !== false) return st;
    var iv = r.invoices, wk = iv.wk, cur = iv.cur, n = wk.length, now = wk[n - 1], prev = wk[n - 2];
    box.appendChild(el("div", "more", t("wk.sub", { a: cashMoney(now.a, cur) }) + (prev ? " · " + t("wk.prev", { a: cashMoney(prev.a, cur) }) : "")));
    var hi = 1;
    wk.forEach(function (w) { hi = Math.max(hi, w.a); });
    var W = 600, Hh = 140, top = 8, base = 114, slot = W / n, bw = Math.max(6, slot * 0.55);
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + Hh, class: "flow-chart week-chart", role: "img", "aria-label": t("wk.aria", { a: cashMoney(now.a, cur) }) });
    wk.forEach(function (w, i) {
      var x = i * slot + slot / 2, v = Math.max(0, w.a), hh = (base - top) * v / hi;
      var rc = svgEl("rect", { x: (x - bw / 2).toFixed(1), y: (base - hh).toFixed(1), width: bw.toFixed(1), height: hh.toFixed(1), rx: 2, class: "bar-in" + (i === n - 1 ? " now" : "") });
      var tt = svgEl("title");
      tt.textContent = t("wk.of", { d: dayShort(w.w) }) + ": " + cashMoney(w.a, cur);
      rc.appendChild(tt);
      svg.appendChild(rc);
      var lab = svgEl("text", { x: x.toFixed(1), y: Hh - 8, "text-anchor": "middle", class: "bar-lab" + (i === n - 1 ? " now" : "") });
      lab.textContent = dayShort(w.w);
      svg.appendChild(lab);
    });
    box.appendChild(svg);
    return box;
  }
  function dayShort(ymd) {
    try { return new Date(ymd + "T12:00:00").toLocaleDateString(loc(), { day: "numeric", month: "numeric" }); }
    catch (e) { return ymd.slice(8, 10) + "/" + ymd.slice(5, 7); }
  }

  // Πίνακας W18 (BR-TODAY-45): a chart from a shop read older than an
  // hour is dimmed with its time; older than a day it warns, both with
  // Refresh.
  function staleNote(box, shops) {
    var X = window.OrosTodayExt;
    if (!X || typeof X.ageOf !== "function") return;
    var at = 0;
    (shops || []).forEach(function (x) { if (x.at > 0 && (!at || x.at < at)) at = x.at; });
    var age = at ? X.ageOf(at) : "";
    if (!age) return;
    box.classList.add("x-" + age);
    var f = el("div", "det-acts x-foot");
    f.appendChild(el("span", "more" + (age === "stale" ? " late" : ""), t(age === "stale" ? "x.stale" : "x.old", { w: X.when({ locale: loc }, at) })));
    f.appendChild(X.refreshBtn(attnCtx()));
    box.appendChild(f);
  }

  var CASH_DAYS = 30, cashRes = null, cashSeq = 0;
  // Proposal 11: the cash card's own number of days (14, 30, 60 or 90).
  function cashDays() {
    var c = L.norm(layout).items.filter(function (x) { return x.id === "cash"; })[0];
    return +L.opt(c, "days") || CASH_DAYS;
  }
  function cashLoad(res) {
    var H = host(), my = ++cashSeq;
    if (!H || typeof H.cash !== "function" || (wantIds().indexOf("cash") < 0 && wantIds().indexOf("tips") < 0)) return;
    var days = cashDays();
    H.cash(days).then(function (o) {
      if (my !== cashSeq) return;
      var C = window.OrosTodayCash;
      var v = !o ? { off: true } : o.strict ? { strict: true } : (C ? C.forecast(o, res.today, days) : null);
      var was = JSON.stringify(cashRes);
      cashRes = { today: res.today, v: v };
      if (was !== JSON.stringify(cashRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function cashHidden() {
    try { var A = window.OrosTodayAttn; return !!(A && A.state().hide); } catch (e) { return false; }
  }
  function cashMoney(c, cur) {
    if (cashHidden()) return "•••";
    try { return new Intl.NumberFormat(loc(), { style: "currency", currency: cur }).format(c / 100); }
    catch (e) { return (c / 100).toFixed(2) + " " + cur; }
  }
  function cashChart(f) {
    var NS = "http://www.w3.org/2000/svg", W = 300, Hh = 48, pts = f.series, n = pts.length;
    var lo = Math.min(0, f.low.a), hi = lo;
    pts.forEach(function (p) { if (p.a > hi) hi = p.a; });
    if (hi === lo) hi = lo + 1;
    function y(a) { return (Hh - 4) - (a - lo) / (hi - lo) * (Hh - 8) + 2; }
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + Hh);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "cash-chart");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t("cs.chart"));
    if (lo < 0) {
      var z = document.createElementNS(NS, "line");
      z.setAttribute("x1", "0"); z.setAttribute("x2", String(W));
      z.setAttribute("y1", String(y(0))); z.setAttribute("y2", String(y(0)));
      z.setAttribute("class", "cash-zero");
      svg.appendChild(z);
    }
    var d = "";
    pts.forEach(function (p, i) {          // steps: a balance holds until the next move
      var x = n > 1 ? i / (n - 1) * W : 0, yy = y(p.a).toFixed(1);
      d += (i ? " H" + x.toFixed(1) + " V" + yy : "M0 " + yy);
    });
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", "cash-line" + (f.neg ? " neg" : ""));
    svg.appendChild(path);
    // W27 (proposal 28): the lowest day is marked on the curve.
    var li = -1;
    pts.forEach(function (p, i) { if (li < 0 && p.d === f.low.d && p.a === f.low.a) li = i; });
    if (li >= 0 && f.low.a < (pts[0] ? pts[0].a : 0)) {
      var dot = document.createElementNS(NS, "circle");
      dot.setAttribute("cx", (n > 1 ? li / (n - 1) * W : 0).toFixed(1));
      dot.setAttribute("cy", y(f.low.a).toFixed(1));
      dot.setAttribute("r", "3");
      dot.setAttribute("class", "cash-low");
      svg.appendChild(dot);
    }
    return svg;
  }
  function cashWidget(it, res) {
    var H = host();
    if (!H || typeof H.cash !== "function") return null;
    var r = cashRes && cashRes.today === res.today ? cashRes.v : null;
    if (r && r.off && !editing) return null;
    var box = shellOf(it);
    box.className += " tile cash-w";
    var head = el("div", "cash-head");
    var dn = r && r.days ? r.days : cashDays();
    head.appendChild(el("div", "tile-label", dn === CASH_DAYS ? t("w.cash") : t("w.cashN", { n: dn })));
    var open = el("button", "det-act cash-open", t("cs.open"));
    open.type = "button";
    open.title = t("cs.hint");
    open.addEventListener("click", function (e) { e.stopPropagation(); if (!editing) H.open("budget"); });
    head.appendChild(open);
    box.appendChild(head);
    var go = el("div", "cash-body");
    go.title = t("cs.hint");
    go.addEventListener("click", function () { if (!editing) H.open("budget"); });
    box.appendChild(go);
    if (!r) { go.appendChild(el("div", "more", t("cs.wait"))); return box; }
    if (r.off) { go.appendChild(el("div", "more", t("d.cash"))); return box; }
    if (r.strict) { go.appendChild(el("div", "more", t("cs.strict"))); return box; }
    var f = r, cur = f.cur;
    if (f.known) {
      var big = el("div", "cash-big");
      big.appendChild(el("span", "cash-now", t("cs.now", { a: cashMoney(f.start, cur) })));
      big.appendChild(el("span", "cash-arrow", " → "));
      big.appendChild(el("span", "cash-end" + (f.end < 0 ? " neg" : ""), t("cs.end", { n: f.days, a: cashMoney(f.end, cur) })));
      go.appendChild(big);
    } else go.appendChild(el("div", "more", t("cs.noAcc")));
    if (f.neg) go.appendChild(el("div", "cash-warn", t("cs.neg", { d: dayName(f.neg, res.today), a: cashMoney(f.low.a, cur) })));
    else if (f.known && f.low.a < f.start) go.appendChild(el("div", "more", t("cs.low", { a: cashMoney(f.low.a, cur), d: dayName(f.low.d, res.today) })));
    // item 17: what may come in (to invoice) or go out (creators' dues)
    if (f.maybe && (f.maybe.in || f.maybe.out)) {
      var mbits = [];
      if (f.maybe.in) mbits.push(t("cs.mIn", { a: cashMoney(f.maybe.in, cur) }));
      if (f.maybe.out) mbits.push(t("cs.mOut", { a: cashMoney(f.maybe.out, cur) }));
      go.appendChild(el("div", "more cash-maybe", t("cs.maybe", { l: mbits.join(" · ") }) + (f.known ? " " + t("cs.mEnd", { a: cashMoney(f.maybe.end, cur) }) : "")));
    }
    if (!f.ins && !f.outs) go.appendChild(el("div", "more", t("cs.none", { n: f.days })));
    else {
      var io = el("div", "cash-io");
      io.appendChild(el("span", "cash-in", t("cs.in", { a: cashMoney(f.ins, cur) })));
      io.appendChild(el("span", "cash-out", t("cs.out", { a: cashMoney(f.outs, cur) })));
      go.appendChild(io);
      if (f.known || f.series.length > 1) go.appendChild(cashChart(f));
      if (it.size !== "S" && f.next.length) {
        var ul = el("ul", "cash-next");
        f.next.forEach(function (m) {
          var li = el("li", m.a < 0 ? "out" : "in");
          li.appendChild(el("span", "cash-d", dayName(m.d, res.today)));
          li.appendChild(el("span", "cash-t", m.t || ""));
          li.appendChild(el("span", "cash-a", (m.a > 0 ? "+" : "") + cashMoney(m.a, cur)));
          ul.appendChild(li);
        });
        go.appendChild(ul);
      }
    }
    if (f.late.in || f.late.out) go.appendChild(el("div", "more", t("cs.late", { i: cashMoney(f.late.in, cur), o: cashMoney(f.late.out, cur) })));
    if (f.other) go.appendChild(el("div", "more", t("cs.other", { n: f.other })));
    return box;
  }
  // Πίνακας W12 (BR-TODAY-33): AI use this month, the smart bar's own
  // figures (orosToday.aiUse): what the Assistant used on your own keys,
  // what a service itself says, Tavily's free searches, and Claude's
  // requests through orOS Gate today. Money hides under Sensitive work
  // and with Hide amounts. Read only.
  var aiRes = null, aiSeq = 0;
  function aiLoad(res) {
    var H = host(), my = ++aiSeq;
    if (!H || typeof H.aiUse !== "function" || wantIds().indexOf("ai") < 0) return;
    H.aiUse().then(function (o) {
      if (my !== aiSeq) return;
      var was = JSON.stringify(aiRes);
      aiRes = { today: res.today, v: o || null };
      if (was !== JSON.stringify(aiRes) && !editing && !document.querySelector(".w.dragging")) render();
    }, function () {});
  }
  function usd(v) {
    try { return new Intl.NumberFormat(loc(), { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", maximumFractionDigits: 2 }).format(v); }
    catch (e) { return "$" + (Math.round(v * 100) / 100).toFixed(2); }
  }
  function tokText(n) {
    n = Math.max(0, Math.round(n || 0));
    try { return new Intl.NumberFormat(loc(), { notation: "compact", maximumFractionDigits: 1 }).format(n); } catch (e) { return String(n); }
  }
  function aiBar(frac) {
    var b = el("div", "ai-bar");
    b.setAttribute("aria-hidden", "true");
    var f = el("span", frac >= 1 ? "over" : frac >= 0.8 ? "near" : "");
    f.style.width = Math.max(2, Math.min(100, Math.round(frac * 100))) + "%";
    b.appendChild(f);
    return b;
  }
  function aiWidget(it, res) {
    var H = host();
    if (!H || typeof H.aiUse !== "function") return null;
    var r = aiRes && aiRes.today === res.today ? aiRes : null;
    if (r && !r.v && !editing) return null;
    var box = shellOf(it);
    box.className += " tile ai-w";
    var head = el("div", "cash-head");
    head.appendChild(el("div", "tile-label", t("w.ai")));
    var open = el("button", "det-act", t("ai.open"));
    open.type = "button";
    open.addEventListener("click", function () { if (!editing) H.open("assistant"); });
    head.appendChild(open);
    box.appendChild(head);
    var body = el("div", "cash-body ai-body");
    box.appendChild(body);
    if (!r) { body.appendChild(el("div", "ai-line", t("cs.wait"))); return box; }
    if (!r.v) { body.appendChild(el("div", "ai-line", t("d.ai"))); return box; }
    var o = r.v, a = o.ai, money = o.money && !cashHidden();
    if (a) {
      var main = "", frac = 0, who = "";
      if (money && a.bal) {
        main = a.bal.of ? usd(a.bal.used) + " / " + usd(a.bal.of) : usd(a.bal.used);
        frac = a.bal.of ? a.bal.used / a.bal.of : 0;
        who = o.bname;
      } else if (money && a.usd) {
        main = "≈ " + usd(a.usd) + (a.cap ? " / " + usd(a.cap) : "");
        frac = a.cap ? a.usd / a.cap : 0;
        who = t("ai.est");
      } else if (a.tok) main = t("ai.tok", { n: tokText(a.tok) });
      if (main) {
        body.appendChild(el("div", "cash-big", main));
        if (who) body.appendChild(el("div", "ai-line", who));
        if (frac) body.appendChild(aiBar(frac));
      }
      if (a.over || a.near) body.appendChild(el("div", "cash-warn", t(a.over ? "ai.over" : "ai.near")));
      if (it.size !== "S" && a.provs.length) {
        var ul = el("ul", "cash-next ai-provs");
        a.provs.slice(0, 5).forEach(function (p, i) {
          var li = el("li");
          li.appendChild(el("span", "cash-t", o.names[i] || p.pid));
          li.appendChild(el("span", "cash-a", t("ai.tok", { n: tokText(p.tok) }) + (money && p.usd ? " · ≈ " + usd(p.usd) : "")));
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      if (a.ws) body.appendChild(el("div", "ai-line", t("ai.web", { n: a.ws })));
      if (a.tav) body.appendChild(el("div", "ai-line", t("ai.tav", { n: a.tav, max: o.free })));
    } else body.appendChild(el("div", "ai-line w-none", t("ai.none")));
    var c = o.claude;
    if (c) {
      var cl = el("div", c.wait ? "cash-warn" : "ai-line", c.wait ? t("ai.wait", { n: c.wait }) : t("ai.gate", { n: c.calls, c: c.changes }));
      body.appendChild(cl);
      if (c.wait) {
        var see = el("button", "det-act", t("ai.see"));
        see.type = "button";
        see.addEventListener("click", function () {
          var p = parentWin();
          if (!editing && p && typeof p.__orosOpenAt === "function") p.__orosOpenAt("settings", { section: "services", item: "gate-wait" });
        });
        body.appendChild(see);
      }
    }
    if (o.usage && /^https:\/\/claude\.ai\//.test(o.usage)) {
      var lk = el("a", "ai-line ai-limits", t("ai.limits"));
      lk.href = o.usage;
      lk.target = "_blank";
      lk.rel = "noopener noreferrer";
      body.appendChild(lk);
    }
    return box;
  }
  function askWidget(it, res) {
    if (!canBrief() && !editing) return null;
    var box = shellOf(it);
    box.className += " group ask-w";
    var head = el("div", "group-head static");
    head.appendChild(el("span", "", t("w.ask")));
    box.appendChild(head);
    var form = el("form", "ask-form");
    var uid = "ak" + Math.random().toString(36).slice(2, 8);
    var lab = el("label", "sr-only", t("k.label"));
    lab.htmlFor = uid;
    var inp = el("input");
    inp.id = uid;
    inp.type = "text";
    inp.maxLength = ASK_MAX;
    inp.placeholder = t("k.ph");
    inp.setAttribute("autocomplete", "off");
    var go = el("button", "det-act ask-go", t("k.go"));
    go.type = "submit";
    // W4b (Π17): «Σημείωσέ το» hands the text to the Assistant to put
    // in the right app; its cards ask before anything is added.
    var cap = el("button", "det-act ask-cap", t("k.cap"));
    cap.type = "button";
    cap.title = t("k.capHint");
    form.appendChild(lab);
    form.appendChild(inp);
    form.appendChild(go);
    form.appendChild(cap);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = inp.value.trim();
      if (!q) { inp.focus(); return; }
      briefing("ask", q);
      inp.value = "";
    });
    cap.addEventListener("click", function () {
      var q = inp.value.trim(), p = parentWin();
      if (!q) { inp.focus(); return; }
      if (!canBrief() || !p || typeof p.__orosOpenAt !== "function") return;
      p.__orosOpenAt("assistant", { ask: t("k.capPre") + q.slice(0, ASK_MAX), send: 1 });
      inp.value = "";
    });
    box.appendChild(form);
    var acts = el("div", "det-acts ask-acts");
    var sunday = new Date().getDay() === 0;
    var evening = !!document.querySelector(".w-eve");
    [["day", "k.day"], ["evening", "k.eve"], ["week", "k.week"], ["plan", "k.plan"], ["meet", "k.meet"]].forEach(function (x) {
      var b = el("button", "det-act" + ((x[0] === "week" && sunday) || (x[0] === "evening" && evening) ? " ask-now" : ""), t(x[1]));
      b.type = "button";
      b.addEventListener("click", function () { briefing(x[0]); });
      acts.appendChild(b);
    });
    var rd = el("button", "det-act ask-read", t("k.read"));
    rd.type = "button";
    rd.addEventListener("click", function () { readAloud(res); });
    acts.appendChild(rd);
    box.appendChild(acts);
    box.appendChild(el("div", "more ask-hint", t("k.hint")));
    return box;
  }
  function askAssistant(r, info) {
    var H = host(), p = parentWin();
    if (!H || !p || typeof p.__orosOpenAt !== "function") return;
    var text = H.askText(r, info.name, dateLong(assist ? assist.today : ""), LANG);
    p.__orosOpenAt("assistant", { ask: text });
    toast(t("asked"));
  }

  // ---------- 4. Settings dialog ----------
  // ---------- Πίνακας W16: settings tabs + search ----------
  var setPane = "gen";
  function fold(x) { return String(x || "").toLocaleLowerCase(LANG).normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function setTabs(body, panes) {
    var find = el("input", "set-find");
    find.type = "search";
    find.placeholder = t("sg.find");
    find.setAttribute("aria-label", t("sg.find"));
    var bar = el("div", "set-tabs");
    bar.setAttribute("role", "tablist");
    var none = el("div", "set-row hint set-none", t("sg.none"));
    none.hidden = true;
    var btns = panes.map(function (pp) {
      var b = el("button", "set-tab", t(pp[0] === "attn" ? "s.attn" : "sg." + pp[0]));
      b.type = "button";
      b.setAttribute("role", "tab");
      b.id = "set-tab-" + pp[0];
      pp[1].id = "set-pane-" + pp[0];
      pp[1].setAttribute("role", "tabpanel");
      pp[1].setAttribute("aria-labelledby", b.id);
      b.setAttribute("aria-controls", pp[1].id);
      b.addEventListener("click", function () { setPane = pp[0]; show(); });
      b.addEventListener("keydown", function (e) {
        var i = btns.indexOf(b), n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : -2;
        if (n === -2) return;
        e.preventDefault();
        n = (n + btns.length) % btns.length;
        setPane = panes[n][0]; show(); btns[n].focus();
      });
      bar.appendChild(b);
      return b;
    });
    function show() {
      var q = fold(find.value.trim());
      bar.hidden = !!q;
      var hits = 0;
      panes.forEach(function (pp, i) {
        var on = q ? true : pp[0] === setPane;
        pp[1].hidden = !on;
        btns[i].setAttribute("aria-selected", pp[0] === setPane ? "true" : "false");
        btns[i].tabIndex = pp[0] === setPane ? 0 : -1;
        Array.prototype.forEach.call(pp[1].children, function (n) {
          if (!q) { n.hidden = false; return; }
          var m = fold(n.textContent).indexOf(q) >= 0 || Array.prototype.some.call(n.querySelectorAll("input[placeholder]"), function (x) { return fold(x.placeholder).indexOf(q) >= 0; });
          n.hidden = !m || n.classList.contains("set-sub");
          if (m && !n.classList.contains("set-sub")) hits++;
        });
      });
      none.hidden = !q || hits > 0;
    }
    find.addEventListener("input", show);
    body.appendChild(find);
    body.appendChild(bar);
    body.appendChild(none);
    panes.forEach(function (pp) { body.appendChild(pp[1]); });
    if (!panes.some(function (pp) { return pp[0] === setPane; })) setPane = "gen";
    show();
    // The open tab takes the focus, not the search (no keyboard popping up on a phone).
    btns.forEach(function (b) { b.autofocus = b.getAttribute("aria-selected") === "true"; });
  }

  function settingsDialog() {
    var H = host();
    if (!H) return;
    var body = $("set-body");
    body.textContent = "";
    var s = H.settings();
    function save(name, v, id) {
      if (!H.setSetting(name, v, id)) toast(t("s.fail"));
      refresh();
    }
    function check(label, hint, value, onChange) {
      var row = el("div", "set-row");
      var lab = el("label");
      var box = el("input");
      box.type = "checkbox";
      box.checked = !!value;
      var uid = "c" + Math.random().toString(36).slice(2, 8);
      box.id = uid;
      lab.htmlFor = uid;
      lab.appendChild(document.createTextNode(label));
      if (hint) lab.appendChild(el("span", "hint", hint));
      box.addEventListener("change", function () { onChange(box.checked); });
      row.appendChild(lab);
      row.appendChild(box);
      return row;
    }
    // Πίνακας W16 (BR-TODAY-43): the settings in four tabs, with a search
    // over all of them.
    var gen = el("div", "set-pane"), attn = el("div", "set-pane"), src = el("div", "set-pane"), notes = el("div", "set-pane");
    var PANES = [["gen", gen], ["attn", attn], ["src", src], ["notes", notes]];
    gen.appendChild(check(t("sv.on"), t("sv.onHint"), simple, function (v) { setSimple(v); if (last) render(); }));
    if (window.OrosTodaySkin) window.OrosTodaySkin.settings(gen, check, refresh);   // BR-TODAY-93: quiet hours, stillness, Village view
    notes.appendChild(check(t("s.on"), t("s.onHint"), s.on.v, function (v) { save("on", v); }));
    var hr = el("div", "set-row");
    var hl = el("label");
    hl.htmlFor = "set-hour";
    hl.appendChild(document.createTextNode(t("s.hour")));
    hl.appendChild(el("span", "hint", t("s.hourHint")));
    var sel = el("select");
    sel.id = "set-hour";
    for (var h = 0; h <= 12; h++) {
      var o = el("option", "", (h < 10 ? "0" : "") + h + ":00");
      o.value = String(h);
      if (h === s.hour.v) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener("change", function () { save("hour", +sel.value); });
    hr.appendChild(hl);
    hr.appendChild(sel);
    notes.appendChild(hr);
    notes.appendChild(check(t("s.absorb"), t("s.absorbHint"), s.absorb.v, function (v) { save("absorb", v); }));
    var Ag = parentWin() && parentWin().OrosTodayAgg;
    // W10 (BR-TODAY-31): names in the notices, the evening notice
    if (Ag && typeof Ag.namesOf === "function") {
      notes.appendChild(check(t("s.names"), t("s.namesHint"), Ag.namesOf(s), function (v) { save("names", v); }));
      notes.appendChild(check(t("s.night"), t("s.nightHint"), Ag.nightOf(s), function (v) { save("night", v); }));
    }
    // Evening view (T3)
    if (Ag && typeof Ag.eveOf === "function") {
      var er = el("div", "set-row");
      var el2 = el("label", "");
      el2.setAttribute("for", "set-eve");
      el2.appendChild(document.createTextNode(t("s.eve")));
      el2.appendChild(el("span", "hint", t("s.eveHint")));
      var es = el("select");
      es.id = "set-eve";
      var curEve = Ag.eveOf(s);
      [0].concat([15, 16, 17, 18, 19, 20, 21, 22, 23]).forEach(function (h) {
        var o = el("option", "", h ? (h < 10 ? "0" : "") + h + ":00" : t("s.eveOff"));
        o.value = String(h);
        if (h === curEve) o.selected = true;
        es.appendChild(o);
      });
      es.addEventListener("change", function () { save("eve", +es.value); });
      er.appendChild(el2);
      er.appendChild(es);
      notes.appendChild(er);
    }
    // Tips of the day (T2): the kinds muted on this device
    var ts = tipsState();
    if (ts) {
      gen.appendChild(el("div", "set-sub", t("s.tips")));
      var tr = el("div", "set-row");
      var tn = el("span", "hint", ts.mute.length === 1 ? t("s.tipsN1") : ts.mute.length ? t("s.tipsN", { n: ts.mute.length }) : t("s.tipsNone"));
      tr.appendChild(tn);
      if (ts.mute.length) {
        var tb = el("button", "det-act");
        tb.type = "button";
        tb.textContent = t("s.tipsOn");
        tb.addEventListener("click", function () {
          saveTips(window.OrosTodayTips.unmute(tipsState(), last ? last.today : ""));
          tn.textContent = t("s.tipsDone");
          tb.remove();
          render();
        });
        tr.appendChild(tb);
      }
      gen.appendChild(tr);
    }
    if (window.OrosTodayAttn && last) {
      window.OrosTodayAttn.settings(attn, attnCtx(), "attn");
      window.OrosTodayAttn.settings(src, attnCtx(), "src");
    }
    src.appendChild(el("div", "set-sub", t("s.apps")));
    var apps = last ? last.apps : [];
    if (!apps.length) src.appendChild(el("div", "set-row", t("s.none")));
    var anySens = false;
    apps.forEach(function (a) {
      if (a.sensitive) anySens = true;
      var row = check(a.name, "", a.on, function (v) { save("app", v, a.id); });
      if (a.sensitive) row.querySelector("label").insertBefore(el("span", "tag", t("s.sens")), row.querySelector("label").childNodes[1] || null);
      src.appendChild(row);
    });
    if (anySens) src.appendChild(el("div", "set-row hint", t("s.sensHint")));
    setTabs(body, PANES);
    $("set-dlg").showModal();
  }

  // ---------- 5. Keyboard (Contract Β) + palette ----------
  // Πίνακας W19 (BR-TODAY-46): single keys while nothing is being typed
  // and no dialog is open: j / k next / previous line, x «Το ξέρω» and
  // s «Αύριο» on a line of Needs you, / the command bar, ? the list of
  // keys. Enter opens the line (it is a button).
  var KEYS = ["j", "k", "x", "s", "/", "?"];
  function typing(t0) {
    return !!t0 && (t0.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t0.tagName));
  }
  function lineBtns() {
    return Array.prototype.filter.call(document.querySelectorAll("#main .row > button.open"), function (b) {
      return b.offsetParent !== null;
    });
  }
  function keysDialog() {
    var d = document.getElementById("keys-dlg");
    if (!d) {
      d = el("dialog", "keys-dlg");
      d.id = "keys-dlg";
      d.setAttribute("aria-labelledby", "keys-title");
      document.body.appendChild(d);
    }
    d.textContent = "";
    var h = el("h2", "", t("ky.title"));
    h.id = "keys-title";
    d.appendChild(h);
    var dl = el("dl", "keys-list");
    [["J / K", "ky.jk"], ["Enter", "ky.enter"], ["X", "ky.x"], ["S", "ky.s"], ["/", "ky.slash"], ["?", "ky.q"]].forEach(function (r) {
      var dt = el("dt");
      dt.appendChild(el("kbd", "", r[0]));
      dl.appendChild(dt);
      dl.appendChild(el("dd", "", t(r[1])));
    });
    d.appendChild(dl);
    var c = el("button", "txt-btn primary", t("close"));
    c.type = "button";
    c.addEventListener("click", function () { d.close(); });
    var f = el("div", "keys-foot");
    f.appendChild(c);
    d.appendChild(f);
    d.showModal();
  }
  function wireKeys() {
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (KEYS.indexOf(e.key) < 0 || typing(e.target) || document.querySelector("dialog[open]") || editing) return;
      if (e.key === "?") { e.preventDefault(); keysDialog(); return; }
      if (e.key === "/") {
        var inp = document.querySelector(".cmd-form input");
        if (inp) { e.preventDefault(); inp.focus(); }
        return;
      }
      var list = lineBtns(), at = list.indexOf(document.activeElement);
      if (e.key === "j" || e.key === "k") {
        if (!list.length) return;
        e.preventDefault();
        var n = at < 0 ? (e.key === "j" ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, at + (e.key === "j" ? 1 : -1)));
        list[n].focus();
        list[n].scrollIntoView({ block: "nearest" });
        return;
      }
      var li = document.activeElement && document.activeElement.closest ? document.activeElement.closest(".attn-row") : null;
      var A = window.OrosTodayAttn;
      if (!li || !A || typeof A.keyAct !== "function") return;
      e.preventDefault();
      if (A.keyAct(li.getAttribute("data-k"), e.key)) {
        // the list was drawn again: the focus goes to the line now in its place
        setTimeout(function () { var l2 = lineBtns(); if (l2.length) l2[Math.min(at, l2.length - 1)].focus(); }, 0);
      }
    });
  }

  function wireKeyboard() {
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
  }

  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow", "--danger"];
  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
  }
  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  // ---------- 6. Wiring & boot ----------
  // Deep link: { day: "YYYY-MM-DD" } from the daily notice. The tab is
  // always today, built afresh; an older notice gets a one-line note.
  function takeTarget(tg) {
    oldDay = tg && typeof tg.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tg.day) ? tg.day : "";
    if (tg && tg.customise === true && !editing) setEditing(true);   // the single app's shortcut (W2b)
    refresh();
  }
  window.__orosOpenAt = takeTarget;

  function boot() {
    document.documentElement.lang = LANG;
    document.title = t("app") + " · orOS";
    $("title").textContent = t("app");
    function iconBtn(id, svg, label) {
      var b = $(id);
      b.innerHTML = svg;
      b.setAttribute("aria-label", label);
      b.title = label;
    }
    iconBtn("brief-btn", SVG.brief, t("brief"));
    $("brief-btn").addEventListener("click", function () { briefing(); });
    iconBtn("refresh-btn", SVG.refresh, t("refresh"));
    iconBtn("tidy-btn", SVG.tidy, t("td.btn"));
    $("tidy-btn").addEventListener("click", tidyNow);
    iconBtn("set-btn", SVG.gear, t("settings"));
    setEditing(false);
    $("set-title").textContent = t("s.title");
    $("set-close").textContent = t("close");
    $("refresh-btn").addEventListener("click", function () {
      if (window.OrosTodayAttn) {
        window.OrosTodayAttn.refreshFeeds(true, function () { if (last) render(); });
        window.OrosTodayAttn.refreshUrls(true, function () { if (last) render(); });
      }
      if (window.OrosTodayExt) window.OrosTodayExt.ask(true);     // Πίνακας W3 (PIN-REF): fresh=1
      refresh();
    });
    $("set-btn").addEventListener("click", settingsDialog);
    $("edit-btn").addEventListener("click", function () { setEditing(!editing); });
    checkMode(true);                                   // Πίνακας W2b: the mode due now, before the first draw
    inheritPalette();
    watchPalette();
    wireKeyboard();
    wireKeys();
    var tg = null, p = parentWin();
    try { if (p && typeof p.__orosTakeTarget === "function") tg = p.__orosTakeTarget("today"); } catch (e) {}
    var H = host();
    if (H) {
      var off = H.onChange(function () { if (!document.querySelector("dialog[open]")) refresh(); });
      window.addEventListener("pagehide", off);
      // Πίνακας proposal 27: the sync card follows the shell's sync state
      // (at most once a second; nothing while a card is dragged or edited).
      if (typeof H.onSync === "function") {
        var syT = 0, syOff = H.onSync(function () {
          if (syT || L.ids(layout).indexOf("sync") < 0) return;
          syT = setTimeout(function () { syT = 0; if (last && !editing && !document.querySelector(".w.dragging, dialog[open]")) render(); }, 1000);
        });
        window.addEventListener("pagehide", syOff);
      }
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
    // A new day while the tab stays open.
    var A = p && p.OrosTodayAgg, lastDay = A ? A.ymdOf(new Date()) : "";
    setInterval(function () {
      if (!A) return;
      var d = A.ymdOf(new Date());
      if (checkMode() && last) render();               // Πίνακας W2b: the schedule's mode
      if (d !== lastDay) { lastDay = d; oldDay = ""; refresh(); }
      else if (window.OrosTodayAttn && !document.hidden) {
        var on = L.ids(layout), quiet = function () { if (last && !document.querySelector(".w.dragging, dialog[open]")) render(); };
        if (on.indexOf("feeds") >= 0) window.OrosTodayAttn.refreshFeeds(false, quiet);
        if (on.indexOf("feeds") >= 0 || on.indexOf("attn") >= 0) window.OrosTodayAttn.refreshUrls(false, quiet);
      }
    }, 30000);
    takeTarget(tg);
  }

  boot();
})();
