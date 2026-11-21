#!/usr/bin/env python3
"""Local educational market analytics: indicators, risk sizing, backtests,
paper simulation and a trade journal. No network access, no broker orders."""
import argparse, csv, json, math, os, sys
from datetime import datetime, timezone

PRICE_COLS = ('open', 'high', 'low', 'close')
JOURNAL_FIELDS = ['timestamp', 'symbol', 'side', 'entry', 'exit', 'qty', 'fee', 'pnl', 'note', 'recorded_at']
COST_WARNING = 'Historical simulation, not a forecast. Spreads, taxes, borrow costs and dividends are not modeled.'


def num(x):
    if x is None:
        return None
    x = float(x)
    return round(x, 6) if math.isfinite(x) else None


# ---------------------------------------------------------------- data loading

def parse_time(s):
    """Parse ISO dates/datetimes, epoch seconds/milliseconds or dd.mm.yyyy[ HH:MM[:SS]]."""
    s = s.strip()
    try:
        v = float(s)
        return datetime.fromtimestamp(v / 1000 if v > 1e11 else v, tz=timezone.utc)
    except ValueError:
        pass
    try:
        dt = datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError:
        for fmt in ('%d.%m.%Y %H:%M:%S', '%d.%m.%Y %H:%M', '%d.%m.%Y',
                    '%Y/%m/%d %H:%M:%S', '%Y/%m/%d %H:%M', '%Y/%m/%d'):
            try:
                dt = datetime.strptime(s, fmt)
                break
            except ValueError:
                continue
        else:
            raise ValueError(f'unrecognized timestamp {s!r} (use ISO 8601, e.g. 2025-01-31 or 2025-01-31T14:00:00Z)')
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def load(path):
    rows = []
    with open(path, newline='', encoding='utf-8-sig') as f:
        reader = csv.DictReader(f)
        cols = {(c or '').strip().lower(): c for c in (reader.fieldnames or [])}
        missing = [c for c in ('timestamp',) + PRICE_COLS if c not in cols]
        if missing:
            raise ValueError(f'Missing CSV columns: {", ".join(missing)}. Expected timestamp,open,high,low,close[,volume]')
        for line, r in enumerate(reader, start=2):
            try:
                row = {k: float(r[cols[k]]) for k in PRICE_COLS}
                vol = r.get(cols['volume']) if 'volume' in cols else None
                row['volume'] = float(vol) if vol not in (None, '') else 0.0
                row['timestamp'] = r[cols['timestamp']].strip()
                row['time'] = parse_time(row['timestamp'])
            except (TypeError, ValueError, AttributeError) as e:
                raise ValueError(f'Line {line}: cannot parse row ({e})')
            if not all(math.isfinite(row[k]) and row[k] > 0 for k in PRICE_COLS):
                raise ValueError(f'Line {line}: prices must be positive finite numbers')
            if row['high'] < max(row['open'], row['close']) or row['low'] > min(row['open'], row['close']):
                raise ValueError(f'Line {line}: invalid OHLC (high/low must bound open and close)')
            rows.append(row)
    if len(rows) < 51:
        raise ValueError(f'At least 51 OHLC bars required, got {len(rows)}')
    for a, b in zip(rows, rows[1:]):
        if a['time'] >= b['time']:
            raise ValueError(f'Timestamps must be strictly increasing (problem at {b["timestamp"]})')
    return rows


# ------------------------------------------------------------------ indicators

def sma(v, n, i):
    return sum(v[i - n + 1:i + 1]) / n if i >= n - 1 else None


