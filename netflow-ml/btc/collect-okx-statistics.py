"""Collect only native OKX contract statistics for the BTC Pages fallback."""
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://openapi.okx.com"
INST = "BTC-USDT-SWAP"
ROOT = Path(__file__).resolve().parent / "data"

def get(path):
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + path, headers={"User-Agent": "BTC-OKX-public-statistics/1.0"})
            with urllib.request.urlopen(req, timeout=25) as response:
                result = json.load(response)
            if result.get("code") != "0" or not isinstance(result.get("data"), list):
                raise ValueError(str(result)[:200])
            return result["data"]
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)

def collect(period, field, old):
    endpoint = "/api/v5/rubik/stat/taker-volume-contract" if field == "flow" else "/api/v5/rubik/stat/contracts/open-interest-history"
    saved = {int(r[0]): r for r in old.get(field, [])}
    end = None
    for page in range(15):
        query = {"instId": INST, "period": period, "limit": 100}
        if field == "flow":
            query["unit"] = 2
        if end is not None:
            query["end"] = end
        rows = get(endpoint + "?" + urllib.parse.urlencode(query))
        if not rows:
            break
        overlap = any(int(r[0]) in saved for r in rows)
        for r in rows:
            if len(r) < 3 or any(float(x) < 0 for x in r[:3]):
                raise ValueError("Invalid native statistics")
            saved[int(r[0])] = r
        oldest = min(int(r[0]) for r in rows)
        if overlap or len(rows) < 100 or end is not None and oldest >= end:
            break
        end = oldest
        time.sleep(0.5)
    return [saved[t] for t in sorted(saved, reverse=True)[:1440]]

def main():
    ROOT.mkdir(exist_ok=True)
    for period in ("15m", "5m", "30m", "1H"):
        target = ROOT / ("okx-statistics-" + period + ".json")
        try:
            old = json.loads(target.read_text()) if target.exists() else {}
        except ValueError:
            old = {}
        if old.get("source") != "OKX" or old.get("instId") != INST:
            old = {}
        flow = collect(period, "flow", old)
        oi = collect(period, "oi", old)
        if not flow or not oi:
            raise ValueError("Empty OKX statistics")
        # Bundle native candles once on the collector, avoiding 15 browser round trips.
        candles = {int(r[0]): r for r in old.get("candles", [])}
        end = None
        for page in range(15):
            query = {"instId": INST, "bar": period, "limit": 100}
            if end is not None:
                query["after"] = end
            rows = get("/api/v5/market/history-candles?" + urllib.parse.urlencode(query))
            if not rows:
                break
            overlap = any(int(r[0]) in candles for r in rows)
            candles.update((int(r[0]), r) for r in rows)
            oldest = min(int(r[0]) for r in rows)
            if overlap or len(rows) < 100 or end is not None and oldest >= end:
                break
            end = oldest
            time.sleep(0.1)
        result = {"source": "OKX", "instId": INST, "period": period, "collectedAt": int(time.time() * 1000), "flow": flow, "oi": oi, "candles": [candles[t] for t in sorted(candles, reverse=True)[:1440]]}
        target.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
        print(period, len(flow), len(oi), flush=True)

if __name__ == "__main__":
    main()


