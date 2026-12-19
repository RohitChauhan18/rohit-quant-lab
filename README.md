# Rohit’s Quant Lab

A full-stack learning project for comparing time series, testing forecasts and tracing research answers to their inputs. All 22 built-in series are simulations. The symbols, dates and prices are fictional. No real exchange or issuer is represented.

## Try it locally

Open dist/index.html for the browser-only dashboard, or start the API from this directory with Python 3.14. Node is required for the tests.

~~~powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-test.txt
.venv/Scripts/python -m pytest -q
node test.js
.venv/Scripts/python -m uvicorn api:app --host 127.0.0.1 --port 8775
~~~

Visit http://127.0.0.1:8775 and try “Compare CED-X and ORB-X on risk” or “Forecast LUM-X for 5 sessions”. The research API uses LangGraph to coordinate technical, risk and forecast calculations. The evidence links show the generated rows. Optional local Ollama inference uses qwen2.5:1.5b for question classification only. Turn off the Qwen checkbox to use keywords. Do not enter confidential information in questions.

## Architecture

The browser reads the simulated candles and can calculate forecasts independently. FastAPI stores the same versioned fixtures in SQLite or PostgreSQL. Redis optionally caches forecasts by dataset, symbol and horizon. Interactive API documentation is at /docs. For Docker Compose, set POSTGRES_PASSWORD to a strong random hexadecimal string in the environment and run docker compose up --build. That configuration uses port 8765 and does not include Ollama.

## Data boundary

Run python generate.py to regenerate dist/synthetic.js offline. The test suite compares that file byte for byte with the generator output. There are no market feed clients or exchange calendars. An optional CSV import accepts 100–5,000 Date and Close rows for one instrument. Use ISO dates, positive prices and only data you are authorized to process. CSV calculations run in the browser. Do not put real data, credentials or private reports in this repository.

## Evaluation and limitations

The 15-neighbor model compares 1, 5 and 20-session returns. Backtests use only outcomes available at each decision point and compare against always-up and zero-return baselines. Browser and Python outputs are checked across 66 scenarios. The data generator is random and deterministic. These tests establish implementation consistency, not investment performance.

This educational software does not provide financial advice, recommendations, price targets or trading services. Do not use simulated results for investment decisions. The API is for local use and does not implement authentication.

## License

MIT covers the original code and simulated fixtures. Third-party libraries and any separately installed model retain their own licenses. No third-party financial data rights are granted.
