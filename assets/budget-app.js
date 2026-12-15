/* Budget Planner v2 - UI. Requires budget-core.js (window.__vgeCore) and optionally
   budget-charts.js (window.vgBudgetCharts). Browser-only; storage keys:
   vgbudget_demo_v2 (+ _bak/_corrupt), reads vgbudget_demo_v1 for migration. */
(function () {
  "use strict";
  var X = window.__vgeCore;
  if (!X) return;
  var M = X.M, C = X.C, K = X.K, CAP = X.CAP;
  var V1KEY = "vgbudget_demo_v1", STORE = "vgbudget_demo_v2", AKEY = "vgbudget_demo_active",
      BAK = "vgbudget_demo_v2_bak", CORRUPT = "vgbudget_demo_v2_corrupt";

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function todayIso() { return C.iso(new Date()); }

  var saveError = null, migratedNote = null;
  function saveStoreObj(obj) {
    try { localStorage.setItem(STORE, JSON.stringify(obj)); localStorage.setItem(AKEY, obj.active); saveError = null; }
    catch (e) { saveError = "SAVE FAILED - YOUR CHANGES ARE NOT SAVED (STORAGE FULL OR BLOCKED)"; }
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function loadStore() {
    var raw = null, rawStr = lsGet(STORE);
    try { raw = JSON.parse(rawStr || "null"); } catch (e) { raw = null; }
    if (raw === null && rawStr !== null) {
      try { localStorage.setItem(CORRUPT, rawStr); } catch (e2) {}
      try { localStorage.setItem(BAK, rawStr); } catch (e3) {}
      raw = null;
    }
    if (raw && raw.version === 2 && raw.plans) {
      var names0 = Object.keys(raw.plans);
      if (names0.length) { names0.forEach(function (n) { X.validDoc(raw.plans[n]); }); if (!raw.plans[raw.active]) raw.active = names0[0]; return raw; }
    }
    var v1raw = null;
    try { v1raw = JSON.parse(lsGet(V1KEY) || "null"); } catch (e) { v1raw = null; }
    var mig = v1raw ? X.migrateV1(v1raw, lsGet(AKEY)) : null;
    if (mig) {
      saveStoreObj(mig);
      migratedNote = "YOUR PLAN WAS UPGRADED TO WEEKLY PLANNING. THE ORIGINAL DATA IS KEPT IN THIS BROWSER.";
      return mig;
    }
    return { version: 2, plans: { "My plan": X.blankPlanDoc() }, active: "My plan" };
  }
  var store = loadStore();
  function doc() { return store.plans[store.active]; }
  function commit() { X.validDoc(doc()); saveStoreObj(store); }
  function todayWk() { return C.wkey(C.parseISO(todayIso()), doc().week_start); }

  var tab = "week", curWk = "", curYm = "", wiz = null, appRoot = null;
  function sym() { return doc().currency || "$"; }
  function setWk(wk) { curWk = wk; curYm = wk.slice(0, 7); }
  function ensureWeek(wk) { if (!doc().weeks[wk]) doc().weeks[wk] = { budgets: {}, actuals: [], income_received: [] }; return doc().weeks[wk]; }

  function chart() {
    try {
      var lib = window.vgBudgetCharts, fn = arguments[0];
      if (!lib || typeof lib[fn] !== "function") return "";
      var args = Array.prototype.slice.call(arguments, 1);
      var s = lib[fn].apply(null, args);
      return typeof s === "string" && s.indexOf("<svg") === 0 ? s : "";
    } catch (e) { return ""; }
  }

  /* auto-feed (T6): one pass per week, oldest first, up to current week */
  function runAutoFeed() {
    var d = doc(); if (!d.setup_done || d.savings_percent <= 0) return;
    var ws = d.week_start, w = C.weekStart(C.parseISO(d.start_month + "-01"), ws), cur = C.parseISO(todayWk()), guard = 0;
    if (!w) return;
    while (w <= cur && guard < 260) {
      var wk = C.iso(w); guard++; w = C.addDays(w, 7);
      var wd = ensureWeek(wk);
      if (wd.autofed) continue;
      wd.autofed = true;
      var ym = wk.slice(0, 7), tot = K.monthTotals(d, ym), wks = C.monthWeeks(ym, ws);
      var idx = -1;
      for (var i = 0; i < wks.length; i++) if (C.iso(wks[i]) === wk) idx = i;
      if (idx < 0) continue;
      var slice = M.splitC(tot.savingsC, wks.length)[idx] || 0;
      if (slice <= 0) continue;
      var left = slice;
      var feedable = [];
      d.goals.forEach(function (g) { if (g.auto_feed !== false) feedable.push({ o: g, kind: "goal" }); });
      d.purchases.forEach(function (p) { if (p.auto_feed !== false && p.status === "saving") feedable.push({ o: p, kind: "purchase" }); });
      var act = [];
      feedable.forEach(function (f) {
        var tgt = f.kind === "goal" ? f.o.target_c : f.o.est_cost_c;
        var saved = f.kind === "goal" ? K.goalSaved(f.o) : K.purchaseSaved(f.o);
        if (tgt - saved > 0) act.push({ f: f, rem: tgt - saved });
      });
      var ci = 0;
      act.forEach(function (a) {
        if (left <= 0) return;
        var take = Math.min(left, a.rem, Math.ceil(left / (act.length - ci)));   /* round-robin: nobody starves */
        if (take <= 0) return;
        (a.f.o.events = a.f.o.events || []).push({ id: X.uid("ev"), amount_c: take, at: wk, note: "auto savings slice", src: "auto" });
        left -= take; ci++;
      });
    }
    commit();
  }

  function kpi(label, val, cls) {
    return '<div class="vgb-kpi ' + cls + '"><span>' + esc(label) + "</span><b class=\"" + cls + "\">" + val + "</b></div>";
  }

  function shell(inner) {
    var tabsHtml = ["week", "month", "goals", "plan", "history", "settings"].map(function (t) {
      return '<button data-action="tab" data-tab="' + t + '"' + (t === tab ? ' class="on"' : "") + ">" + t.toUpperCase() + "</button>";
    }).join("");
    var period = tab === "week" ? C.label(curYm) + " . WEEK " + C.wkLabel(curWk) : C.label(curYm);
    return '<div class="vgb-head"><div class="vgb-h1"><div class="vgb-title"><b>BUDGET PLANNER</b><span class="vgb-tag">v2 . BROWSER-SAVED</span></div>' +
      '<label class="vgb-dim" for="vgb-plan">PLAN</label><select id="vgb-plan"><select-placeholder/></select>' +
      '<div class="vgb-monthnav"><button data-action="prev" aria-label="Previous month">&#9664;</button><b>' + period + '</b><button data-action="next" aria-label="Next month">&#9654;</button></div>' +
      '<button data-action="today" class="vgb-btn ghost sm">TODAY</button></div>' +
      '<nav class="vgb-tabs">' + tabsHtml + "</nav></div>" +
      (saveError ? '<div class="vgb-warn red">' + saveError + "</div>" : "") +
      (migratedNote ? '<div class="vgb-warn">' + migratedNote + ' <button data-action="dismiss-mig" class="vgb-btn ghost sm">DISMISS</button></div>' : "") +
      inner;
  }
  function planOptions() {
    return Object.keys(store.plans).map(function (n) {
      return '<option' + (n === store.active ? " selected" : "") + ">" + esc(n) + "</option>";
    }).join("");
  }

  /* ---------- WEEK ---------- */
  function renderWeek() {
    var d = doc(), wd = K.weekData(d, curWk, curYm), s = sym();
    var h = '<section id="vgb-week-sec"><div class="vgb-kpis">' +
      kpi("EXPECTED THIS WEEK", M.fmt(wd.expectedC, s), "cyan") +
      kpi("ARRIVED", M.fmt(wd.arrivedC, s), wd.arrivedC > 0 ? "pos" : "neg") +
      kpi("REMAINING TO ARRIVE", M.fmt(Math.max(0, wd.expectedC - wd.arrivedC), s), "gold") +
      kpi("SPENDABLE", M.fmt(wd.spendableC, s), wd.spendableC >= 0 ? "pos" : "neg") +
      "</div>";
    if (wd.overC) h += '<div class="vgb-warn red">OVER-COMMITTED BY ' + M.fmt(wd.overC, s) + " . COMMITMENTS EXCEED MONEY THAT HAS ARRIVED. NOTHING IS HIDDEN OR BLOCKED.</div>";
    h += '<article class="vgb-card"><h3>EXPECTED INCOME THIS WEEK</h3>';
    if (!wd.expected.length) h += '<p class="vgb-dim">NOTHING EXPECTED IN THESE SEVEN DAYS. ONE-OFF INCOME IS ADDED ON THE MONTH TAB.</p>';
    wd.expected.forEach(function (x) {
      h += '<div class="vgb-incrow' + (x.state === "AWAITING" ? "" : " rec") + '"><div><b>' + esc(x.src.label) + "</b><span>" +
        (x.state === "AWAITING" ? "EXPECTED " + esc(x.src.date) + " . " + M.fmt(x.expected_c, s)
          : "RECEIVED " + M.fmt(x.received_c, s) + " OF " + M.fmt(x.expected_c, s) + (x.state === "PARTIAL" ? " . PARTIAL" : x.state === "OVERPAID" ? " . OVERPAID" : "")) +
        "</span></div>";
      if (x.state === "AWAITING") h += '<button class="vgb-btn money" data-action="arrive" data-id="' + esc(x.src.id) + '">MONEY ARRIVED</button>';
      else {
        h += '<span class="vgb-badge ' + x.state.toLowerCase() + '">' + x.state + "</span>" +
          '<button class="vgb-btn ghost sm" data-action="arrive" data-id="' + esc(x.src.id) + '">+ PARTIAL / CORRECTION</button>';
        if (x.events.length) h += '<button class="vgb-btn ghost sm" data-action="undo-receipt" data-id="' + esc(x.events[x.events.length - 1].id) + '">UNDO LAST</button>';
      }
      h += "</div>";
    });
    h += "</article>";
    if (wd.bills.length) {
      h += '<article class="vgb-card"><h3>BILLS DUE THIS WEEK</h3>';
      wd.bills.forEach(function (b) { h += '<div class="vgb-row"><span>' + esc(b.label) + " . " + esc(b.date) + (b.fixed ? " . FIXED" : "") + '</span><b class="neg">' + M.fmt(b.amount_c, s) + "</b></div>"; });
      h += "</article>";
    }
    h += '<article class="vgb-card"><h3>WEEKLY BUDGETS . EDITABLE</h3><table class="vgb-grid"><tr><th>AREA</th><th>SUGGESTED</th><th>BUDGET</th><th>ACTUAL</th><th>REMAINING</th></tr>';
    d.areas.forEach(function (a) {
      var sugC = (wd.suggested[a.id] || {})[curWk] || 0, bud = wd.budgets[a.id] || 0;
      var spent = wd.actuals.filter(function (e) { return e.cat_id === a.id; }).reduce(function (x, e) { return x + e.amount_c; }, 0);
      var left = bud - spent;
      h += '<tr><td>' + esc(a.label) + "</td><td class=\"vgb-dim\">" + M.fmt(sugC, s) + "</td><td><input class=\"vgb-inp\" data-action=\"set-budget\" data-id=\"" + a.id + "\" value=\"" + (bud / 100).toFixed(2) + "\"></td><td>" + M.fmt(spent, s) + "</td><td class=\"" + (left >= 0 ? "pos" : "neg") + "\">" + M.fmt(left, s) + "</td></tr>";
    });
    h += "</table>";
    var editedWks = 0, allWks = C.monthWeeks(curYm, d.week_start);
    allWks.forEach(function (w) { var x2 = d.weeks[C.iso(w)]; if (x2 && x2.budgets && Object.keys(x2.budgets).length) editedWks++; });
    h += '<div class="vgb-btnrow"><span class="vgb-dim">EDITED WEEKS THIS MONTH: ' + editedWks + " OF " + allWks.length + '</span><button class="vgb-btn ghost sm" data-action="reset-week">RESET WEEK TO SUGGESTED</button></div>';
    var wc = chart("weeklyPlanVsActual", { currency: s, items: d.areas.map(function (a) {
      var spent = wd.actuals.filter(function (e) { return e.cat_id === a.id; }).reduce(function (x, e) { return x + e.amount_c; }, 0);
      return { label: a.label, planned: (wd.budgets[a.id] || 0) / 100, actual: spent / 100 };
    }) });
    if (wc) h += '<div class="vgb-chart">' + wc + "</div>";
    h += "</article>";
    var catOpts = d.areas.map(function (a) { return '<option value="' + a.id + '">' + esc(a.label) + "</option>"; }).join("");
    h += '<article class="vgb-card"><h3>ADD SPENDING (ASSIGNS BY DATE TO THE RIGHT WEEK)</h3><div class="vgb-inline">' +
      '<select id="vgb-entry-cat">' + catOpts + '</select><input id="vgb-entry-amount" class="vgb-inp" placeholder="Amount"><input id="vgb-entry-date" class="vgb-inp" value="' + todayIso() + '"><input id="vgb-entry-note" class="vgb-inp wide" placeholder="Note (optional)">' +
      '<button class="vgb-btn add" data-action="add-spend">RECORD ACTUAL</button></div><div id="vgb-actuals">';
    wd.actuals.forEach(function (e) {
      h += '<div class="vgb-row"><span>' + esc(e.at) + " . " + esc(e.label || e.cat_id) + (e.note ? " . " + esc(e.note) : "") + '</span><b>' + M.fmt(e.amount_c, s) + ' <button class="vgb-btn ghost sm" data-action="del-actual" data-id="' + esc(e.id) + '">X</button></b></div>';
    });
    h += "</div></article></section>";
    return h;
  }

  /* ---------- MONTH ---------- */
  function renderMonth() {
    var d = doc(), tot = K.monthTotals(d, curYm), s = sym();
    var wks = C.monthWeeks(curYm, d.week_start);
    var edited = 0, monthArrived = 0, monthSpent = 0;
    wks.forEach(function (w) {
      var wd = K.weekData(d, C.iso(w), curYm);
      monthArrived += wd.arrivedC; monthSpent += wd.actualsC;
      var x = d.weeks[C.iso(w)]; if (x && x.budgets && Object.keys(x.budgets).length) edited++;
    });
    var h = '<section id="vgb-month-sec"><div class="vgb-kpis six">' +
      kpi("EXPECTED INCOME", M.fmt(tot.incomeC, s), "cyan") +
      kpi("RECEIVED", M.fmt(monthArrived, s), "pos") +
      kpi("BILLS DUE", M.fmt(tot.billsC, s), "neg") +
      kpi("SPENT", M.fmt(monthSpent, s), "gold") +
      kpi("SAVINGS SLICE", M.fmt(tot.savingsC, s), "vio") +
      kpi("EDITED WEEKS", edited + " OF " + wks.length, edited ? "gold" : "") +
      '</div><article class="vgb-card"><h3>MONTH ADJUSTMENTS</h3><div class="vgb-inline">' +
      '<input id="vgb-ov-label" class="vgb-inp wide" placeholder="One-off income label"><input id="vgb-ov-amount" class="vgb-inp" placeholder="Amount"><input id="vgb-ov-day" class="vgb-inp num" value="1">' +
      '<button class="vgb-btn add" data-action="add-oneoff">ADD ONE-OFF INCOME</button>' +
      '<button class="vgb-btn ghost" data-action="regen-month">REGENERATE SUGGESTIONS</button></div>';
    var mo = d.months[curYm];
    if (mo && mo.income_overrides && mo.income_overrides.length) {
      mo.income_overrides.forEach(function (r) {
        h += '<div class="vgb-row"><span>' + esc(r.label) + " . day " + r.day + "</span><b>" + M.fmt(r.amount_c, s) + ' <button class="vgb-btn ghost sm" data-action="del-oneoff" data-id="' + esc(r.id) + '">X</button></b></div>';
      });
    }
    h += "</article><div class=\"vgb-wcols\">";
    wks.forEach(function (w, i) {
      var wk = C.iso(w), wd = K.weekData(d, wk, curYm);
      var status = wd.expected.length ? (wd.expectedC > 0 && wd.arrivedC >= wd.expectedC ? "RECEIVED" : wd.arrivedC > 0 ? "PARTIAL" : "AWAITING") : "PLANNED";
      var outMonth = wk.slice(0, 7) !== curYm;
      h += '<div class="vgb-wcard' + (wk === curWk ? " cur" : "") + (outMonth ? " out" : "") + '"><div class="vgb-wch"><b>WEEK ' + (i + 1) + "</b><span class=\"vgb-dim\">" + C.wkLabel(wk) + '</span><span class="vgb-badge ' + status.toLowerCase() + '">' + status + "</span></div>" +
        '<div class="vgb-wgrid"><div><span>EXPECTED</span><b>' + M.fmt(wd.expectedC, s) + "</b></div><div><span>ARRIVED</span><b class=\"" + (wd.arrivedC ? "pos" : "vgb-dim") + "\">" + M.fmt(wd.arrivedC, s) + "</b></div>" +
        "<div><span>BUDGETED</span><b>" + M.fmt(wd.budgetsC, s) + "</b></div><div><span>SPENT</span><b>" + M.fmt(wd.actualsC, s) + "</b></div>" +
        '<div><span>LEFT</span><b class="' + (wd.arrivedC - wd.actualsC >= 0 ? "pos" : "neg") + '">' + M.fmt(wd.arrivedC - wd.actualsC, s) + "</b></div></div>" +
        '<button class="vgb-btn ghost sm" data-action="goto-week" data-wk="' + wk + '">OPEN WEEK</button></div>';
    });
    h += "</div></section>";
    return h;
  }

  /* ---------- GOALS ---------- */
  function renderGoals() {
    var d = doc(), s = sym(), tw = todayWk();
    function card(o, kind) {
      var saved = kind === "goal" ? K.goalSaved(o) : K.purchaseSaved(o);
      var target = kind === "goal" ? o.target_c : o.est_cost_c;
      var rem = Math.max(0, target - saved);
      var pctv = target > 0 ? Math.min(100, Math.round(saved / target * 100)) : 0;
      var suggest = K.suggestWeekly(d.week_start, { target_c: target, deadline: o.deadline, weekly_c: o.weekly_c, events: o.events, kind: kind }, tw);
      var cls = kind === "goal" ? (saved >= target && target > 0 ? "vio" : "") : o.status === "bought" ? "pos" : "gold";
      var funded = kind === "goal" && saved >= target && target > 0;
      var h = '<div class="vgb-gcard"><div class="vgb-grow"><b>' + esc(o.label) + "</b>";
      if (kind === "purchase") h += '<span class="vgb-badge ' + o.status + '">' + o.status.toUpperCase() + "</span>";
      if (funded) h += '<span class="vgb-badge funded">FUNDED</span>';
      h += '<span class="vgb-dim">TARGET ' + M.fmt(target, s) + (o.deadline ? " . BY " + esc(o.deadline) : "") + "</span></div>";
      h += '<div class="vgb-pbar ' + cls + '"><i style="width:' + pctv + '%"></i></div>';
      h += '<div class="vgb-kv"><span>SAVED</span><b class="pos">' + M.fmt(saved, s) + "</b><span>REMAINING</span><b>" + M.fmt(rem, s) + "</b>" +
        '<span>SUGGESTED WEEKLY</span><b class="vio">' + (suggest != null ? M.fmt(suggest, s) : "N/A") + "</b>" +
        '<span>AUTO-FEED</span><b class="' + (o.auto_feed !== false ? "pos" : "vgb-dim") + '">' + (o.auto_feed !== false ? "ON" : "OFF") + "</b></div>";
      if (o.status === "bought") h += '<div class="vgb-dim">BOUGHT ' + esc(o.bought_at || "") + " . ACTUAL " + M.fmt(o.actual_cost_c || 0, s) + "</div>";
      h += '<div class="vgb-grow">';
      if (kind === "goal" && !funded) h += '<button class="vgb-btn add sm" data-action="add-contrib" data-kind="goal" data-id="' + o.id + '">+ ADD CONTRIBUTION</button>';
      if (kind === "goal" && funded && (o.events || []).length) h += '<button class="vgb-btn ghost sm" data-action="add-contrib" data-kind="goal" data-id="' + o.id + '">ADD BEYOND TARGET</button>';
      if (kind === "purchase" && o.status === "saving") h += '<button class="vgb-btn add sm" data-action="add-contrib" data-kind="purchase" data-id="' + o.id + '">+ ADD TO POT</button>';
      if ((o.events || []).length) h += '<button class="vgb-btn ghost sm" data-action="undo-contrib" data-kind="' + kind + '" data-id="' + o.id + '">UNDO LAST</button>';
      if (kind === "purchase" && o.status !== "bought") h += '<button class="vgb-btn buy sm" data-action="mark-bought" data-id="' + o.id + '">MARK BOUGHT</button>';
      h += '<button class="vgb-btn ghost sm" data-action="edit-o" data-kind="' + kind + '" data-id="' + o.id + '">EDIT</button>' +
        '<button class="vgb-btn ghost sm" data-action="del-o" data-kind="' + kind + '" data-id="' + o.id + '">DELETE</button></div>';
      if ((o.events || []).length) {
        h += '<details class="vgb-dim"><summary>CONTRIBUTION HISTORY (' + o.events.length + ")</summary>";
        o.events.forEach(function (e) { h += "<div>" + esc(e.at) + " . " + M.fmt(e.amount_c, s) + (e.src === "auto" ? " . AUTO" : "") + (e.note ? " . " + esc(e.note) : "") + "</div>"; });
        h += "</details>";
      }
      h += "</div>";
      return h;
    }
    var h = '<section id="vgb-goals-sec"><div class="vgb-cols"><article class="vgb-card"><h3>SAVINGS GOALS (' + d.goals.length + "/" + CAP.goals + ")</h3>";
    if (!d.goals.length) h += '<p class="vgb-dim">NO GOALS YET. A GOAL HAS A TARGET AND OPTIONAL DEADLINE; THE APP DERIVES THE WEEKLY AMOUNT THAT GETS YOU THERE.</p>';
    d.goals.forEach(function (g) { h += card(g, "goal"); });
    h += '<div class="vgb-inline"><input id="vgb-goal-label" class="vgb-inp wide" placeholder="Goal name"><input id="vgb-goal-target" class="vgb-inp" placeholder="Target amount"><input id="vgb-goal-deadline" class="vgb-inp" placeholder="Deadline YYYY-MM-DD"><button class="vgb-btn add" data-action="add-goal">+ NEW GOAL</button></div></article>';
    h += '<article class="vgb-card"><h3>BIG PURCHASES (' + d.purchases.length + "/" + CAP.purchases + ")</h3>";
    if (!d.purchases.length) h += '<p class="vgb-dim">NO PURCHASE POTS YET. SAVE TOWARD A NAMED ONE-TIME BUY; MARK IT BOUGHT WHEN IT HAPPENS.</p>';
    d.purchases.forEach(function (p) { h += card(p, "purchase"); });
    h += '<div class="vgb-inline"><input id="vgb-pur-label" class="vgb-inp wide" placeholder="Purchase name"><input id="vgb-pur-cost" class="vgb-inp" placeholder="Estimated cost"><input id="vgb-pur-deadline" class="vgb-inp" placeholder="Deadline YYYY-MM-DD"><button class="vgb-btn add" data-action="add-purchase">+ NEW PURCHASE</button></div></article></div></section>';
    return h;
  }

  /* ---------- PLAN ---------- */
  function planAlloc(d, tot) {
    var pool = tot.incomeC - tot.billsC - tot.savingsC;
    if (pool < 0) return { pool: pool, alloc: [] };
    var wsum = d.areas.reduce(function (x, a) { return x + (+a.weight || 1); }, 0) || 1, alloc = [], acc = 0;
    d.areas.forEach(function (a, i) {
      var v = i === d.areas.length - 1 ? pool - acc : Math.round(pool * (+a.weight || 1) / wsum);
      acc += v; alloc.push(v);
    });
    return { pool: pool, alloc: alloc };
  }
  function renderPlan() {
    var d = doc(), tot = K.monthTotals(d, curYm), s = sym();
    var pa = planAlloc(d, tot), pool = pa.pool;
    var h = '<section id="vgb-plan-sec"><article class="vgb-card"><h3>PLAN GENERATOR . ' + C.label(curYm) + "</h3>" +
      '<div class="vgb-calc"><div class="vgb-cline"><span>PLANNED INCOME (RECURRING + ONE-OFF)</span><b class="pos">' + M.fmt(tot.incomeC, s) + "</b></div>" +
      '<div class="vgb-cline"><span>MINUS BILLS DUE THIS MONTH</span><b class="neg">-' + M.fmt(tot.billsC, s) + "</b></div>" +
      '<div class="vgb-cline"><span>MINUS SAVINGS SLICE (' + d.savings_percent + '%)</span><b class="vio">-' + M.fmt(tot.savingsC, s) + "</b></div>" +
      '<div class="vgb-cline tot"><span>AVAILABLE SPENDING POOL</span><b class="gold">' + M.fmt(pool, s) + "</b></div></div>";
    if (pool < 0) h += '<div class="vgb-warn red">BILLS + SAVINGS EXCEED PLANNED INCOME BY ' + M.fmt(-pool, s) + ". THE APP REPORTS THE GAP INSTEAD OF INVENTING AMOUNTS.</div>";
    if (pool >= 0 && d.areas.length) {
      var nwk = C.monthWeeks(curYm, d.week_start).length;
      h += '<table class="vgb-grid"><tr><th>AREA</th><th>WEIGHT</th><th>MONTHLY</th><th>WEEKLY</th><th></th></tr>';
      d.areas.forEach(function (a, i) {
        var parts = M.splitC(pa.alloc[i], nwk);
        h += "<tr><td>" + esc(a.label) + "</td><td>" + (a.weight || 1) + "</td><td>" + M.fmt(pa.alloc[i], s) + "</td><td>" + parts.map(function (p) { return M.fmt(p, s); }).join(" / ") + "</td><td>" +
          '<button class="vgb-btn ghost sm" data-action="apply-area" data-id="' + a.id + '" data-amt="' + pa.alloc[i] + '">APPLY</button></td></tr>';
      });
      h += "</table><div class=\"vgb-btnrow\"><span class=\"vgb-dim\">SUGGESTIONS ARE NOT ACTUALS . APPLYING WRITES WEEKLY BUDGETS ONLY</span>" +
        '<button class="vgb-btn add" data-action="apply-all">APPLY ALL &amp; WRITE WEEKS</button></div>';
      var ab = chart("allocationBar", { currency: s, total: pool / 100, segments: d.areas.map(function (a, i) { return { label: a.label, value: pa.alloc[i] / 100, kind: "left" }; }) });
      if (ab) h += '<div class="vgb-chart">' + ab + "</div>";
    }
    h += "</article></section>";
    return h;
  }

  /* ---------- HISTORY ---------- */
  function renderHistory() {
    var d = doc(), s = sym();
    var yms = Object.keys(d.weeks).map(function (w) { return w.slice(0, 7); });
    K.contributionEvents(d).forEach(function (e) { if (/^\d{4}-\d{2}/.test(e.at || "")) yms.push(e.at.slice(0, 7)); });
    Object.keys(d.months).forEach(function (m) { yms.push(m); });
    yms = yms.filter(function (v, i, a) { return a.indexOf(v) === i && /^\d{4}-\d{2}$/.test(v); }).sort().reverse().slice(0, 24);
    function monthAgg(ym) {
      var arr = 0, spent = 0, saved = 0;
      C.monthWeeks(ym, d.week_start).forEach(function (w) {
        var wd = d.weeks[C.iso(w)] || {};
        arr += (wd.income_received || []).reduce(function (x, r) { return x + r.amount_c; }, 0);
        spent += (wd.actuals || []).reduce(function (x, r) { return x + r.amount_c; }, 0);
      });
      K.contributionEvents(d).forEach(function (e) { if (e.at && e.at.slice(0, 7) === ym) saved += e.amount_c; });
      return { arr: arr, spent: spent, saved: saved };
    }
    var h = '<section id="vgb-history-sec"><article class="vgb-card"><h3>MONTH SUMMARIES</h3>';
    if (!yms.length) h += '<p class="vgb-dim">NOTHING RECORDED YET.</p>';
    else {
      h += '<table class="vgb-grid"><tr><th>MONTH</th><th>EXPECTED</th><th>RECEIVED</th><th>BILLS</th><th>SPENT</th><th>SAVED</th></tr>';
      yms.forEach(function (ym) {
        var tot = K.monthTotals(d, ym), ag = monthAgg(ym);
        h += "<tr><td>" + C.label(ym) + "</td><td>" + M.fmt(tot.incomeC, s) + '</td><td class="pos">' + M.fmt(ag.arr, s) + "</td><td>" + M.fmt(tot.billsC, s) + "</td><td>" + M.fmt(ag.spent, s) + '</td><td class="vio">' + M.fmt(ag.saved, s) + "</td></tr>";
      });
      h += "</table>";
      var trend = chart("monthlyTrend", { currency: s, current: curYm, months: yms.slice(0, 12).reverse().map(function (ym) {
        var tot = K.monthTotals(d, ym), ag = monthAgg(ym);
        return { ym: ym, income: tot.incomeC / 100, bills: tot.billsC / 100, spent: ag.spent / 100, savings: ag.saved / 100 };
      }) });
      if (trend) h += '<h3 class="vgb-sub">TWELVE-MONTH VIEW</h3><div class="vgb-chart">' + trend + "</div>";
    }
    h += "</article><article class=\"vgb-card\"><h3>INCOME RECEIPT LEDGER (IMMUTABLE HISTORY)</h3>";
    var rows = [];
    Object.keys(d.weeks).forEach(function (w) { ((d.weeks[w] || {}).income_received || []).forEach(function (r) { rows.push({ at: r.at || w, amount_c: r.amount_c, partial: r.partial }); }); });
    rows.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    if (!rows.length) h += '<p class="vgb-dim">NO RECEIPTS RECORDED YET. USE MONEY ARRIVED ON THE WEEK TAB.</p>';
    rows.slice(0, 50).forEach(function (r) {
      h += '<div class="vgb-row"><span>' + esc(r.at) + (r.partial ? " . PARTIAL" : "") + '</span><b class="pos">' + M.fmt(r.amount_c, s) + "</b></div>";
    });
    h += "</article></section>";
    return h;
  }

  /* ---------- SETTINGS ---------- */
  function renderSettings() {
    var d = doc(), s = sym();
    var h = '<section id="vgb-settings-sec"><div class="vgb-cols"><article class="vgb-card"><h3>RECURRING INCOME (MAX ' + CAP.income + ")</h3>";
    d.income.forEach(function (r) {
      h += '<div class="vgb-srow"><b>' + esc(r.label) + '</b><span class="vgb-dim">DAY ' + r.day + " . " + M.fmt(r.amount_c, s) + '</span><button class="vgb-btn ghost sm" data-action="del-income" data-id="' + r.id + '">DELETE</button></div>';
    });
    h += '<div class="vgb-inline"><input id="vgb-inc-label" class="vgb-inp wide" placeholder="Label (e.g. Salary)"><input id="vgb-inc-amount" class="vgb-inp" placeholder="Monthly amount"><input id="vgb-inc-day" class="vgb-inp num" value="1"><button class="vgb-btn add" data-action="add-income">+ ADD INCOME</button></div>';
    h += '<h3 class="vgb-sub">BILLS (MAX ' + CAP.bills + ")</h3>";
    d.bills.forEach(function (b) {
      h += '<div class="vgb-srow"><b>' + esc(b.label) + '</b><span class="vgb-dim">DAY ' + b.day + " . " + M.fmt(b.amount_c, s) + " . EVERY " + b.cycle + " MO" + (b.fixed ? " . FIXED" : "") + '</span><button class="vgb-btn ghost sm" data-action="del-bill" data-id="' + b.id + '">DELETE</button></div>';
    });
    h += '<div class="vgb-inline"><input id="vgb-bill-label" class="vgb-inp wide" placeholder="Bill name"><input id="vgb-bill-amount" class="vgb-inp" placeholder="Amount"><input id="vgb-bill-day" class="vgb-inp num" value="1"><select id="vgb-bill-cycle" class="vgb-inp"><option value="1">MONTHLY</option><option value="2">EVERY 2 MO</option><option value="3">EVERY 3 MO</option><option value="6">EVERY 6 MO</option><option value="12">ANNUAL</option></select><label class="vgb-dim"><input type="checkbox" id="vgb-bill-fixed"> FIXED</label><button class="vgb-btn add" data-action="add-bill">+ ADD BILL</button></article>';
    h += '<article class="vgb-card"><h3>SPENDING AREAS (MAX ' + CAP.areas + ")</h3>";
    d.areas.forEach(function (a) {
      h += '<div class="vgb-srow"><b>' + esc(a.label) + '</b><span class="vgb-dim">MONTHLY ' + M.fmt(a.monthly_c, s) + " . WEIGHT " + (a.weight || 1) + '</span><button class="vgb-btn ghost sm" data-action="del-area" data-id="' + a.id + '">DELETE</button></div>';
    });
    h += '<div class="vgb-inline"><input id="vgb-area-label" class="vgb-inp wide" placeholder="Area name"><input id="vgb-area-monthly" class="vgb-inp" placeholder="Monthly amount"><input id="vgb-area-weight" class="vgb-inp num" value="15"><button class="vgb-btn add" data-action="add-area">+ ADD AREA</button></div>';
    h += '<h3 class="vgb-sub">PREFERENCES</h3><div class="vgb-inline"><label class="vgb-dim">WEEK STARTS</label><select id="vgb-ws"><option value="0"' + (d.week_start === 0 ? " selected" : "") + '>SUNDAY</option><option value="1"' + (d.week_start === 1 ? " selected" : "") + '>MONDAY</option><option value="6"' + (d.week_start === 6 ? " selected" : "") + '>SATURDAY</option></select><label class="vgb-dim">SYMBOL</label><select id="vgb-cur"><option value="$"' + (d.currency === "$" ? " selected" : "") + '>$</option><option value="€"' + (d.currency === "€" ? " selected" : "") + '>&euro;</option><option value="£"' + (d.currency === "£" ? " selected" : "") + '>&pound;</option></select><label class="vgb-dim">SAVINGS %</label><input id="vgb-sp" class="vgb-inp num" value="' + d.savings_percent + '"><label class="vgb-dim">OPENING BALANCE</label><input id="vgb-ob" class="vgb-inp" value="' + ((d.opening_balance_c || 0) / 100).toFixed(2) + '"><button class="vgb-btn add" data-action="save-prefs">SAVE PREFERENCES</button></div><p class="vgb-dim">CHANGING THE WEEK-START DAY RE-KEYS EXISTING WEEK RECORDS AND TAKES A BACKUP FIRST.</p>';
    h += '<h3 class="vgb-sub">DATA</h3><div class="vgb-btnrow"><button class="vgb-btn ghost" data-action="export">EXPORT JSON</button><label class="vgb-btn ghost">IMPORT JSON<input type="file" id="vgb-import" accept=".json,application/json" style="display:none"></label><button class="vgb-btn ghost" data-action="reset-demo">RESET DEMO</button></div>';
    h += '<h3 class="vgb-sub">PLANS (MAX ' + CAP.plans + ')</h3><div class="vgb-btnrow"><input id="vgb-newplan" class="vgb-inp wide" placeholder="New plan name"><button class="vgb-btn ghost" data-action="new-plan">NEW PLAN</button><button class="vgb-btn ghost" data-action="dup-plan">DUPLICATE CURRENT</button><button class="vgb-btn ghost" data-action="run-setup">RUN SETUP WIZARD</button></div>';
    h += '<p id="vgb-note" class="vgb-dim"></p></article></div></section>';
    return h;
  }

  /* ---------- wizard ---------- */
  var WIZ_STEPS = ["WELCOME", "INCOME", "BILLS", "SPENDING AREAS", "SAVINGS %", "SAVINGS GOALS", "BIG PURCHASES", "REVIEW"];
  function renderWizard() {
    var d = doc(), s = sym();
    var rail = WIZ_STEPS.map(function (t, i) {
      return '<span class="' + (i < wiz.step ? "done" : i === wiz.step ? "cur" : "") + '">' + (i + 1) + " " + t + "</span>";
    }).join("");
    function added(list, extra) {
      var h = "";
      list.forEach(function (o) { h += '<div class="vgb-srow"><b>' + esc(o.label) + '</b><span class="vgb-dim">' + extra(o) + "</span></div>"; });
      return h;
    }
    var body = "", step = wiz.step;
    if (step === 0) body = "<h3>WEEKLY PLANNING, REAL MONEY</h3><p>You set income and bills once. The app splits the plan into weeks, tracks what has ACTUALLY arrived with a MONEY ARRIVED button, and keeps every week editable. Everything stays in this browser.</p>";
    if (step === 1) body = "<h3>RECURRING INCOME</h3><p>Add up to 3 monthly income lines with the day you expect them.</p>" + added(d.income, function (o) { return "DAY " + o.day + " . " + M.fmt(o.amount_c, s); }) + '<div class="vgb-inline"><input id="wz-inc-label" class="vgb-inp wide" placeholder="Label"><input id="wz-inc-amount" class="vgb-inp" placeholder="Amount"><input id="wz-inc-day" class="vgb-inp num" value="1"><button class="vgb-btn add" data-action="wz-add-income">ADD INCOME</button></div>';
    if (step === 2) body = "<h3>RECURRING BILLS</h3><p>Add bills with due day. Monthly is the default cycle; edit cycles later in SETTINGS.</p>" + added(d.bills, function (o) { return M.fmt(o.amount_c, s); }) + '<div class="vgb-inline"><input id="wz-bill-label" class="vgb-inp wide" placeholder="Bill"><input id="wz-bill-amount" class="vgb-inp" placeholder="Amount"><input id="wz-bill-day" class="vgb-inp num" value="1"><button class="vgb-btn add" data-action="wz-add-bill">ADD BILL</button></div>';
    if (step === 3) body = "<h3>SPENDING AREAS</h3><p>Groceries, out to eat, fuel - the areas you budget. The plan splits income minus bills minus savings across them.</p>" + added(d.areas, function (o) { return M.fmt(o.monthly_c, s); }) + '<div class="vgb-inline"><input id="wz-area-label" class="vgb-inp wide" placeholder="Area"><input id="wz-area-monthly" class="vgb-inp" placeholder="Monthly"><button class="vgb-btn add" data-action="wz-add-area">ADD AREA</button></div>';
    if (step === 4) body = "<h3>SAVINGS SLICE</h3><p>What share of income goes to savings before spending? This feeds goals automatically.</p><div class=\"vgb-inline\"><label class=\"vgb-dim\">SAVINGS %</label><input id=\"wz-sp\" class=\"vgb-inp num\" value=\"" + d.savings_percent + "\"></div>";
    if (step === 5) body = "<h3>SAVINGS GOALS . SKIPPABLE</h3><p>Optional. Add one now or later in GOALS.</p>" + added(d.goals, function (o) { return M.fmt(o.target_c, s); }) + '<div class="vgb-inline"><input id="wz-goal-label" class="vgb-inp wide" placeholder="Goal"><input id="wz-goal-target" class="vgb-inp" placeholder="Target"><button class="vgb-btn add" data-action="wz-add-goal">ADD GOAL</button></div>';
    if (step === 6) body = "<h3>BIG PURCHASES . SKIPPABLE</h3><p>Optional. Save toward one named buy.</p>" + added(d.purchases, function (o) { return M.fmt(o.est_cost_c, s); }) + '<div class="vgb-inline"><input id="wz-pur-label" class="vgb-inp wide" placeholder="Purchase"><input id="wz-pur-cost" class="vgb-inp" placeholder="Est cost"><button class="vgb-btn add" data-action="wz-add-purchase">ADD PURCHASE</button></div>';
    if (step === 7) {
      var tot = K.monthTotals(d, todayIso().slice(0, 7));
      body = "<h3>REVIEW</h3><p>Income: " + d.income.length + " lines . Bills: " + d.bills.length + " . Areas: " + d.areas.length + " . Goals: " + d.goals.length + " . Purchases: " + d.purchases.length + ".</p>" +
        '<div class="vgb-calc"><div class="vgb-cline tot"><span>THIS MONTH: EXPECTED</span><b class="cyan">' + M.fmt(tot.incomeC, s) + "</b></div>" +
        '<div class="vgb-cline"><span>BILLS</span><b class="neg">' + M.fmt(tot.billsC, s) + "</b></div>" +
        '<div class="vgb-cline"><span>SAVINGS</span><b class="vio">' + M.fmt(tot.savingsC, s) + "</b></div></div>";
    }
    var btns = '<div class="vgb-btnrow">';
    if (step < 7) btns += '<button class="vgb-btn add" data-action="wz-next">' + (step === 0 ? "START SETUP &rarr;" : "NEXT &rarr;") + "</button>";
    else btns += '<button class="vgb-btn money" data-action="wz-finish">OPEN WEEK DASHBOARD</button>';
    if (step > 0 && step !== 7) btns += '<button class="vgb-btn ghost" data-action="wz-skip">SKIP THIS STEP</button>';
    if (step > 0) btns += '<button class="vgb-btn ghost" data-action="wz-back">&larr; BACK</button>';
    btns += "</div>";
    return '<div class="vgb-wizard"><div class="vgb-rail">' + rail + '</div><article class="vgb-card">' + body + btns + '<p id="wznote" class="vgb-dim"></p></article></div>';
  }

  /* ---------- render ---------- */
  function render() {
    if (!appRoot) return;
    if (!doc().setup_done && !wiz) wiz = { step: 0 };
    var inner;
    if (wiz) inner = renderWizard();
    else if (tab === "week") inner = renderWeek();
    else if (tab === "month") inner = renderMonth();
    else if (tab === "goals") inner = renderGoals();
    else if (tab === "plan") inner = renderPlan();
    else if (tab === "history") inner = renderHistory();
    else inner = renderSettings();
    var html = shell(inner);
    html = html.replace("<select-placeholder/>", planOptions());
    appRoot.innerHTML = html;
  }

  /* ---------- actions ---------- */
  function getVal(id) { var e = appRoot.querySelector("#" + id); return e ? e.value : ""; }
  function note(msg) { var e = appRoot.querySelector("#vgb-note") || appRoot.querySelector("#wznote"); if (e) e.textContent = msg; }
  function findO(kind, id) {
    var list = kind === "goal" ? doc().goals : doc().purchases, o = null;
    list.forEach(function (x) { if (x.id === id) o = x; });
    return o;
  }

  function onClick(ev) {
    var el = ev.target.closest ? ev.target.closest("[data-action]") : null;
    if (!el) return;
    var d = doc(), a = el.getAttribute("data-action"), id = el.getAttribute("data-id"), kind = el.getAttribute("data-kind");
    switch (a) {
      case "tab": tab = el.getAttribute("data-tab"); wiz = null; render(); break;
      case "dismiss-mig": migratedNote = null; render(); break;
      case "prev": case "next": case "today":
        if (a === "today") { curYm = todayIso().slice(0, 7); setWk(todayWk()); }
        else if (tab === "week") { var t = C.parseISO(curWk); t = C.addDays(t, a === "prev" ? -7 : 7); setWk(C.iso(t)); }
        else { var p = curYm.split("-"); var nd = new Date(Date.UTC(+p[0], +p[1] - 1 + (a === "prev" ? -1 : 1), 1)); curYm = C.iso(nd).slice(0, 7); }
        render(); break;
      case "goto-week": setWk(el.getAttribute("data-wk")); tab = "week"; render(); break;
      case "arrive": {
        var expected = null;
        K.weekData(d, curWk, curYm).expected.forEach(function (x) { if (x.src.id === id) expected = x; });
        var amt = window.prompt("ACTUAL AMOUNT RECEIVED (EDIT FOR PARTIAL):", expected ? (expected.expected_c / 100).toFixed(2) : "0");
        if (amt == null) break;
        var c = M.parseC(amt); if (c <= 0) { note("AMOUNT MUST BE GREATER THAN ZERO."); break; }
        var date = window.prompt("RECEIPT DATE (YYYY-MM-DD):", todayIso());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) date = todayIso();
        var tw = ensureWeek(C.wkey(C.parseISO(date), d.week_start));
        tw.income_received.push({ id: X.uid("rc"), income_id: id, amount_c: c, at: date, partial: expected ? c < expected.expected_c : false });
        commit(); render(); break;
      }
      case "undo-receipt":
        Object.keys(d.weeks).forEach(function (wk) { d.weeks[wk].income_received = (d.weeks[wk].income_received || []).filter(function (r) { return r.id !== id; }); });
        commit(); render(); break;
      case "reset-week": ensureWeek(curWk).budgets = {}; commit(); render(); break;
      case "add-spend": {
        var cat = getVal("vgb-entry-cat"), amt2 = M.parseC(getVal("vgb-entry-amount")), date2 = getVal("vgb-entry-date");
        if (!cat) { note("ADD A SPENDING AREA FIRST (SETTINGS)."); break; }
        if (amt2 <= 0) { note("AMOUNT MUST BE GREATER THAN ZERO."); break; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date2)) { note("DATE MUST LOOK LIKE 2026-12-14."); break; }
        var tw2 = ensureWeek(C.wkey(C.parseISO(date2), d.week_start)), label = "";
        d.areas.forEach(function (x) { if (x.id === cat) label = x.label; });
        tw2.actuals.push({ id: X.uid("act"), cat_id: cat, label: label, amount_c: amt2, note: getVal("vgb-entry-note") || "", at: date2 });
        commit(); render(); break;
      }
      case "del-actual":
        Object.keys(d.weeks).forEach(function (wk) { d.weeks[wk].actuals = (d.weeks[wk].actuals || []).filter(function (e) { return e.id !== id; }); });
        commit(); render(); break;
      case "add-oneoff": {
        var mo = d.months[curYm] = d.months[curYm] || { income_overrides: [], bill_overrides: {}, notes: "" };
        var c2 = M.parseC(getVal("vgb-ov-amount"));
        if (!getVal("vgb-ov-label") || c2 <= 0) { note("LABEL AND AMOUNT ARE REQUIRED."); break; }
        mo.income_overrides.push({ id: X.uid("one"), label: getVal("vgb-ov-label"), amount_c: c2, day: Math.max(1, Math.min(31, +getVal("vgb-ov-day") || 1)) });
        commit(); render(); break;
      }
      case "del-oneoff": {
        var mo2 = d.months[curYm]; if (mo2) mo2.income_overrides = (mo2.income_overrides || []).filter(function (r) { return r.id !== id; });
        commit(); render(); break;
      }
      case "regen-month": {
        var replaced = [], wks = C.monthWeeks(curYm, d.week_start), sug = K.suggestedWeekly(d, curYm);
        d.areas.forEach(function (ar) {
          wks.forEach(function (w) {
            var wk = C.iso(w), wd = d.weeks[wk];
            if (wd && wd.budgets && typeof wd.budgets[ar.id] === "number" && wd.budgets[ar.id] !== (sug[ar.id] || {})[wk]) replaced.push(ar.label + " " + C.wkLabel(wk));
          });
        });
        var msg = "REGENERATE SUGGESTIONS FOR " + C.label(curYm) + "? ACTUALS AND RECEIPTS ARE KEPT.";
        if (replaced.length) msg += "\n" + replaced.length + " MANUAL EDITS WILL BE REPLACED:\n" + replaced.slice(0, 20).join("\n");
        if (!window.confirm(msg)) break;
        wks.forEach(function (w) { ensureWeek(C.iso(w)).budgets = {}; });
        commit(); render(); break;
      }
      case "add-goal": {
        if (d.goals.length >= CAP.goals) { note("MAX " + CAP.goals + " GOALS."); break; }
        var lab = getVal("vgb-goal-label"), tgt = M.parseC(getVal("vgb-goal-target")), dl = getVal("vgb-goal-deadline");
        if (!lab || tgt <= 0) { note("NAME AND TARGET ARE REQUIRED."); break; }
        d.goals.push({ id: X.uid("goal"), label: lab, target_c: tgt, deadline: /^\d{4}-\d{2}-\d{2}$/.test(dl) ? dl : null, weekly_c: null, auto_feed: true, events: [] });
        commit(); render(); break;
      }
      case "add-purchase": {
        if (d.purchases.length >= CAP.purchases) { note("MAX " + CAP.purchases + " PURCHASES."); break; }
        var plab = getVal("vgb-pur-label"), cost = M.parseC(getVal("vgb-pur-cost")), pdl = getVal("vgb-pur-deadline");
        if (!plab || cost <= 0) { note("NAME AND COST ARE REQUIRED."); break; }
        d.purchases.push({ id: X.uid("pur"), label: plab, est_cost_c: cost, deadline: /^\d{4}-\d{2}-\d{2}$/.test(pdl) ? pdl : null, weekly_c: null, auto_feed: true, status: "saving", events: [], actual_cost_c: null });
        commit(); render(); break;
      }
      case "add-contrib": {
        var o = findO(kind, id); if (!o) break;
        if (kind === "goal" && o.target_c && K.goalSaved(o) >= o.target_c) {
          if (!window.confirm("THIS GOAL IS ALREADY FUNDED. CONTRIBUTE MORE ANYWAY?")) break;
        }
        var amt3 = M.parseC(window.prompt("CONTRIBUTION AMOUNT:", "0"));
        if (amt3 <= 0) break;
        var cdate = window.prompt("DATE (YYYY-MM-DD):", todayIso());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cdate || "")) cdate = todayIso();
        (o.events = o.events || []).push({ id: X.uid("ev"), amount_c: amt3, at: cdate, note: "", src: "manual" });
        commit(); render(); break;
      }
      case "undo-contrib": { var o2 = findO(kind, id); if (o2 && o2.events && o2.events.length) o2.events.pop(); commit(); render(); break; }
      case "mark-bought": {
        var p3 = findO("purchase", id); if (!p3) break;
        var ac = M.parseC(window.prompt("ACTUAL PURCHASE PRICE:", (p3.est_cost_c / 100).toFixed(2)));
        if (ac <= 0) { note("ACTUAL PRICE IS REQUIRED."); break; }
        var bdate = window.prompt("PURCHASE DATE (YYYY-MM-DD):", todayIso());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(bdate || "")) bdate = todayIso();
        p3.status = "bought"; p3.actual_cost_c = ac; p3.bought_at = bdate;
        var bw = ensureWeek(C.wkey(C.parseISO(bdate), d.week_start));
        bw.actuals.push({ id: X.uid("act"), cat_id: p3.id, label: "PURCHASE: " + p3.label, amount_c: ac, note: "big purchase", at: bdate });
        commit(); render(); break;
      }
      case "edit-o": {
        var o3 = findO(kind, id); if (!o3) break;
        var nl = window.prompt("LABEL:", o3.label); if (nl != null && nl) o3.label = nl;
        var isGoal = kind === "goal";
        var nt = window.prompt((isGoal ? "TARGET" : "ESTIMATED COST") + " AMOUNT:", (((isGoal ? o3.target_c : o3.est_cost_c)) / 100).toFixed(2));
        var ntC = M.parseC(nt);
        if (nt != null && ntC > 0) { if (isGoal) o3.target_c = ntC; else o3.est_cost_c = ntC; }
        var nd2 = window.prompt("DEADLINE (BLANK = NONE):", o3.deadline || "");
        o3.deadline = /^\d{4}-\d{2}-\d{2}$/.test(nd2 || "") ? nd2 : null;
        var nw = window.prompt("EXPLICIT WEEKLY AMOUNT (BLANK = COMPUTED):", o3.weekly_c ? (o3.weekly_c / 100).toFixed(2) : "");
        o3.weekly_c = nw && M.parseC(nw) > 0 ? M.parseC(nw) : null;
        o3.auto_feed = window.confirm("AUTO-FEED THE SAVINGS SLICE INTO THIS " + (isGoal ? "GOAL" : "PURCHASE") + "?");
        commit(); render(); break;
      }
      case "del-o": {
        if (!window.confirm("DELETE THIS " + (kind === "goal" ? "GOAL" : "PURCHASE") + " AND ITS HISTORY?")) break;
        if (kind === "goal") d.goals = d.goals.filter(function (x) { return x.id !== id; });
        else d.purchases = d.purchases.filter(function (x) { return x.id !== id; });
        commit(); render(); break;
      }
      case "apply-area": case "apply-all": {
        var wks2 = C.monthWeeks(curYm, d.week_start), sugAreas = {};
        if (a === "apply-area") sugAreas[id] = +el.getAttribute("data-amt");
        else {
          var pa = planAlloc(d, K.monthTotals(d, curYm));
          if (pa.pool < 0) { note("POOL IS NEGATIVE - FIX BILLS/SAVINGS FIRST."); break; }
          d.areas.forEach(function (ar, i) { sugAreas[ar.id] = pa.alloc[i]; });
        }
        d.areas.forEach(function (ar) {
          if (typeof sugAreas[ar.id] !== "number") return;
          var parts = M.splitC(sugAreas[ar.id], wks2.length);
          wks2.forEach(function (w, i2) { var wd = ensureWeek(C.iso(w)); wd.budgets = wd.budgets || {}; wd.budgets[ar.id] = parts[i2]; });
        });
        commit(); render(); break;
      }
      case "add-income": {
        if (d.income.length >= CAP.income) { note("MAX " + CAP.income + " INCOME LINES."); break; }
        var il = getVal("vgb-inc-label"), ic = M.parseC(getVal("vgb-inc-amount"));
        if (!il || ic <= 0) { note("LABEL AND AMOUNT REQUIRED."); break; }
        d.income.push({ id: X.uid("inc"), label: il, amount_c: ic, day: Math.max(1, Math.min(31, +getVal("vgb-inc-day") || 1)), kind: "other" });
        commit(); render(); break;
      }
      case "del-income": d.income = d.income.filter(function (x) { return x.id !== id; }); commit(); render(); break;
      case "add-bill": {
        if (d.bills.length >= CAP.bills) { note("MAX " + CAP.bills + " BILLS."); break; }
        var bl = getVal("vgb-bill-label"), bc = M.parseC(getVal("vgb-bill-amount"));
        if (!bl || bc <= 0) { note("NAME AND AMOUNT REQUIRED."); break; }
        var fx = appRoot.querySelector("#vgb-bill-fixed");
        d.bills.push({ id: X.uid("bill"), label: bl, amount_c: bc, day: Math.max(1, Math.min(31, +getVal("vgb-bill-day") || 1)), cycle: +getVal("vgb-bill-cycle") || 1, fixed: !!(fx && fx.checked) });
        commit(); render(); break;
      }
      case "del-bill": d.bills = d.bills.filter(function (x) { return x.id !== id; }); commit(); render(); break;
      case "add-area": {
        if (d.areas.length >= CAP.areas) { note("MAX " + CAP.areas + " AREAS."); break; }
        var al = getVal("vgb-area-label"), am = M.parseC(getVal("vgb-area-monthly"));
        if (!al || am <= 0) { note("NAME AND MONTHLY AMOUNT REQUIRED."); break; }
        d.areas.push({ id: X.uid("area"), label: al, monthly_c: am, weight: Math.max(1, +getVal("vgb-area-weight") || 1) });
        commit(); render(); break;
      }
      case "del-area": d.areas = d.areas.filter(function (x) { return x.id !== id; }); commit(); render(); break;
      case "save-prefs": {
        var newWs = +appRoot.querySelector("#vgb-ws").value;
        if (newWs !== d.week_start) {
          try { localStorage.setItem(BAK, JSON.stringify(store)); } catch (e) {}
          var rekeyed = 0, oldWeeks = d.weeks; d.weeks = {};
          Object.keys(oldWeeks).forEach(function (wk) {
            var mid = C.addDays(C.parseISO(wk), 3), nk = C.wkey(mid, newWs);
            if (nk !== wk) rekeyed++;
            d.weeks[nk] = oldWeeks[wk];
          });
          d.week_start = newWs;
          commit();
          note("WEEK-START CHANGED. " + rekeyed + " WEEK RECORDS WERE RE-KEYED. A BACKUP WAS TAKEN FIRST.");
        }
        var curEl = appRoot.querySelector("#vgb-cur"); if (curEl && curEl.value) d.currency = curEl.value;
        var spEl = appRoot.querySelector("#vgb-sp"); if (spEl) d.savings_percent = Math.max(0, Math.min(100, +spEl.value || 0));
        var obEl = appRoot.querySelector("#vgb-ob"); if (obEl) d.opening_balance_c = M.parseC(obEl.value);
        commit(); render(); break;
      }
      case "export": {
        var blob = new Blob([JSON.stringify(d, null, 1)], { type: "application/json" });
        var aEl = document.createElement("a");
        aEl.href = URL.createObjectURL(blob); aEl.download = store.active.replace(/[^a-z0-9_-]/gi, "_") + "-budget.json";
        document.body.appendChild(aEl); aEl.click(); document.body.removeChild(aEl);
        break;
      }
      case "reset-demo":
        if (!window.confirm("RESET THIS PLAN? EVERYTHING IN IT IS REMOVED. EXPORT FIRST IF UNSURE.")) break;
        store.plans[store.active] = X.blankPlanDoc(); commit(); tab = "week"; render(); break;
      case "new-plan": {
        var np = (getVal("vgb-newplan") || "").trim();
        if (!np || Object.keys(store.plans).length >= CAP.plans || store.plans[np]) { note("NEED A NEW, UNIQUE PLAN NAME (MAX " + CAP.plans + ")."); break; }
        store.plans[np] = X.blankPlanDoc(); store.active = np; commit(); tab = "week"; render(); break;
      }
      case "dup-plan": {
        var dp = (getVal("vgb-newplan") || "").trim();
        if (!dp || store.plans[dp] || Object.keys(store.plans).length >= CAP.plans) { note("NEED A NEW, UNIQUE PLAN NAME."); break; }
        var copy = JSON.parse(JSON.stringify(d));
        copy.weeks = {}; copy.months = {};
        copy.goals.forEach(function (g) { g.events = []; });
        copy.purchases.forEach(function (p) { p.events = []; p.status = "saving"; p.actual_cost_c = null; });
        store.plans[dp] = copy; store.active = dp; commit(); render(); break;
      }
      case "run-setup": wiz = { step: 0 }; render(); break;
      case "wz-next": case "wz-skip": wiz.step++; render(); break;
      case "wz-back": wiz.step--; render(); break;
      case "wz-finish": d.setup_done = true; commit(); wiz = null; runAutoFeed(); tab = "week"; render(); break;
      case "wz-add-income": {
        if (d.income.length >= CAP.income) { note("MAX " + CAP.income + "."); break; }
        var wl = getVal("wz-inc-label"), wc = M.parseC(getVal("wz-inc-amount"));
        if (!wl || wc <= 0) { note("LABEL AND AMOUNT REQUIRED."); break; }
        d.income.push({ id: X.uid("inc"), label: wl, amount_c: wc, day: +getVal("wz-inc-day") || 1, kind: "other" });
        commit(); render(); break;
      }
      case "wz-add-bill": {
        if (d.bills.length >= CAP.bills) { note("MAX " + CAP.bills + "."); break; }
        var wb = getVal("wz-bill-label"), wbA = M.parseC(getVal("wz-bill-amount"));
        if (!wb || wbA <= 0) { note("NAME AND AMOUNT REQUIRED."); break; }
        d.bills.push({ id: X.uid("bill"), label: wb, amount_c: wbA, day: +getVal("wz-bill-day") || 1, cycle: 1, fixed: false });
        commit(); render(); break;
      }
      case "wz-add-area": {
        if (d.areas.length >= CAP.areas) { note("MAX " + CAP.areas + "."); break; }
        var wa = getVal("wz-area-label"), waC = M.parseC(getVal("wz-area-monthly"));
        if (!wa || waC <= 0) { note("NAME AND AMOUNT REQUIRED."); break; }
        d.areas.push({ id: X.uid("area"), label: wa, monthly_c: waC, weight: 15 });
        commit(); render(); break;
      }
      case "wz-add-goal": {
        if (d.goals.length >= CAP.goals) { note("MAX " + CAP.goals + "."); break; }
        var wg = getVal("wz-goal-label"), wgC = M.parseC(getVal("wz-goal-target"));
        if (!wg || wgC <= 0) { note("NAME AND TARGET REQUIRED."); break; }
        d.goals.push({ id: X.uid("goal"), label: wg, target_c: wgC, deadline: null, weekly_c: null, auto_feed: true, events: [] });
        commit(); render(); break;
      }
      case "wz-add-purchase": {
        if (d.purchases.length >= CAP.purchases) { note("MAX " + CAP.purchases + "."); break; }
        var wp = getVal("wz-pur-label"), wpC = M.parseC(getVal("wz-pur-cost"));
        if (!wp || wpC <= 0) { note("NAME AND COST REQUIRED."); break; }
        d.purchases.push({ id: X.uid("pur"), label: wp, est_cost_c: wpC, deadline: null, weekly_c: null, auto_feed: true, status: "saving", events: [], actual_cost_c: null });
        commit(); render(); break;
      }
    }
  }

  function onChange(ev) {
    var el = ev.target;
    if (el.id === "vgb-plan") { store.active = el.value; commit(); render(); }
    if (el.id === "vgb-import") {
      var f = el.files && el.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var obj = JSON.parse(fr.result);
          if (!obj || obj.version !== 2 || !X.validDoc(obj)) { note("IMPORT REJECTED: NOT A VALID v2 PLAN. CURRENT PLAN UNCHANGED."); return; }
          try { localStorage.setItem(BAK, JSON.stringify(store)); } catch (e) {}
          store.plans[store.active] = obj; commit(); render();
          note("IMPORT OK. A BACKUP OF THE PREVIOUS PLAN WAS TAKEN.");
        } catch (e) { note("IMPORT REJECTED: FILE IS NOT READABLE JSON. CURRENT PLAN UNCHANGED."); }
      };
      fr.readAsText(f);
    }
  }
  function onBlur(ev) {
    var el = ev.target;
    if (el.getAttribute && el.getAttribute("data-action") === "set-budget") {
      var areaId = el.getAttribute("data-id"), v = M.parseC(el.value);
      var wk = ensureWeek(curWk);
      if (!String(el.value).trim()) delete wk.budgets[areaId];
      else wk.budgets[areaId] = v;
      commit(); render();
    }
    if (el.id === "wz-sp") { doc().savings_percent = Math.max(0, Math.min(100, +el.value || 0)); commit(); }
  }

  function boot() {
    appRoot = document.getElementById("vgdemo");
    if (!appRoot) return;
    appRoot.className = "vgb-app";
    curYm = todayIso().slice(0, 7);
    curWk = todayWk();
    runAutoFeed();
    appRoot.addEventListener("click", onClick);
    appRoot.addEventListener("change", onChange);
    appRoot.addEventListener("blur", onBlur, true);
    render();
    window.__vge = {
      M: M, C: C, K: K, doc: doc, core: X,
      setWk: setWk, setTab: function (t) { tab = t; wiz = null; render(); },
      setCurYm: function (ym) { curYm = ym; },
      render: render, runAutoFeed: runAutoFeed,
      raw: function () { return localStorage.getItem(STORE); },
      keys: { store: STORE, active: AKEY, bak: BAK, corrupt: CORRUPT, v1: V1KEY },
      migratedNote: function () { return migratedNote; },
      seed: function (fn) { fn(doc()); commit(); render(); }
    };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
