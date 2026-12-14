const test = require("node:test");
const assert = require("node:assert");
const risk = require("../lib/risk");

test("priceImpact: zero trade -> 0, trade equal to half reserve -> 50%", () => {
  assert.strictEqual(risk.priceImpact(0, 100000), 0);
  assert.ok(Math.abs(risk.priceImpact(50000, 100000) - 0.5) < 1e-9);
});

test("maxTradeForImpact inverts priceImpact", () => {
  const t = risk.maxTradeForImpact(0.02, 200000);
  assert.ok(Math.abs(risk.priceImpact(t, 200000) - 0.02) < 1e-9);
});

test("sizePosition caps by liquidity on thin pools", () => {
  const s = risk.sizePosition({ capital: 1000, riskPct: 1, entry: 1, stop: 0.85, reserveUsd: 5000, maxImpactPct: 2 });
  assert.strictEqual(s.cappedBy, "liquidity");
  assert.ok(s.position < s.uncappedPosition);
  assert.ok(s.maxLoss <= s.riskBudget + s.feeCost + s.impactCost + 1e-6);
});

test("sizePosition uses risk budget on deep pools", () => {
  const s = risk.sizePosition({ capital: 10000, riskPct: 1, entry: 2, stop: 1.8, reserveUsd: 5000000, maxImpactPct: 2 });
  assert.strictEqual(s.cappedBy, "risk");
  assert.ok(Math.abs(s.position - 1000) < 1e-6);
});

test("volatility of flat series is 0", () => {
  const v = risk.volatility([1, 1, 1, 1, 1], 24);
  assert.strictEqual(v.daily, 0);
});

test("riskScore: deep old pool scores lower than thin new pool", () => {
  const deep = risk.riskScore({ reserveUsd: 2000000, volume24h: 500000, dailyVolatility: 0.05, poolAgeDays: 60, buys24h: 500, sells24h: 480 });
  const thin = risk.riskScore({ reserveUsd: 3000, volume24h: 20000, dailyVolatility: 0.6, poolAgeDays: 0.2, buys24h: 90, sells24h: 10 });
  assert.ok(deep.score < thin.score);
  assert.strictEqual(deep.parts.length, 5);
});

test("backtest charges costs and reports drawdown", () => {
  const candles = [];
  for (let i = 0; i < 60; i++) candles.push({ ts: i, open: 1, high: 1, low: 1, close: 1 + Math.sin(i / 5) * 0.1, volume: 1 });
  const r = risk.backtest(candles, { strategy: "sma", capital: 1000, positionPct: 50, feeBps: 25, reserveUsd: 100000 });
  assert.ok(r.costRatePct > 0.25);
  assert.ok(r.maxDrawdownPct >= 0);
  assert.strictEqual(r.equity.length, 60);
});
