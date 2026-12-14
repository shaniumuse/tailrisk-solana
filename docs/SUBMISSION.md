# Long Tail submission draft — Trading & Financial Markets

Deadline: **15 Dec 2026, 23:59 UTC** (16 Dec 07:59 Asia/Shanghai). Submit via the track listing on Superteam Earn.

## Project name
TailRisk — Solana Long-Tail Position Sizer & Risk Desk

## One-liner
Size Solana long-tail trades by risk budget and pool liquidity: live CoinGecko pool data, a visible risk breakdown, a liquidity-capped position sizer, a cost-honest backtester, and paper trading.

## How CoinGecko API is used (submission field)
CoinGecko onchain data drives every number: trending/new Solana pools, pool reserves and transaction flow, hourly OHLCV for volatility and backtests, token info (GT Score, holders, mint/freeze authority), and wallet token pricing via onchain token_price. The server calls pro-api.coingecko.com when COINGECKO_API_KEY is set, and the GeckoTerminal public API (same CoinGecko onchain dataset) otherwise. Scores and sizing are our own calculations, labeled as such in the UI.

## How Solana is used (submission field)
All market data is Solana mainnet DEX pools (network=solana). The wallet check reads Solana mainnet via JSON-RPC (getBalance, getTokenAccountsByOwner). Paper trades settle against live Solana pool prices using a constant-product impact model matched to Solana AMM mechanics.

## Links to provide
- Live app / demo: [deploy URL or repo link]
- Public GitHub repo: [repo URL]
- Demo video (≤3 min): [video URL]
- Team X: @shaniumuse

## Build-in-public post draft (X)
Building TailRisk for the @superteam × @coingecko_api Long Tail hackathon: a Solana position sizer that caps your trade by pool liquidity and price impact before you buy, with a risk breakdown and cost-honest backtests on live CoinGecko onchain data. Demo soon. #Solana

## Pre-submit checklist
- [ ] Public GitHub repo pushed (no .env, no keys — .env.example only)
- [ ] README renders with screenshots (2–4) and setup steps verified from a clean clone
- [ ] Demo video ≤3:00, link viewable without login
- [ ] Live app link works, or repo link given as the demo for a no-UI fallback
- [ ] Submission form: project name, CoinGecko role, Solana use, X handle @shaniumuse
- [ ] Track = Trading & Financial Markets (one project, one track)
- [ ] Submitted before 15 Dec 23:59 UTC; screenshot the confirmation

## Facts verified 2026-12-14 (official listing)
- Prizes: 1st $3,000 USDC + 1-yr Lite plan; 2nd $2,000 + Lite; 3rd $1,250 + Lite; 4th/5th Analyst plan only (no cash).
- Judging: usefulness, CoinGecko data at work, execution (judge can run from README), Solana integration, design/demo. Track lens: "are the numbers right, and is the risk handled?"
- Paper trading explicitly fine; no need to show profits.
- Complimentary Analyst key: access form closed 12 Dec 23:59 UTC — TailRisk therefore runs keyless on the GeckoTerminal public API and upgrades to pro-api automatically if a key is added. Do not claim Analyst access in the submission.
- Build-in-public on X is listed under "How to get started", not in "What to submit"; the form asks for team X names. One post is still worth doing for visibility.
- Disqualifiers to avoid: leaked keys, fabricated results, reskinned Builder Kit recipe (TailRisk's sizer/backtester design is original; the kit's trading recipe is a screener with a decision log).
