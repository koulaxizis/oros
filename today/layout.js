// ============================================================
// orOS Today — widget layout (wave 48)
// ------------------------------------------------------------
// Pure logic, no DOM, no storage: the Today app (today/today.js)
// draws what this decides; node tests require it
// (tests/today-layout.test.js).
//   - the widget catalogue: the four sections Today always had (top
//     lines, Overdue, Today, Coming up) plus Clock, Weather, Water,
//     Habits, Upcoming events, To-dos and Together (its top line as a
//     card; Together is off in the summary until the person adds the
//     card or switches it on)
//   - the layout { v: 1, items: [{ id, size }] }: which widgets, in
//     which order, small or wide. It lives on THIS device only
//     (localStorage "oros-today-layout", R10): a phone and a laptop
//     want different screens, so it is never in the synced slice.
//     The default is the layout Today had before plus, since T2
//     (BR-TODAY-16), the Tips of the day under the top lines.
//   - distribute(groups, ids): which rows each widget shows. A row
//     goes to one widget only: Weather and Water take their app's top
//     line, Habits the habit rows, Upcoming events Calendar's events,
//     To-dos the To-Do tasks — when those widgets are on the screen;
//     otherwise the rows stay in the sections, as before.
//   - fold(rows) (wave 49): more than FOLD_AT contacts with a name day
//     in one list become one row that opens them all
//   - stack(heights) (wave 49): the masonry on wide screens; each
//     one-column widget, in order, goes to the shorter column, so a
//     column goes on under its short card instead of leaving a gap
// Exposed as window.OrosTodayLayout (module.exports in node).
// ============================================================
(function (root) {
  "use strict";

  // v2 (Πίνακας W1a): «Προσοχή» joins every layout once, under the
  // top lines; a layout saved as v2 keeps the person's choice.
  // v3 (Πίνακας W1b): sizes on a 12-column grid, S (3 columns),
  // M (6), L (9), F (12, full width); a saved "small" becomes M and
  // "wide" F. Phones: one column (two S/M tiles share a row).
  var VER = 3;
  var SIZES = ["S", "M", "L", "F"];
  var OLD_SIZE = { small: "M", wide: "F" };
  // kind: "list" (rows) or "tile" (a compact card).
  var ALL = SIZES;
  var WIDGETS = {
    top:     { kind: "list", sizes: ["F"], def: "F" },
    tips:    { kind: "list", sizes: ALL, def: "F" },        // T2 (BR-TODAY-16)
    agenda:  { kind: "list", sizes: ALL, def: "M" },        // T3 (BR-TODAY-17)
    overdue: { kind: "list", sizes: ALL, def: "M" },
    today:   { kind: "list", sizes: ALL, def: "M" },
    soon:    { kind: "list", sizes: ALL, def: "M" },
    clock:   { kind: "tile", sizes: ALL, def: "S" },
    weather: { kind: "tile", sizes: ALL, def: "S", app: "weather" },
    water:   { kind: "tile", sizes: ALL, def: "S", app: "water" },
    habits:  { kind: "list", sizes: ALL, def: "M", app: "habits" },
    events:  { kind: "list", sizes: ALL, def: "M", app: "calendar" },
    todos:   { kind: "list", sizes: ALL, def: "M", app: "todo" },
    together: { kind: "tile", sizes: ALL, def: "S", app: "together" },
    attn:    { kind: "list", sizes: ALL, def: "F" },        // Πίνακας W1a «Προσοχή» (PIN-SIG)
    feeds:   { kind: "list", sizes: ALL, def: "M" },        // Πίνακας W1a feed folder (PIN-FEED)
    ask:     { kind: "tile", sizes: ALL, def: "F" },  // Πίνακας W4a «Ρώτα τον Πίνακα» (Π3)
    cmd:     { kind: "tile", sizes: ALL, def: "F" },  // Πίνακας W7: the command bar inside the Dashboard
    cash:    { kind: "tile", sizes: ALL, def: "L" },  // Πίνακας W9: the cash of the next 30 days (today/cash.js)
    ai:      { kind: "tile", sizes: ALL, def: "M" },  // Πίνακας W12: AI use this month (smartbar-apps.js AI-BAL)
    kpi:     { kind: "tile", sizes: ["L", "F"], def: "F" },  // Πίνακας W26: the number row (host stats)
    flow:    { kind: "tile", sizes: ["M", "L", "F"], def: "L" },  // Πίνακας W27: money in and out, 12 months
    owed:    { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας W27: owed to you / you owe
    titles:  { kind: "tile", sizes: ["M", "L", "F"], def: "M" },  // Πίνακας W27: the shop's best titles
    quick:   { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας P1 (BR-TODAY-56): quick entry forms
    btns:    { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας P2 (BR-TODAY-57): the person's own action buttons
    focus:   { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 3 (BR-TODAY-62): timer and focus on a task
    cats:    { kind: "tile", sizes: ["M", "L", "F"], def: "M" },  // Πίνακας proposal 6 (BR-TODAY-63): money by category
    plan:    { kind: "tile", sizes: ["M", "L", "F"], def: "L" },  //   this year's plan against actual
    clients: { kind: "tile", sizes: ALL, def: "M" },              //   revenue by client
    week:    { kind: "tile", sizes: ["M", "L", "F"], def: "M" },  //   revenue by week
    goals:   { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 7 (BR-TODAY-64): goals with progress
    glance:  { kind: "tile", sizes: ["M", "L", "F"], def: "F" },  // Πίνακας proposal 9 (BR-TODAY-65): the week at a glance, drag to another day
    usage:   { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 10 (BR-TODAY-67): orOS use from Screen time (this device)
    ship:    { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 14 (BR-TODAY-69): the shop's orders to send, read live
    sites:   { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 20 (BR-TODAY-70): each site's health from its orOS Connect digest
    rs:      { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 21 (BR-TODAY-71): what you owe each creator (Revenue Splitter)
    bill:    { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 26 (BR-TODAY-72): time still to invoice, per client
    pre:     { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 15 (BR-TODAY-73): pre-orders per title beside the print run
    runout:  { kind: "tile", sizes: ALL, def: "M" },              // Πίνακας proposal 16 (BR-TODAY-74): stock that runs out in X days, print order card
    daily:   { kind: "tile", sizes: ["M", "L", "F"], def: "L" },  // Πίνακας BR-TODAY-75: the shop's sales per day (Store Pulse 1.10.0)
    tax:     { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 31 (BR-TODAY-76): the next VAT and EFKA days with an estimate
    sync:    { kind: "tile", sizes: ["S", "M", "L"], def: "S" },  // Πίνακας proposal 27 (BR-TODAY-77): sync and orOS Drive state on this device
    gatechg: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 28 (BR-TODAY-78): Claude's changes today, with Undo
    returns: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 17 (BR-TODAY-79): cancelled and refunded orders
    consign: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 22 (BR-TODAY-80): bookstore consignments and their settlement days
    mailcli: { kind: "tile", sizes: ["S", "M"], def: "S" },       // Πίνακας proposal 23 (BR-TODAY-81): mail from clients, counts only
    news:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 24 (BR-TODAY-82): Newsletter's next send and new subscribers
    pubplan: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 25 (BR-TODAY-83): Publishing's titles in the works, late and next steps
    recent:  { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 29 (BR-TODAY-84): Studio projects and Layout documents changed last
    renew:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 30 (BR-TODAY-85): renewals and expiries in the next 60 days
    report:  { kind: "tile", sizes: ["M", "L", "F"], def: "L" },  // Πίνακας proposal 32 (BR-TODAY-86): the week report against last week
    // Πίνακας Λ5–Λ28 (BR-TODAY-88, Chris 2026-12-23): the Village's rows (today/village.js)
    listen:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ5 what waits to be heard or seen (+ Λ6 test note)
    devices:  { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ7 tests on a device (+ Λ6 test note)
    gateok:   { kind: "tile", sizes: ["S", "M", "L"], def: "S" },  // Λ8 Gate approvals waiting
    gig:      { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ9 the next live job
    posts:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ11 today's post
    press:    { kind: "tile", sizes: ["S", "M", "L"], def: "S" },  // Λ15 press clipping
    releases: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ17 releases of the last 7 days
    roads:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ19 roads to launch (milestones)
    prs:      { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ20 pull requests
    shopgate: { kind: "tile", sizes: ["S", "M", "L"], def: "S" },  // Λ21 shop gate (write window, plugins on test)
    rest:     { kind: "tile", sizes: ["S", "M"], def: "S" },       // Λ22 the next break
    fridge:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ24 Sticky Notes on the fridge
    hours:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ25 the week's hourglass (Timesheet)
    boards:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ26 notice boards (Kanban)
    material: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Λ28 ready material (Files)
    routines: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // AI-1 / CR-1: Claude's and the projects' routines (pause, once more at L)
    coupons: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // Πίνακας proposal 18 (BR-TODAY-87): the shop's active coupons and their use
    carts:   { kind: "tile", sizes: ["S", "M"], def: "S" },       // Πίνακας proposal 19 (BR-TODAY-87): abandoned carts, counts and value only
    morning:  { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P26 the morning news (BR-TODAY-93)
    office:   { kind: "tile", sizes: ["S", "M", "L", "F"], def: "L" },  // P1 + P2 the projects overview and a project's detail
    queue:    { kind: "tile", sizes: ["M", "L", "F"], def: "L" },       // P3–P5, P7, P8 one queue of what waits on you, in tabs
    three:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P6 today's three + the reminder of what waits 3+ days
    waitsfor: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P11 who waits for whom
    itroom:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P12 the IT room
    accroom:  { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P13 the accounts room
    next24:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P27 routines of the next 24 hours
    postoffice: { kind: "tile", sizes: ["S", "M", "L"], def: "M" },     // P20 the post office (inboxes)
    hall:     { kind: "tile", sizes: ["M", "L", "F"], def: "L" },       // P21 the town hall
    line:     { kind: "tile", sizes: ["S", "M", "L", "F"], def: "M" },  // P22 the shared notebook (LINE.md)
    rules:    { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P10 repeated asks → a standing rule
    finplan:  { kind: "tile", sizes: ["S", "M", "L", "F"], def: "M" },  // P13 the financial plan (FIN-v1, BR-TODAY-94)
    glwing:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },       // P32 the Γλαρόλυκοι wing (BR-TODAY-94)
    review:   { kind: "tile", sizes: ["S", "M", "L", "F"], def: "M" },  // WREV-1 the weekly review (BR-TODAY-100)
    autos:   { kind: "tile", sizes: ["S", "M", "L"], def: "M" },  // BR-TODAY-90: Automations runs of the last 7 days and the ones that went wrong
    notifs:  { kind: "tile", sizes: ["S", "M", "L"], def: "S" },  // BR-TODAY-90: the notification inbox by group (NOTIF-GRP), unread first
    bench:   { kind: "tile", sizes: ["M", "L", "F"], def: "L" }   // BENCH-1 (village list Λ16, Writer Λ49): Studio, Montage, Layout and Writer work in progress + the music shelf
  };
  // Πίνακας ⇄ Village parity (BR-TODAY-91, Chris 2026-12-27, PARITY P1–P13, P27): the office overview and the one queue (today/office.js)
  // BR-TODAY-92 (P20, P21, P22, P10): post office, town hall, shared notebook, repeated asks
  // BR-TODAY-93 (P26): the morning news; BR-TODAY-94 (P13, P32): the financial plan, the Γλαρόλυκοι wing
  var OFFICE = ["morning", "office", "queue", "three", "waitsfor", "itroom", "accroom", "next24", "postoffice", "hall", "line", "rules", "finplan", "glwing", "review"];
  var VILLAGE = ["listen", "devices", "gateok", "gig", "posts", "press", "releases", "roads", "prs", "shopgate", "rest", "fridge", "hours", "boards", "material", "routines"];
  // Πίνακας W3 (PIN-WG): a site's widget (orOS Connect digest
  // "widgets") is "x:<site host>:<widget id>"; orOS draws it from its
  // data (today/ext.js). The sizes it offers come with its
  // declaration; the layout accepts every size and keeps at most
  // EXT_MAX of them.
  var EXT_RE = /^x:[a-z0-9][a-z0-9.-]{0,62}:[a-z0-9][a-z0-9-]{0,39}$/;
  var EXT_MAX = 24;
  var EXT_SPEC = { kind: "list", sizes: ALL, def: "M", ext: true };
  function isExt(id) { return typeof id === "string" && EXT_RE.test(id); }
  // Πίνακας proposal 12 (BR-TODAY-66): the person's own cards, "u:<n>"
  // (n 1..CUST_MAX), each one number or one app's list, set in its item
  // options (cleanOpts): s "n" (a number) | "l" (a list), k the number's
  // key, a the list's app, d its days ("0" today, "7", "14").
  var CUST_RE = /^u:([1-9]|1[0-2])$/;
  var CUST_MAX = 12;
  var CUST_SPEC = { kind: "tile", sizes: ALL, def: "M", cust: true };
  function isCust(id) { return typeof id === "string" && CUST_RE.test(id); }
  function spec(id) { return Object.prototype.hasOwnProperty.call(WIDGETS, id) ? WIDGETS[id] : isExt(id) ? EXT_SPEC : isCust(id) ? CUST_SPEC : null; }
  var ORDER = ["top", "attn", "tips", "agenda", "overdue", "today", "soon", "clock", "weather", "water", "habits", "events", "todos", "together", "feeds", "ask", "cmd", "cash", "ai", "kpi", "flow", "owed", "titles", "quick", "btns", "focus", "cats", "plan", "clients", "week", "goals", "glance", "usage", "ship", "sites", "rs", "bill", "pre", "runout", "daily", "tax", "sync", "gatechg", "returns", "consign", "mailcli", "news", "pubplan", "recent", "renew", "report", "coupons", "carts", "bench", "autos", "notifs"].concat(VILLAGE, OFFICE);
  // Profiles (Π9): «Όλα» opens every widget (Together, a personal app,
  // only by choice); the starter profiles are a smaller first screen.
  // A profile only replaces this device's layout (Undo in the app).
  // Πίνακας item 20 (BR-TODAY-52): no clock in the default and the work
  // profiles (the top bar has the time); Customise adds it back.
  var PROFILES = {
    all:        ["top", "cmd", "attn", "kpi", "quick", "btns", "focus", "goals", "ask", "report", "tips", "agenda", "glance", "overdue", "today", "soon", "ship", "sites", "flow", "owed", "rs", "bill", "tax", "mailcli", "news", "pubplan", "recent", "renew", "titles", "pre", "runout", "consign", "cats", "plan", "clients", "week", "daily", "returns", "coupons", "carts", "weather", "water", "habits", "events", "todos", "feeds", "cash", "ai", "usage", "gatechg", "autos", "notifs", "bench", "sync"].concat(VILLAGE, OFFICE),
    freelancer: ["top", "attn", "kpi", "quick", "btns", "focus", "goals", "report", "agenda", "glance", "overdue", "today", "soon", "flow", "owed", "bill", "tax", "mailcli", "renew", "clients", "week", "cats", "plan", "cash", "events", "todos", "feeds", "autos", "gig", "hours", "boards"],
    shop:       ["top", "attn", "kpi", "quick", "btns", "goals", "ship", "sites", "overdue", "today", "soon", "titles", "pre", "runout", "consign", "pubplan", "week", "daily", "returns", "news", "flow", "owed", "rs", "cats", "cash", "report", "coupons", "carts", "feeds", "events", "todos"],
    creator:    ["top", "attn", "tips", "agenda", "glance", "today", "soon", "news", "pubplan", "recent", "events", "todos", "habits", "bench", "listen", "posts", "press", "material"],
    student:    ["top", "attn", "agenda", "glance", "overdue", "today", "soon", "todos", "events", "habits", "clock"],
    home:       ["top", "attn", "tips", "weather", "water", "clock", "today", "soon", "renew", "habits", "events", "fridge", "rest"]
  };
  var PROFILE_ORDER = ["all", "freelancer", "shop", "creator", "student", "home"];
  function fromIds(list) { return list.map(function (id) { return { id: id, size: WIDGETS[id].def }; }); }
  var DEFAULT = fromIds(PROFILES.all);

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  // Windows (Πίνακας W2a): an item may also carry name (the person's
  // own title), min (minimised to its title bar), f (text size step)
  // and g (the group it is in); a layout may carry groups and font
  // (the text size step of every widget). All optional: a layout
  // without them is the one W1 wrote.
  function copyItem(x) {
    var o = { id: x.id, size: x.size };
    if (x.name) o.name = x.name;
    if (x.min) o.min = true;
    if (x.f) o.f = x.f;
    if (x.g) o.g = x.g;
    if (x.h) o.h = x.h;
    if (x.o) o.o = Object.assign({}, x.o);
    return o;
  }
  function copy(items) { return items.map(copyItem); }
  function defaults() { return { v: VER, items: copy(DEFAULT) }; }

  // Text size steps: -1 smaller, 0 normal, 1 larger, 2 largest (a
  // zoom of 1 + 0.15 per step; the widget and the global step add up,
  // kept between 0.7 and 1.6).
  var FONTS = [-1, 0, 1, 2];
  var HEIGHTS = ["auto", "S", "M", "L"];
  var HEIGHT_PX = { S: 200, M: 360, L: 540 };
  var NAME_MAX = 40, GROUPS_MAX = 20;
  var CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
  function cleanName(v) {
    if (typeof v !== "string") return "";
    var s = v.replace(CTRL, " ").replace(/\s+/g, " ").trim();
    var cps = Array.from(s);
    return cps.length > NAME_MAX ? cps.slice(0, NAME_MAX).join("").trim() : s;
  }
  function fontOf(v) { return FONTS.indexOf(v) >= 0 ? v : 0; }
  function zoom(l, item) {
    var z = 1 + 0.15 * (fontOf(l && l.font) + fontOf(item && item.f));
    return Math.round(Math.max(0.7, Math.min(1.6, z)) * 100) / 100;
  }
  function nextFont(v) { return FONTS[(FONTS.indexOf(fontOf(v)) + 1) % FONTS.length]; }

  // Anything stored (or nothing) → a valid layout. Unknown widgets
  // (a newer version's) and doubles are dropped, a size a widget does
  // not have becomes its default. Not an object / no items → the
  // default; an empty list is kept (the user removed everything).
  function norm(raw) {
    if (!isObj(raw) || !Array.isArray(raw.items)) return defaults();
    var seen = {}, items = [], nExt = 0;
    raw.items.forEach(function (x) {
      var id = isObj(x) ? x.id : x;
      var w = spec(id);
      if (!w || seen[id] || (w.ext && nExt >= EXT_MAX)) return;
      seen[id] = 1;
      if (w.ext) nExt++;
      var sz = isObj(x) ? x.size : null;
      if (!(raw.v >= 3) && has(OLD_SIZE, sz)) sz = OLD_SIZE[sz];
      var size = w.sizes.indexOf(sz) >= 0 ? sz : w.def;
      var it = { id: id, size: size };
      if (isObj(x)) {
        var nm = cleanName(x.name);
        if (nm) it.name = nm;
        if (x.min === true) it.min = true;
        if (fontOf(x.f)) it.f = x.f;
        if (typeof x.g === "string") it.g = x.g;
        if (HEIGHTS.indexOf(x.h) > 0) it.h = x.h;
        var op = cleanOpts(id, x.o);
        if (op) it.o = op;
      }
      items.push(it);
    });
    if (!(raw.v >= 2) && !seen.attn && raw.items.length) {
      var at = 0;
      items.forEach(function (x, i) { if (x.id === "top") at = i + 1; });
      items.splice(at, 0, { id: "attn", size: WIDGETS.attn.def });
    }
    var out = { v: VER, items: items };
    if (fontOf(raw.font)) out.font = raw.font;
    // Groups: known ids only, each used by an item; members stand
    // together where the first of them stands.
    var gs = [], gseen = {};
    (Array.isArray(raw.groups) ? raw.groups : []).forEach(function (g) {
      if (!isObj(g) || typeof g.id !== "string" || !/^g[0-9]{1,4}$/.test(g.id) || gseen[g.id] || gs.length >= GROUPS_MAX) return;
      gseen[g.id] = 1;
      var o = { id: g.id, name: cleanName(g.name) };
      if (g.min === true) o.min = true;
      gs.push(o);
    });
    var used = {};
    items.forEach(function (x) { if (x.g && gseen[x.g]) used[x.g] = 1; else delete x.g; });
    gs = gs.filter(function (g) { return used[g.id]; });
    if (gs.length) {
      var placed = {}, list = [];
      items.forEach(function (x) {
        if (!x.g) { list.push(x); return; }
        if (placed[x.g]) return;
        placed[x.g] = 1;
        items.forEach(function (y) { if (y.g === x.g) list.push(y); });
      });
      out.items = list;
      out.groups = gs;
    }
    return out;
  }
  function parse(text) {
    try { return norm(JSON.parse(text)); } catch (e) { return defaults(); }
  }
  function isDefault(l) {
    var n = norm(l);
    return !n.font && !n.groups && JSON.stringify(n.items) === JSON.stringify(DEFAULT);
  }
  function ids(l) { return norm(l).items.map(function (x) { return x.id; }); }
  function hidden(l) {
    var on = {};
    norm(l).items.forEach(function (x) { on[x.id] = 1; });
    return ORDER.filter(function (id) { return !on[id]; });
  }

  // ---------- Editing (each returns a new layout) ----------
  function move(l, from, to) {
    var n = norm(l), items = n.items;
    if (from < 0 || from >= items.length) return n;
    to = Math.max(0, Math.min(items.length - 1, to));
    if (to === from) return n;
    var x = items.splice(from, 1)[0];
    items.splice(to, 0, x);
    return n;
  }
  // One step up or down. Inside a group a widget moves among the
  // group's widgets; outside, it steps over a whole group (W2a).
  function moveId(l, id, delta) {
    var n = norm(l), i = ids(n).indexOf(id);
    if (i < 0) return n;
    var x = n.items[i];
    if (x.g) {
      var j = i + (delta < 0 ? -1 : 1);
      if (j < 0 || j >= n.items.length || n.items[j].g !== x.g) return n;
      return move(n, i, j);
    }
    return moveBlock(n, function (b) { return b.item && b.item.id === id; }, delta);
  }
  function moveGroup(l, gid, delta) {
    return moveBlock(norm(l), function (b) { return b.group && b.group.id === gid; }, delta);
  }
  function moveBlock(n, isIt, delta) {
    var bs = blocks(n), k = -1;
    bs.forEach(function (b, i) { if (isIt(b)) k = i; });
    var j = k + (delta < 0 ? -1 : 1);
    if (k < 0 || j < 0 || j >= bs.length) return n;
    var b = bs.splice(k, 1)[0];
    bs.splice(j, 0, b);
    var items = [];
    bs.forEach(function (b) { if (b.item) items.push(b.item); else b.items.forEach(function (y) { items.push(y); }); });
    n.items = items;
    return norm(n);
  }
  // The order of ids as dragged on the screen; ids it misses keep
  // their place at the end (nothing is lost to a bad drop).
  function reorder(l, order) {
    var n = norm(l), by = {}, out = [];
    n.items.forEach(function (x) { by[x.id] = x; });
    (Array.isArray(order) ? order : []).forEach(function (id) {
      if (has(by, id)) { out.push(by[id]); delete by[id]; }
    });
    n.items.forEach(function (x) { if (has(by, x.id)) out.push(x); });
    n.items = out;
    return norm(n);
  }
  // size: a site widget's own first size (its declaration's).
  function add(l, id, at, size) {
    var n = norm(l), w = spec(id);
    if (!w || ids(n).indexOf(id) >= 0) return n;
    var x = { id: id, size: w.ext && SIZES.indexOf(size) >= 0 ? size : w.def };
    if (typeof at === "number" && at >= 0 && at < n.items.length) n.items.splice(at, 0, x);
    else n.items.push(x);
    return norm(n);
  }
  function remove(l, id) {
    var n = norm(l);
    n.items = n.items.filter(function (x) { return x.id !== id; });
    return n;
  }
  // A new own card (proposal 12) at the end: the first free "u:<n>", or
  // null when CUST_MAX are on the board. → { l, id } | null
  function newCust(l) {
    var n = norm(l), have = ids(n);
    for (var i = 1; i <= CUST_MAX; i++) {
      var id = "u:" + i;
      if (have.indexOf(id) < 0) { n.items.push({ id: id, size: CUST_SPEC.def }); return { l: norm(n), id: id }; }
    }
    return null;
  }
  function setSize(l, id, size) {
    var n = norm(l);
    n.items.forEach(function (x) {
      if (x.id === id && spec(id).sizes.indexOf(size) >= 0) x.size = size;
    });
    return n;
  }
  // ---------- Windows (Πίνακας W2a) ----------
  function each(l, id, fn) {
    var n = norm(l);
    n.items.forEach(function (x) { if (x.id === id) fn(x); });
    return norm(n);
  }
  function setName(l, id, name) {
    return each(l, id, function (x) {
      var nm = cleanName(name);
      if (nm) x.name = nm; else delete x.name;
    });
  }
  function setMin(l, id, on) {
    return each(l, id, function (x) { if (on) x.min = true; else delete x.min; });
  }
  function setFont(l, id, f) {
    return each(l, id, function (x) { if (fontOf(f)) x.f = f; else delete x.f; });
  }
  // Πίνακας no-gaps P2 (BR-TODAY-54): a card's height is "auto" (from
  // its content, the default, not stored) or a fixed S/M/L chosen in
  // Customise (its content scrolls inside).
  function setHeight(l, id, h) {
    return each(l, id, function (x) { if (HEIGHTS.indexOf(h) > 0) x.h = h; else delete x.h; });
  }
  // Πίνακας proposal 11 (BR-TODAY-61): a card's own settings, kept with
  // the card on this device (item field o). Only the keys and values
  // listed here; a missing key is the default (the period follows the
  // Dashboard's, last year shows, cash looks 30 days ahead, titles by size).
  var OPTS = {
    kpi:    { per: ["m", "q", "ytd", "12m"] },
    flow:   { per: ["m", "q", "ytd", "12m"], ly: ["off"] },
    cash:   { days: ["14", "60", "90"] },
    titles: { rows: ["3", "5", "8"] },
    cats:   { per: ["m", "q", "ytd", "12m"], k: ["i"] },
    plan:   { k: ["i"] },
    tax:    { vp: ["m", "off"], ef: ["off"] }
  };
  var CUST_KEY = /^[A-Za-z0-9._:~-]{1,60}$/, APP_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/, CUST_DAYS = ["0", "7", "14"];
  function cleanCust(raw) {
    if (!isObj(raw)) return null;
    var o = {};
    if (raw.s === "n" || raw.s === "l") o.s = raw.s;
    if (typeof raw.k === "string" && CUST_KEY.test(raw.k)) o.k = raw.k;
    if (typeof raw.a === "string" && APP_ID.test(raw.a)) o.a = raw.a;
    if (CUST_DAYS.indexOf(raw.d) >= 0) o.d = raw.d;
    return Object.keys(o).length ? o : null;
  }
  function cleanOpts(id, raw) {
    if (isCust(id)) return cleanCust(raw);
    var spec0 = OPTS[id];
    if (!spec0 || !isObj(raw)) return null;
    var o = {}, any = false;
    Object.keys(spec0).forEach(function (k) {
      if (typeof raw[k] === "string" && spec0[k].indexOf(raw[k]) >= 0) { o[k] = raw[k]; any = true; }
    });
    return any ? o : null;
  }
  function opt(item, k) { return item && isObj(item.o) && typeof item.o[k] === "string" ? item.o[k] : ""; }
  function setOpt(l, id, k, v) {
    return each(l, id, function (x) {
      var o = Object.assign({}, x.o || {});
      if (v) o[k] = v; else delete o[k];
      var c = cleanOpts(id, o);
      if (c) x.o = c; else delete x.o;
    });
  }
  function nextHeight(h) { return HEIGHTS[(Math.max(0, HEIGHTS.indexOf(h || "auto")) + 1) % HEIGHTS.length]; }
  function setGlobalFont(l, f) {
    var n = norm(l);
    if (fontOf(f)) n.font = f; else delete n.font;
    return n;
  }
  function groups(l) { return norm(l).groups || []; }
  function group(l, gid) { return groups(l).filter(function (g) { return g.id === gid; })[0] || null; }
  // A new group with this widget in it → { layout, id }.
  function newGroup(l, id, name) {
    var n = norm(l), gs = n.groups || [], k = 1;
    if (gs.length >= GROUPS_MAX || ids(n).indexOf(id) < 0) return { layout: n, id: "" };
    var taken = {};
    gs.forEach(function (g) { taken[g.id] = 1; });
    while (taken["g" + k]) k++;
    var gid = "g" + k;
    n.groups = gs.concat([{ id: gid, name: cleanName(name) }]);
    n.items.forEach(function (x) { if (x.id === id) x.g = gid; });
    return { layout: norm(n), id: gid };
  }
  // Into a group ("" = none): the widget joins the end of the group.
  function setGroup(l, id, gid) {
    var n = norm(l), it = null;
    n.items = n.items.filter(function (x) { if (x.id === id) { it = x; return false; } return true; });
    if (!it) return n;
    if (gid && (n.groups || []).some(function (g) { return g.id === gid; })) {
      it.g = gid;
      var at = -1;
      n.items.forEach(function (x, i) { if (x.g === gid) at = i; });
      n.items.splice(at < 0 ? n.items.length : at + 1, 0, it);
    } else {
      delete it.g;
      n.items.push(it);
    }
    return norm(n);
  }
  function renameGroup(l, gid, name) {
    var n = norm(l);
    (n.groups || []).forEach(function (g) { if (g.id === gid) g.name = cleanName(name); });
    return n;
  }
  function setGroupMin(l, gid, on) {
    var n = norm(l);
    (n.groups || []).forEach(function (g) { if (g.id === gid) { if (on) g.min = true; else delete g.min; } });
    return n;
  }
  // The group goes; its widgets stay where they are.
  function removeGroup(l, gid) {
    var n = norm(l);
    n.items.forEach(function (x) { if (x.g === gid) delete x.g; });
    return norm(n);
  }
  // The screen in order: { group, items } runs and single { item }s.
  function blocks(l) {
    var n = norm(l), out = [], by = {};
    (n.groups || []).forEach(function (g) { by[g.id] = g; });
    n.items.forEach(function (x) {
      var prev = out[out.length - 1];
      if (x.g && by[x.g]) {
        if (prev && prev.group && prev.group.id === x.g) prev.items.push(x);
        else out.push({ group: by[x.g], items: [x] });
      } else out.push({ item: x });
    });
    return out;
  }

  function profile(name) {
    return has(PROFILES, name) ? { v: VER, items: fromIds(PROFILES[name]) } : defaults();
  }
  // Which profile this layout is exactly (ids in order, default sizes), or "".
  function profileOf(l) {
    var n = JSON.stringify(norm(l).items);
    for (var i = 0; i < PROFILE_ORDER.length; i++) if (JSON.stringify(fromIds(PROFILES[PROFILE_ORDER[i]])) === n) return PROFILE_ORDER[i];
    return "";
  }
  // sizes: a site widget's declared sizes (else every size).
  function nextSize(id, size, sizes) {
    var w = spec(id), s = !w ? [] : w.ext && Array.isArray(sizes) && sizes.length ? SIZES.filter(function (x) { return sizes.indexOf(x) >= 0; }) : w.sizes;
    if (s.length < 2) return size;
    return s[(s.indexOf(size) + 1) % s.length];
  }

  // ---------- Saved layouts and modes (Πίνακας W2b) ----------
  // Device-local like the layout ("oros-today-sets"):
  //   { v: 1, saved: [{ id: "s<n>", name, l }],          ≤ SAVED_MAX
  //     mode: "" | MODES[i],                             the mode now on
  //     screens: { base | <mode>: layout },              each mode keeps its own screen
  //     theme: { <mode>: "light" | "dark" },             orOS theme when the mode starts
  //     auto: [{ mode, days: [0-6], from: "HH:MM", to: "HH:MM" }],  ≤ AUTO_MAX
  //     tap: { mode, day: "YYYY-MM-DD" },                a tap holds for that day
  //     chips: true }                                    mode buttons on the screen
  var MODES = ["work", "home", "travel", "focus"];
  var SAVED_MAX = 12, AUTO_MAX = 12, IMPORT_MAX = 262144;
  var HM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/, DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  function isMode(m) { return MODES.indexOf(m) >= 0; }
  function normSets(raw) {
    raw = isObj(raw) ? raw : {};
    var out = { v: 1, saved: [], mode: isMode(raw.mode) ? raw.mode : "", screens: {}, theme: {}, auto: [] };
    var seen = {};
    (Array.isArray(raw.saved) ? raw.saved : []).forEach(function (x) {
      if (!isObj(x) || typeof x.id !== "string" || !/^s[0-9]{1,4}$/.test(x.id) || seen[x.id] || out.saved.length >= SAVED_MAX) return;
      var nm = cleanName(x.name);
      if (!nm || !isObj(x.l)) return;
      seen[x.id] = 1;
      out.saved.push({ id: x.id, name: nm, l: norm(x.l) });
    });
    var sc = isObj(raw.screens) ? raw.screens : {};
    ["base"].concat(MODES).forEach(function (k) { if (isObj(sc[k])) out.screens[k] = norm(sc[k]); });
    var th = isObj(raw.theme) ? raw.theme : {};
    MODES.forEach(function (m) { if (th[m] === "light" || th[m] === "dark") out.theme[m] = th[m]; });
    (Array.isArray(raw.auto) ? raw.auto : []).forEach(function (r) {
      if (!isObj(r) || !isMode(r.mode) || !HM.test(r.from) || !HM.test(r.to) || r.from === r.to || out.auto.length >= AUTO_MAX) return;
      var days = (Array.isArray(r.days) ? r.days : []).filter(function (d, i, a) { return d === (d | 0) && d >= 0 && d <= 6 && a.indexOf(d) === i; }).sort();
      if (!days.length) return;
      out.auto.push({ mode: r.mode, days: days, from: r.from, to: r.to });
    });
    if (isObj(raw.tap) && (isMode(raw.tap.mode) || raw.tap.mode === "") && DAY.test(raw.tap.day)) out.tap = { mode: raw.tap.mode, day: raw.tap.day };
    if (raw.chips === true) out.chips = true;
    return out;
  }
  function nextId(list, p) {
    var taken = {}, k = 1;
    list.forEach(function (x) { taken[x.id] = 1; });
    while (taken[p + k]) k++;
    return p + k;
  }
  // Save a layout under a name; the same name (any case) is replaced.
  function saveAs(sets, name, l) {
    var n = normSets(sets), nm = cleanName(name);
    if (!nm) return n;
    var low = nm.toLowerCase(), hit = null;
    n.saved.forEach(function (x) { if (x.name.toLowerCase() === low) hit = x; });
    if (hit) { hit.name = nm; hit.l = norm(l); return n; }
    if (n.saved.length >= SAVED_MAX) return n;
    n.saved.push({ id: nextId(n.saved, "s"), name: nm, l: norm(l) });
    return n;
  }
  function dropSaved(sets, id) {
    var n = normSets(sets);
    n.saved = n.saved.filter(function (x) { return x.id !== id; });
    return n;
  }
  function savedLayout(sets, id) {
    var x = normSets(sets).saved.filter(function (y) { return y.id === id; })[0];
    return x ? x.l : null;
  }
  // A file to keep or move to another device (never code: data only).
  function exportSets(sets, current) {
    var n = normSets(sets);
    return { format: "oros-dashboard-layouts", v: 1, current: norm(current), saved: n.saved.map(function (x) { return { name: x.name, l: x.l }; }) };
  }
  // A file read back → { saved: [{ name, l }] } or { err }. Names that
  // are there already are replaced by saveAs; nothing else changes.
  function parseImport(text) {
    if (typeof text !== "string" || text.length > IMPORT_MAX) return { err: "size" };
    var j;
    try { j = JSON.parse(text.replace(/^\uFEFF/, "")); } catch (e) { return { err: "json" }; }
    if (!isObj(j) || j.format !== "oros-dashboard-layouts" || j.v !== 1) return { err: "shape" };
    var out = [];
    (Array.isArray(j.saved) ? j.saved : []).forEach(function (x) {
      var nm = isObj(x) ? cleanName(x.name) : "";
      if (nm && isObj(x.l) && out.length < SAVED_MAX) out.push({ name: nm, l: norm(x.l) });
    });
    if (isObj(j.current)) out.push({ name: "", l: norm(j.current) });
    return out.length ? { saved: out } : { err: "empty" };
  }
  function importInto(sets, list, importedName) {
    var n = normSets(sets);
    (list || []).forEach(function (x) { n = saveAs(n, x.name || importedName, x.l); });
    return n;
  }
  function hmMin(s) { return +s.slice(0, 2) * 60 + +s.slice(3, 5); }
  // The mode a schedule asks for at this moment ("" = none). A rule
  // that ends after midnight (from > to) runs into the next morning,
  // counted from the day it started.
  function autoMode(sets, now) {
    var n = normSets(sets), d = now.getDay(), m = now.getHours() * 60 + now.getMinutes();
    for (var i = 0; i < n.auto.length; i++) {
      var r = n.auto[i], f = hmMin(r.from), t = hmMin(r.to);
      if (f < t) { if (r.days.indexOf(d) >= 0 && m >= f && m < t) return r.mode; }
      else if ((r.days.indexOf(d) >= 0 && m >= f) || (r.days.indexOf((d + 6) % 7) >= 0 && m < t)) return r.mode;
    }
    return "";
  }
  function ymdOf(now) {
    return now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
  }
  // What should be on now: today's tap wins over the schedule.
  function modeAt(sets, now) {
    var n = normSets(sets);
    if (n.tap && n.tap.day === ymdOf(now)) return n.tap.mode;
    return autoMode(n, now);
  }
  function tap(sets, mode, now) {
    var n = normSets(sets);
    if (mode === null) delete n.tap;                       // back to the schedule
    else n.tap = { mode: isMode(mode) ? mode : "", day: ymdOf(now) };
    return n;
  }
  // From the mode on to another: the screen now goes to the old mode's
  // place, the new mode's screen comes back (a mode seen for the first
  // time starts from the screen now) → { sets, layout }.
  function switchMode(sets, current, to) {
    var n = normSets(sets), from = n.mode || "base";
    to = isMode(to) ? to : "";
    var cur = norm(current);
    n.screens[from] = cur;
    var next = n.screens[to || "base"] || cur;
    n.mode = to;
    return { sets: n, layout: norm(next) };
  }
  function setTheme(sets, mode, theme) {
    var n = normSets(sets);
    if (!isMode(mode)) return n;
    if (theme === "light" || theme === "dark") n.theme[mode] = theme; else delete n.theme[mode];
    return n;
  }
  function addAuto(sets, rule) {
    var n = normSets(sets);
    n.auto.push(rule);
    return normSets(n);
  }
  function dropAuto(sets, i) {
    var n = normSets(sets);
    n.auto.splice(i, 1);
    return n;
  }
  function setChips(sets, on) {
    var n = normSets(sets);
    if (on) n.chips = true; else delete n.chips;
    return n;
  }

  // ---------- Rows → widgets ----------
  // g = the summary's groups (today/agg.js trim(): info, overdue,
  // overdueMore, today, todayMore, soon [{ day, rows, more }]).
  // on = the widget ids on the screen. → { <id>: [part] } with
  // part = { late?: true, today?: true, day?: "YYYY-MM-DD", rows, more }
  // (parts without rows are left out).
  function claims(on) {
    var c = {};
    on.forEach(function (id) { if (has(WIDGETS, id) && WIDGETS[id].app) c[id] = WIDGETS[id].app; });
    return c;
  }
  function whose(r, c) {
    if (!r) return "";
    if (r.kind === "info") {
      if (c.weather && r.app === "weather") return "weather";
      if (c.water && r.app === "water") return "water";
      if (c.together && r.app === "together") return "together";
      return "";
    }
    if (c.habits && r.app === "habits") return "habits";
    if (c.events && r.app === "calendar" && r.kind === "event") return "events";
    if (c.todos && r.app === "todo") return "todos";
    return "";
  }
  function moreFor(more, app) {
    var out = {};
    if (isObj(more) && has(more, app)) out[app] = more[app];
    return out;
  }
  function moreWithout(more, apps) {
    var out = {};
    Object.keys(isObj(more) ? more : {}).forEach(function (a) { if (!apps[a]) out[a] = more[a]; });
    return out;
  }
  function distribute(g, on) {
    g = g || {};
    on = Array.isArray(on) ? on : [];
    var c = claims(on), taken = {};
    Object.keys(c).forEach(function (w) {
      if (w === "events") return;                 // Calendar's top lines and tasks stay
      taken[c[w]] = 1;
    });
    var out = {};
    ORDER.forEach(function (id) { out[id] = []; });
    function push(id, part) { if (part.rows.length) out[id].push(part); }
    function split(rows, later) {
      var keep = [], mine = {};
      (rows || []).forEach(function (r) {
        var w = whose(r, c);
        if (later && w === "habits") w = "";     // habits of later days are not due: they stay in Coming up
        if (w) (mine[w] = mine[w] || []).push(r);
        else keep.push(r);
      });
      return { keep: keep, mine: mine };
    }
    var top = split(g.info);
    push("top", { rows: top.keep, more: {} });
    if (top.mine.weather) push("weather", { rows: top.mine.weather, more: {} });
    if (top.mine.water) push("water", { rows: top.mine.water, more: {} });
    if (top.mine.together) push("together", { rows: top.mine.together, more: {} });

    var od = split(g.overdue), td = split(g.today);
    push("overdue", { late: true, rows: od.keep, more: moreWithout(g.overdueMore, taken) });
    push("today", { today: true, rows: td.keep, more: moreWithout(g.todayMore, taken) });
    ["habits", "todos", "events"].forEach(function (w) {
      if (!c[w]) return;
      if (od.mine[w]) push(w, { late: true, rows: od.mine[w], more: moreFor(g.overdueMore, c[w]) });
      if (td.mine[w]) push(w, { today: true, rows: td.mine[w], more: moreFor(g.todayMore, c[w]) });
    });
    (g.soon || []).forEach(function (d) {
      var s = split(d.rows, true);
      var more = moreWithout(d.more, taken);
      if (taken.habits && isObj(d.more) && has(d.more, "habits")) more.habits = d.more.habits;
      push("soon", { day: d.day, rows: s.keep, more: more });
      ["todos", "events"].forEach(function (w) {
        if (c[w] && s.mine[w]) push(w, { day: d.day, rows: s.mine[w], more: moreFor(d.more, c[w]) });
      });
    });
    return out;
  }

  // ---------- Name days folded (wave 49) ----------
  // A contact's name day is Calendar's "nd:<contact>" row. A list with
  // more than FOLD_AT of them → [{ row } | { fold: [rows] }], the fold
  // at the place of the first one; the other rows keep their order.
  var FOLD_AT = 3;
  function isNameday(r) {
    return !!r && r.app === "calendar" && typeof r.id === "string" && r.id.indexOf("nd:") === 0;
  }
  function fold(rows) {
    rows = Array.isArray(rows) ? rows : [];
    var names = rows.filter(isNameday), out = [], put = false;
    if (names.length <= FOLD_AT) return rows.map(function (r) { return { row: r }; });
    rows.forEach(function (r) {
      if (!isNameday(r)) out.push({ row: r });
      else if (!put) { put = true; out.push({ fold: names }); }
    });
    return out;
  }

  // ---------- Masonry (wave 49) ----------
  // heights of a run of one-column widgets, in order → the column of
  // each (0 left, 1 right): the shorter column so far, a tie to the
  // left. The order inside each column stays the layout's order.
  function stack(heights, n) {
    n = n > 1 ? n : 2;
    var sum = [], out = [];
    for (var i = 0; i < n; i++) sum.push(0);
    (Array.isArray(heights) ? heights : []).forEach(function (h) {
      var c = 0;
      for (var j = 1; j < n; j++) if (sum[j] < sum[c]) c = j;
      out.push(c);
      sum[c] += typeof h === "number" && h > 0 ? h : 0;
    });
    return out;
  }

  // ---------- A board without holes (Πίνακας no-gaps, BR-TODAY-54) ----------
  // cards [{ w: columns, h: rows, seg }] in the layout's order → their
  // places [{ x, y, w, h }] on a grid of n columns (12) and rows of a
  // few pixels:
  //   1. dense: each card goes to the highest, then leftmost, place
  //      where it fits, so a short card's neighbours fill the hole under
  //      it (Weather and Water under each other beside a tall chart);
  //      a card in a slot beside a taller card widens to the slot, so
  //      the cards after it stack under it;
  //      a new seg (a group, its heading) starts under everything
  //      before it, so a group's cards stay together
  //   2. fill: a card grows right into free columns of its rows (a row
  //      always reaches 12 columns), then down into free rows under it,
  //      down to the bottom of the board, until nothing changes.
  // gaps: the free cells left inside the board (0 when it is solid).
  function pack(cards, n) {
    n = n > 0 ? n : 12;
    var grid = [], out = [], floor = 0, seg = null;
    function row(y) { while (grid.length <= y) grid.push(new Array(n + 1).join("0").split("").map(Number)); return grid[y]; }
    function free(x, y, w, h) {
      if (x < 0 || x + w > n) return false;
      for (var r = y; r < y + h; r++) { var R = row(r); for (var c = x; c < x + w; c++) if (R[c]) return false; }
      return true;
    }
    function take(p, v) { for (var r = p.y; r < p.y + p.h; r++) { var R = row(r); for (var c = p.x; c < p.x + p.w; c++) R[c] = v; } }
    var bottom = 0;
    (Array.isArray(cards) ? cards : []).forEach(function (c) {
      var w = Math.max(1, Math.min(n, Math.round(c && c.w) || n)), h = Math.max(1, Math.round(c && c.h) || 1);
      var sg = c && c.seg != null ? String(c.seg) : "";
      if (out.length && sg !== seg) floor = bottom;
      seg = sg;
      var y = floor, p = null;
      for (; !p; y++) for (var x = 0; x + w <= n; x++) if (free(x, y, w, h)) { p = { x: x, y: y, w: w, h: h }; break; }
      // a card in a slot beside a taller card takes the slot's width, so
      // the next short card goes under it, not beside it
      var c = p.x + p.w;
      while (c < n && free(c, p.y, 1, p.h)) c++;
      if (c < n && c > p.x + p.w) p.w = c - p.x;
      out.push(p);
      take(p, out.length);
      bottom = Math.max(bottom, p.y + p.h);
    });
    // 2. fill, at most a few rounds (each round only takes free cells)
    for (var round = 0; round < 6; round++) {
      var grew = false;
      out.forEach(function (p, i) {
        while (p.x + p.w < n && free(p.x + p.w, p.y, 1, p.h)) { take({ x: p.x + p.w, y: p.y, w: 1, h: p.h }, i + 1); p.w++; grew = true; }
      });
      out.forEach(function (p, i) {
        while (p.y + p.h < bottom && free(p.x, p.y + p.h, p.w, 1)) { take({ x: p.x, y: p.y + p.h, w: p.w, h: 1 }, i + 1); p.h++; grew = true; }
      });
      if (!grew) break;
    }
    // what is left: free cells, and the cards beside them (near, indices)
    var gaps = 0, near = [];
    function by(r, c) { var v = r >= 0 && r < bottom && c >= 0 && c < n ? grid[r][c] : 0; if (v && near.indexOf(v - 1) < 0) near.push(v - 1); }
    for (var r = 0; r < bottom; r++) {
      var R = row(r);
      for (var c = 0; c < n; c++) if (!R[c]) { gaps++; by(r - 1, c); by(r, c - 1); by(r, c + 1); by(r + 1, c); }
    }
    near.sort(function (a, b) { return a - b; });
    return { places: out, rows: bottom, gaps: gaps, near: near };
  }
  // P3 «Τακτοποίηση»: the order that leaves no holes in a row: the
  // cards outside groups, in their order, fill rows of 12 columns; a
  // card that does not fit the row being filled waits for the first row
  // with room, the next cards that fit come up. The cards that open the
  // board (command bar, Needs you, the number row) and every group stay
  // where they are. widths: id → columns (the screen's).
  var LEAD = ["cmd", "attn", "kpi"];
  function tidy(l, widths, n) {
    n = n > 0 ? n : 12;
    var cur = norm(l), items = cur.items, out = [], run = [];
    function wOf(x) { var v = widths && widths[x.id]; return v > 0 ? Math.min(n, v) : n; }
    function flush() {
      var rest = run.slice();
      while (rest.length) {
        var left = n, pick = [];
        for (var i = 0; i < rest.length && left > 0; i++) {
          if (wOf(rest[i]) <= left) { left -= wOf(rest[i]); pick.push(i); }
        }
        if (!pick.length) pick = [0];
        pick.forEach(function (i) { out.push(rest[i]); });
        rest = rest.filter(function (x, i) { return pick.indexOf(i) < 0; });
      }
      run = [];
    }
    var lead = true;
    items.forEach(function (x) {
      if (lead && LEAD.indexOf(x.id) >= 0) { out.push(x); return; }
      lead = false;
      if (x.g) { flush(); out.push(x); return; }
      run.push(x);
    });
    flush();
    cur.items = out;
    return norm(cur);
  }

  // Πίνακας W22 (BR-TODAY-37): tabs over the Dashboard, each a lens
  // over the same screen (nothing moves, nothing is saved per tab).
  // A tab keeps the widgets that belong to it, and inside the shared
  // lists (Attention, top lines, Overdue, Today, Coming up) only the
  // rows of its areas (OrosSignal.APP_AREA). A row or a signal with no
  // area (a feed or a site that sends none) counts as Work.
  var TABS = [
    { id: "all", areas: null },
    { id: "money", areas: ["money"] },
    { id: "work", areas: ["work", "system", "learning", ""] },
    { id: "shop", areas: ["shop"] },
    { id: "life", areas: ["home", "health", "family", "travel", "personal"] }
  ];
  var TAB_IDS = TABS.map(function (x) { return x.id; });
  // "*" = every tab (rows filtered where it is a list); [] = Everything only.
  var W_TABS = {
    cmd: "*", ask: "*", attn: "*", top: "*", overdue: "*", today: "*", soon: "*",
    agenda: ["work"], tips: [], clock: [], feeds: ["work"],
    weather: ["life"], water: ["life"], habits: ["life"], together: ["life"],
    events: ["work"], todos: ["work"], cash: ["money"], ai: ["money", "work"], kpi: ["money", "shop"],
    flow: ["money"], owed: ["money"], titles: ["shop"], quick: "*", btns: "*", focus: ["work"],
    cats: ["money"], plan: ["money"], clients: ["money", "work"], week: ["money", "shop"], goals: "*",
    glance: ["work", "life"], usage: ["work", "life"], ship: ["shop"], sites: ["shop", "work"], rs: ["money", "shop"], bill: ["money", "work"], pre: ["shop"], runout: ["shop"], daily: ["shop", "money"], tax: ["money", "work"], sync: ["work", "life"], gatechg: ["work"], returns: ["shop"], consign: ["shop", "money"], mailcli: ["work"], news: ["work", "shop"], pubplan: ["work", "shop"], recent: ["work"], renew: ["money", "life"], report: ["money", "work", "shop"], coupons: ["shop"], carts: ["shop"], bench: ["work"], autos: ["work"], notifs: ["work", "life"],
    listen: ["work"], devices: ["work"], gateok: ["work"], gig: ["work"], posts: ["work", "shop"], press: ["work", "shop"],
    releases: ["work"], roads: ["work"], prs: ["work"], shopgate: ["shop", "work"], rest: ["life"], fridge: ["work", "life"],
    hours: ["work"], boards: ["work"], material: ["work"], routines: ["work"],
    morning: "*", office: ["work"], queue: "*", three: "*", waitsfor: ["work"], itroom: ["work"], accroom: ["money", "work"], next24: ["work"],
    postoffice: ["work"], hall: ["work"], line: ["work"], rules: ["work"], finplan: ["money"], glwing: ["work", "shop"], review: ["work"]
  };
  // Πίνακας W26: the number row joins a saved layout once, under
  // Attention (today.js keeps the "once" on the device).
  function withKpi(l) { return withNew(l, ["kpi"], ["attn", "top"]); }
  // Πίνακας W27: new widgets join a saved layout once, after the first
  // of `after` it has (else at the top), in the given order.
  function withNew(l, add, after) {
    var n = norm(l), have = ids(n);
    var list = add.filter(function (id) { return WIDGETS[id] && have.indexOf(id) < 0; });
    if (!list.length) return n;
    var at = 0;
    for (var a = 0; a < after.length && !at; a++) {
      n.items.forEach(function (x, i) { if (x.id === after[a]) at = i + 1; });
    }
    var near = n.items[at - 1];
    n.items.splice.apply(n.items, [at, 0].concat(list.map(function (id) {
      var it = { id: id, size: WIDGETS[id].def };
      if (near && near.g) it.g = near.g;
      return it;
    })));
    return norm(n);
  }
  function normTab(id) { return TAB_IDS.indexOf(id) >= 0 ? id : "all"; }
  // Πίνακας proposal 13 (BR-TODAY-68): your own tabs (pages), e.g.
  // «Εκδόσεις» or «Ήχος», each with the cards you put in it. This
  // device only (today.js keeps them in "oros-today-tabs", apart from
  // the layouts, so every mode and layout has them). A card shows in an
  // own tab when the tab lists it; the lists in it are not filtered.
  // { tabs: [{ id: "p1".."p8", name, ids: [widget id] }] }
  var OWN_MAX = 8, OWN_IDS_MAX = 60, OWN_RE = /^p[1-8]$/;
  function isOwnTab(id) { return typeof id === "string" && OWN_RE.test(id); }
  function normOwn(raw) {
    var out = { tabs: [] }, seen = {};
    (isObj(raw) && Array.isArray(raw.tabs) ? raw.tabs : []).forEach(function (x) {
      if (!isObj(x) || !isOwnTab(x.id) || seen[x.id] || out.tabs.length >= OWN_MAX) return;
      var name = cleanName(x.name);
      if (!name) return;
      seen[x.id] = 1;
      var ids = [], have = {};
      (Array.isArray(x.ids) ? x.ids : []).forEach(function (id) {
        if (typeof id === "string" && spec(id) && !have[id] && ids.length < OWN_IDS_MAX) { have[id] = 1; ids.push(id); }
      });
      out.tabs.push({ id: x.id, name: name, ids: ids });
    });
    return out;
  }
  function ownTab(o, id) { return normOwn(o).tabs.filter(function (x) { return x.id === id; })[0] || null; }
  // → { o, id } | null (no name, or OWN_MAX tabs already)
  function addOwnTab(o, name, first) {
    var n = normOwn(o), nm = cleanName(name);
    if (!nm || n.tabs.length >= OWN_MAX) return null;
    var used = n.tabs.map(function (x) { return x.id; }), id = "";
    for (var i = 1; i <= OWN_MAX && !id; i++) if (used.indexOf("p" + i) < 0) id = "p" + i;
    n.tabs.push({ id: id, name: nm, ids: typeof first === "string" && spec(first) ? [first] : [] });
    return { o: normOwn(n), id: id };
  }
  function renameOwnTab(o, id, name) {
    var n = normOwn(o), nm = cleanName(name);
    if (nm) n.tabs.forEach(function (x) { if (x.id === id) x.name = nm; });
    return n;
  }
  function removeOwnTab(o, id) {
    var n = normOwn(o);
    n.tabs = n.tabs.filter(function (x) { return x.id !== id; });
    return n;
  }
  function setOwnMember(o, tabId, wid, on) {
    var n = normOwn(o);
    n.tabs.forEach(function (x) {
      if (x.id !== tabId) return;
      x.ids = x.ids.filter(function (id) { return id !== wid; });
      if (on && spec(wid)) x.ids.push(wid);
    });
    return normOwn(n);
  }
  function ownHas(o, tabId, wid) {
    var x = ownTab(o, tabId);
    return !!x && x.ids.indexOf(wid) >= 0;
  }
  function inTab(widgetId, tab) {
    tab = normTab(tab);
    if (tab === "all") return true;
    if (isExt(widgetId)) return tab === "shop";
    if (isCust(widgetId)) return true;
    var w = Object.prototype.hasOwnProperty.call(W_TABS, widgetId) ? W_TABS[widgetId] : [];
    return w === "*" || w.indexOf(tab) >= 0;
  }
  function areaInTab(area, tab) {
    tab = normTab(tab);
    if (tab === "all") return true;
    var a = typeof area === "string" ? area : "";
    for (var i = 0; i < TABS.length; i++) if (TABS[i].id === tab) return TABS[i].areas.indexOf(a) >= 0;
    return false;
  }
  // parts (distribute()) with only the rows of the tab; areaOf(app) → area.
  function partsInTab(parts, tab, areaOf) {
    tab = normTab(tab);
    if (tab === "all") return parts;
    var out = {};
    Object.keys(parts || {}).forEach(function (id) {
      out[id] = (parts[id] || []).map(function (p) {
        var rows = (p.rows || []).filter(function (r) { return areaInTab(areaOf(r && r.app), tab); });
        var n = {};
        Object.keys(p).forEach(function (k) { n[k] = p[k]; });
        n.rows = rows;
        if (rows.length !== (p.rows || []).length) n.more = 0;
        return n;
      }).filter(function (p) { return p.rows.length; });
    });
    return out;
  }

  var api = {
    VER: VER, WIDGETS: WIDGETS, ORDER: ORDER, VILLAGE: VILLAGE.slice(), OFFICE: OFFICE.slice(), EXT_MAX: EXT_MAX, isExt: isExt, CUST_MAX: CUST_MAX, isCust: isCust, newCust: newCust, spec: spec, DEFAULT: DEFAULT, SIZES: SIZES,
    PROFILES: PROFILES, PROFILE_ORDER: PROFILE_ORDER, profile: profile, profileOf: profileOf,
    defaults: defaults, norm: norm, parse: parse, isDefault: isDefault, ids: ids, hidden: hidden,
    move: move, moveId: moveId, reorder: reorder, add: add, remove: remove, setSize: setSize, nextSize: nextSize,
    FONTS: FONTS, NAME_MAX: NAME_MAX, GROUPS_MAX: GROUPS_MAX, cleanName: cleanName, zoom: zoom, nextFont: nextFont,
    setName: setName, setMin: setMin, setFont: setFont, setGlobalFont: setGlobalFont,
    groups: groups, group: group, newGroup: newGroup, setGroup: setGroup, renameGroup: renameGroup,
    setGroupMin: setGroupMin, removeGroup: removeGroup, blocks: blocks, moveGroup: moveGroup,
    MODES: MODES, SAVED_MAX: SAVED_MAX, AUTO_MAX: AUTO_MAX, normSets: normSets, saveAs: saveAs, dropSaved: dropSaved,
    savedLayout: savedLayout, exportSets: exportSets, parseImport: parseImport, importInto: importInto,
    autoMode: autoMode, modeAt: modeAt, tap: tap, switchMode: switchMode, setTheme: setTheme,
    addAuto: addAuto, dropAuto: dropAuto, setChips: setChips,
    withKpi: withKpi, withNew: withNew, TABS: TABS, TAB_IDS: TAB_IDS, normTab: normTab,
    OWN_MAX: OWN_MAX, isOwnTab: isOwnTab, normOwn: normOwn, ownTab: ownTab, addOwnTab: addOwnTab, renameOwnTab: renameOwnTab,
    removeOwnTab: removeOwnTab, setOwnMember: setOwnMember, ownHas: ownHas, inTab: inTab, areaInTab: areaInTab, partsInTab: partsInTab,
    distribute: distribute, FOLD_AT: FOLD_AT, isNameday: isNameday, fold: fold, stack: stack,
    HEIGHTS: HEIGHTS, HEIGHT_PX: HEIGHT_PX, setHeight: setHeight, nextHeight: nextHeight, OPTS: OPTS, opt: opt, setOpt: setOpt, pack: pack, tidy: tidy, LEAD: LEAD
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosTodayLayout = api;
})(typeof window !== "undefined" ? window : this);
