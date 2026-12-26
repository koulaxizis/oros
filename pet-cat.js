// ============================================================
// orOS Screen Pet — the Cat (Π19, P-1 sprite + P-2 reactions)
// Loaded by pet.js only once a pet is a Cat (start-up budget,
// .github/qa/boot.json): window.orosPetCat(ctx) returns
// { grid(pose), react(dt, now), wire() }. pet.js stays the only
// writer of the pet; nothing here is stored or synced.
//   ctx = { rt: runtime, kind(), stage(), lessMotion(), SPR, PX, WALK_SPEED }
// ============================================================
(function () {
  "use strict";
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  var SPR = 16;

  // P-1: the Cat, drawn in the village pixel style on the same
  // 16×16 grid and colour codes (1 body, 2 belly, 3 eye, 6 pink, 10
  // shadow side), facing right like the original (the canvas mirrors
  // it for the other way). Body in profile, head turned to us, so the
  // eyes read at 1x and the accessories sit on a real head.
  // Letters: . empty, b body, w belly, k eye/ink, p pink, s shadow.
  var CAT_ROWS = [
    "........b.....b.",
    "........bp...pb.",
    "........bbbbbbb.",
    "..bb....bbbbbbb.",
    ".bb.....bkbbbkb.",
    ".bb.....bkbbbkb.",
    ".bb.....bbwpwbb.",
    ".bb.bbbbbbwkwb..",
    ".bbbbbbbbwwwb...",
    "..bbbbbbbwwwb...",
    "..bbbbbbbwwwb...",
    "..bbbbbbbbbbb...",
    "...sssssssss....",
    "...bs.....bs....",
    "...bs.....bs....",
    "...ww.....ww...."
  ];
  var CAT_CODE = { ".": 0, b: 1, w: 2, k: 3, p: 6, s: 10 };
  function catGrid(pose) {
    var m = pose.mood, sleeping = m === "sleep", frame = pose.frame | 0;
    var grid = CAT_ROWS.map(function (r) {
      return r.split("").map(function (c) { return CAT_CODE[c]; });
    });
    function rect(x0, y0, x1, y1, v) {
      for (var yy = y0; yy <= y1; yy++)
        for (var xx = x0; xx <= x1; xx++)
          if (yy >= 0 && yy < SPR && xx >= 0 && xx < SPR) grid[yy][xx] = v;
    }
    // Walking: the other step, back leg forward and front leg back
    if (pose.legPhase === 1) {
      rect(3, 13, 11, 15, 0);
      rect(4, 13, 4, 14, 1); rect(5, 13, 5, 14, 10); rect(4, 15, 5, 15, 2);
      rect(9, 13, 9, 14, 1); rect(10, 13, 10, 14, 10); rect(9, 15, 10, 15, 2);
    }
    // Eyes (open: two pixels tall at x 9 and 13). P-2: contemplation
    // is a nap for the cat (eyes shut, no Zzz: it is not asleep).
    var closed = sleeping || m === "tired" || (pose.contemplating && !sleeping);
    if (closed) {
      grid[4][9] = 1; grid[4][13] = 1;          // a closed lid line
    } else if (m === "happy") {
      grid[5][9] = 1; grid[5][13] = 1;          // smiling eyes, up high
    }
    // P-2 reactions (poses only; the loop moves the cat)
    var re = pose.react || "";
    if (!closed && re === "watch") {               // eyes down on the keyboard
      grid[4][9] = 1; grid[4][13] = 1; grid[6][9] = 3; grid[6][13] = 3;
    } else if (!closed && (re === "look" || re === "bat")) {   // eyes up at the pointer
      grid[5][9] = 1; grid[5][13] = 1; grid[3][9] = 3; grid[3][13] = 3;
    } else if (re === "startle") {                 // wide eyes, back up
      grid[3][9] = 3; grid[3][13] = 3; grid[4][9] = 3; grid[4][13] = 3; grid[5][9] = 3; grid[5][13] = 3;
      rect(5, 6, 7, 6, 1);
    }
    if (pose.ear) { grid[0][14] = 0; grid[0][13] = 1; }   // an ear twitches on a key
    if (re === "bat" && pose.bat === 1) {           // a front paw up at the pointer
      rect(10, 13, 11, 15, 0);
      rect(13, 9, 14, 10, 1); grid[9][15] = 2; grid[10][15] = 2;
      rect(11, 13, 11, 15, 1); grid[15][11] = 2;
    }

    // Mouth: open to eat, a small ω when happy
    if (pose.mode === "eat") {
      rect(10, 7, 12, 7, 3);
    } else if (m === "happy") {
      grid[7][10] = 3; grid[7][11] = 2; grid[7][12] = 3;
    }
    // Food falling to the mouth during the first 900 ms of eating
    if (pose.mode === "eat" && pose.eatT >= 0 && pose.eatT <= 1) {
      var fy = clamp(Math.round(pose.eatT * 5), 0, 5);
      rect(10, fy, 11, fy + 1, 4);
    }
    if (pose.acc) dressCat(rect, grid, pose.acc);
    // Zzz over the back (the ears take the corner the original uses)
    if (sleeping) {
      grid[2][5] = 3; grid[0][6] = 3; grid[1][6] = 3; grid[0][7] = 3;
    }
    return grid;
  }
  // The same six accessories, placed on the cat's head (x 8…14) and neck.
  function dressCat(rect, grid, acc) {
    if (acc === "bow") {
      rect(10, 0, 10, 2, 6); rect(12, 0, 12, 2, 6); grid[1][11] = 7;
    } else if (acc === "hat") {
      rect(10, 0, 12, 0, 5); rect(10, 1, 12, 1, 7); rect(8, 2, 14, 2, 5);
    } else if (acc === "glasses") {
      rect(8, 3, 14, 3, 5); rect(8, 4, 8, 5, 5); rect(14, 4, 14, 5, 5); grid[4][11] = 5;
    } else if (acc === "crown") {
      rect(9, 2, 13, 2, 9);
      grid[1][9] = 8; grid[1][11] = 6; grid[1][13] = 8; grid[0][11] = 8;
    } else if (acc === "scarf") {
      rect(8, 8, 13, 8, 7); rect(9, 9, 10, 9, 7);
      grid[8][9] = 8; grid[8][12] = 8;
    } else if (acc === "bell") {
      rect(8, 8, 13, 8, 6); rect(10, 9, 11, 9, 8);
    }
  }


  window.orosPetCat = function (ctx) {
    var rt = ctx.rt, PX = ctx.PX, WALK_SPEED = ctx.WALK_SPEED;
    // Only the Cat reacts, only on the desktop: an open app covers the
    // pet layer (#oros-running sits above it), so it never reaches an
    // app's controls. Off in full screen and in Sensitive work; a game
    // is an app, so it is covered too. Reduce motion keeps the poses
    // (sit, look, ears, wide eyes) and drops the hop and the chase walk.
    // Nothing here is stored or synced, and a key is only counted,
    // never read.
    var TYPE_WATCH_MS = 3500;   // sits and watches after the last key
    var REST_MS = 1500;         // a mouse still this long is "resting"
    var CHASE_MAX_MS = 15000;   // gives up on one resting pointer after this
    var FLICK_PX_S = 2600;      // a flick this fast…
    var FLICK_NEAR = 260;       // …this close to the cat startles it
    var STARTLE_MS = 900;
    function catSensesOff() {
      if (ctx.kind() !== "cat" || !rt.active || !rt.layer) return true;
      if (rt.awayUntil || rt.ball || rt.dragging) return true;
      try { if (document.fullscreenElement || document.webkitFullscreenElement) return true; } catch (e) {}
      var run = document.getElementById("oros-running");
      if (run && run.classList.contains("active")) return true;
      try {
        var S = window.orosStrict;
        if (S && typeof S.level === "function" && S.level()) return true;
      } catch (e2) {}
      return false;
    }
    function catCenter() {
      var r = rt.layer.getBoundingClientRect(), cw = SPR * PX;
      return { x: r.left + rt.x + cw / 2, y: r.top + rt.y + cw / 2, top: r.top };
    }
    // Returns true when a reaction drives the cat this frame.
    function react(dt, now) {
      if (rt.mode === "eat" || rt.mode === "happy" || rt.mode === "drag") return false;
      if (catSensesOff()) return false;
      var still = ctx.lessMotion();
      if (now - rt.startleAt < STARTLE_MS) {
        rt.react = "startle";
        rt.targetX = null;
        rt.mode = "idle";
        return true;
      }
      if (now - rt.typedAt < TYPE_WATCH_MS) {
        rt.react = "watch";
        rt.mode = "idle";
        rt.targetX = null;
        return true;
      }
      var ptr = rt.ptr;
      if (!ptr || ptr.kind !== "mouse" || now - ptr.at < REST_MS) return false;
      if (rt.chaseFor === ptr.at && now - rt.chaseFrom > CHASE_MAX_MS) return false;
      if (rt.chaseFor !== ptr.at) { rt.chaseFor = ptr.at; rt.chaseFrom = now; }
      var c = catCenter(), cw = SPR * PX;
      var tx = clamp(ptr.x - (c.x - rt.x - cw / 2) - cw / 2, 0, ctx.stage().w);
      var dx = tx - rt.x;
      if (Math.abs(dx) > 4) rt.dir = dx > 0 ? 1 : -1;
      var low = ptr.y >= c.top - 30;          // the pointer rests down by the floor
      if (!still && Math.abs(dx) > cw * 0.45) {
        rt.react = "chase";
        rt.mode = "walk";
        rt.targetX = null;
        rt.x += clamp(dx, -WALK_SPEED * 1.3 * dt, WALK_SPEED * 1.3 * dt);
        return true;
      }
      rt.mode = "idle";
      rt.targetX = null;
      rt.react = low ? "bat" : "look";
      return true;
    }
    function wire() {
      document.addEventListener("keydown", function (e) {
        if (!rt.active || e.repeat) return;
        if (e.key === "Control" || e.key === "Shift" || e.key === "Alt" || e.key === "Meta") return;
        if (catSensesOff()) return;
        rt.typedAt = Date.now();
        if (ctx.kind() === "cat") { rt.lastInteractionTs = rt.typedAt; rt.contemplating = false; }
      }, true);
      document.addEventListener("pointermove", function (e) {
        if (!rt.active) return;
        var now = Date.now(), prev = rt.ptr;
        rt.ptr = { x: e.clientX, y: e.clientY, at: now, kind: e.pointerType };
        if (e.pointerType !== "mouse" || catSensesOff()) return;
        rt.lastInteractionTs = now;
        rt.contemplating = false;
        if (!prev || prev.kind !== "mouse" || now - prev.at <= 0 || now - prev.at > 120) return;
        var d = Math.sqrt(Math.pow(e.clientX - prev.x, 2) + Math.pow(e.clientY - prev.y, 2));
        if (d / ((now - prev.at) / 1000) < FLICK_PX_S) return;
        var c = catCenter();
        if (Math.abs(e.clientX - c.x) > FLICK_NEAR || Math.abs(e.clientY - c.y) > FLICK_NEAR) return;
        if (now - rt.startleAt > 4000) rt.startleAt = now;
      }, { capture: true, passive: true });
      document.addEventListener("pointerleave", function () { rt.ptr = null; });
      window.addEventListener("blur", function () { rt.ptr = null; });
    }
    return { grid: catGrid, react: react, wire: wire };
  };
  window.orosPetCat.grid = catGrid;   // pure: tests and Pet World poses
})();
