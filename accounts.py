"""Same-origin session authentication for the local and Compose dashboards."""
from collections import defaultdict, deque
from hashlib import sha256
import os
import secrets
from threading import Lock
import time

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy import Column, Integer, String, Table, delete, select
from sqlalchemy.exc import IntegrityError

COOKIE = "ql_session"
LIFETIME = 8 * 3600


class Login(BaseModel):
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,32}$")
    password: SecretStr = Field(min_length=12, max_length=128)


def tables(metadata):
    users = Table("accounts", metadata, Column("name", String(32), primary_key=True),
                  Column("password_hash", String(256), nullable=False))
    sessions = Table("sessions", metadata, Column("digest", String(64), primary_key=True),
                     Column("name", String(32), nullable=False), Column("expires", Integer, nullable=False))
    stars = Table("watchlist", metadata, Column("name", String(32), primary_key=True),
                  Column("symbol", String(32), primary_key=True))
    return users, sessions, stars


def register_accounts(app, engine, schema, symbols):
    users, sessions, stars = schema
    hasher = PasswordHasher()
    dummy = hasher.hash(secrets.token_hex(16))
    attempts = defaultdict(deque)
    lock = Lock()

    def guard(request):
        if request.headers.get("X-Quant-Lab") != "1":
            raise HTTPException(403, "Use the same-origin dashboard.")

    def digest(request):
        return sha256(request.cookies.get(COOKIE, "").encode()).hexdigest()

    def current(conn, request):
        name = conn.scalar(select(sessions.c.name).where(
            sessions.c.digest == digest(request), sessions.c.expires > int(time.time())))
        if not name:
            raise HTTPException(401, "Sign in to use your saved list.")
        return name

    def profile(conn, name):
        return {"username": name, "symbols": list(conn.scalars(
            select(stars.c.symbol).where(stars.c.name == name).order_by(stars.c.symbol)))}

    @app.post("/api/account/{action}")
    def authenticate(action: str, body: Login, request: Request, response: Response):
        guard(request)
        if action not in ("login", "register"):
            raise HTTPException(404)
        now = int(time.time())
        with lock:
            recent = attempts[request.client.host if request.client else "local"]
            while recent and recent[0] <= now-60:
                recent.popleft()
            if len(recent) >= 12:
                raise HTTPException(429, "Please wait one minute before trying again.")
            recent.append(now)
        name = body.username.lower()
        password = body.password.get_secret_value()
        token = secrets.token_urlsafe(32)
        with engine.begin() as conn:
            if action == "register":
                try:
                    conn.execute(users.insert().values(name=name, password_hash=hasher.hash(password)))
                except IntegrityError:
                    raise HTTPException(409, "Choose a different username.") from None
            else:
                encoded = conn.scalar(select(users.c.password_hash).where(users.c.name == name))
                try:
                    hasher.verify(encoded or dummy, password)
                except VerifyMismatchError:
                    raise HTTPException(401, "Incorrect username or password.") from None
                if not encoded:
                    raise HTTPException(401)
            conn.execute(delete(sessions).where(
                (sessions.c.expires <= now) | (sessions.c.digest == digest(request))))
            conn.execute(sessions.insert().values(name=name, expires=now+LIFETIME,
                         digest=sha256(token.encode()).hexdigest()))
            result = profile(conn, name)
        response.set_cookie(COOKIE, token, httponly=True, samesite="strict",
                            secure=request.url.scheme == "https" or os.getenv("SECURE_COOKIE") == "1",
                            max_age=LIFETIME, path="/api")
        return result

    @app.delete("/api/session")
    def logout(request: Request, response: Response):
        guard(request)
        with engine.begin() as conn:
            conn.execute(delete(sessions).where(sessions.c.digest == digest(request)))
        response.delete_cookie(COOKIE, path="/api")
        return {"signed_out": True}

    @app.get("/api/watchlist")
    def watchlist(request: Request):
        with engine.connect() as conn:
            return profile(conn, current(conn, request))

    @app.api_route("/api/watchlist/{symbol}", methods=["PUT", "DELETE"])
    def save(symbol: str, request: Request):
        guard(request)
        if symbol not in symbols:
            raise HTTPException(404, "Unknown simulated instrument.")
        with engine.begin() as conn:
            name = current(conn, request)
            if request.method == "PUT":
                try:
                    with conn.begin_nested():
                        conn.execute(stars.insert().values(name=name, symbol=symbol))
                except IntegrityError:
                    pass
            else:
                conn.execute(delete(stars).where(stars.c.name == name, stars.c.symbol == symbol))
            return profile(conn, name)