def indicators(rows):
    c = [r['close'] for r in rows]
    atr_v, rsi = [None] * len(c), [None] * len(c)
    tr = [r['high'] - r['low'] if i == 0 else
          max(r['high'] - r['low'], abs(r['high'] - c[i - 1]), abs(r['low'] - c[i - 1]))
          for i, r in enumerate(rows)]
    if len(c) > 14:
        gain = sum(max(c[i] - c[i - 1], 0) for i in range(1, 15)) / 14
        loss = sum(max(c[i - 1] - c[i], 0) for i in range(1, 15)) / 14
        atr = sum(tr[1:15]) / 14
        for i in range(14, len(c)):
            if i > 14:  # Wilder smoothing
                d = c[i] - c[i - 1]
                gain = (gain * 13 + max(d, 0)) / 14
                loss = (loss * 13 + max(-d, 0)) / 14
                atr = (atr * 13 + tr[i]) / 14
            if gain == 0 and loss == 0:
                rsi[i] = 50.0
            else:
                rsi[i] = 100.0 if loss == 0 else 100 - 100 / (1 + gain / loss)
            atr_v[i] = atr
    return {'sma20': [sma(c, 20, i) for i in range(len(c))],
            'sma50': [sma(c, 50, i) for i in range(len(c))],
            'rsi14': rsi, 'atr14': atr_v}


def analyze(rows):
    ind = indicators(rows)
    i = len(rows) - 1
    w = rows[max(0, i - 20):i]  # 20 bars before the last one
    last = rows[i]
    age_days = (datetime.now(timezone.utc) - last['time']).total_seconds() / 86400
    rsi = ind['rsi14'][i]
    return {
        'first_bar': rows[0]['timestamp'], 'as_of': last['timestamp'], 'bars': len(rows),
        'data_age_days': num(round(age_days, 2)),
        'last_close': num(last['close']),
        'trend': 'up' if ind['sma20'][i] > ind['sma50'][i] else 'down_or_flat',
        'sma20': num(ind['sma20'][i]), 'sma50': num(ind['sma50'][i]),
        'rsi14': num(rsi),
        'rsi_zone': 'overbought>70' if rsi > 70 else 'oversold<30' if rsi < 30 else 'neutral',
        'atr14': num(ind['atr14'][i]),
        'atr14_pct_of_price': num(100 * ind['atr14'][i] / last['close']),
        'recent_support': num(min(r['low'] for r in w)),
        'recent_resistance': num(max(r['high'] for r in w)),
        'note': 'Support/resistance are simple prior-20-bar extrema, not guaranteed turning points.',
    }


# ------------------------------------------------------------------ risk sizing

def setup(a):
    if min(a.entry, a.stop, a.target) <= 0:
        raise ValueError('Entry, stop and target must be positive')
    if a.capital <= 0 or not 0 < a.risk_pct <= 100:
        raise ValueError('Capital must be positive and risk-pct in (0, 100]')
    if a.costs < 0 or a.multiplier <= 0:
        raise ValueError('Costs must be nonnegative and multiplier positive')
    if a.target == a.entry or a.stop == a.entry:
        raise ValueError('Stop and target must differ from entry')
    direction = 1 if a.target > a.entry else -1
    if (a.entry - a.stop) * direction <= 0:
        raise ValueError('Stop must be on the opposite side of entry from the target')
    price_risk = abs(a.entry - a.stop)
    reward = abs(a.target - a.entry)
    unit_risk = (price_risk + a.costs) * a.multiplier  # money lost per unit if stopped, incl. round-trip costs
    budget = a.capital * a.risk_pct / 100
    units = budget / unit_risk
    notional = units * a.entry * a.multiplier
    out = {
        'direction': 'long' if direction == 1 else 'short',
        'risk_budget': num(budget),
        'unit_risk_incl_costs': num(unit_risk),
        'theoretical_units': num(units),
        'notional': num(notional),
        'notional_pct_of_capital': num(100 * notional / a.capital),
        'reward_to_risk_gross': num(reward / price_risk),
        'reward_to_risk_net': num((reward - a.costs) / (price_risk + a.costs)),
        'breakeven_win_rate_pct': num(100 * (price_risk + a.costs) / (reward + price_risk)),
        'warning': 'Illustration only; gaps and slippage can make the actual loss larger than the risk budget.',
    }
    if notional > a.capital:
        out['leverage_warning'] = (f'Position notional is {notional / a.capital:.2f}x capital: this size needs leverage. '
                                   'Use a wider stop, a smaller risk-pct, or cap the size at capital.')
    return out


