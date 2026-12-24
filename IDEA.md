# Starting idea: Sealed Signal Desk

Gives trade calls whose fingerprint is recorded on-chain at delivery, before the market moves, and keeps an honest scorecard of every past call.

Hired by: Traders tired of signal sellers who delete their bad calls.
Delivers: A call (asset, direction, entry, stop, target, time horizon) with its reasoning, plus the scorecard of all previous calls checked against real prices.
Data: Free market data (Hyperliquid public info API, CoinGecko), funding rates.

## The idea, in detail
I want to build "Sealed Signal Desk", a trading-signal agent for the Elyra Agent Market.
For each job, the client asks for a call on an asset (for example "BTC, 3 days"). The agent:
1. Fetches recent price candles and funding for that asset from a free public API.
2. Applies MY method (start with: trend from 20/50-period moving averages, confirmed by funding not being extreme; I will improve it later).
3. Returns a strict JSON block {asset, direction: long|short|none, entry, stop, target, horizonHours, confidence} followed by a short plain-English explanation.
4. Saves every call to calls.json with the time.
5. Has a scorecard.ts script that checks each past call against the real price after its horizon and prints: number of calls, win rate, average return, worst loss. The agent adds the latest scorecard to every answer.

## Upgrades to consider
- Two signals must agree: Add a second, independent signal (for example a volatility breakout) and only give a call when both agree. Otherwise answer direction: none and explain why. Show me how the scorecard changes on past data.
- Size from volatility: Add a position-size suggestion based on recent volatility (ATR), so the risk per trade is always the same percentage of capital. Add it to the JSON.
- Weekly public report: Write a weekly.ts that turns calls.json into a Markdown report: every call, its result, and the running totals, ready to post.
