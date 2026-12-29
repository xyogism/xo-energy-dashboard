/* Data shaping for the XO energy dashboard. Pure functions, no DOM. Runs in the browser and in Node (tests). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Shape = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MSTAR_SWITCH = 1.3, L_CEIL = 0.29, PREF_FROM = "2025-02-01"; // meponzi run_paper.py spec v3.1
  var PAPER_SEED = "2026-11-30";

  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function last(a) { return a.length ? a[a.length - 1] : null; }
  function monthEnd(ym) { var p = ym.split("-"); var d = new Date(Date.UTC(+p[0], +p[1], 0)); return d.toISOString().slice(0, 10); }
  function ts(d) { if (!d) return null; if (/^\d{4}-\d{2}$/.test(d)) d = monthEnd(d); return Date.parse(d.slice(0, 10) + "T00:00:00Z"); }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); var m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function byDate(k) { return function (a, b) { return String(a[k]).localeCompare(String(b[k])); }; }

  /* Panel 1: M vs M* and ln gap */
  function shapeMargin(resp, hashrateThrough) {
    var rows = (resp && resp.rows || []).filter(function (r) { return r.month; }).slice().sort(byDate("month"));
    var pts = rows.map(function (r) {
      var M = num(r.M), Ms = num(r.Mstar), g = num(r.gap_ln), P = num(r.price_month_end);
      return {
        month: r.month, t: ts(r.month), priceDate: r.price_date, provisional: r.partial_month === true,
        M: M, Mstar: Ms, gap: g, halflife: num(r.halflife_m), price: P, pel: num(r.p_el_usd_kwh), eta: num(r.eta_JTH),
        kwh: num(r.kWh_per_BTC), pelMethod: r.p_el_method, etaFlag: r.eta_basis_flag,
        fairPrice: (P != null && M && Ms) ? P * Ms / M : null,          // price at which M = M* (same kWh/BTC and power price)
        breakEven: (P != null && M) ? P / M : null,                     // M = 1: electricity cost per BTC
        pctVsFair: g != null ? Math.exp(g) - 1 : null,
        variants: { sinceO2: [num(r.Mstar_sinceO2), num(r.gap_ln_sinceO2)], rolling36: [num(r.Mstar_rolling36), num(r.gap_ln_rolling36)],
          rolling60: [num(r.Mstar_rolling60), num(r.gap_ln_rolling60)], cautious: [num(r.Mstar_cautious), num(r.gap_ln_cautious), num(r.M_cautious)],
          current: [num(r.Mstar_current), num(r.gap_ln_current), num(r.M_current)] }
      };
    });
    pts.forEach(function (p) {
      if (!p.provisional) return;
      p.priceThrough = p.priceDate || null;
      var me = monthEnd(p.month);
      p.hashrateThrough = hashrateThrough ? (hashrateThrough < me ? hashrateThrough : me) : null;
      p.note = "price through " + (p.priceThrough || "—") + ", hashrate through " + (p.hashrateThrough || "—");
    });
    var latest = last(pts);
    var final = null;
    for (var i = pts.length - 1; i >= 0; i--) if (!pts[i].provisional) { final = pts[i]; break; }
    return { exists: !!(resp && resp.meta && resp.meta.exists), points: pts, latest: latest, latestFinal: final,
      provisionalMonths: pts.filter(function (p) { return p.provisional; }).map(function (p) { return p.month; }) };
  }

  /* Panel 2: meponzi paper book */
  function shapePaper(resp) {
    var log = resp && resp.log || {}, st = resp && resp.state || {};
    var rows = (log.rows || []).filter(function (r) { return r.decision_date; }).slice().sort(byDate("decision_date"));
    var pts = rows.map(function (r) {
      return { date: r.decision_date, t: ts(r.decision_date), nav: num(r.nav), buyhold: num(r.nav_buyhold), static50: num(r.nav_static50),
        w: num(r.target_weight), prevW: num(r.prev_weight), wDiluted: num(r.diluted_target_weight), s4: num(r.score_s4),
        marginZ: num(r.margin_z), trendZ: num(r.trend), sw: r.switch, close: num(r.btc_close), fill: num(r.fill_price),
        btcQty: num(r.btc_qty), cash: num(r.cash), notional: num(r.trade_notional), costs: num(r.costs), yieldAcc: num(r.cash_yield_accrued),
        asof: r.data_asof || "" };
    });
    var s = st.data || null, lr = last(pts);
    var seeded = pts.length > 0 || !!(s && s.last_decision);
    var nextDecision = PAPER_SEED;
    if (lr) { var d = new Date(lr.t); nextDecision = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).toISOString().slice(0, 10); }
    var mismatch = null;
    if (lr && s && s.last_decision && s.last_decision !== lr.date) mismatch = "state.json last_decision " + s.last_decision + " vs log " + lr.date;
    return { logExists: !!(log.meta && log.meta.exists), stateExists: !!(st.meta && st.meta.exists), seeded: seeded, points: pts, latest: lr,
      state: s, stateNote: s && s.note || null, nextDecision: nextDecision, seedDate: PAPER_SEED, mismatch: mismatch,
      vs: lr && lr.nav != null ? { buyhold: lr.buyhold != null ? lr.nav / lr.buyhold - 1 : null, static50: lr.static50 != null ? lr.nav / lr.static50 - 1 : null } : null };
  }

  /* Panel 3: monthly scorecard (fixed schema from minunwello; blank = unavailable -> null) */
  var SCORE_COLS = ["run_date", "month", "predictions_scored", "hits", "misses", "M", "Mstar", "gap_ln", "gap_z", "s4_target_weight",
    "paper_month_return", "nav", "nav_buyhold", "nav_static50", "nav_tbill", "sharpe_running", "maxdd_running", "data_asof", "notes"];
  function shapeScorecard(resp) {
    var exists = !!(resp && resp.meta && resp.meta.exists);
    var cols = resp && resp.columns || [];
    var rows = (resp && resp.rows || []).filter(function (r) { return r.month || r.run_date; }).slice()
      .sort(function (a, b) { return String(a.month || "").localeCompare(String(b.month || "")) || String(a.run_date || "").localeCompare(String(b.run_date || "")); });
    var pts = rows.map(function (r) {
      var n = num(r.predictions_scored), h = num(r.hits);
      return { runDate: r.run_date == null ? null : String(r.run_date), month: r.month == null ? null : String(r.month), t: ts(r.month ? String(r.month) : String(r.run_date)),
        scored: n, hits: h, misses: num(r.misses), hitRate: (n && h != null) ? h / n : null,
        M: num(r.M), Mstar: num(r.Mstar), gap: num(r.gap_ln), gapZ: num(r.gap_z), w: num(r.s4_target_weight), ret: num(r.paper_month_return),
        nav: num(r.nav), buyhold: num(r.nav_buyhold), static50: num(r.nav_static50), tbill: num(r.nav_tbill),
        sharpe: num(r.sharpe_running), maxdd: num(r.maxdd_running), asof: r.data_asof == null ? null : String(r.data_asof), notes: r.notes == null ? null : String(r.notes) };
    });
    var missingCols = exists && cols.length ? SCORE_COLS.filter(function (c) { return cols.indexOf(c) < 0; }) : [];
    var extraCols = cols.filter(function (c) { return SCORE_COLS.indexOf(c) < 0; });
    var sum = function (k) { var v = pts.map(function (p) { return p[k]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, x) { return a + x; }, 0) : null; };
    var totScored = sum("scored"), totHits = sum("hits");
    return { exists: exists, empty: !exists || pts.length === 0, columns: cols, points: pts, latest: last(pts), firstExpected: "2026-12-01",
      missingCols: missingCols, extraCols: extraCols, schema: SCORE_COLS,
      totals: { scored: totScored, hits: totHits, misses: sum("misses"), hitRate: (totScored && totHits != null) ? totHits / totScored : null } };
  }

  /* Panel 4: Strategy / MSTR. Switch per meponzi spec: ON if mNAV > 1.3 or (date >= 2025-02-01 and L < 0.29). */
  function switchState(mnav, L, date) {
    var eq = mnav != null && mnav > MSTAR_SWITCH, pref = date >= PREF_FROM && L != null && L < L_CEIL;
    return { on: eq || pref, equity: eq, pref: pref };
  }
  function shapeTreasury(resp) {
    var pit = resp && resp.pit || {};
    var rows = (pit.rows || []).filter(function (r) { return r.date && (!r.company || r.company === "Strategy"); }).slice().sort(byDate("date"));
    var ratios = [], pts = [], prevEq = null, lastPxChange = null, flips = [], prevOn = null;
    rows.forEach(function (r) {
      var mn = num(r.mNAV), md = num(r.mNAV_diluted), L = num(r.leverage);
      if (mn && md) ratios.push(md / mn);
      var sw = switchState(mn, L, r.date);
      if (num(r.equity_close) !== prevEq) { lastPxChange = r.date; prevEq = num(r.equity_close); }
      if (prevOn !== null && sw.on !== prevOn) flips.push({ date: r.date, on: sw.on });
      prevOn = sw.on;
      pts.push({ date: r.date, t: ts(r.date), mNAV: mn, mNAVd: md, mNAVdItm: num(r.mNAV_diluted_itm), mNAVev: num(r.mNAV_ev), mNAVevD: num(r.mNAV_ev_diluted),
        L: L, btc: num(r.btc_held_known), debt: num(r.debt_known), pref: num(r.pref_known), shares: num(r.shares_known), sharesD: num(r.shares_diluted_known),
        btcPrice: num(r.btc_price), mstr: num(r.equity_close), btcNav: num(r.btc_nav), reserve: num(r.usd_reserve_known),
        lastEvent: r.last_known_event, dilutedStatus: r.diluted_status, on: sw.on, equityOn: sw.equity, prefOn: sw.pref });
    });
    var lt = last(pts), out = { exists: !!(pit.meta && pit.meta.exists), points: pts, latest: lt, flips: flips, lastPriceChange: lastPxChange, params: resp && resp.params && resp.params.data || null };
    if (lt) {
      var ratio = median(ratios);
      out.dilutedRatio = ratio;
      out.dilutedThreshold = ratio != null ? MSTAR_SWITCH * ratio : null;
      out.dilutedOn = (lt.mNAVd != null && out.dilutedThreshold != null && lt.mNAVd > out.dilutedThreshold) || lt.prefOn;
      out.resumeBtcAtL = (lt.debt != null && lt.pref != null && lt.btc) ? (lt.debt + lt.pref) / (L_CEIL * lt.btc) : null;   // BTC price where L = 0.29
      out.mstrForEquity = (lt.btcNav && lt.shares) ? MSTAR_SWITCH * lt.btcNav / lt.shares : null;                    // MSTR close for mNAV = 1.3 at the file's BTC price
      out.pricesStale = lastPxChange && lastPxChange < lt.date;
      out.thresholds = { mstar: MSTAR_SWITCH, Lc: L_CEIL, prefFrom: PREF_FROM };
    }
    return out;
  }

  /* File price age (calendar days from the last date the file's MSTR close changed to today) */
  function treasuryAge(T, todayISO) {
    if (!T || !T.lastPriceChange || !todayISO) return null;
    var age = Math.round((Date.parse(todayISO + "T00:00:00Z") - Date.parse(T.lastPriceChange + "T00:00:00Z")) / 864e5);
    return { priceDate: T.lastPriceChange, fileDate: T.latest ? T.latest.date : null, ageDays: age, stale: age >= 2 };
  }
  /* Live reprice: same formula as the file (mNAV = shares x MSTR close / (BTC held x BTC price); L = (debt + pref) / (BTC held x BTC price)),
     holdings/shares/debt/pref from the latest file row. Display only: the switch keeps using the file values. */
  function shapeLive(resp, T) {
    var out = { ok: false, btc: null, mstr: null, errors: [], cached: null, cacheAge: null };
    if (!resp || resp.__error) { out.errors.push(resp && resp.__error ? String(resp.__error) : "no live response"); return out; }
    out.errors = resp.errors || []; out.cached = !!resp.cached; out.cacheAge = num(resp.cache_age_s); out.fetched = resp.fetched_utc || null; out.ttl = num(resp.ttl_s);
    out.btc = resp.btc && num(resp.btc.price) != null ? resp.btc : null; out.mstr = resp.mstr && num(resp.mstr.price) != null ? resp.mstr : null;
    out.btcCross = (resp.btc_crosscheck || []).filter(function (q) { return num(q.price) != null; }).map(function (q) { return { source: q.source, price: q.price, diff: out.btc ? q.price / out.btc.price - 1 : null }; });
    var lt = T && T.latest;
    if (lt && out.btc && lt.btc) {
      var nav = lt.btc * out.btc.price;
      out.btcNav = nav;
      out.L = (lt.debt != null && lt.pref != null) ? (lt.debt + lt.pref) / nav : null;
      if (out.mstr && lt.shares) { out.mNAV = lt.shares * out.mstr.price / nav; out.mNAVd = lt.sharesD ? lt.sharesD * out.mstr.price / nav : null; }
      out.inputsFrom = lt.date;
    }
    out.ok = out.mNAV != null;
    return out;
  }

  /* Panel 5: inputs */
  function shapeInputs(resp) {
    resp = resp || {};
    var pw = (resp.power && resp.power.rows || []).slice().sort(byDate("date")).map(function (r) {
      return { date: r.date, t: ts(r.date), pel: num(r.usd_per_kwh), pelV5: num(r.p_el_v5), firms: num(r.n_firms_used), nPoints: num(r.n_points_known),
        newestPeriodEnd: r.newest_period_end, method: r.method, source: r.source, kwh: num(r.kWh_per_BTC), price: num(r.P), Mpit: num(r.M_pit), Mv5: num(r.M_v5) };
    });
    var eta = (resp.eta && resp.eta.rows || []).slice().sort(byDate("date")).map(function (r) {
      return { date: r.date, t: ts(r.date), current: num(r.eta_current), firstArchived: num(r.eta_first_archived), snapshot: num(r.eta_asof_snapshot),
        bridge: num(r.eta_asof_bridge), cautious: num(r.eta_asof_bridge_cautious), anchors: num(r.eta_asof_anchors_only), bridgeFirms: num(r.bridge_n_firms) };
    });
    var hrRows = (resp.hashrate && resp.hashrate.rows || []).slice().sort(byDate("date"));
    var hr = hrRows.map(function (r) {
      return { date: r.date, t: ts(r.date), hr: num(r.hashrate_EH_implied), hr7: num(r.hashrate_EH_implied_7d), hrMempool: num(r.hashrate_EH_mempool),
        blocks: num(r.blocks), difficulty: num(r.difficulty), subsidy: num(r.btc_subsidy), fees: num(r.fees_btc), mined: num(r.btc_mined), usable: r.usable_date };
    });
    // weekly sample for charts (every 7th day plus the last day)
    var hrWeekly = hr.filter(function (p, i) { return i % 7 === (hr.length - 1) % 7; });
    var lastHr = last(hr), d30 = hr.slice(-30), d30prev = hr.slice(-60, -30);
    function avg(a, k) { var v = a.map(function (p) { return p[k]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; }
    // month-end rows dated after today are month-to-date (e.g. 2026-11-30 on 2026-11-23)
    return { power: pw, eta: eta, hashrate: hr, hashrateWeekly: hrWeekly,
      latest: { power: last(pw), eta: last(eta), hashrate: lastHr, hr30: avg(d30, "hr"), hr30prev: avg(d30prev, "hr"), fees30: avg(d30, "fees"), mined30: avg(d30, "mined") },
      exists: { power: !!(resp.power && resp.power.meta && resp.power.meta.exists), eta: !!(resp.eta && resp.eta.meta && resp.eta.meta.exists), hashrate: !!(resp.hashrate && resp.hashrate.meta && resp.hashrate.meta.exists) } };
  }


  /* v5 model feed (xo_energy_model/feed, SPEC v5.0.1). Consumer rules (SPEC §1, §7): reject MAJOR != 5, reject schema failures,
     never show a non-ok horizon as numbers, never fill nulls. */
  var FEED_MAJOR = 6, FEED_GENERATION = "v5";
  var FEED_HORIZONS = ["4w", "8w", "13w", "26w", "55w", "1y", "2y", "3y", "4y"];
  var FEED_REQUIRED = ["model_version", "spec", "as_of", "period", "month_complete", "status", "status_reasons", "data_asof", "usage",
    "floor_percentiles", "floor_energy_now", "s4", "trend_rates_1to4y", "regime", "context", "record_type", "model_generation"];
  var FEED_STALE_DAYS = { btc_price: 3, hashrate: 7, treasury: 10, power_cost_latest_known: 400 }; // SPEC §3 (relative to as_of)
  var FLOOR_LABEL = { no_skill: "no skill (<3 months)", uncalibrated: "uncalibrated", stale: "stale", insufficient_history: "insufficient history" };
  function daysBetween(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5); }
  function isObj(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function validateFeed(d) {
    var p = [];
    if (!isObj(d)) return ["record is not a JSON object"];
    FEED_REQUIRED.forEach(function (k) { if (!(k in d)) p.push("missing field " + k); });
    if (typeof d.model_version === "string" && !/^\d+\.\d+\.\d+$/.test(d.model_version)) p.push("model_version not semver");
    if (["ok", "provisional", "stale"].indexOf(d.status) < 0) p.push("unknown status " + d.status);
    if ("model_generation" in d && d.model_generation !== FEED_GENERATION) p.push("model_generation " + d.model_generation + " (expected " + FEED_GENERATION + ")");
    if (!isObj(d.usage) || d.usage.internal_only !== true || d.usage.client_facing !== false) p.push("usage.internal_only/client_facing const failed");
    if (isObj(d.s4)) { ["weight_raw", "weight_smoothed"].forEach(function (k) { var v = d.s4[k]; if (v != null && (typeof v !== "number" || v < 0 || v > 1)) p.push("s4." + k + " out of range"); }); }
    else if ("s4" in d) p.push("s4 not an object");
    if (isObj(d.regime)) { if (["squeeze", "neutral", "rich", null].indexOf(d.regime.margin_regime) < 0) p.push("unknown margin_regime"); if (["low", "medium", null].indexOf(d.regime.confidence) < 0) p.push("unknown confidence " + d.regime.confidence); }
    if (isObj(d.floor_percentiles)) FEED_HORIZONS.forEach(function (h) { var f = d.floor_percentiles[h]; if (!isObj(f)) p.push("floor " + h + " missing");
      else {
        if (["ok", "uncalibrated", "no_skill", "stale", "insufficient_history"].indexOf(f.status) < 0) p.push("floor " + h + " unknown status " + f.status);
        if (f.calibration_status != null && ["ok", "uncalibrated"].indexOf(f.calibration_status) < 0) p.push("floor " + h + " unknown calibration_status " + f.calibration_status);
      } });
    else if ("floor_percentiles" in d) p.push("floor_percentiles not an object");
    return p;
  }
  function shapeFeed(resp, todayISO) {
    var L = resp && resp.latest || {}, H = resp && resp.history || {};
    var out = { state: "ok", problems: [], warnings: [], expectedMajor: FEED_MAJOR };
    var hist = (H.rows || []).filter(function (r) { return r && r.period; }).slice().sort(byDate("period"));
    out.history = hist.map(function (r) { var s = r.s4 || {}; return { period: r.period, t: ts(r.period), status: r.status, raw: num(s.weight_raw), smoothed: num(s.weight_smoothed), regime: r.regime && r.regime.margin_regime }; });
    out.historyBadLines = H.bad_lines || 0;
    if (!L.meta || !L.meta.exists) { out.state = "missing"; return out; }
    if (L.error || !L.data) { out.state = "unreadable"; out.problems.push(L.error || "empty file"); return out; }
    var d = L.data, ver = String(d.model_version || ""), major = parseInt(ver.split(".")[0], 10);
    out.version = ver;
    out.generation = d && d.model_generation || null;
    if (major !== FEED_MAJOR) { out.state = "version_mismatch";
      out.problems.push("model_version " + (ver || "missing") + (major < FEED_MAJOR ? " is obsolete" : " is unknown") + " — this card accepts contract " + FEED_MAJOR + ".x only (SPEC §1: reject a different MAJOR)"); return out; }
    if (!/^6\.0\.\d+$/.test(ver)) out.warnings.push("model_version " + ver + " is newer than the 6.0.x this card was built for; new fields are ignored");
    var probs = validateFeed(d);
    if (probs.length) { out.state = "invalid"; out.problems = probs; return out; }
    var s4 = d.s4 || {}, rg = d.regime || {}, cx = isObj(d.context) ? d.context : null, da = d.data_asof || {};
    out.status = d.status; out.statusReasons = d.status_reasons || []; out.recordType = d.record_type; out.period = d.period; out.asOf = d.as_of; out.monthComplete = d.month_complete;
    out.s4 = { raw: num(s4.weight_raw), smoothed: num(s4.weight_smoothed), score: num(s4.score), status: s4.status, legs: s4.legs || null, band: s4.smoothing_rule && num(s4.smoothing_rule.band) };
    out.regime = { regime: rg.margin_regime || null, confidence: rg.confidence || null, reasons: rg.confidence_reasons || [], marginZ: num(rg.margin_z), trendZ: num(rg.trend_z) };
    // data_asof ages vs as_of, with SPEC §3 thresholds
    out.inputs = Object.keys(da).filter(function (k) { return k !== "close_lag_days_vs_period_end"; }).map(function (k) {
      var v = da[k], age = (v && d.as_of) ? daysBetween(v, d.as_of) : null, lim = FEED_STALE_DAYS[k];
      return { key: k, date: v, ageDays: age, limit: lim == null ? null : lim, stale: lim == null ? false : (v == null || age > lim) };
    });
    out.closeLag = num(da.close_lag_days_vs_period_end);
    out.specStale = d.status === "stale" || out.inputs.some(function (i) { return i.stale; });
    // consumer-side freshness (my rule; SPEC has none): the record is outdated if its period is >= 2 months old,
    // or if it is a provisional record for a month that has already ended (the month-end record should have replaced it).
    out.todayISO = todayISO || null; out.outdated = false; out.ageDays = todayISO && d.as_of ? daysBetween(d.as_of, todayISO) : null;
    if (todayISO && d.period) {
      var ym = todayISO.slice(0, 7), mdiff = (+ym.slice(0, 4) - +d.period.slice(0, 4)) * 12 + (+ym.slice(5, 7) - +d.period.slice(5, 7));
      if (mdiff >= 2 || (mdiff === 1 && d.status === "provisional")) out.outdated = true;
    }
    out.stale = out.specStale || out.outdated;
    out.staleWhy = [];
    if (d.status === "stale") out.staleWhy.push("record status is stale (builder fail-closed, SPEC §3)");
    out.inputs.forEach(function (i) { if (i.stale) out.staleWhy.push(i.key + " " + (i.date || "none") + " older than " + i.limit + " d vs as_of"); });
    if (out.outdated) out.staleWhy.push(d.status === "provisional" ? "still provisional after " + d.period + " ended (SPEC §7 rule 2)" : "period " + d.period + " is 2+ months old (SPEC §7 rule 1)");
    if (out.stale) { out.state = "stale"; delete out.s4; delete out.regime; return out; }   // SPEC §7: show no numbers, do not size
    // floors: numbers only when status === "ok"
    var fp = d.floor_percentiles || {}, order = Array.isArray(d.horizon_order) && d.horizon_order.length ? d.horizon_order : FEED_HORIZONS;
    out.floors = order.map(function (h) {
      var f = fp[h] || {}, ok = f.status === "ok" && d.status !== "stale";
      return { h: h, days: num(f.horizon_days), target: f.target_date || null, status: f.status || "missing", ok: ok,
        label: ok ? null : (FLOOR_LABEL[f.status] || String(f.status || "missing")), calibration: f.calibration_status || null,
        reason: f.uncalibrated_reason == null ? null : String(f.uncalibrated_reason),
        p5: ok ? num(f.p5) : null, p10: ok ? num(f.p10) : null, p25: ok ? num(f.p25) : null, origin: ok ? num(f.origin_price_usd) : null };
    });
    // trend rates: only rates.<h>.conservative_trend_rate (never the kit cycle-inclusive DO-NOT-USE rate), latest record only
    var tr = isObj(d.trend_rates_1to4y) ? d.trend_rates_1to4y : null;
    out.trendRates = tr ? { status: tr.status || null, rates: ["1y", "2y", "3y", "4y"].map(function (h) { var r = isObj(tr.rates) && isObj(tr.rates[h]) ? tr.rates[h] : null; return { h: h, rate: r ? num(r.conservative_trend_rate) : null }; }),
      stabilityFlag: isObj(tr.stability) ? (tr.stability.flagged_horizons || []).length > 0 : false } : null;
    if (cx) {
      var sc = isObj(cx.scenarios_2029) ? cx.scenarios_2029 : null, ec = sc && isObj(sc.energy_cost_floor) ? sc.energy_cost_floor : null, tb = sc && isObj(sc.trend_2017_band) ? sc.trend_2017_band : null;
      var path = function (o) { return isObj(o) ? { cost: num(o.cost_per_btc_usd), p5: num(o.price_at_M_p5), p10: num(o.price_at_M_p10), p25: num(o.price_at_M_p25), p50: num(o.price_at_M_p50) } : null; };
      out.context = { M: num(cx.M), Mstar: num(cx.M_star), gap: num(cx.ln_gap), z: num(cx.z), sd: num(cx.sd_ln_window), halfLife: num(cx.half_life_months),
        fair: num(cx.fair_value_usd), band: Array.isArray(cx.fair_band_usd) ? [num(cx.fair_band_usd[0]), num(cx.fair_band_usd[1])] : null, trendPrice: num(cx.trend_price_usd),
        pel: num(cx.p_el_usd_kwh), mstr: isObj(cx.mstr) ? cx.mstr : null,
        scenarios: sc ? { label: sc.label || "SCENARIOS, NOT FORECASTS", end: sc.end_date || null, costNow: ec ? num(ec.cost_per_btc_now_usd) : null,
          flat: ec ? path(ec.network_power_flat) : null, grows: ec ? path(ec.network_power_grows_at_trailing_4y_rate) : null,
          growthRate: ec && isObj(ec.assumptions) ? num(ec.assumptions.network_energy_growth_trailing_4y_per_year) : null,
          trend: tb ? { m2: num(tb.minus_2sd), m1: num(tb.minus_1sd), c: num(tb.central), p1: num(tb.plus_1sd) } : null } : null };
    } else out.context = null;
    return out;
  }


  /* Simple tab: one-screen summary. Sources: the v6 feed (shaped by shapeFeed) and the scorecard (shapeScorecard).
     Label = the feed's own regime.margin_regime (SPEC §4.4: squeeze if z <= -1, rich if z >= +1, else neutral),
     shown in plain words: squeeze -> cheap, neutral -> fair, rich -> rich. Nothing is derived from z here. */
  var PLAIN_REGIME = { squeeze: "cheap", neutral: "fair", rich: "rich" };
  function prevPeriod(p) { var y = +p.slice(0, 4), m = +p.slice(5, 7) - 1; if (m === 0) { y--; m = 12; } return y + "-" + (m < 10 ? "0" : "") + m; }
  function shapeSimple(F, SC) {
    var out = { feedState: F ? F.state : "missing", show: !!F && F.state === "ok", asOf: F && F.asOf || null, period: F && F.period || null,
      status: F && F.status || null, stale: !!F && F.state === "stale", staleWhy: F && F.staleWhy || [], problems: F && F.problems || [], version: F && F.version || null };
    if (out.show) {
      var c = F.context || {};
      out.signal = { M: c.M != null ? c.M : null, Mstar: c.Mstar != null ? c.Mstar : null, z: c.z != null ? c.z : (F.regime ? F.regime.marginZ : null),
        regime: F.regime ? F.regime.regime : null, label: F.regime && F.regime.regime ? (PLAIN_REGIME[F.regime.regime] || F.regime.regime) : null,
        labelSource: "feed regime.margin_regime", confidence: F.regime ? F.regime.confidence : null };
      var prev = null, pp = F.period ? prevPeriod(F.period) : null;
      (F.history || []).forEach(function (h) { if (h.period === pp) prev = h; });
      var w = F.s4 ? F.s4.smoothed : null, pw = prev ? prev.smoothed : null;
      out.weight = { smoothed: w, raw: F.s4 ? F.s4.raw : null, band: F.s4 ? F.s4.band : null, prevPeriod: pp, prev: pw,
        changed: (w != null && pw != null) ? Math.abs(w - pw) > 1e-9 : null, delta: (w != null && pw != null) ? w - pw : null };
      var y1 = (F.floors || []).filter(function (x) { return x.h === "1y"; })[0] || null;
      out.floor1y = y1 ? { ok: y1.ok, p5: y1.p5, p10: y1.p10, p25: y1.p25, target: y1.target, label: y1.label, reason: y1.reason } : null;
    }
    // scorecard: book sats / hold sats = (nav / P) / (nav_buyhold / P) = nav / nav_buyhold
    var L = SC && !SC.empty ? SC.latest : null;
    out.score = L ? { exists: true, month: L.month, runDate: L.runDate, hits: L.hits, misses: L.misses, scored: L.scored, hitRate: L.hitRate,
      nav: L.nav, buyhold: L.buyhold, navVsHold: (L.nav != null && L.buyhold) ? L.nav / L.buyhold - 1 : null,
      satsVsHold: (L.nav != null && L.buyhold) ? L.nav / L.buyhold : null } : { exists: false, note: "starts Dec 1 / first trade Nov 30" };
    return out;
  }

  return { shapeSimple: shapeSimple, shapeLive: shapeLive, treasuryAge: treasuryAge, shapeFeed: shapeFeed, validateFeed: validateFeed, shapeMargin: shapeMargin, shapePaper: shapePaper, shapeScorecard: shapeScorecard, shapeTreasury: shapeTreasury,
    shapeInputs: shapeInputs, SCORE_COLS: SCORE_COLS, switchState: switchState, median: median, ts: ts, CONST: { MSTAR_SWITCH: MSTAR_SWITCH, L_CEIL: L_CEIL, PREF_FROM: PREF_FROM, PAPER_SEED: PAPER_SEED } };
});
