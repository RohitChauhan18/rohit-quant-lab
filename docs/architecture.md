# High-level design

[System diagram](architecture.png) · [Research request](#research-request) · [Forecast cache](#forecast-cache) · [Failure handling](#failure-handling) · [Scaling decisions](#scaling-decisions) · [Source](../api.py)

## System boundary

The full application is a **modular monolith**. FastAPI serves the dashboard, session endpoints, forecast calculations and research graph from one Python service. The modules share a versioned set of simulated prices. PostgreSQL and Redis are separate containers in Compose. The public GitHub Pages demo runs JavaScript only.

![Browser, FastAPI modules, shared SQL storage, optional Redis and local Ollama](architecture.png)

[Open the vector diagram](architecture.svg)

The design optimizes for reproducibility on a laptop. All 22 simulated series fit in a small fixture, and one release can update both browser and Python calculations. Keeping them together avoids coordinating service versions. The cost is two implementations of the forecast calculation and contention between CPU-intensive work and interactive requests. [Parity tests](../test_api.py) check all 66 symbol and horizon combinations.

| Boundary | Responsibility | What crosses it |
| --- | --- | --- |
| Browser | Render charts, run offline calculations, keep guest preferences | Built-in symbol and horizon for forecasts. User question and selected symbol for research. CSV rows stay local. |
| FastAPI | Validate requests, resolve sessions, serve versioned series | SQL queries, cached forecast JSON and optional local intent requests |
| SQL database | Persist series, credentials, sessions and account lists | SQLite by default or PostgreSQL in Compose |
| Redis | Reuse forecasts across users for the same simulated snapshot | Only forecast results. No watchlists or questions. |
| Ollama | Optionally classify a question into a fixed intent | Question text and an intent label. No execution privileges. |

## Research request

![A comparison request routed through fixed LangGraph branches to an evidence-linked report](research-flow.png)

[Open the vector diagram](research-flow.svg) · [Graph implementation](../agents.py) · [Endpoint](../api.py)

For a comparison of CED-X and ORB-X with a five-session forecast, the server performs these steps.

1. The API validates the request. The router resolves the two symbols, checks the horizon and identifies tasks. With local inference enabled, Qwen can supply one intent when explicit task keywords have not already selected a task.
2. The router fetches both series from SQL using the current snapshot. The graph passes that request state to technical, risk and forecast nodes. Each node checks whether its task was requested and returns an empty update when skipped.
3. The graph waits for all three branches. The report builder checks that the last 21 dates match before comparing 20-session returns and daily volatility. It includes the dates and links to the source rows. If dates differ, the report omits the ranking.
4. The browser displays the report only if the request is still current. A changed symbol or horizon invalidates a pending answer.

### What the model controls

This is a **fixed workflow with optional intent classification**. The graph nodes called technical_agent, risk_agent and forecast_agent are Python functions. They neither choose tools nor delegate to each other. The model receives no calculation results. The report is assembled by code.

| Operation | Owner |
| --- | --- |
| Read one of five intent labels | Optional local Qwen call through /api/generate |
| Resolve instruments and select tasks | Python router |
| Calculate indicators, risk and forecasts | Deterministic Python functions |
| Decide whether a ranking is valid | Date-alignment check |
| Format the final report and evidence links | Python report builder |

The direct research path calls the forecast function in process. It does not issue a second HTTP request or consult Redis. This avoids a network round trip but repeats work for identical research requests.

## Forecast cache

~~~mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant R as Redis
    participant D as SQL
    B->>A: GET /api/forecast/CED-X?horizon=5
    A->>A: Validate symbol and horizon
    A->>R: GET version + snapshot + symbol + horizon
    alt Cached result
        R-->>A: Forecast JSON
        A-->>B: 200 with X-Cache HIT
    else Miss or cache unavailable
        A->>D: Read series by snapshot and symbol
        D-->>A: Ordered daily rows
        A->>A: Compute forecast and backtest
        opt Redis available
            A->>R: SETEX for 3600 seconds
        end
        A-->>B: 200 with X-Cache MISS or BYPASS
    end
~~~

The browser computes an immediate local estimate. When the API is available, it accepts a response only for the requested symbol, horizon and latest date. A backend release that changes the algorithm must also change the cache version. A new fixture changes the snapshot hash automatically.

**Capacity bound.** The current fixture contains 22 × 500 = 11,000 daily rows. There are 22 × 3 = 66 possible cache keys per snapshot and algorithm version. These are design bounds, not throughput measurements. A new snapshot can coexist with old keys until those expire. Old SQL snapshots have no automatic retention policy.

## Data model and access

| Table | Primary key | Stored state | Design trade-off |
| --- | --- | --- | --- |
| price_series | snapshot, symbol | One JSON series per pair | One read loads all rows. Range queries would benefit from normalized bars at larger scale. |
| accounts | name | Argon2id password hash | Names are normalized before lookup. |
| sessions | digest | Account name and expiry | A server-side lookup enables immediate logout. |
| watchlist | name, symbol | One saved symbol per account | A composite key prevents duplicate entries. |

Account names are linked by application logic. The schema currently has no foreign keys between these tables. The API derives the watchlist owner from the session cookie, never from a requested username. The cookie is HttpOnly and SameSite Strict, and the server checks its eight-hour expiry. Mutating account requests require the dashboard header. The authentication throttle is process-local. [Account implementation](../accounts.py)

## Failure handling

| Failure | Current behavior | Remaining limitation |
| --- | --- | --- |
| Redis offline | A forecast request calculates from SQL and returns BYPASS. | Concurrent cold requests can duplicate work. |
| Ollama offline | Explicit keywords still route. Unrecognized requests can return 422. | The model call can wait up to 60 seconds. |
| SQL unavailable | Uncached API reads, sessions and research cannot complete. | Already-loaded charts and browser forecasts still work. The service needs SQL at startup. |
| Responses arrive out of order | The browser ignores obsolete research and forecast responses. | Abandoned server work can still consume CPU. |
| Mismatched time windows | No direct ranking is emitted. | The report still displays individual results. |

## Scaling decisions

These changes are proposals. The deployed project does not include distributed workers, a model gateway or an autonomous agent runtime.

| Signal to measure | First change | Trade-off |
| --- | --- | --- |
| Repeated cold forecast requests raise p95 latency | Precompute the 66 results at snapshot creation and publish them atomically | More startup work, simpler request path |
| Repeated research tasks saturate CPU | Share the forecast cache with the graph, then move expensive work to bounded worker processes if needed | Requires versioned job IDs and cancellation |
| Database reads grow with longer histories | Partition daily bars by symbol and date, retaining snapshot provenance | More migrations and more complex ingestion |
| Multiple API replicas are needed | Centralize throttling, coordinate migrations, terminate TLS and size the SQL pool per replica | Extra infrastructure and operating cost |

### Possible agentic extension

An agentic version would need a decision after an observation. For example, a supervisor could ask a risk specialist to compare two instruments. The specialist could request price windows, inspect the returned dates and choose whether to request a common window or return insufficient evidence. A verifier could reject an unsupported ranking before the supervisor responds.

That design would require independent decision loops, allowlisted read-only tools with typed arguments, per-request call and time limits, and a trace of delegations, tool arguments, results and stop reasons. A useful acceptance test would supply mismatched dates and verify that the next tool call changes in response. The current workflow simply suppresses the ranking.

## Deployment and verification

The [CI workflow](../.github/workflows/verify.yml) tests the Python and JS implementations, starts the Compose stack, checks a real cache miss followed by a hit, and runs Chromium sign-in and watchlist tests. Only files in the static dist directory are published to Pages. The Python process, SQL database, Redis and Ollama are outside that deployment.
