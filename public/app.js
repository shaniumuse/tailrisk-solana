const $ = (id) => document.getElementById(id);
const fmtUsd = (n) => n === null || n === undefined || !isFinite(n) ? "—" : "$" + Number(n).toLocaleString(undefined, { maximumFractionDigits: n < 1 ? 6 : 2 });
const fmtPct = (n) => (n >= 0 ? "+" : "") + Number(n).toFixed(2) + "%";
const fmtPrice = (n) => n >= 1 ? "$" + n.toFixed(4) : "$" + n.toPrecision(4);

let pools = [];
let selected = null;
let candles = [];
let paper = null;

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.status);
  return body;
}

function ageDays(p) {
  return p.createdAt ? (Date.now() - new Date(p.createdAt).getTime()) / 86400000 : 0;
}

function quickRisk(p) {
  // Client-side preview only; the detail view uses the server score with volatility.
  const liq = Math.min(100, Math.max(0, 100 - ((Math.log10(Math.max(p.reserveUsd, 1)) - 3) / 3) * 100));
  const age = Math.min(100, Math.max(0, 100 - (ageDays(p) / 30) * 100));
  return Math.round(liq * 0.6 + age * 0.4);
}

async function loadPools(kind) {
  $("tabTrending").classList.toggle("active", kind === "trending");
  $("tabNew").classList.toggle("active", kind === "new");
  const tbody = document.querySelector("#poolTable tbody");
  tbody.innerHTML = `<tr><td colspan="7">Loading live pools…</td></tr>`;
  try {
    const out = await api(`/api/pools?kind=${kind}`);
    pools = out.pools;
    $("source").textContent = "Data source: " + out.source;
    $("fetched").textContent = "Fetched " + new Date(out.fetchedAt).toLocaleTimeString();
    tbody.innerHTML = pools.map((p, i) => `
      <tr data-i="${i}">
        <td><b>${p.name}</b><br><small>${p.dexId || ""} · ${p.address.slice(0, 6)}…</small></td>
        <td>${fmtPrice(p.priceUsd)}</td>
        <td class="${p.priceChange24h >= 0 ? "pos" : "neg"}">${fmtPct(p.priceChange24h)}</td>
        <td>${fmtUsd(p.reserveUsd)}</td>
        <td>${fmtUsd(p.volume24h)}</td>
        <td>${ageDays(p).toFixed(1)}d</td>
        <td><span class="badge">${quickRisk(p)}</span></td>
      </tr>`).join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => selectPool(pools[Number(tr.dataset.i)], tr)));
    if (pools.length) selectPool(pools[0], tbody.querySelector("tr"));
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="7">Failed to load pools: ${e.message}</td></tr>`;
  }
}

function drawLine(canvas, values, color = "#ffb648") {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!values.length) return;
  const min = Math.min(...values), max = Math.max(...values);
  const pad = (max - min) * 0.08 || 1;
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
  values.forEach((v, i) => {
    const x = (i / (values.length - 1)) * (w - 16) + 8;
    const y = h - 12 - ((v - (min - pad)) / (max - min + pad * 2)) * (h - 24);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = "#9aa7c7"; ctx.font = "12px sans-serif";
  ctx.fillText("high " + fmtPrice(max), 10, 16);
  ctx.fillText("low " + fmtPrice(min), 10, h - 6);
}

async function selectPool(p, tr) {
  selected = p;
  document.querySelectorAll("#poolTable tbody tr").forEach((r) => r.classList.remove("selected"));
  if (tr) tr.classList.add("selected");
  ["detailCard", "sizerCard", "backtestCard", "paperCard"].forEach((id) => ($(id).hidden = false));
  $("poolDetail").innerHTML = "Loading pool risk…";
  try {
    const [riskOut, ohlcvOut] = await Promise.all([
      api(`/api/risk?address=${p.address}`),
      api(`/api/ohlcv?address=${p.address}&timeframe=hour&aggregate=1&limit=168`),
    ]);
    candles = ohlcvOut.candles;
    const pool = riskOut.pool;
    const r = riskOut.risk;
    $("poolDetail").innerHTML = `
      <div class="kv">
        <div><b>${pool.name}</b><span>pool · ${pool.dexId || ""}</span></div>
        <div><b>${fmtPrice(pool.priceUsd)}</b><span>price (CoinGecko onchain)</span></div>
        <div><b class="${pool.priceChange24h >= 0 ? "pos" : "neg"}">${fmtPct(pool.priceChange24h)}</b><span>24h change</span></div>
        <div><b>${fmtUsd(pool.reserveUsd)}</b><span>reserve (liquidity)</span></div>
        <div><b>${(riskOut.volatility.daily * 100).toFixed(1)}%</b><span>daily volatility (168h candles)</span></div>
        <div><b>${r.score} · ${r.label}</b><span>TailRisk risk score*</span></div>
      </div>`;
    $("riskParts").innerHTML = r.parts.map((part) => `
      <div class="part"><div class="row"><span>${part.name} <small>(${part.detail})</small></span><span>${part.risk.toFixed(0)}/100 · weight ${(part.weight * 100).toFixed(0)}%</span></div>
      <div class="bar"><i style="width:${part.risk}%"></i></div></div>`).join("");
    drawLine($("chart"), candles.map((c) => c.close));
    if (pool.baseTokenAddress) {
      try {
        const t = await api(`/api/token?address=${pool.baseTokenAddress}`);
        const tok = t.token;
        $("tokenInfo").innerHTML = `<p><b>Base token:</b> ${tok.name || ""} (${tok.symbol || ""}) · GT Score ${tok.gtScore ?? "—"} · holders ${tok.holders ?? "—"} · mint authority ${tok.mintAuthority ? "⚠️ present" : "none"} · freeze authority ${tok.freezeAuthority ? "⚠️ present" : "none"}</p>`;
      } catch (e) { $("tokenInfo").innerHTML = `<p>Token info unavailable: ${e.message}</p>`; }
    }
    runSizer();
    renderPaper();
  } catch (e) {
    $("poolDetail").innerHTML = "Failed: " + e.message;
  }
}

async function runSizer() {
  if (!selected) return;
  const capital = Number($("inCapital").value);
  const riskPct = Number($("inRisk").value);
  const stopPct = Number($("inStop").value);
  const entry = selected.priceUsd;
  const body = {
    capital, riskPct, entry,
    stop: entry * (1 - stopPct / 100),
    reserveUsd: selected.reserveUsd,
    maxImpactPct: Number($("inImpact").value),
    feeBps: Number($("inFee").value),
  };
  try {
    const { sizing: s } = await api("/api/size", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    $("sizerOut").innerHTML = `
      <div class="kv">
        <div><b>${fmtUsd(s.position)}</b><span>position size (capped by ${s.cappedBy})</span></div>
        <div><b>${s.units.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b><span>units at ${fmtPrice(entry)}</span></div>
        <div><b>${fmtUsd(s.maxLoss)}</b><span>max loss if stop hits (incl. costs)</span></div>
        <div><b>${s.impactPct.toFixed(2)}%</b><span>price impact at this size</span></div>
        <div><b>${fmtUsd(s.liquidityCap)}</b><span>liquidity cap at ${$("inImpact").value}% impact</span></div>
        <div><b>${s.roundTripCostPct.toFixed(2)}%</b><span>round-trip cost (fees + impact)</span></div>
      </div>
      <p>Risk budget ${fmtUsd(s.riskBudget)} with a ${stopPct}% stop implies ${fmtUsd(s.uncappedPosition)} uncapped. ${s.cappedBy === "liquidity" ? "The pool is too thin for that size — liquidity caps you first. That is the long-tail trap TailRisk exists to catch." : "Liquidity does not bind at this size."}</p>`;
  } catch (e) { $("sizerOut").textContent = "Sizer failed: " + e.message; }
}

async function runBacktest() {
  if (!selected) return;
  $("btOut").textContent = "Running on live candles…";
  try {
    const out = await api("/api/backtest", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address: selected.address, timeframe: "hour", aggregate: "1", limit: "336",
        strategy: $("btStrategy").value, capital: Number($("btCapital").value),
        positionPct: Number($("btPos").value), feeBps: Number($("btFee").value),
        reserveUsd: selected.reserveUsd,
      }),
    });
    const r = out.result;
    $("btOut").innerHTML = `
      <div class="kv">
        <div><b class="${r.totalReturnPct >= 0 ? "pos" : "neg"}">${fmtPct(r.totalReturnPct)}</b><span>total return (${out.candleCount} hourly candles)</span></div>
        <div><b>${fmtUsd(r.finalEquity)}</b><span>final equity</span></div>
        <div><b>${r.maxDrawdownPct.toFixed(1)}%</b><span>max drawdown</span></div>
        <div><b>${r.trades.length} trades · ${r.winRate.toFixed(0)}% win</b><span>profit factor ${isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : "∞"}</span></div>
        <div><b>${r.costRatePct.toFixed(2)}%</b><span>cost per fill (fee + impact)</span></div>
      </div>
      <p>Assumptions shown with every result: capital ${fmtUsd(r.assumptions.capital)}, position ${r.assumptions.positionPct}%, fee ${r.assumptions.feeBps} bps, pool reserve ${fmtUsd(r.assumptions.reserveUsd)} → impact ${r.assumptions.impactPct.toFixed(2)}% per fill. Past pool history, not a promise.</p>
      ${r.trades.slice(-6).map((t) => `<p>Trade: ${fmtPrice(t.entry)} → ${fmtPrice(t.exit)} · <span class="${t.pnl >= 0 ? "pos" : "neg"}">${fmtUsd(t.pnl)} (${fmtPct(t.pnlPct)})</span></p>`).join("")}`;
    drawLine($("equity"), r.equity, "#3ddc97");
  } catch (e) { $("btOut").textContent = "Backtest failed: " + e.message; }
}

function renderPaper() {
  if (!selected) return;
  if (!paper) { $("paperOut").innerHTML = "<p>No paper position yet. Paper buys fill at the live CoinGecko price minus modeled impact + fees.</p>"; return; }
  const now = selected.priceUsd;
  const value = paper.units * now;
  const pnl = value - paper.cost;
  $("paperOut").innerHTML = `
    <div class="kv">
      <div><b>${paper.units.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b><span>units bought at ${fmtPrice(paper.entry)}</span></div>
      <div><b>${fmtUsd(value)}</b><span>current value at ${fmtPrice(now)}</span></div>
      <div><b class="${pnl >= 0 ? "pos" : "neg"}">${fmtUsd(pnl)}</b><span>paper P&L (${fmtPct((value / paper.cost - 1) * 100)})</span></div>
      <div><b>${fmtUsd(paper.cost)}</b><span>cost incl. ${paper.costRatePct.toFixed(2)}% fill cost</span></div>
    </div>`;
}

$("paperBuy").addEventListener("click", () => {
  if (!selected) return;
  const amt = Number($("paperAmt").value);
  const impact = amt / (selected.reserveUsd / 2 + amt);
  const costRate = 0.0025 + impact;
  const fill = selected.priceUsd * (1 + costRate);
  paper = { units: amt / fill, entry: fill, cost: amt, costRatePct: costRate * 100 };
  renderPaper();
});
$("paperReset").addEventListener("click", () => { paper = null; renderPaper(); });

$("walletBtn").addEventListener("click", async () => {
  const address = $("walletAddr").value.trim();
  if (!address) return;
  $("walletOut").textContent = "Reading Solana RPC…";
  try {
    const w = await api(`/api/wallet?address=${encodeURIComponent(address)}`);
    $("walletOut").innerHTML = `
      <div class="kv">
        <div><b>${w.sol.toFixed(4)} SOL</b><span>native balance (Solana RPC)</span></div>
        <div><b>${fmtUsd(w.tokenValueUsd)}</b><span>priced token value (CoinGecko)</span></div>
        <div><b>${w.holdings.length}</b><span>token accounts with balance</span></div>
      </div>
      ${w.holdings.slice(0, 8).map((h) => `<p>${h.mint.slice(0, 8)}… · ${h.amount.toLocaleString()} · ${h.valueUsd !== null ? fmtUsd(h.valueUsd) : "unpriced"}</p>`).join("")}
      <p class="note">Price source: ${w.priceSource || "n/a"}</p>`;
  } catch (e) { $("walletOut").textContent = "Wallet check failed: " + e.message; }
});

["inCapital", "inRisk", "inStop", "inImpact", "inFee"].forEach((id) => $(id).addEventListener("input", runSizer));
$("btRun").addEventListener("click", runBacktest);
$("tabTrending").addEventListener("click", () => loadPools("trending"));
$("tabNew").addEventListener("click", () => loadPools("new"));

loadPools("trending");
setInterval(() => { if (selected) api(`/api/pool?address=${selected.address}`).then((o) => { selected = o.pool; renderPaper(); }).catch(() => {}); }, 30000);
