from contextlib import asynccontextmanager
from pathlib import Path
import hashlib
import json
import os

from accounts import tables, register_accounts
from agents import Question, build_graph
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from redis import Redis, RedisError
from sqlalchemy import create_engine, Column, MetaData, Table, String, JSON, select

DIST = Path(__file__).resolve().parent / "dist"
metadata = MetaData()
account_schema = tables(metadata)
series = Table("price_series", metadata,
               Column("snapshot", String(64), primary_key=True),
               Column("symbol", String(32), primary_key=True),
               Column("data", JSON, nullable=False))


def forecast(p, h):
    def change(i, k):
        return p[i] / p[i-k] - 1

    features = {i: [change(i, k) for k in (5, 20, 1)] for i in range(20, len(p))}

    def predict(t):
        def distance(i):
            return sum((a-b)**2 for a, b in zip(features[i], features[t]))
        neighbors = sorted(range(max(20, t-500), t-h+1), key=distance)[:15]
        return sum(change(i+h, h) for i in neighbors) / len(neighbors)

    hits = base = count = 0
    err = flat = 0.0
    n = len(p)
    for i in range(n-1-h, max(40+h, n-121)-1, -h):
        y, f = change(i+h, h), predict(i)
        hits += (y > 0) - (y < 0) == (f > 0) - (f < 0)
        base += y > 0
        count += 1
        err += abs(y-f)
        flat += abs(y)
    return dict(forecast=predict(n-1), hits=hits, base=base, count=count,
                err=err/count, flat=flat/count)


def create_app(database=None, cache=None):
    engine = create_engine(database or os.getenv("DATABASE_URL", "sqlite:///quantlab.db"),
                           pool_pre_ping=True)
    if cache is None and os.getenv("REDIS_URL"):
        cache = Redis.from_url(os.environ["REDIS_URL"], socket_timeout=.4,
                               socket_connect_timeout=.4, decode_responses=True)
    raw = (DIST / "synthetic.js").read_text(encoding="utf8").strip()
    snapshot = hashlib.sha256(raw.encode()).hexdigest()
    bundle = json.loads(raw.removeprefix("const historyData=").removesuffix(";"))
    if not bundle.get("synthetic") or not all(x.get("synthetic") for x in bundle["assets"]):
        raise ValueError("Only generated fixtures may be served")
    symbols = [a["symbol"] for a in bundle["assets"]]

    @asynccontextmanager
    async def lifespan(app):
        metadata.create_all(engine)
        with engine.begin() as conn:
            if engine.dialect.name == "postgresql":
                conn.exec_driver_sql("SELECT pg_advisory_xact_lock(762425)")
            existing = set(conn.scalars(select(series.c.symbol).where(series.c.snapshot == snapshot)))
            for asset in bundle["assets"]:
                if asset["symbol"] not in existing:
                    conn.execute(series.insert().values(snapshot=snapshot, symbol=asset["symbol"], data=asset))
        yield
        engine.dispose()
        if cache is not None:
            cache.close()

    app = FastAPI(title="Quant Lab Research API", version="0.3.0", lifespan=lifespan)

    register_accounts(app, engine, account_schema, symbols)

    @app.middleware("http")
    async def private_responses(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    def fetch(symbol):
        with engine.connect() as conn:
            item = conn.scalar(select(series.c.data).where(
                series.c.symbol == symbol.upper(), series.c.snapshot == snapshot))
        if not item:
            raise HTTPException(404, "Symbol not in this snapshot")
        return item

    graph = build_graph(symbols, fetch, forecast)

    @app.post("/api/research")
    def research(query: Question):
        try:
            return graph.invoke({"query": query})["report"]
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/api/health")
    def health():
        fetch(symbols[0])
        try:
            state = "connected" if cache is not None and cache.ping() else "disabled"
        except RedisError:
            state = "unavailable"
        return dict(synthetic=True, database=engine.dialect.name, cache=state, instruments=len(symbols),
                    as_of=bundle["assets"][0]["rows"][-1][0])

    @app.get("/api/instruments")
    def instruments(q: str = Query("", max_length=80)):
        return [dict(synthetic=True, symbol=x["symbol"], name=x["name"], date=x["rows"][-1][0],
                     close=x["rows"][-1][4]) for x in bundle["assets"]
                if q.lower() in (x["symbol"]+" "+x["name"]).lower()]

    @app.get("/api/history/{symbol}")
    def history(symbol: str):
        return fetch(symbol)

    @app.get("/api/forecast/{symbol}")
    def analyze(symbol: str, response: Response, horizon: int = 5):
        if horizon not in (1, 5, 20):
            raise HTTPException(422, "Use 1, 5 or 20 sessions")
        symbol = symbol.upper()
        if symbol not in symbols:
            raise HTTPException(404, "Unknown symbol")
        key = f"quantlab:v1:{snapshot}:{symbol}:{horizon}"
        response.headers["X-Cache"] = "BYPASS"
        if cache is not None:
            try:
                saved = cache.get(key)
                if saved:
                    result = json.loads(saved)
                    response.headers["X-Cache"] = "HIT"
                    return result
            except (ValueError, RedisError):
                pass
        rows = fetch(symbol)["rows"]
        result = dict(synthetic=True, symbol=symbol, horizon=horizon, as_of=rows[-1][0],
                      **forecast([r[4] for r in rows], horizon))
        if cache is not None:
            try:
                cache.setex(key, 3600, json.dumps(result))
                response.headers["X-Cache"] = "MISS"
            except RedisError:
                pass
        return result

    @app.get("/", response_class=HTMLResponse)
    def home():
        return (DIST / "index.html").read_text(encoding="utf8").replace(
            '<script src="desk.js">', '<script>window.marketAPI=true</script><script src="desk.js">')

    app.mount("/", StaticFiles(directory=DIST))
    return app


app = create_app()
