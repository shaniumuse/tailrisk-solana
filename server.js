// TailRisk server: static UI + a small data proxy.
// Data sources (real, live):
//  - CoinGecko API (pro-api.coingecko.com) when COINGECKO_API_KEY is set.
//  - GeckoTerminal public API (CoinGecko's onchain API) otherwise.
//  - Solana mainnet RPC (read-only) for wallet balances.
// API keys stay server-side in .env and are never sent to the browser.
const http = require("http");
const fs = require("fs");
const path = require("path");
const risk = require("./lib/risk");

const PORT = process.env.PORT || 4173;
const CG_KEY = process.env.COINGECKO_API_KEY || "";
const CG_PLAN = (process.env.COINGECKO_PLAN || "pro").toLowerCase(); // pro | demo
const SOLANA_RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const NETWORK = "solana";

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithBackoff(url, headers, label) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers });
    if (res.ok) return res.json();
    lastStatus = res.status;
    if (res.status !== 429 && res.status < 500) break;
    await sleep(2000 * (attempt + 1) * (attempt + 1));
  }
  throw new Error(`${label} ${lastStatus} (rate limited or unavailable; try again shortly)`);
}

async function cgFetch(pathname) {
  if (CG_KEY) {
    const base = CG_PLAN === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
    const header = CG_PLAN === "demo" ? { "x-cg-demo-api-key": CG_KEY } : { "x-cg-pro-api-key": CG_KEY };
    const data = await fetchWithBackoff(base + pathname, { accept: "application/json", ...header }, "CoinGecko API");
    return { data, source: "CoinGecko API" };
  }
  // GeckoTerminal public API mirrors the CoinGecko onchain endpoints.
  const gtPath = pathname.replace("/onchain/", "/");
  const data = await fetchWithBackoff("https://api.geckoterminal.com/api/v2" + gtPath, { accept: "application/json" }, "GeckoTerminal API");
  return { data, source: "GeckoTerminal API (CoinGecko onchain data)" };
}

function normalizePool(p) {
  const a = p.attributes || {};
  return {
    address: a.address,
    name: a.name,
    baseTokenId: (p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id) || null,
    baseTokenAddress: ((p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id) || "").replace(/^solana_/, ""),
    priceUsd: parseFloat(a.base_token_price_usd),
    reserveUsd: parseFloat(a.reserve_in_usd),
    volume24h: parseFloat((a.volume_usd || {}).h24 || 0),
    priceChange24h: parseFloat((a.price_change_percentage || {}).h24 || 0),
    priceChange1h: parseFloat((a.price_change_percentage || {}).h1 || 0),
    fdvUsd: a.fdv_usd ? parseFloat(a.fdv_usd) : null,
    createdAt: a.pool_created_at,
    buys24h: ((a.transactions || {}).h24 || {}).buys || 0,
    sells24h: ((a.transactions || {}).h24 || {}).sells || 0,
    dexId: (p.relationships && p.relationships.dex && p.relationships.dex.data && p.relationships.dex.data.id) || null,
  };
}

