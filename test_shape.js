// Usage: node test_shape.js <dir with api_*.json>   — runs shape.js on real API output and spot-checks values.
const fs = require("fs"), path = require("path"), S = require("./static/shape.js");
const dir = process.argv[2] || "/tmp";
const J = k => JSON.parse(fs.readFileSync(path.join(dir, "api_" + k + ".json"), "utf8"));
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const near = (a, b, e = 1e-9) => a != null && b != null && Math.abs(a - b) <= e;

const m = S.shapeMargin(J("margin"));
const oct = m.points.find(p => p.month === "2026-10"), nov = m.points.find(p => p.month === "2026-11");
console.log("margin rows", m.points.length, "latest", m.latest.month, "M", m.latest.M, "M*", m.latest.Mstar, "gap", m.latest.gap, "prov", m.latest.provisional, "fair", m.latest.fairPrice, "BE", m.latest.breakEven);
ok(oct && oct.M.toFixed(2) === "1.81" && oct.Mstar.toFixed(2) === "1.88" && !oct.provisional, "Oct 2026 M 1.81 / M* 1.88, final");
ok(nov && nov.provisional && nov.M.toFixed(2) === "1.38" && nov.gap.toFixed(2) === "-0.32", "Nov 2026 provisional, M 1.38, gap -0.32");
ok(m.latestFinal.month === "2026-10", "latest final month = 2026-10");
ok(near(Math.log(nov.M) - Math.log(nov.Mstar), nov.gap, 1e-9), "gap = ln M - ln M*");

const p = S.shapePaper(J("paper"));
console.log("paper seeded", p.seeded, "rows", p.points.length, "next", p.nextDecision, "latest", JSON.stringify(p.latest));
if (p.points.length) { const raw = J("paper").log.rows.slice(-1)[0]; ok(p.latest.nav === raw.nav && p.latest.w === raw.target_weight, "paper latest nav/target_weight match log"); }
else ok(!p.seeded && p.nextDecision === "2026-11-30", "paper book empty -> not seeded, first decision 2026-11-30");

const sc = S.shapeScorecard(J("scorecard"));
console.log("scorecard exists", sc.exists, "empty", sc.empty);
ok(sc.empty === (J("scorecard").rows.length === 0), "scorecard empty state matches file");
if (!sc.empty) {
  const raw = J("scorecard").rows.slice(-1)[0], L = sc.latest;
  console.log("scorecard latest", JSON.stringify(L));
  ok(sc.missingCols.length === 0, "scorecard has all 19 expected columns");
  const expHR = (raw.hits != null && raw.predictions_scored > 0) ? raw.hits / raw.predictions_scored : null;
  ok(expHR == null ? L.hitRate == null : near(L.hitRate, expHR), "hit rate = hits / predictions_scored (blank -> —)");
  const r2 = sc.points.find(p => p.month === "2026-12"); if (r2) ok(near(r2.hitRate, 4 / 6), "fake Dec row hit rate 4/6");
  ok(L.nav === (raw.nav ?? null) && L.tbill === (raw.nav_tbill ?? null), "latest nav / nav_tbill match file (blank -> null)");
}

const t = S.shapeTreasury(J("treasury")), tl = t.latest;
console.log("mstr latest", tl.date, "mNAV", tl.mNAV, "mNAVd", tl.mNAVd, "L", tl.L, "on", tl.on, "dilThr", t.dilutedThreshold, "dilOn", t.dilutedOn, "resumeBTC", t.resumeBtcAtL, "mstrForEq", t.mstrForEquity, "pxChange", t.lastPriceChange, "flips", t.flips.slice(-6));
ok(tl.on === false && tl.equityOn === false && tl.prefOn === false, "switch OFF (both channels shut)");
ok(near(t.dilutedThreshold, 1.6556, 1e-3), "diluted threshold ~1.66 (README)");
ok(near(t.resumeBtcAtL, J("treasury").params.data.L_pit.resume_at_029, 5), "resume BTC at L=0.29 matches strategy_switch_pit_params.json");