# ---------------------------------------------------------- backtest/simulation

FIRST_TRADABLE = 51  # SMA50 exists from bar 49; a crossover needs bars i-2 and i-1


def cross_signal(ind, i, enter_existing=False):
    """Signal known at the close of bar i-1, to be executed at the open of bar i."""
    prev = ind['sma20'][i - 1] - ind['sma50'][i - 1]
    prevprev = ind['sma20'][i - 2] - ind['sma50'][i - 2]
    if prev > 0 and (prevprev <= 0 or (enter_existing and i == FIRST_TRADABLE)):
        return 'buy'
    if prev < 0 and prevprev >= 0:
        return 'sell'
    return None


def summarize(rows, trades, equity, start_cash, fee_bps, bars_in_position):
    peak, maxdd = start_cash, 0.0
    for v in equity:
        peak = max(peak, v)
        maxdd = max(maxdd, (peak - v) / peak)
    ending = equity[-1]
    closed = [t for t in trades if t['exit_reason'] != 'still_open']
    wins = [t['pnl'] for t in closed if t['pnl'] > 0]
    losses = [t['pnl'] for t in closed if t['pnl'] < 0]
    bh_entry = rows[FIRST_TRADABLE]['open'] * (1 + fee_bps / 10000)
    bh_exit = rows[-1]['close'] * (1 - fee_bps / 10000)
    return {
        'period': f'{rows[FIRST_TRADABLE]["timestamp"]} .. {rows[-1]["timestamp"]}',
        'initial_cash': num(start_cash),
        'ending_equity_mark_to_market': num(ending),
        'return_pct': num(100 * (ending / start_cash - 1)),
        'buy_and_hold_return_pct': num(100 * (bh_exit / bh_entry - 1)),
        'max_drawdown_pct': num(100 * maxdd),
        'closed_trades': len(closed),
        'win_rate_pct': num(100 * len(wins) / len(closed)) if closed else None,
        'avg_win': num(sum(wins) / len(wins)) if wins else None,
        'avg_loss': num(sum(losses) / len(losses)) if losses else None,
        'profit_factor': num(sum(wins) / -sum(losses)) if losses else None,
        'exposure_pct': num(100 * bars_in_position / (len(rows) - FIRST_TRADABLE)),
        'fee_bps': fee_bps,
        'trades': trades,
    }


def backtest(rows, cash=10000, fee_bps=0, enter_existing=False):
    """SMA20/SMA50 crossover, long-only, all-in, fills at next-bar open."""
    if cash <= 0 or fee_bps < 0:
        raise ValueError('Cash must be positive and fees nonnegative')
    ind = indicators(rows)
    start_cash, units, entry, entry_fee, entry_time = cash, 0.0, 0.0, 0.0, None
    trades, equity, in_pos = [], [], 0
    for i, r in enumerate(rows):
        if i >= FIRST_TRADABLE:
            sig = cross_signal(ind, i, enter_existing)
            if units == 0 and sig == 'buy':
                px = r['open']
                units = cash / (px * (1 + fee_bps / 10000))
                entry, entry_time, entry_fee = px, r['timestamp'], units * px * fee_bps / 10000
                cash -= units * px + entry_fee
            elif units > 0 and sig == 'sell':
                px = r['open']
                fee = units * px * fee_bps / 10000
                cash += units * px - fee
                trades.append({'entry_time': entry_time, 'exit_time': r['timestamp'], 'entry': num(entry),
                               'exit': num(px), 'units': num(units), 'exit_reason': 'signal',
                               'pnl': num((px - entry) * units - entry_fee - fee)})
                units = 0.0
        in_pos += units > 0
        equity.append(cash + units * r['close'])
    if units > 0:
        px = rows[-1]['close']
        trades.append({'entry_time': entry_time, 'exit_time': None, 'entry': num(entry), 'exit': num(px),
                       'units': num(units), 'exit_reason': 'still_open',
                       'pnl': num((px - entry) * units - entry_fee)})
    out = {'strategy': 'SMA20/SMA50 long-only crossover, all-in, next-bar open'
                       + (', enters an already-running uptrend at start' if enter_existing else '')}
    out |= summarize(rows, trades, equity, start_cash, fee_bps, in_pos)
    out['open_position_units'] = num(units)
    out['warning'] = COST_WARNING + ' No slippage modeled; use simulate for stops, sizing and slippage.'
    return out


