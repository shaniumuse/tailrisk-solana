# TailRisk — Solana Long-Tail Position Sizer & Risk Desk

TailRisk helps Solana traders size long-tail DEX trades by **risk budget and pool liquidity**, instead of guessing. Pick a live Solana pool, see exactly how risky it is and why, get a position size that respects both your stop-loss budget and the pool's price-impact limit, backtest simple rules on the pool's real history with fees and slippage included, and paper-trade at live prices — all before risking a cent.

Built for the **Superteam × CoinGecko "Long Tail" hackathon, Trading & Financial Markets track** (build window 1–15 Dec 2026).

## Why this exists

Long-tail Solana pools are where retail traders lose money quietly: a $500 buy into a $3,000 pool moves the price double digits before the trade even starts, and a "10% stop" means nothing when exit slippage eats 30%. Existing screeners rank pools by momentum; almost none answer the question that actually determines survival: **"How much can I put in this pool, at my risk budget, without the pool itself becoming my biggest cost?"** TailRisk answers that with visible math.

## What it does

1. **Live pool browser** — trending and new Solana pools from CoinGecko onchain data: price, 24h change, reserve, volume, age, DEX.
2. **Risk breakdown** — a 0–100 TailRisk risk score with every component shown: liquidity depth, turnover fragility, volatility (from real OHLCV candles), pool age, and buy/sell flow imbalance. Plus base-token safety facts (GT Score, holder count, mint/freeze authority).
3. **Position sizer** — capital × risk-per-trade × stop distance gives the risk-budget size; a constant-product impact model caps it by liquidity. You see which constraint binds, the max loss including costs, and the round-trip cost.
4. **Backtester** — SMA-crossover and RSI mean-reversion rules on up to 14 days of hourly pool candles. Every fill pays the pool fee plus modeled price impact. Fees, slippage, and reserve assumptions are printed next to every result. Max drawdown, win rate, and profit factor included.
5. **Paper trading** — buy at the live price with modeled fill costs, track P&L as the price refreshes. No real funds, no wallet signing.
6. **Solana wallet check** — read-only: paste any Solana address to see SOL balance, token accounts, and CoinGecko-priced token value.

## How CoinGecko API is used

CoinGecko onchain data drives every number in the product:

| Feature | Endpoint |
| --- | --- |
| Trending / new Solana pools | `GET /onchain/networks/solana/trending_pools`, `/new_pools` |
| Pool detail (price, reserve, volume, tx flow) | `GET /onchain/networks/solana/pools/{pool}` |
| Volatility + backtest candles | `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` |
| Token safety (GT Score, holders, authorities) | `GET /onchain/networks/solana/tokens/{token}/info` |
| Wallet token pricing | `GET /onchain/simple/networks/solana/token_price/{addresses}` |

With `COINGECKO_API_KEY` set, the server calls `pro-api.coingecko.com` (or the demo host with `COINGECKO_PLAN=demo`) with the key in a server-side header. Without a key it uses the GeckoTerminal public API, which serves the same CoinGecko onchain dataset and schemas. Keys are never sent to the browser and never committed.

Scores, labels, sizing, and backtest results are **TailRisk's own calculations** from that data, and the UI says so wherever they appear. Market data is attributed to CoinGecko in the footer.

## How Solana is used

- All pools, tokens, and candles are Solana mainnet (`network = solana`) DEX data.
- The wallet check reads Solana mainnet directly via JSON-RPC (`getBalance`, `getTokenAccountsByOwner`), with public RPC fallbacks.
- Paper trades settle against live Solana pool prices with a constant-product impact model matched to Solana AMM mechanics.

## Run it

Requires Node.js 18+ (no dependencies to install).

```bash
cp .env.example .env   # optional: add COINGECKO_API_KEY
node server.js
# open http://localhost:4173
```

Run the math tests:

```bash
npm test
```

## Project structure

```
server.js          static UI + data proxy (CoinGecko/GeckoTerminal, Solana RPC)
lib/risk.js        impact model, position sizing, volatility, risk score, backtester
public/            UI (vanilla JS + canvas charts)
test/risk.test.js  unit tests for the math
docs/              demo script + submission draft
screenshots/       UI screenshots
```

## Screenshots

See `screenshots/` (pool browser, risk breakdown, position sizer, backtest).

## Built during the hackathon

TailRisk was built from scratch during the Long Tail build window (December 2026). The impact/sizing model and backtester were written for this entry; the design goal throughout was that every number a judge sees can be traced to a live CoinGecko response and a formula in `lib/risk.js`.

## Honest limitations

- Price impact uses a constant-product approximation with the quote side estimated as half the pool reserve; concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM) will differ in detail.
- Backtests use hourly candles and a fixed reserve snapshot; they show rule behavior under stated assumptions, not future performance.
- Paper trading only. TailRisk never requests keys, signatures, or real funds.

*Market data by [CoinGecko](https://www.coingecko.com) and [GeckoTerminal](https://www.geckoterminal.com) (CoinGecko's onchain DEX API).*
