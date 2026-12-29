/* Hand-rolled inline SVG charts. No dependencies. */
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) { hi = lo + 1; }
    var span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = n / span * step;
    if (err <= 0.15) step *= 10; else if (err <= 0.35) step *= 5; else if (err <= 0.75) step *= 2;
    var t = [], v = Math.ceil(lo / step) * step; for (; v <= hi + step * 1e-9; v += step) t.push(+v.toFixed(12)); return t;
  }
  function logTicks(lo, hi) {
    var t = [], a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi));
    for (var e = a; e <= b; e++) [1, 2, 5].forEach(function (m) { var v = m * Math.pow(10, e); if (v >= lo && v <= hi) t.push(v); });
    return t.length >= 2 ? t : [lo, hi];
  }
  function fmtDate(t, span) { var d = new Date(t); var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1; return span > 4 * 365 * 864e5 ? String(y) : y + "-" + (m < 10 ? "0" : "") + m; }
  function dateTicks(lo, hi) {
    var span = hi - lo, years = span / (365.25 * 864e5), t = [];
    if (years > 3) { var step = years > 12 ? 2 : 1; for (var y = new Date(lo).getUTCFullYear() + 1; y <= new Date(hi).getUTCFullYear(); y += step) t.push(Date.UTC(y, 0, 1)); }
    else { var mstep = years > 1.5 ? 6 : years > 0.6 ? 3 : 1; var d = new Date(lo); var cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      while (cur <= hi) { var dd = new Date(cur); if (dd.getUTCMonth() % mstep === 0) t.push(cur); cur = Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + 1, 1); } }
    return t;
  }
  /*
   opts: { series:[{name,color,points:[{t,y,provisional}],dash,width,area,step}], yLog, yFmt, yLabel, height, hlines:[{y,label,color}],
           zeroLine, xFmt(t), tipFmt(t), yMin, yMax, legend:true }
  */
  function lineChart(container, opts) {
    container.innerHTML = "";
    var W = Math.max(320, container.clientWidth || 800), Hh = opts.height || 260, pad = { l: 58, r: 16, t: 14, b: 26 };
    var all = []; opts.series.forEach(function (s) { s.points.forEach(function (p) { if (p.y != null && p.t != null && (!opts.yLog || p.y > 0)) all.push(p); }); });
    if (!all.length) { container.innerHTML = '<div class="empty">No data</div>'; return; }
    var x0 = Math.min.apply(null, all.map(function (p) { return p.t; })), x1 = Math.max.apply(null, all.map(function (p) { return p.t; }));
    var ys = all.map(function (p) { return p.y; }); (opts.hlines || []).forEach(function (h) { ys.push(h.y); }); if (opts.zeroLine) ys.push(0);
    var y0 = opts.yMin != null ? opts.yMin : Math.min.apply(null, ys), y1 = opts.yMax != null ? opts.yMax : Math.max.apply(null, ys);
    if (x1 === x0) { x0 -= 864e5 * 15; x1 += 864e5 * 15; }
    var fy, ticks;
    if (opts.yLog) { y0 = y0 / 1.15; y1 = y1 * 1.15; var l0 = Math.log(y0), l1 = Math.log(y1); fy = function (v) { return pad.t + (Hh - pad.t - pad.b) * (1 - (Math.log(v) - l0) / (l1 - l0)); }; ticks = logTicks(y0, y1); }
    else { var m = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 1; y0 -= m; y1 += m; fy = function (v) { return pad.t + (Hh - pad.t - pad.b) * (1 - (v - y0) / (y1 - y0)); }; ticks = niceTicks(y0, y1, 5); }
    var fx = function (t) { return pad.l + (W - pad.l - pad.r) * (t - x0) / (x1 - x0); };
    var yFmt = opts.yFmt || function (v) { return String(+v.toPrecision(3)); };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + Hh, width: "100%", height: Hh, class: "chart", role: "img" }, null);
    ticks.forEach(function (v) { var y = fy(v); el("line", { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: "grid" }, svg); var tx = el("text", { x: pad.l - 6, y: y + 4, class: "ax", "text-anchor": "end" }, svg); tx.textContent = yFmt(v); });
    dateTicks(x0, x1).forEach(function (t) { var x = fx(t); el("line", { x1: x, x2: x, y1: pad.t, y2: Hh - pad.b, class: "grid v" }, svg); var tx = el("text", { x: x, y: Hh - 8, class: "ax", "text-anchor": "middle" }, svg); tx.textContent = (opts.xFmt || fmtDate)(t, x1 - x0); });
    if (opts.zeroLine && !opts.yLog) el("line", { x1: pad.l, x2: W - pad.r, y1: fy(0), y2: fy(0), class: "zero" }, svg);
    (opts.hlines || []).forEach(function (h) { var y = fy(h.y); el("line", { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: "hline", stroke: h.color || "#9aa3b5" }, svg);
      if (h.label) { var tx = el("text", { x: W - pad.r - 4, y: y - 4, class: "hl", "text-anchor": "end", fill: h.color || "#9aa3b5" }, svg); tx.textContent = h.label; } });
    opts.series.forEach(function (s) {
      var pts = s.points.filter(function (p) { return p.y != null && p.t != null && (!opts.yLog || p.y > 0); });
      if (!pts.length) return;
      var solid = [], prov = [];
      pts.forEach(function (p, i) { if (p.provisional) { if (!prov.length && i > 0) prov.push(pts[i - 1]); prov.push(p); } else solid.push(p); });
      function path(arr) { var d = ""; arr.forEach(function (p, i) { var X = fx(p.t).toFixed(1), Y = fy(p.y).toFixed(1); if (s.step && i > 0) d += "H" + X + "V" + Y; else d += (i ? "L" : "M") + X + "," + Y; }); return d; }
      if (s.area && solid.length) { var base = opts.yLog ? fy(y0) : fy(Math.max(y0, Math.min(0, y1))); el("path", { d: path(solid) + "L" + fx(last(solid).t).toFixed(1) + "," + base + "L" + fx(solid[0].t).toFixed(1) + "," + base + "Z", fill: s.color, class: "area" }, svg); }
      if (solid.length) el("path", { d: path(solid), stroke: s.color, "stroke-width": s.width || 2, fill: "none", "stroke-dasharray": s.dash || "none", class: "ln" }, svg);
      if (prov.length) { el("path", { d: path(prov), stroke: s.color, "stroke-width": s.width || 2, fill: "none", "stroke-dasharray": "4 4", class: "ln" }, svg);
        prov.filter(function (p) { return p.provisional; }).forEach(function (p) { el("circle", { cx: fx(p.t), cy: fy(p.y), r: 4.5, fill: "#07060f", stroke: s.color, "stroke-width": 2 }, svg); }); }
      if (s.dots) pts.forEach(function (p) { if (!p.provisional) el("circle", { cx: fx(p.t), cy: fy(p.y), r: 3.2, fill: s.color }, svg); });
    });
    // crosshair
    var cross = el("line", { y1: pad.t, y2: Hh - pad.b, class: "cross", visibility: "hidden" }, svg);
    var hit = el("rect", { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: Hh - pad.t - pad.b, fill: "transparent" }, svg);
    var wrap = document.createElement("div"); wrap.className = "chartwrap"; wrap.appendChild(svg);
    var tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; wrap.appendChild(tip);
    if (opts.legend !== false) { var lg = document.createElement("div"); lg.className = "legend";
      opts.series.forEach(function (s) { var i = document.createElement("span"); i.innerHTML = '<i style="background:' + s.color + '"></i>'; i.appendChild(document.createTextNode(s.name)); lg.appendChild(i); });
      if (opts.series.some(function (s) { return s.points.some(function (p) { return p.provisional; }); })) { var pv = document.createElement("span"); pv.className = "prov"; pv.textContent = opts.provLabel || "○ dashed = provisional"; lg.appendChild(pv); }
      container.appendChild(lg); }
    container.appendChild(wrap);
    var base = opts.series[0].points.filter(function (p) { return p.t != null; });
    hit.addEventListener("mousemove", function (ev) {
      var r = svg.getBoundingClientRect(), mx = (ev.clientX - r.left) * W / r.width, t = x0 + (mx - pad.l) / (W - pad.l - pad.r) * (x1 - x0);
      var best = null, bd = Infinity; base.forEach(function (p) { var d = Math.abs(p.t - t); if (d < bd) { bd = d; best = p; } }); if (!best) return;
      var X = fx(best.t); cross.setAttribute("x1", X); cross.setAttribute("x2", X); cross.setAttribute("visibility", "visible");
      var html = '<b>' + (opts.tipFmt ? opts.tipFmt(best.t) : new Date(best.t).toISOString().slice(0, 10)) + (best.provisional ? ' · provisional' + (best.note ? ' (' + esc(best.note) + ')' : '') : '') + '</b>';
      opts.series.forEach(function (s) { var q = null, qd = Infinity; s.points.forEach(function (p) { var d = Math.abs(p.t - best.t); if (d < qd) { qd = d; q = p; } });
        if (q && q.y != null && qd < 40 * 864e5) html += '<div><i style="background:' + s.color + '"></i>' + esc(s.name) + ': ' + (s.fmt || yFmt)(q.y) + '</div>'; });
      tip.innerHTML = html; tip.hidden = false; var left = X / W * r.width; tip.style.left = Math.min(Math.max(left + 12, 0), r.width - 200) + "px"; tip.style.top = "8px";
    });
    hit.addEventListener("mouseleave", function () { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
  }
  function last(a) { return a[a.length - 1]; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  root.Charts = { lineChart: lineChart, esc: esc };
})(window);
