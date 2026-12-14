// TailRisk core math. All scores and decisions computed here are TailRisk's
// own calculations from market data; they are not CoinGecko fields.

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

// Constant-product price impact for a trade of `tradeUsd` against a pool
// whose total reserve is `reserveUsd` (quote side approximated as half).
// impact = T / (Q + T), Q = reserveUsd / 2.
function priceImpact(tradeUsd, reserveUsd) {
  if (!isFinite(tradeUsd) || !isFinite(reserveUsd) || tradeUsd <= 0 || reserveUsd <= 0) return 0;
  const q = reserveUsd / 2;
  return tradeUsd / (q + tradeUsd);
}

// Largest trade (USD) whose price impact stays at or below maxImpact (0..1).
function maxTradeForImpact(maxImpact, reserveUsd) {
  if (maxImpact <= 0 || maxImpact >= 1 || reserveUsd <= 0) return 0;
  const q = reserveUsd / 2;
  return (maxImpact * q) / (1 - maxImpact);
}

// Position sizing from a risk budget.
// capital: total account USD; riskPct: % of capital risked per trade;
// entry/stop: prices. Returns position USD, units, max loss, and the
// liquidity cap implied by maxImpactPct against the pool reserve.
function sizePosition({ capital, riskPct, entry, stop, reserveUsd, maxImpactPct = 2, feeBps = 25 }) {
  const riskBudget = capital * (riskPct / 100);
  const stopDistance = Math.abs(entry - stop) / entry; // fraction
  const uncapped = stopDistance > 0 ? riskBudget / stopDistance : 0;
  const liquidityCap = maxTradeForImpact(maxImpactPct / 100, reserveUsd);
  const position = Math.min(uncapped, liquidityCap, capital);
  const impact = priceImpact(position, reserveUsd);
  const feeCost = position * (feeBps / 10000);
  const impactCost = position * impact;
  const maxLoss = position * stopDistance + feeCost + impactCost;
  return {
    riskBudget,
    stopDistancePct: stopDistance * 100,
    uncappedPosition: uncapped,
    liquidityCap,
    position,
    cappedBy: position === liquidityCap && liquidityCap < uncapped ? "liquidity" : position === capital && capital < uncapped ? "capital" : "risk",
    units: entry > 0 ? position / entry : 0,
    impactPct: impact * 100,
    feeCost,
    impactCost,
    maxLoss,
    roundTripCostPct: position > 0 ? ((feeCost * 2 + impactCost * 2) / position) * 100 : 0,
  };
}

// Volatility from OHLCV closes: stdev of log returns, scaled to 24h.
function volatility(closes, periodsPerDay) {
  if (!closes || closes.length < 3) return { perPeriod: 0, daily: 0, samples: 0 };
  const rets = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > 0 && closes[i - 1] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  if (rets.length < 2) return { perPeriod: 0, daily: 0, samples: rets.length };
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  const perPeriod = Math.sqrt(variance);
  return { perPeriod, daily: perPeriod * Math.sqrt(periodsPerDay), samples: rets.length };
}

function maxDrawdown(equity) {
  let peak = -Infinity;
  let mdd = 0;
  for (const v of equity) {
    peak = Math.max(peak, v);
    if (peak > 0) mdd = Math.max(mdd, (peak - v) / peak);
  }
  return mdd;
}

// TailRisk risk score 0..100 (higher = riskier). Components are weighted
// and returned so the UI can show exactly why a pool scored as it did.
function riskScore({ reserveUsd, volume24h, dailyVolatility, poolAgeDays, buys24h, sells24h, priceChange24h }) {
  const parts = [];
  // Liquidity: $1k -> 100 risk, $1M -> ~0 (log scale)
  const liqRisk = clamp(100 - ((Math.log10(Math.max(reserveUsd, 1)) - 3) / 3) * 100, 0, 100);
  parts.push({ name: "Liquidity depth", risk: liqRisk, weight: 0.3, detail: `$${Math.round(reserveUsd).toLocaleString()} reserve` });
  // Turnover: volume/reserve; very high turnover on thin pools is fragile
  const turnover = reserveUsd > 0 ? volume24h / reserveUsd : 0;
  const turnRisk = clamp(turnover * 12, 0, 100);
  parts.push({ name: "Turnover fragility", risk: turnRisk, weight: 0.2, detail: `${turnover.toFixed(2)}x daily volume/reserve` });
  // Volatility: 100% daily vol -> 100
  const volRisk = clamp(dailyVolatility * 100, 0, 100);
  parts.push({ name: "Volatility", risk: volRisk, weight: 0.25, detail: `${(dailyVolatility * 100).toFixed(1)}% daily` });
  // Age: <1 day -> 100, >30 days -> 0
  const ageRisk = clamp(100 - (poolAgeDays / 30) * 100, 0, 100);
  parts.push({ name: "Pool age", risk: ageRisk, weight: 0.15, detail: `${poolAgeDays.toFixed(1)} days old` });
  // Flow balance: one-sided flow is riskier
  const total = (buys24h || 0) + (sells24h || 0);
  const buyShare = total > 0 ? buys24h / total : 0.5;
  const flowRisk = clamp(Math.abs(buyShare - 0.5) * 160, 0, 100);
  parts.push({ name: "Flow imbalance", risk: flowRisk, weight: 0.1, detail: `${(buyShare * 100).toFixed(0)}% buys of ${total} trades` });
  const score = parts.reduce((a, p) => a + p.risk * p.weight, 0);
  const label = score >= 75 ? "Extreme" : score >= 55 ? "High" : score >= 35 ? "Moderate" : "Lower";
  return { score: Math.round(score), label, parts, priceChange24h };
}

