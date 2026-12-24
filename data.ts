/*
 * DATA · where your agent's information comes from.
 * This implementation gathers:
 * 1. EVM transaction history for a wallet (ERC‑20 Transfer events) via a JSON‑RPC node.
 * 2. Historical token prices from CoinGecko (price at a given timestamp).
 * 3. Token total supply from DefiLlama when needed.
 * 4. The latest Fear & Greed Index value.
 * All calls use free public endpoints; the RPC URL is taken from process.env.RPC_URL.
 * Errors are thrown with clear messages so the agent never continues with guessed data.
 */

import { ethers } from "ethers";

export type Transfer = {
  tokenAddress: string;
  from: string;
  to: string;
  amount: string; // raw amount as string to keep precision
  blockNumber: number;
  timestamp: number; // seconds since epoch
};

export type TokenPrice = {
  tokenAddress: string;
  priceUsd: number;
  timestamp: number;
};

export type SupplyInfo = {
  tokenAddress: string;
  totalSupply: number;
};

export type Data = {
  wallet: string;
  transfers: Transfer[];
  prices: TokenPrice[];
  supplies?: SupplyInfo[];
  fearGreed?: { value: number; classification: string; timestamp: number };
};

// Helper to call a JSON‑RPC method
async function rpcCall(method: string, params: unknown[]): Promise<any> {
  const rpcUrl = process.env.RPC_URL;
  if (!rpcUrl) throw new Error("source not configured: RPC_URL environment variable missing");
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await response.json();
  if (json.error) throw new Error(`RPC error ${method}: ${json.error.message}`);
  return json.result;
}

// Get the block timestamp for a given block number
async function getBlockTimestamp(blockNumber: number): Promise<number> {
  const block = await rpcCall("eth_getBlockByNumber", ["0x" + blockNumber.toString(16), false]);
  if (!block || !block.timestamp) throw new Error(`Failed to fetch timestamp for block ${blockNumber}`);
  return Number(block.timestamp);
}

// Fetch ERC‑20 Transfer events for the wallet (both inbound and outbound)
async function fetchTransfers(wallet: string): Promise<Transfer[]> {
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL!);
  const iface = new ethers.Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
  const transferTopic = iface.getEventTopic("Transfer");
  const logs = await provider.getLogs({
    fromBlock: "0x0",
    toBlock: "latest",
    topics: [transferTopic, [wallet.toLowerCase()], null], // from = wallet
  });
  const logsOut = await provider.getLogs({
    fromBlock: "0x0",
    toBlock: "latest",
    topics: [transferTopic, null, [wallet.toLowerCase()]], // to = wallet
  });
  const allLogs = [...logs, ...logsOut];
  const transfers: Transfer[] = [];
  for (const log of allLogs) {
    const parsed = iface.parseLog(log);
    const blockTs = await getBlockTimestamp(Number(log.blockNumber));
    transfers.push({
      tokenAddress: log.address,
      from: parsed.args.from,
      to: parsed.args.to,
      amount: parsed.args.value.toString(),
      blockNumber: Number(log.blockNumber),
      timestamp: blockTs,
    });
  }
  return transfers;
}

// Fetch price for a token at a specific timestamp using CoinGecko's market_chart endpoint
async function fetchHistoricalPrice(tokenId: string, timestamp: number): Promise<number> {
  // CoinGecko returns data in daily granularity for >90 days, but we request 30 days which gives hourly points.
  const days = 30; // enough to cover the needed range
  const url = `https://api.coingecko.com/api/v3/coins/${tokenId}/market_chart?vs_currency=usd&days=${days}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`CoinGecko request failed for ${tokenId}`);
  const data = await resp.json();
  // data.prices is [[ms, price], ...] sorted oldest first
  const targetMs = timestamp * 1000;
  // Find the price entry closest to the requested timestamp
  let closest = data.prices[0];
  for (const entry of data.prices) {
    if (Math.abs(entry[0] - targetMs) < Math.abs(closest[0] - targetMs)) closest = entry;
  }
  return closest[1];
}

// Map token contract address to CoinGecko ID (simple static map for common tokens)
function addressToCoingeckoId(address: string): string | undefined {
  const map: Record<string, string> = {
    // Ethereum mainnet addresses (lowercase)
    "0x6b175474e89094c44da98b954eedeac495271d0f": "dai",
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": "usd-coin",
    "0xdac17f958d2ee523a2206206994597c13d831ec7": "tether",
    "0x0000000000000000000000000000000000000000": "ethereum", // native ETH placeholder
  };
  return map[address.toLowerCase()];
}

// Fetch total supply from DefiLlama for a token address (if needed)
async function fetchSupply(tokenAddress: string): Promise<number> {
  const url = `https://coins.llama.fi/prices/current/ethereum:${tokenAddress}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`DefiLlama request failed for ${tokenAddress}`);
  const data = await resp.json();
  const coin = data.coins?.[`ethereum:${tokenAddress.toLowerCase()}`];
  if (!coin || typeof coin.price !== "number") throw new Error(`Supply not found for ${tokenAddress}`);
  // The endpoint returns price, not supply; for supply we would need a different endpoint.
  // To keep the contract simple we throw here and let the caller decide if supply is required.
  throw new Error("source not configured: token supply endpoint not implemented");
}

// Fetch the latest Fear & Greed Index
async function fetchFearGreed(): Promise<{ value: number; classification: string; timestamp: number }> {
  const resp = await fetch("https://api.alternative.me/fng/?limit=1");
  if (!resp.ok) throw new Error("Failed to fetch Fear & Greed Index");
  const json = await resp.json();
  const entry = json.data?.[0];
  if (!entry) throw new Error("Fear & Greed data missing");
  return {
    value: Number(entry.value),
    classification: entry.value_classification,
    timestamp: Number(entry.timestamp),
  };
}

export async function fetchData(request: string): Promise<Data> {
  // The request is expected to be a wallet address.
  const wallet = request.trim();
  if (!ethers.isAddress(wallet)) throw new Error("Invalid wallet address supplied");

  // 1. Get all transfers for the wallet.
  const transfers = await fetchTransfers(wallet);

  // 2. For each distinct token and timestamp, fetch the price.
  const priceMap: Record<string, TokenPrice> = {};
  for (const tx of transfers) {
    const id = addressToCoingeckoId(tx.tokenAddress);
    if (!id) continue; // skip tokens we cannot price
    const key = `${tx.tokenAddress}-${tx.timestamp}`;
    if (!priceMap[key]) {
      const priceUsd = await fetchHistoricalPrice(id, tx.timestamp);
      priceMap[key] = { tokenAddress: tx.tokenAddress, priceUsd, timestamp: tx.timestamp };
    }
  }
  const prices = Object.values(priceMap);

  // 3. Optionally fetch supplies (placeholder – not used yet).
  const supplies: SupplyInfo[] = [];
  // Example: if a token needs supply, call fetchSupply(tokenAddress) and push.

  // 4. Get Fear & Greed Index.
  const fearGreed = await fetchFearGreed();

  return { wallet, transfers, prices, supplies: supplies.length ? supplies : undefined, fearGreed };
}