const RPC_ENDPOINTS = [SOLANA_RPC, "https://solana-rpc.publicnode.com", "https://rpc.ankr.com/solana"];
async function solanaRpc(method, params) {
  let lastErr = null;
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
      const body = await res.json();
      if (body.error) throw new Error(`Solana RPC error: ${body.error.message || JSON.stringify(body.error)}`);
      return body.result;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Solana RPC unreachable (${lastErr ? lastErr.message : "unknown"}). Wallet check needs outbound RPC access.`);
}

const routes = {
  "GET /api/pools": async (req, url) => {
    const kind = url.searchParams.get("kind") === "new" ? "new_pools" : "trending_pools";
    const { data, source } = await cached(`pools:${kind}`, 60000, () => cgFetch(`/onchain/networks/${NETWORK}/${kind}?page=1`));
    const pools = (data.data || []).map(normalizePool).filter((p) => p.address && isFinite(p.priceUsd));
    return { source, fetchedAt: new Date().toISOString(), pools };
  },
  "GET /api/pool": async (req, url) => {
    const address = url.searchParams.get("address");
    if (!address) throw new Error("address required");
    const { data, source } = await cached(`pool:${address}`, 20000, () => cgFetch(`/onchain/networks/${NETWORK}/pools/${address}`));
    return { source, fetchedAt: new Date().toISOString(), pool: normalizePool(data.data) };
  },
  "GET /api/ohlcv": async (req, url) => {
    const address = url.searchParams.get("address");
    const timeframe = url.searchParams.get("timeframe") || "hour";
    const aggregate = url.searchParams.get("aggregate") || "1";
    const limit = url.searchParams.get("limit") || "168";
    if (!address) throw new Error("address required");
    const { data, source } = await cached(`ohlcv:${address}:${timeframe}:${aggregate}:${limit}`, 300000, () =>
      cgFetch(`/onchain/networks/${NETWORK}/pools/${address}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}`)
    );
    const list = (((data.data || {}).attributes || {}).ohlcv_list || []).slice().reverse();
    const candles = list.map(([ts, open, high, low, close, volume]) => ({ ts: ts * 1000, open, high, low, close, volume }));
    const periodsPerDay = timeframe === "day" ? 1 : timeframe === "hour" ? 24 / Number(aggregate) : 1440 / Number(aggregate);
    const vol = risk.volatility(candles.map((c) => c.close), periodsPerDay);
    return { source, fetchedAt: new Date().toISOString(), candles, volatility: vol };
  },
  "GET /api/token": async (req, url) => {
    const address = url.searchParams.get("address");
    if (!address) throw new Error("address required");
    const { data, source } = await cached(`token:${address}`, 60000, () => cgFetch(`/onchain/networks/${NETWORK}/tokens/${address}/info`));
    const a = (data.data || {}).attributes || {};
    return {
      source,
      fetchedAt: new Date().toISOString(),
      token: {
        address: a.address || address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        gtScore: a.gt_score,
        holders: (a.holders || {}).count,
        mintAuthority: a.mint_authority,
        freezeAuthority: a.freeze_authority,
        totalSupply: a.total_supply,
      },
    };
  },
  "GET /api/risk": async (req, url) => {
    const address = url.searchParams.get("address");
    if (!address) throw new Error("address required");
    const poolRes = await routes["GET /api/pool"](req, url);
    const ohlcvRes = await routes["GET /api/ohlcv"](req, new URL(`http://x/api/ohlcv?address=${address}&timeframe=hour&aggregate=1&limit=168`));
    const p = poolRes.pool;
    const ageDays = p.createdAt ? (Date.now() - new Date(p.createdAt).getTime()) / 86400000 : 0;
    const score = risk.riskScore({
      reserveUsd: p.reserveUsd,
      volume24h: p.volume24h,
      dailyVolatility: ohlcvRes.volatility.daily,
      poolAgeDays: ageDays,
      buys24h: p.buys24h,
      sells24h: p.sells24h,
      priceChange24h: p.priceChange24h,
    });
    return { source: poolRes.source, fetchedAt: new Date().toISOString(), pool: p, volatility: ohlcvRes.volatility, risk: score };
  },
  "POST /api/size": async (req, url, body) => {
    const out = risk.sizePosition(body);
    return { sizing: out };
  },
  "POST /api/backtest": async (req, url, body) => {
    const { address, timeframe = "hour", aggregate = "1", limit = "336", ...params } = body;
    if (!address) throw new Error("address required");
    const ohlcvRes = await routes["GET /api/ohlcv"](req, new URL(`http://x/api/ohlcv?address=${address}&timeframe=${timeframe}&aggregate=${aggregate}&limit=${limit}`));
    const result = risk.backtest(ohlcvRes.candles, params);
    return { source: ohlcvRes.source, fetchedAt: ohlcvRes.fetchedAt, candleCount: ohlcvRes.candles.length, result };
  },
  "GET /api/wallet": async (req, url) => {
    const address = url.searchParams.get("address");
    if (!address) throw new Error("address required");
    const [balance, tokenAccounts] = await Promise.all([
      solanaRpc("getBalance", [address]),
      solanaRpc("getTokenAccountsByOwner", [address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
    ]);
    const tokens = (tokenAccounts.value || [])
      .map((t) => {
        const info = t.account.data.parsed.info;
        return { mint: info.mint, amount: info.tokenAmount.uiAmount, decimals: info.tokenAmount.decimals };
      })
      .filter((t) => t.amount > 0)
      .slice(0, 25);
    // Price the wallet's tokens with CoinGecko onchain token_price (best effort).
    let prices = {};
    let priceSource = null;
    if (tokens.length) {
      try {
        const addrs = tokens.map((t) => t.mint).join(",");
        const { data, source } = await cgFetch(`/onchain/simple/networks/${NETWORK}/token_price/${addrs}`);
        prices = ((data.data || {}).attributes || {}).token_prices || {};
        priceSource = source;
      } catch (e) {
        priceSource = `unavailable: ${e.message}`;
      }
    }
    const sol = balance.value / 1e9;
    const holdings = tokens.map((t) => ({ ...t, priceUsd: prices[t.mint] ? parseFloat(prices[t.mint]) : null, valueUsd: prices[t.mint] ? parseFloat(prices[t.mint]) * t.amount : null }));
    const tokenValue = holdings.reduce((a, h) => a + (h.valueUsd || 0), 0);
    return { fetchedAt: new Date().toISOString(), address, sol, holdings, tokenValueUsd: tokenValue, priceSource, note: "SOL priced separately in the UI from the SOL pool; token values use CoinGecko onchain token_price." };
  },
};

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const key = `${req.method} ${url.pathname}`;
  try {
    if (routes[key]) {
      let body = {};
      if (req.method === "POST") {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      }
      const out = await routes[key](req, url, body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(out));
      return;
    }
    const filePath = path.join(__dirname, "public", url.pathname === "/" ? "index.html" : url.pathname);
    if (!filePath.startsWith(path.join(__dirname, "public")) || !fs.existsSync(filePath)) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": MIME[path.extname(filePath)] || "application/octet-stream" });
    res.end(fs.readFileSync(filePath));
  } catch (e) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => console.log(`TailRisk listening on http://localhost:${PORT} (data source: ${CG_KEY ? "CoinGecko API" : "GeckoTerminal public API"})`));
