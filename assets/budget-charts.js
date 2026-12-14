/* vgBudgetCharts - DOM-free SVG string charts for the budget planner demo.
   Defines exactly one global: window.vgBudgetCharts, with four builders that return SVG markup:
     allocationBar({currency,total,segments})      stacked bar; % (and the amount when it fits) printed inside wide segments (viewBox 0 0 100 18)
     monthlyTrend({currency,months,current})       4-series monthly trend + grid/labels (viewBox 0 0 100 40)
     categoryRings({currency,items})               up to 8 donut rings, % of budget used, full category name under each ring (viewBox 0 0 100 30)
     waterfall({currency,total,deductions})        stepped income -> left over, full deduction name under each column (viewBox 0 0 100 40)
   Plain numbers/strings in, strings out: no DOM, no localStorage, no fetch, no framework, no CDN.
   ES5 syntax only (var + function expressions). Every caller-supplied label is escaped.
   Colours reference the app's CSS custom properties with literal fallbacks; every class emitted is vgbc-. */
(function (root) {
  "use strict";

  var C = {
    pos: "var(--vgb-pos,#3fe0a0)", neg: "var(--vgb-neg,#ff5d5d)", gold: "var(--vgb-gold,#ffb347)",
    cyan: "var(--cyan,#00d9ff)", violet: "var(--violet,#8b5cf6)", dim: "var(--vgb-dim,#7d90a8)",
    ink: "var(--vgb-ink,#07101c)"                      /* text drawn on top of a filled bar */
  };
  /* kinds per spec (bill|savings|goal|left) plus the app's own words: "fixed" (recurring bills) and "short" (shortfall) */
  var KIND = { bill: C.neg, fixed: C.neg, short: C.neg, savings: C.gold, goal: C.violet, left: C.pos, income: C.pos, spent: C.cyan };
  var MONO = "'JetBrains Mono',monospace";

  /* ---------- helpers ---------- */
  function num(v, d) { var x = Number(v); if (isFinite(x)) return x; var f = Number(d); return isFinite(f) ? f : 0; }
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function r2(v) { var s = String(Math.round(num(v) * 100) / 100); return s === "-0" ? "0" : s; }
  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function cur(o) { return o && o.currency !== undefined && o.currency !== null ? String(o.currency) : "$"; }
  function raw(o, v) {
    var x = num(v), p = Math.abs(x).toFixed(2).split(".");
    return (x < 0 ? "-" : "") + cur(o) + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + p[1];
  }
  function money(o, v) { return esc(raw(o, v)); }                     /* returns markup-safe text */
  function axis(o, v) {                                              /* short tick form: $1.2k */
    var x = num(v), a = Math.abs(x), s;
    if (a >= 10000) s = (x / 1000).toFixed(0) + "k";
    else if (a >= 1000) s = (x / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    else s = String(Math.round(x));
    return esc(cur(o) + s);
  }
  function label(v) { return String(v === undefined || v === null ? "" : v); }
  function clip(s, max) { s = label(s); if (max < 3) return ""; return s.length <= max ? s : s.slice(0, max - 3) + "..."; }
  function tip(s) { return "<title>" + s + "</title>"; }
  function st(color, extra) { return ' style="fill:' + color + ";" + (extra || "") + '"'; }
  function ln(color, w, extra) { return ' style="fill:none;stroke:' + color + ";stroke-width:" + r2(w) + ";" + (extra || "") + '"'; }
  function txt(x, y, s, color, size, anchor, extra) {
    return '<text class="vgbc-txt" x="' + r2(x) + '" y="' + r2(y) + '" font-family="' + MONO +
      '" font-size="' + r2(size) + '" text-anchor="' + (anchor || "middle") + '"' + st(color, extra) + ">" + s + "</text>";
  }
  function open(w, h, aria, fixed) {
    var s = '<svg class="vgbc" viewBox="0 0 ' + w + " " + h + '" width="100%"';
    if (fixed) s += ' height="' + h + '" preserveAspectRatio="none"';   /* bar stretches; others keep aspect */
    return s + ' role="img" aria-label="' + esc(aria) + '">';
  }
  function pctOf(v, base) { return base > 0 ? clamp(Math.round((v / base) * 100), 0, 999) : 0; }

  /* ---------- text fitting (labels are sized, never chopped to a character count) ----------
     The viewBox is 100 units wide and the panel scales it (1 unit ~= 9.5px on a desktop panel,
     ~= 3.7px at 390px), so "legible" means a font size of about 2 units or more. fitLabel()
     returns the biggest size that fits: one line when that is comfortable, otherwise the same
     words wrapped at a word boundary onto a second line, and only then letters dropped from the
     longest word. No ellipsis is ever emitted; the full name always stays in <title>/aria-label. */
  var CHAR_W = 0.62;          /* monospace advance as a fraction of font size (measured: 0.59) */
  var FS_MAX = 3.2, FS_MIN = 2.0, FS_COMFORT = 2.8;   /* 3.2 = 30px on a desktop panel, 2.0 = 19px */
  var LONG_LABEL = 10;        /* longer than this, a word-boundary wrap is preferred over one cramped line */
  var ASCENT = 1.0, DESCENT = 0.34, LINE_GAP = 1.15;  /* JetBrains Mono em metrics, measured */
  var BAR_FS_MIN = 2.0, BAR_FS_MAX = 3.4;              /* on-bar text: uniform size, shrunk only if it will not fit */

  function textW(s, fs) { return String(s).length * fs * CHAR_W; }
  function widest(lines) { var m = 0, i; for (i = 0; i < lines.length; i++) if (lines[i].length > m) m = lines[i].length; return m; }
  function words(text) { return label(text).replace(/\s+/g, " ").replace(/^ | $/g, "").split(" "); }
  function blockH(lines, fs) { return ((lines.length - 1) * LINE_GAP + ASCENT + DESCENT) * fs; } /* glyph top -> descender */

  /* every way of splitting the words over two lines, the one whose widest line is the shortest */
  function wrapPair(ws) {
    var best = null, i, a, b, w;
    for (i = 1; i < ws.length; i++) {
      a = ws.slice(0, i).join(" "); b = ws.slice(i).join(" ");
      w = a.length > b.length ? a.length : b.length;
      if (!best || w < best.w) best = { lines: [a, b], w: w };
    }
    return best;
  }
  /* one long word: balanced break with a hyphen, so the name stays complete */
  function splitWord(word) {
    var k = Math.ceil((word.length + 1) / 2);
    return { lines: [word.slice(0, k) + "-", word.slice(k)], w: Math.max(k + 1, word.length - k) };
  }
  /* avail = horizontal room in viewBox units, fsCap = ceiling from the vertical room available */
  function fitLabel(text, avail, fsCap) {
    var ws = words(text), cap = Math.min(FS_MAX, num(fsCap, FS_MAX)), full = ws.join(" "), i;
    if (!full.length) return { lines: [], fs: cap };
    var fs1 = avail / (full.length * CHAR_W);
    if (fs1 >= FS_COMFORT) return { lines: [full], fs: clamp(fs1, FS_MIN, cap) };   /* one line reads well: keep it */
    var pair = wrapPair(ws), fs2 = pair ? avail / (pair.w * CHAR_W) : 0;
    if (pair && ((fs2 >= FS_COMFORT && fs2 > fs1 && full.length > LONG_LABEL) || (fs1 < FS_MIN && fs2 >= FS_MIN))) {
      return { lines: pair.lines, fs: clamp(fs2, FS_MIN, cap) };                     /* wrap at the word boundary */
    }
    if (fs1 >= FS_MIN) return { lines: [full], fs: clamp(fs1, FS_MIN, cap) };       /* one line is still legible */
    if (ws.length === 1) {
      var sp = splitWord(full), fs3 = avail / (sp.w * CHAR_W);
      if (fs3 >= FS_MIN) return { lines: sp.lines, fs: clamp(fs3, FS_MIN, cap) };
    }
    /* too crowded for whole words at a legible size: shorten the longest word, keep >= 4 letters */
    var out = pair && fs2 > fs1 ? pair.lines.slice() : [full];
    var maxChars = Math.max(1, Math.floor(avail / (FS_MIN * CHAR_W))), guard = 0;
    while (widest(out) > maxChars && guard < 300) {
      guard++;
      var idx = 0;
      for (i = 1; i < out.length; i++) if (out[i].length > out[idx].length) idx = i;
      if (out[idx].length <= 4) break;
      out[idx] = out[idx].slice(0, out[idx].length - 1);
    }
    return { lines: out, fs: FS_MIN };
  }
  /* labels drawn below a chart: one shared first baseline, block bottom never past bottomLimit */
  function labelBase(fits, bottomLimit) {
    var base = bottomLimit, i, room;
    for (i = 0; i < fits.length; i++) {
      if (!fits[i].lines.length) continue;
      room = (DESCENT + (fits[i].lines.length - 1) * LINE_GAP) * fits[i].fs;
      if (bottomLimit - room < base) base = bottomLimit - room;
    }
    return base;
  }
  function glyphTop(base, fs) { return base - ASCENT * fs; }

  /* ---------- 1) allocation bar ---------- */
  function allocationBar(o) {
    var segs = (o && o.segments) || [], items = [], sum = 0, i, s, v;
    for (i = 0; i < segs.length; i++) {
      s = segs[i] || {}; v = num(s.value);
      if (v <= 0) continue;                                          /* zero-value segments are skipped */
      items.push({ label: label(s.label), value: v, kind: KIND[s.kind] ? s.kind : "left" });
      sum += v;
    }
    var total = num(o && o.total), scale = total > sum ? total : sum, top = null;   /* never drop a segment: a short
        plan makes the parts add up to more than the income, so the bar scales to the parts */
    for (i = 0; i < items.length; i++) if (!top || items[i].value > top.value) top = items[i];
    var aria = top
      ? "Allocation of " + money(o, total > 0 ? total : sum) + (sum > total && total > 0
          ? " into parts totalling " + money(o, sum) + ", " + money(o, sum - total) + " more than is available" : "") +
        " across " + items.length + " parts. Largest: " + top.label +
        " " + raw(o, top.value) + " (" + pctOf(top.value, scale) + "%)."
      : "Allocation bar: nothing allocated yet";
    var b = [open(100, 18, aria, true),
      '<rect class="vgbc-track" x="0" y="3" width="100" height="12" rx="1.5"' + st(C.dim, "opacity:.14") + "></rect>"];
    var x = 0;
    for (i = 0; i < items.length; i++) {
      var w = scale > 0 ? clamp((items[i].value / scale) * 100, 0, 100 - x) : 0;
      if (w <= 0) continue;
      var pct = pctOf(items[i].value, scale), lab = esc(items[i].label);
      b.push('<rect class="vgbc-bar vgbc-bar-' + items[i].kind + '" x="' + r2(x) + '" y="3" width="' + r2(w) +
        '" height="12"' + st(KIND[items[i].kind]) + ">" + tip(lab + " " + money(o, items[i].value)) + "</rect>");
      /* self-describing bar: percentage (plus the amount when it also fits) inside any segment wide
         enough to hold it. Under 8% of the total nothing is drawn on the bar - the legend, the
         aria-label and the <title> tooltip carry those segments instead. */
      if (w >= 8) {
        var pctS = pct + "%", fs = Math.min(BAR_FS_MAX, (w - 2) / (pctS.length * CHAR_W));
        if (fs >= BAR_FS_MIN) {
          var amtS = raw(o, items[i].value), text = pctS;
          if (textW(pctS + "  " + amtS, fs) <= w - 2) text = pctS + "  " + amtS;   /* room for the amount too */
          b.push(txt(x + w / 2, 9 + fs * 0.36, esc(text), C.ink, fs, "middle", "font-weight:600"));
        }
      }
      x += w;
    }
    b.push("</svg>");
    return b.join("");
  }

  /* ---------- 2) monthly trend ---------- */
  var MONTH_MAX = 24;
  var SERIES = [["income", C.pos], ["bills", C.neg], ["spent", C.cyan], ["savings", C.gold]];
  function monthlyTrend(o) {
    var months = ((o && o.months) || []).slice(0, MONTH_MAX), n = months.length;
    var current = o && o.current ? label(o.current) : "";
    var X0 = 7, X1 = 99, TOP = 5, LABY = 36.5, BASE = 32;
    var plotW = X1 - X0, plotH = BASE - TOP, slot = n > 0 ? plotW / n : plotW;
    var hi = 0, peak = "", i, j, m, val;
    for (i = 0; i < n; i++) {
      m = months[i] || {};
      for (j = 0; j < SERIES.length; j++) {
        val = num(m[SERIES[j][0]]);
        if (val > hi) { hi = val; peak = label(m.ym) + " " + SERIES[j][0]; }
      }
    }
    var scale = hi > 0 ? hi : 1;                                    /* all-zero data -> flat baseline, no NaN */
    function px(k) { return X0 + slot * (k + 0.5); }
    function py(v) { return BASE - (clamp(num(v), 0, scale) / scale) * plotH; }
    var b = [open(100, 40, n
      ? "Monthly trend for " + n + " months. Peak value " + raw(o, hi) + " in " + (peak || "the series")
      : "Monthly trend: no months recorded yet", false)];
    for (i = 0; i <= 4; i++) {
      var gy = TOP + (plotH * i) / 4;
      b.push('<line class="vgbc-grid" x1="' + r2(X0 - 2) + '" x2="' + X1 + '" y1="' + r2(gy) + '" y2="' + r2(gy) + '"' +
        ln(C.dim, 0.3, "opacity:" + (i === 4 ? "0" : ".35")) + "></line>");
    }
    if (hi > 0) b.push(txt(X0 - 2, TOP - 1, axis(o, scale), C.dim, 2.4, "start"));
    b.push('<line class="vgbc-axis" x1="' + r2(X0 - 2) + '" x2="' + X1 + '" y1="' + BASE + '" y2="' + BASE + '"' +
      ln(C.cyan, 0.5, "opacity:.55") + "></line>");
    var curIdx = -1;
    for (i = 0; i < n; i++) if (current && label((months[i] || {}).ym) === current) { curIdx = i; break; }
    if (curIdx >= 0) {
      b.push('<rect class="vgbc-now" x="' + r2(X0 + slot * curIdx) + '" y="' + TOP + '" width="' + r2(slot) +
        '" height="' + plotH + '"' + st(C.cyan, "opacity:.1") + "></rect>");
    }
    for (j = 0; j < SERIES.length; j++) {
      var key = SERIES[j][0], color = SERIES[j][1], pts = [];
      for (i = 0; i < n; i++) pts.push(r2(px(i)) + "," + r2(py((months[i] || {})[key])));
      if (n === 1) {
        b.push('<circle class="vgbc-dot vgbc-dot-' + key + '" cx="' + pts[0].split(",")[0] + '" cy="' +
          pts[0].split(",")[1] + '" r="1.4"' + st(color) + ">" + tip(esc(key)) + "</circle>");
      } else if (n > 1) {
        b.push('<polyline class="vgbc-line vgbc-line-' + key + '" points="' + pts.join(" ") + '"' +
          ln(color, 0.9, "stroke-linejoin:round") + ">" + tip(esc(key)) + "</polyline>");
      }
    }
    /* label every 3rd month (current month first), never two labels closer than one label's width */
    var minSteps = Math.max(1, Math.ceil(8 / slot)), picked = [], okLabel;
    if (curIdx >= 0) picked.push(curIdx);
    for (i = 0; i < n; i += 3) {
      okLabel = true;
      for (j = 0; j < picked.length; j++) if (Math.abs(i - picked[j]) < minSteps) { okLabel = false; break; }
      if (okLabel) picked.push(i);
    }
    for (j = 0; j < picked.length; j++) {
      var k = picked[j], ym = label((months[k] || {}).ym);
      var lab = clip(ym.length === 7 ? ym.slice(5) + "/" + ym.slice(2, 4) : ym, 6);
      /* nudge only the draw position so a month label is never clipped by the panel edge */
      var cx = clamp(px(k), 0.6 + textW(lab, 2.4) / 2, 99.4 - textW(lab, 2.4) / 2);
      b.push(txt(cx, LABY, esc(lab), k === curIdx ? C.cyan : C.dim, 2.4, "middle"));
    }
    b.push("</svg>");
    return b.join("");
  }

  /* ---------- 3) category rings ---------- */
  var RING_MAX = 8;
  var RING_TOP = 0.6, RING_BOTTOM = 29.7, RING_H = 30;             /* keep clear of the viewBox edges */
  function ringPct(budget, spent) { return budget > 0 ? clamp((spent / budget) * 100, 0, 999) : 0; }
  function ringColor(p, budget) {
    if (budget <= 0) return C.dim;                                   /* no budget -> empty ring, 0% */
    if (p >= 100) return C.neg;
    if (p >= 70) return C.gold;
    return C.pos;
  }
  function categoryRings(o) {
    var items = ((o && o.items) || []).slice(0, RING_MAX), n = items.length;
    var slot = n > 0 ? 100 / n : 100, i, worst = -1, worstLabel = "";
    var r = clamp(slot / 2 - 1, 3, 9), sw = clamp(r * 0.38, 1.1, 2.4);
    var half = r + sw / 2, edge = slot / 2 - 0.4;                   /* ring plus its stroke stays in its column */
    if (half > edge) { r = clamp(edge - sw / 2, 2.4, 9); sw = clamp(r * 0.38, 1.1, 2.4); half = r + sw / 2; }
    var circ = 2 * Math.PI * r;
    /* the labels decide the vertical layout: fit every name first, then place the rings above them */
    var rows = [], maxBlock = 0, it, fit, blk;
    for (i = 0; i < n; i++) {
      it = items[i] || {};
      fit = fitLabel(label(it.label), Math.max(1, slot - 0.8), FS_MAX);
      blk = fit.lines.length ? blockH(fit.lines, fit.fs) : 0;
      if (blk > maxBlock) maxBlock = blk;
      rows.push({ budget: num(it.budget), spent: num(it.spent), name: label(it.label), fit: fit });
    }
    var blockTop = n ? clamp((RING_H - (2 * half + 1 + maxBlock)) / 2, RING_TOP, RING_BOTTOM - maxBlock) : RING_TOP;
    var cy = blockTop + half, labTop = cy + half + 1;
    var b = [];
    for (i = 0; i < n; i++) {
      var p = ringPct(rows[i].budget, rows[i].spent), color = ringColor(p, rows[i].budget), cx = slot * (i + 0.5);
      if (p > worst) { worst = p; worstLabel = rows[i].name; }
      var g = ['<g class="vgbc-ring vgbc-ring-' + (p >= 100 ? "over" : p >= 70 ? "warn" : "ok") + '">',
        tip(esc(rows[i].name) + ": " + money(o, rows[i].spent) + " of " + money(o, rows[i].budget)),
        '<circle class="vgbc-ring-track" cx="' + r2(cx) + '" cy="' + r2(cy) + '" r="' + r2(r) + '"' + ln(C.dim, sw, "opacity:.28") + "></circle>"];
      if (p > 0 && rows[i].budget > 0) {
        g.push('<circle class="vgbc-ring-fill" cx="' + r2(cx) + '" cy="' + r2(cy) + '" r="' + r2(r) +
          '" stroke-dasharray="' + r2((clamp(p, 0, 100) / 100) * circ) + "," + r2(circ) +
          '" transform="rotate(-90 ' + r2(cx) + " " + r2(cy) + ')"' + ln(color, sw, "stroke-linecap:round") + "></circle>");
      }
      var fs = clamp(Math.min(r * 0.5, (2 * (r - sw / 2)) / (4 * CHAR_W)), 2.2, FS_MAX);   /* % stays inside the ring */
      g.push(txt(cx, cy + fs * 0.36, esc(Math.round(p) + "%"), color, fs));
      var lines = rows[i].fit.lines, lfs = rows[i].fit.fs, k;
      for (k = 0; k < lines.length; k++) {
        g.push(txt(cx, labTop + ASCENT * lfs + LINE_GAP * lfs * k, esc(lines[k]), C.dim, lfs));
      }
      b.push(g.join("") + "</g>");
    }
    return open(100, 30, n
      ? "Category rings for " + n + " categories. Highest usage: " + worstLabel + " at " + Math.round(worst) + "%"
      : "Category rings: no categories", false) + b.join("") + "</svg>";
  }

  /* ---------- 4) waterfall ---------- */
  var WF_MAX = 9;
  var WF_TOP = 4, WF_LAB_LIMIT = 39.4, WF_BAR_MAX = 35, WF_BAR_GAP = 1.7;
  function waterfall(o) {
    var total = num(o && o.total), inp = ((o && o.deductions) || []).slice(0, WF_MAX), ded = [], i, d, v;
    for (i = 0; i < inp.length; i++) {
      d = inp[i] || {}; v = num(d.value);
      if (v === 0) continue;
      ded.push({ label: label(d.label), value: v, kind: KIND[d.kind] ? d.kind : "bill" });
    }
    var levels = [total];                                            /* running balance after each deduction */
    for (i = 0; i < ded.length; i++) levels.push(levels[levels.length - 1] - ded[i].value);
    var leftover = levels[levels.length - 1], hi = 0, lo = 0;
    for (i = 0; i < levels.length; i++) { if (levels[i] > hi) hi = levels[i]; if (levels[i] < lo) lo = levels[i]; }
    var cols = ded.length + 2, slot = 100 / cols, bw = slot * 0.62;
    function bx(k) { return slot * k + (slot - bw) / 2; }
    var names = [], fits = [];                                     /* names first: they decide the bar height */
    for (i = 0; i < cols; i++) {
      names.push(i === 0 ? "income" : (i <= ded.length ? ded[i - 1].label : "left over"));
      fits.push(fitLabel(names[i], Math.max(1, slot - 1), FS_MAX));
    }
    var LABY = labelBase(fits, WF_LAB_LIMIT), maxFs = 0;
    for (i = 0; i < fits.length; i++) if (fits[i].fs > maxFs) maxFs = fits[i].fs;   /* tallest glyphs set the bar ceiling */
    var MAXB = clamp(Math.min(WF_BAR_MAX, glyphTop(LABY, maxFs) - WF_BAR_GAP), WF_TOP + 4, WF_BAR_MAX);
    var TOP = WF_TOP, span = (hi > 0 ? hi : 0) + (lo < 0 ? -lo : 0);
    var unit = span > 0 ? (MAXB - TOP) / span : 0;
    var BASE = span > 0 ? TOP + (hi > 0 ? hi : 0) * unit : 29;     /* all-zero data -> flat baseline */
    function yOf(x) { return BASE - num(x) * unit; }
    function bar(k, from, to, color, cls, lab, amount) {
      var y1 = yOf(from), y2 = yOf(to), top = Math.min(y1, y2), h = Math.abs(y1 - y2);
      if (h < 0.6) h = 0.6;                                        /* keep tiny and zero values visible */
      b.push('<rect class="vgbc-bar vgbc-bar-' + cls + '" x="' + r2(bx(k)) + '" y="' + r2(top) + '" width="' +
        r2(bw) + '" height="' + r2(h) + '" rx="0.6"' + st(color) + ">" + tip(esc(lab) + " " + money(o, amount)) + "</rect>");
      b.push(txt(bx(k) + bw / 2, Math.max(3, top - 1.3), axis(o, amount), color, 2.2));
      var lines = fits[k].lines, fs = fits[k].fs, j;
      for (j = 0; j < lines.length; j++) {
        b.push(txt(bx(k) + bw / 2, LABY + LINE_GAP * fs * j, esc(lines[j]), C.dim, fs));
      }
    }
    var b = [open(100, 40, "Waterfall from " + raw(o, total) + " income through " + ded.length +
      " deductions to " + raw(o, leftover) + (leftover < 0 ? " short" : " left over"), false),
      '<line class="vgbc-axis" x1="0" x2="100" y1="' + r2(BASE) + '" y2="' + r2(BASE) + '"' + ln(C.cyan, 0.5, "opacity:.55") + "></line>"];
    for (i = 0; i < ded.length + 1; i++) {                          /* dashed guides between steps */
      b.push('<line class="vgbc-guide" x1="' + r2(bx(i) + bw) + '" x2="' + r2(bx(i + 1)) + '" y1="' +
        r2(yOf(levels[i])) + '" y2="' + r2(yOf(levels[i])) + '"' + ln(C.dim, 0.4, "stroke-dasharray:1.6 1.6;opacity:.8") + "></line>");
    }
    bar(0, 0, total, total > 0 ? C.pos : C.dim, "income", "income", total);
    for (i = 0; i < ded.length; i++) {
      bar(i + 1, levels[i], levels[i + 1], KIND[ded[i].kind], ded[i].kind, ded[i].label, ded[i].value);
    }
    bar(cols - 1, 0, leftover, leftover >= 0 ? C.pos : C.neg, "left", "left over", leftover);
    b.push("</svg>");
    return b.join("");
  }

  /* ---------- 5) weekly plan vs actual ---------- */
  var WPA_MAX = 10;
  function weeklyPlanVsActual(o) {
    var items = ((o && o.items) || []).slice(0, WPA_MAX), n = items.length, i;
    var scale = 0, top = null;
    for (i = 0; i < n; i++) {
      var p = num((items[i] || {}).planned), a = num((items[i] || {}).actual);
      if (p > scale) scale = p; if (a > scale) scale = a;
      if (!top || p + a > top.p + top.a) top = { p: p, a: a, l: label((items[i] || {}).label) };
    }
    var aria = n
      ? "Weekly plan versus actual for " + n + " areas. Largest combined: " + top.l + ", planned " + raw(o, top.p) + ", actual " + raw(o, top.a) + "."
      : "Weekly plan versus actual: no areas configured";
    if (!n) return open(100, 10, aria, false) + "</svg>";
    var scaleMax = scale > 0 ? scale : 1, H = n * 9 + 1;
    var b = [open(100, H, aria, false)];
    for (i = 0; i < n; i++) {
      var it = items[i] || {}, pv = num(it.planned), av = num(it.actual), t = 1 + i * 9;
      var fit = fitLabel(it.label, 96, 2.4);
      b.push(txt(0, glyphTop(t + 2.4, fit.fs), esc(fit.lines.join(" ")), C.dim, fit.fs, "start"));
      var pw = clamp((pv / scaleMax) * 100, 0, 100), aw = clamp((av / scaleMax) * 100, 0, 100);
      b.push('<rect class="vgbc-track" x="0" y="' + r2(t + 3.4) + '" width="' + r2(pw || 0.4) + '" height="3" rx="1"' + st(C.dim, "opacity:.3") + ">" + tip(esc(label(it.label)) + " PLANNED " + raw(o, pv)) + "</rect>");
      b.push('<rect class="vgbc-bar vgbc-bar-' + (av > pv ? "bill" : "spent") + '" x="0" y="' + r2(t + 3.4) + '" width="' + r2(aw) + '" height="3" rx="1"' + st(av > pv ? C.neg : C.cyan) + ">" + tip(esc(label(it.label)) + " ACTUAL " + raw(o, av)) + "</rect>");
      if (aw >= 14) {
        var amtS = raw(o, av), fsA = Math.min(BAR_FS_MAX, (aw - 2) / (amtS.length * CHAR_W));
        if (fsA >= BAR_FS_MIN) b.push(txt(aw - 1, t + 3.4 + 2.2 + fsA * 0.1, esc(amtS), C.ink, fsA, "end", "font-weight:600"));
      }
    }
    b.push("</svg>");
    return b.join("");
  }

  root.vgBudgetCharts = {
    allocationBar: allocationBar, monthlyTrend: monthlyTrend, categoryRings: categoryRings, waterfall: waterfall,
    weeklyPlanVsActual: weeklyPlanVsActual
  };
})(typeof window !== "undefined" ? window : this);
