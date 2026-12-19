# Rohit’s Quant Lab

[![Verify and publish](https://github.com/RohitChauhan18/rohit-quant-lab/actions/workflows/verify.yml/badge.svg)](https://github.com/RohitChauhan18/rohit-quant-lab/actions/workflows/verify.yml)

Explore 22 fictional price series, compare risk, and see how a simple forecasting model performs against two baselines. Every bundled price is generated offline. The application has no exchange connection, live quotes or order execution.

**[Open the browser demo](https://rohitchauhan18.github.io/rohit-quant-lab/)** · [Run locally](#run-locally) · [Docker Compose](#docker-compose) · [Architecture](#architecture) · [Tests](#tests)

![Full local dashboard with a simulated price chart, backtest, market explorer and LangGraph assistant](docs/dashboard.png)

*Full local dashboard. [View the mobile research report](docs/research.png).*

## Choose a version

| Capability | GitHub Pages | Local Python | Docker Compose |
| --- | --- | --- | --- |
| Candles, RSI, MACD, Bollinger bands and backtests | Browser | Browser + API | Browser + API |
| Research | Keyword shortcuts | LangGraph with optional local Qwen | LangGraph with keyword routing |
| Watchlists | Browser storage | Guest or SQLite account | Guest or PostgreSQL account |
| Forecast cache | None | Optional Redis | Redis |
| CSV imports | Browser only | Browser only | Browser only |

In **Overview**, select LUM-X and switch between line and candlestick views. Select the star to save an instrument, then open **Markets → Saved**. Choose **Forecast → 5D** to compare the model with the baselines. The public demo runs entirely in your browser. To try the Python research graph or sign in, use one of the following setups.

## Run locally

Use Python 3.14 and Git. Node.js 24 is needed for the test suite only. Run the commands from the repository root.

~~~sh
git clone https://github.com/RohitChauhan18/rohit-quant-lab.git
cd rohit-quant-lab
~~~

**Windows PowerShell**

~~~powershell
py -3.14 -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
.venv/Scripts/python -m uvicorn api:app --host 127.0.0.1 --port 8775
~~~

**macOS or Linux**

~~~sh
python3.14 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn api:app --host 127.0.0.1 --port 8775
~~~

Open [the dashboard](http://127.0.0.1:8775/) or [interactive API docs](http://127.0.0.1:8775/docs). The first run creates a local SQLite database. Stop the server with Ctrl+C.

To use a persistent watchlist, choose **Sign in → Create account** with a username of 3–32 letters, digits, underscores or hyphens and a unique password of at least 12 characters. Guest and account lists are separate. Signing out restores the browser list.

### Optional local model

Start Ollama locally, run `ollama pull qwen2.5:1.5b` if needed, then check **Use local Qwen for questions** in Research. Try “Compare CED-X and ORB-X on risk” or “Forecast LUM-X for 5 sessions”. The local model classifies intent. Python computes the numbers and supplies links to the source rows. Explicit keywords still work without Ollama. The Compose setup does not include an Ollama service.

## Docker Compose

Install Docker with Compose v2. Set a unique hexadecimal password in your shell before the first launch. Save it securely and reuse it with the same PostgreSQL volume. Do not commit credentials.

~~~powershell
# Windows PowerShell
$env:POSTGRES_PASSWORD = python -c "import secrets; print(secrets.token_hex(32))"
docker compose up --build -d
~~~

~~~sh
# macOS or Linux
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
docker compose up --build -d
~~~

Open [the Compose dashboard](http://127.0.0.1:8776/) and check [service health](http://127.0.0.1:8776/api/health). Expect `postgresql`, `connected` and 22 instruments. Only the API port is published, on loopback. Run `docker compose logs api` for startup errors. Run `docker compose down` to stop the stack while retaining the database volume.

## Architecture

```mermaid
flowchart TD
    G[Seeded Python generator] --> F[Simulated OHLC fixtures]
    F --> UI[Browser dashboard]
    CSV[Local CSV] --> JS[Browser analytics]
    UI <--> JS
    UI -->|Same origin| API[FastAPI]
    F -->|Seed on startup| DB[(SQLite or PostgreSQL)]
    API <--> DB
    API --> AUTH[Sessions and watchlists]
    AUTH --> DB
    API --> KNN[Forecast service]
    KNN <--> R[(Optional Redis)]
    API --> ROUTE[LangGraph router]
    ROUTE -. Optional intent classification .-> Q[Local Ollama]
    ROUTE --> T[Technical indicators]
    ROUTE --> V[Risk metrics]
    ROUTE --> P[Forecast and backtest]
    T --> REPORT[Report with source rows]
    V --> REPORT
    P --> REPORT
    REPORT --> UI
```

- **Data path.** The server hashes the generated fixture and stores each series under that snapshot. Redis keys include the snapshot, symbol and horizon. Forecasts expire after one hour. On a cache failure the API recalculates the result.
- **Research path.** The router resolves supported symbols and selects tasks. Independent graph nodes calculate technical indicators, volatility, drawdown and forecasts. The report ranks instruments only when the recent dates match.
- **Browser fallback.** JavaScript can run the same forecast without the server. Imported files never enter the API. Use a single CSV with Date and Close columns, 100–5,000 unique ISO dates and positive closes. Only import data you are authorized to process.
- **Accounts.** Passwords use Argon2id. The database stores digests of random session tokens. Cookies are HttpOnly and SameSite Strict, sessions expire after eight hours, and logout revokes the token. The local prototype has no password reset or email verification.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///quantlab.db` | SQLAlchemy database URL. Use the postgresql+psycopg driver for PostgreSQL. |
| `REDIS_URL` | Unset | Optional forecast cache |
| `OLLAMA_MODEL` | `qwen2.5:1.5b` | Installed model served on loopback port 11434 |
| `POSTGRES_PASSWORD` | Required by Compose | PostgreSQL initialization and API connection |
| `SECURE_COOKIE` | Automatic on HTTPS | Set to 1 when TLS terminates at a trusted proxy |

### API

| Request | Result |
| --- | --- |
| GET `/api/health` | Storage, cache and synthetic snapshot status |
| GET `/api/instruments?q=orbit` | Search by symbol or company |
| GET `/api/history/ORB-X` | Daily date, open, high, low and close rows |
| GET `/api/forecast/CED-X?horizon=5` | Estimate, baseline errors and direction counts |
| POST `/api/research` | Report, routing method and evidence links |
| GET `/api/watchlist` | Signed-in account’s saved symbols |

~~~sh
curl -X POST http://127.0.0.1:8775/api/research \
  -H 'Content-Type: application/json' \
  -d '{"question":"Compare CED-X and ORB-X on risk","symbol":"CED-X","horizon":5,"use_model":false}'
~~~

## Model and evaluation

For each decision date, the model compares 1-, 5- and 20-session returns against up to 500 past sessions. It averages the subsequent returns of the 15 nearest neighbors by Euclidean distance. Only outcomes already observed on the decision date qualify. Evaluation uses non-overlapping 1-, 5- or 20-session windows over up to 120 recent sessions.

On the bundled **LUM-X five-session** simulation, the model got **11 of 24** directions right versus **10 of 24** for always predicting an increase. Its mean absolute error was **3.26 percentage points**, worse than **2.88** for predicting zero change. Direction and magnitude measure different errors. This small synthetic experiment provides no evidence of investment performance.

## Tests

Run from the activated virtual environment with Node.js 24 on PATH. On Windows, replace `python` with `.venv/Scripts/python` when the environment is not activated.

~~~sh
python -m pip install -r requirements-test.txt
python -m pytest -q
node test.js
~~~

Tests check fixture regeneration, account isolation, logout, watchlist persistence, CSV validation, time-ordered backtesting, cache fallback, research routing and Python/JavaScript parity across 66 cases. To regenerate the fictional series, run `python generate.py`. Set `TEST_DATABASE_URL` only to a disposable test database.

[GitHub Actions](.github/workflows/verify.yml) runs the suites, starts the Compose stack, checks PostgreSQL and Redis, and exercises the dashboard in Chromium. A successful push to main publishes only `dist/` to GitHub Pages. No database, session secrets or local model are deployed there.

## Scope and license

Educational simulation only. The local server is intended for development. Public hosting of the full API would require additional controls including HTTPS, shared request throttling, secrets management and operational monitoring. No trading recommendations, exchange data or investment services are provided.

[MIT](LICENSE) covers the original code and simulated fixtures. Third-party dependencies and separately installed models retain their own licenses.
