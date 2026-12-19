"""Local research graph. The language model chooses a task, never prices or prose."""
import json
import os
import re
from statistics import pstdev, mean
from typing import TypedDict
from urllib.request import Request, urlopen

from langgraph.graph import StateGraph, START, END
from pydantic import BaseModel, Field


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=240)
    symbol: str = Field(max_length=32)
    horizon: int = 5
    use_model: bool = True


class State(TypedDict, total=False):
    query: Question
    assets: list
    tasks: list
    engine: str
    technical: dict
    risks: dict
    predictions: dict
    report: dict


def classify(text):
    model = os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b")
    options = ["technical", "risk", "forecast", "summary", "unsupported"]
    body = dict(model=model, stream=False, options={"temperature": 0, "num_predict": 15, "num_ctx": 1024},
                format={"type": "string", "enum": options},
                system="Classify the request. Use technical for trends and indicators, risk for volatility or losses, forecast for predictions, summary for comparisons. Other requests are unsupported.",
                prompt=text)
    req = Request("http://127.0.0.1:11434/api/generate", json.dumps(body).encode(),
                  {"Content-Type": "application/json"})
    with urlopen(req, timeout=60) as r:
        result = json.loads(json.load(r)["response"])
    if result not in options:
        raise ValueError("Unsupported intent")
    return model, result


def technical(p):
    def ema(values, period):
        value = values[0]
        out = []
        for x in values:
            value += 2*(x-value)/(period+1)
            out.append(value)
        return out

    up = down = 0
    for i in range(1, len(p)):
        diff = p[i]-p[i-1]
        up += (max(diff, 0)-up)/min(i, 14)
        down += (max(-diff, 0)-down)/min(i, 14)
    macd = [a-b for a, b in zip(ema(p, 12), ema(p, 26))]
    mid, width = mean(p[-20:]), 2*pstdev(p[-20:])
    return dict(change=100*(p[-1]/p[-21]-1), rsi=100*up/(up+down) if up+down else 50,
                macd=macd[-1], signal=ema(macd, 9)[-1], low=mid-width, high=mid+width)


def risk(p):
    w = p[-21:]
    daily = [100*(b/a-1) for a, b in zip(w, w[1:])]
    return dict(volatility=pstdev(daily), drawdown=min(100*(v/max(w[:i+1])-1) for i,v in enumerate(w)))


