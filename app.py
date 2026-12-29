#!/usr/bin/env python3
"""XO energy-money model dashboard. Loopback only (127.0.0.1). Stdlib only.

Read-only: every API request re-reads the source files from DATA_ROOT, so a refresh
only needs new files copied into DATA_ROOT (paths mirror the box's /workspace layout).
This server never writes to DATA_ROOT.
"""
import csv, hashlib, io, json, math, os, re, sys, threading, time, urllib.request
from zoneinfo import ZoneInfo
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlsplit

HOST = "127.0.0.1"  # loopback only, never change
PORT = int(os.environ.get("XO_PORT", "8743"))
APP_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_ROOT = os.environ.get("XO_DATA_ROOT", os.path.join(APP_DIR, "data"))
STATIC_DIR = os.path.join(APP_DIR, "static")
VERSION = "1.2.0"

# key -> path relative to DATA_ROOT (relative to DATA_ROOT)
FILES = {
    "margin": "xo_energy_model/data/pit/m_mstar_gap_monthly.csv",
    "paper_log": "shared/meponzi/btc-signal-backtests/paper/paper_log.csv",
    "paper_state": "shared/meponzi/btc-signal-backtests/paper/state.json",
    "scorecard": "xo_energy_model/structural_v5/scorecard_monthly.csv",
    "treasury": "xo_energy_model/data/pit/treasury_leverage_pit.csv",
    "switch_params": "xo_energy_model/data/pit/strategy_switch_pit_params.json",
    "power": "xo_energy_model/data/pit/miner_power_cost_pit.csv",
    "eta": "xo_energy_model/data/pit/fleet_eta_vintage_monthly.csv",
    "hashrate": "xo_energy_model/data/pit/hashrate_daily_pit.csv",
    "feed_latest": "xo_energy_model/feed/v5_feed_latest.json",
    "feed_history": "xo_energy_model/feed/v5_feed_history_monthly.jsonl",
}
NODE_FLOWS_DIR = "xo_energy_model/data/node_watch/export/entity_daily"  # stub only; not read

COLS = {
    "margin": ["month", "price_month_end", "price_date", "partial_month", "p_el_usd_kwh", "p_el_method", "eta_JTH",
               "eta_basis_flag", "kWh_per_BTC", "M", "Mstar", "halflife_m", "gap_ln", "Mstar_sinceO2", "gap_ln_sinceO2",
               "Mstar_rolling36", "gap_ln_rolling36", "Mstar_rolling60", "gap_ln_rolling60", "M_cautious", "Mstar_cautious",
               "gap_ln_cautious", "M_current", "Mstar_current", "gap_ln_current"],
    "treasury": ["date", "company", "btc_held_known", "debt_known", "pref_known", "shares_known", "shares_diluted_known",
                 "leverage", "mNAV", "mNAV_ev", "mNAV_diluted", "mNAV_diluted_itm", "mNAV_ev_diluted", "usd_reserve_known",
                 "btc_price", "equity_close", "btc_nav", "shares_anchor_asof", "last_known_event", "diluted_status"],
    "power": ["date", "usd_per_kwh", "n_points_known", "n_firms_used", "newest_period_end", "method", "source",
              "kWh_per_BTC", "P", "M_pit", "M_v5", "p_el_v5"],
    "eta": ["date", "eta_current", "eta_first_archived", "eta_asof_snapshot", "eta_asof_bridge", "bridge_n_firms",
            "eta_asof_bridge_cautious", "eta_asof_anchors_only"],
    "hashrate": ["date", "blocks", "difficulty", "hashrate_EH_implied", "hashrate_EH_implied_7d", "hashrate_EH_mempool",
                 "btc_subsidy", "fees_btc", "btc_mined", "usable_date"],
}


def path_of(key):
    return os.path.join(DATA_ROOT, FILES[key])


