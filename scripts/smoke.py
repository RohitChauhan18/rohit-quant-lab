"""Integration checks against a fresh Compose stack."""
from urllib.request import Request, urlopen
import json

def call(path, body=None):
    data = json.dumps(body).encode() if body else None
    req = Request("http://127.0.0.1:8776/api/"+path, data,
                  headers={"Content-Type":"application/json"})
    with urlopen(req, timeout=15) as response:
        return json.load(response), response.headers.get("X-Cache")

health, _ = call("health")
assert health["database"] == "postgresql" and health["cache"] == "connected", health
assert health["synthetic"] and health["instruments"] == 22
one = call("forecast/CED-X?horizon=20")
two = call("forecast/CED-X?horizon=20")
assert one[1] == "MISS" and two[1] == "HIT" and one[0] == two[0]
report, _ = call("research", dict(question="Compare CED-X and ORB-X", symbol="CED-X", use_model=False))
assert len(report["sources"]) == 2 and report["synthetic"]
print("PostgreSQL, Redis cache and LangGraph comparison passed.")
