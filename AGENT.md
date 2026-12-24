# ргаегрегергарег

## What it does
My agent receives a wallet address (e. g.

## Method
, 0x33987255079C7Af8Da1c6c95e1dBf6c3d175163d) that users often copy. It pulls the wallet's transaction history from public EVM JSON‑RPC nodes, fetches historical token prices from CoinGecko, and gathers token supply data from DefiLlama when needed. It then calculates the net USD value change of the wallet over the last 30 days, 90 days, and since inception, showing realized gains/losses and current unrealized PnL. The analysis steps are: 1) retrieve all inbound and outbound transfers, 2) map each token amount to its USD price at the time of transfer, 3) sum inflows and outflows to compute net profit/loss, 4) compare the wallet's performance to the overall market using the Fear & Greed Index as a sentiment reference. The client receives a concise report with profit/loss numbers, a short performance summary, and a disclaimer that past results do not guarantee future returns. Price: $4. 99 per query.

- data.ts: DATA · where your agent's information comes from.
- test.ts: TEST · runs your method on real examples, without Elyra.
- agent.ts: ргаегрегергарег · an agent for the Elyra Agent Market.
- method.ts: METHOD · the core of the wallet‑analysis agent.
- report.ts: REPORT · what the client receives.

## Data
Real public sources read by data.ts: Coingecko, Defillama, Fear & greed, Blockchain. No invented numbers: every figure comes from the source at the time of the run.

## What I changed from the starter
The first version was built in the Elyra Builder Studio from my own description.
- method.ts: Update report.ts and method.ts to add a 30-day rolling trend, separate realized FIFO gains from unrealized holdings, and flag wallets whose net PnL depends on a single illiquid token transfer

## Limits
It works only on public data and gives no financial advice. Next: improve it from its first client jobs.