def file_meta(key, with_sha=False):
    p = path_of(key)
    m = {"key": key, "rel": FILES[key], "exists": os.path.isfile(p)}
    if m["exists"]:
        st = os.stat(p)
        m["size"] = st.st_size
        m["mtime"] = datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat()
        if with_sha:
            h = hashlib.sha256()
            with open(p, "rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
            m["sha256"] = h.hexdigest()
    return m


def conv(v):
    if v is None:
        return None
    s = v.strip()
    if s == "":
        return None
    if s in ("True", "true", "TRUE"):
        return True
    if s in ("False", "false", "FALSE"):
        return False
    if s[0].isdigit() or s[0] in "+-.":
        if s.count("-") >= 2 and ":" not in s and len(s) <= 10 and s[4:5] == "-":
            return s  # a date like 2026-11-20
        try:
            x = float(s)
            return x if math.isfinite(x) else None
        except ValueError:
            return s
    return s


def read_csv(key, cols=None):
    """Return dict(meta, columns, rows) for a CSV. Missing file -> exists False, rows []."""
    meta = file_meta(key)
    out = {"meta": meta, "columns": [], "rows": []}
    if not meta["exists"]:
        return out
    with open(path_of(key), "r", encoding="utf-8-sig", newline="") as f:
        text = f.read()
    if not text.strip():
        return out
    rd = csv.reader(io.StringIO(text))
    try:
        header = [h.strip() for h in next(rd)]
    except StopIteration:
        return out
    if header and header[0] == "":
        header[0] = "date"
    keep = [i for i, h in enumerate(header) if (cols is None or h in cols)]
    out["columns"] = [header[i] for i in keep]
    for row in rd:
        if not row or not any(c.strip() for c in row):
            continue
        out["rows"].append({header[i]: conv(row[i] if i < len(row) else "") for i in keep})
    return out


def read_json(key):
    meta = file_meta(key)
    out = {"meta": meta, "data": None}
    if meta["exists"]:
        try:
            with open(path_of(key), "r", encoding="utf-8") as f:
                out["data"] = json.load(f, parse_constant=lambda c: None)  # NaN/Infinity -> null
        except (ValueError, OSError) as e:
            out["error"] = f"unreadable: {type(e).__name__}"
    return out


def read_feed_history():
    """Parse the monthly feed jsonl, keeping only the fields the UI needs. Bad lines are counted, not fatal."""
    meta = file_meta("feed_history")
    out = {"meta": meta, "rows": [], "bad_lines": 0}
    if not meta["exists"]:
        return out
    with open(path_of("feed_history"), "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                r = json.loads(line, parse_constant=lambda c: None)
                s4 = r.get("s4") or {}
                rg = r.get("regime") or {}
                cx = r.get("context") or {}
                out["rows"].append({
                    "period": r.get("period"), "as_of": r.get("as_of"), "status": r.get("status"), "record_type": r.get("record_type"),
                    "model_version": r.get("model_version"),
                    "s4": {k: s4.get(k) for k in ("status", "weight_raw", "weight_smoothed", "score")},
                    "regime": {k: rg.get(k) for k in ("margin_regime", "confidence", "margin_z")},
                    "context": {k: cx.get(k) for k in ("M", "M_star", "ln_gap", "z")} if isinstance(cx, dict) else None})
            except (ValueError, AttributeError):
                out["bad_lines"] += 1
    return out



# ---------------------------------------------------------------- live quotes (server-side, cached)
# Free public endpoints, no API keys, no Google. Only these fixed URLs are ever fetched.
LIVE_TTL_S = int(os.environ.get("XO_LIVE_TTL_S", "900"))      # 15-minute cache
LIVE_TIMEOUT_S = 6
LIVE_UA = "Mozilla/5.0 (X11; Linux x86_64) xo-energy-dashboard/" + VERSION
BTC_SOURCES = [  # first good one is used; the rest are a cross-check
    ("Coinbase Exchange", "https://api.exchange.coinbase.com/products/BTC-USD/ticker"),
    ("Kraken", "https://api.kraken.com/0/public/Ticker?pair=XBTUSD"),
    ("Bitstamp", "https://www.bitstamp.net/api/v2/ticker/btcusd/"),
    ("mempool.space", "https://mempool.space/api/v1/prices"),
]
MSTR_SOURCE = ("Nasdaq public quote API", "https://api.nasdaq.com/api/quote/MSTR/info?assetclass=stocks")
_live_lock = threading.Lock()
_live_cache = {"at": 0.0, "data": None}


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": LIVE_UA, "Accept": "application/json, text/plain, */*"})
    with urllib.request.urlopen(req, timeout=LIVE_TIMEOUT_S) as r:
        return json.loads(r.read(200_000).decode("utf-8"))


def _iso_utc(ts):
    return datetime.fromtimestamp(float(ts), timezone.utc).isoformat()


def _btc_quote(name, url):
    d = _get_json(url)
    if name == "Coinbase Exchange":
        t = d.get("time")
        if isinstance(t, str):  # trim nanoseconds to microseconds so every browser parses it
            t = re.sub(r"(\.\d{6})\d+", r"\1", t)
        return float(d["price"]), t
    if name == "Kraken":
        if d.get("error"):
            raise ValueError("kraken error")
        return float(next(iter(d["result"].values()))["c"][0]), None
    if name == "Bitstamp":
        return float(d["last"]), _iso_utc(d["timestamp"])
    if name == "mempool.space":
        return float(d["USD"]), _iso_utc(d["time"])
    raise ValueError("unknown source")


def _mstr_quote():
    d = _get_json(MSTR_SOURCE[1])["data"]
    pd_ = d["primaryData"]
    px = float(str(pd_["lastSalePrice"]).replace("$", "").replace(",", ""))
    raw = pd_.get("lastTradeTimestamp") or ""
    iso = None
    try:  # e.g. "Nov 24, 2026 2:42 PM ET"
        txt = raw.replace(" ET", "").replace("DATA AS OF ", "").strip()
        iso = datetime.strptime(txt, "%b %d, %Y %I:%M %p").replace(tzinfo=ZoneInfo("America/New_York")).astimezone(timezone.utc).isoformat()
    except ValueError:
        pass
    return px, iso, raw, d.get("marketStatus")


def fetch_live():
    now = datetime.now(timezone.utc).isoformat()
    out = {"fetched_utc": now, "ttl_s": LIVE_TTL_S, "btc": None, "btc_crosscheck": [], "mstr": None, "errors": []}
    for name, url in BTC_SOURCES:
        try:
            px, ts = _btc_quote(name, url)
            if not (1_000 < px < 10_000_000):
                raise ValueError("implausible price")
            q = {"price": px, "source": name, "quote_time_utc": ts or now, "quote_time_is_fetch_time": ts is None}
            if out["btc"] is None:
                out["btc"] = q
            else:
                out["btc_crosscheck"].append(q)
                if len(out["btc_crosscheck"]) >= 1:
                    break
        except Exception as e:  # never fatal
            out["errors"].append(f"BTC {name}: {type(e).__name__}")
    try:
        px, iso, raw, mkt = _mstr_quote()
        if not (0.5 < px < 100_000):
            raise ValueError("implausible price")
        out["mstr"] = {"price": px, "source": MSTR_SOURCE[0], "quote_time_utc": iso, "quote_time_raw": raw, "market_status": mkt}
    except Exception as e:
        out["errors"].append(f"MSTR {MSTR_SOURCE[0]}: {type(e).__name__}")
    return out


def live_quotes(force=False):
    """15-minute cache. On a failed refresh the last good quote is kept and marked."""
    with _live_lock:
        age = time.time() - _live_cache["at"]
        if not force and _live_cache["data"] is not None and age < LIVE_TTL_S:
            d = dict(_live_cache["data"]); d["cache_age_s"] = round(age); d["cached"] = True
            return d
        fresh = fetch_live()
        prev = _live_cache["data"]
        for k in ("btc", "mstr"):
            if fresh[k] is None and prev and prev.get(k):
                fresh[k] = dict(prev[k]); fresh[k]["carried_from_earlier_fetch"] = True
        _live_cache["at"] = time.time(); _live_cache["data"] = fresh
        if fresh["btc"] is None or fresh["mstr"] is None or fresh["btc"].get("carried_from_earlier_fetch") or fresh["mstr"].get("carried_from_earlier_fetch"):
            _live_cache["at"] = time.time() - LIVE_TTL_S + 120   # retry a failed source after 2 minutes
        d = dict(fresh); d["cache_age_s"] = 0; d["cached"] = False
        return d


def api(route):
    if route == "/api/version":
        return {"app": "xo-energy-dashboard", "version": VERSION, "data_root_rel": "data/",
                "server_time_utc": datetime.now(timezone.utc).isoformat(),
                "files": [file_meta(k, with_sha=True) for k in FILES]}
    if route == "/api/margin":
        return read_csv("margin", COLS["margin"])
    if route == "/api/paper":
        return {"log": read_csv("paper_log"), "state": read_json("paper_state")}
    if route == "/api/scorecard":
        return read_csv("scorecard")
    if route == "/api/treasury":
        return {"pit": read_csv("treasury", COLS["treasury"]), "params": read_json("switch_params")}
    if route == "/api/inputs":
        return {"power": read_csv("power", COLS["power"]), "eta": read_csv("eta", COLS["eta"]),
                "hashrate": read_csv("hashrate", COLS["hashrate"])}
    if route == "/api/feed":
        return {"latest": read_json("feed_latest"), "history": read_feed_history()}
    if route == "/api/live":
        return live_quotes()
    if route == "/api/nodeflows":
        return {"status": "coming_later", "source": NODE_FLOWS_DIR, "basis": "cio",
                "note": "Not wired up. Provisional, labels under review (poly). minunwello: node flows add nothing reliable yet."}
    return None


STATIC = {"/": ("index.html", "text/html; charset=utf-8"),
          "/index.html": ("index.html", "text/html; charset=utf-8"),
          "/style.css": ("style.css", "text/css; charset=utf-8"),
          "/charts.js": ("charts.js", "text/javascript; charset=utf-8"),
          "/shape.js": ("shape.js", "text/javascript; charset=utf-8"),
          "/app.js": ("app.js", "text/javascript; charset=utf-8")}
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}", "127.0.0.1", "localhost"}


class H(BaseHTTPRequestHandler):
    server_version = "xo-energy-dashboard"
    sys_version = ""

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def guard(self):
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            self.send(403, b"loopback only", "text/plain"); return False
        if (self.headers.get("Host") or "") not in ALLOWED_HOSTS:
            self.send(403, b"bad host", "text/plain"); return False
        return True

    def do_GET(self):
        if not self.guard():
            return
        route = urlsplit(self.path).path
        if route.startswith("/api/"):
            try:
                data = api(route)
            except Exception as e:  # never leak paths or stack traces
                self.log_message("api error %s: %s", route, type(e).__name__)
                return self.send(500, json.dumps({"error": type(e).__name__}).encode(), "application/json")
            if data is None:
                return self.send(404, b'{"error":"not found"}', "application/json")
            return self.send(200, json.dumps(data, allow_nan=False, separators=(",", ":")).encode(), "application/json")
        if route in STATIC:
            name, ctype = STATIC[route]
            with open(os.path.join(STATIC_DIR, name), "rb") as f:
                return self.send(200, f.read(), ctype)
        self.send(404, b"not found", "text/plain")

    do_HEAD = do_GET


if __name__ == "__main__":
    srv = ThreadingHTTPServer((HOST, PORT), H)
    print(f"xo-energy-dashboard {VERSION} on http://{HOST}:{PORT}/ data={DATA_ROOT}", flush=True)
    srv.serve_forever()