def simulate(rows, cash=10000, fee_bps=0, slippage_bps=0, risk_pct=1, stop_atr=2, rr=2, enter_existing=False):
    """Paper simulation: crossover entries, ATR stop, fixed R target, risk-based sizing, no leverage.

    Fills: entries and signal exits at the next bar open; stops at the stop price (or the open if the
    bar gaps through it) minus slippage; targets as limit orders at the target (or a better open).
    If a bar touches both stop and target, the stop is assumed to fill first (conservative).
    """
    if cash <= 0 or fee_bps < 0 or slippage_bps < 0:
        raise ValueError('Cash must be positive, fees and slippage nonnegative')
    if not 0 < risk_pct <= 100 or stop_atr <= 0 or rr <= 0:
        raise ValueError('risk-pct must be in (0, 100], stop-atr and rr positive')
    ind = indicators(rows)
    fee, slip = fee_bps / 10000, slippage_bps / 10000
    start_cash = cash
    pos = None
    trades, equity, in_pos = [], [], 0

    def close_pos(px, when, reason):
        nonlocal cash, pos
        exit_fee = pos['units'] * px * fee
        cash += pos['units'] * px - exit_fee
        pnl = (px - pos['entry']) * pos['units'] - pos['entry_fee'] - exit_fee
        trades.append({'entry_time': pos['time'], 'exit_time': when, 'entry': num(pos['entry']), 'exit': num(px),
                       'units': num(pos['units']), 'stop': num(pos['stop']), 'target': num(pos['target']),
                       'exit_reason': reason, 'pnl': num(pnl), 'r_multiple': num(pnl / pos['risk_money'])})
        pos = None

    for i, r in enumerate(rows):
        if i >= FIRST_TRADABLE:
            sig = cross_signal(ind, i, enter_existing)
            # 1) at the open: gaps through stop/target, or an exit signal
            if pos:
                if r['open'] <= pos['stop']:
                    close_pos(r['open'] * (1 - slip), r['timestamp'], 'gap_stop')
                elif r['open'] >= pos['target']:
                    close_pos(r['open'], r['timestamp'], 'gap_target')
                elif sig == 'sell':
                    close_pos(r['open'] * (1 - slip), r['timestamp'], 'signal')
            # 2) at the open: new entry
            if pos is None and sig == 'buy':
                px = r['open'] * (1 + slip)
                stop_dist = stop_atr * ind['atr14'][i - 1]
                stop = px - stop_dist
                if stop > 0:
                    equity_now = cash  # flat, so equity == cash
                    risk_money = equity_now * risk_pct / 100
                    units = min(risk_money / (stop_dist + 2 * px * fee), cash / (px * (1 + fee)))
                    entry_fee = units * px * fee
                    cash -= units * px + entry_fee
                    pos = {'units': units, 'entry': px, 'entry_fee': entry_fee, 'time': r['timestamp'],
                           'stop': stop, 'target': px + rr * stop_dist,
                           'risk_money': units * (stop_dist + 2 * px * fee)}
            # 3) during the bar: stop first, then target
            if pos:
                if r['low'] <= pos['stop']:
                    close_pos(pos['stop'] * (1 - slip), r['timestamp'], 'stop')
                elif r['high'] >= pos['target']:
                    close_pos(pos['target'], r['timestamp'], 'target')
        in_pos += pos is not None
        equity.append(cash + (pos['units'] * r['close'] if pos else 0))
    if pos:
        px = rows[-1]['close']
        pnl = (px - pos['entry']) * pos['units'] - pos['entry_fee']
        trades.append({'entry_time': pos['time'], 'exit_time': None, 'entry': num(pos['entry']), 'exit': num(px),
                       'units': num(pos['units']), 'stop': num(pos['stop']), 'target': num(pos['target']),
                       'exit_reason': 'still_open', 'pnl': num(pnl), 'r_multiple': num(pnl / pos['risk_money'])})
    out = {'strategy': (f'Paper sim: SMA20/SMA50 crossover entries, long-only, stop {stop_atr}xATR14, '
                        f'target {rr}R, risk {risk_pct}% of equity per trade, no leverage')}
    out |= summarize(rows, trades, equity, start_cash, fee_bps, in_pos)
    closed = [t for t in trades if t['exit_reason'] != 'still_open']
    out['avg_r_multiple'] = num(sum(t['r_multiple'] for t in closed) / len(closed)) if closed else None
    out['slippage_bps'] = slippage_bps
    out['warning'] = COST_WARNING + ' Paper P&L is hypothetical, not real earnings.'
    return out


