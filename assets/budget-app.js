/* Budget Planner demo - client only. All data lives in this browser's localStorage.
   No fetch, no framework, no external dependencies. All markup is rendered inside #vgdemo. */
(function () {
  var mount = document.getElementById("vgdemo");
  if (!mount) return;

  var SKEY = "vgbudget_demo_v1", AKEY = "vgbudget_demo_active";
  var CUR = "$";
  var CAD = ["weekly", "bi-weekly", "monthly", "every 2 months", "every 3 months", "every 6 months", "yearly"];
  var WORD_CYCLE = { "weekly": 1, "bi-weekly": 1, "monthly": 1, "every 2 months": 2, "every 3 months": 3, "every 6 months": 6, "yearly": 12 };
  var CYCLE_WORDS = { 1: "monthly", 2: "every 2 months", 3: "every 3 months", 6: "every 6 months", 12: "yearly" };
  var GROUPS = ["bill", "fixed", "goal"];

  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) {
    var v = Number(n || 0);
    return CUR + v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function num(v, d) { var x = Number(v); return isFinite(x) ? x : (d || 0); }
  function uid() { return Math.random().toString(36).slice(2, 14); }
  function thisYM() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
  function idx(ym) { var p = ym.split("-"); return parseInt(p[0], 10) * 12 + parseInt(p[1], 10) - 1; }
  function shift(ym, n) { var q = idx(ym) + n; return String(Math.floor(q / 12)).padStart(4, "0") + "-" + String((q % 12) + 1).padStart(2, "0"); }
  function labelOf(ym) {
    var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return names[parseInt(ym.slice(5), 10) - 1] + " " + ym.slice(0, 4);
  }
  function daysIn(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5); return new Date(y, m, 0).getDate(); }
  function weeksOf(ym) { return Math.ceil(daysIn(ym) / 7); }
  function weekRange(ym, n) { return [1 + (n - 1) * 7, Math.min(n * 7, daysIn(ym))]; }
  function cycleApplies(anchor, ym, every) { return (idx(ym) - idx(anchor || ym)) % (every || 1) === 0; }
  function everyOf(c) {
    var w = WORD_CYCLE[c.cadence];
    var e = [1, 2, 3, 6, 12].indexOf(c.every) >= 0 ? c.every : null;
    if (c.group === "fixed") return e !== null ? e : (w || 1);
    if (w) return w;
    return e || 1;
  }
  function occurrences(ym, c) {
    var e = everyOf(c);
    if (e > 1) return cycleApplies(c.anchor || data.settings.start_month, ym, e) ? [1] : [];
    if (c.cadence === "weekly" || c.cadence === "bi-weekly") {
      var due = Math.min(Math.max(+c.due_day || 1, 1), 7), step = c.cadence === "weekly" ? 7 : 14, out = [];
      for (var d = due; d <= daysIn(ym); d += step) out.push(d);
      return out;
    }
    return [1];
  }

  var CATS = [
    ["rent", "Rent", "bill", "monthly", 1], ["electric", "Electric", "bill", "monthly", 1],
    ["gas", "Gas (utility)", "bill", "monthly", 1], ["water", "Water", "bill", "monthly", 1],
    ["internet", "Internet", "bill", "monthly", 1], ["phone", "Phone", "bill", "monthly", 1],
    ["insurance", "Insurance", "fixed", "every 6 months", 6], ["repairs", "Vehicle repairs", "fixed", "every 3 months", 3],
    ["gas_fillups", "Fuel", "goal", "monthly", 1], ["household", "Household items", "goal", "monthly", 1],
    ["groceries", "Groceries", "goal", "monthly", 1], ["entertainment", "Entertainment", "goal", "monthly", 1],
    ["eating_out", "Out to eat", "goal", "monthly", 1]
  ];
  function defaultCategories() {
    return CATS.map(function (c) {
      var goal = c[2] === "goal";
      return {
        id: c[0], label: c[1], group: c[2], cadence: c[3], every: c[4],
        amount: 0, due_day: 1, target: c[0] === "groceries" ? 900 : 0, weight: 1,
        weekly_split: goal, enabled: true,
        anchor: data && data.settings ? data.settings.start_month : thisYM()
      };
    });
  }
  function blankData() {
    data = { settings: {} };
    var s = {
      currency: "$", savings_percent: 10, start_month: thisYM(), setup_done: false,
      income: [
        { slot: 1, label: "Primary income", amount: 0, day: 1 },
        { slot: 2, label: "Second income", amount: 0, day: 1 },
        { slot: 3, label: "Third income", amount: 0, day: 1 }
      ],
      gig_templates: [{ label: "Lyft driving", amount: 0, cadence: "weekly" }, { label: "Other work", amount: 0, cadence: "monthly" }],
      categories: []
    };
    data.settings = s;
    s.categories = defaultCategories();
    data.months = {};
    return data;
  }

  /* ---------- storage: one record per named plan, all in this browser ---------- */
  function loadAll() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(SKEY) || "null"); } catch (e) { raw = null; }
    if (!raw || typeof raw !== "object" || !raw.profiles) raw = { profiles: {} };
    return raw;
  }
  function save() {
    var all = loadAll();
    all.profiles[active] = data;
    try {
      localStorage.setItem(SKEY, JSON.stringify(all));
      localStorage.setItem(AKEY, active);
    } catch (e) { /* storage full or blocked - app keeps working in memory */ }
  }
  var all = loadAll();
  var names = Object.keys(all.profiles);
  var active = localStorage.getItem(AKEY) || names[0] || "My plan";
  if (!all.profiles[active]) { all.profiles[active] = null; }
  var data = all.profiles[active] || blankData();
  if (!data.settings || !data.settings.categories || !data.settings.categories.length) data = blankData();
  data.months = data.months || {};
  var month = thisYM(), tab = "plan";

  function monthData(ym) {
    if (!data.months[ym]) data.months[ym] = { gigs: [], cats: {} };
    var m = data.months[ym];
    m.gigs = m.gigs || []; m.cats = m.cats || {};
    return m;
  }
  function catState(ym, id) {
    var m = monthData(ym);
    if (!m.cats[id]) m.cats[id] = { paid: false, occ_paid: [], entries: [] };
    var c = m.cats[id];
    c.entries = c.entries || []; c.occ_paid = c.occ_paid || [];
    return c;
  }
  function cats(group) {
    return (data.settings.categories || []).filter(function (c) {
      return c.enabled !== false && (!group || c.group === group);
    });
  }

  /* ---------- the maths: recurring income applies to every month ---------- */
  function recurringTotal() {
    return (data.settings.income || []).reduce(function (s, r) { return s + num(r.amount); }, 0);
  }
  function compute(ym) {
    var m = monthData(ym), anchor = data.settings.start_month;
    var recurring = recurringTotal(), gigs = m.gigs || [];
    var gigsTotal = gigs.reduce(function (s, g) { return s + num(g.amount); }, 0);
    var income = recurring + gigsTotal;
    var pct = num(data.settings.savings_percent, 0);
    var savings = Math.round(income * pct) / 100;
    var weeks = weeksOf(ym), bills = [], fixed = [], goals = [], ob = 0;
    cats("bill").forEach(function (c) {
      var occ = occurrences(ym, c), st = catState(ym, c.id);
      var paidCount = occ.length > 1 ? st.occ_paid.filter(Boolean).length : (st.paid ? 1 : 0);
      var unpaid = occ.length > 0 ? Math.round(c.amount * (occ.length - paidCount) * 100) / 100 : 0;
      ob += unpaid;
      bills.push({ id: c.id, label: c.label, cadence: c.cadence, amount: c.amount, occurrences: occ.length,
        paid_count: paidCount, unpaid: unpaid, paid: paidCount >= occ.length && occ.length > 0,
        occ_days: occ, occ_paid: st.occ_paid, whole_paid: !!st.paid, entries: st.entries });
    });
    cats("fixed").forEach(function (c) {
      var due = cycleApplies(anchor, ym, everyOf(c)), st = catState(ym, c.id);
      fixed.push({ id: c.id, label: c.label, cadence: CYCLE_WORDS[everyOf(c)] || c.cadence, due: due,
        amount: due ? c.amount : 0, entries: st.entries });
      if (due) ob += Math.round(c.amount * 100) / 100;
    });
    cats("goal").forEach(function (c) {
      var target = num(c.target || c.amount, 0);
      if (target <= 0) return;
      var st = catState(ym, c.id), spent = 0;
      st.entries.forEach(function (e) { spent += num(e.amount); });
      spent = Math.round(spent * 100) / 100;
      var wrows = [];
      if (c.weekly_split) {
        var per = Math.floor((target / weeks) * 100) / 100;
        for (var n = 1; n <= weeks; n++) {
          var rng = weekRange(ym, n), ws = 0;
          st.entries.forEach(function (e) {
            var d = parseInt(String(e.date || "").slice(8), 10);
            if (e.date && e.date.slice(0, 7) === ym && d >= rng[0] && d <= rng[1]) ws += num(e.amount);
          });
          ws = Math.round(ws * 100) / 100;
          wrows.push({ n: n, allowance: per, spent: ws, left: Math.round((per - ws) * 100) / 100 });
        }
      }
      var wtotal = wrows.reduce(function (s, w) { return s + w.allowance; }, 0);
      goals.push({ id: c.id, label: c.label, target: target, budget: c.weekly_split ? Math.round(wtotal * 100) / 100 : target,
        spent: spent, left: Math.round(((c.weekly_split ? wtotal : target) - spent) * 100) / 100,
        weekly: c.weekly_split, weeks: wrows, entries: st.entries });
    });
    var gt = goals.reduce(function (s, g) { return s + g.budget; }, 0);
    var available = Math.round((income - ob - savings) * 100) / 100;
    return {
      ym: ym, label: labelOf(ym), weeks: weeks, income: income, recurring: recurring, gigs: gigs, gigsTotal: gigsTotal,
      bills: bills, fixed: fixed, ob: Math.round(ob * 100) / 100, savings: savings, percent: pct,
      goals: goals, gt: Math.round(gt * 100) / 100, available: available,
      unallocated: Math.round((available - gt) * 100) / 100,
      shortfall: Math.max(0, Math.round(-available * 100) / 100),
      weekAllowance: goals.reduce(function (s, g) { return s + (g.weeks || []).reduce(function (a, w) { return a + w.allowance; }, 0); }, 0)
    };
  }

  /* ---------- UI ---------- */
  CUR = data.settings.currency || "$";
  mount.innerHTML = [
    '<div class="vgb-head">',
    '<div class="vgb-title"><b>BUDGET PLANNER</b><span class="vgb-tag">BROWSER-SAVED DEMO</span></div>',
    '<div class="vgb-plans"><label for="vgb-plan">Plan</label><select id="vgb-plan"></select>',
    '<input id="vgb-newplan" placeholder="New plan name" aria-label="New plan name">',
    '<button data-action="newplan">Start plan</button></div>',
    '<div class="vgb-monthnav"><button data-action="prev">Previous</button><b id="vgb-month"></b><button data-action="next">Next</button></div>',
    '<nav class="vgb-tabs"><button data-action="tab" data-tab="plan" class="on">PLAN</button>',
    '<button data-action="tab" data-tab="month">MONTH</button>',
    '<button data-action="tab" data-tab="settings">SETTINGS</button>',
    '<button data-action="tab" data-tab="history">HISTORY</button>',
    '<button data-action="tab" data-tab="planner">PLANNER</button></nav>',
    '</div>',
    '<main class="vgb-main">',
    '<section id="vgb-plan-sec"><div class="vgb-kpis" id="vgb-kpis"></div><div id="vgb-warn"></div>',
    '<div class="vgb-chart" id="vgb-planchart"></div><div class="vgb-legend" id="vgb-planlegend"></div>',
    '<div class="vgb-cols"><article class="vgb-card"><h3>Income (set once, every month)</h3><div id="vgb-income"></div>',
    '<h3 class="vgb-sub">Bills due this month</h3><div id="vgb-bills"></div></article>',
    '<article class="vgb-card"><h3>Spending goals</h3><div id="vgb-goals"></div>',
    '<h3 class="vgb-sub">Weekly allowance</h3><div class="vgb-weeks" id="vgb-weeks"></div>',
    '<div class="vgb-row"><span>Savings slice (' + esc(data.settings.savings_percent) + '%)</span><b class="gold" id="vgb-sav"></b></div></article></div></section>',
    '<section id="vgb-month-sec" hidden><div class="vgb-kpis" id="vgb-mtotals"></div>',
    '<article class="vgb-card"><h3>Recurring income</h3><div id="vgb-mincome"></div><p class="vgb-dim">Edit recurring income in SETTINGS. It applies to every month automatically.</p></article>',
    '<article class="vgb-card"><h3>Odd jobs this month</h3><div id="vgb-gigs"></div>',
    '<div class="vgb-inline"><input id="vgb-gig-label" placeholder="Job label"><input id="vgb-gig-amount" type="number" min="0" step="0.01" placeholder="Amount">',
    '<input id="vgb-gig-day" type="number" min="1" max="31" value="1" placeholder="Day"><button data-action="add-gig">Add job</button></div></article>',
    '<article class="vgb-card"><h3>Bills and spending status</h3><div id="vgb-status"></div>',
    '<h3 class="vgb-sub">Add a spend</h3><div class="vgb-inline"><select id="vgb-entry-cat"></select>',
    '<input id="vgb-entry-amount" type="number" min="0" step="0.01" placeholder="Amount">',
    '<input id="vgb-entry-date" placeholder="YYYY-MM-DD"><input id="vgb-entry-note" placeholder="Note">',
    '<button data-action="add-entry">Add spend</button></div></article></section>',
    '<section id="vgb-settings-sec" hidden><article class="vgb-card"><h3>Recurring income - used for every month</h3><div id="vgb-income-edit"></div></article>',
    '<article class="vgb-card"><h3>Plan settings</h3><div id="vgb-settings"></div>',
    '<div class="vgb-inline"><button data-action="save-settings">Save settings</button><button data-action="run-setup">Run setup again</button>',
    '<button data-action="delete-month">Delete this month</button><button data-action="reset-plan">Reset this plan</button></div>',
    '<p id="vgb-setnote" class="vgb-dim"></p></article>',
    '<article class="vgb-card"><h3>Categories</h3><div id="vgb-cats"></div></article></section>',
    '<section id="vgb-history-sec" hidden><article class="vgb-card"><h3>Month history</h3><div id="vgb-history"></div>',
    '<h3 class="vgb-sub">Twelve-month view</h3><div class="vgb-chart" id="vgb-trend"></div></article></section>',
    '<section id="vgb-planner-sec" hidden>',
    '<article class="vgb-card"><h3>Where the month goes</h3><div class="vgb-chart" id="vgb-waterfall"></div>',
    '<div class="vgb-legend" id="vgb-legend"></div></article>',
    '<article class="vgb-card"><h3>Suggested budget for each area</h3>',
    '<p class="vgb-dim">Income minus the bills due this month, minus the savings slice. That is the money the areas below can be funded from - suggestions come from your own numbers, never from a template.</p>',
    '<div id="vgb-plan-note"></div><div class="vgb-grid" id="vgb-planner"></div>',
    '<div class="vgb-inline"><button data-action="apply-all">Apply all suggestions</button>',
    '<button data-action="reset-suggest">Restore suggestions</button></div></article>',
    '<article class="vgb-card"><h3>Next twelve months</h3><div class="vgb-chart" id="vgb-forecast"></div>',
    '<p class="vgb-dim">Same recurring income and the same recurring bills, projected forward. Months you have not opened yet show the plan, not your spending.</p></article>',
    '</section>',
    '</main>',
    '<div class="vgb-wizard" id="vgb-wiz" hidden><div class="vgb-wizbox"><h3 id="vgb-wiztitle">Setup</h3>',
    '<div id="vgb-wizbody"></div><div class="vgb-wizfoot"><button data-action="wiz-back">Back</button>',
    '<span id="vgb-wizstep"></span><button data-action="wiz-next">Continue</button></div></div></div>'
  ].join("");

  var $ = function (s) { return mount.querySelector(s); };
  function field(label, key, value, type) {
    return '<div class="vgb-field"><label for="vgb-f-' + esc(key) + '">' + esc(label) + '</label>' +
      '<input id="vgb-f-' + esc(key) + '" data-key="' + esc(key) + '" type="' + (type || "text") + '" value="' + esc(value) + '"></div>';
  }
  function selectField(label, key, value, options) {
    var list = options.slice();
    if (list.indexOf(value) < 0) list.unshift(value);
    return '<div class="vgb-field"><label for="vgb-f-' + esc(key) + '">' + esc(label) + '</label><select id="vgb-f-' + esc(key) + '" data-key="' + esc(key) + '">' +
      list.map(function (o) { return '<option value="' + esc(o) + '"' + (o === value ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") +
      "</select></div>";
  }
  function checkRow(label, key, on) {
    return '<label class="vgb-check"><input type="checkbox" data-key="' + esc(key) + '"' + (on ? " checked" : "") + ">" + esc(label) + "</label>";
  }
  function entries(list) {
    if (!list || !list.length) return "";
    return '<div class="vgb-entries">' + list.map(function (e) {
      return '<div class="vgb-row"><span>' + money(e.amount) + " " + esc(e.note || "") + '</span>' +
        '<span class="vgb-right"><small class="vgb-dim">' + esc(e.date || "") + "</small>" +
        '<button data-action="del-entry" data-id="' + esc(e.id || "") + '" data-cat="' + esc(e.cat || "") + '">x</button></span></div>';
    }).join("") + "</div>";
  }

  function paintPlans() {
    var opts = Object.keys(all.profiles).map(function (n) {
      return '<option value="' + esc(n) + '"' + (n === active ? " selected" : "") + ">" + esc(n) + "</option>";
    }).join("");
    if (Object.keys(all.profiles).indexOf(active) < 0) opts = '<option value="' + esc(active) + '" selected>' + esc(active) + "</option>" + opts;
    $("#vgb-plan").innerHTML = opts;
  }

  function kpis(el, rows) {
    el.innerHTML = rows.map(function (r) {
      return '<div class="vgb-kpi"><label>' + esc(r[0]) + '</label><b class="' + (r[2] || "") + '">' + money(r[1]) + "</b></div>";
    }).join("");
  }
  function pill(on, txt) { return '<span class="vgb-pill ' + (on ? "paid" : "unpaid") + '">' + esc(txt) + "</span>"; }

  function render() {
    CUR = data.settings.currency || "$";
    var p = compute(month);
    paintPlans();
    $("#vgb-month").textContent = p.label;
    mount.querySelectorAll(".vgb-tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.tab === tab); });
    mount.querySelectorAll("main > section").forEach(function (s) { s.hidden = s.id !== "vgb-" + tab + "-sec"; });

    kpis($("#vgb-kpis"), [["Money in", p.income, "pos"], ["Bills due", p.ob, "neg"], ["Savings slice", p.savings, "gold"], ["Left to spend", p.available, p.available < 0 ? "neg" : "pos"]]);
    $("#vgb-warn").innerHTML = p.shortfall > 0 ? '<p class="vgb-warn">Shortfall: bills, savings and goals exceed income by ' + money(p.shortfall) + ".</p>" : "";
    var inc = (data.settings.income || []).filter(function (r) { return num(r.amount) > 0; }).map(function (r) {
      return { label: r.label, amount: r.amount, day: r.day };
    }).concat(p.gigs.map(function (g) { return { label: g.label + " (odd job)", amount: g.amount, day: g.day }; }));
    $("#vgb-income").innerHTML = inc.length ? inc.map(function (r) {
      return '<div class="vgb-row"><span>' + esc(r.label) + ' <small class="vgb-dim">day ' + esc(r.day || 1) + "</small></span><b class=\"pos\">" + money(r.amount) + "</b></div>";
    }).join("") : '<p class="vgb-dim">No income set yet - add it in SETTINGS and it will apply to every month.</p>';
    $("#vgb-bills").innerHTML = p.bills.map(function (b) {
      return '<div class="vgb-row"><span>' + esc(b.label) + ' <small class="vgb-dim">' + esc(b.cadence) + (b.occurrences ? " / " + b.occurrences + " due" : " / not due") + "</small></span><b>" + money(b.amount) + "</b>" +
        (b.occurrences ? pill(b.paid, b.paid_count + " of " + b.occurrences + " paid") : "") + "</div>";
    }).join("") + p.fixed.map(function (f) {
      return '<div class="vgb-row"><span>' + esc(f.label) + ' <small class="vgb-dim">' + esc(f.cadence) + (f.due ? " due this month" : " not this month") + "</small></span><b>" + money(f.amount) + "</b></div>";
    }).join("");
    $("#vgb-goals").innerHTML = p.goals.map(function (g) {
      return '<div class="vgb-row"><div style="flex:1"><b>' + esc(g.label) + '</b><div class="vgb-bar"><i style="width:' +
        Math.max(0, Math.min(100, g.budget ? g.spent / g.budget * 100 : 0)) + '%"></i></div></div><span class="vgb-right">' + money(g.spent) +
        " / " + money(g.budget) + (g.weekly ? ' <small class="vgb-dim">week ' + money(g.weeks.length ? g.weeks[0].allowance : 0) + "</small>" : "") + "</span></div>";
    }).join("") || '<p class="vgb-dim">No goals set. Add goal amounts in SETTINGS.</p>';
    var weekRows = [];
    p.goals.forEach(function (g) { (g.weeks || []).forEach(function (w) { weekRows[g.id] = weekRows[g.id] || []; weekRows[g.id].push(w); }); });
    var strip = "";
    for (var n = 1; n <= p.weeks; n++) {
      var a = 0, s = 0;
      Object.keys(weekRows).forEach(function (id) { var w = weekRows[id][n - 1]; if (w) { a += w.allowance; s += w.spent; } });
      strip += '<div class="vgb-week"><b>Week ' + n + "</b>Plan " + money(a) + "<br>Spent " + money(s) + "<br>Left " + money(a - s) + "</div>";
    }
    $("#vgb-weeks").innerHTML = strip;
    $("#vgb-sav").textContent = money(p.savings);

    kpis($("#vgb-mtotals"), [["Income", p.income], ["Owed", p.ob], ["Goal budgets", p.gt], ["Left to spend", p.available]]);
    $("#vgb-mincome").innerHTML = (data.settings.income || []).map(function (r) {
      return '<div class="vgb-row"><span>' + esc(r.label) + '</span><b>' + money(r.amount) + "</b></div>";
    }).join("");
    $("#vgb-gigs").innerHTML = p.gigs.length ? p.gigs.map(function (g) {
      return '<div class="vgb-row"><span>' + esc(g.label) + ' <small class="vgb-dim">day ' + esc(g.day || 1) + "</small></span><b>" + money(g.amount) +
        '</b><button data-action="del-gig" data-id="' + esc(g.id) + '">Delete</button></div>';
    }).join("") : '<p class="vgb-dim">No odd jobs this month.</p>';
    $("#vgb-status").innerHTML = p.bills.map(function (b) {
      var occ = (b.occ_days || []).map(function (d, i) {
        return checkRow("Occurrence " + (i + 1) + " (day " + d + ")", b.id + "_occ_" + (i + 1), !!b.occ_paid[i]);
      }).join("");
      return '<div class="vgb-row"><span>' + esc(b.label) + " " + money(b.amount) + ' <small class="vgb-dim">' + esc(b.cadence) + "</small></span>" +
        pill(b.paid, b.paid_count + " of " + Math.max(1, b.occurrences) + " paid") + "</div>" +
        (b.occurrences > 1 ? occ : checkRow("Whole bill paid", b.id + "_paid", b.whole_paid)) + entries(b.entries);
    }).join("") + p.goals.map(function (g) {
      return '<div class="vgb-row"><span>' + esc(g.label) + ": " + money(g.spent) + " spent / " + money(g.left) + " left</span>" +
        (g.weekly ? '<span class="vgb-right">' + (g.weeks || []).map(function (w) { return "W" + w.n + " " + money(w.allowance) + " / " + money(w.spent); }).join("<br>") + "</span>" : "") +
        "</div>" + entries(g.entries.map(function (e) { return Object.assign({}, e, { cat: g.id }); }));
    }).join("");
    $("#vgb-entry-cat").innerHTML = cats("goal").map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.label) + "</option>"; }).join("");
    var today = thisYM();
    $("#vgb-entry-date").value = month === today ? today + "-" + String(new Date().getDate()).padStart(2, "0") : month + "-01";

    $("#vgb-income-edit").innerHTML = (data.settings.income || []).map(function (r) {
      return '<div class="vgb-card"><b>Income slot ' + esc(r.slot) + "</b>" +
        field("Label", "inc_label_" + r.slot, r.label) +
        '<div class="vgb-inline">' + field("Amount", "inc_amount_" + r.slot, r.amount, "number") +
        field("Day received", "inc_day_" + r.slot, r.day || 1, "number") + "</div></div>";
    }).join("");
    CUR = data.settings.currency || "$";
    $("#vgb-settings").innerHTML = '<div class="vgb-inline">' + field("Currency symbol", "currency", data.settings.currency, "text") +
      field("Savings percent", "savings_percent", data.settings.savings_percent, "number") + "</div>" +
      '<p class="vgb-dim">Recurring income above is applied to every month, including months created later. Odd jobs are one-off and only affect the month you add them in.</p>';
    $("#vgb-cats").innerHTML = (data.settings.categories || []).map(function (c) {
      return '<div class="vgb-card"><b>' + esc(c.label) + "</b>" + field("Label", "cat_label_" + c.id, c.label) +
        '<div class="vgb-inline">' + selectField("Group", "cat_group_" + c.id, c.group, GROUPS) +
        selectField("Cadence", "cat_cadence_" + c.id, c.cadence, CAD) + "</div>" +
        '<div class="vgb-inline">' + field(c.group === "goal" ? "Monthly goal" : "Planned amount", "cat_amount_" + c.id, c.group === "goal" ? (c.target || c.amount || 0) : c.amount, "number") +
        field("Due day (1-7 for weekly)", "cat_due_" + c.id, c.due_day || 1, "number") + "</div>" +
        checkRow("Weekly split", "cat_split_" + c.id, !!c.weekly_split) + checkRow("Enabled", "cat_enabled_" + c.id, c.enabled !== false) + "</div>";
    }).join("");
    renderHistory();
    renderPlanner();
    renderCharts(month, p);
  }

  function roundUp(v) { var n = Math.max(0, num(v, 0)); return n <= 0 ? 0 : Math.ceil(n / 10) * 10; }

  function renderHistory() {
    var keys = Object.keys(data.months).sort();
    $("#vgb-history").innerHTML = keys.length ? keys.map(function (ym) {
      var p = compute(ym);
      var spent = p.goals.reduce(function (s, g) { return s + g.spent; }, 0);
      return '<div class="vgb-row"><span><b>' + esc(ym) + '</b> <small class="vgb-dim">' + money(p.income) + " in / " + money(p.ob) + " owed / " + money(spent) + " spent</small></span>" +
        '<b class="' + (p.available < 0 ? "neg" : "pos") + '">' + money(p.available) + ' left</b><button data-action="open-month" data-ym="' + esc(ym) + '">Open</button></div>';
    }).join("") : '<p class="vgb-dim">No months recorded yet.</p>';
  }

  /* ---------- setup wizard: income is captured once, for every month ---------- */
  var step = 0, wizDraft = {};
  function wizOpen() { step = 0; wizDraft = {}; $("#vgb-wiz").hidden = false; wizDraw(); }
  function wizDraw() {
    wizApply();
    var titles = ["Bills", "Income", "Odd jobs", "Spending goals", "Review"];
    $("#vgb-wiztitle").textContent = "Setup: " + titles[step];
    $("#vgb-wizstep").textContent = "Step " + (step + 1) + " of 5";
    $("#vgb-wiz-next") ;
    var next = mount.querySelector('[data-action="wiz-next"]');
    next.textContent = step === 4 ? "Save setup" : "Continue";
    if (step === 0) {
      $("#vgb-wizbody").innerHTML = cats().filter(function (c) { return c.group === "bill" || c.group === "fixed"; }).map(function (c) {
        return '<div class="vgb-card"><b>' + esc(c.label) + "</b>" +
          '<div class="vgb-inline">' + selectField("Cadence", "wz_" + c.id + "_cadence", c.cadence, CAD) +
          field("Amount", "wz_" + c.id + "_amount", c.amount, "number") +
          field("Due day", "wz_" + c.id + "_due", c.due_day || 1, "number") + "</div></div>";
      }).join("");
    } else if (step === 1) {
      $("#vgb-wizbody").innerHTML = '<p class="vgb-dim">Enter your income once. These amounts are used for every month - you will never be asked again per month.</p>' +
        (data.settings.income || []).map(function (r) {
          return '<div class="vgb-card"><b>Income slot ' + esc(r.slot) + "</b>" + field("Label", "wz_inc_label_" + r.slot, r.label) +
            '<div class="vgb-inline">' + field("Amount", "wz_inc_amount_" + r.slot, r.amount, "number") +
            field("Day", "wz_inc_day_" + r.slot, r.day || 1, "number") + "</div></div>";
        }).join("");
    } else if (step === 2) {
      $("#vgb-wizbody").innerHTML = '<p class="vgb-dim">Optional standing odd-job template. Odd jobs you add in the Month tab are one-off.</p>' +
        field("Odd job label", "wz_gig_label", (data.settings.gig_templates || [{}])[0].label || "") +
        field("Typical amount", "wz_gig_amount", (data.settings.gig_templates || [{}])[0].amount || 0, "number");
    } else if (step === 3) {
      $("#vgb-wizbody").innerHTML = cats("goal").map(function (c) {
        var t = c.target || c.amount || 0;
        return field(c.label + " monthly amount", "wz_" + c.id + "_target", t, "number") +
          '<p class="vgb-dim">Per week across ' + weeksOf(month) + " weeks: " + money(t / weeksOf(month)) + "</p>";
      }).join("");
    } else {
      var p = compute(month);
      $("#vgb-wizbody").innerHTML = '<p class="vgb-dim">Review before saving. Income is stored once and reused for every month.</p>' +
        '<div class="vgb-row"><span>Income (every month)</span><b class="pos">' + money(p.income) + "</b></div>" +
        '<div class="vgb-row"><span>Bills and fixed costs</span><b class="neg">' + money(p.ob) + "</b></div>" +
        '<div class="vgb-row"><span>Savings slice</span><b class="gold">' + money(p.savings) + "</b></div>" +
        '<div class="vgb-row"><span>Left for goals</span><b>' + money(p.available) + "</b></div>";
    }
  }
  function wizGrab() {
    mount.querySelectorAll('#vgb-wizbody [data-key]').forEach(function (i) {
      wizDraft[i.dataset.key] = i.type === "number" ? num(i.value, 0) : i.value;
    });
  }
  /* Apply the wizard draft into the plan settings. Runs on EVERY step change,
     not only at the end: what you already typed is real data, so the Review
     step shows the numbers you entered and a closed tab keeps them. */
  function wizApply() {
    wizGrab();
    (data.settings.categories || []).forEach(function (c) {
      var k = "wz_" + c.id + "_amount";
      if (wizDraft[k] !== undefined) { if (c.group === "goal") c.target = wizDraft[k]; else c.amount = wizDraft[k]; }
      var kk = "wz_" + c.id + "_target";
      if (wizDraft[kk] !== undefined) c.target = wizDraft[kk];
      var kc = "wz_" + c.id + "_cadence";
      if (wizDraft[kc] !== undefined && CAD.indexOf(wizDraft[kc]) >= 0) {
        c.cadence = wizDraft[kc]; c.every = WORD_CYCLE[c.cadence]; c.anchor = data.settings.start_month;
      }
      var kd = "wz_" + c.id + "_due";
      if (wizDraft[kd] !== undefined) c.due_day = Math.min(Math.max(wizDraft[kd], 1), 31);
    });
    (data.settings.income || []).forEach(function (r) {
      var a = wizDraft["wz_inc_amount_" + r.slot];
      if (a !== undefined) r.amount = a;
      if (wizDraft["wz_inc_label_" + r.slot] !== undefined) r.label = wizDraft["wz_inc_label_" + r.slot];
      if (wizDraft["wz_inc_day_" + r.slot] !== undefined) r.day = Math.min(Math.max(wizDraft["wz_inc_day_" + r.slot], 1), 31);
    });
    var gl = wizDraft["wz_gig_label"], ga = wizDraft["wz_gig_amount"];
    if (gl !== undefined && String(gl).trim()) data.settings.gig_templates[0] = { label: gl, amount: num(ga, 0), cadence: "weekly" };
  }
  function wizFinish() {
    wizApply();
    data.settings.setup_done = true;
    save();
    $("#vgb-wiz").hidden = true;
    render();
  }

  /* ---------- charts (window.vgBudgetCharts is optional by design) ---------- */
  var CHARTS = window.vgBudgetCharts || null;
  var GOAL_KIND = { groceries: "food", eating_out: "eat", entertainment: "fun", gas_fillups: "fuel", household: "home" };
  var GOAL_COLOR = { food: "var(--cyan,#00d9ff)", eat: "var(--violet,#8b5cf6)", fun: "var(--vgb-gold,#ffb347)", fuel: "var(--vgb-pos,#3fe0a0)", home: "var(--vgb-dim,#7d90a8)" };

  function legendHTML(items) {
    return items.map(function (s) {
      return '<span class="vgb-lg"><i style="background:' + s.color + '"></i>' + esc(s.label) +
        " <b>" + money(s.value) + "</b></span>";
    }).join("");
  }

  function trendMonths(from, count) {
    var out = [];
    for (var i = 0; i < count; i++) {
      var ym = shift(from, i - Math.floor(count / 2));
      if (count % 2 === 0) ym = shift(from, i - count / 2);
      var p = compute(ym);
      out.push({ ym: ym, income: p.income, bills: p.ob, spent: p.goals.reduce(function (s, g) { return s + g.spent; }, 0), savings: p.savings });
    }
    return out;
  }

  function renderCharts(ym, p) {
    if (!CHARTS) return;
    try {
      var segs = [{ label: "Bills", value: p.ob, kind: "bill" }, { label: "Savings", value: p.savings, kind: "savings" },
        { label: "Spending areas", value: p.gt, kind: "goal" }, { label: "Left over", value: Math.max(0, p.unallocated), kind: "left" }];
      if (p.shortfall > 0) segs = segs.slice(0, 3).concat([{ label: "Short by", value: p.shortfall, kind: "short" }]);
      var bar = CHARTS.allocationBar({ currency: CUR, total: Math.max(p.income, p.ob + p.savings + p.gt), segments: segs });
      if (bar) {
        $("#vgb-planchart").innerHTML = bar;
        $("#vgb-planlegend").innerHTML = legendHTML(segs.map(function (s) {
          return { label: s.label, value: s.value, color: s.kind === "bill" ? "var(--vgb-neg,#ff5d5d)" : s.kind === "savings" ? "var(--vgb-gold,#ffb347)" : s.kind === "goal" ? "var(--violet,#8b5cf6)" : s.kind === "short" ? "var(--vgb-neg,#ff5d5d)" : "var(--vgb-pos,#3fe0a0)" };
        }));
      } else { $("#vgb-planchart").innerHTML = ""; $("#vgb-planlegend").innerHTML = ""; }

      var wf = CHARTS.waterfall({ currency: CUR, total: p.income, deductions: [
        { label: "Bills", value: p.ob, kind: "bill" }, { label: "Savings", value: p.savings, kind: "savings" },
        { label: "Spending areas", value: p.gt, kind: "goal" }] });
      $("#vgb-waterfall").innerHTML = wf || "";
      $("#vgb-legend").innerHTML = legendHTML([
        { label: "Income", value: p.income, color: "var(--vgb-pos,#3fe0a0)" },
        { label: "Bills", value: p.ob, color: "var(--vgb-neg,#ff5d5d)" },
        { label: "Savings", value: p.savings, color: "var(--vgb-gold,#ffb347)" },
        { label: "Spending areas", value: p.gt, color: "var(--violet,#8b5cf6)" },
        { label: p.unallocated < 0 ? "Short by" : "Left over", value: Math.abs(p.unallocated), color: p.unallocated < 0 ? "var(--vgb-neg,#ff5d5d)" : "var(--vgb-pos,#3fe0a0)" }]);

      var items = p.goals.map(function (g) { return { label: g.label, budget: g.budget, spent: g.spent }; });
      var rings = items.length ? CHARTS.categoryRings({ currency: CUR, items: items }) : "";
      $("#vgb-goals").insertAdjacentHTML("afterbegin", rings || "");

      var hist = Object.keys(data.months).sort().slice(-12);
      if (hist.length > 1) {
        var hm = hist.map(function (ym2) { var q = compute(ym2); return { ym: ym2, income: q.income, bills: q.ob, spent: q.goals.reduce(function (s, g) { return s + g.spent; }, 0), savings: q.savings }; });
        $("#vgb-trend").innerHTML = CHARTS.monthlyTrend({ currency: CUR, months: hm, current: ym }) || "";
      } else {
        $("#vgb-trend").innerHTML = '<p class="vgb-dim">Open two months and the trend appears here.</p>';
      }
      $("#vgb-forecast").innerHTML = CHARTS.monthlyTrend({ currency: CUR, months: trendMonths(ym, 12), current: ym }) || "";
    } catch (e) { /* charts are decoration - the app must keep working without them */ }
  }

  /* ---------- planner: budget every area from income minus bills ---------- */
  var DEFAULT_WEIGHT = { groceries: 40, eating_out: 15, entertainment: 15, gas_fillups: 15, household: 15 };

  function suggestAllocation(ym) {
    var p = compute(ym);
    var goalCats = cats("goal").filter(function (c) { return c.enabled !== false; });
    var weightSum = goalCats.reduce(function (s, c) { return s + (num(c.suggest_weight) || DEFAULT_WEIGHT[c.id] || 10); }, 0);
    var pool = Math.round(Math.max(0, p.available) * 100) / 100;
    var out = [], running = 0;
    goalCats.forEach(function (c, i) {
      var w = num(c.suggest_weight) || DEFAULT_WEIGHT[c.id] || 10;
      var s = pool <= 0 ? 0 : (i === goalCats.length - 1 ? Math.round((pool - running) * 100) / 100 : Math.round((pool * w / Math.max(1, weightSum)) * 100) / 100);
      running = Math.round((running + s) * 100) / 100;
      out.push({ id: c.id, label: c.label, current: Math.round(num(c.target || c.amount, 0) * 100) / 100, suggest: s,
        weight: w, kind: GOAL_KIND[c.id] || "home", color: GOAL_COLOR[GOAL_KIND[c.id]] || GOAL_COLOR.home,
        weekly: c.weekly_split, weeks: weeksOf(ym) });
    });
    return { rows: out, pool: pool, p: p };
  }

  function renderPlanner() {
    var s = suggestAllocation(month), p = s.p;
    var note = "";
    if (p.income <= 0) {
      note = '<p class="vgb-warn">No income set yet. Set it once in the setup or in SETTINGS and every area gets budgeted from it.</p>';
    } else if (p.available < 0) {
      note = '<p class="vgb-warn">Bills and the savings slice already exceed income by ' + money(-p.available) +
        ". The areas cannot be funded this month - reduce a bill, lower the savings percent, or add income.</p>";
    } else {
      note = '<p class="vgb-dim">Funding pool for the areas this month: <b class="pos">' + money(s.pool) +
        "</b> (" + money(p.income) + " in, " + money(p.ob) + " bills, " + money(p.savings) + " savings).</p>";
    }
    $("#vgb-plan-note").innerHTML = note;
    $("#vgb-planner").innerHTML = s.rows.map(function (r) {
      var delta = Math.round((r.suggest - r.current) * 100) / 100;
      return '<div class="vgb-area"><div class="vgb-area-top"><b>' + esc(r.label) + "</b>" +
        '<span class="vgb-pill" style="color:' + r.color + ';border-color:' + r.color + '">' + esc(r.kind) + "</span></div>" +
        '<div class="vgb-area-figure"><label>Suggested</label><b style="color:' + r.color + '">' + money(r.suggest) + "</b></div>" +
        '<div class="vgb-bar"><i style="width:' + (s.pool > 0 ? Math.max(0, Math.min(100, r.suggest / s.pool * 100)) : 0) + '%"></i></div>' +
        '<p class="vgb-dim">' + (r.weekly ? "About " + money(Math.floor((r.suggest / r.weeks) * 100) / 100) + " a week across " + r.weeks + " weeks. " : "") +
        "Now in plan: " + money(r.current) + (delta ? " (" + (delta > 0 ? "+" : "-") + money(Math.abs(delta)) + ")" : "") + "</p>" +
        '<div class="vgb-inline"><input id="vgb-f-set_' + esc(r.id) + '" type="number" min="0" step="1" value="' + r.suggest + '" aria-label="Amount for ' + esc(r.label) + '">' +
        '<button data-action="apply-one" data-id="' + esc(r.id) + '">Apply</button></div></div>';
    }).join("");
  }

  function applyOne(id, value) {
    var c = (data.settings.categories || []).filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    c.target = Math.max(0, Math.round(num(value, 0) * 100) / 100);
    if (c.group !== "goal") c.group = "goal";
    save();
  }

  /* ---------- actions ---------- */
  function saveSettings() {
    var v = function (k) { return mount.querySelector('[data-key="' + k + '"]'); };
    if (v("currency")) data.settings.currency = v("currency").value || "$";
    if (v("savings_percent")) data.settings.savings_percent = Math.min(Math.max(num(v("savings_percent").value, 0), 0), 100);
    (data.settings.income || []).forEach(function (r) {
      var a = v("inc_amount_" + r.slot), l = v("inc_label_" + r.slot), d = v("inc_day_" + r.slot);
      if (a) r.amount = num(a.value, 0);
      if (l) r.label = l.value;
      if (d) r.day = Math.min(Math.max(num(d.value, 1), 1), 31);
    });
    (data.settings.categories || []).forEach(function (c) {
      var f;
      if ((f = v("cat_label_" + c.id))) c.label = f.value;
      if ((f = v("cat_group_" + c.id)) && GROUPS.indexOf(f.value) >= 0) c.group = f.value;
      if ((f = v("cat_cadence_" + c.id)) && CAD.indexOf(f.value) >= 0) { c.cadence = f.value; c.every = WORD_CYCLE[c.cadence]; c.anchor = data.settings.start_month; }
      if ((f = v("cat_amount_" + c.id))) { if (c.group === "goal") c.target = num(f.value, 0); else c.amount = num(f.value, 0); }
      if ((f = v("cat_due_" + c.id))) c.due_day = Math.min(Math.max(num(f.value, 1), 1), 31);
      if ((f = v("cat_split_" + c.id))) c.weekly_split = f.checked;
      if ((f = v("cat_enabled_" + c.id))) c.enabled = f.checked;
    });
    CUR = data.settings.currency || "$";
    save();
    $("#vgb-setnote").textContent = "Saved to this browser at " + new Date().toLocaleString() + ".";
    render();
  }

  mount.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-action]");
    if (!b) return;
    var a = b.dataset.action;
    if (a === "tab") { tab = b.dataset.tab; render(); }
    else if (a === "apply-one") { applyOne(b.dataset.id, $("#vgb-f-set_" + b.dataset.id).value); render(); }
    else if (a === "apply-all") { suggestAllocation(month).rows.forEach(function (r) { applyOne(r.id, r.suggest); }); render(); }
    else if (a === "reset-suggest") { render(); }
    else if (a === "prev") { month = shift(month, -1); render(); }
    else if (a === "next") { month = shift(month, 1); render(); }
    else if (a === "open-month") { month = b.dataset.ym; tab = "plan"; render(); }
    else if (a === "newplan") {
      var nm = ($("#vgb-newplan").value || "").trim();
      if (!nm) { $("#vgb-newplan").placeholder = "Type a name first"; return; }
      all = loadAll();
      all.profiles[nm] = null;
      active = nm;
      blankData();
      all.profiles[active] = data;
      save(); wizOpen(); render();
    }
    else if (a === "add-gig") {
      monthData(month).gigs.push({ id: uid(), label: $("#vgb-gig-label").value || "Odd job", amount: num($("#vgb-gig-amount").value, 0), day: num($("#vgb-gig-day").value, 1) });
      save(); render();
    }
    else if (a === "del-gig") {
      var m = monthData(month);
      m.gigs = m.gigs.filter(function (g) { return g.id !== b.dataset.id; });
      save(); render();
    }
    else if (a === "add-entry") {
      var cat = $("#vgb-entry-cat").value;
      if (!cat) return;
      var st = catState(month, cat);
      st.entries.push({ id: uid(), amount: num($("#vgb-entry-amount").value, 0), note: $("#vgb-entry-note").value || "", date: ($("#vgb-entry-date").value || month + "-01") });
      save(); render();
    }
    else if (a === "del-entry") {
      var st2 = catState(month, b.dataset.cat);
      st2.entries = st2.entries.filter(function (e) { return e.id !== b.dataset.id; });
      save(); render();
    }
    else if (a === "save-settings") saveSettings();
    else if (a === "run-setup") wizOpen();
    else if (a === "delete-month") {
      if (confirm("Delete " + month + " data? Recurring income stays set.")) { delete data.months[month]; save(); render(); }
    }
    else if (a === "reset-plan") {
      if (confirm("Reset this plan? Its data is removed from this browser only.")) {
        blankData(); all = loadAll(); all.profiles[active] = data; save(); wizOpen(); render();
      }
    }
    else if (a === "wiz-back") { if (step > 0) { wizApply(); save(); step--; wizDraw(); } }
    else if (a === "wiz-next") {
      if (step < 4) { wizApply(); save(); step++; wizDraw(); }
      else wizFinish();
    }
  });

  mount.addEventListener("change", function (ev) {
    var el = ev.target.closest("[data-key]");
    if (!el) {
      if (ev.target.id === "vgb-plan") {
        all = loadAll();
        active = ev.target.value;
        data = all.profiles[active] || blankData();
        if (!data.settings || !data.settings.categories || !data.settings.categories.length) data = blankData();
        data.months = data.months || {};
        all.profiles[active] = data;
        save();
        CUR = data.settings.currency || "$";
        render();
      }
      return;
    }
    var k = el.dataset.key;
    if (k.indexOf("_occ_") > 0) {
      var parts = k.split("_occ_"), cid = parts[0], n = parseInt(parts[1], 10);
      var st = catState(month, cid);
      st.occ_paid[n - 1] = el.checked;
      var cat = (data.settings.categories || []).filter(function (c) { return c.id === cid; })[0];
      st.paid = !!(cat && st.occ_paid.filter(Boolean).length >= occurrences(month, cat).length);
      save(); render();
    } else if (k.slice(-5) === "_paid") {
      catState(month, k.slice(0, -5)).paid = el.checked;
      save(); render();
    }
  });

  render();
  if (!data.settings.setup_done) wizOpen();

  window.__vgBudget = {
    keys: { store: SKEY, active: AKEY },
    get data() { return data; },
    compute: compute,
    recurringTotal: recurringTotal,
    shift: shift, cycleApplies: cycleApplies, weeksOf: weeksOf,
    setMonth: function (ym) { month = ym; render(); },
    raw: function () { return localStorage.getItem(SKEY); }
  };
})();