def build_graph(symbols, fetch, forecast):
    aliases = {s:s for s in symbols}
    aliases.update({"LUMEN WORKS":"LUM-X","CEDAR CLOUD":"CED-X","ORBIT GLASS":"ORB-X"})
    def route(state):
        q = state["query"]
        text = q.question.strip().upper()
        if not text or q.horizon not in (1,5,20) or q.symbol.upper() not in symbols:
            raise ValueError("Select a listed symbol and a 1, 5 or 20-session horizon.")
        if re.search(r"\b(BUY|SELL|NEWS|EARNINGS|LIVE|DIVIDEND|TARGET PRICE|FUNDAMENTALS?)\b",text):
            raise ValueError("Only historical technical analysis, risk and backtests are available.")
        days = re.search(r"\b(\d+)[ -]?(?:DAYS?|SESSIONS?|D)\b",text)
        if days and re.search("PREDICT|FORECAST|BACKTEST",text):
            if int(days[1]) not in (1,5,20):
                raise ValueError("Forecast horizons are 1, 5 and 20 trading sessions.")
            q = q.model_copy(update={"horizon":int(days[1])})
        matches = [(m.start(), aliases[m.group()]) for m in re.finditer(
            r"\b(?:"+"|".join(map(re.escape, sorted(aliases,key=len,reverse=True)))+r")\b",text)]
        names = list(dict.fromkeys(name for _,name in matches))
        comparing = bool(re.search(r"\b(COMPARE|VS|VERSUS|COMPARISON|SAFER)\b",text))
        if comparing and not names and text=="COMPARE":
            names = [q.symbol.upper(), "SIM 100" if q.symbol.upper()!="SIM 100" else "SIM 30"]
        if comparing and len(names)<2:
            raise ValueError("Name two supported symbols, for example CED-X vs ORB-X.")
        if len(names)>4:
            raise ValueError("Compare up to four instruments at once.")
        if not names and re.search(r"\b(?:FOR|OF|ABOUT)\s+[A-Z]{2,}",text):
            raise ValueError("Select a supported stock or include its ticker.")
        names = names or [q.symbol.upper()]
        tasks = []
        for task, pattern in [("technical","TREND|RSI|MACD|BOLLINGER|TECHNICAL|MOMENTUM|RETURN"),
                              ("risk","RISK|VOLATIL|DRAWDOWN|SAFER|LOSS"),
                              ("forecast","FORECAST|PREDICT|BACKTEST|MODEL")]:
            if re.search(pattern,text):
                tasks.append(task)
        engine = "Local rules"
        if q.use_model:
            try:
                engine, intent = classify(q.question)
                if not tasks and intent in ("technical","risk","forecast"):
                    tasks.append(intent)
            except (OSError, ValueError, KeyError, TypeError):
                engine = "Local rules · Ollama unavailable"
        if comparing or len(names)>1 or re.search("SUMMARY|REPORT|ANALYS",text):
            tasks = list(dict.fromkeys(["technical","risk"]+tasks))
        if not tasks:
            raise ValueError("Ask for a trend, risk, forecast or comparison using the listed tickers.")
        return dict(query=q, assets=[fetch(name) for name in names], tasks=tasks, engine=engine)

    def compute(task, fn):
        def run(state):
            if task not in state["tasks"]:
                return {}
            return {dict(technical="technical",risk="risks",forecast="predictions")[task]:
                    {a["symbol"]:fn([r[4] for r in a["rows"]], state["query"].horizon)
                     for a in state["assets"]}}
        return run

    def report(state):
        assets = state["assets"]
        h = state["query"].horizon
        lines, sources = ["Simulated data · Educational use only", ""], []
        for i,a in enumerate(assets,1):
            s = a["symbol"]
            rows = a["rows"]
            lines.append(f"{s} [{i}] · {rows[-1][0]}")
            if s in state.get("technical",{}):
                t = state["technical"][s]
                lines.append(f"20-session return {t['change']:+.2f}% · RSI (14) {t['rsi']:.1f}\nMACD {t['macd']:.2f} · Signal {t['signal']:.2f}\nBollinger range {t['low']:.2f}–{t['high']:.2f}")
            if s in state.get("risks",{}):
                r = state["risks"][s]
                lines.append(f"20 sessions · Daily volatility {r['volatility']:.2f}% · Max drawdown {r['drawdown']:.2f}%")
            if s in state.get("predictions",{}):
                f = state["predictions"][s]
                lines.append(f"{h}-session estimate {f['forecast']:+.2%} · Direction hits {f['hits']}/{f['count']} vs always up {f['base']}/{f['count']}. Historical results only.")
            sources.append(dict(symbol=s, date=rows[-1][0], path="/api/history/"+s))
            lines.append("")
        aligned = len({tuple(r[0] for r in a["rows"][-21:]) for a in assets})==1
        if len(assets)>1 and not aligned:
            lines.append("Trading dates differ. No direct ranking.")
        elif len(assets)>1:
            for label,field,key,fn in [("Highest 20-session return","technical","change",max),
                                       ("Lowest daily volatility","risks","volatility",min)]:
                values=state[field]
                best=fn(v[key] for v in values.values())
                lines.append(label+": "+", ".join(k for k,v in values.items() if v[key]==best))
        return {"report":dict(synthetic=True, text="\n".join(lines).strip(),sources=sources,
                              tasks=state["tasks"],engine=state["engine"])}

    g=StateGraph(State)
    g.add_node("router",route)
    g.add_edge(START,"router")
    for task, fn in [("technical",lambda p,h:technical(p)),("risk",lambda p,h:risk(p)),("forecast",forecast)]:
        g.add_node(task+"_agent",compute(task,fn))
        g.add_edge("router",task+"_agent")
    g.add_node("report",report)
    g.add_edge(["technical_agent","risk_agent","forecast_agent"],"report")
    g.add_edge("report",END)
    return g.compile()
