"""Build deterministic fictional candles offline. No market data inputs."""
from datetime import date, timedelta
from pathlib import Path
from random import Random
import json

NAMES = ["SIM 100", "SIM 30", "Lumen Works", "Cedar Cloud", "Orbit Glass",
         "Pebble Energy", "Ember Transit", "Grove Foods", "Reef Robotics",
         "Slate Signal", "Mist Textiles", "Rune Materials", "Kite Fabrication",
         "Birch Devices", "Moss Logistics", "Vista Foundry", "Ridge Compute",
         "Frost Systems", "Wave Circuits", "North Engines", "Echo Metals", "Zen Paper"]


def build():
    assets = []
    for i, name in enumerate(NAMES):
        rng = Random(8440+i)
        symbol = name if i < 2 else name[:3].upper()+"-X"
        price = rng.randint(100, 2600)
        day = date(2000, 1, 3)
        rows = []
        while len(rows) < 500:
            if day.weekday() < 5:
                opening = price * (1 + rng.uniform(-.007, .007))
                price = opening * (1 + rng.uniform(-.023, .024))
                high = max(opening, price) * (1 + rng.random()*.011)
                low = min(opening, price) * (1 - rng.random()*.011)
                rows.append([day.isoformat(), *[round(x, 2) for x in (opening, high, low, price)]])
            day += timedelta(days=1)
        assets.append(dict(synthetic=True, name=name, symbol=symbol, rows=rows))
    assert len({x["symbol"] for x in assets}) == len(assets)
    return "const historyData="+json.dumps(dict(synthetic=True,assets=assets),separators=(",",":"))+";"


if __name__ == "__main__":
    Path(__file__).with_name("dist").joinpath("synthetic.js").write_bytes(build().encode())
