# TailRisk — 3-minute demo script

Target: ≤3:00, screen recording of the live app with voiceover (or captions). Record at 1080p, app already running, pools pre-loaded.

**0:00–0:20 — The problem**
"This is a trending Solana pool. Price up thousands of percent in a day. The question nobody answers before buying: how much can I actually put in without the pool eating my trade? TailRisk answers that."
- Show pool table (trending), point at reserve + 24h change columns.

**0:20–0:55 — Risk breakdown**
"Click the pool. TailRisk scores it 70 out of 100 — High — and shows why: turnover is 36 times the reserve, daily volatility 238%, pool is two days old. Every component is visible, computed from CoinGecko onchain data: pool reserves, transactions, and hourly candles. Token safety too: GT Score, holders, mint and freeze authority."
- Scroll risk bars; hover token info line.

**0:55–1:35 — Position sizer (the core)**
"Now size it. A thousand dollars capital, 1% risk, 15% stop. The risk budget says $65. But watch a thin pool: switch to a small new pool and the liquidity cap binds first — the pool physically can't absorb the risk-budget size at 2% impact. Max loss includes fees and impact. This is the long-tail trap, caught before the trade."
- Demo sizer on trending pool, then a thin new pool; point at "capped by liquidity".

**1:35–2:15 — Backtest with honest costs**
"Backtest an SMA crossover on the pool's real hourly history. Every fill pays the 25-basis-point fee plus modeled price impact — assumptions printed next to the result. Return, max drawdown, win rate. No survivorship tricks, no hidden costs."
- Run backtest; show equity curve + assumptions line.

**2:15–2:40 — Paper trade + wallet**
"Paper-buy at the live price, fill cost included, and watch P&L refresh. And a read-only Solana wallet check: balances from mainnet RPC, token values priced by CoinGecko. No keys, no signatures, ever."
- Paper buy $100; wallet check with the project wallet address.

**2:40–3:00 — Close**
"TailRisk: size by risk and liquidity, not by vibes. Built on CoinGecko onchain data and Solana mainnet. Code and tests are in the repo — every formula is in lib/risk.js and covered by unit tests."
- End on pool table.

## Recording checklist
- [ ] `node server.js` running; pools loaded; one trending + one thin new pool identified
- [ ] Browser zoom 110–125%, notifications off
- [ ] Captions or voiceover matching the script beats
- [ ] Export ≤3:00; upload unlisted/public link (YouTube/Loom/X) viewable by anyone with the link
