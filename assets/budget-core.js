/* Budget Planner v2 - CORE ENGINE (pure: no DOM). Loaded before budget-app.js.
   Exposes window.__vgeCore = {M,C,K,schema,migrateV1}. All money = integer cents. */
(function () {
  "use strict";
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function parseISO(s) { var p = String(s || "").split("-"); if (p.length !== 3) return null; var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); return isNaN(d) ? null : d; }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate() + n); return x; }
  function uid(p) { return p + "_" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }

  var CAP = { income: 3, bills: 20, areas: 10, goals: 10, purchases: 10, plans: 10 };

  var M = {};
  M.parseC = function (v) {
    if (v == null) return 0;
    var s = String(v).replace(/[^0-9.\-]/g, "");
    if (!s || s === "-" || s === "." || s === "-.") return 0;
    var neg = s.charAt(0) === "-"; s = s.replace(/^-/, "");
    var parts = s.split("."); if (parts.length > 2) parts = [parts[0], parts.slice(1).join("")];
    var whole = parseInt(parts[0] || "0", 10); if (isNaN(whole)) whole = 0;
    var frac = (parts[1] || "").slice(0, 2); while (frac.length < 2) frac += "0";
    var c = whole * 100 + (parseInt(frac, 10) || 0);
    return neg ? -c : c;
  };
  M.fmt = function (c, sym) {
    c = Math.round(c || 0); sym = sym || "$";
    var neg = c < 0; c = Math.abs(c);
    var s = String(Math.floor(c / 100)), out = "";
    while (s.length > 3) { out = "," + s.slice(-3) + out; s = s.slice(0, -3); }
    return (neg ? "-" : "") + sym + s + out + "." + pad(c % 100);
  };
  M.splitC = function (total, n) {
    if (n <= 0) return [];
    var base = Math.floor(total / n), rem = total - base * n, out = [];
    for (var i = 0; i < n; i++) out.push(base + (i < rem ? 1 : 0));
    return out;
  };

  var C = {};
  C.pad = pad; C.iso = iso; C.parseISO = parseISO; C.addDays = addDays;
  C.weekStart = function (d, ws) { var x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() - ws + 7) % 7)); x.setUTCHours(0, 0, 0, 0); return x; };
  C.wkey = function (d, ws) { return iso(C.weekStart(d, ws)); };
  C.monthWeeks = function (ym, ws) {
    var p = ym.split("-"), first = new Date(Date.UTC(+p[0], +p[1] - 1, 1)), last = new Date(Date.UTC(+p[0], +p[1], 0)), out = [], w = C.weekStart(first, ws);
    while (w.getTime() <= last.getTime()) { out.push(new Date(w.getTime())); w = addDays(w, 7); }
    return out;
  };
  C.dueDate = function (day, ym) {
    var p = ym.split("-"), max = new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate();
    return ym + "-" + pad(Math.max(1, Math.min(day || 1, max)));
  };
  C.monthDiff = function (a, b) { var pa = a.split("-"), pb = b.split("-"); return (+pb[0] - +pa[0]) * 12 + (+pb[1] - +pa[1]); };
  C.cycleApplies = function (anchor, ym, every) { every = every || 1; if (every <= 1) return true; var d = C.monthDiff(anchor || ym, ym); return d >= 0 && d % every === 0; };
  C.weeksBetween = function (aIso, bIso) { var a = parseISO(aIso), b = parseISO(bIso); if (!a || !b) return 0; return Math.round((b - a) / 86400000 / 7); };
  C.inRange = function (dateIso, wkIso) { var d = parseISO(dateIso), w = parseISO(wkIso); if (!d || !w) return false; return d >= w && d < addDays(w, 7); };
  var MN = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
  var MN3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  C.label = function (ym) { var p = ym.split("-"); return MN[(+p[1]) - 1] + " " + p[0]; };
  C.wkLabel = function (wkIso) {
    var a = parseISO(wkIso), b = addDays(a, 6);
    return MN3[a.getUTCMonth()] + " " + a.getUTCDate() + " - " + (b.getUTCMonth() !== a.getUTCMonth() ? MN3[b.getUTCMonth()] + " " : "") + b.getUTCDate();
  };

  function blankPlanDoc() {
    return {
      version: 2, setup_done: false, week_start: 0, currency: "$", savings_percent: 10,
      start_month: iso(new Date()).slice(0, 7), opening_balance_c: 0,
      income: [], bills: [], areas: [], goals: [], purchases: [],
      months: {}, weeks: {}
    };
  }
  function validDoc(d) {
    if (!d || typeof d !== "object" || d.version !== 2) return false;
    if ([0, 1, 6].indexOf(d.week_start) < 0) d.week_start = 0;
    d.income = Array.isArray(d.income) ? d.income.slice(0, CAP.income) : [];
    d.bills = Array.isArray(d.bills) ? d.bills.slice(0, CAP.bills) : [];
    d.areas = Array.isArray(d.areas) ? d.areas.slice(0, CAP.areas) : [];
    d.goals = Array.isArray(d.goals) ? d.goals.slice(0, CAP.goals) : [];
    d.purchases = Array.isArray(d.purchases) ? d.purchases.slice(0, CAP.purchases) : [];
    d.months = d.months && typeof d.months === "object" ? d.months : {};
    d.weeks = d.weeks && typeof d.weeks === "object" ? d.weeks : {};
    if (typeof d.savings_percent !== "number" || d.savings_percent < 0 || d.savings_percent > 100) d.savings_percent = 0;
    if (typeof d.opening_balance_c !== "number") d.opening_balance_c = 0;
    if (!/^\d{4}-\d{2}$/.test(d.start_month || "")) d.start_month = iso(new Date()).slice(0, 7);
    if (typeof d.currency !== "string" || !d.currency) d.currency = "$";
    d.income.forEach(function (r) { r.id = r.id || uid("inc"); r.amount_c = Math.max(0, Math.round(r.amount_c || 0)); var di = +r.day; if (!isFinite(di)) di = 1; r.day = Math.max(1, Math.min(31, di)); });
    d.bills.forEach(function (b) { b.id = b.id || uid("bill"); b.amount_c = Math.max(0, Math.round(b.amount_c || 0)); var db = +b.day; if (!isFinite(db)) db = 1; b.day = Math.max(1, Math.min(31, db)); b.cycle = [1, 2, 3, 6, 12].indexOf(+b.cycle) >= 0 ? +b.cycle : 1; });
    d.areas.forEach(function (a) { a.id = a.id || uid("area"); a.monthly_c = Math.max(0, Math.round(a.monthly_c || 0)); a.weight = +a.weight || 1; });
    return true;
  }

  function migrateV1(v1all, activeName) {
    var out = { version: 2, plans: {}, active: activeName || "My plan" };
    var profiles = (v1all && v1all.profiles) || {};
    var names = Object.keys(profiles);
    if (!names.length) return null;
    names.forEach(function (name) {
      var v1 = profiles[name]; if (!v1 || !v1.settings) return;
      var s = v1.settings, d = blankPlanDoc();
      d.currency = s.currency || "$";
      d.savings_percent = Math.max(0, Math.min(100, +s.savings_percent || 0));
      if (/^\d{4}-\d{2}$/.test(s.start_month || "")) d.start_month = s.start_month;
      d.setup_done = !!s.setup_done;
      (s.income || []).forEach(function (r) {
        if (+r.amount > 0) d.income.push({ id: uid("inc"), label: r.label || "Income", amount_c: M.parseC(r.amount), day: +r.day || 1, kind: "other" });
      });
      d.income = d.income.slice(0, CAP.income);
      (s.categories || []).forEach(function (c) {
        if (c.enabled === false) return;
        if (c.group === "bill" || c.group === "fixed") {
          d.bills.push({ id: c.id || uid("bill"), label: c.label || "Bill", amount_c: M.parseC(c.amount), day: +c.due_day || 1, cycle: +c.every || 1, fixed: c.group === "fixed" });
        } else if (c.group === "goal") {
          var mc = +c.amount > 0 ? M.parseC(c.amount) : (c.target ? Math.round(+c.target) * 100 : 0);
          d.areas.push({ id: c.id || uid("area"), label: c.label || "Area", monthly_c: mc, weight: +c.weight || 1 });
        }
      });
      d.bills = d.bills.slice(0, CAP.bills); d.areas = d.areas.slice(0, CAP.areas);
      var months = v1.months || {};
      Object.keys(months).forEach(function (ym) {
        var m = months[ym] || {};
        if (!/^\d{4}-\d{2}$/.test(ym)) return;
        if (!d.months[ym]) d.months[ym] = { income_overrides: [], bill_overrides: {}, notes: "" };
        (m.gigs || []).forEach(function (g) {
          d.months[ym].income_overrides.push({ id: uid("one"), label: g.label || "One-off", amount_c: M.parseC(g.amount), day: +g.day || 1 });
        });
        var cats = m.cats || {};
        Object.keys(cats).forEach(function (cid) {
          var st = cats[cid] || {};
          (st.entries || []).forEach(function (e) {
            var dateIso = /^\d{4}-\d{2}-\d{2}$/.test(e.date || "") ? e.date : ym + "-01";
            var wk = C.wkey(parseISO(dateIso), 0);
            if (!d.weeks[wk]) d.weeks[wk] = { budgets: {}, actuals: [], income_received: [] };
            d.weeks[wk].actuals.push({ id: uid("act"), cat_id: String(cid).replace(/_$/, ""), label: String(cid).replace(/_$/, ""), amount_c: M.parseC(e.amount), note: e.note || "", at: dateIso });
          });
        });
      });
      validDoc(d);
      out.plans[name] = d;
    });
    if (!Object.keys(out.plans).length) return null;
    if (!out.plans[out.active]) out.active = Object.keys(out.plans)[0];
    return out;
  }

  var K = {};
  K.monthIncome = function (d, ym) {
    var out = [];
    d.income.forEach(function (r) { if (r.amount_c > 0) out.push({ id: r.id, label: r.label, amount_c: r.amount_c, date: C.dueDate(r.day, ym), kind: r.kind || "other", recurring: true }); });
    var mo = d.months[ym];
    if (mo && Array.isArray(mo.income_overrides)) mo.income_overrides.forEach(function (r) { if (r.amount_c > 0) out.push({ id: r.id, label: r.label, amount_c: r.amount_c, date: C.dueDate(r.day, ym), kind: "one-off", recurring: false }); });
    return out;
  };
  K.monthBills = function (d, ym) {
    var out = [];
    d.bills.forEach(function (b) {
      if (b.amount_c <= 0) return;
      if (!C.cycleApplies(d.start_month, ym, b.cycle)) return;
      var ov = d.months[ym] && d.months[ym].bill_overrides;
      var amt = ov && typeof ov[b.id] === "number" ? ov[b.id] : b.amount_c;
      if (amt <= 0) return;
      out.push({ id: b.id, label: b.label, amount_c: amt, date: C.dueDate(b.day, ym), fixed: !!b.fixed, cycle: b.cycle });
    });
    return out;
  };
  K.monthTotals = function (d, ym) {
    var inc = K.monthIncome(d, ym), incC = inc.reduce(function (s, r) { return s + r.amount_c; }, 0);
    var bills = K.monthBills(d, ym), billsC = bills.reduce(function (s, r) { return s + r.amount_c; }, 0);
    var savC = Math.round(incC * d.savings_percent / 100);
    return { income: inc, incomeC: incC, bills: bills, billsC: billsC, savingsC: savC };
  };
  K.suggestedWeekly = function (d, ym) {
    var ws = d.week_start, wks = C.monthWeeks(ym, ws), out = {};
    d.areas.forEach(function (a) {
      var parts = M.splitC(a.monthly_c, wks.length);
      out[a.id] = {};
      wks.forEach(function (w, i) { out[a.id][iso(w)] = parts[i]; });
    });
    return out;
  };
  K.weekBudget = function (d, wk, areaId, suggested) {
    var w = d.weeks[wk];
    if (w && w.budgets && typeof w.budgets[areaId] === "number") return w.budgets[areaId];
    var sm = suggested && suggested[areaId];
    return sm && typeof sm[wk] === "number" ? sm[wk] : 0;
  };
  K.contributionEvents = function (d) {
    var out = [];
    d.goals.forEach(function (g) { (g.events || []).forEach(function (e) { out.push({ at: e.at, amount_c: e.amount_c, src: e.src || "manual", kind: "goal", id: e.id }); }); });
    d.purchases.forEach(function (p) { (p.events || []).forEach(function (e) { out.push({ at: e.at, amount_c: e.amount_c, src: e.src || "manual", kind: "purchase", id: e.id }); }); });
    return out;
  };
  K.carryIn = function (d, wk) {
    var c = d.opening_balance_c || 0, wkStart = parseISO(wk), seen = {};
    function consider(isoDate) {
      if (!/^\d{4}-\d{2}/.test(isoDate || "")) return;
      var w = C.wkey(parseISO(isoDate.slice(0, 10)), d.week_start);
      if (!w || w === wk || seen[w]) return;
      if (parseISO(w) >= wkStart) return;
      seen[w] = 1;
    }
    Object.keys(d.weeks).forEach(function (w) {
      var wd = d.weeks[w] || {};
      if ((wd.income_received || []).length || (wd.actuals || []).length) consider(w);
    });
    K.contributionEvents(d).forEach(function (e) { consider(e.at); });
    var earliest = null;
    Object.keys(seen).forEach(function (w) { if (!earliest || w < earliest) earliest = w; });
    if (!earliest && /^\d{4}-\d{2}$/.test(d.start_month || "")) earliest = C.wkey(parseISO(d.start_month + "-01"), d.week_start);
    if (earliest && parseISO(earliest) < wkStart) {
      var wcur = parseISO(earliest);
      for (var wg = 0; wg < 520 && wcur < wkStart; wg++, wcur = C.addDays(wcur, 7)) {
        var wkx = C.wkey(wcur, d.week_start);
        if (wkx && wkx !== wk) seen[wkx] = 1;
      }
    }
    Object.keys(seen).forEach(function (w) {
      var ym = w.slice(0, 7);
      var billsC = K.monthBills(d, ym).filter(function (r) { return C.inRange(r.date, w); }).reduce(function (s, r) { return s + r.amount_c; }, 0);
      var wd = d.weeks[w] || {};
      var arr = (wd.income_received || []).reduce(function (s, r) { return s + r.amount_c; }, 0);
      var act = (wd.actuals || []).reduce(function (s, r) { return s + r.amount_c; }, 0);
      var con = K.contributionEvents(d).filter(function (e) { return C.inRange(e.at, w); }).reduce(function (s, e) { return s + e.amount_c; }, 0);
      c += arr - billsC - act - con;
    });
    return c;
  };
  K.weekData = function (d, wk, ymHint) {
    var ym = ymHint || wk.slice(0, 7);
    var income = K.monthIncome(d, ym).filter(function (r) { return C.inRange(r.date, wk); });
    var bills = K.monthBills(d, ym).filter(function (r) { return C.inRange(r.date, wk); });
    var sug = K.suggestedWeekly(d, ym);
    var w = d.weeks[wk] || {};
    var actuals = (w.actuals || []).slice(), received = (w.income_received || []).slice();
    var arrivedC = received.reduce(function (s, r) { return s + r.amount_c; }, 0);
    var actualsC = actuals.reduce(function (s, e) { return s + e.amount_c; }, 0);
    var billsC = bills.reduce(function (s, r) { return s + r.amount_c; }, 0);
    var budgets = {}, budgetsC = 0, edited = 0;
    d.areas.forEach(function (a) {
      var v = K.weekBudget(d, wk, a.id, sug);
      budgets[a.id] = v; budgetsC += v;
      if (w.budgets && typeof w.budgets[a.id] === "number") edited++;
    });
    var expected = income.map(function (r) {
      var rec = received.filter(function (x) { return x.income_id === r.id; });
      var got = rec.reduce(function (s, x) { return s + x.amount_c; }, 0);
      var state = got === 0 ? "AWAITING" : got < r.amount_c ? "PARTIAL" : got > r.amount_c ? "OVERPAID" : "RECEIVED";
      return { src: r, expected_c: r.amount_c, received_c: got, state: state, events: rec };
    });
    var carry = K.carryIn(d, wk);
    var spendable = arrivedC + carry - billsC - budgetsC;
    return {
      wk: wk, income: income, expected: expected, received: received, arrivedC: arrivedC,
      expectedC: income.reduce(function (s, r) { return s + r.amount_c; }, 0),
      bills: bills, billsC: billsC, actuals: actuals, actualsC: actualsC,
      suggested: sug, budgets: budgets, budgetsC: budgetsC, editedAreas: edited,
      carryC: carry, spendableC: spendable, overC: spendable < 0 ? -spendable : 0
    };
  };
  K.goalSaved = function (g) { return (g.events || []).reduce(function (s, e) { return s + e.amount_c; }, 0); };
  K.purchaseSaved = function (p) {
    var v = (p.events || []).reduce(function (s, e) { return s + e.amount_c; }, 0);
    if (p.status === "bought" && p.actual_cost_c) v -= p.actual_cost_c;
    return v;
  };
  K.suggestWeekly = function (ws, o, todayWkIso) {
    var target = o.target_c || o.est_cost_c, saved = o.events ? (o.kind === "purchase" ? K.purchaseSaved(o) : K.goalSaved(o)) : 0;
    if (typeof o.weekly_c === "number" && o.weekly_c > 0) return o.weekly_c;
    var rem = target - saved;
    if (!o.deadline || rem <= 0) return null;
    var weeks = C.weeksBetween(todayWkIso, C.wkey(parseISO(o.deadline), ws)) + 1;
    if (weeks < 1) weeks = 1;
    return Math.ceil(rem / weeks);
  };

  window.__vgeCore = { M: M, C: C, K: K, CAP: CAP, blankPlanDoc: blankPlanDoc, validDoc: validDoc, migrateV1: migrateV1, uid: uid };
})();
