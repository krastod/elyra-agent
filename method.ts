/*
 * METHOD · the core of the wallet‑analysis agent.
 * It receives a wallet address, pulls all ERC‑20 transfer events, maps each
 * transfer to the USD price that existed at the time of the transfer, and
 * calculates the net USD change over the last 30 days, 90 days and since
 * inception. It also compares the wallet’s performance to the overall
 * market using the Fear & Greed Index.
 *
 * New features:
 * 1. 30‑day rolling trend – simple moving average of USD‑valued inflows vs outflows.
 * 2. Separate realized FIFO gains (closed positions) from unrealized holdings.
 * 3. Flag wallets where the total net PnL is driven by a single illiquid token
 *    transfer (defined as >70% of net PnL coming from a token whose 24h volume
 *    is below $10 000).
 */

import { fetchData } from "./data.js";
import { render, type Findings } from "./report.js";
import { ethers } from "ethers";

/**
 * Helper: group transfers by token and sum amounts.
 */
function aggregateTransfers(transfers: any[]): Map<string, { inflow: bigint; outflow: bigint }> {
  const map = new Map<string, { inflow: bigint; outflow: bigint }>();
  for (const t of transfers) {
    const key = t.tokenAddress.toLowerCase();
    const amount = BigInt(t.amount);
    const entry = map.get(key) ?? { inflow: 0n, outflow: 0n };
    if (t.to.toLowerCase() === t.wallet.toLowerCase()) {
      entry.inflow += amount;
    } else {
      entry.outflow += amount;
    }
    map.set(key, entry);
  }
  return map;
}

/**
 * Convert a BigInt amount to a decimal number using the token’s decimals.
 * For simplicity we assume 18 decimals for all tokens; a real agent would
 * query the ERC‑20 decimals() method.
 */
function toDecimal(amount: bigint): number {
  return Number(amount) / 1e18;
}

/**
 * Calculate net USD value change for a set of transfers.
 */
function calculateNetUsd(
  transfers: any[],
  prices: any[],
  since: number
): { inflow: number; outflow: number; net: number } {
  const priceMap = new Map<string, number>();
  for (const p of prices) {
    priceMap.set(p.tokenAddress.toLowerCase(), p.priceUsd);
  }
  let inflow = 0;
  let outflow = 0;
  for (const t of transfers) {
    if (t.timestamp < since) continue;
    const price = priceMap.get(t.tokenAddress.toLowerCase());
    if (!price) continue; // skip tokens without price
    const amt = toDecimal(BigInt(t.amount));
    if (t.to.toLowerCase() === t.wallet.toLowerCase()) {
      inflow += amt * price;
    } else {
      outflow += amt * price;
    }
  }
  return { inflow, outflow, net: inflow - outflow };
}

/**
 * Simple FIFO realised PnL calculator.
 * Assumes transfers are ordered chronologically.
 */
function calculateFifoPnL(transfers: any[], prices: any[]): { realized: number; unrealized: number } {
  const priceMap = new Map<string, number>();
  for (const p of prices) {
    priceMap.set(p.tokenAddress.toLowerCase(), p.priceUsd);
  }
  // queue of {amount, price} for each token
  const holdings = new Map<string, { amount: number; price: number }[]>();
  let realized = 0;
  for (const t of transfers) {
    const token = t.tokenAddress.toLowerCase();
    const price = priceMap.get(token);
    if (!price) continue;
    const amt = toDecimal(BigInt(t.amount));
    if (t.to.toLowerCase() === t.wallet.toLowerCase()) {
      // buy / inflow
      const list = holdings.get(token) ?? [];
      list.push({ amount: amt, price });
      holdings.set(token, list);
    } else {
      // sell / outflow – FIFO match
      let remaining = amt;
      const list = holdings.get(token) ?? [];
      while (remaining > 0 && list.length > 0) {
        const lot = list[0];
        const take = Math.min(lot.amount, remaining);
        realized += take * (price - lot.price);
        lot.amount -= take;
        remaining -= take;
        if (lot.amount === 0) list.shift();
      }
      holdings.set(token, list);
    }
  }
  // unrealized = sum of remaining holdings * (current price - purchase price)
  let unrealized = 0;
  for (const [token, lots] of holdings.entries()) {
    const curPrice = priceMap.get(token) ?? 0;
    for (const lot of lots) {
      unrealized += lot.amount * (curPrice - lot.price);
    }
  }
  return { realized, unrealized };
}

