# XO Energy-Money Model Dashboard

Localhost-only dashboard for inspecting the XO energy-money Bitcoin valuation model, miner margin series, MSTR treasury leverage switch, and paper-book backtest outputs.

## Stack

- **Server (`app.py`):** Python 3 standard-library `http.server` — read-only, binds `127.0.0.1` only, rejects non-loopback clients and foreign `Host` headers, re-reads data files on each request.
- **Frontend (`static/`):** Vanilla JavaScript (`app.js`, `shape.js`, `charts.js`) with inline SVG charts. No CDNs, no build step, no external fonts.
- **Tests (`test_shape.js`):** Node.js shape verification script for the JSON API endpoints.

## Included Data

`data/` contains public model series (daily hashrate, CBECI fleet efficiency vintages, miner power cost, monthly margin/gap series, MSTR treasury leverage series, model feed snapshots, and a simulated $10,000 paper-book log). No personal accounts or private balances are included.

## Running locally

```bash
python3 app.py
# Open http://127.0.0.1:8743/
```

Optional environment variables:

- `XO_PORT` — port to bind on `127.0.0.1` (default `8743`)
- `XO_DATA_ROOT` — override path to the `data/` directory

To run the Node shape test against a running instance:

```bash
mkdir -p /tmp/xo-api
for e in version margin paper scorecard treasury inputs nodeflows; do
  curl -s "http://127.0.0.1:8743/api/$e" > "/tmp/xo-api/api_$e.json"
done
node test_shape.js /tmp/xo-api
```

## Status

Working local research dashboard.
