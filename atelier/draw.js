// ============================================================
// orOS Atelier — drawing (v1.0.0)
// Draws a design page on a 2D canvas: the editor, thumbnails and the
// PNG / JPG / PDF exports all go through drawPage(), so what you see
// is what you export. Geometry and text layout come from
// designkit (render.imageRect, text.js via atelier/ax.js); looks from
// designkit/fx.js (shapes, text effects, curved text, photo
// adjustments + filters).
// Coordinates: the caller sets a transform where 1 unit = 1 pt and
// (0, 0) = the page's top-left corner.
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, DK = window.orosDK;
  var FX = DK.fx, T = DK.text, R = DK.render, A = DK.assets, M = DK.model;
  var AX = window.AtelierAX, ICONS = window.ATELIER_ICONS, PF = window.AtelierPhotoFx;

  function rad(d) { return d * Math.PI / 180; }

  // ---------- Small caches ----------
  function lru(max) {
    var map = new Map();
    return {
      get: function (k) { if (!map.has(k)) return undefined; var v = map.get(k); map.delete(k); map.set(k, v); return v; },
      set: function (k, v) { map.set(k, v); if (map.size > max) map.delete(map.keys().next().value); return v; },
      clear: function () { map.clear(); }
    };
  }
  var shapeCache = lru(300), textCache = lru(400), photoCache = lru(24);

  var iconById = {};
  ICONS.list.forEach(function (e) { iconById[e[0]] = e; });
  var iconPathCache = {};
  function iconPaths(id) {
    if (iconPathCache[id]) return iconPathCache[id];
    var e = iconById[id];
    if (!e) return null;
    iconPathCache[id] = e[4].map(function (d) { return new Path2D(d); });
    return iconPathCache[id];
  }

  var ownPathCache = lru(400);
  function ownPaths(own) {
    var key = own.p.join("|");
    var ps = ownPathCache.get(key);
    if (ps) return ps;
    return ownPathCache.set(key, own.p.map(function (d) { return new Path2D(d); }));
  }

  function shapePath(shp, w, h, rd) {
    var key = shp + "|" + w + "|" + h + "|" + rd;
    var p = shapeCache.get(key);
    if (p) return p;
    var cmds = FX.shapePath(shp || "rect", Math.max(0.01, w), Math.max(0.01, h), { round: rd });
    return shapeCache.set(key, new Path2D(FX.toSvgPath(cmds) || "M0 0"));
  }
  function itemShape(it) {
    var ax = it.ax || {};
    var own = it.ext && it.ext.pth;
    if (own) {                                     // blend steps: their own outline (wave C1)
      var key = "p|" + it.w + "|" + it.h + "|" + (typeof own === "string" ? own : own.join(""));
      var p = shapeCache.get(key);
      return p || shapeCache.set(key, new Path2D(FX.toSvgPath(AX.shapeCmds(it)) || "M0 0"));
    }
    return shapePath(ax.shp || "rect", it.w, it.h, ax.rd === undefined ? AX.RD_DEF : ax.rd);
  }

  // Text layout per (item size + text fields).
  function textLines(it) {
    var key = T.generation() + "|" + it.w + "|" + it.h + "|" + JSON.stringify(it.ax) + (it.ext ? "|" + JSON.stringify(it.ext) : "");
    var v = textCache.get(key);
    if (v) return v;
    return textCache.set(key, AX.isCurved(it) ? { curve: AX.curveLayout(it) } : AX.textLayout(it));
  }

  // ---------- Fills ----------
  function gradient(ctx, it, g) {
    var own = AX.gradOf(it), gr;
    if (own && own.r) {                            // radial: to the farthest corner
      var ox = own.c[0] * it.w, oy = own.c[1] * it.h;
      var R = Math.max(Math.hypot(ox, oy), Math.hypot(it.w - ox, oy), Math.hypot(ox, it.h - oy), Math.hypot(it.w - ox, it.h - oy));
      gr = ctx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(R, 0.01));
    } else {
      var a = rad(g.ang - 90), cx = it.w / 2, cy = it.h / 2;
      var len = Math.abs(it.w * Math.cos(a)) / 2 + Math.abs(it.h * Math.sin(a)) / 2;
      var dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      gr = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    }
    AX.gradStops(it).forEach(function (x) { gr.addColorStop(x[0], AX.rgbaOf(x[1], x[2])); });
    return gr;
  }

  // ---------- Photos ----------
  // The pixels of a photo with its filter + adjustments, cached per
  // (image, look, size). maxSide caps the work while editing; exports
  // pass 0 (full resolution).
  function lookOf(ax) {
    var f = ax.flt ? FX.filterById(ax.flt) : null;
    var p = f ? f.p : FX.normAdjust({});
    if (ax.adj) Object.keys(ax.adj).forEach(function (k) { p[k] = (p[k] || 0) + ax.adj[k]; });
    return FX.normAdjust(p);
  }
  function photoSource(it, maxSide) {
    var img = A.get(it.a);
    if (!img) return null;
    var look = lookOf(it.ax || {});
    var pf = PF && PF.of(it), duo = pf && pf.duo;        // duotone (CV-2) after the look
    if (FX.isIdentity(look) && !duo) return img;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var s = maxSide ? Math.min(1, maxSide / Math.max(iw, ih)) : 1;
    var w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
    var key = it.a + "|" + w + "|" + JSON.stringify(look) + (duo ? "|" + duo.a + duo.b : "");
    var c = photoCache.get(key);
    if (c) return c;
    var cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    var cg = cv.getContext("2d", { willReadFrequently: true });
    cg.drawImage(img, 0, 0, w, h);
    if (!FX.isIdentity(look)) FX.applyToCanvas(cv, look);
    if (duo) { var id = cg.getImageData(0, 0, w, h); PF.duotone(id.data, duo.a, duo.b); cg.putImageData(id, 0, 0); }
    return photoCache.set(key, cv);
  }

  // The current frame of a playing video element (opts.media → a
  // <video> with a picture, or null: then its poster shows), with the
  // element's filter + adjustments (on a small canvas, every frame).
  var frameCv = null;
  function frameSource(it, v) {
    if (!v || !(v.readyState >= 2) || !v.videoWidth) return null;
    var look = lookOf(it.ax || {});
    if (FX.isIdentity(look)) return v;
    var s = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
    var w = Math.max(1, Math.round(v.videoWidth * s)), h = Math.max(1, Math.round(v.videoHeight * s));
    if (!frameCv) frameCv = document.createElement("canvas");
    if (frameCv.width !== w || frameCv.height !== h) { frameCv.width = w; frameCv.height = h; }
    frameCv.getContext("2d", { willReadFrequently: true }).drawImage(v, 0, 0, w, h);
    FX.applyToCanvas(frameCv, look);
    return frameCv;
  }

  function drawPhoto(ctx, it, opts) {
    var ax = it.ax || {};
    var moving = ax.vid || (it.ext && it.ext.gif);       // a video, or a moving GIF (CV-A)
    var src = (moving && opts.media && frameSource(it, opts.media(it))) || (it.a ? photoSource(it, opts.maxSide) : null);
    var pf = PF && PF.of(it);
    if (src && PF.composite(pf)) {
      // shadow, faded edges or a frame (CV-2): drawn as one picture
      var shape = ax.shp || (it.ext && it.ext.pth) ? itemShape(it) : (function () { var q = new Path2D(); q.rect(0, 0, it.w, it.h); return q; })();
      PF.paint(ctx, it, pf, shape, function (g, box) {
        g.save();
        g.clip(shape);
        g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
        g.translate(box.x, box.y);
        var inIt = box.x || box.y || box.w !== it.w || box.h !== it.h ? Object.assign({}, it, { w: box.w, h: box.h }) : it;
        var r1 = R.imageRect(inIt);
        if (ax.flh || ax.flv) {
          g.translate(box.w / 2, box.h / 2);
          g.scale(ax.flh ? -1 : 1, ax.flv ? -1 : 1);
          g.translate(-box.w / 2, -box.h / 2);
        }
        g.drawImage(src, r1.x, r1.y, r1.w, r1.h);
        g.restore();
      });
    } else {
    ctx.save();
    if (ax.shp) ctx.clip(itemShape(it));
    else { ctx.beginPath(); ctx.rect(0, 0, it.w, it.h); ctx.clip(); }
    if (src) {
      var r = R.imageRect(it);
      if (ax.flh || ax.flv) {
        ctx.translate(it.w / 2, it.h / 2);
        ctx.scale(ax.flh ? -1 : 1, ax.flv ? -1 : 1);
        ctx.translate(-it.w / 2, -it.h / 2);
      }
      ctx.drawImage(src, r.x, r.y, r.w, r.h);
    } else if (!opts.clean) {
      ctx.fillStyle = "rgba(128,128,128,0.25)";
      ctx.fillRect(0, 0, it.w, it.h);
      var p = iconPaths("photo");
      if (p) {
        var s = Math.min(it.w, it.h) / 24 * 0.4;
        ctx.translate(it.w / 2 - 12 * s, it.h / 2 - 12 * s);
        ctx.scale(s, s);
        ctx.strokeStyle = "rgba(128,128,128,0.9)";
        ctx.lineWidth = 1.5; ctx.lineCap = "round"; ctx.lineJoin = "round";
        p.forEach(function (q) { ctx.stroke(q); });
      }
    }
    ctx.restore();
    }
    // editing: a play badge marks a video element or a moving GIF
    if (moving && !opts.clean && !(opts.media && opts.media(it))) {
      var r0 = Math.max(6, Math.min(it.w, it.h) * 0.09), bx = r0 * 1.4, by = it.h - r0 * 1.4;
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath(); ctx.arc(bx, by, r0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.moveTo(bx - r0 * 0.35, by - r0 * 0.5); ctx.lineTo(bx + r0 * 0.55, by); ctx.lineTo(bx - r0 * 0.35, by + r0 * 0.5); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // ---------- Text ----------
  function scaleOf(ctx) {
    var m = ctx.getTransform();
    return Math.sqrt(m.a * m.a + m.b * m.b) || 1;
  }
  // Device-space vector of a local offset (shadows ignore the CTM).
  function devOffset(ctx, dx, dy) {
    var m = ctx.getTransform();
    return { x: m.a * dx + m.c * dy, y: m.b * dx + m.d * dy };
  }

  function eachRun(lay, fn) {
    lay.lines.forEach(function (ln) { ln.runs.forEach(function (r) { if (r.t) fn(r, ln); }); });
  }
  function paintRun(ctx, r, mode, dx, dy) {
    ctx.font = r.size + "px " + T.cssStack(r.key);
    var draw = mode === "stroke" ? ctx.strokeText.bind(ctx) : ctx.fillText.bind(ctx);
    if (r.track || r.kern) {
      // letter by letter: tracking and pair kerning as layout measured them
      // (one piece per drawn character: an emoji stays whole, EMOJI-W)
      var x = r.x, prev = "", cs = T.clusters(r.t);
      for (var i = 0; i < cs.length; i++) {
        var ch = cs[i];
        if (r.kern && prev) x += T.kernPair(r.key, prev, ch, r.size);
        draw(ch, x + dx, r.y + dy);
        x += T.measure(r.key, ch, r.size, r.track);
        prev = ch;
      }
    } else draw(r.t, r.x + dx, r.y + dy);
    if (r.u && mode === "fill") ctx.fillRect(r.x + dx, r.y + dy + r.size * 0.12, r.w, Math.max(0.3, r.size * 0.05));
  }
  function paintCurve(ctx, cl, it, mode, dx, dy) {
    ctx.font = cl.size + "px " + T.cssStack(cl.key);
    cl.glyphs.forEach(function (g) {
      ctx.save();
      ctx.translate(it.w / 2 + g.x + dx, it.h / 2 + g.y + dy);
      ctx.rotate(g.rot);
      if (mode === "stroke") ctx.strokeText(g.ch, -g.w / 2, 0);
      else ctx.fillText(g.ch, -g.w / 2, 0);
      ctx.restore();
    });
  }

  // The first n characters of a laid-out text, in place (typewriter):
  // the full text keeps its line breaks and alignment.
  function firstChars(lay, n) {
    if (lay.curve) {
      var c = {};
      Object.keys(lay.curve).forEach(function (k) { c[k] = lay.curve[k]; });
      c.glyphs = lay.curve.glyphs.slice(0, n);
      return { curve: c };
    }
    var left = n;
    return {
      lines: lay.lines.map(function (ln) {
        var o = {};
        Object.keys(ln).forEach(function (k) { o[k] = ln[k]; });
        o.runs = ln.runs.map(function (r) {
          var ch = Array.from(r.t || ""), q = {};
          Object.keys(r).forEach(function (k) { q[k] = r[k]; });
          q.t = ch.slice(0, Math.max(0, left)).join("");
          if (q.t.length < r.t.length) q.w = T.measure(r.key, q.t, r.size, r.track || 0);
          left -= ch.length;
          return q;
        });
        return o;
      })
    };
  }

  // opts.passFilter(pass) → false leaves that paint pass out (the
  // PDF draws the blurred passes as a picture, the rest as text).
  function drawText(ctx, it, opts) {
    var ax = it.ax || {};
    var lay = textLines(it);
    if (it.tw !== undefined) lay = firstChars(lay, it.tw);
    var fill = ax.fc || "#000000";
    var passes = FX.textPasses(ax.tfx, ax.size || AX.TEXT_DEF.size, fill);
    var key = AX.fontKeyOf(ax, it), size = ax.size || AX.TEXT_DEF.size;
    var asc = T.ascent(key, size), desc = T.descent(key, size);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    try { ctx.fontKerning = "none"; } catch (e) {}
    var k = scaleOf(ctx);
    passes.forEach(function (p) {
      if (opts && opts.passFilter && !opts.passFilter(p)) return;
      ctx.save();
      ctx.globalAlpha *= p.alpha;
      ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
      if (p.mode === "box") {
        if (lay.curve) { ctx.restore(); return; }
        lay.lines.forEach(function (ln) {
          var x0 = Infinity, x1 = -Infinity;
          ln.runs.forEach(function (r) { if (r.t && r.t.trim()) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); } });
          if (x0 === Infinity) return;
          R.roundRectPath(ctx, x0 - p.pad, ln.y - asc - p.pad * 0.6, x1 - x0 + 2 * p.pad, asc + desc + p.pad * 1.2, p.radius);
          ctx.fill();
        });
        ctx.restore();
        return;
      }
      var dx = p.dx, dy = p.dy;
      if (p.blur > 0) {
        var o = devOffset(ctx, dx, dy);
        ctx.shadowColor = p.color;
        ctx.shadowBlur = p.blur * k;
        ctx.shadowOffsetX = o.x; ctx.shadowOffsetY = o.y;
        dx = 0; dy = 0;
      }
      if (p.mode === "stroke") { ctx.lineWidth = p.width; ctx.lineJoin = "round"; ctx.miterLimit = 2; }
      if (lay.curve) paintCurve(ctx, lay.curve, it, p.mode, dx, dy);
      else eachRun(lay, function (r) {
        var c = AX.runColor(p, fill, r);
        if (c === p.color) { paintRun(ctx, r, p.mode, dx, dy); return; }
        ctx.save(); ctx.fillStyle = c; ctx.strokeStyle = c;
        paintRun(ctx, r, p.mode, dx, dy);
        ctx.restore();
      });
      ctx.restore();
    });
  }

  // ---------- Lines ----------
  function head(ctx, x, y, ang, kind, sw) {
    var s = Math.max(6, sw * 3.2);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    if (kind === "dot") ctx.arc(0, 0, s / 2.2, 0, Math.PI * 2);
    else { ctx.moveTo(0, 0); ctx.lineTo(-s, -s / 1.6); ctx.lineTo(-s, s / 1.6); ctx.closePath(); }
    ctx.fill();
    ctx.restore();
  }
  function drawLine(ctx, it) {
    var ax = it.ax || {}, sw = it.sw || 1;
    ctx.strokeStyle = ax.sc || "#000000"; ctx.fillStyle = ax.sc || "#000000";
    ctx.lineWidth = sw; ctx.lineCap = "round";
    ctx.setLineDash(it.dash ? [sw * 3, sw * 2] : []);
    var ang = Math.atan2(it.h, it.w), len = Math.sqrt(it.w * it.w + it.h * it.h);
    var cut = Math.max(6, sw * 3.2) * 0.7;
    var x0 = 0, y0 = 0, x1 = it.w, y1 = it.h;
    if (ax.as === "arrow" && len > cut) { x0 += Math.cos(ang) * cut; y0 += Math.sin(ang) * cut; }
    if (ax.ae === "arrow" && len > cut) { x1 -= Math.cos(ang) * cut; y1 -= Math.sin(ang) * cut; }
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    if (ax.as) head(ctx, 0, 0, ang + Math.PI, ax.as, sw);
    if (ax.ae) head(ctx, it.w, it.h, ang, ax.ae, sw);
  }

  // ---------- Tables + charts ----------
  // A table: cell fills, cell texts (one shrink factor, ax.js
  // tableLayout), then the lines on top.
  function drawTable(ctx, it) {
    var ax = it.ax, OB = AX.OB, L = AX.tableLayout(it);
    L.cells.forEach(function (c) {
      if (c.fill) { ctx.fillStyle = c.fill; ctx.fillRect(c.x, c.y, c.w, c.h); }
    });
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    try { ctx.fontKerning = "none"; } catch (e) {}
    L.cells.forEach(function (c) {
      if (!c.lines.length) return;
      ctx.fillStyle = c.ink;
      c.lines.forEach(function (ln) { ln.runs.forEach(function (r) { if (r.t) paintRun(ctx, r, "fill", c.tx, c.ty); }); });
    });
    if (it.sw > 0) {
      ctx.strokeStyle = ax.sc || OB.RULE; ctx.lineWidth = it.sw; ctx.lineCap = "square";
      ctx.setLineDash(it.dash ? [it.sw * 3, it.sw * 2] : []);
      ctx.beginPath();
      OB.tableRules(it).forEach(function (l) { ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); });
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // A chart: its picture from the Spreadsheet's chart engine
  // (objui.js keeps them, drawn at the resolution asked for). Until
  // it is ready the editor shows a placeholder; exports wait for it.
  function drawChart(ctx, doc, it, opts) {
    var pic = AT.charts ? AT.charts.picture(doc, it, scaleOf(ctx)) : null;
    if (pic) { ctx.drawImage(pic, 0, 0, it.w, it.h); return; }
    if (opts.clean) return;
    ctx.fillStyle = "rgba(128,128,128,0.15)";
    ctx.fillRect(0, 0, it.w, it.h);
    var bw = it.w / 7, gap = bw / 2, x = (it.w - (3 * bw + 2 * gap)) / 2;
    ctx.fillStyle = "rgba(128,128,128,0.45)";
    [0.45, 0.75, 0.6].forEach(function (f, i) { ctx.fillRect(x + i * (bw + gap), it.h * (0.85 - 0.7 * f), bw, it.h * 0.7 * f); });
  }

  // ---------- One item ----------
  // opts: { maxSide (photo work size, 0 = full), clean (no
  // placeholders: exports, thumbnails), media (it → playing <video>
  // or null: video elements while playing / filming) }
  // An element of a kind this copy of orOS does not know (`axu`, kept
  // for a newer copy): a grey placeholder in the editor only, never
  // in thumbnails or exports.
  function drawUnknown(ctx, it) {
    ctx.save();
    ctx.translate(it.x + it.w / 2, it.y + it.h / 2);
    if (it.rot) ctx.rotate(rad(it.rot));
    ctx.translate(-it.w / 2, -it.h / 2);
    ctx.fillStyle = "rgba(235,235,235,0.85)";
    ctx.fillRect(0, 0, it.w, it.h);
    ctx.strokeStyle = "rgba(96,96,96,0.8)";
    ctx.lineWidth = Math.max(1, Math.min(it.w, it.h) / 100);
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(0, 0, it.w, it.h);
    var fs = Math.max(8, Math.min(28, it.h / 4, it.w / 10));
    ctx.fillStyle = "#333";
    ctx.font = fs + "px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(AT.t("unk.item"), it.w / 2, it.h / 2, it.w - 4);
    ctx.restore();
  }

  function drawItem(ctx, doc, it, opts) {
    var ax = it.ax;
    if (!ax) {
      if (it.axu && !it.hide && opts && opts.unknown) drawUnknown(ctx, it);
      return;
    }
    if (it.hide) return;
    opts = opts || {};
    ctx.save();
    ctx.globalAlpha = (it.op === undefined ? 100 : it.op) / 100;
    if (it.t === "line") {
      ctx.translate(it.x, it.y);
      drawLine(ctx, it);
      ctx.restore();
      return;
    }
    var cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    ctx.translate(cx, cy);
    if (it.rot) ctx.rotate(rad(it.rot));
    ctx.translate(-it.w / 2, -it.h / 2);
    if (ax.k === "shape") {
      var path = itemShape(it);
      if (ax.g) { ctx.fillStyle = gradient(ctx, it, ax.g); ctx.fill(path); }
      else if (ax.fc) { ctx.fillStyle = ax.fc; ctx.fill(path); }
      if (ax.sc && it.sw > 0) {
        ctx.strokeStyle = ax.sc; ctx.lineWidth = it.sw; ctx.lineJoin = "round";
        ctx.setLineDash(it.dash ? [it.sw * 3, it.sw * 2] : []);
        ctx.stroke(path);
      }
    } else if (ax.k === "photo") drawPhoto(ctx, it, opts);
    else if (ax.k === "icon") {
      var own = AX.iconOwn(it);                    // a pack icon (wave PK-1): its own outlines
      var ps = own ? ownPaths(own) : iconPaths(ax.ico), vb = own ? own.v : 24;
      var s = Math.min(it.w, it.h) / vb;
      ctx.translate((it.w - vb * s) / 2, (it.h - vb * s) / 2);
      ctx.scale(s, s);
      if (own && own.f) {                         // a filled icon: one colour, no outline
        ctx.fillStyle = ax.sc || "#000000";
        ps.forEach(function (p) { ctx.fill(p); });
      } else {
        ctx.strokeStyle = ax.sc || "#000000";
        ctx.lineWidth = (it.sw > 0 ? it.sw : 2) * vb / 24;
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        if (ax.fc) { ctx.fillStyle = ax.fc; }
        if (ps) ps.forEach(function (p) { if (ax.fc) ctx.fill(p); ctx.stroke(p); });
        else { ctx.strokeRect(2, 2, 20, 20); }
      }
    } else if (ax.k === "text") drawText(ctx, it, opts);
    else if (ax.k === "table") drawTable(ctx, it);
    else if (ax.k === "chart") drawChart(ctx, doc, it, opts);
    ctx.restore();
  }

  function itemsOf(doc, pg) {
    return doc.items.filter(function (it) { return it.pg === pg && it.ax; }).sort(M.byZ);
  }

  // opts.time (seconds since the page appeared): entrance
  // animations (anim.js) for the preview and the video / GIF export.
  // Without it every element is drawn as it ends up.
  // opts.morph { from: page id, p: 0..1 } (wave C2): the page morphing
  // in from page `from` (morph.js); its entrances wait (time < 0).
  function drawPage(ctx, doc, page, opts) {
    var Mo = window.AtelierMorph;
    if (opts && opts.morph && opts.morph.p < 1 && Mo) {
      Mo.frame(doc, opts.morph.from, page.id, opts.morph.p).forEach(function (it) {
        if (!(opts.skip && opts.skip[it.id])) drawItem(ctx, doc, it, opts);
      });
      return;
    }
    var list = opts && opts.unknown
      ? doc.items.filter(function (it) { return it.pg === page.id && (it.ax || it.axu); }).sort(M.byZ)
      : itemsOf(doc, page.id);
    var Anim = window.AtelierAnim;
    var live = opts && opts.time !== undefined && Anim;
    var pc = live && Anim.pageCtx ? Anim.pageCtx(doc, page.id) : null;
    var sc = live ? Anim.schedule(list, pc && pc.pan) : null;
    list.forEach(function (it) {
      if (opts && opts.skip && opts.skip[it.id]) return;
      if (opts && opts.clean && it.ax && it.ax.tg) return;   // template guides: editor only
      var st = sc && sc[it.id] !== undefined ? Anim.stateAt(it, sc[it.id], opts.time, doc.setup.h, pc) : null;
      if (st) drawAnimated(ctx, doc, it, st, opts);
      else drawItem(ctx, doc, it, opts);
    });
  }
  // the element's corners on the page
  function cornersOf(it) {
    var cx0 = it.x + it.w / 2, cy0 = it.y + it.h / 2, r0 = rad(it.rot || 0), xs = [], ys = [];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q) {
      var px = q[0] * it.w / 2, py = q[1] * it.h / 2;
      xs.push(cx0 + px * Math.cos(r0) - py * Math.sin(r0));
      ys.push(cy0 + px * Math.sin(r0) + py * Math.cos(r0));
    });
    return { xs: xs, ys: ys };
  }
  // st: a look from AtelierAnim.stateAt (anim.js): a, dx, dy, s, sx,
  // rot, blur, clip + cd, box, chars
  function drawAnimated(ctx, doc, it, st, opts) {
    if (st.a !== undefined && st.a <= 0.005) return;
    var c = it;
    if (st.a !== undefined || st.chars !== undefined) {
      c = {};
      Object.keys(it).forEach(function (k) { c[k] = it[k]; });
      if (st.a !== undefined) c.op = (it.op === undefined ? 100 : it.op) * st.a;
      if (st.chars !== undefined) c.tw = st.chars;     // drawn copy only, never stored
    }
    if (c.op !== undefined && c.op <= 0.5) return;
    ctx.save();
    var cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    if (st.box) {
      // the effect stays inside the element's own box
      ctx.translate(cx, cy); ctx.rotate(rad(it.rot || 0));
      ctx.beginPath(); ctx.rect(-it.w / 2, -it.h / 2, it.w, it.h); ctx.clip();
      ctx.rotate(-rad(it.rot || 0)); ctx.translate(-cx, -cy);
    }
    if (st.clip !== undefined) {
      // a reveal across the element's on-page bounds, from st.cd
      var q = cornersOf(it), pad = Math.max(it.sw || 0, 4) * 4;
      var x0 = Math.min.apply(null, q.xs) - pad, x1 = Math.max.apply(null, q.xs) + pad;
      var y0 = Math.min.apply(null, q.ys) - pad, y1 = Math.max.apply(null, q.ys) + pad;
      var W = x1 - x0, H = y1 - y0, k = Math.max(0, Math.min(1, st.clip)), d = st.cd || "l";
      ctx.beginPath();
      if (d === "r") ctx.rect(x1 - W * k, y0, W * k, H);
      else if (d === "u") ctx.rect(x0, y0, W, H * k);
      else if (d === "d") ctx.rect(x0, y1 - H * k, W, H * k);
      else ctx.rect(x0, y0, W * k, H);
      ctx.clip();
    }
    if (st.dx || st.dy) ctx.translate(st.dx || 0, st.dy || 0);
    var s = st.s === undefined ? 1 : st.s, sx = st.sx === undefined ? 1 : st.sx;
    if (s !== 1 || sx !== 1 || st.rot) {
      ctx.translate(cx, cy);
      if (st.rot) ctx.rotate(rad(st.rot));
      if (s !== 1 || sx !== 1) ctx.scale(s * sx, s);
      ctx.translate(-cx, -cy);
    }
    if (st.blur > 0.3 && "filter" in ctx) {
      var m = ctx.getTransform ? ctx.getTransform() : null, zs = m ? Math.sqrt(m.a * m.a + m.b * m.b) : 1;
      ctx.filter = "blur(" + Math.round(st.blur * zs * 10) / 10 + "px)";
    }
    drawItem(ctx, doc, c, opts);
    ctx.restore();
  }

  // A page on a fresh canvas. scale = px per pt.
  // opts: canvas, background, time, media, maxSide, skip, morph (drawPage)
  function renderPage(doc, page, scale, opts) {
    opts = opts || {};
    var s = doc.setup;
    var cv = opts.canvas || document.createElement("canvas");
    cv.width = Math.max(1, Math.round(s.w * scale));
    cv.height = Math.max(1, Math.round(s.h * scale));
    var ctx = cv.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (opts.background) { ctx.fillStyle = opts.background; ctx.fillRect(0, 0, cv.width, cv.height); }
    else ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.beginPath(); ctx.rect(0, 0, s.w, s.h); ctx.clip();
    drawPage(ctx, doc, page, { maxSide: opts.maxSide || 0, clean: true, time: opts.time, skip: opts.skip, media: opts.media, morph: opts.morph });
    return cv;
  }

  // Fonts a design uses (loaded before drawing / export); its own
  // font files are registered first.
  function fontKeys(doc) {
    var keys = { "sans-r": 1 };
    AX.useDocFonts(doc);
    function add(k) {
      var m = k.split("-");
      keys[k] = 1;
      if (AX.isExtraFont(m[0])) keys["sans-" + m[1]] = 1;     // what it falls back to
      else if (AX.isOwnFont(m[0])) keys[T.fallbackKey(k)] = 1;
    }
    doc.items.forEach(function (it) {
      if (!it.ax) return;
      if (it.ax.k === "text") {
        add(AX.fontKeyOf(it.ax, it));
        if (AX.runsOf(it)) AX.textLayout(it).lines.forEach(function (ln) { ln.runs.forEach(function (r) { if (r.key) add(r.key); }); });
      }
      else if (it.ax.k === "table") { add(AX.fontKeyOf({ font: it.ax.font })); add(AX.fontKeyOf({ font: it.ax.font, b: 1 })); }
    });
    return Object.keys(keys);
  }

  AT.draw = {
    drawItem: drawItem, drawPage: drawPage, renderPage: renderPage, itemShape: itemShape,
    iconPaths: iconPaths, textLines: textLines, fontKeys: fontKeys, lookOf: lookOf, paintRun: paintRun,
    photoSource: photoSource, itemsOf: itemsOf,
    clearCaches: function () { photoCache.clear(); }
  };
})();