# ---------------------------------------------------------------------- journal

def journal_add(a):
    if a.qty <= 0 or a.fee < 0 or a.entry <= 0 or a.exit <= 0:
        raise ValueError('Prices and quantity must be positive, fee nonnegative')
    now = datetime.now(timezone.utc).isoformat(timespec='seconds')
    trade_time = parse_time(a.time).isoformat() if a.time else now
    pnl = (a.exit - a.entry) * a.qty * (1 if a.side == 'long' else -1) - a.fee
    exists = os.path.exists(a.file) and os.path.getsize(a.file) > 0
    fields = JOURNAL_FIELDS
    if exists:  # keep the existing header so older journals stay readable
        with open(a.file, newline='', encoding='utf-8') as f:
            fields = next(csv.reader(f), None) or JOURNAL_FIELDS
        if 'pnl' not in fields:
            raise ValueError(f'{a.file} does not look like a trade journal (no pnl column)')
    with open(a.file, 'a', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore')
        if not exists:
            w.writeheader()
        w.writerow({'timestamp': trade_time, 'symbol': a.symbol, 'side': a.side, 'entry': a.entry, 'exit': a.exit,
                    'qty': a.qty, 'fee': a.fee, 'pnl': num(pnl), 'note': a.note, 'recorded_at': now})
    return {'recorded': True, 'hypothetical_pnl': num(pnl), 'file': a.file}


def journal_stats(path):
    if not os.path.exists(path):
        raise ValueError(f'Journal {path} not found; add a trade with journal-add first')
    with open(path, newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    try:
        p = [float(r['pnl']) for r in rows]
    except (KeyError, TypeError, ValueError):
        raise ValueError(f'{path} has a missing or non-numeric pnl column')
    wins, losses = [x for x in p if x > 0], [x for x in p if x < 0]
    cum = peak = maxdd = 0.0
    for x in p:
        cum += x
        peak = max(peak, cum)
        maxdd = max(maxdd, peak - cum)
    by_symbol = {}
    for r, x in zip(rows, p):
        s = by_symbol.setdefault(r.get('symbol') or '?', {'trades': 0, 'pnl': 0.0})
        s['trades'] += 1
        s['pnl'] = num(s['pnl'] + x)
    return {'trades': len(p), 'total_pnl': num(sum(p)), 'wins': len(wins), 'losses': len(losses),
            'win_rate_pct': num(100 * len(wins) / len(p)) if p else None,
            'avg_win': num(sum(wins) / len(wins)) if wins else None,
            'avg_loss': num(sum(losses) / len(losses)) if losses else None,
            'profit_factor': num(sum(wins) / -sum(losses)) if losses else None,
            'max_drawdown_money': num(maxdd), 'by_symbol': by_symbol,
            'note': 'Hypothetical trades only.'}


# ------------------------------------------------------------------------ chart

def chart(rows, path, last=None):
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        from matplotlib.patches import Rectangle
    except ImportError:
        raise ValueError('matplotlib is not installed: pip install matplotlib')
    ind = indicators(rows)
    start = max(0, len(rows) - last) if last else 0
    view = rows[start:]
    fig, ax = plt.subplots(figsize=(12, 6))
    for j, r in enumerate(view):
        color = 'green' if r['close'] >= r['open'] else 'red'
        ax.vlines(j, r['low'], r['high'], color=color, lw=.8)
        ax.add_patch(Rectangle((j - .3, min(r['open'], r['close'])), .6,
                               max(abs(r['close'] - r['open']), 1e-9), facecolor=color, edgecolor=color))
    x = list(range(len(view)))
    ax.plot(x, ind['sma20'][start:], label='SMA20')
    ax.plot(x, ind['sma50'][start:], label='SMA50')
    step = max(1, len(view) // 8)
    ticks = list(range(0, len(view), step))
    ax.set_xticks(ticks)
    ax.set_xticklabels([view[t]['timestamp'] for t in ticks], rotation=30, ha='right')
    ax.legend()
    ax.set_title(f'Historical OHLC (user-supplied data): {view[0]["timestamp"]} .. {view[-1]["timestamp"]}')
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)
    return {'chart': path, 'bars_plotted': len(view)}


# ------------------------------------------------------------------------- main

def main():
    p = argparse.ArgumentParser(description='Educational market analytics (no live trading).')
    sub = p.add_subparsers(dest='cmd', required=True)
    for name in ('analyze', 'chart', 'backtest', 'simulate'):
        q = sub.add_parser(name)
        q.add_argument('--csv', required=True)
        if name == 'chart':
            q.add_argument('--out', default='chart.png')
            q.add_argument('--last', type=int, help='plot only the last N bars')
        if name in ('backtest', 'simulate'):
            q.add_argument('--cash', type=float, default=10000)
            q.add_argument('--fee-bps', type=float, default=0, help='fee per side in basis points')
            q.add_argument('--enter-existing', action='store_true',
                           help='enter at the first tradable bar if SMA20 is already above SMA50')
        if name == 'simulate':
            q.add_argument('--slippage-bps', type=float, default=0)
            q.add_argument('--risk-pct', type=float, default=1, help='equity risked per trade, percent')
            q.add_argument('--stop-atr', type=float, default=2, help='stop distance in ATR14 multiples')
            q.add_argument('--rr', type=float, default=2, help='target distance in R (stop distances)')
    q = sub.add_parser('setup')
    for k in ('entry', 'stop', 'target', 'capital', 'risk-pct'):
        q.add_argument('--' + k, type=float, required=True)
    q.add_argument('--costs', type=float, default=0, help='round-trip spread+fees+slippage per unit, in price units')
    q.add_argument('--multiplier', type=float, default=1, help='contract multiplier (e.g. 100 for some futures)')
    q = sub.add_parser('journal-add')
    q.add_argument('--file', default='journal.csv')
    q.add_argument('--symbol', required=True)
    q.add_argument('--side', choices=['long', 'short'], required=True)
    for k in ('entry', 'exit', 'qty'):
        q.add_argument('--' + k, type=float, required=True)
    q.add_argument('--fee', type=float, default=0)
    q.add_argument('--time', help='trade time (ISO); defaults to now')
    q.add_argument('--note', default='')
    q = sub.add_parser('journal-stats')
    q.add_argument('--file', default='journal.csv')
    a = p.parse_args()
    try:
        if a.cmd == 'setup':
            result = setup(a)
        elif a.cmd == 'journal-add':
            result = journal_add(a)
        elif a.cmd == 'journal-stats':
            result = journal_stats(a.file)
        else:
            rows = load(a.csv)
            if a.cmd == 'analyze':
                result = analyze(rows)
            elif a.cmd == 'chart':
                result = chart(rows, a.out, a.last)
            elif a.cmd == 'backtest':
                result = backtest(rows, a.cash, a.fee_bps, a.enter_existing)
            else:
                result = simulate(rows, a.cash, a.fee_bps, a.slippage_bps, a.risk_pct, a.stop_atr, a.rr,
                                  a.enter_existing)
    except (ValueError, OSError) as e:
        print(json.dumps({'error': str(e)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
