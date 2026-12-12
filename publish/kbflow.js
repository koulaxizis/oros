// ============================================================
// orOS Publishing — kbflow.js (KB-PUB, v1.0.0): a title's steps are
// the Kanban columns of the creator's production flow.
// Pure functions, no DOM, no storage, no clock (now comes in).
//
// Chris 2026-12-12 (thread «Σύνδεση Kanban με τη ροή βιβλίου στο
// Publishing», five cards): the columns a board marks as steps of the
// Author Portal flow (column key ap.on, crm/rs.js part 2) are the
// tasks of the title whose card sits on that board.
//   A  For a linked title these steps REPLACE the release plan (wave P4);
//      the stored plan stays untouched underneath and comes back on unlink.
//   B  Ticking a step moves the card to the NEXT STEP column after it
//      (none → the column right after the step; none → nothing to move).
//   C  Fully two-way: a step is done exactly when the card stands in a
//      column after the step's column, so nothing is stored for "done"
//      and the two apps never disagree. Unticking moves the card back to
//      the step's column; moving the card back unticks the later steps.
//   D  Link: by the card's name (folded, as the portal matches titles),
//      then kept as t.kb = { b: board id, c: card id } so a rename on
//      either side keeps it; t.kb = { x: 1 } = unlinked by the person
//      (never linked again by name).
//
// The card is moved like orOS Gate moves it (kanban_move_cards): taken
// out of its column, put at the bottom of the new one, its placement
// group stamped (fm.p) and both columns' om stamped, so a move made on
// another device at the same time merges by the Kanban model's rules.
//
// API (window.OrosPublishKb; module.exports under Node):
//   fold(s)
//   stepBoards(kanban) → [board]  (needs crm/rs.js part 2: OrosCrmProd)
//   find(kanban, link) → { board, ci, card } | null   (link { b, c })
//   autoLinks(titles, kanban) → [{ id: title id, kb: { b, c } }]
//       titles with no t.kb (or a t.kb whose card is gone) whose name a
//       card on a step board carries; one card links one title at most
//   flow(kanban, link) → null | { board, card, ci, col (its name),
//       steps: [{ col (column id), ci, name, about, part, done, cur }] }
//       cur = the step the card stands at or last passed (portal's view)
//   target(f, colId, tick) → { to: column id, steps: [names that change] } | null
//   move(M, kanban, link, toCol, now) → { data, from: column id } | null
//       M = OrosKanbanModel (kanban/model.js)
// ============================================================
(function (root) {
  "use strict";

  var ID = /^[A-Za-z0-9_-]{1,64}$/;
  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function prod() {
    if (root && root.OrosCrmProd) return root.OrosCrmProd;
    try { return require("../crm/rs.js").prod; } catch (e) { return null; }
  }
  function fold(s) {
    var P = prod();
    if (P) return P.fold(s);
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  }
  function stepBoards(kanban) {
    var P = prod();
    return P ? P.stepBoards(kanban) : [];
  }
  function okLink(l) { return isObj(l) && ID.test(l.b || "") && ID.test(l.c || ""); }

  function find(kanban, link) {
    if (!okLink(link)) return null;
    var boards = stepBoards(kanban);
    for (var i = 0; i < boards.length; i++) {
      if (boards[i].id !== link.b) continue;
      var cols = boards[i].columns;
      for (var ci = 0; ci < cols.length; ci++) {
        var cards = isObj(cols[ci]) && Array.isArray(cols[ci].cards) ? cols[ci].cards : [];
        for (var k = 0; k < cards.length; k++) {
          if (isObj(cards[k]) && cards[k].id === link.c) return { board: boards[i], ci: ci, card: cards[k] };
        }
      }
    }
    return null;
  }

  function autoLinks(titles, kanban) {
    var boards = stepBoards(kanban), byName = {}, taken = {}, out = [];
    if (!boards.length || !Array.isArray(titles)) return out;
    titles.forEach(function (t) { if (isObj(t) && okLink(t.kb)) taken[t.kb.b + "/" + t.kb.c] = 1; });
    // every card of the step boards by its folded name; the first in board
    // and column order wins (a second card of that name stays unlinked)
    boards.forEach(function (b) {
      b.columns.forEach(function (col) {
        (isObj(col) && Array.isArray(col.cards) ? col.cards : []).forEach(function (card) {
          if (!isObj(card) || !ID.test(card.id || "")) return;
          var f = fold(card.text);
          if (f && !byName[f]) byName[f] = { b: b.id, c: card.id };
        });
      });
    });
    // titles of one name: the one with a release day first, then the lower id (as the portal)
    var sorted = titles.filter(isObj).slice().sort(function (a, b) {
      if (!a.rel !== !b.rel) return a.rel ? -1 : 1;
      return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
    });
    sorted.forEach(function (t) {
      if (isObj(t.kb) && t.kb.x === 1) return;                  // unlinked by the person
      if (okLink(t.kb) && find(kanban, t.kb)) return;           // still linked
      var hit = byName[fold(t.t)];
      if (!hit || taken[hit.b + "/" + hit.c]) return;
      taken[hit.b + "/" + hit.c] = 1;
      out.push({ id: t.id, kb: { b: hit.b, c: hit.c } });
    });
    return out;
  }

  function flow(kanban, link) {
    var at = find(kanban, link), P = prod();
    if (!at || !P) return null;
    var fl = P.flowOf(at.board), steps = [], cols = at.board.columns, si = 0;
    var cur = fl.at[at.ci];
    cols.forEach(function (col, ci) {
      if (!P.isStep(col) || si >= fl.steps.length || fl.steps[si].id !== col.id) return;
      var s = fl.steps[si], part = 0;
      for (var k = 0; k < fl.segs.length; k++) if (si >= fl.segs[k].from && si <= fl.segs[k].to) part = k;
      steps.push({ col: col.id, ci: ci, name: s.name, about: s.about, part: part, done: at.ci > ci, cur: si === cur });
      si++;
    });
    return { board: at.board, card: at.card, ci: at.ci, col: String(cols[at.ci].name || ""), steps: steps };
  }

  // Where the card goes when the step in column colId is ticked (tick)
  // or unticked (!tick), and which steps change with it.
  function target(f, colId, tick) {
    if (!f) return null;
    var idx = -1;
    f.steps.forEach(function (s, i) { if (s.col === colId) idx = i; });
    if (idx < 0) return null;
    var s = f.steps[idx], cols = f.board.columns, to = "";
    if (tick) {
      if (s.done) return null;
      var nx = f.steps[idx + 1];
      if (nx) to = nx.col;
      else if (cols[s.ci + 1]) to = cols[s.ci + 1].id;
      else return null;
    } else {
      if (!s.done) return null;
      to = s.col;
    }
    var toCi = -1;
    cols.forEach(function (c, ci) { if (c.id === to) toCi = ci; });
    if (toCi < 0 || toCi === f.ci) return null;
    var names = f.steps.filter(function (x) { return x.done !== (toCi > x.ci); }).map(function (x) { return x.name; });
    return { to: to, steps: names };
  }

  function move(M, kanban, link, toCol, now) {
    if (!M || typeof M.canonState !== "function" || typeof M.stampCard !== "function" || !isObj(kanban)) return null;
    var d = JSON.parse(JSON.stringify(kanban));
    var at = find(d, link);
    if (!at) return null;
    var dest = null;
    at.board.columns.forEach(function (c) { if (isObj(c) && c.id === toCol) dest = c; });
    if (!dest || dest === at.board.columns[at.ci]) return null;
    var src = at.board.columns[at.ci], k = src.cards.indexOf(at.card);
    src.cards.splice(k, 1);
    if (!Array.isArray(dest.cards)) dest.cards = [];
    dest.cards.push(at.card);
    M.stampCard(at.card, ["p"], now);                 // the placement is its own field group
    src.om = now;
    dest.om = now;
    return { data: M.canonState(d, now), from: src.id };
  }

  var API = { fold: fold, stepBoards: stepBoards, find: find, autoLinks: autoLinks, flow: flow, target: target, move: move, okLink: okLink };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.OrosPublishKb = API;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
