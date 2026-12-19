import json
import os
import subprocess
import pytest
from fastapi.testclient import TestClient
from fakeredis import FakeRedis
from redis import RedisError
from api import create_app, DIST, forecast


def test_api(tmp_path):
    cache = FakeRedis()
    db = os.getenv("TEST_DATABASE_URL", "sqlite:///"+str(tmp_path/"test.db"))
    with TestClient(create_app(db, cache)) as client:
        health = client.get("/api/health").json()
        assert health["cache"] == "connected"
        assert health["database"] == ("postgresql" if db.startswith("postgresql") else "sqlite")
        assert "window.marketAPI=true" in client.get("/").text
        assert len(client.get("/api/instruments").json()) == 22
        assert client.get("/api/instruments?q=orbit glass").json()[0]["symbol"] == "ORB-X"
        assert client.get("/api/history/SIM%20100").status_code == 200
        assert client.get("/api/history/unknown").status_code == 404
        assert client.get("/api/forecast/CED-X?horizon=4").status_code == 422
        url = "/api/forecast/ced-x?horizon=20"
        first = client.get(url)
        assert first.headers["x-cache"] == "MISS"
        second = client.get(url)
        assert second.headers["x-cache"] == "HIT"
        assert second.json() == first.json()
        assert client.get("/api/forecast/CED-X?horizon=1").headers["x-cache"] == "MISS"
        def fail(*args):
            raise RedisError()
        cache.get = cache.setex = fail
        assert client.get(url).json() == first.json()
    with TestClient(create_app(db)) as client:
        assert client.get("/api/forecast/ORB-X").status_code == 200


def test_browser_parity():
    script = """
    const {research}=require('./dist/model.js');
    const raw=require('fs').readFileSync('./dist/synthetic.js','utf8');
    const data=JSON.parse(raw.trim().slice('const historyData='.length,-1));
    console.log(JSON.stringify(data.assets.flatMap(s=>[1,5,20].map(h=>research(s.rows.map(r=>r[4]),h)))))
    """
    expected = iter(json.loads(subprocess.check_output(["node", "-e", script],cwd=DIST.parent)))
    assets = json.loads((DIST/"synthetic.js").read_text().strip()[len("const historyData="):-1])["assets"]
    for asset in assets:
        for h in (1, 5, 20):
            assert forecast([row[4] for row in asset["rows"]],h) == pytest.approx(next(expected))


def test_agents(tmp_path, monkeypatch):
    import agents
    with TestClient(create_app("sqlite:///"+str(tmp_path/"agents.db"))) as client:
        def ask(text, use=False):
            return client.post("/api/research", json=dict(question=text, symbol="LUM-X",use_model=use))
        result = ask("Compare CED-X with Orbit Glass and forecast").json()
        assert [s["symbol"] for s in result["sources"]] == ["CED-X","ORB-X"]
        assert "Lowest daily volatility" in result["text"]
        assert "5-session estimate" in result["text"]
        for item in result["sources"]:
            data = client.get(item["path"]).json()
            closes = [r[4] for r in data["rows"]]
            assert f"{(closes[-1]/closes[-21]-1)*100:+.2f}%" in result["text"]
        assert ask("Should I buy CED-X?").status_code == 422
        assert ask("Compare ORB-X and XYZ").status_code == 422
        assert ask("Risk for XYZ").status_code == 422
        def offline(_):
            raise TimeoutError()
        monkeypatch.setattr(agents,"classify",offline)
        assert "unavailable" in ask("risk",True).json()["engine"]
        monkeypatch.setattr(agents,"classify",lambda _:("mock","risk"))
        assert "Max drawdown" in ask("How bumpy is CED-X?",True).json()["text"]
        assert agents.risk([10]*21)["volatility"] == 0
        assert agents.technical([10]*21)["rsi"] == 50


def test_fixture_provenance():
    from generate import build
    assert (DIST / "synthetic.js").read_bytes() == build().encode()
    assert not (DIST / "history.js").exists()

def test_accounts(tmp_path):
    from secrets import token_hex
    db = os.getenv("TEST_DATABASE_URL", "sqlite:///"+str(tmp_path/"accounts.db"))
    alice = {"username": "u"+token_hex(5), "password": token_hex(16)}
    bob = dict(alice, username="b"+token_hex(5))
    with TestClient(create_app(db)) as client:
        assert client.get("/api/watchlist").status_code == 401
        assert client.post("/api/account/register", json=alice).status_code == 403
        client.headers.update({"X-Quant-Lab": "1"})
        registered = client.post("/api/account/register", json=alice)
        assert registered.status_code == 200
        assert "HttpOnly" in registered.headers["set-cookie"]
        assert "no-store" in registered.headers["cache-control"]
        assert client.post("/api/account/register", json=alice).status_code == 409
        for _ in range(2):
            assert client.put("/api/watchlist/CED-X").json()["symbols"] == ["CED-X"]
        assert client.put("/api/watchlist/CSV").status_code == 404
        client.delete("/api/session")
        assert client.put("/api/watchlist/CED-X").status_code == 401
        assert client.post("/api/account/register",json=bob).json()["symbols"] == []
        client.delete("/api/session")
        assert client.post("/api/account/login",json=dict(alice,password=token_hex(16))).status_code == 401
        assert client.post("/api/account/login",json=alice).json()["symbols"] == ["CED-X"]
        assert client.delete("/api/watchlist/CED-X").json()["symbols"] == []