function sma(values, period, idx) {
  if (idx < period - 1) return null;
  let s = 0;
  for (let i = idx - period + 1; i <= idx; i++) s += values[i];
  return s / period;
}

function rsi(closes, period, idx) {
  if (idx < period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = idx - period + 1; i <= idx; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

// Backtest a rule on real OHLCV candles. Every fill pays feeBps plus the
// constant-product impact of trading `positionUsd` against `reserveUsd`.
// Returns trades, equity curve, and summary stats. No leverage, long only.
function backtest(candles, { strategy = "sma", fast = 5, slow = 20, rsiPeriod = 14, rsiBuy = 30, rsiSell = 70, capital = 1000, positionPct = 50, feeBps = 25, reserveUsd = 100000 } = {}) {
  const closes = candles.map((c) => c.close);
  const positionUsd = capital * (positionPct / 100);
  const impact = priceImpact(positionUsd, reserveUsd);
  const costRate = feeBps / 10000 + impact;
  let cash = capital;
  let units = 0;
  let entryPrice = 0;
  let entryIdx = -1;
  const trades = [];
  const equity = [];
  for (let i = 0; i < candles.length; i++) {
    const price = closes[i];
    let signal = null;
    if (strategy === "sma") {
      const f = sma(closes, fast, i);
      const s = sma(closes, slow, i);
      const fp = sma(closes, fast, i - 1);
      const sp = sma(closes, slow, i - 1);
      if (f !== null && s !== null && fp !== null && sp !== null) {
        if (fp <= sp && f > s) signal = "buy";
        if (fp >= sp && f < s) signal = "sell";
      }
    } else if (strategy === "rsi") {
      const r = rsi(closes, rsiPeriod, i);
      if (r !== null) {
        if (r < rsiBuy) signal = "buy";
        if (r > rsiSell) signal = "sell";
      }
    }
    if (signal === "buy" && units === 0 && cash >= positionUsd) {
      const fill = price * (1 + costRate);
      units = positionUsd / fill;
      cash -= positionUsd;
      entryPrice = fill;
      entryIdx = i;
    } else if (signal === "sell" && units > 0) {
      const fill = price * (1 - costRate);
      const proceeds = units * fill;
      const pnl = proceeds - units * entryPrice;
      trades.push({ entryIdx, exitIdx: i, entry: entryPrice, exit: fill, pnl, pnlPct: (fill / entryPrice - 1) * 100 });
      cash += proceeds;
      units = 0;
    }
    equity.push(cash + units * price);
  }
  if (units > 0) {
    const price = closes[closes.length - 1];
    const fill = price * (1 - costRate);
    const proceeds = units * fill;
    trades.push({ entryIdx, exitIdx: candles.length - 1, entry: entryPrice, exit: fill, pnl: proceeds - units * entryPrice, pnlPct: (fill / entryPrice - 1) * 100, openEnded: true });
    cash += proceeds;
    units = 0;
    equity[equity.length - 1] = cash;
  }
  const wins = trades.filter((t) => t.pnl > 0).length;
  const grossProfit = trades.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnl < 0).reduce((a, t) => a + t.pnl, 0));
  return {
    strategy,
    trades,
    equity,
    finalEquity: cash,
    totalReturnPct: ((cash - capital) / capital) * 100,
    maxDrawdownPct: maxDrawdown(equity) * 100,
    winRate: trades.length ? (wins / trades.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    costRatePct: costRate * 100,
    assumptions: { capital, positionPct, feeBps, reserveUsd, impactPct: impact * 100 },
  };
}

module.exports = { priceImpact, maxTradeForImpact, sizePosition, volatility, maxDrawdown, riskScore, backtest, sma, rsi, clamp };
