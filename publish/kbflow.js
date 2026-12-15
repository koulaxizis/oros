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
//   near(a, b) → 2 same name, 1 near (KB-LINK2), 0
//   candidates(titles, kanban, titleId) → the cards a title may be linked to by hand
//   pick(kanban, q, board) → { b, c, board, card } | { err }   (by id, key or name)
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
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[\u2018\u2019\u201a\u201b\u02bc\u2032\u00b4`]/g, "'").replace(/[\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033]/g, "\"")
      .replace(/\s+/g, " ").trim();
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

  // KB-LINK2 (shared inbox gl-20261214-kbpub-linking, Chris 2026-12-14):
  // a title whose card has another name is linked by hand. near: 2 the
  // same name, 1 a near one (one name holds the other once a part in
  // brackets or after a colon is left out, or the same words in another
  // order), 0 none.
  function core(s) { return fold(String(s || "").replace(/\([^)]*\)/g, " ").split(/[:\u2013\u2014]/)[0]); }
  function words(s) { return fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).sort().join(" "); }
  function near(a, b) {
    var fa = fold(a), fb = fold(b);
    if (!fa || !fb) return 0;
    if (fa === fb) return 2;
    var ca = core(a), cb = core(b);
    if (ca.length >= 4 && cb.length >= 4 && (ca.indexOf(cb) >= 0 || cb.indexOf(ca) >= 0)) return 1;
    return words(a) && words(a) === words(b) ? 1 : 0;
  }
  function placed(card) {
    var fm = isObj(card.fm) ? card.fm : {};
    return typeof fm.p === "number" ? fm.p : (typeof card.mtime === "number" ? card.mtime : 0);
  }
  // candidates(titles, kanban, titleId) → [{ b, c, board, col, text, near, at, taken }]
  //   every card on a step board; taken = the name of another title linked
  //   to it ("" when free); near ones first, then the free ones, then the last moved
  function candidates(titles, kanban, titleId) {
    var me = null, by = {};
    (Array.isArray(titles) ? titles : []).forEach(function (t) {
      if (!isObj(t)) return;
      if (t.id === titleId) me = t;
      else if (okLink(t.kb)) by[t.kb.b + "/" + t.kb.c] = String(t.t || "");
    });
    var out = [];
    stepBoards(kanban).forEach(function (b) {
      b.columns.forEach(function (col) {
        (isObj(col) && Array.isArray(col.cards) ? col.cards : []).forEach(function (card) {
          if (!isObj(card) || !ID.test(card.id || "")) return;
          out.push({ b: b.id, c: card.id, board: String(b.name || ""), col: String(col.name || ""), text: String(card.text || ""),
                     near: me ? near(me.t, card.text) : 0, at: placed(card), taken: by[b.id + "/" + card.id] || "" });
        });
      });
    });
    return out.sort(function (x, y) { return y.near - x.near || (x.taken ? 1 : 0) - (y.taken ? 1 : 0) || y.at - x.at || (fold(x.text) < fold(y.text) ? -1 : fold(x.text) > fold(y.text) ? 1 : 0); });
  }
  // pick(kanban, q, board) → { b, c, board, card } | { err }: a card on a
  // step board by its id, its key or its name (case, accents and quotes
  // aside); board (a name or id) narrows it.
  function pick(kanban, q, board) {
    var want = String(q == null ? "" : q).trim(), fb = fold(board || ""), hits = [];
    if (!want) return { err: "card is missing: give the card's id, key or name." };
    var boards = stepBoards(kanban).filter(function (b) { return !fb || b.id === board || fold(b.name) === fb; });
    if (!boards.length) return { err: board ? "No board with Author Portal steps is called " + JSON.stringify(String(board)) + "." : "No Kanban board has Author Portal steps yet (Column settings › Author Portal, or kanban_add_columns portal_columns)." };
    [function (c) { return c.id === want; }, function (c) { return typeof c.key === "string" && c.key === want; },
     function (c) { return fold(c.text) === fold(want); }].some(function (test) {
      boards.forEach(function (b) {
        b.columns.forEach(function (col) {
          (isObj(col) && Array.isArray(col.cards) ? col.cards : []).forEach(function (card) {
            if (isObj(card) && ID.test(card.id || "") && test(card)) hits.push({ b: b.id, c: card.id, board: String(b.name || ""), card: String(card.text || "") });
          });
        });
      });
      return hits.length > 0;
    });
    if (hits.length > 1) return { err: hits.length + " cards are called " + JSON.stringify(want) + " (" + hits.slice(0, 5).map(function (h) { return h.board + " › " + h.c; }).join(", ") + "): give the card's id, or board." };
    if (!hits.length) {
      var like = [];
      boards.forEach(function (b) { b.columns.forEach(function (col) { (isObj(col) && Array.isArray(col.cards) ? col.cards : []).forEach(function (card) { if (isObj(card) && near(want, card.text)) like.push(String(card.text || "")); }); }); });
      return { err: "No card " + JSON.stringify(want) + " on a board with Author Portal steps." + (like.length ? " Near names: " + like.slice(0, 5).map(function (x) { return JSON.stringify(x); }).join(", ") + "." : "") };
    }
    return hits[0];
  }

  var API = { fold: fold, stepBoards: stepBoards, find: find, autoLinks: autoLinks, flow: flow, target: target, move: move, okLink: okLink,
              near: near, candidates: candidates, pick: pick };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.OrosPublishKb = API;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
