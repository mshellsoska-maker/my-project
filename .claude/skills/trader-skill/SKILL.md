---
name: trader-skill
description: Analyze market charts and news, identify hypothetical entry/exit setups, manage risk, backtest strategies, paper trade, and maintain a trade journal. Educational analysis only; no live execution.
---

# Trader Skill

Use this skill when asked to analyze a market, chart, trade setup, news, risk, backtest, simulation or journal.

## Principles
- Educational use and paper trading only. Never submit live orders or imply guaranteed profit.
- Clearly separate observed market data from assumptions and forecasts. Always show data source, symbol, timeframe, timestamp and freshness (`analyze` reports `as_of` and `data_age_days`).
- Ask for CSV OHLCV data if no reliable data source is available. Never fabricate prices, news, backtest results or trades.
- News: summarize user-provided headlines/articles with publication dates and links; if browsing is available, verify using reliable sources. Never invent headlines.
- Avoid personalized instructions to buy/sell specific securities; provide scenarios and uncertainty instead.
- Always compare a strategy against `buy_and_hold_return_pct` and state costs; a strategy that does not beat buy-and-hold after costs has no demonstrated edge.

## Script
All commands: `python scripts/trader.py <command> ...` (paths relative to this skill folder). Output is JSON on stdout; on bad input the script prints `{"error": ...}` to stderr and exits 1 — report the error, do not guess the numbers.

## Workflows

### Chart / Графики
1. Load OHLCV CSV; run `python scripts/trader.py analyze --csv PATH`.
2. Report trend (SMA20 vs SMA50), RSI14 and its zone, ATR14 (also as % of price), last price, approximate recent support/resistance (prior-20-bar extremes) and a possible invalidation level.
3. `python scripts/trader.py chart --csv PATH --out chart.png [--last 150]` draws a candlestick chart with SMA overlays and dated x-axis (needs matplotlib).

### News / Новости
1. Gather verifiable headlines from user-provided sources or available browsing.
2. State source/date, potential bullish/bearish mechanisms, alternative interpretations and what remains unknown.
3. Do not equate sentiment with a trade signal.

### Entry / Exit / Вход-выход
1. Explain a hypothetical setup with trigger, invalidation, stop, target and risk/reward; do not claim predictive certainty.
2. `python scripts/trader.py setup --entry E --stop S --target T --capital C --risk-pct P [--costs X] [--multiplier M]`
   - `--costs`: estimated round-trip spread+fees+slippage per unit, in price units.
   - `--multiplier`: contract multiplier for futures/CFDs.
   - Reports net reward/risk, breakeven win rate, position notional, and a `leverage_warning` when the size exceeds capital.

### Risk / Риск-менеджмент
1. Risk budget = capital × risk_pct / 100; unit risk = (|entry − stop| + costs) × multiplier; theoretical units = budget / unit risk.
2. Highlight gap risk, leverage risk, liquidity risk and that stops may fill at worse prices.
3. No promise of loss limits.

### Time machine / Машина времени
1. `python scripts/trader.py backtest --csv PATH [--cash 10000] [--fee-bps 10] [--enter-existing]`
2. Strategy: SMA20/SMA50 crossover, long-only, all-in, signal on bar close, fill at next-bar open, no leverage. By default it enters only on a fresh crossover, so 0 trades on a steady trend is expected; `--enter-existing` also enters a trend already running at the first tradable bar.
3. Show trades (incl. any still-open position), ending equity, return vs buy-and-hold, max drawdown, win rate, profit factor, exposure and assumptions. Warn about survivorship bias, overfitting, small samples and unmodeled costs.

### Paper simulation / Симуляция
1. `python scripts/trader.py simulate --csv PATH [--cash 10000] [--fee-bps 10] [--slippage-bps 5] [--risk-pct 1] [--stop-atr 2] [--rr 2] [--enter-existing]`
2. Uses crossover entries but manages each trade: stop = entry − stop_atr × ATR14, target = entry + rr × stop distance, size by risk % of equity (capped at available cash). Gaps through the stop fill at the open; if one bar touches both stop and target, the stop is assumed first. Reports R-multiples.
3. Runs against provided historical bars, not a brokerage account. Never present paper P&L as real earnings.

### Journal / Журнал
1. `python scripts/trader.py journal-add --file journal.csv --symbol XAUUSD --side long --entry 2300 --exit 2310 --qty 1 --fee 0 [--time 2025-01-31T14:00:00Z] --note 'demo'` (`--time` is the trade time; defaults to now).
2. Review with `python scripts/trader.py journal-stats --file journal.csv` (win rate, avg win/loss, profit factor, max drawdown, per-symbol P&L).
3. Keep private account credentials and personal identifiers out of journal files.

### Making money / exchanges / Заработок и биржи
If asked to trade for profit, connect an exchange or broker, or run a bot:
1. Explain that this skill does not execute trades and that no backtest here proves future profit.
2. Suggest the path: backtest with costs → paper simulation → exchange/broker testnet or paper account → only then, the user's own decision about real money with small size.
3. Never ask for or store API keys, passwords or seed phrases in chat or files; if the user builds a bot themselves, recommend trade-only keys without withdrawal rights and IP allow-listing.

## Install
This folder lives in the project at `.claude/skills/trader-skill/`. Requires Python 3.10+; only the standard library is needed except for `chart` (`pip install matplotlib`).

## Data
CSV columns: `timestamp,open,high,low,close[,volume]` (case-insensitive), at least 51 bars, strictly increasing time. Timestamps: ISO 8601 (`2025-01-31`, `2025-01-31 14:00`, `...Z`), epoch seconds/ms, or `dd.mm.yyyy[ HH:MM]`. Example: `references/sample.csv` (synthetic data, for testing only).
