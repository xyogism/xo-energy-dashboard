/* XO energy dashboard UI. Vanilla JS. Data shaping lives in shape.js. */
(function () {
  "use strict";
  var C = window.Charts, S = window.Shape, esc = C.esc;
  var COL = { M: "#a78bfa", Ms: "#c5cad8", gap: "#60a5fa", in: "#818cf8", vi: "#c084fc", usd: "#4ade80", btc: "#f7931a", dim: "#7d8199", warn: "#fbbf24", bad: "#f87171" };
  var D = {}; // shaped data
  var $ = function (id) { return document.getElementById(id); };

  // ---------- formatting
  function f(v, d) { return v == null ? "—" : Number(v).toFixed(d == null ? 2 : d); }
  function sgn(v, d) { return v == null ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d == null ? 2 : d); }
  function pct(v, d) { return v == null ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(d == null ? 1 : d) + "%"; }
  function usd(v, d) { if (v == null) return "—"; var a = Math.abs(v), s = v < 0 ? "−" : "";
    if (a >= 1e9) return s + "$" + (a / 1e9).toFixed(2) + "B"; if (a >= 1e6) return s + "$" + (a / 1e6).toFixed(2) + "M";
    return s + "$" + a.toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d == null ? 0 : d }); }
  function U(v, d) { return '<span class="usd num">' + usd(v, d) + "</span>"; }
  function B(v, d) { return '<span class="btc num">' + (v == null ? "—" : "₿" + Number(v).toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d })) + "</span>"; }
  function N(v, d) { return '<span class="num">' + f(v, d) + "</span>"; }
  function cents(v) { return v == null ? "—" : (v * 100).toFixed(2) + "¢/kWh"; }
  function mon(m) { if (!m) return "—"; var p = m.split("-"); return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][+p[1] - 1] + " " + p[0]; }
  function badge(cls, txt) { return '<span class="badge ' + cls + '">' + esc(txt) + "</span>"; }
  function panel(title, body, cls) { return '<div class="panel ' + (cls || "") + '"><h2>' + esc(title) + "</h2>" + body + "</div>"; }
  function monthTip(t) { var d = new Date(t); return mon(d.toISOString().slice(0, 7)); }
  function fmtLocal(iso) { if (!iso) return "—"; var d = new Date(iso); return d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " CT"; }

  // ---------- tables
  function table(cols, rows, opts) {
    opts = opts || {};
    var id = "t" + Math.random().toString(36).slice(2, 8);
    var h = '<div class="tablewrap"><table id="' + id + '"><thead><tr>' + cols.map(function (c, i) { return '<th data-i="' + i + '" class="' + (c.l ? "l" : "") + '">' + esc(c.h) + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) { h += '<tr class="' + (opts.rowClass ? opts.rowClass(r) : "") + '">' + cols.map(function (c) { var v = c.v(r); return '<td class="' + (c.cls || (c.l ? "l" : "")) + '">' + (v == null ? "—" : v) + "</td>"; }).join("") + "</tr>"; });
    return h + "</tbody></table></div>";
  }
  document.addEventListener("click", function (ev) {
    var th = ev.target.closest && ev.target.closest("th[data-i]"); if (!th) return;
    var tb = th.closest("table").tBodies[0], i = +th.dataset.i, dir = th.dataset.dir === "asc" ? -1 : 1; th.dataset.dir = dir === 1 ? "asc" : "desc";
    var rows = Array.prototype.slice.call(tb.rows);
    rows.sort(function (a, b) { var x = a.cells[i].textContent.replace(/[$₿,%¢+]/g, "").replace("−", "-"), y = b.cells[i].textContent.replace(/[$₿,%¢+]/g, "").replace("−", "-");
      var nx = parseFloat(x), ny = parseFloat(y); if (!isNaN(nx) && !isNaN(ny) && /^-?[\d.]/.test(x) && /^-?[\d.]/.test(y) && !/^\d{4}-\d{2}/.test(x)) return (nx - ny) * dir; return x.localeCompare(y) * dir; });
    rows.forEach(function (r) { tb.appendChild(r); });
  });

  // ---------- loading
  function get(u) { return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
  function load() {
    $("asof").textContent = "loading…";
    return Promise.all(["/api/version", "/api/margin", "/api/paper", "/api/scorecard", "/api/treasury", "/api/inputs", "/api/nodeflows", "/api/feed"].map(function (u) { return get(u).catch(function (e) { return { __error: String(e.message || e) }; }); }))
      .then(function (r) {
        D.version = r[0]; var hrRows = r[5] && r[5].hashrate && r[5].hashrate.rows || []; D.margin = S.shapeMargin(r[1], hrRows.length ? hrRows[hrRows.length - 1].date : null); D.paper = S.shapePaper(r[2]); D.score = S.shapeScorecard(r[3]);
        D.mstr = S.shapeTreasury(r[4]); D.inputs = S.shapeInputs(r[5]); D.nodes = r[6]; D.feed = S.shapeFeed(r[7] && !r[7].__error ? r[7] : null, new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }));
        D.errors = r.filter(function (x) { return x && x.__error; }).map(function (x) { return x.__error; });
        D.today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
        D.tAge = S.treasuryAge(D.mstr, D.today);
        D.live = null;
        $("asof").textContent = "loaded " + fmtLocal(new Date().toISOString());
        renderAll();
        // live quotes load separately so a slow source never blocks the page
        get("/api/live").catch(function (e) { return { __error: String(e.message || e) }; }).then(function (lr) {
          D.live = S.shapeLive(lr, D.mstr); rendered.overview = false; rendered.mstr = false;
          var on = document.querySelector(".tabs button.on").dataset.tab; if (on === "overview" || on === "mstr") render(on);
        });
      });
  }
  var rendered = {};
  function renderAll() { rendered = {}; var on = document.querySelector(".tabs button.on").dataset.tab; render(on); }
  function render(tab) { if (rendered[tab]) return; rendered[tab] = true; try { R[tab](); } catch (e) { $("tab-" + tab).innerHTML = '<div class="err">Render error: ' + esc(e.message) + "</div>"; console.error(e); } }
  $("tabs").addEventListener("click", function (ev) {
    var b = ev.target.closest("button[data-tab]"); if (!b) return;
    document.querySelectorAll(".tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
    document.querySelectorAll(".tab").forEach(function (x) { x.classList.toggle("on", x.id === "tab-" + b.dataset.tab); });
    history.replaceState(null, "", "#" + b.dataset.tab); render(b.dataset.tab);
  });
  $("reload").addEventListener("click", load);
  var resizeT; window.addEventListener("resize", function () { clearTimeout(resizeT); resizeT = setTimeout(renderAll, 200); });

  function since(points, months) { if (!points.length) return points; var cut = points[points.length - 1].t - months * 30.44 * 864e5; return points.filter(function (p) { return p.t >= cut; }); }

  // ---------- tab renderers
  var R = {};

  function provLabel(pts) { var p = pts.filter(function (q) { return q.provisional; }); if (!p.length) return null; var q = p[p.length - 1];
    return "○ dashed = provisional " + mon(q.month) + " (" + q.note + ")"; }
  function marginChart(el, pts, h) {
    C.lineChart(el, { height: h || 260, yFmt: function (v) { return v.toFixed(2); }, tipFmt: monthTip, hlines: [{ y: 1, label: "M = 1 (power break-even)", color: COL.bad }], provLabel: provLabel(pts),
      series: [{ name: "M (miner margin)", color: COL.M, points: pts.map(function (p) { return { t: p.t, y: p.M, provisional: p.provisional, note: p.note }; }) },
               { name: "M* (fair, rolling 48m)", color: COL.Ms, dash: "6 3", points: pts.map(function (p) { return { t: p.t, y: p.Mstar, provisional: p.provisional, note: p.note }; }) }] });
  }
  function gapChart(el, pts, h) {
    C.lineChart(el, { height: h || 200, zeroLine: true, yFmt: function (v) { return sgn(v, 2); }, tipFmt: monthTip,
      provLabel: provLabel(pts), series: [{ name: "ln gap = ln M − ln M*", color: COL.gap, area: true, points: pts.map(function (p) { return { t: p.t, y: p.gap, provisional: p.provisional, note: p.note }; }) }] });
  }


  function lbl(text, cls) { return '<span class="badge ' + (cls || "lbl") + '">' + esc(text) + "</span>"; }
  function wPct(v) { return v == null ? "—" : (v * 100).toFixed(1) + "%"; }
  function feedCard() {
    var F = D.feed, h = '<div class="panel feed"><div class="feedhead"><h2>Model feed — S4, floors, regime</h2><span class="badge internal">internal only · never client-facing</span></div>';
    if (F.state !== "ok") {
      var msg = { missing: "Feed file not found (xo_energy_model/feed/v5_feed_latest.json). Nothing to show until it is synced.",
        stale: "Feed record is stale" + (F.asOf ? " (as of " + F.asOf + ", period " + F.period + ")" : "") + ": numbers withheld, do not size from it (SPEC §7).",
        unreadable: "Feed file could not be read.", version_mismatch: "Feed rejected: model version mismatch.", invalid: "Feed rejected: the record failed schema checks." }[F.state] || "Feed unavailable.";
      var probs = F.problems.concat(F.staleWhy || []);
      h += '<div class="feeddown"><div class="headline">' + lbl(F.state === "stale" ? "stale" : "feed unavailable", "off") + " " + esc(msg) + "</div>" + (probs.length ? '<ul class="note">' + probs.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
        '<p class="note">No numbers are shown from a rejected or missing record (SPEC §7: never fill a null with a guess or an old value).</p></div></div>';
      return h;
    }
    var stCls = F.status === "ok" ? "on" : F.status === "provisional" ? "prov" : "off";
    h += '<div class="feedgrid">';
    // S4
    h += '<div><div class="k">S4 BTC weight (12m)</div><div class="big2"><span class="btc num">' + wPct(F.s4.smoothed) + '</span> <span class="mu small">smoothed</span></div>' +
      '<div class="facts"><span>raw <b class="btc num">' + wPct(F.s4.raw) + '</b></span><span>score <b class="num">' + (F.s4.score == null ? "—" : sgn(F.s4.score, 3)) + "</b></span>" + (F.s4.band != null ? "<span>no-trade band ±" + f(F.s4.band, 2) + "</span>" : "") + "</div>" +
      (F.s4.legs ? '<div class="facts small"><span>margin ' + sgn(F.s4.legs.margin, 2) + "</span><span>trend " + sgn(F.s4.legs.trend, 2) + "</span><span>treasury " + sgn(F.s4.legs.treasury, 0) + "</span></div>" : "") +
      (F.history.filter(function (x) { return x.raw != null || x.smoothed != null; }).length > 1 ? '<div id="feed-spark"></div>' : "") + "</div>";
    // regime
    h += '<div><div class="k">Regime &amp; confidence</div><div class="big2">' + (F.regime.regime ? '<span class="pu">' + esc(F.regime.regime) + "</span>" : "—") + ' <span class="mu small">margin regime</span></div>' +
      '<div class="facts"><span>confidence ' + (F.regime.confidence ? lbl(F.regime.confidence, F.regime.confidence === "low" ? "prov" : "idle") : "—") + "</span><span>margin z <b class=\"num\">" + sgn(F.regime.marginZ) + '</b></span><span>trend z <b class="num">' + sgn(F.regime.trendZ) + "</b></span></div>" +
      (F.regime.reasons.length ? '<div class="note">low because: ' + esc(F.regime.reasons.join("; ")) + "</div>" : "") + '<div class="note">“high” is never emitted (≈9 independent 12-month observations).</div></div>';
    // data as of / stale
    h += '<div><div class="k">Data as of</div><div class="big2"><span class="num">' + esc(F.asOf) + '</span> ' + lbl(F.status, stCls) + (F.stale ? " " + lbl("stale", "off") : " " + lbl("not stale", "on")) + "</div>" +
      '<div class="facts small"><span>period ' + esc(F.period) + "</span><span>" + esc(F.recordType) + "</span><span>contract v" + esc(F.version) + " · model " + esc(F.generation || "—") + "</span><span>close lag " + f(F.closeLag, 0) + " d vs month-end</span></div>" +
      '<div class="facts small">' + F.inputs.map(function (i) { return "<span" + (i.stale ? ' class="bad"' : "") + ">" + esc(i.key.replace(/_/g, " ")) + " " + esc(i.date || "none") + (i.limit != null ? " (" + i.ageDays + "/" + i.limit + " d)" : "") + "</span>"; }).join("") + "</div>" +
      '<div class="note">Stale = SPEC §3 (record status “stale”, or an input older than its limit vs as_of: price 3 d, hashrate 7 d, treasury 10 d, power 400 d), or my freshness rule: the record is ≥ 2 months old, or still provisional after its month ended. Record is ' + (F.ageDays == null ? "—" : F.ageDays + " days") + " older than today (CT)." + (F.outdated ? ' <span class="bad">Outdated: a newer record should exist.</span>' : "") + "</div>" +
      (F.statusReasons.length ? '<div class="note">' + esc(F.statusReasons.join("; ")) + "</div>" : "") + "</div>";
    h += "</div>";
    // floors
    h += '<h3>Floor-price percentiles by horizon <span class="muted small">(USD per BTC; close on the target date fell below pX in ≈X% or fewer of past cases)</span></h3><div class="tablewrap flat"><table class="floors"><thead><tr><th class="l">Horizon</th><th class="l">Target date</th><th>p5</th><th>p10</th><th>p25</th><th class="l">Status / reason</th></tr></thead><tbody>';
    F.floors.forEach(function (x) {
      h += "<tr><td class=\"l\"><b>" + esc(x.h) + "</b></td><td class=\"l num\">" + esc(x.target || "—") + "</td>" +
        (x.ok ? "<td>" + U(x.p5) + "</td><td>" + U(x.p10) + "</td><td>" + U(x.p25) + "</td><td class=\"l\">" + lbl("ok", "on") + "</td>"
              : '<td colspan="3" class="c">' + lbl(x.label, x.status === "no_skill" ? "idle" : "prov") + '</td><td class="l muted small">' + esc(x.reason ? x.reason.replace(/_/g, " ") : x.calibration ? x.calibration.replace(/_/g, " ") : x.status === "no_skill" ? "3m OOS R² −0.05" : x.status.replace(/_/g, " ")) + "</td>") + "</tr>";
    });
    h += '</tbody></table></div><p class="note">Only horizons with status “ok” are shown as numbers (SPEC §7). Floors are for the price on the target date, not the lowest price along the way. Not for sizing unless ok.</p>';
    if (F.trendRates && F.trendRates.status === "ok") h += '<div class="facts"><span>Conservative trend rate (rates.&lt;h&gt;.conservative_trend_rate):</span>' + F.trendRates.rates.map(function (r) { return "<span>" + esc(r.h) + ' <b class="num">' + (r.rate == null ? "—" : (r.rate * 100).toFixed(1) + "%/yr") + "</b></span>"; }).join("") + (F.trendRates.stabilityFlag ? '<span class="warn">refit moved > 2 pp</span>' : "") + "</div>";
    // context
    var c = F.context;
    if (c) {
      h += '<h3>Context <span class="muted small">(for understanding only, not for sizing)</span></h3><div class="facts"><span>M <b class="num">' + f(c.M) + '</b></span><span>M* <b class="num">' + f(c.Mstar) + '</b></span><span>ln gap <b class="num">' + sgn(c.gap) + '</b></span><span>z <b class="num">' + sgn(c.z) + "</b></span><span>half-life " + f(c.halfLife, 1) + " mo</span><span>power " + cents(c.pel) + "</span></div>" +
        '<div class="facts"><span>fair value (M = M*) ' + U(c.fair) + "</span><span>fair band (±1 sd) " + (c.band ? U(c.band[0]) + " – " + U(c.band[1]) : "—") + "</span><span>2017 trend price " + U(c.trendPrice) + "</span>" + (c.mstr ? "<span>MSTR (feed, file price) mNAV " + f(c.mstr.mNAV_basic, 3) + ", L " + f(c.mstr.leverage, 3) + ", switch " + (c.mstr.switch_on ? "ON" : "OFF") + "</span>" : "") + "</div>";
      var sc = c.scenarios;
      if (sc) {
        var row = function (name, p) { return p ? "<tr><td class=\"l\">" + esc(name) + "</td><td>" + U(p.cost) + "</td><td>" + U(p.p5) + "</td><td>" + U(p.p10) + "</td><td>" + U(p.p25) + "</td><td>" + U(p.p50) + "</td></tr>" : ""; };
        h += '<div class="scen"><div class="scenhead">' + lbl("scenarios, not forecasts", "prov") + ' End-' + esc((sc.end || "2029").slice(0, 4)) + ' scenarios <span class="muted small">— planning conversations only; never for sizing or clients</span></div>' +
          '<table class="floors"><thead><tr><th class="l">Energy-cost path (end-2029)</th><th>cost / BTC</th><th>at M p5</th><th>at M p10</th><th>at M p25</th><th>at M p50</th></tr></thead><tbody>' +
          row("network power flat", sc.flat) + row("network power grows " + (sc.growthRate != null ? "+" + (sc.growthRate * 100).toFixed(2) + "%/yr (trailing 4y)" : "(trailing 4y rate)"), sc.grows) + "</tbody></table>" +
          (sc.trend ? '<div class="facts"><span>2017 trend band at end-2029:</span><span>−2 sd ' + U(sc.trend.m2) + "</span><span>−1 sd " + U(sc.trend.m1) + "</span><span>central " + U(sc.trend.c) + "</span><span>+1 sd " + U(sc.trend.p1) + "</span></div>" : "") +
          '<p class="note">Assumes today’s power price held flat and miners keep today’s margin distribution after the 2028 halving. If price does not follow, hashrate falls instead.</p></div>';
      }
    }
    if (F.warnings.length) h += '<p class="note warnbox">' + esc(F.warnings.join("; ")) + "</p>";
    if (F.historyBadLines) h += '<p class="note warnbox">' + F.historyBadLines + " unreadable line(s) in the history file were skipped.</p>";
    return h + "</div>";
  }
  function staleBadge() { var a = D.tAge; return a && a.stale ? ' <span class="badge stale" title="file MSTR/BTC prices last changed ' + esc(a.priceDate) + '">STALE · file price ' + a.ageDays + " d old</span>" : ""; }
  function liveLine() {
    var Lv = D.live;
    if (!Lv) return '<div class="facts live"><span class="muted">live reprice: loading…</span></div>';
    if (!Lv.ok) return '<div class="facts live"><span class="warn">live reprice unavailable' + (Lv.errors.length ? " (" + esc(Lv.errors.join("; ")) + ")" : "") + " — showing file values only</span></div>";
    var tl = D.mstr.latest;
    return '<div class="facts live"><span>' + badge("on", "live") + ' mNAV <b class="num">' + f(Lv.mNAV, 3) + "</b> (file " + f(tl.mNAV, 3) + ')</span><span>L <b class="num">' + f(Lv.L, 3) + "</b> (file " + f(tl.L, 3) + ")</span><span>MSTR " + U(Lv.mstr.price, 2) + " · BTC " + U(Lv.btc.price) + '</span><span class="muted small">quotes ' + fmtLocal(Lv.mstr.quote_time_utc || Lv.fetched) + "</span></div>";
  }

  R.simple = function () {
    var X = S.shapeSimple(D.feed, D.score), h = '<div class="simple">';
    var head = '<div class="s-head"><span class="s-asof">Data as of <b class="num">' + esc(X.asOf || "—") + "</b>" + (X.period ? ' <span class="muted">(' + esc(mon(X.period)) + (X.status ? ", " + esc(X.status) : "") + ")</span>" : "") + "</span>" +
      (X.stale ? '<span class="badge stale big">STALE</span>' : X.show ? '<span class="badge on">fresh</span>' : '<span class="badge off">feed unavailable</span>') +
      '<span class="muted small">internal only · model feed v' + esc(X.version || "—") + "</span></div>";
    h += head;
    if (!X.show) {
      var why = X.stale ? X.staleWhy : X.problems;
      h += '<div class="s-card s-wide"><div class="s-k">' + (X.stale ? "Feed is stale — numbers withheld (SPEC §7)" : X.feedState === "missing" ? "Feed file not found" : "Feed rejected") + "</div>" +
        (why.length ? '<ul class="s-why">' + why.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") + '<p class="s-note">Signal, weight and floors appear again when a current record is synced.</p></div>';
    } else {
      var sg = X.signal, w = X.weight, fl = X.floor1y, lc = { cheap: "cheap", fair: "fair", rich: "rich" }[sg.label] || "";
      h += '<div class="s-card s-wide s-signal"><span class="s-label ' + lc + '">' + esc(sg.label || "—") + '</span><span class="s-line">Miner margin <b class="num">M ' + f(sg.M) + "</b> vs fair <b class=\"num\">M* " + f(sg.Mstar) + '</b> · gap z <b class="num">' + sgn(sg.z) + "</b></span>" +
        '<span class="s-note">label from the feed\'s margin regime (z ≤ −1 cheap, z ≥ +1 rich, else fair) · confidence ' + esc(sg.confidence || "—") + "</span></div>";
      h += '<div class="s-grid">';
      h += '<div class="s-card"><div class="s-k">Target BTC weight (S4, smoothed)</div><div class="s-big btc num">' + (w.smoothed == null ? "—" : (w.smoothed * 100).toFixed(1) + "%") + "</div>" +
        '<div class="s-sub">' + (w.changed == null ? "no " + esc(w.prevPeriod || "prior") + " record to compare" : w.changed ? "changed from " + (w.prev * 100).toFixed(1) + "% in " + esc(mon(w.prevPeriod)) + " (" + (w.delta >= 0 ? "+" : "−") + Math.abs(w.delta * 100).toFixed(1) + " pts)" : "unchanged from " + esc(mon(w.prevPeriod))) + "</div>" +
        '<div class="s-note">no-trade band ±' + (w.band == null ? "—" : (w.band * 100).toFixed(0) + " pts") + ": the weight only moves when raw (" + (w.raw == null ? "—" : (w.raw * 100).toFixed(1) + "%") + ") is that far from it</div></div>";
      h += '<div class="s-card"><div class="s-k">1-year downside floors, not forecasts</div>' + (fl && fl.ok ?
        '<div class="s-floors"><div><span>p5</span><b class="usd num">' + usd(fl.p5) + '</b></div><div><span>p10</span><b class="usd num">' + usd(fl.p10) + '</b></div><div><span>p25</span><b class="usd num">' + usd(fl.p25) + "</b></div></div>" +
        '<div class="s-note">BTC close on ' + esc(fl.target || "—") + " fell below pX in ≈X% or fewer of past cases</div>" :
        '<div class="s-sub">' + lbl(fl ? fl.label : "missing", "prov") + (fl && fl.reason ? " " + esc(fl.reason.replace(/_/g, " ")) : "") + "</div>") + "</div>";
    }
    var sc = X.score;
    if (X.show) h += "";
    h += (X.show ? "" : '<div class="s-grid">') + '<div class="s-card' + (X.show ? " s-span2" : "") + '"><div class="s-k">Scorecard</div>' + (sc.exists ?
      '<div class="s-row"><div><span>hits / misses</span><b class="num">' + f(sc.hits, 0) + " / " + f(sc.misses, 0) + '</b><em>' + (sc.hitRate == null ? "" : (sc.hitRate * 100).toFixed(0) + "% of " + f(sc.scored, 0)) + "</em></div>" +
      '<div><span>paper NAV</span><b class="usd num">' + usd(sc.nav, 0) + "</b><em>vs buy &amp; hold " + usd(sc.buyhold, 0) + " (" + (sc.navVsHold == null ? "—" : pct(sc.navVsHold)) + ")</em></div>" +
      '<div><span>sats vs hold</span><b class="btc num">' + (sc.satsVsHold == null ? "—" : sc.satsVsHold.toFixed(3) + "×") + "</b><em>book sats ÷ buy &amp; hold sats</em></div></div>" +
      '<div class="s-note">' + esc(sc.month ? mon(sc.month) : "") + (sc.runDate ? " · run " + esc(sc.runDate) : "") + "</div>"
      : '<div class="s-big2">starts Dec 1 / first trade Nov 30</div><div class="s-note">The paper book seeds at the Nov 30 close; the first monthly scorecard lands Dec 1.</div>') + "</div>";
    h += "</div></div>";
    $("tab-simple").innerHTML = h;
  };
  R.overview = function () {
    var m = D.margin, L = m.latest, F = m.latestFinal, t = D.mstr, tl = t.latest, p = D.paper, I = D.inputs.latest, sc = D.score;
    var h = "";
    if (D.errors.length) h += '<div class="panel err">Some data failed to load: ' + esc(D.errors.join("; ")) + "</div>";
    try { h += feedCard(); } catch (e) { h += '<div class="panel err">Feed card error: ' + esc(e.message) + "</div>"; }
    h += '<div class="grid2">';
    // margin
    var mb = "";
    if (L) {
      var below = L.pctVsFair;
      mb += '<div class="headline">Miner margin is ' + (below < 0 ? '<span class="bl">' + Math.abs(below * 100).toFixed(0) + "% below</span>" : '<span class="pu">' + (below * 100).toFixed(0) + "% above</span>") + " fair value" + (L.provisional ? badge("prov", "provisional") : "") + "</div>";
      mb += '<div class="facts"><span>' + mon(L.month) + ": M <b class=\"num\">" + f(L.M) + '</b></span><span>M* <b class="num">' + f(L.Mstar) + '</b></span><span>ln gap <b class="num">' + sgn(L.gap) + '</b></span><span>half-life <b class="num">' + f(L.halflife, 1) + " mo</b></span></div>";
      mb += '<div class="facts"><span>BTC ' + U(L.price) + (L.provisional ? ' <span class="muted">(close ' + esc(L.priceDate) + ")</span>" : "") + "</span><span>fair (M = M*) " + U(L.fairPrice) + "</span><span>power break-even (M = 1) " + U(L.breakEven) + "</span></div>";
      mb += '<div id="ov-margin"></div>';
      if (F && F !== L) mb += '<p class="note">Last final month: ' + mon(F.month) + " — M " + f(F.M) + ", M* " + f(F.Mstar) + ", gap " + sgn(F.gap) + ". " + mon(L.month) + " is provisional: " + esc(L.note || "") + ", so it will move.</p>";
    } else mb = '<div class="empty">m_mstar_gap_monthly.csv not found</div>';
    h += panel("1 · Where is the miner margin?", mb);
    // treasury switch
    var tb = "";
    if (tl) {
      tb += '<div class="headline verdict">Strategy buying switch: ' + (tl.on ? badge("on", "ON") : badge("off", "OFF")) + staleBadge() + "</div>";
      tb += liveLine();
      tb += '<div class="facts"><span>file mNAV <b class="num">' + f(tl.mNAV, 3) + '</b> vs ON above <b class="num">' + t.thresholds.mstar + "</b> " + (tl.equityOn ? '<span class="ok">equity open</span>' : '<span class="bad">equity shut</span>') + "</span></div>";
      tb += '<div class="facts"><span>file leverage L <b class="num">' + f(tl.L, 3) + '</b> vs ON below <b class="num">' + t.thresholds.Lc + "</b> " + (tl.prefOn ? '<span class="ok">preferreds open</span>' : '<span class="bad">preferreds shut</span>') + "</span></div>";
      tb += '<div class="facts"><span>preferred channel reopens with BTC ≥ ' + U(t.resumeBtcAtL) + '</span><span>equity channel needs MSTR ≥ ' + U(t.mstrForEquity, 2) + ' at that BTC (now ' + U(tl.mstr, 2) + ")</span></div>";
      tb += '<div class="facts"><span>holdings ' + B(tl.btc) + "</span><span>diluted mNAV <b class=\"num\">" + f(tl.mNAVd, 3) + "</b> vs " + f(t.dilutedThreshold, 2) + " (shadow " + (t.dilutedOn ? "ON" : "OFF") + ")</span></div>";
      tb += '<div id="ov-mstr"></div>';
      tb += '<p class="note">As of ' + esc(tl.date) + " (file). " + (t.pricesStale ? '<span class="warn">MSTR/BTC prices in the file last changed ' + esc(t.lastPriceChange) + "; later rows repeat them. The 11-30 month-end refresh reprices it.</span> " : "") + "Rule: meponzi spec v3.1 (mNAV &gt; 1.3, or L &lt; 0.29 from 2025-02-01).</p>";
    } else tb = '<div class="empty">treasury_leverage_pit.csv not found</div>';
    h += panel("2 · Is the treasury bid on?", tb);
    // paper
    var pb = "";
    if (p.seeded && p.latest) {
      var lr = p.latest;
      pb += '<div class="headline">Target BTC weight <span class="btc num">' + (lr.w * 100).toFixed(1) + '%</span> · S4 <span class="num">' + sgn(lr.s4, 3) + "</span></div>";
      pb += '<div class="facts"><span>NAV ' + U(lr.nav, 2) + "</span><span>buy &amp; hold " + U(lr.buyhold, 2) + " (" + pct(p.vs.buyhold) + ")</span><span>static 50 " + U(lr.static50, 2) + " (" + pct(p.vs.static50) + ")</span></div>";
      pb += '<div class="facts"><span>decision ' + esc(lr.date) + "</span><span>switch " + esc(lr.sw || "—") + "</span><span>next decision " + esc(p.nextDecision) + " close</span></div><div id=\"ov-paper\"></div>";
    } else {
      pb += '<div class="headline">' + badge("idle", "not seeded yet") + " Paper book starts at the " + esc(p.seedDate) + " close</div>";
      pb += '<p class="mu">$10,000 paper only. The first decision is logged after the BTC daily close on Nov 30 (6 PM CT), around 7:30 PM CT. Until then there is no NAV, weight or S4 to show.</p>';
    }
    if (p.mismatch) pb += '<p class="note warnbox">' + esc(p.mismatch) + "</p>";
    h += panel("3 · What is meponzi's paper book doing?", pb);
    // inputs pulse + scorecard
    var ib = "";
    var lp = I.power, le = I.eta, lh = I.hashrate;
    ib += '<div class="facts"><span>power price <b class="num">' + cents(lp && lp.pel) + "</b> (" + (lp ? f(lp.firms, 0) : "—") + " firms, newest period " + esc(lp && lp.newestPeriodEnd || "—") + ")</span></div>";
    ib += '<div class="facts"><span>fleet efficiency <b class="num">' + f(le && (le.firstArchived != null ? le.firstArchived : le.bridge), 1) + " J/TH</b> (bridge " + f(le && le.bridge, 1) + ", " + esc(le && le.date ? mon(le.date.slice(0, 7)) : "—") + ")</span></div>";
    ib += '<div class="facts"><span>hashrate 7d <b class="num">' + f(lh && lh.hr7, 0) + " EH/s</b> (" + esc(lh && lh.date || "—") + ")</span><span>30d avg " + f(I.hr30, 0) + " vs prior 30d " + f(I.hr30prev, 0) + "</span><span>mined/day " + B(I.mined30, 1) + "</span></div>";
    ib += '<div id="ov-hash"></div>';
    var sl = sc.latest;
    ib += '<h3>Monthly scorecard</h3>' + (sc.empty ? '<p class="mu">' + badge("idle", "pending") + " First scorecard lands Dec 1, 2026.</p>" :
      '<p class="mu">Latest (' + esc(sl.month ? mon(sl.month) : "—") + (sl.runDate ? ", run " + esc(sl.runDate) : "") + '): hit rate <b class="num">' + hitText(sl) + '</b> · NAV ' + U(sl.nav, 2) + " vs B&amp;H " + U(sl.buyhold, 2) + ' · Sharpe <span class="num">' + f(sl.sharpe) + '</span> · max DD <span class="num">' + (sl.maxdd == null ? "—" : pct(sl.maxdd)) + "</span></p>");
    h += panel("4 · Inputs & scorecard", ib);
    h += "</div>";
    $("tab-overview").innerHTML = h;
    if ($("feed-spark")) { var fh = D.feed.history.filter(function (x) { return x.raw != null || x.smoothed != null; });
      C.lineChart($("feed-spark"), { height: 110, yMin: 0, yMax: 1, yFmt: function (v) { return (v * 100).toFixed(0) + "%"; }, tipFmt: monthTip,
        series: [{ name: "smoothed", color: COL.btc, step: true, points: fh.map(function (x) { return { t: x.t, y: x.smoothed, provisional: x.status === "provisional" }; }), fmt: wPct },
                 { name: "raw", color: COL.dim, width: 1.2, points: fh.map(function (x) { return { t: x.t, y: x.raw, provisional: x.status === "provisional" }; }), fmt: wPct }] }); }
    if (L) marginChart($("ov-margin"), since(m.points, 60), 220);
    if (tl) C.lineChart($("ov-mstr"), { height: 170, yFmt: function (v) { return v.toFixed(2); }, hlines: [{ y: 1.3, label: "mNAV 1.3", color: COL.vi }, { y: 0.29, label: "L 0.29", color: COL.gap }],
      series: [{ name: "mNAV", color: COL.vi, points: since(t.points, 24).map(function (q) { return { t: q.t, y: q.mNAV }; }) }, { name: "leverage L", color: COL.gap, points: since(t.points, 24).map(function (q) { return { t: q.t, y: q.L }; }) }] });
    if (p.seeded && p.points.length) paperChart($("ov-paper"), p.points, 170);
    if (D.inputs.hashrate.length) C.lineChart($("ov-hash"), { height: 150, yFmt: function (v) { return v.toFixed(0); }, series: [{ name: "hashrate 7d (EH/s)", color: COL.in, points: since(D.inputs.hashrate, 12).map(function (q) { return { t: q.t, y: q.hr7 }; }) }] });
  };

  R.margin = function () {
    var m = D.margin, L = m.latest;
    if (!L) { $("tab-margin").innerHTML = '<div class="empty">m_mstar_gap_monthly.csv not found</div>'; return; }
    var h = panel("M vs M* — miner margin against its rolling-48-month fair value",
      '<div class="row"><label class="mu">Range <select id="mg-range"><option value="60">5 years</option><option value="120">10 years</option><option value="9999">All (2012–)</option></select></label>' +
      '<span class="muted">M = BTC price ÷ (power $/kWh × kWh/BTC). M* = exp(μ) from an AR(1) of ln M over the 49 month-ends to t, as known at each month-end. Dashed/hollow = provisional (partial month).</span></div><div id="mg-chart"></div>') +
      panel("ln gap", '<div id="mg-gap"></div>') +
      panel("M* canonical vs sensitivity windows for " + mon(L.month), table([{ h: "Window", l: 1, v: function (r) { return r[0]; } }, { h: "M*", v: function (r) { return f(r[1]); } }, { h: "ln gap", v: function (r) { return sgn(r[2]); } }, { h: "M (variant basis)", v: function (r) { return r[3] == null ? "same" : f(r[3]); } }],
        [["rolling 48 (canonical, PIT)", L.Mstar, L.gap, null], ["rolling 36", L.variants.rolling36[0], L.variants.rolling36[1], null], ["rolling 60", L.variants.rolling60[0], L.variants.rolling60[1], null], ["since O2 (2017-12)", L.variants.sinceO2[0], L.variants.sinceO2[1], null],
         ["cautious J/TH bridge", L.variants.cautious[0], L.variants.cautious[1], L.variants.cautious[2]], ["CBECI current J/TH (look-ahead)", L.variants.current[0], L.variants.current[1], L.variants.current[2]]]) +
        '<p class="note">From m_mstar_gap_monthly.csv. Rolling 48 (PIT) is canonical; every other row is a sensitivity. RESULTS.md’s M* 2.19 / M 1.56 is the pre-reconciliation v5 basis and is not used here.</p>') +
      panel("Monthly detail", table([
        { h: "Month", l: 1, v: function (p) { return esc(p.month) + (p.provisional ? " " + badge("prov", "prov") : ""); } },
        { h: "BTC close", v: function (p) { return U(p.price); } }, { h: "Close date", v: function (p) { return esc(p.priceDate || ""); } },
        { h: "Power", v: function (p) { return cents(p.pel); } }, { h: "J/TH", v: function (p) { return f(p.eta, 1); } },
        { h: "kWh/BTC", v: function (p) { return p.kwh == null ? "—" : Math.round(p.kwh).toLocaleString(); } },
        { h: "M", v: function (p) { return f(p.M, 3); } }, { h: "M*", v: function (p) { return f(p.Mstar, 3); } }, { h: "ln gap", v: function (p) { return sgn(p.gap, 3); } },
        { h: "Half-life (mo)", v: function (p) { return f(p.halflife, 1); } }, { h: "Fair price", v: function (p) { return U(p.fairPrice); } }, { h: "Break-even", v: function (p) { return U(p.breakEven); } },
        { h: "J/TH basis", l: 1, cls: "wrap", v: function (p) { return esc(p.etaFlag || ""); } }
      ], m.points.slice().reverse(), { rowClass: function (p) { return p.provisional ? "prov" : ""; } }));
    $("tab-margin").innerHTML = h;
    function draw() { var n = +$("mg-range").value; var pts = since(m.points, n); marginChart($("mg-chart"), pts, 300); gapChart($("mg-gap"), pts, 210); }
    $("mg-range").addEventListener("change", draw); draw();
  };

  function paperChart(el, pts, h) {
    C.lineChart(el, { height: h || 260, yFmt: function (v) { return usd(v); }, tipFmt: function (t) { return new Date(t).toISOString().slice(0, 10); },
      series: [{ name: "S4 book NAV", color: COL.usd, dots: true, points: pts.map(function (p) { return { t: p.t, y: p.nav }; }), fmt: function (v) { return usd(v, 2); } },
               { name: "buy & hold", color: COL.btc, dots: true, points: pts.map(function (p) { return { t: p.t, y: p.buyhold }; }), fmt: function (v) { return usd(v, 2); } },
               { name: "static 50%", color: COL.Ms, dash: "6 3", dots: true, points: pts.map(function (p) { return { t: p.t, y: p.static50 }; }), fmt: function (v) { return usd(v, 2); } }] });
  }
  R.paper = function () {
    var p = D.paper, h = "";
    if (!p.seeded) {
      h += panel("meponzi S4 paper book", '<div class="emptystate"><div class="big">Paper book seeds at the ' + esc(p.seedDate) + ' close</div><div class="mu">$10,000 paper only — no real orders. One decision per month-end, logged ~7:30 PM CT. NAV vs buy &amp; hold vs static 50%, target BTC weight and the S4 score will appear here after the first logged decision.</div>' +
        (p.stateNote ? '<p class="note">state.json: ' + esc(p.stateNote) + "</p>" : "") + (!p.logExists ? '<p class="note warnbox">paper_log.csv not found</p>' : "") + "</div>");
      h += panel("How a decision works", '<dl class="kv"><dt>s1 margin</dt><dd>tanh(−z) of ln M − ln M* (48-month AR(1))</dd><dt>s2 trend</dt><dd>tanh(−z) of the O2 power-law residual</dd><dt>s3 switch</dt><dd>±1: ON if MSTR mNAV &gt; 1.3, or L &lt; 0.29 (from 2025-02-01)</dd><dt>S4</dt><dd>mean(s1, s2, s3)</dd><dt>target weight</dt><dd>0.5 + 0.5 × S4</dd><dt>costs</dt><dd>0.35% per side (0.10% slippage + 0.25% fee); cash earns 3-month T-bill</dd></dl>');
      $("tab-paper").innerHTML = h; return;
    }
    var lr = p.latest;
    h += panel("NAV vs buy & hold vs static 50%", '<div class="facts"><span>NAV ' + U(lr.nav, 2) + "</span><span>buy &amp; hold " + U(lr.buyhold, 2) + " (book " + pct(p.vs.buyhold) + ")</span><span>static 50 " + U(lr.static50, 2) + " (book " + pct(p.vs.static50) + ")</span><span>next decision " + esc(p.nextDecision) + "</span></div><div id=\"pp-nav\"></div>");
    h += '<div class="grid2">' + panel("Target BTC weight", '<div class="headline btc num">' + (lr.w * 100).toFixed(1) + '%</div><div class="facts"><span>prev (drifted) ' + f(lr.prevW * 100, 1) + "%</span><span>diluted-switch shadow " + f(lr.wDiluted * 100, 1) + '%</span></div><div id="pp-w"></div>') +
      panel("S4 score per decision", '<div class="headline num">' + sgn(lr.s4, 3) + '</div><div class="facts"><span>margin z ' + sgn(lr.marginZ) + "</span><span>trend z " + sgn(lr.trendZ) + "</span><span>switch " + esc(lr.sw) + '</span></div><div id="pp-s4"></div>') + "</div>";
    h += panel("Decision log", table([
      { h: "Decision", l: 1, v: function (r) { return esc(r.date); } }, { h: "BTC close", v: function (r) { return U(r.close, 2); } }, { h: "S4", v: function (r) { return sgn(r.s4, 3); } },
      { h: "margin z", v: function (r) { return sgn(r.marginZ); } }, { h: "trend z", v: function (r) { return sgn(r.trendZ); } }, { h: "Switch", l: 1, v: function (r) { return esc(r.sw || ""); } },
      { h: "Target w", v: function (r) { return f(r.w * 100, 1) + "%"; } }, { h: "Prev w", v: function (r) { return f(r.prevW * 100, 1) + "%"; } },
      { h: "BTC qty", v: function (r) { return B(r.btcQty, 6); } }, { h: "Cash", v: function (r) { return U(r.cash, 2); } }, { h: "Traded", v: function (r) { return U(r.notional, 2); } }, { h: "Costs", v: function (r) { return U(r.costs, 2); } },
      { h: "NAV", v: function (r) { return U(r.nav, 2); } }, { h: "B&H", v: function (r) { return U(r.buyhold, 2); } }, { h: "Static 50", v: function (r) { return U(r.static50, 2); } },
      { h: "Data as of", l: 1, cls: "wrap", v: function (r) { return esc(r.asof); } }], p.points.slice().reverse()));
    if (p.mismatch) h += '<p class="note warnbox">' + esc(p.mismatch) + "</p>";
    $("tab-paper").innerHTML = h;
    paperChart($("pp-nav"), p.points, 280);
    C.lineChart($("pp-w"), { height: 180, yMin: 0, yMax: 1, yFmt: function (v) { return (v * 100).toFixed(0) + "%"; }, series: [{ name: "target weight", color: COL.btc, step: true, dots: true, points: p.points.map(function (q) { return { t: q.t, y: q.w }; }) }, { name: "diluted shadow", color: COL.dim, dash: "4 3", step: true, points: p.points.map(function (q) { return { t: q.t, y: q.wDiluted }; }) }] });
    C.lineChart($("pp-s4"), { height: 180, yMin: -1, yMax: 1, zeroLine: true, yFmt: function (v) { return sgn(v, 1); }, series: [{ name: "S4", color: COL.M, dots: true, points: p.points.map(function (q) { return { t: q.t, y: q.s4 }; }) }] });
  };

  function pctOrDash(v, d) { return v == null ? "—" : (v * 100).toFixed(d == null ? 1 : d) + "%"; }
  function hitText(p) { return p && p.hitRate != null ? (p.hitRate * 100).toFixed(0) + "% (" + f(p.hits, 0) + " of " + f(p.scored, 0) + ")" : "—"; }
  R.scorecard = function () {
    var s = D.score, h = "";
    if (s.empty) {
      h = panel("Monthly scorecard", '<div class="emptystate"><div class="big">First scorecard lands Dec 1</div><div class="mu">minunwello\'s routine writes <code>structural_v5/scorecard_monthly.csv</code> on Dec 1, 2026. Once it is synced here this tab renders it automatically.</div>' + (s.exists ? '<p class="note">The file exists but has no rows yet.</p>' : "") + "</div>");
      $("tab-scorecard").innerHTML = h; return;
    }
    var L = s.latest;
    h += panel("Latest scorecard — " + (L.month ? mon(L.month) : "—") + (L.runDate ? " (run " + L.runDate + ")" : ""),
      '<div class="headline">Hit rate <span class="pu num">' + hitText(L) + "</span></div>" +
      '<div class="facts"><span>misses <b class="num">' + f(L.misses, 0) + '</b></span><span>M <b class="num">' + f(L.M) + '</b></span><span>M* <b class="num">' + f(L.Mstar) + '</b></span><span>ln gap <b class="num">' + sgn(L.gap) + '</b></span><span>gap z <b class="num">' + sgn(L.gapZ) + "</b></span></div>" +
      '<div class="facts"><span>S4 target weight <b class="btc num">' + pctOrDash(L.w) + '</b></span><span>paper month return <b class="num">' + (L.ret == null ? "—" : pct(L.ret)) + '</b></span><span>running Sharpe <b class="num">' + f(L.sharpe) + '</b></span><span>running max drawdown <b class="num">' + (L.maxdd == null ? "—" : pct(L.maxdd)) + "</b></span></div>" +
      '<div class="facts"><span>NAV ' + U(L.nav, 2) + "</span><span>buy &amp; hold " + U(L.buyhold, 2) + "</span><span>static 50 " + U(L.static50, 2) + "</span><span>T-bill " + U(L.tbill, 2) + "</span></div>" +
      (L.notes ? '<p class="note">' + esc(L.notes) + "</p>" : "") +
      (s.missingCols.length ? '<p class="note warnbox">Missing expected columns: ' + esc(s.missingCols.join(", ")) + "</p>" : "") +
      (s.extraCols.length ? '<p class="note">Extra columns not shown: ' + esc(s.extraCols.join(", ")) + "</p>" : "") +
      '<p class="note">Hit rate = hits ÷ predictions_scored. A blank cell in the file means unavailable and shows as —.</p>');
    h += panel("NAV: paper book vs buy & hold vs static 50% vs T-bill", '<div id="sc-nav"></div>');
    h += '<div class="grid2">' + panel("Running Sharpe", '<div id="sc-sharpe"></div>') + panel("Running max drawdown", '<div id="sc-dd"></div>') + "</div>";
    h += panel("Hit rate per run", '<div id="sc-hit"></div>');
    h += panel("All scorecards", table([
      { h: "Run date", l: 1, v: function (r) { return esc(r.runDate || "—"); } }, { h: "Month", l: 1, v: function (r) { return esc(r.month || "—"); } },
      { h: "Scored", v: function (r) { return f(r.scored, 0); } }, { h: "Hits", v: function (r) { return f(r.hits, 0); } }, { h: "Misses", v: function (r) { return f(r.misses, 0); } },
      { h: "Hit rate", v: function (r) { return pctOrDash(r.hitRate, 0); } },
      { h: "M", v: function (r) { return f(r.M, 3); } }, { h: "M*", v: function (r) { return f(r.Mstar, 3); } }, { h: "ln gap", v: function (r) { return sgn(r.gap, 3); } }, { h: "gap z", v: function (r) { return sgn(r.gapZ); } },
      { h: "S4 weight", v: function (r) { return pctOrDash(r.w); } }, { h: "Month return", v: function (r) { return r.ret == null ? "—" : pct(r.ret); } },
      { h: "NAV", v: function (r) { return r.nav == null ? "—" : U(r.nav, 2); } }, { h: "B&H", v: function (r) { return r.buyhold == null ? "—" : U(r.buyhold, 2); } },
      { h: "Static 50", v: function (r) { return r.static50 == null ? "—" : U(r.static50, 2); } }, { h: "T-bill", v: function (r) { return r.tbill == null ? "—" : U(r.tbill, 2); } },
      { h: "Sharpe", v: function (r) { return f(r.sharpe); } }, { h: "Max DD", v: function (r) { return r.maxdd == null ? "—" : pct(r.maxdd); } },
      { h: "Data as of", l: 1, cls: "wrap", v: function (r) { return esc(r.asof || "—"); } }, { h: "Notes", l: 1, cls: "wrap", v: function (r) { return esc(r.notes || "—"); } }], s.points.slice().reverse()));
    $("tab-scorecard").innerHTML = h;
    var P = s.points, ser = function (k) { return P.map(function (q) { return { t: q.t, y: q[k] }; }); }, uf = function (v) { return usd(v, 2); };
    C.lineChart($("sc-nav"), { height: 260, yFmt: function (v) { return usd(v); }, tipFmt: monthTip, series: [
      { name: "paper book NAV", color: COL.usd, dots: true, points: ser("nav"), fmt: uf }, { name: "buy & hold", color: COL.btc, dots: true, points: ser("buyhold"), fmt: uf },
      { name: "static 50%", color: COL.Ms, dash: "6 3", dots: true, points: ser("static50"), fmt: uf }, { name: "T-bill", color: COL.in, dash: "3 3", dots: true, points: ser("tbill"), fmt: uf }] });
    C.lineChart($("sc-sharpe"), { height: 190, zeroLine: true, yFmt: function (v) { return v.toFixed(2); }, tipFmt: monthTip, series: [{ name: "running Sharpe", color: COL.M, dots: true, points: ser("sharpe") }] });
    C.lineChart($("sc-dd"), { height: 190, zeroLine: true, yFmt: function (v) { return (v * 100).toFixed(0) + "%"; }, tipFmt: monthTip, hlines: [{ y: -0.4, label: "−40% stop-and-review", color: COL.bad }], series: [{ name: "running max drawdown", color: COL.bad, area: true, dots: true, points: ser("maxdd"), fmt: function (v) { return pct(v); } }] });
    C.lineChart($("sc-hit"), { height: 170, yMin: 0, yMax: 1, yFmt: function (v) { return (v * 100).toFixed(0) + "%"; }, tipFmt: monthTip, series: [{ name: "hit rate", color: COL.vi, dots: true, points: ser("hitRate") }] });
  };

  R.mstr = function () {
    var t = D.mstr, tl = t.latest;
    if (!tl) { $("tab-mstr").innerHTML = '<div class="empty">treasury_leverage_pit.csv not found</div>'; return; }
    var pr = t.params && t.params.L_pit;
    var Lv = D.live, liveHtml;
    if (!Lv) liveHtml = '<p class="muted">Live reprice loading…</p>';
    else if (!Lv.ok) liveHtml = '<p class="warn">Live reprice unavailable' + (Lv.errors.length ? ": " + esc(Lv.errors.join("; ")) : "") + ". The file values above still apply.</p>";
    else liveHtml = table([{ h: "", l: 1, v: function (r) { return r[0]; } }, { h: "Live (display only)", v: function (r) { return r[1]; } }, { h: "File " + tl.date + " (used by the switch)", v: function (r) { return r[2]; } }], [
        ["MSTR close", U(Lv.mstr.price, 2), U(tl.mstr, 2)], ["BTC price", U(Lv.btc.price), U(tl.btcPrice)], ["BTC NAV", U(Lv.btcNav), U(tl.btcNav)],
        ["mNAV (basic)", "<b>" + f(Lv.mNAV, 3) + "</b>", f(tl.mNAV, 3)], ["mNAV (ADSO diluted)", f(Lv.mNAVd, 3), f(tl.mNAVd, 3)], ["Leverage L", f(Lv.L, 3), f(tl.L, 3)]]) +
      '<p class="note">Live = same formula (mNAV = basic shares × MSTR ÷ (BTC held × BTC); L = (debt + preferred) ÷ (BTC held × BTC)) with the file\'s holdings, shares, debt and preferred as of ' + esc(Lv.inputsFrom) + ". " +
      "MSTR: " + esc(Lv.mstr.source) + ", last trade " + esc(Lv.mstr.quote_time_raw || "—") + " (" + fmtLocal(Lv.mstr.quote_time_utc) + ")" + (Lv.mstr.market_status ? ", market " + esc(Lv.mstr.market_status) : "") + (Lv.mstr.carried_from_earlier_fetch ? ' <span class="warn">(last good quote; latest fetch failed)</span>' : "") + ". " +
      "BTC: " + esc(Lv.btc.source) + " " + fmtLocal(Lv.btc.quote_time_utc) + (Lv.btcCross.length ? " (cross-check " + Lv.btcCross.map(function (q) { return esc(q.source) + " " + pct(q.diff, 2); }).join(", ") + ")" : "") + (Lv.btc.carried_from_earlier_fetch ? ' <span class="warn">(last good quote)</span>' : "") + ". " +
      "Server cache " + (Lv.ttl ? Math.round(Lv.ttl / 60) + " min" : "") + (Lv.cacheAge != null ? ", this copy " + Math.round(Lv.cacheAge / 60) + " min old" : "") + ". The buying switch keeps using the file values (meponzi's rule).</p>";
    var h = panel("Buying switch", '<div class="headline verdict">Switch ' + (tl.on ? badge("on", "ON") : badge("off", "OFF")) + ' <span class="mu">file as of ' + esc(tl.date) + "</span>" + staleBadge() + '</div>' +
      '<dl class="kv"><dt>Equity channel</dt><dd>file mNAV ' + N(tl.mNAV, 3) + " vs 1.3 → " + (tl.equityOn ? '<span class="ok">open</span>' : '<span class="bad">shut</span>') + "; needs MSTR ≥ " + U(t.mstrForEquity, 2) + " (file close " + U(tl.mstr, 2) + ")</dd>" +
      "<dt>Preferred channel</dt><dd>file L " + N(tl.L, 3) + " vs 0.29 → " + (tl.prefOn ? '<span class="ok">open</span>' : '<span class="bad">shut</span>') + "; reopens at BTC ≥ " + U(t.resumeBtcAtL) + " (file BTC " + U(tl.btcPrice) + ")</dd>" +
      "<dt>Diluted shadow</dt><dd>mNAV_diluted " + N(tl.mNAVd, 3) + " vs 1.3 × median diluted/basic " + N(t.dilutedRatio, 3) + " = " + N(t.dilutedThreshold, 2) + " → " + (t.dilutedOn ? "ON" : "OFF") + " (logged only, not traded)</dd>" +
      (pr ? "<dt>Refit ceiling (PIT)</dt><dd>L_c = " + N(pr.Lc12, 3) + " (spread model, n " + f(pr.n, 0) + "); resume at L_c " + U(pr.resume) + " — from strategy_switch_pit_params.json (" + esc(t.params.date) + ")</dd>" : "") +
      "<dt>Rule source</dt><dd>meponzi <code>run_paper.py</code> / PAPER_TRADING_SPEC v3.1: ON if mNAV &gt; 1.3, or (date ≥ 2025-02-01 and L &lt; 0.29). RESULTS.md §1 calls m* “about 1.3–1.6” and L_c ≈ 0.29. Computed here from the file's own mNAV and leverage.</dd></dl>" +
      (t.pricesStale ? '<p class="note warnbox">The file\'s MSTR/BTC prices last changed on ' + esc(t.lastPriceChange) + "; the rows after it repeat those prices (holdings/debt still update). minunwello's month-end refresh on 11-30 reprices the file, and meponzi's run reprices with live closes at decision time.</p>" : ""));
    h += panel("Live reprice vs file", liveHtml);
    h += '<div class="grid2">' + panel("mNAV (basic, diluted, EV)", '<div class="row"><label class="mu">Range <select class="ms-range"><option value="24">2 years</option><option value="60">5 years</option><option value="999">All (2020-08–)</option></select></label></div><div id="ms-mnav"></div>') +
      panel("Leverage L = (debt + preferred) ÷ BTC NAV", '<div id="ms-L"></div>') + "</div>";
    h += '<div class="grid2">' + panel("Holdings & capital structure (latest)", '<dl class="kv"><dt>BTC held</dt><dd>' + B(tl.btc) + "</dd><dt>Debt</dt><dd>" + U(tl.debt) + "</dd><dt>Preferred</dt><dd>" + U(tl.pref) + "</dd><dt>USD reserve</dt><dd>" + U(tl.reserve) + "</dd><dt>Shares (basic)</dt><dd>" + N(tl.shares / 1e6, 2) + "M</dd><dt>Shares (ADSO diluted)</dt><dd>" + N(tl.sharesD / 1e6, 2) + "M</dd><dt>BTC NAV</dt><dd>" + U(tl.btcNav) + "</dd><dt>mNAV EV</dt><dd>" + N(tl.mNAVev, 3) + " (diluted EV " + N(tl.mNAVevD, 3) + ")</dd><dt>Last known event</dt><dd>" + esc(tl.lastEvent || "—") + "</dd><dt>Diluted status</dt><dd>" + esc(tl.dilutedStatus || "—") + "</dd></dl>") +
      panel("Switch flips (daily, this rule)", table([{ h: "Date", l: 1, v: function (r) { return esc(r.date); } }, { h: "New state", l: 1, v: function (r) { return r.on ? badge("on", "ON") : badge("off", "OFF"); } }], t.flips.slice().reverse()) + '<p class="note">Daily evaluation of the rule on each file row; the paper book only checks it at month-ends.</p>') + "</div>";
    h += panel("Daily detail", '<div class="row muted">Most recent 260 business days</div>' + table([
      { h: "Date", l: 1, v: function (r) { return esc(r.date); } }, { h: "BTC", v: function (r) { return U(r.btcPrice); } }, { h: "MSTR", v: function (r) { return U(r.mstr, 2); } },
      { h: "BTC held", v: function (r) { return B(r.btc); } }, { h: "mNAV", v: function (r) { return f(r.mNAV, 3); } }, { h: "mNAV dil.", v: function (r) { return f(r.mNAVd, 3); } }, { h: "mNAV EV", v: function (r) { return f(r.mNAVev, 3); } },
      { h: "L", v: function (r) { return f(r.L, 3); } }, { h: "Switch", l: 1, v: function (r) { return r.on ? "ON" : "OFF"; } }, { h: "Last event", l: 1, v: function (r) { return esc(r.lastEvent || ""); } }], t.points.slice(-260).reverse()));
    $("tab-mstr").innerHTML = h;
    function draw() { var n = +document.querySelector(".ms-range").value, pts = since(t.points, n);
      C.lineChart($("ms-mnav"), { height: 240, yFmt: function (v) { return v.toFixed(2); }, hlines: [{ y: 1.3, label: "1.3 switch", color: COL.vi }, { y: t.dilutedThreshold, label: "diluted " + f(t.dilutedThreshold, 2), color: COL.dim }],
        series: [{ name: "mNAV basic", color: COL.vi, points: pts.map(function (q) { return { t: q.t, y: q.mNAV }; }) }, { name: "mNAV diluted (ADSO)", color: COL.Ms, dash: "5 3", points: pts.map(function (q) { return { t: q.t, y: q.mNAVd }; }) }, { name: "mNAV EV", color: COL.in, width: 1.4, points: pts.map(function (q) { return { t: q.t, y: q.mNAVev }; }) }] });
      C.lineChart($("ms-L"), { height: 240, yFmt: function (v) { return v.toFixed(2); }, hlines: [{ y: 0.29, label: "0.29 ceiling", color: COL.warn }],
        series: [{ name: "L", color: COL.gap, area: true, points: pts.map(function (q) { return { t: q.t, y: q.L }; }) }] }); }
    document.querySelector(".ms-range").addEventListener("change", draw); draw();
  };

  R.inputs = function () {
    var I = D.inputs, lp = I.latest.power, le = I.latest.eta, lh = I.latest.hashrate;
    var h = panel("Miner power price ($/kWh, BTC-mined weighted, as known)", '<div class="facts"><span>latest ' + esc(lp ? lp.date : "—") + ': <b class="num">' + cents(lp && lp.pel) + "</b></span><span>" + (lp ? f(lp.firms, 0) + " firms, " + f(lp.nPoints, 0) + " points" : "") + "</span><span>v5 basis (pre-reconciliation) " + cents(lp && lp.pelV5) + '</span></div><div id="in-pel"></div>' + (lp ? '<p class="note">' + esc(lp.source || "") + "</p>" : "")) +
      '<div class="grid2">' + panel("Fleet efficiency (J/TH) vintages", '<div class="row"><label class="mu">Range <select id="in-eta-range"><option value="84">7 years</option><option value="999">All (2014–)</option></select></label></div><div id="in-eta"></div><p class="note">“current” is CBECI as of 2026-11-20 (look-ahead). The model uses first-archived where archived, else the bridge.</p>') +
      panel("Hashrate (EH/s)", '<div class="row"><label class="mu">Range <select id="in-hr-range"><option value="24">2 years</option><option value="72">6 years</option><option value="999">All (2010–)</option></select></label></div><div id="in-hr"></div><div class="facts"><span>latest ' + esc(lh ? lh.date : "—") + ": 7d " + f(lh && lh.hr7, 0) + " · implied " + f(lh && lh.hr, 0) + " · mempool " + f(lh && lh.hrMempool, 0) + "</span></div>") + "</div>";
    h += panel("Power price detail (monthly)", table([{ h: "Month end", l: 1, v: function (r) { return esc(r.date); } }, { h: "$/kWh", v: function (r) { return f(r.pel, 4); } }, { h: "Firms", v: function (r) { return f(r.firms, 0); } }, { h: "Points", v: function (r) { return f(r.nPoints, 0); } },
      { h: "Newest period", l: 1, v: function (r) { return esc(r.newestPeriodEnd || ""); } }, { h: "kWh/BTC", v: function (r) { return r.kwh == null ? "—" : Math.round(r.kwh).toLocaleString(); } }, { h: "BTC", v: function (r) { return U(r.price); } }, { h: "M (PIT, canonical)", v: function (r) { return f(r.Mpit, 3); } }, { h: "M (v5, pre-reconciliation)", v: function (r) { return f(r.Mv5, 3); } },
      { h: "Firms used", l: 1, cls: "wrap", v: function (r) { return esc(r.source || r.method || ""); } }], I.power.slice().reverse()));
    h += '<div class="grid2">' + panel("J/TH detail (monthly)", table([{ h: "Month end", l: 1, v: function (r) { return esc(r.date); } }, { h: "First archived", v: function (r) { return f(r.firstArchived, 2); } }, { h: "Bridge", v: function (r) { return f(r.bridge, 2); } }, { h: "Cautious", v: function (r) { return f(r.cautious, 2); } }, { h: "Snapshot", v: function (r) { return f(r.snapshot, 2); } }, { h: "Current (look-ahead)", v: function (r) { return f(r.current, 2); } }], I.eta.slice().reverse())) +
      panel("Hashrate detail (last 90 days)", table([{ h: "Day (UTC)", l: 1, v: function (r) { return esc(r.date); } }, { h: "7d EH/s", v: function (r) { return f(r.hr7, 0); } }, { h: "Implied", v: function (r) { return f(r.hr, 0); } }, { h: "Mempool", v: function (r) { return f(r.hrMempool, 0); } }, { h: "Blocks", v: function (r) { return f(r.blocks, 1); } }, { h: "Mined", v: function (r) { return B(r.mined, 2); } }, { h: "Fees", v: function (r) { return B(r.fees, 2); } }], I.hashrate.slice(-90).reverse())) + "</div>";
    $("tab-inputs").innerHTML = h;
    C.lineChart($("in-pel"), { height: 220, yFmt: function (v) { return (v * 100).toFixed(1) + "¢"; }, series: [{ name: "PIT power price", color: COL.usd, step: true, points: since(I.power, 84).map(function (q) { return { t: q.t, y: q.pel }; }) }, { name: "v5 series (pre-reconciliation)", color: COL.dim, dash: "4 3", step: true, points: since(I.power, 84).map(function (q) { return { t: q.t, y: q.pelV5 }; }) }] });
    function drawEta() { var pts = since(I.eta, +$("in-eta-range").value);
      C.lineChart($("in-eta"), { height: 240, yLog: true, yFmt: function (v) { return v >= 100 ? v.toFixed(0) : v.toFixed(1); }, tipFmt: monthTip,
        series: [{ name: "first archived", color: COL.M, points: pts.map(function (q) { return { t: q.t, y: q.firstArchived }; }) }, { name: "bridge", color: COL.gap, points: pts.map(function (q) { return { t: q.t, y: q.bridge }; }) },
                 { name: "cautious", color: COL.in, dash: "3 3", points: pts.map(function (q) { return { t: q.t, y: q.cautious }; }) }, { name: "stale snapshot", color: COL.dim, dash: "6 3", points: pts.map(function (q) { return { t: q.t, y: q.snapshot }; }) },
                 { name: "current (look-ahead)", color: COL.Ms, width: 1.2, points: pts.map(function (q) { return { t: q.t, y: q.current }; }) }] }); }
    function drawHr() { var n = +$("in-hr-range").value, src = n > 72 ? I.hashrateWeekly : I.hashrate, pts = since(src, n);
      C.lineChart($("in-hr"), { height: 240, yLog: n > 72, yFmt: function (v) { return v >= 10 ? v.toFixed(0) : v.toPrecision(2); },
        series: [{ name: "7d implied", color: COL.in, points: pts.map(function (q) { return { t: q.t, y: q.hr7 }; }) }, { name: "mempool.space", color: COL.dim, width: 1, points: pts.map(function (q) { return { t: q.t, y: q.hrMempool }; }) }] }); }
    $("in-eta-range").addEventListener("change", drawEta); $("in-hr-range").addEventListener("change", drawHr); drawEta(); drawHr();
  };

  R.nodeflows = function () {
    var n = D.nodes || {};
    $("tab-nodeflows").innerHTML = panel("Node entity flows — coming later", '<div class="emptystate"><div class="big">Not wired up yet</div><div class="mu">Daily entity flows from <code>' + esc(n.source || "data/node_watch/export/entity_daily/") + "</code> (basis = " + esc(n.basis || "cio") + ") will land here once poly's label review clears.</div><p class='note warnbox'>Provisional, labels under review. minunwello: node flows add nothing reliable yet, so nothing here is wired up or used.</p></div>");
  };

  R.data = function () {
    var v = D.version || {}, files = v.files || [];
    $("tab-data").innerHTML = panel("Source files (read on every load)", table([{ h: "File", l: 1, v: function (r) { return "<code>" + esc(r.rel) + "</code>"; } }, { h: "Present", l: 1, v: function (r) { return r.exists ? '<span class="ok">yes</span>' : '<span class="warn">missing</span>'; } },
      { h: "Modified", l: 1, v: function (r) { return r.exists ? fmtLocal(r.mtime) : "—"; } }, { h: "Size", v: function (r) { return r.exists ? (r.size / 1024).toFixed(1) + " KB" : "—"; } }, { h: "SHA-256", l: 1, v: function (r) { return r.sha256 ? "<code>" + r.sha256.slice(0, 12) + "…</code>" : "—"; } }], files) +
      '<p class="note">Paths are relative to <code>~/xo-energy-dashboard/data/</code> and mirror <code>/workspace/</code> on the box. Server ' + esc(v.app || "") + " " + esc(v.version || "") + ". scorecard_monthly.csv is expected from Dec 1, 2026.</p>");
  };

  function activate(tab, doRender) {
    if (!tab || !$("tab-" + tab)) return;
    document.querySelectorAll(".tabs button").forEach(function (x) { x.classList.toggle("on", x.dataset.tab === tab); });
    document.querySelectorAll(".tab").forEach(function (x) { x.classList.toggle("on", x.id === "tab-" + tab); });
    if (doRender && D.margin) render(tab);
  }
  window.addEventListener("hashchange", function () { activate((location.hash || "").slice(1), true); });
  activate((location.hash || "").slice(1), false);
  load();
})();
