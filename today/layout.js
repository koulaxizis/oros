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
    feeds:   { kind: "list", sizes: ALL, def: "M" }         // Πίνακας W1a feed folder (PIN-FEED)
  };
  var ORDER = ["top", "attn", "tips", "agenda", "overdue", "today", "soon", "clock", "weather", "water", "habits", "events", "todos", "together", "feeds"];
  // Profiles (Π9): «Όλα» opens every widget (Together, a personal app,
  // only by choice); the starter profiles are a smaller first screen.
  // A profile only replaces this device's layout (Undo in the app).
  var PROFILES = {
    all:        ["top", "attn", "tips", "agenda", "overdue", "today", "soon", "clock", "weather", "water", "habits", "events", "todos", "feeds"],
    freelancer: ["top", "attn", "agenda", "overdue", "today", "soon", "events", "todos", "clock", "feeds"],
    shop:       ["top", "attn", "overdue", "today", "soon", "feeds", "events", "todos", "clock"],
    creator:    ["top", "attn", "tips", "agenda", "today", "soon", "events", "todos", "habits"],
    student:    ["top", "attn", "agenda", "overdue", "today", "soon", "todos", "events", "habits", "clock"],
    home:       ["top", "attn", "tips", "weather", "water", "clock", "today", "soon", "habits", "events"]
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
    return o;
  }
  function copy(items) { return items.map(copyItem); }
  function defaults() { return { v: VER, items: copy(DEFAULT) }; }

  // Text size steps: -1 smaller, 0 normal, 1 larger, 2 largest (a
  // zoom of 1 + 0.15 per step; the widget and the global step add up,
  // kept between 0.7 and 1.6).
  var FONTS = [-1, 0, 1, 2];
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
    var seen = {}, items = [];
    raw.items.forEach(function (x) {
      var id = isObj(x) ? x.id : x;
      if (typeof id !== "string" || !has(WIDGETS, id) || seen[id]) return;
      seen[id] = 1;
      var w = WIDGETS[id];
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
  function add(l, id, at) {
    var n = norm(l);
    if (!has(WIDGETS, id) || ids(n).indexOf(id) >= 0) return n;
    var x = { id: id, size: WIDGETS[id].def };
    if (typeof at === "number" && at >= 0 && at < n.items.length) n.items.splice(at, 0, x);
    else n.items.push(x);
    return n;
  }
  function remove(l, id) {
    var n = norm(l);
    n.items = n.items.filter(function (x) { return x.id !== id; });
    return n;
  }
  function setSize(l, id, size) {
    var n = norm(l);
    n.items.forEach(function (x) {
      if (x.id === id && WIDGETS[id].sizes.indexOf(size) >= 0) x.size = size;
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
  function nextSize(id, size) {
    var s = has(WIDGETS, id) ? WIDGETS[id].sizes : [];
    if (s.length < 2) return size;
    return s[(s.indexOf(size) + 1) % s.length];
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

  var api = {
    VER: VER, WIDGETS: WIDGETS, ORDER: ORDER, DEFAULT: DEFAULT, SIZES: SIZES,
    PROFILES: PROFILES, PROFILE_ORDER: PROFILE_ORDER, profile: profile, profileOf: profileOf,
    defaults: defaults, norm: norm, parse: parse, isDefault: isDefault, ids: ids, hidden: hidden,
    move: move, moveId: moveId, reorder: reorder, add: add, remove: remove, setSize: setSize, nextSize: nextSize,
    FONTS: FONTS, NAME_MAX: NAME_MAX, GROUPS_MAX: GROUPS_MAX, cleanName: cleanName, zoom: zoom, nextFont: nextFont,
    setName: setName, setMin: setMin, setFont: setFont, setGlobalFont: setGlobalFont,
    groups: groups, group: group, newGroup: newGroup, setGroup: setGroup, renameGroup: renameGroup,
    setGroupMin: setGroupMin, removeGroup: removeGroup, blocks: blocks, moveGroup: moveGroup,
    distribute: distribute, FOLD_AT: FOLD_AT, isNameday: isNameday, fold: fold, stack: stack
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosTodayLayout = api;
})(typeof window !== "undefined" ? window : this);