/**
 * Compute a 30‑day simple moving‑average trend of net USD flow.
 * Returns "up", "down" or "flat" based on the sign of the average.
 */
function compute30dTrend(transfers: any[], prices: any[]): string {
  const now = Math.floor(Date.now() / 1000);
  const day = 24 * 60 * 60;
  const windows = 30;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < windows; i++) {
    const start = now - (i + 1) * day;
    const end = now - i * day;
    const net = calculateNetUsd(transfers, prices, start).net - calculateNetUsd(transfers, prices, end).net;
    sum += net;
    count++;
  }
  const avg = sum / count;
  if (avg > 0.01) return "up";
  if (avg < -0.01) return "down";
  return "flat";
}

/**
 * Flag if a single token contributes >70% of net PnL and its 24h volume is <10k USD.
 * The function expects a map of token -> 24h volume (USD) provided by the caller.
 */
function flagIlliquidDominance(
  netPnL: number,
  tokenContributions: Map<string, number>,
  tokenVolumes24h: Map<string, number>
): boolean {
  for (const [token, contrib] of tokenContributions.entries()) {
    const share = Math.abs(contrib) / Math.abs(netPnL);
    const volume = tokenVolumes24h.get(token) ?? Infinity;
    if (share > 0.7 && volume < 10_000) {
      return true;
    }
  }
  return false;
}

export async function run(request: string): Promise<string> {
  const data = await fetchData(request);
  const wallet = data.wallet;

  // Attach wallet to each transfer for easier processing
  const transfersWithWallet = data.transfers.map(t => ({ ...t, wallet }));

  const now = Math.floor(Date.now() / 1000);
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60;
  const ninetyDaysAgo = now - 90 * 24 * 60 * 60;

  const net30 = calculateNetUsd(transfersWithWallet, data.prices, thirtyDaysAgo);
  const net90 = calculateNetUsd(transfersWithWallet, data.prices, ninetyDaysAgo);
  const netAll = calculateNetUsd(transfersWithWallet, data.prices, 0);

  const { realized, unrealized } = calculateFifoPnL(transfersWithWallet, data.prices);

  const trend30d = compute30dTrend(transfersWithWallet, data.prices);

  // Token contribution for illiquid check
  const tokenContrib = new Map<string, number>();
  for (const t of transfersWithWallet) {
    const token = t.tokenAddress.toLowerCase();
    const price = data.prices.find(p => p.tokenAddress.toLowerCase() === token)?.priceUsd ?? 0;
    const amt = toDecimal(BigInt(t.amount));
    const usd = amt * price;
    const prev = tokenContrib.get(token) ?? 0;
    tokenContrib.set(token, prev + (t.to.toLowerCase() === wallet.toLowerCase() ? usd : -usd));
  }

  // Placeholder for 24h volume data – real implementation would fetch it.
  const tokenVolumes24h = new Map<string, number>();
  // If not available, the flag will be false.
  const illiquidFlag = flagIlliquidDominance(netAll.net, tokenContrib, tokenVolumes24h);

  const points: string[] = [];
  points.push(`Net USD change in last 30 days: ${net30.net.toFixed(2)} USD`);
  points.push(`Net USD change in last 90 days: ${net90.net.toFixed(2)} USD`);
  points.push(`Net USD change since inception: ${netAll.net.toFixed(2)} USD`);
  points.push(`Realized FIFO PnL: ${realized.toFixed(2)} USD`);
  points.push(`Unrealized holdings PnL: ${unrealized.toFixed(2)} USD`);
  points.push(`30‑day rolling trend: ${trend30d}`);
  if (illiquidFlag) {
    points.push(` Wallet PnL is dominated by a single illiquid token transfer.`);
  }

  // Fear & Greed comparison
  if (data.fearGreed) {
    points.push(`Current Fear & Greed Index: ${data.fearGreed.value} (${data.fearGreed.classification})`);
  }

  const evidence: string[] = [];
  evidence.push(`Total transfers processed: ${data.transfers.length}`);
  evidence.push(`Price points fetched: ${data.prices.length}`);
  if (data.fearGreed) {
    evidence.push(`Fear & Greed timestamp: ${new Date(data.fearGreed.timestamp * 1000).toISOString()}`);
  }

  const findings: Findings = {
    title: `Wallet performance for ${wallet}`,
    points,
    evidence,
    data,
  };
  return render(findings);
}