const I = S.shapeInputs(J("inputs"));
console.log("inputs power", I.latest.power.date, I.latest.power.pel, "eta", I.latest.eta.date, I.latest.eta.firstArchived, I.latest.eta.bridge, "hr", I.latest.hashrate.date, I.latest.hashrate.hr7, "rows", I.power.length, I.eta.length, I.hashrate.length);
ok(I.hashrate.length > 5000 && I.power.length > 150 && I.eta.length > 100, "inputs row counts");
// ---- model feed (contract 6.0.x, model generation v5)
const TODAY = process.env.XO_TODAY || new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
if (fs.existsSync(path.join(dir, "api_feed.json"))) {
  const FR = J("feed"), raw = FR.latest.data, F = S.shapeFeed(FR, "2026-11-24");
  console.log("feed", F.state, "contract v" + F.version, "model", F.generation, "status", F.status, "S4 raw", F.s4 && F.s4.raw, "smoothed", F.s4 && F.s4.smoothed, "regime", F.regime && F.regime.regime, F.regime && F.regime.confidence, "as_of", F.asOf, "stale", F.stale, "hist", F.history.length);
  (F.floors || []).forEach(x => console.log("  floor", x.h, x.ok ? [x.p5, x.p10, x.p25].join(" / ") : "LABEL: " + x.label + (x.reason ? " (" + x.reason + ")" : "")));
  console.log("  trend rates", JSON.stringify(F.trendRates && F.trendRates.rates));
  ok(F.state === "ok", "feed 6.0.x accepted (schema checks pass)");
  ok(F.version === raw.model_version && /^6\.0\.\d+$/.test(F.version) && F.generation === "v5", "contract 6.0.x, model_generation v5 shown");
  ok(F.s4.raw === raw.s4.weight_raw && F.s4.smoothed === raw.s4.weight_smoothed, "S4 raw/smoothed match feed");
  ok(F.regime.regime === raw.regime.margin_regime && F.regime.confidence === raw.regime.confidence, "regime/confidence match feed");
  ok(F.floors.every(x => x.ok === (raw.floor_percentiles[x.h].status === "ok")), "only ok horizons carry numbers");
  ok(F.floors.filter(x => !x.ok).every(x => x.p5 == null && x.p10 == null && x.p25 == null && typeof x.label === "string"), "non-ok horizons are labels, no numbers");
  ok(F.floors.filter(x => x.status === "uncalibrated").every(x => x.reason === raw.floor_percentiles[x.h].uncalibrated_reason && x.reason), "uncalibrated horizons carry uncalibrated_reason");
  ok(F.floors.filter(x => x.ok).every(x => x.p5 === raw.floor_percentiles[x.h].p5 && x.p25 === raw.floor_percentiles[x.h].p25), "ok floor values match feed");
  ok(F.trendRates.rates.every(r => r.rate === raw.trend_rates_1to4y.rates[r.h].conservative_trend_rate), "trend rates = conservative_trend_rate");
  ok(!fs.readFileSync(path.join(__dirname, "static/shape.js"), "utf8").includes("kit_suggested_rate_cycle_inclusive_DO_NOT_USE") && !fs.readFileSync(path.join(__dirname, "static/app.js"), "utf8").includes("kit_suggested"), "DO_NOT_USE field never read");
  ok(F.context && F.context.M === raw.context.M && F.context.fair === raw.context.fair_value_usd, "context M / fair match");
  const clone = o => JSON.parse(JSON.stringify(o));
  ok(S.shapeFeed(null, "2026-11-24").state === "missing", "null response -> missing");
  ok(S.shapeFeed({ latest: { meta: { exists: false } }, history: { rows: [] } }, "2026-11-24").state === "missing", "missing file -> missing");
  for (const [v, want] of [["5.0.1", "version_mismatch"], ["7.0.0", "version_mismatch"], ["6.1.0", "ok"]]) {
    const c = clone(FR); c.latest.data.model_version = v; const G = S.shapeFeed(c, "2026-11-24");
    ok(G.state === want && (want !== "version_mismatch" || (!G.s4 && !G.floors)), `model_version ${v} -> ${want}` + (want === "ok" ? " (+warning " + G.warnings.length + ")" : " (" + G.problems[0] + ")"));
  }
  let g = clone(FR); g.latest.data.model_generation = "v6"; ok(S.shapeFeed(g, "2026-11-24").state === "invalid", "wrong model_generation -> invalid");
  let oc = clone(FR); oc.latest.data.floor_percentiles["2y"].calibration_status = "not_established_few_independent_samples"; ok(S.shapeFeed(oc, "2026-11-24").state === "invalid", "old 5.x calibration word -> invalid");
  let bu = clone(FR); bu.latest.data.usage.client_facing = true; ok(S.shapeFeed(bu, "2026-11-24").state === "invalid", "usage const broken -> invalid");
  const St = S.shapeFeed(FR, "2026-12-02"); ok(St.state === "stale" && !St.s4 && !St.floors && St.staleWhy.length, "Nov provisional on Dec 2 -> stale, no numbers (SPEC §7)");
  const St2 = S.shapeFeed(FR, "2027-01-05"); ok(St2.state === "stale", "Nov record in Jan -> stale");
  let sr = clone(FR); sr.latest.data.status = "stale"; ok(S.shapeFeed(sr, "2026-11-24").state === "stale", "record status stale -> rejected");
}
// ---- margin provisional as-of dates (derived from files)
{
  const hr = J("inputs").hashrate.rows, mm = S.shapeMargin(J("margin"), hr[hr.length - 1].date), nv = mm.points.find(p => p.provisional);
  console.log("margin provisional note:", nv && nv.month, nv && nv.note);
  ok(nv && nv.priceThrough === J("margin").rows.find(r => r.partial_month === true).price_date && nv.hashrateThrough === hr[hr.length - 1].date, "provisional note dates come from the files");
}
// ---- treasury file age + live reprice
{
  const T = S.shapeTreasury(J("treasury")), A = S.treasuryAge(T, TODAY);
  console.log("treasury file price date", A.priceDate, "age", A.ageDays, "d (today " + TODAY + ") stale", A.stale);
  ok(A.priceDate === "2026-11-18" && A.stale === (A.ageDays >= 2), "file price age and STALE badge rule (>= 2 d)");
  if (fs.existsSync(path.join(dir, "api_live.json"))) {
    const LR = J("live"), Lv = S.shapeLive(LR, T), lt = T.latest;
    console.log("live", JSON.stringify({ btc: Lv.btc && [Lv.btc.price, Lv.btc.source, Lv.btc.quote_time_utc], cross: Lv.btcCross, mstr: Lv.mstr && [Lv.mstr.price, Lv.mstr.source, Lv.mstr.quote_time_raw, Lv.mstr.quote_time_utc], mNAV: Lv.mNAV, mNAVd: Lv.mNAVd, L: Lv.L, errors: Lv.errors, cached: Lv.cached }));
    if (Lv.ok) {
      ok(near(Lv.mNAV, lt.shares * LR.mstr.price / (lt.btc * LR.btc.price), 1e-12), "live mNAV = shares x MSTR / (BTC held x BTC)");
      ok(Lv.mNAV > 0.4 && Lv.mNAV < 1.0, "live mNAV in sanity range (~0.64 around 11-22)");
      ok(Lv.btcCross.every(q => Math.abs(q.diff) < 0.02), "BTC sources agree within 2%");
      ok(T.latest.on === false, "switch still computed from file values");
    } else ok(Lv.errors.length > 0, "live unavailable -> errors reported, page degrades");
  }
  const dead = S.shapeLive({ __error: "timeout" }, T); ok(!dead.ok && dead.errors.length === 1, "live failure degrades gracefully");
}
// ---- Simple tab
if (fs.existsSync(path.join(dir, "api_feed.json"))) {
  const FR = J("feed"), raw = FR.latest.data, SCr = S.shapeScorecard(J("scorecard"));
  const X = S.shapeSimple(S.shapeFeed(FR, TODAY), SCr);
  console.log("simple", JSON.stringify(X));
  ok(X.show && X.signal.label === ({ squeeze: "cheap", neutral: "fair", rich: "rich" })[raw.regime.margin_regime] && X.signal.labelSource.includes("margin_regime"), "simple label from feed regime (" + raw.regime.margin_regime + " -> " + X.signal.label + ")");
  ok(X.signal.M === raw.context.M && X.signal.Mstar === raw.context.M_star && X.signal.z === raw.context.z, "simple M / M* / z match feed");
  const hist = FR.history.rows, prev = hist.find(r => r.period === "2026-10");
  ok(X.weight.smoothed === raw.s4.weight_smoothed && X.weight.prev === prev.s4.weight_smoothed && X.weight.changed === (raw.s4.weight_smoothed !== prev.s4.weight_smoothed), "simple weight + prior-month change from history");
  ok(X.weight.band === raw.s4.smoothing_rule.band, "simple no-trade band");
  const y = raw.floor_percentiles["1y"]; ok(X.floor1y.ok === (y.status === "ok") && X.floor1y.p5 === y.p5 && X.floor1y.p10 === y.p10 && X.floor1y.p25 === y.p25, "simple 1y floors match feed");
  if (SCr.empty) ok(!X.score.exists && X.score.note === "starts Dec 1 / first trade Nov 30", "missing scorecard -> 'starts Dec 1 / first trade Nov 30'");
  const Xs = S.shapeSimple(S.shapeFeed(FR, "2026-12-02"), SCr);
  ok(Xs.stale && !Xs.show && !Xs.signal && !Xs.weight && !Xs.floor1y && Xs.staleWhy.length > 0, "stale feed -> STALE, numbers withheld");
  const Xm = S.shapeSimple(S.shapeFeed(null, TODAY), SCr);
  ok(!Xm.show && Xm.feedState === "missing" && !Xm.signal, "missing feed -> unavailable, no numbers");
  const fakeSC = S.shapeScorecard({ meta: { exists: true }, columns: S.SCORE_COLS, rows: [{ run_date: "2026-12-01", month: "2026-11", predictions_scored: 4, hits: 3, misses: 1, nav: 9980, nav_buyhold: 9800 }] });
  const Xf = S.shapeSimple(S.shapeFeed(FR, TODAY), fakeSC);
  ok(Xf.score.exists && Xf.score.hits === 3 && Xf.score.misses === 1 && near(Xf.score.satsVsHold, 9980 / 9800) && near(Xf.score.navVsHold, 9980 / 9800 - 1), "fake scorecard (in memory) -> hits/misses, NAV vs hold, sats vs hold = nav/buyhold");
}
console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);
